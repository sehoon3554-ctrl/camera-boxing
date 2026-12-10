// 실사 느낌 렌더링: 실제 복싱 체육관 360° 사진(HDRI) 배경 + 그 빛으로 조명 + 그림자 + 후처리 + 품질 자동 조절
// 배경: Poly Haven "Basement Boxing Ring" (CC0). 2k HDR을 y = x/(1+x) 로 눌러 JPG(200KB)로 저장했고
//       여기서 x = y/(1-y) 로 되돌려 밝은 형광등은 다시 밝게(블룸) 씀.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

const BG_URL = new URL('../assets/gym_bg.jpg', import.meta.url).href;
const ROT = 0.13; // 배경을 돌려서 정면(샌드백 뒤)에 체육관 벽·링 코너가 오게

// 배경 구: 바닥은 실제 바닥면(y=0)에 투영 → 샌드백 그림자가 사진 바닥에 떨어지는 것처럼 보임
function skybox(tex, captureH = 1.55, radius = 9) {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { map: { value: tex }, rot: { value: ROT }, H: { value: captureH }, R: { value: radius }, gain: { value: 1 } },
    vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `
      varying vec3 vW; uniform sampler2D map; uniform float rot, H, R, gain;
      #include <common>
      void main(){
        vec3 ro = cameraPosition, rd = normalize(vW - cameraPosition), c = vec3(0.0, H, 0.0);
        vec3 oc = ro - c; float b = dot(oc, rd), cc = dot(oc, oc) - R*R; float t = -b + sqrt(max(0.0, b*b - cc));
        if (rd.y < 0.0) t = min(t, -ro.y / rd.y); // 바닥 원판
        vec3 dir = normalize(ro + rd * t - c);
        vec2 uv = equirectUv(dir); uv.x = fract(uv.x + rot);
        vec3 y = texture2D(map, uv).rgb;
        gl_FragColor = vec4(gain * y / max(vec3(0.02), 1.0 - y), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(20, 48, 24), mat);
  m.renderOrder = -1;
  m.frustumCulled = false;
  return m;
}

// 같은 사진으로 조명용 환경맵 (반사·간접광). 512x256으로 줄여 float로 복원
function envFromImage(img, renderer) {
  const W = 512, H = 256;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  g.drawImage(img, 0, 0, W, H);
  const src = g.getImageData(0, 0, W, H).data;
  const out = new Float32Array(W * H * 4);
  const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const shift = Math.round(ROT * W);
  for (let yy = 0; yy < H; yy++) for (let x = 0; x < W; x++) {
    const si = (yy * W + ((x + shift) % W)) * 4, di = ((H - 1 - yy) * W + x) * 4; // DataTexture는 아래→위
    for (let k = 0; k < 3; k++) { const y = Math.min(0.985, lin(src[si + k])); out[di + k] = y / (1 - y); }
    out[di + 3] = 1;
  }
  const t = new THREE.DataTexture(out, W, H, THREE.RGBAFormat, THREE.FloatType);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.colorSpace = THREE.LinearSRGBColorSpace;
  t.needsUpdate = true;
  const pm = new THREE.PMREMGenerator(renderer);
  const env = pm.fromEquirectangular(t).texture;
  t.dispose(); pm.dispose();
  return env;
}

export function loadGym(renderer, scene) {
  return new Promise((ok, fail) => {
    new THREE.TextureLoader().load(BG_URL, (tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.minFilter = THREE.LinearFilter; // 이음매(경도 0/360)에 밉맵 줄 안 생기게
      tex.generateMipmaps = false;
      const sky = skybox(tex);
      scene.add(sky);
      scene.background = null;
      scene.environment = envFromImage(tex.image, renderer);
      ok(sky);
    }, undefined, fail);
  });
}

// 필름 느낌 마무리: 비네팅 + 미세 그레인 + 아주 약한 색수차 (OutputPass 뒤, sRGB에서)
const FinishShader = {
  uniforms: { tDiffuse: { value: null }, time: { value: 0 }, vig: { value: 0.32 }, grain: { value: 0.035 }, ca: { value: 0.0012 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float time, vig, grain, ca; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)) + time) * 43758.5453); }
    void main(){
      vec2 d = vUv - 0.5;
      vec3 c;
      c.r = texture2D(tDiffuse, vUv + d * ca).r;
      c.g = texture2D(tDiffuse, vUv).g;
      c.b = texture2D(tDiffuse, vUv - d * ca).b;
      c *= 1.0 - vig * smoothstep(0.25, 0.85, length(d * vec2(1.0, 1.25)));
      c += (h(vUv * 1000.0) - 0.5) * grain;
      gl_FragColor = vec4(c, 1.0);
    }`,
};

