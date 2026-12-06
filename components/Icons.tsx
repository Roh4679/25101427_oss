// 작은 선 그림 아이콘 (무채색: 글자색을 그대로 따라감). 이모티콘 대신 쓴다.
const PATHS = {
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v6" /><path d="M12 7.5v.01" /></>,
  copy: <><rect x="9" y="9" width="11" height="11" /><path d="M5 15V5h10" /></>,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  print: <><path d="M7 9V4h10v5" /><rect x="4" y="9" width="16" height="8" /><path d="M7 14h10v6H7z" /></>,
  download: <><path d="M12 4v11" /><path d="M7.5 11L12 15.5 16.5 11" /><path d="M5 20h14" /></>,
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="square" strokeLinejoin="miter" aria-hidden="true">
      {PATHS[name]}
    </svg>
  );
}
