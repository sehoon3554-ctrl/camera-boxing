import { PoseLandmarker, FilesetResolver } from 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
import { PunchDetector, frameFeatures, NAMES, CONFIG } from './punch.js';
import { createScene } from './scene.js';
import { createSound } from './sound.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const MODEL = params.get('model') === 'lite' ? 'lite' : 'full'; // ?model=lite 로 가벼운 모델
const SWAP = params.get('swap') === '1'; // 왼손/오른손이 반대로 잡히면 ?swap=1
const SMOOTH = 0.6; // 랜드마크 지수평활 (1=평활 없음)

const video = $('video'), overlay = $('overlay'), octx = overlay.getContext('2d');
const center = $('center'), msg = $('msg'), count = $('count'), sub = $('sub');
const sound = createSound();
const scene = createScene($('app'), { onImpact: (side, type, s) => sound.hit(type, s) });
const detector = new PunchDetector(CONFIG);
window.punchLog = []; // 콘솔에서 확인용
window.debug = { scene, detector };

let landmarker = null, started = false;
let phase = 'idle'; // idle → calib → play
let calib = { start: null, samples: [] };
let camOn = false;
let smooth = null;
let inferMs = 0, fps = 0, fpsN = 0, fpsT = performance.now();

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
  } catch (e) {
    console.warn('GPU 실패, CPU로', e);
    landmarker = await PoseLandmarker.createFromOptions(fileset, opts('CPU'));
  }
}

async function startCamera() {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } },
  });
  video.srcObject = stream;
  await video.play();
}

function smoothLm(prev, cur) {
  if (!prev) return cur.map((p) => ({ ...p }));
  return cur.map((p, i) => {
    const q = prev[i];
    return { x: q.x + SMOOTH * (p.x - q.x), y: q.y + SMOOTH * (p.y - q.y), z: q.z + SMOOTH * (p.z - q.z), visibility: p.visibility };
  });
}

let lastVideoTime = -1;
function loop() {
  if (landmarker && video.readyState >= 2 && video.currentTime !== lastVideoTime) {
    lastVideoTime = video.currentTime;
    const t = performance.now();
    const res = landmarker.detectForVideo(video, t);
    inferMs = inferMs * 0.8 + (performance.now() - t) * 0.2;
    fpsN++;
    if (t - fpsT > 1000) { fps = (fpsN * 1000) / (t - fpsT); fpsN = 0; fpsT = t; }
    onPose(res, t);
  }
  if ('requestVideoFrameCallback' in video) video.requestVideoFrameCallback(loop);
  else requestAnimationFrame(loop);
}

function onPose(res, t) {
  const lm = res.landmarks && res.landmarks[0];
  const wl = res.worldLandmarks && res.worldLandmarks[0];
  if (!lm || !wl) {
    smooth = null;
    draw(null);
    if (phase === 'calib') resetCalib('몸이 안 보여', '상체와 두 팔이 화면에 들어오게 서 줘.');
    return;
  }
  smooth = { lm: smoothLm(smooth && smooth.lm, lm), wl: smoothLm(smooth && smooth.wl, wl) };
  const f = frameFeatures(smooth.lm, smooth.wl, video.videoWidth / video.videoHeight);
  if (f && SWAP) f.arms = { left: f.arms.right, right: f.arms.left };
  draw(smooth.lm);

  if (phase === 'calib') return stepCalib(f, t);
  if (phase !== 'play') return;
  for (const ev of detector.update(f, t)) {
    scene.punch(ev.hand, ev.type, ev.strength);
    $('last').textContent = `${NAMES.hand[ev.hand]} ${NAMES.type[ev.type]} · 세기 ${Math.round(ev.strength * 100)}%`;
    window.punchLog.push({ time: new Date().toISOString(), ...ev });
    if (window.punchLog.length > 100) window.punchLog.shift();
    console.log('[punch]', ev.hand, ev.type, ev.scores, ev.feats);
    $('lat').textContent = `인식 ${Math.round(ev.latency)}ms · 추론 ${Math.round(inferMs)}ms · ${Math.round(fps)}fps`;
  }
}

function resetCalib(m, s) {
  calib = { start: null, samples: [] };
  show(m, '', s);
}

function stepCalib(f, t) {
  if (!f || !f.arms.left.ok || !f.arms.right.ok) return resetCalib('두 팔이 다 보이게', '팔꿈치와 손목까지 화면에 들어와야 해. 조금 뒤로 가 봐.');
  if (calib.start === null) calib.start = t;
  const el = t - calib.start;
  show('가드 자세 잡아 봐', String(Math.max(1, Math.ceil(3 - el / 1000))), '두 주먹을 턱 앞에 붙이고 가만히.');
  if (el > 1500) calib.samples.push(f);
  if (el >= 3000) {
    if (detector.calibrate(calib.samples)) {
      phase = 'play';
      center.classList.add('hide');
      setCam(camOn);
      $('last').textContent = '펀치를 내 봐';
    } else resetCalib('다시 한 번', '가드 자세로 가만히 있어 줘.');
  }
}

function startCalib() {
  phase = 'calib';
  calib = { start: null, samples: [] };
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
      // 사람 기준 왼쪽(11,13,15)=초록, 오른쪽=주황
      octx.strokeStyle = a % 2 && b % 2 && a < 23 ? '#3f6' : !(a % 2) && !(b % 2) && a < 23 ? '#fa3' : '#fff';
      octx.beginPath();
      octx.moveTo(lm[a].x * w, lm[a].y * h);
      octx.lineTo(lm[b].x * w, lm[b].y * h);
      octx.stroke();
    }
    for (const i of [11, 12, 13, 14, 15, 16]) {
      octx.fillStyle = lm[i].visibility > 0.35 ? '#fff' : '#f33';
      octx.beginPath();
      octx.arc(lm[i].x * w, lm[i].y * h, octx.lineWidth * 1.6, 0, Math.PI * 2);
      octx.fill();
    }
  }
  const a = detector.arms;
  const last = window.punchLog[window.punchLog.length - 1];
  $('debugText').textContent =
    `L ${a.left.mode.padEnd(7)} act ${a.left.act.toFixed(2)} v ${a.left.v.toFixed(1)}\n` +
    `R ${a.right.mode.padEnd(7)} act ${a.right.act.toFixed(2)} v ${a.right.v.toFixed(1)}\n` +
    (last ? `${last.hand} ${last.type} ${JSON.stringify(last.scores)}\n${JSON.stringify(last.feats)}` : '') +
    `\n${MODEL} · ${Math.round(inferMs)}ms · ${Math.round(fps)}fps${SWAP ? ' · swap' : ''}`;
}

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
    return show('카메라를 못 켰어', '', `권한을 허용했는지 확인하고 다시 탭해 줘. (${e.name})`);
  }
  if (!landmarker) show('모델 불러오는 중…');
  await modelReady;
  startCalib();
  loop();
}

const modelReady = loadModel().then(
  () => { if (!started) show('탭해서 시작', '', '폰을 1~2m 앞에 세워 두고, 상체와 두 팔이 화면에 들어오게 서 줘. 소리를 켜 둬.'); },
  (e) => { console.error(e); show('모델을 못 불러왔어', '', String(e)); throw e; },
);
center.addEventListener('click', begin);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && started) navigator.wakeLock?.request('screen').catch(() => {});
});
