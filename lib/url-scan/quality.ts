// A-6 보안 헤더 값 품질(HDRQ-001~003)과 HTTPS/TLS(SSL-001~005)
// 헤더 값 품질은 문서 7장의 개선안, HTTPS/TLS는 문서 3-7절의 SSL 접두사를 따랐다.
import tls from 'node:tls';
import net from 'node:net';
import type { Issue } from '../types.ts';
import type { UrlContext } from './engine.ts';
import { makeIssue } from '../catalog.ts';
import { effectiveCsp, headerCsp } from './basic.ts';

// ── CSP 값 읽기 ──
function directives(csp: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const part of csp.split(';')) {
    const [name, ...vals] = part.trim().split(/\s+/);
    if (name && !out.has(name.toLowerCase())) out.set(name.toLowerCase(), vals);
  }
  return out;
}

export async function headerQuality(ctx: UrlContext): Promise<Issue[]> {
  const issues: Issue[] = [];
  const h = ctx.root.headers;

  // CSP: 스크립트 규칙(script-src, 없으면 default-src)이 약한지
  const csp = effectiveCsp(ctx);
  if (csp) {
    const d = directives(csp);
    const script = d.get('script-src') ?? d.get('default-src');
    if (script) {
      const lower = script.map((v) => v.toLowerCase());
      const problems: string[] = [];
      // nonce·해시·strict-dynamic이 있으면 브라우저가 'unsafe-inline'을 무시하므로 문제가 아니다
      const neutralized = lower.some((v) => v.startsWith("'nonce-") || v.startsWith("'sha") || v === "'strict-dynamic'");
      if (lower.includes("'unsafe-inline'") && !neutralized) problems.push("'unsafe-inline' (화면에 끼어든 스크립트가 그대로 실행됨)");
      if (lower.includes("'unsafe-eval'")) problems.push("'unsafe-eval' (글자를 코드로 실행하는 eval 허용)");
      const wide = lower.filter((v) => v === '*' || v === 'http:' || v === 'data:');
      if (wide.length) problems.push(`${wide.join(', ')} (아무 곳의 스크립트나 허용)`);
      if (problems.length) {
        const evidence = [`${ctx.target}  →  Content-Security-Policy의 ${d.has('script-src') ? 'script-src' : 'default-src'}: ${problems.join(' / ')}`];
        if (ctx.local) evidence.push('※ 로컬 개발 서버는 개발 도구 때문에 이런 값이 필요한 경우가 많음: 배포 주소에서 다시 확인하세요');
        issues.push(makeIssue('HDRQ-001', evidence, { confidence: ctx.local ? '의심' : '확실' }));
      }
    }
  }

  // HSTS: https 주소에서만 의미가 있다 (http에서는 브라우저가 무시)
  const hsts = h.get('strict-transport-security');
  if (hsts && ctx.target.startsWith('https:')) {
    const age = Number(hsts.match(/max-age\s*=\s*"?(\d+)/i)?.[1] ?? NaN);
    if (!(age >= 15552000)) { // 6개월(180일): helmet 기본값이자 널리 쓰는 최소 기준 (문서 7장의 1년보다 완화, 이유는 아래 메시지)
      issues.push(makeIssue('HDRQ-002', [`${ctx.target}  →  Strict-Transport-Security: ${hsts}  ${Number.isNaN(age) ? '(max-age가 없음)' : age === 0 ? '(max-age=0: HSTS를 끄는 값)' : `(max-age ${age}초 = 약 ${Math.round(age / 86400)}일, 6개월 미만)`}`],
        { confidence: '확실' }));
    }
  }

  // X-Frame-Options: DENY·SAMEORIGIN만 유효. CSP의 frame-ancestors가 있으면 그쪽이 우선이라 건너뜀
  const xfo = h.get('x-frame-options');
  const ancestors = headerCsp(ctx)?.toLowerCase().includes('frame-ancestors');
  if (xfo && !ancestors && !/^\s*(deny|sameorigin)\s*$/i.test(xfo)) {
    issues.push(makeIssue('HDRQ-003', [`${ctx.target}  →  X-Frame-Options: ${xfo}  (DENY 또는 SAMEORIGIN이 아님${/allow-from/i.test(xfo) ? ': ALLOW-FROM은 최신 브라우저가 무시함' : ''})`], { confidence: '확실' }));
  }
  return issues;
}

// ── HTTPS/TLS ──
export interface TlsInfo {
  protocol: string | null; // 예: TLSv1.3
  validTo: Date | null; // 인증서 만료일
  authorized: boolean; // 브라우저가 믿는 인증서인지 (자체 서명, 이름 불일치, 만료면 false)
  authError?: string;
}

// 실제로 접속해서 인증서를 읽는다. 지금은 로컬 주소만 검사할 수 있어서 이 함수는 외부 주소가 열린 뒤에 쓰인다.
export function realTls(target: string): Promise<TlsInfo | null> {
  const url = new URL(target);
  if (url.protocol !== 'https:') return Promise.resolve(null);
  return new Promise((resolve) => {
    const socket = tls.connect({ host: url.hostname, port: Number(url.port) || 443, servername: net.isIP(url.hostname.replace(/^\[|\]$/g, '')) ? undefined : url.hostname, rejectUnauthorized: false, timeout: 5000 }, () => {
      const cert = socket.getPeerCertificate();
      resolve({
        protocol: socket.getProtocol(),
        validTo: cert?.valid_to ? new Date(cert.valid_to) : null,
        authorized: socket.authorized,
        authError: socket.authorizationError ? String(socket.authorizationError) : undefined,
      });
      socket.end();
    });
    socket.on('error', () => resolve(null));
    socket.on('timeout', () => { socket.destroy(); resolve(null); });
  });
}

const DAY = 86400000;

export async function httpsCheck(ctx: UrlContext): Promise<Issue[]> {
  if (ctx.local) return []; // 내 컴퓨터 주소는 인증서가 없는 것이 정상
  const url = new URL(ctx.target);
  if (url.protocol !== 'https:') {
    return [makeIssue('SSL-004', [`${ctx.target}  →  https가 아닌 http 주소로 접속됨 (암호화 없음)`])];
  }
  const issues: Issue[] = [];

  // http로 접속하면 https로 보내 주는지 (연결이 거절되면 문제로 보지 않음)
  try {
    const res = await ctx.get(`http://${url.hostname}/`);
    const loc = res.headers.get('location') ?? '';
    if (res.status >= 200 && res.status < 300) {
      issues.push(makeIssue('SSL-003', [`http://${url.hostname}/  →  응답 ${res.status}: https로 보내지 않고 암호화 없이 그대로 보여 줌`]));
    } else if ([301, 302, 303, 307, 308].includes(res.status) && !/^https:\/\//i.test(loc)) {
      issues.push(makeIssue('SSL-003', [`http://${url.hostname}/  →  응답 ${res.status}, Location: ${loc || '(없음)'}: https가 아닌 곳으로 보냄`]));
    }
  } catch { /* 80번 포트가 닫혀 있으면 http로는 아예 접속되지 않아 안전 */ }

  const info = await ctx.tls();
  if (info) {
    if (info.validTo) {
      const left = Math.floor((info.validTo.getTime() - Date.now()) / DAY);
      if (left < 0) issues.push(makeIssue('SSL-001', [`${url.hostname}  →  인증서가 ${-left}일 전에 만료됨 (${info.validTo.toISOString().slice(0, 10)})`]));
      else if (left <= 14) issues.push(makeIssue('SSL-001', [`${url.hostname}  →  인증서가 ${left}일 뒤 만료됨 (${info.validTo.toISOString().slice(0, 10)})`], { severity: 'medium' }));
    }
    // 만료는 위에서 이미 알렸으므로, 만료 때문이 아닌 신뢰 오류(자체 서명, 도메인 불일치)만 알린다
    if (!info.authorized && !/expired/i.test(info.authError ?? '')) {
      issues.push(makeIssue('SSL-002', [`${url.hostname}  →  브라우저가 믿지 않는 인증서 (${info.authError ?? '이유 불명'})`]));
    }
    if (info.protocol && /^(SSLv|TLSv1(\.[01])?$)/.test(info.protocol)) {
      issues.push(makeIssue('SSL-005', [`${url.hostname}  →  협상된 프로토콜: ${info.protocol}`]));
    }
  }
  return issues;
}
