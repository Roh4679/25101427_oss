// A-5 법 검사 (규칙 기반): 처리방침 링크·내용, 동의 구조, 수집 항목 대조, 외부 전송 대조, 동의 전 추적 스크립트
// 문서에 없는 신규 기능이라 feature-tree.txt A-5 설명을 기준으로 만들었다.
// 법 판단은 "위반 가능성"만 알려 준다. 글자를 찾는 방식이라 틀릴 수 있어서, 확신 못 하는 것은 "의심"으로 낸다.
// 화면 글만 본다: 자바스크립트가 나중에 그리는 화면(SPA)은 못 본다.
import type { Issue } from '../types.ts';
import type { UrlContext, Probe } from './engine.ts';
import { makeIssue } from '../catalog.ts';
import { isHtmlPage } from '../filters.ts';
import { SERVICES, POLICY_ITEMS, FIELD_KINDS, type Service } from '../dictionaries.ts';

// 화면에 실제로 보이는 글만: 스크립트·스타일·주석·코드 블록·숨김 요소(hidden, display:none)는 뺀다. 정규식이라 같은 태그가 겹쳐 있으면 정확하지 않을 수 있다.
const HIDDEN = /<([a-z][a-z0-9]*)\b[^>]*(?:\shidden(?=[\s=>])|style\s*=\s*["'][^"']*display\s*:\s*none)[^>]*>[\s\S]*?<\/\1>/gi;
const strip = (html: string) =>
  html.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<pre\b[^>]*>\s*<code[\s\S]*?<\/pre>/gi, ' ').replace(/<code\b[\s\S]*?<\/code>/gi, ' ').replace(HIDDEN, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
const attr = (tag: string, name: string) => tag.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, 'i'))?.[1] ?? '';

