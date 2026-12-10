// 짧은 "퍽" 소리 — 파일 없이 WebAudio로 합성
export function createSound() {
  let ctx = null, noise = null;
  function unlock() {
    if (!ctx) {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      const len = Math.floor(ctx.sampleRate * 0.15);
      noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    }
    if (ctx.state === 'suspended') ctx.resume();
  }
  function hit(type, strength = 0.6) {
    if (!ctx) return;
    const t = ctx.currentTime, s = Math.max(0.2, strength);
    const out = ctx.createGain();
    out.gain.value = 0.5 + 0.5 * s;
    out.connect(ctx.destination);
    // 낮은 쿵
    const o = ctx.createOscillator(), og = ctx.createGain();
    const f0 = type === 'uppercut' ? 120 : type === 'hook' ? 140 : 160;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
    og.gain.setValueAtTime(0.9, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    o.connect(og).connect(out);
    o.start(t);
    o.stop(t + 0.18);
    // 가죽 때리는 탁 소리
    const n = ctx.createBufferSource(), lp = ctx.createBiquadFilter(), ng = ctx.createGain();
    n.buffer = noise;
    lp.type = 'lowpass';
    lp.frequency.value = 900 + 1400 * s;
    ng.gain.setValueAtTime(0.7, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    n.connect(lp).connect(ng).connect(out);
    n.start(t);
  }
  return { unlock, hit };
}
