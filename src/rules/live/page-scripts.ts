// 브라우저 안에서 실행하는 코드. 반드시 **문자열**로 둔다.
// 함수로 넘기면 tsx(esbuild keepNames)가 이름 붙은 함수에 __name()을 끼워 넣고, 브라우저에는 __name이 없어
// "ReferenceError: __name is not defined"로 멈춘다. 문자열은 트랜스파일러가 건드리지 않는다.
// 이 파일에는 page.evaluate용 문자열만 둔다 (crawl.ts가 함수를 넘기지 않는지 테스트가 확인한다).

// 제목, 본문, 비밀번호 입력란, 링크 주소와 글자 (react-router <Link>도 <a href>로 렌더링된다).
// 링크 글자는 위험한 링크(로그아웃·삭제 등)를 거르는 데만 쓴다.
export const PAGE_INFO = `(() => ({
  title: document.title,
  text: document.body ? document.body.innerText : "",
  hasPassword: document.querySelector("input[type=password]") !== null,
  links: Array.from(document.querySelectorAll("a[href]")).map(function (a) {
    return { href: a.href, text: (a.innerText || a.getAttribute("aria-label") || a.getAttribute("title") || "").slice(0, 100) };
  })
}))()`;

// 폼마다 보이는 입력란·버튼에 표시(data-vs-key)를 달고, 입력란·제출 버튼 키 목록을 돌려준다 (최대 5개 폼)
export const MARK_FORMS = `(() => {
  var id = 0;
  function visible(el) {
    var r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
  }
  return Array.from(document.querySelectorAll("form")).slice(0, 5).map(function (form) {
    var fields = Array.from(form.querySelectorAll("input:not([type=hidden]), select, textarea, button, [type=submit]")).filter(visible);
    fields.forEach(function (f) { f.setAttribute("data-vs-key", String(id++)); });
    var submit = fields.filter(function (f) { return f.matches("button:not([type=button]):not([type=reset]), input[type=submit]"); });
    return {
      keys: fields.map(function (f) { return f.getAttribute("data-vs-key"); }),
      submitKeys: submit.map(function (f) { return f.getAttribute("data-vs-key"); })
    };
  });
})()`;

export const FOCUSABLE_COUNT = `document.querySelectorAll("a, button, input, select, textarea, [tabindex]").length`;
export const BLUR_ACTIVE = `(() => { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); })()`;
export const ACTIVE_KEY = `(document.activeElement && document.activeElement.getAttribute("data-vs-key")) || null`;
