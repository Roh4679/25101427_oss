// 외부 주소 소유권 확인 (feature-tree A-1). 남의 사이트를 몰래 검사하지 못하게, 아래 둘 중 하나를 통과한 주소만 검사한다.
//   1) DNS TXT 레코드: vibescan-verify=<토큰>
//   2) 파일: https://주소/.well-known/vibescan-verify.txt 안에 <토큰>
// 참고 서비스는 체크박스뿐이라, 이 부분은 문서 7장의 개선안이다.
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { randomBytes } from 'node:crypto';
import dns from 'node:dns/promises';

// 시험에서는 환경 변수로 임시 폴더를 가리켜서 진짜 data/를 건드리지 않는다
const file = () => process.env.VIBESCAN_OWNERS ?? path.join(process.cwd(), 'data', 'state', 'owners.json');
interface Entry { token: string; verifiedAt?: string; method?: 'dns' | 'file' }
const read = (): Record<string, Entry> => (fs.existsSync(file()) ? JSON.parse(fs.readFileSync(file(), 'utf8')) : {});
const write = (all: Record<string, Entry>) => { fs.mkdirSync(path.dirname(file()), { recursive: true }); fs.writeFileSync(file(), JSON.stringify(all, null, 2)); };

export const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
// 검사 대상이 될 수 있는 외부 이름인지: IP 주소(내부망·메타데이터 주소 포함)와 점 없는 이름은 거절
export const isPublicHostname = (host: string) => !net.isIP(host.replace(/^\[|\]$/g, '')) && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(host);

export const isVerified = (host: string): boolean => LOCAL_HOSTS.has(host) || Boolean(read()[host.toLowerCase()]?.verifiedAt);

// 토큰은 주소마다 한 번 만들고 계속 쓴다 (다시 눌러도 같은 값)
export function startVerification(host: string): { token: string; dns: string; file: string; fileUrl: string } {
  host = host.toLowerCase();
  const all = read();
  const entry = (all[host] ??= { token: randomBytes(16).toString('hex') });
  write(all);
  return { token: entry.token, dns: `vibescan-verify=${entry.token}`, file: entry.token, fileUrl: `https://${host}/.well-known/vibescan-verify.txt` };
}

export interface OwnerDeps {
  fetchText: (url: string) => Promise<string>;
  resolveTxt: (host: string) => Promise<string[][]>;
}
const realDeps: OwnerDeps = {
  fetchText: async (url) => {
    const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(5000), headers: { 'User-Agent': 'VibeScan/0.1' } });
    if (res.status !== 200) return '';
    return (await res.text()).slice(0, 2000);
  },
  resolveTxt: (host) => dns.resolveTxt(host),
};

// 토큰이 DNS 또는 파일에 있는지 확인한다. 통과하면 저장하고 방법을 돌려준다.
export async function checkOwnership(host: string, deps: OwnerDeps = realDeps): Promise<'dns' | 'file' | null> {
  host = host.toLowerCase();
  const entry = read()[host];
  if (!entry || !isPublicHostname(host)) return null;
  let method: 'dns' | 'file' | null = null;
  try {
    const txt = (await deps.resolveTxt(host)).map((p) => p.join(''));
    if (txt.includes(`vibescan-verify=${entry.token}`)) method = 'dns';
  } catch { /* 레코드가 없으면 파일 방법을 본다 */ }
  if (!method) {
    try { if ((await deps.fetchText(`https://${host}/.well-known/vibescan-verify.txt`)).trim() === entry.token) method = 'file'; } catch { /* 접속 실패 */ }
  }
  if (method) { const all = read(); all[host] = { ...entry, verifiedAt: new Date().toISOString(), method }; write(all); }
  return method;
}
