import type { ReactNode } from 'react';
import './globals.css';

export const metadata = { title: '배포 전 점검' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ko">
      <body>
        <header className="topbar no-print"><a href="/">배포 전 점검</a></header>
        <div className="wrap">{children}</div>
      </body>
    </html>
  );
}
