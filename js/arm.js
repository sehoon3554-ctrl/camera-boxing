// 팔 추적 (DOM 없음 — node 테스트 가능)
// MediaPipe 랜드마크 → 어깨 기준 손목·팔꿈치 위치(미터). out(+)=몸 바깥, up(+)=위, fwd(+)=카메라 쪽
//
// 앞뒤(깊이)는 MediaPipe의 z를 쓰지 않는다: 실제 영상에서 펀치를 뻗을수록 오히려 작아지는 등
// 거꾸로 움직였음. 대신 "단축(foreshortening)"을 쓴다 — 카메라 쪽을 향한 팔은 화면에서 짧아 보인다.
// 뼈 길이(위팔·아래팔)는 보정 때 가드 자세에서 재고, 화면상 길이가 그보다 짧을수록 앞으로 나간 것으로 본다.

export const LM = { left: { sh: 11, el: 13, wr: 15 }, right: { sh: 12, el: 14, wr: 16 } };
export const NAMES = {
  hand: { left: '왼손', right: '오른손' },
  type: { straight: '스트레이트', hook: '훅', uppercut: '어퍼컷' },
};

const dist3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const SIDES = ['left', 'right'];
const ADAPT = globalThis.CB_ADAPT ?? 1.0; // 보정 뒤 뼈 길이를 얼마나 늘려도 되는지 (1 = 안 늘림)

export class ArmReader {
  constructor() {
    this.sc = null; // 화면상 몸 크기 기준(어깨너비 단위), 천천히 따라감
    this.ref = null; // 보정값: 어깨너비/몸통 비율, 어깨너비(m)
    this.bone = { left: { u: 0.95, f: 0.8, uMax: 1.3, fMax: 1.1 }, right: { u: 0.95, f: 0.8, uMax: 1.3, fMax: 1.1 } };
  }

  // aspect = 영상 가로/세로
  read(lm, wlm, aspect = 1) {
    if (!lm || !wlm || lm.length < 25) return null;
    const P = (i) => ({ X: lm[i].x * aspect, Y: lm[i].y, v: lm[i].visibility ?? 1 });
    const ls = P(11), rs = P(12);
    if (ls.v < 0.5 || rs.v < 0.5) return null;
    const midX = (ls.X + rs.X) / 2, midY = (ls.Y + rs.Y) / 2;
    const sw2 = Math.hypot(ls.X - rs.X, ls.Y - rs.Y);
    if (sw2 < 1e-3) return null;
    const lh = P(23), rh = P(24);
    const torso = lh.v > 0.5 && rh.v > 0.5 ? Math.hypot(midX - (lh.X + rh.X) / 2, midY - (lh.Y + rh.Y) / 2) : 0;
    // 몸을 돌리면 어깨너비가 좁아 보이므로, 몸통 길이로 본 크기와 비교해 큰 쪽을 씀
    const raw = this.ref && this.ref.swPerTorso && torso ? Math.max(sw2, torso * this.ref.swPerTorso) : sw2;
    this.sc = this.sc ? this.sc + 0.15 * (raw - this.sc) : raw;
    const sc = this.sc;
    const swM = this.ref ? this.ref.swM : dist3(wlm[11], wlm[12]) || 0.35;
    const arms = {}, rawLen = {};
    for (const side of SIDES) {
      const ix = LM[side];
      const sh = P(ix.sh), el = P(ix.el), wr = P(ix.wr);
      const s = Math.sign(sh.X - midX) || (side === 'left' ? 1 : -1); // 바깥쪽 부호
      const lu = Math.hypot(el.X - sh.X, el.Y - sh.Y) / sc;
      const lf = Math.hypot(wr.X - el.X, wr.Y - el.Y) / sc;
      rawLen[side] = { lu, lf };
      const ok = Math.min(el.v, wr.v) > 0.3;
      const b = this.bone[side];
      if (ok && this.ref) {
        // 화면에서 더 길게 보이면 실제 뼈가 더 길다는 뜻 → 천천히 늘림(상한 있음)
        if (lu > b.u) b.u = Math.min(b.uMax, b.u + 0.1 * (lu - b.u));
        if (lf > b.f) b.f = Math.min(b.fMax, b.f + 0.1 * (lf - b.f));
      }
      const fs = (l, L) => L * (1 - Math.min(1, l / L) ** 2); // 짧아 보인 만큼 앞으로 (부드러운 근사)
      const du = fs(lu, b.u), df = fs(lf, b.f);
      const pos = (J, fwd) => ({ out: (s * (J.X - sh.X) / sc) * swM, up: ((sh.Y - J.Y) / sc) * swM, fwd: fwd * swM });
      arms[side] = { ok, el: pos(el, du), wr: pos(wr, du + df), lenM: (b.u + b.f) * swM };
    }
    return { arms, raw: { sw2, torso, swM: dist3(wlm[11], wlm[12]), len: rawLen } };
  }

