import { PoseLandmarker, FilesetResolver } from 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
import { ArmReader, NAMES } from './arm.js';
import { createScene } from './scene.js';
import { createSound } from './sound.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const MODEL = params.get('model') === 'full' ? 'full' : 'lite'; // 반응 속도 우선 → lite 기본, ?model=full
const SWAP = params.get('swap') === '1'; // 왼손/오른손이 반대로 잡히면 ?swap=1

const video = $('video'), overlay = $('overlay'), octx = overlay.getContext('2d');
const center = $('center'), msg = $('msg'), count = $('count'), sub = $('sub');
const sound = createSound();
const scene = createScene($('app'), {
  onHit: (side, type, s) => {
    sound.hit(type, s);
    $('last').textContent = `${NAMES.hand[side]} ${NAMES.type[type]} · 세기 ${Math.round(s * 100)}%`;
    window.hitLog.push({ time: new Date().toISOString(), side, type, strength: +s.toFixed(2) });
    if (window.hitLog.length > 100) window.hitLog.shift();
  },
});
window.hitLog = [];
window.debug = { scene };

let landmarker = null, started = false, delegate = '';
let phase = 'idle'; // idle → calib → play
let calibState = { start: null, samples: [] };
let camOn = params.get("cam") !== "0"; // 셀카 미리보기 기본으로 켬 (?cam=0 이면 끔)
let inferMs = 0, latMs = 0, fps = 0, fpsN = 0, fpsT = performance.now();
let lastPose = null;
let reader = new ArmReader();
const swap = (o) => (SWAP && o ? { left: o.right, right: o.left } : o);

function show(m, c = '', s = null) {
  center.classList.remove('hide');
  msg.textContent = m;
  count.textContent = c;
  if (s !== null) sub.textContent = s;
}
function setCam(on) {
  camOn = on;
  $('camBtn').classList.toggle('on', on);
  $('camBox').classList.toggle('show', on || phase === 'calib');
}

async function loadModel() {
  const fileset = await FilesetResolver.forVisionTasks('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm');
  const opts = (delegate) => ({
    baseOptions: {
      modelAssetPath: `https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_${MODEL}/float16/1/pose_landmarker_${MODEL}.task`,
      delegate,
    },
    runningMode: 'VIDEO',
    numPoses: 1,
    minPoseDetectionConfidence: 0.5,
    minPosePresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
  });
  try {
    landmarker = await PoseLandmarker.createFromOptions(fileset, opts('GPU'));
    delegate = 'GPU';
  } catch (e) {
    console.warn('GPU 실패, CPU로', e);
    landmarker = await PoseLandmarker.createFromOptions(fileset, opts('CPU'));
    delegate = 'CPU';
  }
}

async function startCamera() {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 60 } },
  });
  video.srcObject = stream;
  await video.play();
}

// 새 카메라 프레임이 올 때마다 즉시 처리
let lastVideoTime = -1;
function onVideoFrame(_now, meta) {
  if (landmarker && video.readyState >= 2 && video.currentTime !== lastVideoTime) {
    lastVideoTime = video.currentTime;
    const t = performance.now();
    const res = landmarker.detectForVideo(video, t);
    const t1 = performance.now();
    inferMs = inferMs * 0.8 + (t1 - t) * 0.2;
    // 지연 = 카메라가 찍은 순간 → 처리 끝 (브라우저가 촬영 시각을 줄 때만)
    if (meta && meta.captureTime) latMs = latMs * 0.8 + (t1 - meta.captureTime) * 0.2;
    fpsN++;
    if (t - fpsT > 1000) {
      fps = (fpsN * 1000) / (t - fpsT);
      fpsN = 0;
      fpsT = t;
      $('lat').textContent = `${latMs ? `지연 ${Math.round(latMs)}ms · ` : ''}추론 ${Math.round(inferMs)}ms · ${Math.round(fps)}fps`;
    }
    onPose(res, t);
  }
  if ('requestVideoFrameCallback' in video) video.requestVideoFrameCallback(onVideoFrame);
  else requestAnimationFrame(() => onVideoFrame());
}

function onPose(res, t) {
  const lm = res.landmarks && res.landmarks[0];
  const wl = res.worldLandmarks && res.worldLandmarks[0];
  const aspect = video.videoWidth / video.videoHeight;
  const p = lm && wl ? reader.read(lm, wl, aspect) : null;
  if (p) p.arms = swap(p.arms);
  if (phase === 'calib' && p) p.frame = { lm, wl, aspect };
  lastPose = p;
  draw(lm);
  if (phase === 'calib') return stepCalib(p, t);
  if (phase !== 'play' || !p) return;
  for (const side of ['left', 'right']) {
    const a = p.arms[side];
    if (a.ok) scene.updateArm(side, a.wr, a.el, t);
  }
}

function resetCalib(m, s) {
  calibState = { start: null, samples: [] };
  show(m, '', s);
}

