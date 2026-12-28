# 구미 급행버스 웹앱

급행1(1-1, 1-2 포함)과 급행2의 실시간 위치, 정류장별 도착 예정 시간, 출발 시간표를 한 화면에서 봅니다.

## 필요한 키

| 환경변수 | 필수 | 받는 곳 |
|---|---|---|
| `TAGO_KEY` | 예 | 공공데이터포털(data.go.kr)에서 국토교통부 TAGO 버스노선정보, 버스도착정보, 버스위치정보 3개를 활용신청한 뒤 받는 인증키 |
| `KAKAO_JS_KEY` | 아니요 | Kakao Developers에서 앱을 만들고 받는 JavaScript 키. 같은 화면에 배포된 사이트 주소를 JavaScript SDK 도메인으로 등록 |

`KAKAO_JS_KEY`가 없으면 OpenStreetMap 지도로 표시됩니다.
`TAGO_KEY`는 서버 함수에서만 쓰고 브라우저로 보내지 않습니다.

## 배포 (Netlify)

1. 이 폴더에서 `npx netlify-cli deploy --prod`를 실행하거나, GitHub에 올려 Netlify에 연결합니다.
2. Netlify 프로젝트의 환경변수에 위 키를 넣습니다. 범위에 Functions가 포함돼야 합니다.
3. 다시 배포합니다. 환경변수는 새로 배포해야 적용됩니다.

## 시간표가 바뀌면

`public/data.js`의 `times`를 고칩니다. 2026-12-28에 구미시 버스정보시스템에서 옮긴 자료입니다.
