// 가짜 몸 데이터로 분류기 로직 확인: node test/punch.test.mjs
// (실제 카메라 정확도를 보장하진 않음 — 코드 경로와 규칙이 의도대로 도는지만 확인)
import { frameFeatures, PunchDetector } from '../js/punch.js';

let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5);
const D = 1.6; // 카메라까지 거리(m)

// 월드 좌표(m): x=영상 오른쪽, y=아래, z=카메라 쪽이 음수. 사람의 왼쪽 = +x (셀카 원본 영상 기준)
function makeFrame(arms, noise = 0.004) {
  const w = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0 }));
  const put = (i, p) => (w[i] = { x: p[0] + rnd() * noise, y: p[1] + rnd() * noise, z: p[2] + rnd() * noise });
  put(11, [0.18, -0.45, 0]);
  put(12, [-0.18, -0.45, 0]);
  for (const [side, s] of [['left', 1], ['right', -1]]) {
    const a = arms[side];
    put(side === 'left' ? 13 : 14, [s * a.el[0], a.el[1], a.el[2]]);
    put(side === 'left' ? 15 : 16, [s * a.wr[0], a.wr[1], a.wr[2]]);
  }
  const lm = w.map((p) => ({ x: 0.5 + (p.x / (D + p.z)) * 0.9, y: 0.5 + ((p.y + 0.3) / (D + p.z)) * 0.9, visibility: 0.99 }));
  return { lm, wlm: w };
}

const GUARD = { el: [0.17, -0.28, -0.12], wr: [0.09, -0.55, -0.22] };
const lerp = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const path = (pts, t) => {
  const n = pts.length - 1, k = Math.min(n - 1, Math.floor(t * n));
  return lerp(pts[k], pts[k + 1], t * n - k);
};
const PUNCH = {
  straight: { el: [[0.17, -0.28, -0.12], [0.10, -0.43, -0.30]], wr: [[0.09, -0.55, -0.22], [0.03, -0.46, -0.58]] },
  hook: {
    el: [[0.17, -0.28, -0.12], [0.33, -0.42, -0.08], [0.20, -0.45, -0.20]],
    wr: [[0.09, -0.55, -0.22], [0.42, -0.50, -0.28], [-0.06, -0.47, -0.36]],
  },
  uppercut: {
    el: [[0.17, -0.28, -0.12], [0.17, -0.15, -0.12], [0.15, -0.30, -0.18]],
    wr: [[0.09, -0.55, -0.22], [0.12, -0.25, -0.25], [0.05, -0.68, -0.33]],
  },
};

function run(side, type) {
  const det = new PunchDetector();
  const other = side === 'left' ? 'right' : 'left';
  const samples = [];
  for (let i = 0; i < 30; i++) {
    const f = makeFrame({ left: GUARD, right: GUARD });
    samples.push(frameFeatures(f.lm, f.wlm, 1));
  }
  if (!det.calibrate(samples)) throw new Error('calib fail');
  let t = 0;
  const ev = [];
  const step = (arm) => {
    const f = makeFrame({ [side]: arm, [other]: GUARD });
    ev.push(...det.update(frameFeatures(f.lm, f.wlm, 1), (t += 33)));
  };
  for (let i = 0; i < 10; i++) step(GUARD);
  const out = 6; // ~200ms 동안 뻗기
  for (let i = 1; i <= out; i++) {
    const u = i / out;
    step({ el: path(PUNCH[type].el, u), wr: path(PUNCH[type].wr, u) });
  }
  for (let i = 0; i < 3; i++) step({ el: path(PUNCH[type].el, 1), wr: path(PUNCH[type].wr, 1) }); // 멈춤
  for (let i = 1; i <= 6; i++) {
    const u = i / 6;
    step({ el: lerp(path(PUNCH[type].el, 1), GUARD.el, u), wr: lerp(path(PUNCH[type].wr, 1), GUARD.wr, u) });
  }
  for (let i = 0; i < 10; i++) step(GUARD);
  return ev;
}

let fail = 0;
for (const side of ['left', 'right']) {
  for (const type of ['straight', 'hook', 'uppercut']) {
    const ev = run(side, type);
    const ok = ev.length === 1 && ev[0].hand === side && ev[0].type === type;
    if (!ok) fail++;
    console.log(ok ? 'PASS' : 'FAIL', side, type, '→', ev.map((e) => `${e.hand} ${e.type} s=${e.strength.toFixed(2)} lat=${e.latency}ms ${JSON.stringify(e.scores)} ${JSON.stringify(e.feats)}`).join(' | ') || '(없음)');
  }
}

// 가드에서 살짝 흔들리기만 할 때는 펀치가 나오면 안 됨
{
  const det = new PunchDetector();
  const samples = [];
  for (let i = 0; i < 30; i++) { const f = makeFrame({ left: GUARD, right: GUARD }); samples.push(frameFeatures(f.lm, f.wlm, 1)); }
  det.calibrate(samples);
  let n = 0;
  for (let i = 0; i < 200; i++) {
    const f = makeFrame({ left: GUARD, right: GUARD }, 0.015);
    n += det.update(frameFeatures(f.lm, f.wlm, 1), i * 33).length;
  }
  console.log(n === 0 ? 'PASS' : 'FAIL', 'idle jitter → events:', n);
  if (n) fail++;
}
process.exit(fail ? 1 : 0);
