// 가짜 몸 (테스트용): 월드(m) x=영상 오른쪽, y=아래, z=카메라 쪽 음수. 사람 왼쪽 = +x
const D = 1.6;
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

