'use client';
// 첫 화면: 검사할 주소(feature-tree A-1) 또는 프로젝트 폴더(B-1) 입력, 동의 체크, 서비스 유형 선택, 외부 주소 소유권 확인
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';

// 검사가 도는 동안 보여 주는 단계. 서버가 단계를 알려 주지 않아서 시간 순서로 "예상" 단계를 보여 준다
const STEPS = { url: ['사이트에 접속하는 중', '보안 헤더·쿠키·HTTPS 확인 중', '노출된 파일·API·관리자 페이지 찾는 중', '법 관련 화면(처리방침·동의) 확인 중', '결과 정리 중'], code: ['폴더를 읽는 중', '키·.env·API 라우트 확인 중', 'DB·SQL 코드 확인 중', '처리방침과 코드 대조 중', '결과 정리 중'] };

// 서비스 유형: 고르면 그 유형에서 특히 위험한 이슈의 감점이 커진다 (scanner-analysis.md 3-2절 라벨)
const PROFILES = [
  ['personal_data', '개인정보 수집'],
  ['sensitive_data', '민감정보 수집'],
  ['financial', '금융정보 처리'],
  ['auth', '회원가입/로그인'],
  ['file_upload', '파일 업로드'],
  ['public_sector', '공공·ISMS-P'],
] as const;

interface VerifyInfo { host: string; dns: string; file: string; fileUrl: string }