  // frames: 가드 자세 중의 [{lm, wl, aspect}]. 성공하면 화면용 보정값 반환
  calibrate(frames) {
    const reads = frames.map((f) => this.read(f.lm, f.wl, f.aspect)).filter((p) => p && p.arms.left.ok && p.arms.right.ok);
    if (reads.length < 8) return null;
    const avg = (fn) => reads.reduce((s, p) => s + fn(p), 0) / reads.length;
    const withTorso = reads.filter((p) => p.raw.torso > 0);
    this.ref = {
      swM: avg((p) => p.raw.swM) || 0.35,
      swPerTorso: withTorso.length > reads.length / 2 ? withTorso.reduce((s, p) => s + p.raw.sw2 / p.raw.torso, 0) / withTorso.length : 0,
    };
    for (const side of SIDES) {
      // 가드에선 아래팔이 거의 세로(제 길이), 위팔은 약간 앞으로 → 조금 늘려 잡음
      const u = Math.max(0.85, avg((p) => p.raw.len[side].lu) * 1.1);
      const f = Math.max(0.65, avg((p) => p.raw.len[side].lf) * 1.05);
      this.bone[side] = { u, f, uMax: u * ADAPT, fMax: f * ADAPT };
    }
    // 새 기준으로 다시 읽어서 가드 위치 평균
    const again = frames.map((f) => this.read(f.lm, f.wl, f.aspect)).filter((p) => p && p.arms.left.ok && p.arms.right.ok);
    const a2 = (fn) => again.reduce((s, p) => s + fn(p), 0) / again.length;
    const v = (fn) => ({ out: a2((p) => fn(p).out), up: a2((p) => fn(p).up), fwd: a2((p) => fn(p).fwd) });
    const c = {};
    for (const side of SIDES) c[side] = { lenM: a2((p) => p.arms[side].lenM), wr: v((p) => p.arms[side].wr), el: v((p) => p.arms[side].el) };
    return c;
  }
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
      this.x = { x: v.x, y: v.y, z: v.z };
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

// ── 시작할 때 친 6번(양손 × 스트레이트·훅·어퍼컷)으로 "내 펀치 → 화면" 매핑 만들기 ──
export const TYPES = ['straight', 'hook', 'uppercut'];

// 손목 위치 → 특징 벡터 [바깥, 위, 앞, 팔 펴짐] (미터)
export function feat(w) {
  return [w.out, w.up, w.fwd, Math.hypot(w.out, w.up, w.fwd)];
}
export const sub = (a, b) => a.map((v, i) => v - b[i]);
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const norm = (a) => Math.sqrt(dot(a, a));
export const fnorm = norm;

function inv(A) {
  const n = A.length, M = A.map((r, i) => [...r, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    const d = M[c][c] || 1e-9;
    for (let j = 0; j < 2 * n; j++) M[c][j] /= d;
    for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c]; for (let j = 0; j < 2 * n; j++) M[r][j] -= f * M[c][j]; }
  }
  return M.map((r) => r.slice(n));
}

// deltas: {straight,hook,uppercut} → 4차원 (가드 대비 펀치 끝 특징)
// targets: {..} → 3차원 (화면 가드 대비 타격점)
// M0: 3×4 기본 매핑, lam: 기본 매핑 쪽으로 당기는 정도
// 반환 M (3×4): 화면 변위 = M · 특징 변위.  (S Tᵀ + λ M0)(T Tᵀ + λ I)⁻¹
export function fitMapping(deltas, targets, M0, lam = 0.004, maxGain = 4) {
  const T = TYPES.map((k) => deltas[k]), S = TYPES.map((k) => targets[k]);
  const TT = [0, 1, 2, 3].map((i) => [0, 1, 2, 3].map((j) => T.reduce((s, t) => s + t[i] * t[j], 0) + (i === j ? lam : 0)));
  const ST = [0, 1, 2].map((i) => [0, 1, 2, 3].map((j) => S.reduce((s, sv, k) => s + sv[i] * T[k][j], 0) + lam * M0[i][j]));
  const Ti = inv(TT);
  return ST.map((row) => [0, 1, 2, 3].map((j) => Math.max(-maxGain, Math.min(maxGain, row.reduce((s, v, k) => s + v * Ti[k][j], 0)))));
}
export const apply = (M, d) => M.map((row) => dot(row, d));

// 맞는 순간 어떤 펀치였는지: 지금 위치와 최근 움직임 방향이 어느 펀치 기록과 가장 닮았나
export function classifyTemplate(dNow, dMove, templates) {
  const cos = (a, b) => dot(a, b) / ((norm(a) * norm(b)) || 1);
  let best = null, bs = -9;
  for (const k of TYPES) {
    const s = cos(dNow, templates[k]) + 0.6 * cos(dMove, templates[k]);
    if (s > bs) { bs = s; best = k; }
  }
  return best;
}