// 자바스크립트가 나중에 그리는 빈 화면인지 (정적 화면 글로는 판단할 수 없음)
const isShell = (html: string) => /<div\s+id=["'](root|app|__next)["']\s*>\s*<\/div>/i.test(html);

// ── 처리방침 찾기 ──
const POLICY_LINK_TEXT = /개인\s*정보\s*(처리|취급)?\s*방침|privacy/i;
const POLICY_HREF = /privacy|개인정보/i;
const COMMON_PATHS = ['/privacy', '/privacy-policy', '/policy', '/privacy.html', '/legal/privacy', '/terms/privacy'];

function policyLinks(html: string, base: string): URL[] {
  const out: URL[] = [];
  for (const m of html.matchAll(/<a\b[^>]*?href=["']([^"'#][^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    if (/^(mailto|tel|javascript):/i.test(m[1])) continue;
    if (!POLICY_LINK_TEXT.test(strip(m[2])) && !POLICY_HREF.test(m[1])) continue;
    try { out.push(new URL(m[1], base)); } catch { /* 잘못된 주소는 건너뜀 */ }
  }
  return out;
}

interface Policy {
  linked: boolean; // 화면에 링크가 있는지
  external?: string; // 다른 사이트의 처리방침 링크 (요청하지 않음)
  page?: { url: string; text: string }; // 읽어 온 처리방침
  dead?: Probe; // 링크는 있는데 열리지 않음
  foundAt?: string; // 링크는 없지만 이 주소에는 처리방침이 있음
}

async function findPolicy(ctx: UrlContext, html: string): Promise<Policy> {
  const origin = new URL(ctx.target).origin;
  const links = policyLinks(html, ctx.target);
  const same = links.filter((u) => u.origin === origin);
  const external = links.find((u) => u.origin !== origin)?.href;
  const open = (p: Probe) => p.exists && isHtmlPage(p.headers.get('content-type'), p.body);
  // 처리방침 페이지가 자바스크립트로 그리는 빈 화면이면 브라우저로 열어 읽는다. 브라우저가 없으면 글을 읽을 수 없으니 text를 비워 두고(내용 검사 건너뜀) "항목이 없다"고 잘못 말하지 않는다
  const read = async (p: Probe) => ({ url: p.url, text: isShell(p.body) ? strip((await ctx.viewAt(p.url))?.html ?? '') : strip(p.body) });

  if (same.length) {
    const tried = await ctx.probeAll([...new Set(same.map((u) => u.pathname + u.search))]);
    const ok = tried.find(open);
    if (ok) return { linked: true, page: await read(ok) };
    return { linked: true, external, dead: tried[0] };
  }
  if (external) return { linked: true, external };

  // 링크가 없으면 흔한 주소에 페이지가 있는지 본다 (내용 검사와 "연결만 하면 됨" 안내용)
  const found = (await ctx.probeAll(COMMON_PATHS)).find(open);
  return found ? { linked: false, page: await read(found), foundAt: new URL(found.url).pathname } : { linked: false };
}

// ── 화면 읽기: 동의 체크박스, 입력칸, 외부 서비스 ──
interface Checkbox { text: string; checked: boolean; consent: boolean }

function checkboxes(html: string): Checkbox[] {
  const out: Checkbox[] = [];
  for (const m of html.matchAll(/<label\b[^>]*>([\s\S]*?)<\/label>/gi)) {
    const box = m[1].match(/<input\b[^>]*type\s*=\s*["']?checkbox["']?[^>]*>/i);
    if (!box) continue;
    const text = strip(m[1].replace(/<input\b[^>]*>/gi, ''));
    out.push({ text, checked: /\schecked(\s|=|\/|>)/i.test(box[0]), consent: /동의|agree|consent/i.test(text) });
  }
  return out;
}

// 폼 안의 입력칸이 받는 개인정보 종류 (이름·type·id·autocomplete로 알아봄)
function collectedKinds(html: string): { label: string; kind: string; via: string }[] {
  const found = new Map<string, { label: string; kind: string; via: string }>();
  for (const form of html.matchAll(/<form\b[\s\S]*?<\/form>/gi)) {
    for (const tag of form[0].matchAll(/<input\b[^>]*>/gi)) {
      const type = attr(tag[0], 'type').toLowerCase();
      if (['hidden', 'checkbox', 'radio', 'submit', 'button', 'password'].includes(type)) continue;
      const names = [attr(tag[0], 'name'), attr(tag[0], 'id'), attr(tag[0], 'autocomplete'), type];
      const kind = FIELD_KINDS.find((k) => names.some((n) => n && k.field.test(n)));
      if (kind && !found.has(kind.kind)) found.set(kind.kind, { label: kind.label, kind: kind.kind, via: attr(tag[0], 'name') || type });
    }
  }
  return [...found.values()];
}

// 화면과 스크립트에서 쓰이는 외부 서비스
function usedServices(sources: Map<string, string>): { service: Service; where: string }[] {
  const out: { service: Service; where: string }[] = [];
  for (const service of SERVICES) {
    for (const [url, text] of sources) {
      if (service.domains.some((d) => text.includes(d))) { out.push({ service, where: url }); break; }
    }
  }
  return out;
}

const MARKETING = /마케팅|광고|홍보|이벤트|프로모션/;
const LEGAL = /약관|개인\s*정보/;

export async function lawChecks(ctx: UrlContext): Promise<Issue[]> {
  const issues: Issue[] = [];
  // 브라우저로 열어 본 화면이 있으면 그것을 기준으로 본다 (자바스크립트가 그린 링크·폼·동의칸까지 보임)
  const view = await ctx.view();
  const html = view?.html ?? ctx.html;
  const policy = await findPolicy(ctx, html);

  const sources = new Map<string, string>([[ctx.target, ctx.html]]);
  if (view) {
    sources.set(`${ctx.target} (실행 후 화면)`, view.html);
    sources.set('브라우저가 연 요청', view.requests.map((r) => r.url).join('\n'));
  }
  for (const s of await ctx.scripts()) sources.set(s.url, s.body);
  const services = usedServices(sources);
  const fields = collectedKinds(html);
  const shell = !view && isShell(ctx.html);
  // 개인정보를 받거나 외부로 보내는 것이 보이면 처리방침이 필요하다. 정적 소개 페이지는 안 걸림.
  const collects = fields.length > 0 || services.length > 0 || /type\s*=\s*["']?password/i.test(html);

  // 1) 처리방침 링크
  if (!policy.linked && (collects || shell)) {
    const evidence = [`${ctx.target}  →  화면에서 개인정보 처리방침 링크를 찾지 못함`];
    if (policy.foundAt) evidence.push(`참고: ${policy.foundAt} 주소에는 처리방침 페이지가 있음 (화면에 연결만 하면 됨)`);
    if (collects) evidence.push(`개인정보를 받는 것으로 보임: ${[...fields.map((f) => f.label), ...services.map((s) => `${s.service.name} 연동`)].join(', ') || '비밀번호 입력칸'}`);
    if (shell) evidence.push('※ 자바스크립트로 화면을 그리는 사이트라서 링크가 실제로는 있을 수 있음: 브라우저에서 직접 확인하세요');
    issues.push(makeIssue('LAW-PRIVACY-001', evidence, { confidence: shell ? '의심' : '확실' }));
  } else if (policy.dead) {
    const d = policy.dead;
    issues.push(makeIssue('LAW-PRIVACY-001', [`${d.url}  →  처리방침 링크는 있지만 페이지가 열리지 않음 (응답 ${d.status})`], {
      confidence: d.status === 200 ? '의심' : '확실',
    }));
  }

  // 2~4) 처리방침 내용을 읽을 수 있을 때만: 필수 항목, 수집 항목, 외부 서비스 대조
  const text = policy.page?.text;
  if (text && policy.page) {
    const missing = POLICY_ITEMS.filter((i) => !i.re.test(text)).map((i) => i.label);
    if (missing.length) {
      issues.push(makeIssue('LAW-PRIVACY-002', [
        `${policy.page.url}  →  없는 항목: ${missing.join(', ')}`,
        '※ 제목 글자만 확인함: 다른 표현으로 적었다면 오탐일 수 있고, 내용이 충분한지는 AI 진단으로 확인하세요',
      ]));
    }

    const notListed = fields.filter((f) => !FIELD_KINDS.find((k) => k.kind === f.kind)!.policy.test(text));
    if (notListed.length) {
      issues.push(makeIssue('LAW-COLLECT-001', notListed.map((f) => `입력칸 ${f.via}  →  ${f.label}을(를) 받지만 처리방침의 수집 항목에 없음`)));
    }

    const transfer: string[] = [];
    for (const { service, where } of services) {
      const named = service.aliases.some((a) => text.toLowerCase().includes(a.toLowerCase()));
      const overseas = /국외|해외|overseas|cross-?border/i.test(text);
      if (!named) transfer.push(`${where}  →  ${service.name}(${service.country}) 사용, 처리방침에 이름이 없음`);
      else if (service.foreign && !overseas) transfer.push(`${where}  →  ${service.name}(${service.country}) 사용, 처리방침에 국외 이전 내용이 없음`);
    }
    if (transfer.length) issues.push(makeIssue('LAW-TRANSFER-001', transfer));
  }

  // 5) 동의 구조
  const boxes = checkboxes(html);
  const pre = boxes.filter((b) => b.consent && b.checked);
  if (pre.length) issues.push(makeIssue('LAW-CONSENT-001', pre.map((b) => `"${b.text.slice(0, 60)}"  →  처음부터 체크되어 있음`)));
  const bundled = boxes.filter((b) => b.consent && LEGAL.test(b.text) && MARKETING.test(b.text));
  if (bundled.length) issues.push(makeIssue('LAW-CONSENT-002', bundled.map((b) => `"${b.text.slice(0, 70)}"  →  필수 동의와 마케팅(선택) 동의가 한 칸에 묶임`)));

  // 6) 동의 전 추적 스크립트: 화면에 처음부터 들어 있으면 동의 확인 전에 로드될 수 있다
  // 브라우저로 열어 봤다면 실제로 나간 요청만 본다 (동의 전에는 스크립트를 붙이지 않게 막아 둔 사이트는 걸리지 않음)
  const requested = view?.requests.map((r) => r.url).join('\n') ?? '';
  // 정적 화면에서는 type="text/plain"으로 막아 둔 스크립트(동의 관리 도구가 쓰는 방식)는 실행되지 않으므로 뺀다
  const live = ctx.html.replace(/<script\b[^>]*type\s*=\s*["']text\/plain["'][^>]*>[\s\S]*?<\/script>/gi, ' ');
  const trackers = services.filter((s) => s.service.tracker && s.service.domains.some((d) => (view ? requested : live).includes(d)));
  if (view && trackers.length) {
    issues.push(makeIssue('LAW-TRACK-001', [
      ...trackers.map((t) => `${ctx.target}  →  화면을 열자마자 ${t.service.name} 서버로 요청이 나감 (아무것도 누르기 전)`),
      '※ 브라우저로 직접 열어 본 결과입니다. 추적 서비스로 가는 요청은 실제로 보내지 않고 막았습니다. 필수 서비스이거나 동의 없이 써도 되는 용도인지는 직접 판단하세요',
    ]));
  } else if (!view && trackers.length) {
    issues.push(makeIssue('LAW-TRACK-001', [
      ...trackers.map((t) => `${ctx.target}  →  ${t.service.name} 추적 스크립트가 화면에 처음부터 들어 있음`),
      '※ 동의 배너에서 허락한 뒤에만 불러오게 만들었다면 오탐일 수 있음 (자바스크립트가 나중에 넣는 경우는 이 검사로 알 수 없음)',
    ], { confidence: '의심' }));
  }
  return issues;
}
