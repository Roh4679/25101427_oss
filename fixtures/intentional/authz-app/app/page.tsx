import Link from "next/link";

export default function Home() {
  return (
    <main>
      <h1>주문 관리</h1>
      <p>주문 내역과 영수증을 한곳에서 확인하세요.</p>
      <Link href="/terms">이용약관</Link>
    </main>
  );
}
