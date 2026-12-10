// 선수 팔·글러브 (모양은 코드로 생성, 가죽 표면은 실제 스캔 텍스처)
// 레퍼런스: 프로 레이스업 글러브 — 광택 있는 가죽, 너클 쪽 두툼한 패딩, 몸통에 붙은 엄지, 긴 패드 커프,
//          커프 안쪽 끈 + 테이프, 흰 테두리. 팔 — 운동으로 상기된 붉은 피부, 아래팔 핏줄, 근육 굴곡, 땀 광택.
import * as THREE from 'three';

const rnd = (() => { let s = 12345; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();

function canvas(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

// ── 피부: 바탕 + 붉게 상기된 얼룩 + 미세 노이즈 + 핏줄 (u=둘레, v=길이)
function skinMaps() {
  const veins = [];
  for (let i = 0; i < 6; i++) {
    const pts = [];
    let x = rnd() * 512, y = 1024;
    while (y > 0) { pts.push([x, y]); y -= 60 + rnd() * 40; x += (rnd() - 0.5) * 70; }
    veins.push({ pts, w: 3 + rnd() * 4 });
  }
  const drawVeins = (g, style, blur) => {
    g.strokeStyle = style; g.lineCap = 'round'; g.shadowColor = style; g.shadowBlur = blur;
    for (const v of veins) {
      g.lineWidth = v.w; g.beginPath(); g.moveTo(...v.pts[0]);
      for (let i = 1; i < v.pts.length - 1; i++) g.quadraticCurveTo(...v.pts[i], (v.pts[i][0] + v.pts[i + 1][0]) / 2, (v.pts[i][1] + v.pts[i + 1][1]) / 2);
      g.stroke();
    }
    g.shadowBlur = 0;
  };
  const map = canvas(512, 1024, (g, w, h) => {
    g.fillStyle = '#8a5a46'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 110; i++) { // 상기된 붉은 얼룩
      const x = rnd() * w, y = rnd() * h, r = 40 + rnd() * 140;
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, `rgba(${170 + rnd() * 40},${50 + rnd() * 25},${45 + rnd() * 20},${0.06 + rnd() * 0.14})`);
      gr.addColorStop(1, 'rgba(200,60,50,0)');
      g.fillStyle = gr; g.fillRect(x - r, y - r, 2 * r, 2 * r);
    }
    for (let i = 0; i < 30; i++) { // 밝은 부분(근육 위 하이라이트)
      const x = rnd() * w, y = rnd() * h, r = 60 + rnd() * 120;
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, 'rgba(240,190,160,0.18)'); gr.addColorStop(1, 'rgba(240,190,160,0)');
      g.fillStyle = gr; g.fillRect(x - r, y - r, 2 * r, 2 * r);
    }
    drawVeins(g, 'rgba(110,70,95,0.30)', 6);
    const id = g.getImageData(0, 0, w, h), d = id.data;
    for (let i = 0; i < d.length; i += 4) { const n = (rnd() - 0.5) * 14; d[i] += n; d[i + 1] += n * 0.8; d[i + 2] += n * 0.8; }
    g.putImageData(id, 0, 0);
  });
  map.colorSpace = THREE.SRGBColorSpace;
  const bump = canvas(512, 1024, (g, w, h) => {
    g.fillStyle = '#808080'; g.fillRect(0, 0, w, h);
    const id = g.getImageData(0, 0, w, h), d = id.data;
    for (let i = 0; i < d.length; i += 4) { const n = 128 + (rnd() - 0.5) * 40; d[i] = d[i + 1] = d[i + 2] = n; }
    g.putImageData(id, 0, 0);
    drawVeins(g, 'rgba(255,255,255,0.9)', 4); // 핏줄이 살짝 튀어나옴
  });
  return { map, bump };
}

// ── 실사 텍스처 (assets/*_nor.jpg, *_rough.jpg) — 로딩 전에는 매끈하게 보이다가 도착하면 바로 반영
const loader = new THREE.TextureLoader();
export function pbr(name, rep = 1, repY = rep) {
  const ld = (f, srgb) => {
    const t = loader.load(new URL(`../assets/${name}_${f}.jpg`, import.meta.url).href);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(rep, repY);
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  return { nor: ld('nor'), rough: ld('rough') };
}

// ── 가죽 결 (글러브·샌드백 공용)
export function leatherBump() {
  return canvas(512, 512, (g, w, h) => {
    g.fillStyle = '#808080'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2500; i++) {
      const x = rnd() * w, y = rnd() * h, r = 2 + rnd() * 6;
      g.fillStyle = `rgba(${rnd() > 0.5 ? 255 : 0},${rnd() > 0.5 ? 255 : 0},${rnd() > 0.5 ? 255 : 0},0.06)`;
      g.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.07)';
      g.beginPath(); g.ellipse(x, y, r, r * (0.5 + rnd() * 0.5), rnd() * 3, 0, 7); g.fill();
    }
  });
}

