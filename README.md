# KEW 단어카드

GitHub Pages에 올리는 정적 사이트입니다. 기록은 이 기기 브라우저(localStorage)에만 저장되고, 외부 주소로는 요청하지 않습니다.

## 파일

| 파일 | 설명 |
|---|---|
| index.html | 단원과 방법을 고르는 시작 화면 |
| study.html | 고른 단원과 방법으로 공부하는 화면 (`study.html?units=21,23&mode=ko2en`) |
| records.html | 기록 확인/초기화 |
| unit21.html ~ unit25.html, review5.html | 예전 주소. 시작 화면으로 넘어가며 해당 단원을 미리 골라 줍니다 |
| units.js | 단원 목록(manifest). 여기 적힌 데이터 파일을 순서대로 불러옵니다 |
| data-unit01.js ~ data-unit25.js | 단원별 단어와 책 문제. 1~9단원은 파일 이름에 0을 붙입니다(data-unit01.js) |
| data-review1.js ~ data-review5.js | Review 1~5 책 문제. 각 복습은 해당 다섯 단원 뒤에 나옵니다 |
| app.js | 화면 동작 |
| store.js | 기록 저장 (모든 기록 읽기/쓰기가 여기를 거칩니다) |
| style.css | 모양 |

## 단원 추가하기 (예: Unit 37)

1. `data-unit37.js` 파일을 만듭니다. `data-unit21.js`를 복사해서 내용을 바꾸면 쉽습니다. 형식:

   ```js
   (window.KEW_REGISTRY = window.KEW_REGISTRY || []).push({
     id: "37",
     label: "Unit 37",
     kind: "unit",
     words: [
       { id: 1, word: "...", pos: "n.", ko: "...", en: "...", example: "..." }
     ],
     exercises: [
       { section: "...", prompt: "...", options: ["...", "..."], answer: 0 }
     ]
   });
   ```

   - `kind`는 단어가 있는 단원이면 `"unit"`, 복습처럼 책 문제만 있으면 `"review"`입니다.
   - 복습은 `group`(예: `"31-40"`)이나 `covers`(예: `"31"`)를 넣으면 그 묶음에 들어갑니다.
   - `exercises`의 `answer`는 정답 보기의 번호(0부터)입니다.

2. `units.js`의 `window.KEW_MANIFEST` 목록에 `"data-unit37.js",` 를 한 줄 추가합니다. 목록 순서가 화면 순서입니다.

이게 전부입니다. 시작 화면은 목록을 보고 단원을 자동으로 보여 주고, 10개 단위(1-10, 11-20, 21-30 ...)로 묶습니다. 묶음마다 "이 묶음 전체 선택" 버튼이 있습니다.

## 기록

기록은 학습자 한 명의 JSON 하나로 저장되며, 단원 + 단어(책 문제는 단원 + 문제 번호)로 구분합니다. 그래서 단원을 추가해도 기존 기록은 그대로 남습니다.

## Netlify 동기화

같은 저장소를 GitHub Pages와 Netlify가 함께 씁니다.

- `*.netlify.app` 과 localhost(netlify dev)에서는 `/api/records` 로 기록을 맞춥니다. 처음 열 때 가족 코드를 한 번 묻고, 기록 확인/초기화 화면에서 바꿀 수 있습니다.
- `*.github.io` 에서는 이 기기 안에만 저장합니다. 가족 코드를 묻지 않고 `/api` 요청도 하지 않습니다.

추가 파일:

| 파일 | 설명 |
|---|---|
| netlify.toml | 배포 설정. 공개 폴더는 저장소 루트, 함수 폴더는 `netlify-functions` |
| package.json, package-lock.json | 함수가 쓰는 `@netlify/blobs` |
| netlify-functions/records.mjs | `/api/records`. Netlify Blobs 저장소 `kew-records`, 키는 학습자 이름 |

Netlify 환경 변수 `FAMILY_CODE` 에 가족 코드를 넣습니다. 코드는 파일에 적지 않습니다.
