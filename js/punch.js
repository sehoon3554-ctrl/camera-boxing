// 펀치 인식 (DOM 없음 — node 테스트 가능)
// 입력: MediaPipe Pose의 이미지 랜드마크(lm)와 월드 랜드마크(wlm)
// 좌표 규칙: lat(+) = 몸 바깥쪽, up(+) = 위, fwd(+) = 카메라 쪽(앞)

export const CONFIG = {
  onset: { d2: 0.45, fwd: 0.30, ang: 40 }, // 이 중 하나라도 넘으면 펀치 시작
  minDurMs: 70,          // 시작 후 최소 이 시간은 지켜본다
  maxDurMs: 500,         // 이 시간이 지나면 강제로 판정
  endSpeedRatio: 0.35,   // 속도가 최고 속도의 35% 밑으로 떨어지면 펀치 끝(=판정)
  minPeakAct: 1.25,      // 이보다 작은 움직임은 펀치로 안 침
  ret: { d2: 0.35, fwd: 0.18, ang: 30, frames: 2 }, // 가드 복귀 조건
  speedLo: 2, speedHi: 8, // 세기 0~1 매핑 구간 (단위: 어깨너비/초 비슷한 값)
};

export const LM = { left: { sh: 11, el: 13, wr: 15 }, right: { sh: 12, el: 14, wr: 16 } };
export const NAMES = {
  hand: { left: '왼손', right: '오른손' },
  type: { straight: '스트레이트', hook: '훅', uppercut: '어퍼컷' },
};

const c01 = (x) => Math.max(0, Math.min(1, x));
const sub3 = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const len3 = (a) => Math.hypot(a.x, a.y, a.z);
const dist3 = (a, b) => len3(sub3(a, b));
function angle3(a, b, c) {
  const u = sub3(a, b), v = sub3(c, b);
  const d = (u.x * v.x + u.y * v.y + u.z * v.z) / (len3(u) * len3(v) || 1);
  return (Math.acos(Math.max(-1, Math.min(1, d))) * 180) / Math.PI;
}

// 한 프레임에서 팔 정보 뽑기. aspect = 영상 가로/세로 (x를 세로 단위로 맞춤)
export function frameFeatures(lm, wlm, aspect = 1) {
  if (!lm || !wlm || lm.length < 17) return null;
  const P = (i) => ({ X: lm[i].x * aspect, Y: lm[i].y, v: lm[i].visibility ?? 1 });
  const ls = P(11), rs = P(12);
  if (ls.v < 0.5 || rs.v < 0.5) return null;
  const midX = (ls.X + rs.X) / 2;
  const sw2 = Math.hypot(ls.X - rs.X, ls.Y - rs.Y);
  if (sw2 < 1e-3) return null;
  const arms = {};
  for (const side of ['left', 'right']) {
    const ix = LM[side];
    const sh = P(ix.sh), el = P(ix.el), wr = P(ix.wr);
    const ws = wlm[ix.sh], we = wlm[ix.el], ww = wlm[ix.wr];
    arms[side] = {
      ok: Math.min(el.v, wr.v) > 0.35,
      s: Math.sign(sh.X - midX) || (side === 'left' ? 1 : -1), // 바깥쪽 방향 부호
      sh, el, wr,
      fwdM: ws.z - ww.z, // MediaPipe z는 카메라 쪽이 음수
      ang: angle3(ws, we, ww),
      armLenM: dist3(ws, we) + dist3(we, ww),
    };
  }
  return { midX, sw2, arms };
}

export class PunchDetector {
  constructor(cfg = CONFIG) {
    this.cfg = cfg;
    this.calib = null;
    this.arms = { left: this._newArm(), right: this._newArm() };
  }
  _newArm() {
    return { mode: 'ready', prev: null, hist: [], buf: [], t0: 0, peakV: 0, retFrames: 0, v: 0, act: 0 };
  }

  // samples: frameFeatures 배열 (가드 자세 중)
  calibrate(samples) {
    const good = samples.filter((f) => f && f.arms.left.ok && f.arms.right.ok);
    if (good.length < 8) return false;
    const avg = (fn) => good.reduce((s, f) => s + fn(f), 0) / good.length;
    const sw2 = avg((f) => f.sw2);
    const calib = { sw2, arms: {} };
    for (const side of ['left', 'right']) {
      const armLenM = avg((f) => f.arms[side].armLenM) || 0.55;
      calib.arms[side] = { armLenM };
    }
    this.calib = calib; // norm()이 calib을 쓰므로 먼저 넣고 가드값 계산
    for (const side of ['left', 'right']) {
      const ns = good.map((f) => this.norm(f, side));
      const m = (k) => ns.reduce((s, n) => s + n[k], 0) / ns.length;
      calib.arms[side].g = { lat: m('lat'), up: m('up'), elLat: m('elLat'), elUp: m('elUp'), fwd: m('fwd'), ang: m('ang') };
    }
    this.arms = { left: this._newArm(), right: this._newArm() };
    return true;
  }

  norm(f, side) {
    const a = f.arms[side], c = this.calib, sw = c.sw2;
    return {
      ok: a.ok,
      lat: (a.s * (a.wr.X - f.midX)) / sw,
      up: (a.sh.Y - a.wr.Y) / sw,
      elLat: (a.s * (a.el.X - f.midX)) / sw,
      elUp: (a.sh.Y - a.el.Y) / sw,
      fwd: a.fwdM / c.arms[side].armLenM,
      ang: a.ang,
    };
  }