// ── 근육 모양 팔 (y −0.5~+0.5, 반지름은 미터). profile: [[y, r]...], bulges: [{y, ang, amp, w}]
function muscleLimb(profile, bulges) {
  const pts = profile.map(([y, r]) => new THREE.Vector2(r, y));
  const geo = new THREE.LatheGeometry(pts, 40);
  const pos = geo.attributes.position, v = new THREE.Vector3();
  const rAt = (y) => {
    for (let i = 0; i < profile.length - 1; i++) {
      const [y0, r0] = profile[i], [y1, r1] = profile[i + 1];
      if (y >= y0 && y <= y1) return r0 + ((r1 - r0) * (y - y0)) / (y1 - y0 || 1);
    }
    return profile[profile.length - 1][1];
  };
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const ang = Math.atan2(v.z, v.x);
    let k = 1;
    for (const b of bulges) {
      const dy = (v.y - b.y) / b.w;
      const da = Math.cos(ang - b.ang);
      k += b.amp * Math.exp(-dy * dy) * Math.max(0, da) ** 2;
    }
    const r = Math.hypot(v.x, v.z) || rAt(v.y);
    const s = (r * k) / (r || 1);
    pos.setXYZ(i, v.x * s, v.y, v.z * s);
  }
  geo.computeVertexNormals();
  return geo;
}

// ── 프로 글러브: 앞(-z)이 주먹 방향, +z가 손목
function gloveGeometry() {
  const g = new THREE.SphereGeometry(1, 48, 36);
  const p = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    let x = v.x * 0.098, y = v.y * 0.088, z = v.z * 0.12;
    if (z < -0.075) z = -0.075 + (z + 0.075) * 0.45; // 너클 면은 납작하고 두툼하게
    if (y < -0.05) y = -0.05 + (y + 0.05) * 0.6; // 손바닥 쪽도 약간 납작
    y += 0.012 * Math.exp(-(((z + 0.04) / 0.04) ** 2)) * Math.max(0, v.y); // 너클 위 패딩 볼록
    p.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  return g;
}

