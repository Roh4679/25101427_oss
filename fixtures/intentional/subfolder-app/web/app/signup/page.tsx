"use client";
import { useState } from "react";

export default function SignupPage() {
  const [marketing, setMarketing] = useState(true);
  return (
    <form method="post" action="/api/signup">
      <label htmlFor="email">이메일</label>
      <input id="email" name="email" type="email" required />

      <label htmlFor="password">비밀번호</label>
      <input id="password" name="password" type="password" required />

      <label>
        <input type="checkbox" name="agree_privacy" required />
        [필수] 개인정보 수집·이용 동의
      </label>
      <label>
        <input type="checkbox" name="agree_marketing" checked={marketing} onChange={() => setMarketing(!marketing)} />
        [선택] 마케팅 정보 수신 동의
      </label>

      <button type="submit">가입하기</button>
    </form>
  );
}
