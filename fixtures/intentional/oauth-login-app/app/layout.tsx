import Link from "next/link";

export const metadata = { title: "북클럽" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <body>
        {children}
        <footer>
          <Link href="/terms">이용약관</Link>
        </footer>
      </body>
    </html>
  );
}
