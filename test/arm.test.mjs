// node test/arm.test.mjs — 가짜 몸으로 readPose/classifyHit 확인
// (실제 카메라 정확도 보장 아님: 계산이 의도대로 도는지만 확인)
import { ArmReader, classifyHit, OneEuro3 } from '../js/arm.js';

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
  for (const i of [23, 24]) w[i] = { x: i === 23 ? 0.12 : -0.12, y: 0, z: 0 }; // 엉덩이
  const lm = w.map((p) => ({ x: 0.5 + (p.x / (D + p.z * 0.15)) * 0.9, y: 0.5 + ((p.y + 0.3) / (D + p.z * 0.15)) * 0.9, visibility: 0.99 }));
  return { lm, wlm: w };
}

let fail = 0;
const check = (name, ok, info = '') => { console.log(ok ? 'PASS' : 'FAIL', name, info); if (!ok) fail++; };
const r3 = (o) => JSON.stringify(o, (k, v) => (typeof v === 'number' ? +v.toFixed(3) : v));

const GUARD = { el: [0.17, -0.25, -0.15], wr: [0.10, -0.52, -0.22] };
const STRAIGHT = { el: [0.12, -0.42, -0.30], wr: [0.06, -0.45, -0.58] }; // 카메라 쪽으로 곧게
const UPPUNCH = { el: [0.15, -0.65, -0.12], wr: [0.10, -0.95, -0.20] }; // 폰이 낮을 때처럼 화면에선 위로 뻗어 보임
const frameOf = (left) => { const f = makeFrame({ left, right: GUARD }); return { lm: f.lm, wl: f.wlm, aspect: 1 }; };

const reader = new ArmReader();
const c = reader.calibrate(Array.from({ length: 20 }, () => frameOf(GUARD)));
check('calibrate', c && c.left.lenM > 0.3 && c.left.lenM < 0.9, c && `lenM ${c.left.lenM.toFixed(3)} guard ${r3(c.left.wr)}`);
const ext = (w) => Math.hypot(w.out, w.up, w.fwd);
const g = reader.read(...Object.values(frameOf(GUARD))).arms.left.wr;
const st = reader.read(...Object.values(frameOf(STRAIGHT))).arms.left.wr;
const upp = reader.read(...Object.values(frameOf(UPPUNCH))).arms.left.wr;
check('스트레이트: 앞(fwd)이 가드보다 크게', st.fwd - g.fwd > 0.15, `guard ${r3(g)} straight ${r3(st)}`);
check('스트레이트: 팔 펴짐이 커짐', ext(st) - ext(g) > 0.15, `ext ${ext(g).toFixed(2)} → ${ext(st).toFixed(2)}`);
check('위로 뻗기: 팔 펴짐이 커짐 (앞으로 보낼 근거)', ext(upp) - ext(g) > 0.15, `ext → ${ext(upp).toFixed(2)}`);
check('가드 그대로면 거의 안 변함', Math.abs(ext(reader.read(...Object.values(frameOf(GUARD))).arms.left.wr) - ext(g)) < 0.02);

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