  _activity(n, g) {
    const o = this.cfg.onset;
    const d2 = Math.hypot(n.lat - g.lat, n.up - g.up);
    return { d2, act: Math.max(d2 / o.d2, (n.fwd - g.fwd) / o.fwd, (n.ang - g.ang) / o.ang) };
  }

  // t: ms. 반환: 이번 프레임에 확정된 펀치 이벤트 배열
  update(f, t) {
    const events = [];
    if (!this.calib || !f) return events;
    for (const side of ['left', 'right']) {
      if (!f.arms[side].ok) continue;
      const st = this.arms[side];
      const g = this.calib.arms[side].g;
      const n = this.norm(f, side);
      n.t = t;
      const { d2, act } = this._activity(n, g);
      n.act = act;
      let v = 0;
      if (st.prev) {
        const dt = Math.max(0.01, (t - st.prev.t) / 1000);
        v = Math.hypot(n.lat - st.prev.lat, n.up - st.prev.up, 1.5 * (n.fwd - st.prev.fwd), (n.ang - st.prev.ang) / 90) / dt;
      }
      n.v = v;
      st.v = v;
      st.act = act;
      st.prev = n;
      st.hist.push(n);
      while (st.hist.length && t - st.hist[0].t > 150) st.hist.shift();

      const cfg = this.cfg;
      if (st.mode === 'ready') {
        // 가드에 가만히 있을 때 기준 자세를 천천히 따라감(몸이 조금 움직여도 버티게)
        if (act < 0.5 && v < 1) {
          const k = 0.01;
          for (const key of ['lat', 'up', 'elLat', 'elUp', 'fwd', 'ang']) g[key] += k * (n[key] - g[key]);
        }
        if (act > 1) {
          st.mode = 'punch';
          st.buf = st.hist.slice();
          st.t0 = t;
          st.peakV = v;
        }
      } else if (st.mode === 'punch') {
        st.buf.push(n);
        st.peakV = Math.max(st.peakV, v);
        const el = t - st.t0;
        if ((el >= cfg.minDurMs && v < st.peakV * cfg.endSpeedRatio) || el > cfg.maxDurMs) {
          const peakAct = Math.max(...st.buf.map((b) => b.act));
          if (peakAct >= cfg.minPeakAct) {
            const r = classify(st.buf, g);
            events.push({
              hand: side,
              type: r.type,
              strength: c01((st.peakV - cfg.speedLo) / (cfg.speedHi - cfg.speedLo)) * 0.85 + 0.15,
              latency: t - st.t0,
              scores: r.scores,
              feats: r.feats,
              peakV: st.peakV,
            });
          }
          st.mode = 'recover';
          st.retFrames = 0;
        }
      } else if (st.mode === 'recover') {
        const r = cfg.ret;
        const back = d2 < r.d2 && n.fwd - g.fwd < r.fwd && n.ang - g.ang < r.ang;
        st.retFrames = back ? st.retFrames + 1 : 0;
        if (st.retFrames >= r.frames) st.mode = 'ready';
      }
    }
    return events;
  }
}

// 궤적 전체를 보고 펀치 종류 고르기
export function classify(buf, g) {
  let maxAng = -1, maxFwd = -9, maxElUp = -9, latIn = 0, upRise = 0, latOut = 0;
  let maxLat = -9, minUp = 9;
  for (const b of buf) {
    maxLat = Math.max(maxLat, b.lat);
    latIn = Math.max(latIn, maxLat - b.lat); // 바깥→안쪽으로 쓸고 들어온 거리
    minUp = Math.min(minUp, b.up);
    upRise = Math.max(upRise, b.up - minUp); // 아래→위로 올라간 거리
    maxAng = Math.max(maxAng, b.ang);
    maxFwd = Math.max(maxFwd, b.fwd);
    maxElUp = Math.max(maxElUp, b.elUp);
    latOut = Math.max(latOut, b.lat - g.lat);
  }
  const angGain = maxAng - g.ang, fwdGain = maxFwd - g.fwd, elLift = maxElUp - g.elUp;

  let S = 0.6 * c01((maxAng - 125) / 35) + 0.6 * c01(fwdGain / 0.4) + 0.3 * c01(angGain / 60);
  let H = 1.0 * c01((latIn - 0.2) / 0.5) + 0.5 * c01(elLift / 0.4) + 0.2 * c01(latOut / 0.4);
  let U = 1.0 * c01((upRise - 0.15) / 0.5);
  const straightArm = c01((maxAng - 150) / 20);
  H -= 0.5 * straightArm; // 훅은 팔꿈치를 굽힌 채
  U -= 0.5 * straightArm + 0.4 * c01((latIn - 0.4) / 0.5);
  S -= 0.4 * c01((upRise - 0.35) / 0.4) + 0.4 * c01((latIn - 0.5) / 0.4);

  const scores = { straight: S, hook: H, uppercut: U };
  const type = Object.keys(scores).reduce((a, b) => (scores[b] > scores[a] ? b : a));
  const r2 = (x) => Math.round(x * 100) / 100;
  return {
    type,
    scores: { straight: r2(S), hook: r2(H), uppercut: r2(U) },
    feats: { maxAng: Math.round(maxAng), angGain: Math.round(angGain), fwdGain: r2(fwdGain), latIn: r2(latIn), upRise: r2(upRise), elLift: r2(elLift) },
  };
}
