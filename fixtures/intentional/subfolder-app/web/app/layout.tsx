import Link from "next/link";

export const metadata = { title: "동네클래스" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <body>
        {children}
        <footer>
          <Link href="/terms">이용약관</Link>
          <Link href="/privacy">개인정보처리방침</Link>
        </footer>
      </body>
    </html>
  );
}
