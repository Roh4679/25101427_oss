'use client';
// 결과 화면의 눌러서 동작하는 작은 버튼들: 복사, 인쇄, 오탐/무시
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Icon } from './Icons.tsx';

// 글자 대신 아이콘만 보인다. 마우스를 올리면 label이 말풍선으로 나오고, 화면 낭독기는 label을 읽는다.
export function CopyButton({ text, label = '복사' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className="btn btn-icon" title={done ? '복사됨' : label} aria-label={done ? '복사됨' : label} onClick={async () => { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500); }}>
      <Icon name={done ? 'check' : 'copy'} />
    </button>
  );
}

export function PrintButton() {
  return <button type="button" className="btn btn-icon" title="인쇄 / PDF로 저장" aria-label="인쇄 / PDF로 저장" onClick={() => window.print()}><Icon name="print" /></button>;
}

export function IgnoreButton({ scanId, issueId, ignored }: { scanId: string; issueId: string; ignored: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button type="button" className="link-btn" disabled={busy} title="이 대상에서 이 이슈를 무시합니다 (점수에서 빠지고, 언제든 되돌릴 수 있음)" onClick={async () => {
      setBusy(true);
      await fetch('/api/ignore', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ scanId, issueId, ignored: !ignored }) });
      router.refresh();
      setBusy(false);
    }}>
      {ignored ? '무시 취소' : '오탐 신고 · 무시'}
    </button>
  );
}
