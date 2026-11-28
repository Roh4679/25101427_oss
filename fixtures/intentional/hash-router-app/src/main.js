// react-router 없이 해시 라우팅: 화면을 바꾸면 주소에 #/ 가 붙는다
const screens = {
  "#/": () => "<h1>여행 준비를 한곳에</h1><p>환율과 체크리스트를 확인하세요.</p>",
  "#/rates": () =>
    '<h1>오늘의 환율</h1><p style="color:#c8c8c8;background:#ffffff">Rates By Exchange Rate Today, updated every hour</p>',
  "#/about": () => "<h1>소개</h1><p>여행 도우미는 여행 준비를 돕는 개인 프로젝트입니다. 이용약관: 개인적 용도로만 사용하세요.</p>",
};

function render() {
  const screen = screens[location.hash] ?? screens["#/"];
  document.getElementById("app").innerHTML = screen();
}

document.querySelectorAll("[data-route]").forEach((button) => {
  button.addEventListener("click", () => {
    location.hash = button.dataset.route;
  });
});
window.addEventListener("hashchange", render);
render();
