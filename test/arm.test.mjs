// node test/arm.test.mjs — 가짜 몸으로 readPose/classifyHit 확인
// (실제 카메라 정확도 보장 아님: 계산이 의도대로 도는지만 확인)
import { ArmReader, classifyHit, OneEuro3, fitMapping, apply, classifyTemplate } from '../js/arm.js';

import { makeFrame } from './synth.mjs';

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
// 6번 보정 매핑: 기록한 펀치 끝이 정확히 화면 타격점으로 가고, 기본 매핑과 너무 다르지 않게
{
  const deltas = { straight: [-0.03, -0.05, 0.30, 0.28], hook: [-0.20, -0.02, 0.10, 0.12], uppercut: [-0.02, 0.15, 0.12, 0.16] };
  const targets = { straight: [0.08, 0.05, -0.32], hook: [0.07, 0.11, -0.36], uppercut: [0.07, 0.23, -0.34] };
  const M0 = [[-1.3, 0, 0, 0], [0, 1, 0, 0], [0, 0, -0.75, -0.75]];
  const M = fitMapping(deltas, targets, M0);
  const err = Math.max(...Object.keys(targets).map((k) => Math.max(...apply(M, deltas[k]).map((v, i) => Math.abs(v - targets[k][i])))));
  check('보정 매핑: 기록한 펀치 → 타격점', err < 0.05, `최대 오차 ${(err * 100).toFixed(1)}cm`);
  const g = apply(M, [0, 0, 0, 0]);
  check('보정 매핑: 가드는 가드 그대로', Math.max(...g.map(Math.abs)) < 1e-9);
  const small = apply(M, [0.01, 0.01, 0.01, 0.01]);
  check('보정 매핑: 작은 떨림은 작게', Math.hypot(...small) < 0.06, `${(Math.hypot(...small) * 100).toFixed(1)}cm`);
  // 같은 두 펀치를 거의 똑같이 친 경우(나쁜 보정)에도 폭주하지 않음
  const bad = fitMapping({ ...deltas, uppercut: [-0.03, -0.04, 0.29, 0.28] }, targets, M0);
  check('보정 매핑: 비슷한 펀치 두 개여도 안 터짐', bad.flat().every((v) => Math.abs(v) <= 4));
  check('종류: 스트레이트', classifyTemplate([-0.03, -0.04, 0.25, 0.24], [0, -0.02, 0.2, 0.2], deltas) === 'straight');
  check('종류: 훅', classifyTemplate([-0.15, 0, 0.08, 0.1], [-0.15, 0, 0.03, 0.02], deltas) === 'hook');
  check('종류: 어퍼컷', classifyTemplate([-0.02, 0.12, 0.1, 0.13], [0, 0.2, 0.05, 0.08], deltas) === 'uppercut');
}
process.exit(fail ? 1 : 0);
