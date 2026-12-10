// 1인칭 샌드백 장면 (three.js)
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { OneEuro3, classifyHit, feat, sub, apply, fitMapping, TYPES } from './arm.js';
import { createArtKit, pbr } from './art.js';
import { loadGym, createRenderPipeline } from './env.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

export function createScene(container, { onHit } = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.25;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x17191e); // 체육관 사진 오기 전까지

  const camera = new THREE.PerspectiveCamera(70, 1, 0.03, 30);
  const camBase = V(0, 1.62, 0.08);
  const camTarget = V(0, 1.5, -1);
  camera.position.copy(camBase);
  camera.lookAt(camTarget);

  // 조명: 실제 체육관 사진(HDRI)이 반사·간접광을 주고, 천장 형광등 방향에 그림자 만드는 주광 + 팔 윤곽 테두리광
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture; // 사진 로딩 전 임시
  const hemi = new THREE.HemisphereLight(0xfff0e6, 0x5a2a24, 0.08); // 바닥(빨간 매트) 반사광
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0xfff4e8, 2.0); // 천장 형광등
  key.position.set(0.5, 4.2, 0.6);
  key.target.position.set(0, 1.3, -0.8);
  key.shadow.camera.left = -1.3; key.shadow.camera.right = 1.3;
  key.shadow.camera.top = 1.6; key.shadow.camera.bottom = -1.8;
  key.shadow.camera.near = 1; key.shadow.camera.far = 7;
  key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02; key.shadow.radius = 4;
  scene.add(key, key.target);
  const rim = new THREE.DirectionalLight(0xffd2b0, 1.1);
  rim.position.set(-1.5, 2.2, -2.5);
  scene.add(rim);
  const art = createArtKit();

  // 사진 바닥 위에 샌드백·팔 그림자만 얹는 투명 바닥
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), new THREE.ShadowMaterial({ opacity: 0.5 }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);
  loadGym(renderer, scene).then(() => { pmrem.dispose(); }).catch((e) => console.warn('gym bg', e));

  // ── 샌드백: pivot(천장 고리) → bounce(위아래) → body
  const bag = { ax: 0, wx: 0, az: 0, wz: 0, ay: 0, wy: 0, by: 0, vy: 0, flash: 0, squash: 0 };
  const pivot = new THREE.Object3D();
  pivot.position.set(0, 2.95, -1.06);
  scene.add(pivot);
  const bounce = new THREE.Object3D();
  pivot.add(bounce);
  // 체인 4줄 → 스위블 → 천장 (실제 헤비백 거는 방식)
  const steel = new THREE.MeshStandardMaterial({ color: 0x9a9a9a, metalness: 1, roughness: 0.35 });
  const linkGeo = new THREE.TorusGeometry(0.014, 0.0035, 6, 12);
  const LINKS = 15, chains = new THREE.InstancedMesh(linkGeo, steel, 4 * LINKS), mtx = new THREE.Matrix4();
  for (let c = 0, n = 0; c < 4; c++) {
    const a0 = (c / 4) * Math.PI * 2 + Math.PI / 4;
    const top = V(0, -0.08, 0), bot = V(Math.cos(a0) * 0.22, -0.5, Math.sin(a0) * 0.22);
    const dir = bot.clone().sub(top).normalize();
    for (let i = 0; i < LINKS; i++) {
      const pos = top.clone().lerp(bot, (i + 0.5) / LINKS);
      const qq = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), dir).multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), (i % 2) * Math.PI / 2 + a0));
      chains.setMatrixAt(n++, mtx.compose(pos, qq, V(1, 1.35, 1)));
    }
  }
  chains.castShadow = true;
  bounce.add(chains);
  const swivel = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.1, 12), steel);
  swivel.position.y = -0.04;
  bounce.add(swivel);
  const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 3, 6), steel); // 천장까지
  rope.position.y = 1.5;
  pivot.add(rope);
  // 샌드백 가죽: 실제 가죽 스캔 텍스처 (Poly Haven "Fabric Leather 02", CC0)
  const bagPBR = pbr('bag', 3, 2.5);
  const bagMat = new THREE.MeshPhysicalMaterial({
    color: 0x1a1819, roughness: 1, roughnessMap: bagPBR.rough, normalMap: bagPBR.nor, normalScale: new THREE.Vector2(0.9, 0.9),
    clearcoat: 0.35, clearcoatRoughness: 0.4, emissive: 0x000000,
  });
  // 맞은 자리가 순간 움푹 들어감 (정점 셰이더)
  const dent = { pos: { value: V(0, 0, 0.28) }, amt: { value: 0 } };
  bagMat.onBeforeCompile = (sh) => {
    sh.uniforms.dentPos = dent.pos; sh.uniforms.dentAmt = dent.amt;
    sh.vertexShader = 'uniform vec3 dentPos; uniform float dentAmt;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      { vec3 dd = position - dentPos; float f = exp(-dot(dd, dd) / 0.010);
        vec2 rn = normalize(position.xz + 1e-5); transformed.xz -= rn * dentAmt * f; }`);
  };
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 1.5, 64, 40), bagMat);
  body.castShadow = body.receiveShadow = true;
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.28, 48, 12, 0, Math.PI * 2, 0, Math.PI / 2), bagMat);
  cap.scale.y = 0.12;
  cap.position.y = 0.75;
  cap.castShadow = true;
  body.position.y = -0.5 - 0.75; // 길고 낮게: 바닥이 0.95m (글러브 높이보다 충분히 아래)
  bounce.add(body);
  body.add(cap);
  const bandMat = new THREE.MeshPhysicalMaterial({ color: 0x9a1018, roughness: 0.4, clearcoat: 0.5 });
  for (const y of [0.66, -0.66]) {
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.285, 0.285, 0.07, 32), bandMat);
    band.position.y = y;
    body.add(band);
  }



  // ── 팔: 카메라에서 읽은 내 손목·팔꿈치를 그대로 따라감
  const up = V(0, 1, 0);
  const GLOVE_R = 0.095, BAG_R = 0.28, BAG_HALF = 0.75;
  const HIT_MARGIN = (globalThis.CB_TUNE || {}).HIT_MARGIN ?? 0.04; // 판정은 눈에 보이는 것보다 4cm 너그럽게
  const REACH = 0.84; // 화면 팔 길이 (위팔+아래팔)
  const HIT_MIN_SPEED = (globalThis.CB_TUNE || {}).HIT_MIN_SPEED ?? 0.4; // m/s — 이보다 천천히 닿으면 소리 없이 그냥 닿기만
  // 보정 전(또는 펀치 6번 보정이 없을 때)의 기본 매핑.
  // 실제 영상 분석: 폰이 낮으면 정면 스트레이트가 화면에선 "위로" 뻗는 팔로 보임
  // → 방향과 상관없는 "팔 펴짐(어깨~손목 거리)"을 앞으로 나가는 양으로 쓰고, 위로 움직임은 덜 키움
  const TUNE = Object.assign({ K_XY: 1.3, K_UP: 0.6, FWD_GAIN: 1.0, EXT_GAIN: 1.0 }, globalThis.CB_TUNE || {});
  let calib = null, hitsOn = true;

  function makeArm(side) {
    const m = side === 'left' ? -1 : 1;
    const { upper, fore, elbow, glove: g } = art.makeArm(m);
    for (const o of [upper, fore, elbow, g]) o.traverse((x) => { if (x.isMesh) x.castShadow = x.receiveShadow = true; });
    scene.add(upper, fore, elbow, g);
    const S = V(m * 0.24, 1.3, -0.1);
    const guard = V(m * 0.13, 1.37, -0.44);
    const guardEl = V(m * 0.36, 1.1, -0.3);
    return {
      side, m, upper, fore, elbow, g, S, guard, guardEl, L1: REACH / 2, L2: REACH / 2,
      tG: guard.clone(), tE: guardEl.clone(), // 목표(카메라 기준)
      dG: guard.clone(), dE: guardEl.clone(), // 화면에 그리는 값
      fG: new OneEuro3(1.5, 0.6), fE: new OneEuro3(1.0, 0.4),
      prevG: null, prevT: 0, gap: 1, vel: V(0, 0, 0), touching: false, lastHit: 0, lastSeen: 0,
    };
  }
  const arms = { left: makeArm('left'), right: makeArm('right') };

  // 펀치 6번 보정에서 각 펀치 끝이 가야 할 화면 타격점 (가드 기준 변위). 살짝 샌드백 안쪽을 겨눠서
  // 펀치를 70~80%만 뻗어도 닿게 함
  function hitTargets(m) {
    const G = V(m * 0.13, 1.37, -0.44);
    const pts = { straight: V(m * 0.05, 1.43, -0.76), hook: V(m * 0.17, 1.5, -0.83), uppercut: V(m * 0.05, 1.62, -0.8) };
    const o = {};
    for (const k of TYPES) o[k] = pts[k].sub(G).toArray();
    return o;
  }

  // 내 팔 → 화면 팔: 보정 때의 가드 자세가 화면 가드 자리에 오고, 거기서 움직인 만큼 옮김
  function mapGlove(a, r) {
    const c = calib[a.side];
    if (c.M) return a.guard.clone().add(V(...apply(c.M, sub(feat(r), c.g4)))); // 펀치 6번 보정 매핑
    const g = c.wr, kz = REACH / c.lenM;
    const ext = Math.hypot(r.out, r.up, r.fwd), extG = Math.hypot(g.out, g.up, g.fwd);
    const fwd = Math.max(r.fwd - g.fwd, (ext - extG) * TUNE.EXT_GAIN);
    const du = r.up - g.up;
    return a.guard.clone().add(V(a.m * (r.out - g.out) * TUNE.K_XY, du * (du > 0 ? TUNE.K_UP : TUNE.K_XY), -fwd * kz * TUNE.FWD_GAIN));
  }
  function mapElbow(a, r) {
    // 팔꿈치는 굽는 방향(pole)으로만 쓰므로 단순하게
    const g = calib[a.side].el, kz = REACH / calib[a.side].lenM;
    return a.guardEl.clone().add(V(a.m * (r.out - g.out) * TUNE.K_XY, (r.up - g.up) * TUNE.K_XY, -(r.fwd - g.fwd) * kz));
  }
  function setCalib(c) {
    calib = c;
    for (const a of Object.values(arms)) {
      if (c[a.side]) c[a.side].g4 = feat(c[a.side].wr);
      a.fG.reset(); a.fE.reset();
      a.prevG = null; a.touching = false;
    }
  }
  // peaks: {left: {straight: 손목위치, ...}, right: {...}} → 손마다 매핑 행렬을 만듦
  function setPunchCalib(peaks) {
    for (const a of Object.values(arms)) {
      const c = calib[a.side], kz = REACH / c.lenM;
      const deltas = {};
      for (const k of TYPES) deltas[k] = sub(feat(peaks[a.side][k]), c.g4);
      const M0 = [[a.m * TUNE.K_XY, 0, 0, 0], [0, 0.8, 0, 0], [0, 0, -0.5 * kz, -0.5 * kz]];
      c.M = fitMapping(deltas, hitTargets(a.m), M0);
      c.templates = deltas;
    }
  }
  const setHits = (on) => { hitsOn = on; };

  // 카메라 프레임마다 호출. wr/el: {out, up, fwd} 미터, t: ms
  function updateArm(side, wr, el, t) {
    if (!calib) return;
    const a = arms[side];
    let G = V(...Object.values(a.fG.filter(mapGlove(a, wr), t)));
    const E = V(...Object.values(a.fE.filter(mapElbow(a, el), t)));
    const d = G.clone().sub(a.S);
    if (d.length() > REACH) G = a.S.clone().addScaledVector(d.normalize(), REACH);
    if (a.prevG) {
      const dt = Math.max(0.008, (t - a.prevT) / 1000);
      a.vel.lerp(G.clone().sub(a.prevG).divideScalar(dt), 0.7);
    }
    a.prevG = G.clone();
    a.prevT = t;
    a.tG.copy(G);
    a.tE.copy(E);
    a.lastSeen = performance.now();
    checkHit(a);
  }

  const q = new THREE.Quaternion();
  function bagLocal(p) {
    body.updateMatrixWorld();
    return body.worldToLocal(p.clone());
  }

  function checkHit(a) {
    const p = bagLocal(a.tG);
    const rad = Math.hypot(p.x, p.z);
    const inY = p.y > -BAG_HALF - GLOVE_R - HIT_MARGIN && p.y < BAG_HALF;
    a.gap = rad - BAG_R - GLOVE_R; // 디버그: 샌드백 표면까지 거리(m)
    const inside = inY && rad < BAG_R + GLOVE_R + HIT_MARGIN;
    if (inside && !a.touching) {
      a.touching = true;
      let n = rad > 1e-4 ? V(p.x / rad, 0, p.z / rad) : V(0, 0, 1);
      if (p.y < -BAG_HALF) n = V(0, -1, 0); // 밑에서 올려 침
      n.applyQuaternion(body.getWorldQuaternion(q));
      const approach = -a.vel.dot(n);
      const now = performance.now();
      if (hitsOn && approach > HIT_MIN_SPEED && now - a.lastHit > 120) {
        a.lastHit = now;
        const s = Math.min(1, (approach - HIT_MIN_SPEED) / 5) * 0.85 + 0.15;
        const type = classifyHit(a.vel, a.m);
        hitBag(a.vel, p, s);
        dent.pos.value.set(p.x / (rad || 1) * BAG_R, Math.max(-BAG_HALF, Math.min(BAG_HALF, p.y)), p.z / (rad || 1) * BAG_R);
        dent.amt.value = 0.025 + 0.035 * s;
        onHit && onHit(a.side, type, s);
      }
    } else if (!inY || rad > BAG_R + GLOVE_R + HIT_MARGIN + 0.03) {
      a.touching = false; // 떨어져야 다음 타격 인정
    }
  }

  function limb(mesh, a, b) {
    const d = b.clone().sub(a);
    mesh.position.copy(a).addScaledVector(d, 0.5);
    mesh.scale.set(1, d.length(), 1);
    mesh.quaternion.setFromUnitVectors(up, d.normalize());
  }

  function solveElbow(S, G, pole, L1, L2) {
    const d = Math.min(G.distanceTo(S), L1 + L2 - 1e-3);
    const dir = G.clone().sub(S).normalize();
    const along = (L1 * L1 - L2 * L2 + d * d) / (2 * d);
    const h = Math.sqrt(Math.max(0, L1 * L1 - along * along));
    let perp = pole.clone().sub(dir.clone().multiplyScalar(pole.dot(dir)));
    if (perp.lengthSq() < 1e-6) perp = V(0, -1, 0);
    perp.normalize();
    return { E: S.clone().addScaledVector(dir, along).addScaledVector(perp, h), G: S.clone().addScaledVector(dir, d) };
  }

  function poseArm(a, dt) {
    if (!calib || performance.now() - a.lastSeen > 500) {
      // 팔이 안 보이면 천천히 가드로
      a.tG.lerp(a.guard, 1 - Math.exp(-dt * 4));
      a.tE.lerp(a.guardEl, 1 - Math.exp(-dt * 4));
    }
    const k = 1 - Math.exp(-dt / 0.012); // 30fps 카메라 사이를 부드럽게 (≈12ms)
    a.dG.lerp(a.tG, k);
    a.dE.lerp(a.tE, k);
    // 글러브가 샌드백을 뚫고 들어가지 않게 표면에 멈춤
    const p = bagLocal(a.dG);
    const rad = Math.hypot(p.x, p.z);
    if (p.y > -BAG_HALF && p.y < BAG_HALF && rad < BAG_R + GLOVE_R && rad > 1e-4) {
      p.x *= (BAG_R + GLOVE_R) / rad;
      p.z *= (BAG_R + GLOVE_R) / rad;
      a.dG.copy(body.localToWorld(p));
    }
    const mid = a.S.clone().add(a.dG).multiplyScalar(0.5);
    const r = solveElbow(a.S, a.dG, a.dE.clone().sub(mid), a.L1, a.L2);
    limb(a.upper, a.S, r.E);
    limb(a.fore, r.E, r.G);
    a.elbow.position.copy(r.E);
    a.g.position.copy(r.G);
    a.g.lookAt(r.G.clone().add(r.G.clone().sub(r.E)));
    a.g.rotateY(Math.PI); // 글러브 앞(-z)이 진행 방향
  }

  // ── 타격 반응: 글러브 속도 방향으로 밀림
  let shake = { amp: 0, t0: 0 };
  const cl = (x, m) => Math.max(-m, Math.min(m, x));
  function hitBag(v, p, s) {
    // 무거운 샌드백: 세게 쳐도 10cm 남짓만 흔들리게 (많이 흔들리면 다음 펀치가 허공을 침)
    const c = 0.06, MAXW = 0.3;
    bag.wz = cl(bag.wz + v.x * c, MAXW); // 옆으로 밀면 옆으로
    bag.wx = cl(bag.wx - v.z * c, MAXW); // 앞으로 밀면 뒤로
    bag.wy = cl(bag.wy + (p.z * v.x - p.x * v.z) * c * 6, 1.2); // 옆면을 치면 비틀림
    if (v.y > 0) bag.vy = Math.min(0.8, bag.vy + v.y * 0.15); // 올려 치면 들썩
    bag.flash = 0.35 + 0.4 * s;
    bag.squash = 0.06 + 0.06 * s;
    shake = { amp: 0.01 + 0.022 * s, t0: performance.now() };
  }

  function stepBag(dt) {
    const spring = (th, w, k, c) => {
      w += (-k * th - c * w) * dt;
      return [th + w * dt, w];
    };
    [bag.ax, bag.wx] = spring(bag.ax, bag.wx, 7, 0.9);
    [bag.az, bag.wz] = spring(bag.az, bag.wz, 7, 0.9);
    [bag.ay, bag.wy] = spring(bag.ay, bag.wy, 9, 1.6);
    // 위로 튄 뒤 떨어짐: 아래로는 줄이 막음
    bag.vy -= 9.8 * dt;
    bag.by += bag.vy * dt;
    if (bag.by < 0) {
      bag.by = 0;
      bag.vy = Math.abs(bag.vy) > 0.4 ? -bag.vy * 0.25 : 0;
    }
    pivot.rotation.set(bag.ax, bag.ay, bag.az);
    bounce.position.y = bag.by;
    bag.flash *= Math.exp(-dt * 12);
    bag.squash *= Math.exp(-dt * 14);
    bagMat.emissive.setRGB(bag.flash * 0.12, bag.flash * 0.05, bag.flash * 0.03); // 아주 살짝만
    body.scale.set(1 + bag.squash, 1 - bag.squash * 0.6, 1 + bag.squash);
    dent.amt.value *= Math.exp(-dt * 10);
  }

  const pipe = createRenderPipeline(renderer, scene, camera, key);
  function resize() {
    const w = container.clientWidth, h = container.clientHeight;
    pipe.resize(w, h);
    camera.aspect = w / h;
    // 세로 화면에서도 가로 시야 ~58°를 확보
    const vfov = (2 * Math.atan(Math.tan((29 * Math.PI) / 180) / camera.aspect) * 180) / Math.PI;
    camera.fov = Math.max(55, Math.min(95, vfov));
    camera.updateProjectionMatrix();
  }
  addEventListener('resize', resize);
  resize();

  // 환경 반사는 은은하게 (가죽·땀 광택만)
  scene.traverse((o) => { if (o.material && 'envMapIntensity' in o.material) o.material.envMapIntensity = o.material.userData.env ?? 0.8; });

  let last = performance.now();
  renderer.setAnimationLoop(() => {
    const now = performance.now();
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    stepBag(dt);
    poseArm(arms.left, dt);
    poseArm(arms.right, dt);
    const k = Math.max(0, 1 - (now - shake.t0) / 160);
    const a = shake.amp * k * k;
    const br = now / 1000; // 숨쉬는 듯한 아주 작은 흔들림
    camera.position.set(camBase.x + Math.sin(br * 0.7) * 0.004 + (Math.random() - 0.5) * 2 * a, camBase.y + Math.sin(br * 1.6) * 0.003 + (Math.random() - 0.5) * 2 * a, camBase.z);
    camera.lookAt(camTarget);
    camera.rotateZ((Math.random() - 0.5) * a * 1.5);
    pipe.render();
  });

  return { updateArm, setCalib, setPunchCalib, setHits, arms, get quality() { return pipe.tier; } };
}
