// node test/arm.test.mjs — 가짜 몸으로 readPose/classifyHit 확인
// (실제 카메라 정확도 보장 아님: 계산이 의도대로 도는지만 확인)
import { readPose, calibrate, classifyHit, OneEuro3 } from '../js/arm.js';

const D = 1.6;
// 월드(m): x=영상 오른쪽, y=아래, z=카메라 쪽 음수. 사람 왼쪽 = +x
export function makeFrame(arms) {
  const w = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0 }));
  w[11] = { x: 0.18, y: -0.45, z: 0 };
  w[12] = { x: -0.18, y: -0.45, z: 0 };
  for (const [side, s] of [['left', 1], ['right', -1]]) {
    const a = arms[side];
    w[side === 'left' ? 13 : 14] = { x: s * a.el[0], y: a.el[1], z: a.el[2] };
    w[side === 'left' ? 15 : 16] = { x: s * a.wr[0], y: a.wr[1], z: a.wr[2] };
  }
  // 약한 원근: 깊이가 가까우면 조금 커짐
  const lm = w.map((p) => ({ x: 0.5 + (p.x / (D + p.z * 0.15)) * 0.9, y: 0.5 + ((p.y + 0.3) / (D + p.z * 0.15)) * 0.9, visibility: 0.99 }));
  return { lm, wlm: w };
}

let fail = 0;
const check = (name, ok, info = '') => { console.log(ok ? 'PASS' : 'FAIL', name, info); if (!ok) fail++; };

const GUARD = { el: [0.17, -0.28, -0.12], wr: [0.09, -0.55, -0.22] };
const STRAIGHT = { el: [0.10, -0.43, -0.30], wr: [0.03, -0.46, -0.58] };
for (const [name, arm] of [['guard', GUARD], ['straight', STRAIGHT]]) {
  const f = makeFrame({ left: arm, right: GUARD });
  const p = readPose(f.lm, f.wlm, 1);
  const w = p.arms.left.wr;
  // 기대값: out = wr.x - 0.18 (바깥 +), up = 0.45+wr.y 반대, fwd = -wr.z
  const exp = { out: arm.wr[0] - 0.18, up: -0.45 - arm.wr[1], fwd: -arm.wr[2] };
  const err = Math.max(Math.abs(w.out - exp.out), Math.abs(w.up - exp.up), Math.abs(w.fwd - exp.fwd));
  check(`readPose ${name} 왼손목`, err < 0.03, `got ${JSON.stringify(w, (k, v) => (typeof v === 'number' ? +v.toFixed(3) : v))} exp ${JSON.stringify(exp)}`);
  const wr = p.arms.right.wr;
  check(`readPose ${name} 오른손목(가드)`, Math.abs(wr.out - (GUARD.wr[0] - 0.18)) < 0.03 && Math.abs(wr.fwd - 0.22) < 0.03);
}

const samples = Array.from({ length: 20 }, () => { const f = makeFrame({ left: GUARD, right: GUARD }); return readPose(f.lm, f.wlm, 1); });
const c = calibrate(samples);
check('calibrate', c && Math.abs(c.left.lenM - 0.6) < 0.15, c && `lenM ${c.left.lenM.toFixed(3)}`);

// 화면 좌표 속도: 왼팔 m=-1
check('classify 스트레이트', classifyHit({ x: 0.3, y: 0.2, z: -3 }, -1) === 'straight');
check('classify 왼손 훅', classifyHit({ x: 3, y: 0.1, z: -1 }, -1) === 'hook');
check('classify 오른손 훅', classifyHit({ x: -3, y: 0.1, z: -1 }, 1) === 'hook');
check('classify 어퍼컷', classifyHit({ x: 0.2, y: 2.5, z: -1.2 }, 1) === 'uppercut');

// One Euro: 정지 떨림은 줄이고, 빠른 이동은 1~2프레임 안에 따라감
const fe = new OneEuro3(1.5, 0.6);
let raw = 0, out = 0, t = 0;
for (let i = 0; i < 60; i++) { const n = (Math.sin(i * 7.3) * 0.01); const r = fe.filter({ x: n, y: 0, z: 0 }, (t += 33)); raw += Math.abs(n); out += Math.abs(r.x); }
check('OneEuro 정지 떨림 감소', out < raw * 0.6, `${(out / raw).toFixed(2)}x`);
let r;
for (let i = 1; i <= 3; i++) r = fe.filter({ x: 0.5 * i / 3, y: 0, z: 0 }, (t += 33));
check('OneEuro 빠른 이동 추종', r.x > 0.35, `3프레임 뒤 ${r.x.toFixed(2)}/0.50`);
process.exit(fail ? 1 : 0);
