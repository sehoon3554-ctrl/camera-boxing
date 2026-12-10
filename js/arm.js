// 팔 추적 (DOM 없음 — node 테스트 가능)
// MediaPipe 랜드마크 → 어깨 기준 손목·팔꿈치 위치(미터). out(+)=몸 바깥, up(+)=위, fwd(+)=카메라 쪽

export const LM = { left: { sh: 11, el: 13, wr: 15 }, right: { sh: 12, el: 14, wr: 16 } };
export const NAMES = {
  hand: { left: '왼손', right: '오른손' },
  type: { straight: '스트레이트', hook: '훅', uppercut: '어퍼컷' },
};

const dist3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

// aspect = 영상 가로/세로
export function readPose(lm, wlm, aspect = 1) {
  if (!lm || !wlm || lm.length < 17) return null;
  const P = (i) => ({ X: lm[i].x * aspect, Y: lm[i].y, v: lm[i].visibility ?? 1 });
  const ls = P(11), rs = P(12);
  if (ls.v < 0.5 || rs.v < 0.5) return null;
  const midX = (ls.X + rs.X) / 2;
  const swPx = Math.hypot(ls.X - rs.X, ls.Y - rs.Y);
  const swM = dist3(wlm[11], wlm[12]);
  if (swPx < 1e-3 || swM < 0.05) return null;
  const toM = swM / swPx; // 화면 거리 → 미터
  const arms = {};
  for (const side of ['left', 'right']) {
    const ix = LM[side];
    const sh = P(ix.sh), ws = wlm[ix.sh];
    const s = Math.sign(sh.X - midX) || (side === 'left' ? 1 : -1); // 바깥쪽 부호
    const joint = (i) => {
      const J = P(i), wj = wlm[i];
      const out = s * (J.X - sh.X) * toM;
      const up = (sh.Y - J.Y) * toM;
      // 깊이: ① 3D 거리에서 화면상 거리를 뺀 나머지 ② MediaPipe z 차이 — 둘 다 흔들려서 평균
      const d3 = dist3(ws, wj);
      const fwdA = Math.sqrt(Math.max(0, d3 * d3 - out * out - up * up));
      const fwdZ = ws.z - wj.z;
      return { out, up, fwd: 0.5 * fwdA + 0.5 * fwdZ };
    };
    const el = P(ix.el), wr = P(ix.wr);
    arms[side] = {
      ok: Math.min(el.v, wr.v) > 0.3,
      wr: joint(ix.wr),
      el: joint(ix.el),
      lenM: dist3(ws, wlm[ix.el]) + dist3(wlm[ix.el], wlm[ix.wr]),
    };
  }
  return { swM, arms };
}

// 가드 자세 샘플들 → 보정값
export function calibrate(samples) {
  const good = samples.filter((p) => p && p.arms.left.ok && p.arms.right.ok);
  if (good.length < 8) return null;
  const avg = (fn) => good.reduce((s, p) => s + fn(p), 0) / good.length;
  const vavg = (fn) => ({ out: avg((p) => fn(p).out), up: avg((p) => fn(p).up), fwd: avg((p) => fn(p).fwd) });
  const c = {};
  for (const side of ['left', 'right']) {
    c[side] = {
      lenM: avg((p) => p.arms[side].lenM) || 0.55,
      wr: vavg((p) => p.arms[side].wr),
      el: vavg((p) => p.arms[side].el),
    };
  }
  return c;
}

// 글러브가 닿는 순간의 속도(화면 좌표, m/s)로 펀치 종류 고르기
// m: 왼팔 -1, 오른팔 +1 (화면 x 방향)
export function classifyHit(v, m) {
  const scores = { straight: -v.z, hook: -m * v.x, uppercut: 1.2 * v.y };
  return Object.keys(scores).reduce((a, b) => (scores[b] > scores[a] ? b : a));
}

// One Euro 필터: 가만있을 땐 떨림을 잡고, 빠를 땐 지연 없이 따라감
export class OneEuro3 {
  constructor(minCutoff = 1.5, beta = 0.6, dCutoff = 1.2) {
    Object.assign(this, { minCutoff, beta, dCutoff, x: null, dx: { x: 0, y: 0, z: 0 }, t: 0 });
  }
  static a(cut, dt) {
    const r = 2 * Math.PI * cut * dt;
    return r / (r + 1);
  }
  filter(v, tMs) {
    if (!this.x) {
      this.x = { ...v };
      this.t = tMs;
      return { ...this.x };
    }
    const dt = Math.max(0.004, (tMs - this.t) / 1000);
    this.t = tMs;
    const ad = OneEuro3.a(this.dCutoff, dt);
    for (const k of ['x', 'y', 'z']) this.dx[k] += ad * ((v[k] - this.x[k]) / dt - this.dx[k]);
    const speed = Math.hypot(this.dx.x, this.dx.y, this.dx.z);
    const a = OneEuro3.a(this.minCutoff + this.beta * speed * 10, dt);
    for (const k of ['x', 'y', 'z']) this.x[k] += a * (v[k] - this.x[k]);
    return { ...this.x };
  }
  reset() {
    this.x = null;
  }
}