// 품질 단계: high = 그림자2048 + AO + 블룸 + 마무리 / med = 그림자1024 + 블룸 + 마무리 / low = 후처리·그림자 없음
// ?q=high|med|low 로 고정, 기본은 자동(폰 med에서 시작 → 느리면 낮춤, 여유 있으면 높임).
// 인식(MediaPipe)도 GPU를 쓰므로 그림 그리는 데 프레임당 ~14ms 이상 쓰면 낮춤.
export function createRenderPipeline(renderer, scene, camera, key) {
  const qs = new URLSearchParams(location.search).get('q');
  const mobile = /Android|iPhone|iPad/i.test(navigator.userAgent);
  let tier = qs || (mobile ? 'med' : 'high');
  const auto = !qs;
  let composer = null, finish = null, w = 1, h = 1;

  function build() {
    const dpr = Math.min(devicePixelRatio, tier === 'high' ? 2 : tier === 'med' ? 1.5 : 1);
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h);
    renderer.shadowMap.enabled = tier !== 'low';
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    key.castShadow = tier !== 'low';
    const sz = tier === 'high' ? 2048 : 1024;
    if (key.shadow.mapSize.x !== sz) {
      key.shadow.mapSize.set(sz, sz);
      key.shadow.map?.dispose(); key.shadow.map = null;
    }
    scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; }); // 그림자 켜고 끄면 셰이더 다시
    composer?.dispose?.();
    composer = null;
    if (tier === 'low') return;
    const rt = new THREE.WebGLRenderTarget(w * dpr, h * dpr, { type: THREE.HalfFloatType, samples: 4 });
    composer = new EffectComposer(renderer, rt);
    composer.setPixelRatio(dpr);
    composer.setSize(w, h);
    composer.addPass(new RenderPass(scene, camera));
    if (tier === 'high') {
      const ao = new GTAOPass(scene, camera, w, h);
      ao.updateGtaoMaterial({ radius: 0.25, distanceExponent: 1, thickness: 1, scale: 1, samples: 12 });
      ao.blendIntensity = 0.9;
      composer.addPass(ao);
    }
    composer.addPass(new UnrealBloomPass(new THREE.Vector2(w, h), 0.22, 0.5, 1.6));
    composer.addPass(new OutputPass());
    finish = new ShaderPass(FinishShader);
    composer.addPass(finish);
  }

  // 프레임 시간 측정 → 단계 조절 (2초 창, 시작 직후 1.5초는 셰이더 컴파일이라 무시)
  const t0 = performance.now();
  let win = [], lastChange = t0;
  const order = ['low', 'med', 'high'];
  function adapt(frameMs) {
    if (!auto) return;
    const now = performance.now();
    if (now - t0 < 1500 || now - lastChange < 2500) return;
    win.push(frameMs);
    if (win.length < 90) return;
    const sorted = win.slice().sort((a, b) => a - b), med = sorted[win.length >> 1];
    win = [];
    const i = order.indexOf(tier);
    if (med > 24 && i > 0) { tier = order[i - 1]; lastChange = now; build(); }
    else if (med < 9 && i < 2 && tier !== 'high' && !mobile) { tier = order[i + 1]; lastChange = now; build(); }
  }

  let lastT = performance.now();
  return {
    get tier() { return tier; },
    resize(W, H) { w = W; h = H; build(); },
    render() {
      const now = performance.now();
      adapt(now - lastT);
      lastT = now;
      if (composer) {
        finish.uniforms.time.value = (now / 1000) % 100;
        composer.render();
      } else {
        renderer.render(scene, camera);
      }
    },
  };
}
