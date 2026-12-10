// 1인칭 샌드백 장면 (three.js)
import * as THREE from 'three';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const ease = (t) => 1 - (1 - t) * (1 - t);
const bez = (a, c, b, u) => a.clone().multiplyScalar((1 - u) ** 2).add(c.clone().multiplyScalar(2 * (1 - u) * u)).add(b.clone().multiplyScalar(u * u));

export function createScene(container, { onImpact } = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x17191e);
  scene.fog = new THREE.Fog(0x17191e, 3, 9);

  const camera = new THREE.PerspectiveCamera(70, 1, 0.03, 30);
  const camBase = V(0, 1.62, 0.08);
  const camTarget = V(0, 1.5, -1);
  camera.position.copy(camBase);
  camera.lookAt(camTarget);

  scene.add(new THREE.HemisphereLight(0xdde6ff, 0x2a2420, 0.9));
  const key = new THREE.DirectionalLight(0xffffff, 1.6);
  key.position.set(1.2, 3.5, 1.5);
  scene.add(key);
  const spot = new THREE.PointLight(0xffd9a8, 6, 4);
  spot.position.set(0, 3.2, -0.5);
  scene.add(spot);

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(20, 20), new THREE.MeshStandardMaterial({ color: 0x2a2a2f, roughness: 0.95 }));
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(20, 8), new THREE.MeshStandardMaterial({ color: 0x23252c, roughness: 1 }));
  wall.position.set(0, 4, -4);
  scene.add(wall);

  // ── 샌드백: pivot(천장 고리) → bounce(위아래) → body
  const bag = { ax: 0, wx: 0, az: 0, wz: 0, ay: 0, wy: 0, by: 0, vy: 0, flash: 0, squash: 0 };
  const pivot = new THREE.Object3D();
  pivot.position.set(0, 2.95, -1.15);
  scene.add(pivot);
  const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.55, 6), new THREE.MeshStandardMaterial({ color: 0x777777, metalness: 0.6, roughness: 0.4 }));
  rope.position.y = -0.275;
  pivot.add(rope);
  const bounce = new THREE.Object3D();
  pivot.add(bounce);
  const bagMat = new THREE.MeshStandardMaterial({ color: 0x8e2a22, roughness: 0.65, emissive: 0x000000 });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 1.15, 32, 1), bagMat);
  body.position.y = -0.55 - 0.575;
  bounce.add(body);
  const bandMat = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.8 });
  for (const y of [0.5, -0.5]) {
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.285, 0.285, 0.07, 32), bandMat);
    band.position.y = y;
    body.add(band);
  }
  const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.284, 0.284, 0.16, 32, 1, true, -0.6, 1.2), new THREE.MeshStandardMaterial({ color: 0xe8e2d0, roughness: 0.7 }));
  stripe.rotation.y = 0;
  body.add(stripe);

  // ── 팔
  const skin = new THREE.MeshStandardMaterial({ color: 0xc98c6a, roughness: 0.75 });
  const glove = new THREE.MeshStandardMaterial({ color: 0xc81e1e, roughness: 0.35, metalness: 0.05 });
  const cuffMat = new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.6 });
  const up = V(0, 1, 0);

  function makeArm(side) {
    const m = side === 'left' ? -1 : 1;
    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.044, 1, 12), skin);
    const fore = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.038, 1, 12), skin);
    const g = new THREE.Group();
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.085, 24, 18), glove);
    ball.scale.set(1, 0.92, 1.25);
    g.add(ball);
    const thumb = new THREE.Mesh(new THREE.SphereGeometry(0.034, 12, 10), glove);
    thumb.position.set(m * 0.065, 0.02, -0.02); // 뒤집힌 뒤 안쪽(몸 중심)으로 감
    g.add(thumb);
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.056, 0.06, 16), cuffMat);
    cuff.rotation.x = Math.PI / 2;
    cuff.position.z = 0.105;
    g.add(cuff);
    scene.add(upper, fore, g);
    const L1 = 0.42, L2 = 0.42;
    const S = V(m * 0.24, 1.3, -0.1);
    const guard = V(m * 0.13, 1.37, -0.44);
    // 펀치 경로 (가드 → 제어점 → 타격점), 팔꿈치 방향(pole)
    const P = {
      straight: { c: V(m * 0.09, 1.48, -0.62), hit: V(m * 0.04, 1.52, -0.83), pole: V(m * 1, -1, 0.3) },
      hook: { c: V(m * 0.62, 1.52, -0.62), hit: V(m * 0.2, 1.5, -0.84), pole: V(m * 1, 0.7, 0.1) },
      uppercut: { c: V(m * 0.1, 0.98, -0.62), hit: V(m * 0.06, 1.43, -0.82), pole: V(m * 0.4, -1, 0.7) },
    };
    const guardPole = V(m * 0.8, -1, 0.4);
    return { side, m, upper, fore, g, S, guard, P, guardPole, L1, L2, anim: null };
  }
  const arms = { left: makeArm('left'), right: makeArm('right') };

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
    const perp = pole.clone().sub(dir.clone().multiplyScalar(pole.dot(dir))).normalize();
    return { E: S.clone().addScaledVector(dir, along).addScaledVector(perp, h), G: S.clone().addScaledVector(dir, d) };
  }

  function poseArm(a, now) {
    let G = a.guard.clone().add(V(0, Math.sin(now / 420 + (a.m > 0 ? 1 : 0)) * 0.008, 0));
    let pole = a.guardPole.clone();
    const an = a.anim;
    if (an) {
      const t = now - an.start;
      const p = a.P[an.type];
      const end = bez(a.guard, p.c, p.hit, 1);
      let w;
      if (t < an.out) {
        const u = ease(t / an.out);
        G = bez(a.guard, p.c, p.hit, u);
        w = u;
      } else if (t < an.out + an.hold) {
        G = end;
        w = 1;
      } else {
        const u = ease(Math.min(1, (t - an.out - an.hold) / an.back));
        G = end.clone().lerp(a.guard, u);
        w = 1 - u;
        if (u >= 1) a.anim = null;
      }
      pole.lerp(p.pole, w);
      if (!an.hit && t >= an.out) {
        an.hit = true;
        hitBag(a.side, an.type, an.strength);
        onImpact && onImpact(a.side, an.type, an.strength);
      }
    }
    const r = solveElbow(a.S, G, pole, a.L1, a.L2);
    limb(a.upper, a.S, r.E);
    limb(a.fore, r.E, r.G);
    a.g.position.copy(r.G);
    a.g.lookAt(r.G.clone().add(r.G.clone().sub(r.E)));
    a.g.rotateY(Math.PI); // 글러브 앞(-z)이 진행 방향
  }

  function punch(side, type, strength = 0.6) {
    const s = Math.max(0.15, Math.min(1, strength));
    arms[side].anim = { type, strength: s, start: performance.now(), out: 200 - 80 * s, hold: 45, back: 260, hit: false };
  }

  // ── 타격 반응
  let shake = { amp: 0, t0: 0 };
  function hitBag(side, type, s) {
    const m = side === 'left' ? -1 : 1;
    if (type === 'straight') {
      bag.wx += 0.95 * s;
      bag.wz += -m * 0.08 * s;
    } else if (type === 'hook') {
      bag.wz += -m * 1.0 * s; // 왼손 훅 → 오른쪽으로 밀림
      bag.wy += -m * 1.8 * s;
      bag.wx += 0.2 * s;
    } else {
      bag.vy += 1.25 * s; // 위로 들썩
      bag.wx += 0.25 * s;
    }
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

  let last = performance.now();
  renderer.setAnimationLoop(() => {
    const now = performance.now();
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    stepBag(dt);
    poseArm(arms.left, now);
    poseArm(arms.right, now);
    const k = Math.max(0, 1 - (now - shake.t0) / 160);
    const a = shake.amp * k * k;
    camera.position.set(camBase.x + (Math.random() - 0.5) * 2 * a, camBase.y + (Math.random() - 0.5) * 2 * a, camBase.z);
    camera.lookAt(camTarget);
    camera.rotateZ((Math.random() - 0.5) * a * 1.5);
    renderer.render(scene, camera);
  });

  return { punch, arms };
}