function stepCalib(p, t) {
  if (!p || !p.arms.left.ok || !p.arms.right.ok) return resetCalib('두 팔이 다 보이게', '팔꿈치와 손목까지 화면에 들어와야 해. 조금 뒤로 가 봐.');
  if (calibState.start === null) calibState.start = t;
  const el = t - calibState.start;
  show('가드 자세 잡아 봐', String(Math.max(1, Math.ceil(3 - el / 1000))), '두 주먹을 턱 앞에 붙이고 가만히.');
  if (el > 1500) calibState.samples.push(p.frame);
  if (el >= 3000) {
    reader = new ArmReader();
    const c = swap(reader.calibrate(calibState.samples));
    if (!c) return resetCalib('다시 한 번', '가드 자세로 가만히 있어 줘.');
    scene.setCalib(c);
    phase = 'play';
    center.classList.add('hide');
    setCam(camOn);
    $('last').textContent = '샌드백을 쳐 봐';
  }
}

function startCalib() {
  phase = 'calib';
  calibState = { start: null, samples: [] };
  setCam(camOn);
  show('가드 자세 잡아 봐', '', '두 주먹을 턱 앞에 붙이고 가만히.');
}

// 뼈대 + 디버그 표시 (카메라 화면이 켜졌을 때만)
const BONES = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [15, 19], [16, 20]];
function draw(lm) {
  if (!(camOn || phase === 'calib')) return;
  const w = video.videoWidth, h = video.videoHeight;
  if (overlay.width !== w || overlay.height !== h) { overlay.width = w; overlay.height = h; }
  octx.clearRect(0, 0, w, h);
  if (lm) {
    octx.lineWidth = Math.max(2, w / 160);
    for (const [a, b] of BONES) {
      // 사람 기준 왼쪽(홀수 번호)=초록, 오른쪽=주황
      octx.strokeStyle = a % 2 && b % 2 && a < 23 ? '#3f6' : !(a % 2) && !(b % 2) && a < 23 ? '#fa3' : '#fff';
      octx.beginPath();
      octx.moveTo(lm[a].x * w, lm[a].y * h);
      octx.lineTo(lm[b].x * w, lm[b].y * h);
      octx.stroke();
    }
    for (const i of [11, 12, 13, 14, 15, 16]) {
      octx.fillStyle = lm[i].visibility > 0.3 ? '#fff' : '#f33';
      octx.beginPath();
      octx.arc(lm[i].x * w, lm[i].y * h, octx.lineWidth * 1.6, 0, Math.PI * 2);
      octx.fill();
    }
  }
  const gap = (side) => { const g = scene.arms[side].gap; return g <= 0 ? '닿음' : `${Math.round(g * 100)}cm`; };
  const f = (v) => `${v.out.toFixed(2)} ${v.up.toFixed(2)} ${v.fwd.toFixed(2)}`;
  const last = window.hitLog[window.hitLog.length - 1];
  $('debugText').textContent =
    (lastPose ? `L ${f(lastPose.arms.left.wr)}\nR ${f(lastPose.arms.right.wr)}\n` : '몸 없음\n') +
    `샌드백까지 L ${gap('left')} R ${gap('right')}\n` +
    (last ? `마지막: ${last.side} ${last.type} ${last.strength}\n` : '') +
    `${MODEL}/${delegate} ${Math.round(inferMs)}ms ${Math.round(fps)}fps${SWAP ? ' swap' : ''}`;
}

$('camBtn').classList.toggle('on', camOn);
$('camBtn').onclick = (e) => { e.stopPropagation(); setCam(!camOn); };
$('calBtn').onclick = (e) => { e.stopPropagation(); if (started) startCalib(); };

async function begin() {
  if (started) return;
  started = true;
  sound.unlock();
  try { await navigator.wakeLock?.request('screen'); } catch {}
  show('카메라 켜는 중…');
  try {
    await startCamera();
  } catch (e) {
    started = false;
    console.error(e);
    return show('카메라를 못 켰어', '', `권한을 허용했는지 확인하고 다시 탭해 줘. (${e.name})`);
  }
  if (!landmarker) show('모델 불러오는 중…');
  await modelReady;
  startCalib();
  onVideoFrame();
}

const modelReady = loadModel().then(
  () => { if (!started) show('탭해서 시작', '', '폰을 가슴~얼굴 높이에 세워 1.5m쯤 떨어져 서 줘 (바닥에 두면 정면 펀치가 위로 뻗는 걸로 보여서 잘 안 맞아). 상체·두 팔·허리까지 보이게, 밝은 곳에서. 소리를 켜 둬.'); },
  (e) => { console.error(e); show('모델을 못 불러왔어', '', String(e)); throw e; },
);
center.addEventListener('click', begin);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && started) navigator.wakeLock?.request('screen').catch(() => {});
});
