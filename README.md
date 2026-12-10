# camera-boxing

폰 전면 카메라로 내 펀치(스트레이트·훅·어퍼컷, 왼손/오른손)를 인식해서 화면 속 샌드백을 치는 웹 게임의 **첫 인식 테스트**.

- 빌드 없음: `index.html` + `js/*.js`, three.js·MediaPipe는 CDN
- 실행: GitHub Pages(HTTPS)에서 열기. 로컬은 `python3 -m http.server` 후 `localhost`로 (카메라는 HTTPS나 localhost에서만 켜짐)
- URL 옵션: `?model=full` (정확하지만 느린 포즈 모델, 기본은 lite), `?swap=1` (왼손/오른손이 반대로 잡힐 때), `?q=high|med|low` (그래픽 품질 고정, 기본은 자동)
- 테스트(가짜 데이터): `node test/arm.test.mjs`
- 콘솔에서 `hitLog` 로 최근 타격 확인

| 파일 | 역할 |
|---|---|
| `js/arm.js` | 랜드마크 → 어깨 기준 손목·팔꿈치 위치(미터), 보정, 떨림 필터, 타격 순간 펀치 종류 (DOM 없음) |
| `js/main.js` | 카메라, MediaPipe, 보정(가드 3초), HUD, 뼈대 표시 |
| `js/scene.js` | three.js 1인칭 팔(실시간 추종)·샌드백 충돌·흔들림 |
| `js/sound.js` | WebAudio로 합성한 "퍽" 소리 |
| `js/art.js` | 팔 근육 모양·피부·글러브 (모양은 코드, 가죽 표면은 스캔 텍스처) |
| `js/env.js` | 체육관 360° 사진 배경·조명, 그림자, 후처리(AO·블룸·필름), 품질 자동 조절 |

## 사용한 무료 에셋 (모두 CC0 — 출처 표기 의무 없음, 감사의 뜻으로 적음)
- 배경·조명: [Basement Boxing Ring](https://polyhaven.com/a/basement_boxing_ring) HDRI — Poly Haven → `assets/gym_bg.jpg` (2k, y=x/(1+x)로 압축한 JPG)
- 샌드백 가죽: [Fabric Leather 02](https://polyhaven.com/a/fabric_leather_02) — Poly Haven → `assets/bag_*.jpg`
- 글러브 가죽: [Leather Red 03](https://polyhaven.com/a/leather_red_03) — Poly Haven → `assets/glove_*.jpg`
