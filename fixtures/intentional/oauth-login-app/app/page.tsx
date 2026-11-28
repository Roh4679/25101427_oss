import Link from "next/link";

export default function Home() {
  return (
    <main>
      <h1>함께 읽는 북클럽</h1>
      <p>이번 달 책을 고르고 감상을 나눠요.</p>
      <Link href="/login">시작하기</Link>
    </main>
  );
}
