// 1인칭 샌드백 장면 (three.js)
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { OneEuro3, classifyHit, feat, sub, apply, fitMapping, TYPES } from './arm.js';
import { createArtKit } from './art.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

export function createScene(container, { onHit } = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x17191e);
  scene.fog = new THREE.Fog(0x17191e, 3, 9);

  const camera = new THREE.PerspectiveCamera(70, 1, 0.03, 30);
  const camBase = V(0, 1.62, 0.08);
  const camTarget = V(0, 1.5, -1);
  camera.position.copy(camBase);
  camera.lookAt(camTarget);

  // 조명: 체육관 천장 조명(따뜻) + 차가운 보조광 + 뒤에서 오는 테두리광(팔 윤곽) + 반사용 환경맵
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.add(new THREE.HemisphereLight(0xcfd8ff, 0x2a2018, 0.55));
  const key = new THREE.DirectionalLight(0xfff1dc, 2.2);
  key.position.set(0.8, 3.5, 1.2);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xffc49a, 1.6);
  rim.position.set(-1.5, 2.2, -2.5);
  scene.add(rim);
  const fill = new THREE.DirectionalLight(0x9fb6ff, 0.5);
  fill.position.set(2, 1, 1);
  scene.add(fill);
  const spot = new THREE.SpotLight(0xffe2b8, 14, 5, 0.6, 0.6);
  spot.position.set(0, 3.4, -0.6);
  spot.target.position.set(0, 1.4, -1.06);
  scene.add(spot, spot.target);
  const art = createArtKit();

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(20, 20), new THREE.MeshStandardMaterial({ color: 0x2a2a2f, roughness: 0.95 }));
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(20, 8), new THREE.MeshStandardMaterial({ color: 0x23252c, roughness: 1 }));
  wall.position.set(0, 4, -4);
  scene.add(wall);

  // ── 샌드백: pivot(천장 고리) → bounce(위아래) → body
  const bag = { ax: 0, wx: 0, az: 0, wz: 0, ay: 0, wy: 0, by: 0, vy: 0, flash: 0, squash: 0 };
  const pivot = new THREE.Object3D();
  pivot.position.set(0, 2.95, -1.06);
  scene.add(pivot);
  const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.5, 6), new THREE.MeshStandardMaterial({ color: 0x777777, metalness: 0.6, roughness: 0.4 }));
  rope.position.y = -0.25;
  pivot.add(rope);
  const bounce = new THREE.Object3D();
  pivot.add(bounce);
  const bagMat = new THREE.MeshPhysicalMaterial({ color: 0x1c1b1d, roughness: 0.5, bumpMap: art.leather, bumpScale: 0.8, clearcoat: 0.4, clearcoatRoughness: 0.35, emissive: 0x000000 });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 1.5, 32, 1), bagMat);
  body.position.y = -0.5 - 0.75; // 길고 낮게: 바닥이 0.95m (글러브 높이보다 충분히 아래)
  bounce.add(body);
  const bandMat = new THREE.MeshPhysicalMaterial({ color: 0x9a1018, roughness: 0.4, clearcoat: 0.5 });
  for (const y of [0.66, -0.66]) {
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.285, 0.285, 0.07, 32), bandMat);
    band.position.y = y;
    body.add(band);
  }
  const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.284, 0.284, 0.16, 32, 1, true, -0.6, 1.2), new THREE.MeshStandardMaterial({ color: 0xd9c9a0, roughness: 0.5, metalness: 0.3 }));
  stripe.rotation.y = 0;
  body.add(stripe);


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
    bagMat.emissive.setRGB(bag.flash * 0.9, bag.flash * 0.35, bag.flash * 0.2);
    body.scale.set(1 + bag.squash, 1 - bag.squash * 0.6, 1 + bag.squash);
  }

  function resize() {
    const w = container.clientWidth, h = container.clientHeight;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    // 세로 화면에서도 가로 시야 ~58°를 확보
    const vfov = (2 * Math.atan(Math.tan((29 * Math.PI) / 180) / camera.aspect) * 180) / Math.PI;
    camera.fov = Math.max(55, Math.min(95, vfov));
    camera.updateProjectionMatrix();
  }
  addEventListener('resize', resize);
  resize();

  // 환경 반사는 은은하게 (가죽·땀 광택만)
  scene.traverse((o) => { if (o.material && 'envMapIntensity' in o.material) o.material.envMapIntensity = 0.45; });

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
    camera.position.set(camBase.x + (Math.random() - 0.5) * 2 * a, camBase.y + (Math.random() - 0.5) * 2 * a, camBase.z);
    camera.lookAt(camTarget);
    camera.rotateZ((Math.random() - 0.5) * a * 1.5);
    renderer.render(scene, camera);
  });

  return { updateArm, setCalib, setPunchCalib, setHits, arms };
}
