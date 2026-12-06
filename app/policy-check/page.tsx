'use client';
// 처리방침 진단 화면 (feature-tree S, A-5 LLM 1번·2번)
// 1번: 내 Claude API 키로 진단 (키는 이 브라우저 탭에만 두고 저장하지 않음) / 2번: 키 없이, 만들어 준 글을 내 AI에 붙여 넣기
import { useEffect, useState } from 'react';
import { CHECKLIST, DEFAULT_OPTIONS, MAX_POLICY_CHARS, manualPrompt, type PolicyOptions } from '../../lib/policy/checklist.ts';
import type { PolicyDiagnosis } from '../../lib/policy/diagnose.ts';
import { CopyButton } from '../../components/Buttons.tsx';

const MODELS = [
  ['claude-opus-5-5', 'Claude Opus 5.5 (가장 정확, 비쌈)'],
  ['claude-sonnet-5-5', 'Claude Sonnet 5.5 (균형, 약 절반 가격)'],
  ['claude-haiku-5-5', 'Claude Haiku 5.5 (빠르고 저렴)'],
] as const;

export default function PolicyCheck() {
  const [text, setText] = useState('');
  const [o, setO] = useState<PolicyOptions>(DEFAULT_OPTIONS);
  const [key, setKey] = useState('');
  const [model, setModel] = useState<string>(MODELS[0][0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [res, setRes] = useState<(PolicyDiagnosis & { cached?: boolean }) | null>(null);
  useEffect(() => setKey(sessionStorage.getItem('anthropic-key') ?? ''), []); // 같은 탭에서 새로고침해도 유지, 탭을 닫으면 사라짐

  const setKeySaved = (v: string) => { setKey(v); sessionStorage.setItem('anthropic-key', v); }; // 디스크에 저장 안 함

  async function run() {
    setBusy(true); setError(''); setRes(null);
    try {
      const r = await fetch('/api/policy-check', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(key ? { 'x-anthropic-key': key } : {}) }, body: JSON.stringify({ text, options: o, model }) });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error ?? '진단에 실패했습니다.');
      setRes(data);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    setBusy(false);
  }

  const check = (k: 'thirdParty' | 'overseas' | 'under14', label: string) => (
    <label className="check-d"><input type="checkbox" checked={o[k]} onChange={(e) => setO({ ...o, [k]: e.target.checked })} />{label}</label>
  );
  const gradeClass = res ? (res.score >= 85 ? 'A' : res.score >= 70 ? 'B' : res.score >= 55 ? 'C' : res.score >= 40 ? 'D' : 'F') : 'F';

  return (
    <main>
      <a className="back" href="/">처음으로</a>
      <h1>개인정보 처리방침 진단</h1>
      <p className="sub">처리방침 글만 AI에게 보냅니다 (코드, 키, 검사 결과는 보내지 않음). 글은 저장하지 않습니다. 결과는 법률 판단이 아니라 점검 의견입니다.</p>

      <textarea className="dark" value={text} onChange={(e) => setText(e.target.value)} rows={12} maxLength={MAX_POLICY_CHARS + 1000}
        placeholder="처리방침 전문을 여기에 붙여 넣으세요 (100~15,000자)" aria-label="처리방침 전문" />
      <small className={text.length > MAX_POLICY_CHARS ? 'error' : 'muted'}>{text.length.toLocaleString()} / {MAX_POLICY_CHARS.toLocaleString()}자</small>

      <section className="panel">
        <b>점검 조건</b>
        <label className="check-d">기관 유형{' '}
          <select className="dark" value={o.orgType} onChange={(e) => setO({ ...o, orgType: e.target.value as PolicyOptions['orgType'] })}>
            <option value="private">민간</option><option value="public">공공기관</option><option value="nonprofit">비영리</option>
          </select>
        </label>
        {check('thirdParty', '제3자에게 개인정보를 제공합니다')}
        {check('overseas', '개인정보를 국외로 이전합니다 (해외 서비스 사용 포함)')}
        {check('under14', '만 14세 미만 아동이 사용할 수 있습니다')}
      </section>

      <section className="panel">
        <b>방법 1. Claude로 바로 진단 (내 API 키 사용)</b>
        <p className="small muted">
          키는 이 탭에만 두고 디스크에 저장하지 않습니다. 비용은 내 Anthropic 계정에서 나갑니다 (대략 한 번에 Opus 100~300원, Sonnet은 그 절반 정도, Haiku는 훨씬 적음. 정확한 값은 모델 가격표와 글 길이에 따라 다름).
          키가 없으면 방법 2를 쓰세요. <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer">키 만드는 곳</a>
        </p>
        <input className="dark" type="password" value={key} onChange={(e) => setKeySaved(e.target.value)} placeholder="sk-ant-... (서버에 ANTHROPIC_API_KEY가 있으면 비워도 됨)" autoComplete="off" aria-label="Anthropic API 키" />
        <p>
          <select className="dark" value={model} onChange={(e) => setModel(e.target.value)}>{MODELS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>{' '}
          <button className="btn" disabled={busy || text.trim().length < 100} onClick={run}>{busy ? '진단 중... (최대 1분)' : '진단하기'}</button>
        </p>
      </section>

      {error && <p className="error">{error}</p>}

      <section className="panel">
        <b>방법 2. 키 없이: 내가 쓰는 AI에 붙여 넣기</b>
        <p className="small muted">아래 글을 복사해서 ChatGPT, Claude 웹 등에 붙여 넣으면 같은 24항목으로 점검해 줍니다. 처리방침 글 외에는 아무것도 들어 있지 않습니다.</p>
        <CopyButton text={manualPrompt(text || '(여기에 처리방침 글이 들어갑니다)', o)} label="점검용 프롬프트 복사" />
      </section>

      {res && (
        <section>
          <div className="hero" style={{ marginTop: 20 }}>
            <div className="when">{res.model}{res.cached ? ' · 같은 글이라 이전 결과를 다시 보여 줌 (비용 없음)' : ''}</div>
            <div className={`grade ${gradeClass}`} style={{ fontSize: '3.4rem' }}>{res.grade}</div>
            <div className="score">{res.score}<small>%</small></div>
            <div className={`bar ${gradeClass}`}><i style={{ width: `${Math.max(res.score, 2)}%` }} /></div>
          </div>
          {res.items.some((i) => i.status === '판단불가') && (
            <p className="notice">"판단불가"는 AI가 댄 근거 문장이 원문에서 확인되지 않았거나 응답이 빠진 항목입니다. 충족으로 치지 않았으니 직접 확인해 주세요.</p>
          )}
          {res.warnings.length > 0 && (
            <section className="panel"><b>오류 패턴</b>
              <ul>{res.warnings.map((w, n) => <li key={n}><b>{w.pattern}</b>: “{w.quote}” <small className="muted">{w.note}</small></li>)}</ul>
            </section>
          )}
          {(['필수', '해당 시'] as const).map((g) => (
            <div key={g}><div className="group">{g} 항목</div>
              {res.items.filter((i) => i.required === (g === '필수')).map((i) => (
                <article key={i.id} className="panel">
                  <span className={`status ${i.status}`}>{i.status}</span><b>{i.label}</b> <small className="muted">({i.id})</small>
                  {i.quote && <blockquote className="q">“{i.quote}”</blockquote>}
                  {i.note && <div className="small">{i.note}</div>}
                  {i.status === '미충족' && <small className="muted">기준: {CHECKLIST.find((c) => c.id === i.id)?.must}</small>}
                </article>
              ))}
            </div>
          ))}
          <section className="panel"><b>처리방침에서 뽑은 내용</b>
            {([['수집 항목', res.extracted.collected], ['수탁자', res.extracted.processors], ['국외 이전', res.extracted.overseas], ['보유 기간', res.extracted.retention]] as const).map(([k, v]) => (
              <div key={k} className="small">{k}: {v.length ? v.join(', ') : '(없음)'}</div>
            ))}
          </section>
        </section>
      )}
    </main>
  );
}
