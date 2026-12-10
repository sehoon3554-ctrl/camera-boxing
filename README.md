# camera-boxing

폰 전면 카메라로 내 펀치(스트레이트·훅·어퍼컷, 왼손/오른손)를 인식해서 화면 속 샌드백을 치는 웹 게임의 **첫 인식 테스트**.

- 빌드 없음: `index.html` + `js/*.js`, three.js·MediaPipe는 CDN
- 실행: GitHub Pages(HTTPS)에서 열기. 로컬은 `python3 -m http.server` 후 `localhost`로 (카메라는 HTTPS나 localhost에서만 켜짐)
- URL 옵션: `?model=lite` (가벼운 포즈 모델), `?swap=1` (왼손/오른손이 반대로 잡힐 때)
- 분류기 테스트(가짜 데이터): `node test/punch.test.mjs`
- 콘솔에서 `punchLog` 로 최근 펀치의 점수·특징값 확인

| 파일 | 역할 |
|---|---|
| `js/punch.js` | 랜드마크 → 팔 특징값 → 펀치 시작/끝 감지 → 종류 분류 (DOM 없음) |
| `js/main.js` | 카메라, MediaPipe, 보정(가드 3초), HUD, 뼈대 표시 |
| `js/scene.js` | three.js 1인칭 팔·샌드백·화면 흔들림 |
| `js/sound.js` | WebAudio로 합성한 "퍽" 소리 |
