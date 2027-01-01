// KEW 단어카드 단원 목록.
// 단원을 추가하려면: 1) data-unit37.js 같은 데이터 파일을 만들고  2) 아래 목록에 그 파일 이름을 한 줄 추가하세요.
// 목록 순서가 화면 순서입니다. 자세한 설명은 README.md 를 보세요.
window.KEW_MANIFEST = [
  "data-unit01.js",
  "data-unit02.js",
  "data-unit03.js",
  "data-unit04.js",
  "data-unit05.js",
  "data-review1.js",
  "data-unit06.js",
  "data-unit07.js",
  "data-unit08.js",
  "data-unit09.js",
  "data-unit10.js",
  "data-review2.js",
  "data-unit11.js",
  "data-unit12.js",
  "data-unit13.js",
  "data-unit14.js",
  "data-unit15.js",
  "data-review3.js",
  "data-unit16.js",
  "data-unit17.js",
  "data-unit18.js",
  "data-unit19.js",
  "data-unit20.js",
  "data-review4.js",
  "data-unit21.js",
  "data-unit22.js",
  "data-unit23.js",
  "data-unit24.js",
  "data-unit25.js",
  "data-review5.js",
];

// 목록에 적힌 데이터 파일을 차례대로 불러옵니다.
window.KEW_REGISTRY = window.KEW_REGISTRY || [];
for (const src of window.KEW_MANIFEST) {
  document.write('<script src="' + src + '"><\/script>');
}
