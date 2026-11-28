"use client";
import { supabase } from "@/lib/supabase";

export default function LoginPage() {
  async function signIn() {
    await supabase.auth.signInWithOAuth({ provider: "google" });
  }

  return (
    <main>
      <h1>로그인</h1>
      <button type="button" onClick={signIn}>Google로 시작하기</button>
    </main>
  );
}