export default function Home() {
  const router = useRouter();
  const [url, setUrl] = useState('http://localhost:4000');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<'url' | 'code' | null>(null);
  const [step, setStep] = useState(0);
  const stepRef = useRef(0); // 결과가 왔을 때 지금 몇 번째 단계인지 알기 위해
  stepRef.current = step;
  const [profiles, setProfiles] = useState<string[]>([]);
  const [owner, setOwner] = useState(false);
  const [terms, setTerms] = useState(false);
  const [verify, setVerify] = useState<VerifyInfo | null>(null);
  const [verifyMsg, setVerifyMsg] = useState('');

  useEffect(() => {
    if (!busy) return;
    setStep(0);
    const last = STEPS[busy].length - 1; // 결과가 오기 전에는 마지막 단계(결과 정리 중)에서 기다린다
    const timer = setInterval(() => setStep((s) => (s > last ? s : Math.min(s + 1, last))), 1500);
    return () => clearInterval(timer);
  }, [busy]);

  async function post(endpoint: string, body: object) {
    const res = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { ok: res.ok, data: await res.json() };
  }

  // 두 검사 모두 결과 ID를 받아 결과 화면으로 이동한다
  async function scan(e: FormEvent, kind: 'url' | 'code', endpoint: string, body: object) {
    e.preventDefault();
    setBusy(kind);
    setError('');
    setVerify(null);
    try {
      const { ok, data } = await post(endpoint, { ...body, siteProfile: profiles });
      if (data.needsVerify) {
        setVerify((await post('/api/verify', { url, action: 'start' })).data);
        setVerifyMsg('');
        throw new Error(data.error);
      }
      if (!ok) throw new Error(data.error ?? '검사에 실패했습니다.');
      // 결과가 오면 남은 단계를 차례로 "완료"로 채운 뒤 결과 화면으로 넘어간다 (step이 단계 수와 같아지면 전부 완료)
      const total = STEPS[kind].length;
      for (let s = stepRef.current + 1; s <= total; s++) { setStep(s); await new Promise((r) => setTimeout(r, 350)); }
      await new Promise((r) => setTimeout(r, 400));
      router.push(`/result/${data.scanId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(null);
    }
  }

  async function checkOwner() {
    setVerifyMsg('확인하는 중...');
    const { data } = await post('/api/verify', { url, action: 'check' });
    setVerifyMsg(data.verified ? `확인됨 (${data.method === 'dns' ? 'DNS TXT' : '파일'}). 이제 "검사 시작"을 다시 눌러 주세요.` : data.error);
    if (data.verified) { setVerify(null); setError(''); }
  }

  // 입력이 드라이브 글자(C:\ 또는 C:/), 네트워크 경로(두 개의 역슬래시), 슬래시(/), ~ 로 시작하면 프로젝트 폴더, 아니면 사이트 주소로 본다
  const isFolder = /^["']?(?:[a-zA-Z]:[\\/]|\\\\|\/|~)/.test(url.trim());
  const toggle = (p: string) => setProfiles((cur) => (cur.includes(p) ? cur.filter((x) => x !== p) : [...cur, p]));
  const setAll = (v: boolean) => { setOwner(v); setTerms(v); };
  return (
    <main>
      <h1>배포 전 점검</h1>
      <p className="sub">내 서비스의 법·API·DB 문제를 배포 전에 찾아봅니다. 사이트 주소나 프로젝트 폴더를 입력하세요.</p>

      <form onSubmit={(e) => (isFolder ? scan(e, 'code', '/api/code-scan', { path: url.trim() }) : scan(e, 'url', '/api/scan', { url, ownerConfirmed: owner, agreedTerms: terms }))}>
        <div className="field">
          <div className="field-label">서비스 유형 <span>선택 · 해당하면 그 유형에 위험한 항목의 감점이 커집니다</span></div>
          <div className="chips">
            {PROFILES.map(([id, label]) => (
              <button type="button" key={id} className="chip" aria-pressed={profiles.includes(id)} onClick={() => toggle(id)}>{label}</button>
            ))}
          </div>
        </div>

        <div className="field">
          <div className="field-label">점검할 대상</div>
          <input className="input-l" value={url} onChange={(e) => setUrl(e.target.value)} maxLength={500}
            placeholder="사이트 주소(http://localhost:4000, example.com) 또는 프로젝트 폴더(C:\Users\나\projects\my-app)" aria-label="점검할 사이트 주소 또는 프로젝트 폴더 경로" />
          {isFolder && <p className="hint">프로젝트 폴더로 인식했습니다. 코드를 읽기만 하며, 코드는 이 컴퓨터 밖으로 나가지 않습니다. node_modules와 빌드 결과물은 건너뜁니다.</p>}
        </div>

        {!isFolder && (
          <div className="consent">
            <label className="all"><input type="checkbox" checked={owner && terms} onChange={(e) => setAll(e.target.checked)} /> <span>전체 동의 <span className="muted">(필수)</span></span></label>
            <label><input type="checkbox" checked={owner} onChange={(e) => setOwner(e.target.checked)} /> <span><span className="req">[필수]</span> 이 사이트의 소유자이거나, 점검 권한을 부여받았습니다.</span></label>
            <label><input type="checkbox" checked={terms} onChange={(e) => setTerms(e.target.checked)} /> <span><span className="req">[필수]</span> 결과는 참고용이며 법적 판단이 아님을 이해했습니다.</span></label>
          </div>
        )}

        <button className={`cta${busy ? ' loading' : ''}`} disabled={!!busy || !url.trim() || (!isFolder && (!owner || !terms))}>{busy ? '검사 중...' : '검사 시작'}</button>
        {!isFolder && <p className="fine">본인 소유 또는 점검 권한을 허가받은 사이트만 입력하세요. 무단 점검은 정보통신망법 위반으로 형사처벌 대상입니다.</p>}
      </form>

      {verify && (
        <section className="verify">
          <b>{verify.host} 소유권 확인</b>
          <p>외부 사이트는 내 것이 맞는지 확인한 뒤에만 검사합니다. 아래 둘 중 하나만 하면 됩니다.</p>
          <p><b>방법 1. DNS TXT 레코드</b> ({verify.host}에 추가)<br /><code>{verify.dns}</code></p>
          <p><b>방법 2. 파일 올리기</b><br /><code>{verify.fileUrl}</code> 주소에서 아래 글자만 보이게<br /><code>{verify.file}</code></p>
          <button type="button" className="cta-sm" style={{ padding: '10px 18px' }} onClick={checkOwner}>확인하기</button> <span>{verifyMsg}</span>
        </section>
      )}

      {busy && (
        <div className="modal-back" role="dialog" aria-modal="true" aria-label="검사 진행 상황">
          <div className="modal">
            <h2>검사하는 중입니다</h2>
            <ol className="steps" aria-live="polite">
              {STEPS[busy].map((s, n) => (
                <li key={s} className={n < step ? 'done' : n === step ? 'now' : 'next'}>{s}</li>
              ))}
            </ol>
            <small className="muted">단계는 예상 순서입니다 (실제 진행과 다를 수 있음)</small>
          </div>
        </div>
      )}
      {error && <p className="error">{error}</p>}

      <section className="card tool-card">
        <div>
          <h2>개인정보 처리방침 진단</h2>
          <p>처리방침 글을 24개 항목으로 점검합니다. Claude API 키로 바로 하거나, 내가 쓰는 AI에 붙여 넣어 쓸 수 있습니다.</p>
        </div>
        <a className="btn" href="/policy-check">진단 열기</a>
      </section>
    </main>
  );
}