export function createArtKit() {
  const skin = skinMaps();
  const leather = leatherBump();
  const skinMat = new THREE.MeshPhysicalMaterial({
    map: skin.map, bumpMap: skin.bump, bumpScale: 1.5, roughness: 0.58,
    clearcoat: 0.22, clearcoatRoughness: 0.5, // 땀 광택
    sheen: 0.15, sheenColor: new THREE.Color(0xc89080), sheenRoughness: 0.6,
  });
  skinMat.userData.env = 0.45; // 빨간 링 바닥 반사에 피부가 분홍으로 뜨지 않게
  // 피부 속으로 빛이 번지는 느낌(가짜 SSS): 비스듬한 가장자리와 그늘 쪽을 붉게
  skinMat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      float rimS = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 2.5);
      reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(0.9, 0.35, 0.25) * (0.14 * rimS + 0.02);
      reflectedLight.directDiffuse *= vec3(1.0, 0.92, 0.88);`);
  };
  // 실제 가죽 스캔 텍스처 (Poly Haven "Leather Red 03", CC0): 노멀(결) + 거칠기
  const glovePBR = pbr('glove', 2);
  const gloveMat = new THREE.MeshPhysicalMaterial({
    color: 0x8e0d15, roughness: 1, roughnessMap: glovePBR.rough, normalMap: glovePBR.nor, normalScale: new THREE.Vector2(0.9, 0.9),
    clearcoat: 0.45, clearcoatRoughness: 0.32, sheen: 0.2, sheenColor: new THREE.Color(0xff6a60), sheenRoughness: 0.5,
  });
  const whiteMat = new THREE.MeshPhysicalMaterial({ color: 0xf4f1ea, roughness: 0.45, clearcoat: 0.5, clearcoatRoughness: 0.3 });
  const tapeMat = new THREE.MeshStandardMaterial({
    roughness: 0.85,
    map: (() => {
      const t = canvas(256, 64, (g, w, h) => {
        g.fillStyle = '#efeee8'; g.fillRect(0, 0, w, h);
        g.strokeStyle = 'rgba(0,0,0,0.12)'; g.lineWidth = 2;
        for (let x = -h; x < w; x += 18) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + h, h); g.stroke(); } // 테이프 겹친 결
      });
      t.colorSpace = THREE.SRGBColorSpace;
      t.repeat.set(2, 1);
      return t;
    })(),
  });
  const laceMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 });
  const emblemMat = new THREE.MeshStandardMaterial({
    transparent: true, roughness: 0.4, polygonOffset: true, polygonOffsetFactor: -2,
    map: (() => {
      const t = canvas(256, 256, (g, w) => {
        g.clearRect(0, 0, w, w);
        g.fillStyle = '#f4f1ea'; g.beginPath(); g.arc(w / 2, w / 2, w * 0.46, 0, 7); g.fill();
        g.fillStyle = '#b4121c'; g.beginPath(); g.arc(w / 2, w / 2, w * 0.38, 0, 7); g.fill();
        g.fillStyle = '#f4f1ea'; g.font = 'bold 110px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText('CB', w / 2, w / 2 + 6);
      });
      t.colorSpace = THREE.SRGBColorSpace;
      return t;
    })(),
  });

  const upperGeo = muscleLimb(
    [[-0.5, 0.001], [-0.5, 0.082], [-0.35, 0.084], [-0.1, 0.072], [0.15, 0.068], [0.4, 0.058], [0.5, 0.055], [0.5, 0.001]],
    [{ y: -0.05, ang: 0, amp: 0.2, w: 0.2 }, { y: 0.05, ang: Math.PI, amp: 0.14, w: 0.25 }, { y: -0.4, ang: 1.6, amp: 0.12, w: 0.12 }],
  );
  const foreGeo = muscleLimb(
    [[-0.5, 0.001], [-0.5, 0.056], [-0.3, 0.07], [-0.1, 0.064], [0.2, 0.052], [0.45, 0.044], [0.5, 0.043], [0.5, 0.001]],
    [{ y: -0.28, ang: 0.6, amp: 0.2, w: 0.18 }, { y: -0.2, ang: 3.4, amp: 0.1, w: 0.22 }],
  );
  const gloveGeo = gloveGeometry();

  function makeArm(m) {
    const upper = new THREE.Mesh(upperGeo, skinMat);
    const fore = new THREE.Mesh(foreGeo, skinMat);
    const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.056, 20, 14), skinMat);
    const glove = new THREE.Group();
    glove.add(new THREE.Mesh(gloveGeo, gloveMat));
    // 몸통에 붙은 엄지 (주먹 옆, 앞쪽으로 눕힘)
    const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.03, 0.07, 8, 16), gloveMat);
    thumb.position.set(m * 0.078, -0.012, -0.015);
    thumb.rotation.set(Math.PI / 2 - 0.2, 0, m * 0.25);
    glove.add(thumb);
    // 긴 패드 커프 + 흰 테두리 + 테이프 + 끈
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.07, 0.13, 32, 1, true), gloveMat);
    cuff.rotation.x = Math.PI / 2;
    cuff.position.z = 0.14;
    glove.add(cuff);
    const tape = new THREE.Mesh(new THREE.CylinderGeometry(0.0705, 0.0715, 0.05, 32, 1, true), tapeMat);
    tape.rotation.x = Math.PI / 2;
    tape.position.z = 0.18;
    glove.add(tape);
    const trim = new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.008, 10, 40), whiteMat);
    trim.position.z = 0.205;
    glove.add(trim);
    const seam = new THREE.Mesh(new THREE.TorusGeometry(0.066, 0.004, 8, 40), whiteMat);
    seam.position.z = 0.078;
    glove.add(seam);
    for (let i = 0; i < 4; i++) { // 손바닥 쪽 끈 (X자)
      for (const s of [-1, 1]) {
        const lace = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.004, 0.004), laceMat);
        lace.position.set(0, -0.066, 0.095 + i * 0.018);
        lace.rotation.y = s * 0.7;
        glove.add(lace);
      }
    }
    const emblem = new THREE.Mesh(new THREE.CircleGeometry(0.03, 32), emblemMat);
    emblem.position.set(0, 0.0905, 0.015);
    emblem.rotation.x = -Math.PI / 2 + 0.12;
    glove.add(emblem);
    return { upper, fore, elbow, glove };
  }
  return { makeArm, leather };
}
