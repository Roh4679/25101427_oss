// 결과 화면 (feature-tree C): 점수·위험 항목 수·지난 점검 비교·해결/남은 항목 요약, 분야별 이슈 카드, 복사·인쇄·리포트·오탐 무시
// 카드는 위험도·분야·ID → 제목 → 한 줄 요약 → 법적 근거 순이고, 증거·설명·고치는 법·AI 프롬프트는 "상세 보기"에 접어 둔다.
import { notFound } from 'next/navigation';
import { loadScan, ignoredFor } from '../../../lib/store.ts';
import type { Issue } from '../../../lib/types.ts';
import { PROFILE_LABEL } from '../../../lib/score.ts';
import { applyIgnores, history, breakdown, counts, byRisk, summaryText, CATEGORIES, SEVERITY_LABEL, LAW_NOTICE, explain } from '../../../lib/report.ts';
import { CopyButton, PrintButton, IgnoreButton } from '../../../components/Buttons.tsx';
import { Icon } from '../../../components/Icons.tsx';

function IssueCard({ i, scanId, ignored }: { i: Issue; scanId: string; ignored: boolean }) {
  const ex = explain(i);
  const hasRefs = i.ismsRef || i.pipaRef || i.owaspRef;
  return (
    <article className={`issue ${i.severity}${ignored ? ' muted' : ''}`}>
      <div className="i-top">
        <span className={`sev ${i.severity}`}>{SEVERITY_LABEL[i.severity]}</span>
        <span className="i-cat">{i.category}</span>
        <span className={`conf ${i.confidence === '확실' ? 'sure' : 'maybe'}`}>{i.confidence === '확실' ? '확실' : '의심 · 감점 안 함'}</span>
        {i.platformControlled && <span className="conf platform">플랫폼 제한</span>}
        <span className="i-id">{i.id}</span>
      </div>
      <h3>{i.title}</h3>
      <p className="i-sum">{ex.lead}</p>
      {hasRefs && (
        <div className="i-refs">
          {i.pipaRef && <span className="tag">{i.pipaRef}</span>}
          {i.ismsRef && <span className="tag">{i.ismsRef}</span>}
          {i.owaspRef && <span className="tag">OWASP {i.owaspRef}</span>}
        </div>
      )}
      <details className="more">
        <summary>상세 보기 · 증거 · 고치는 법 · AI 프롬프트</summary>
        <div className="detail">
          <div className="evidence">
            <div className="d-label">점검 위치 · 증거</div>
            <ul>{i.evidence.map((e) => <li key={e}><code>{e}</code></li>)}</ul>
          </div>
          {ex.rest && <p className="rest">{ex.rest}</p>}
          {ex.steps.length > 0 && (
            <>
              <div className="d-label">고치는 순서</div>
              <ol className="fix-steps">{ex.steps.map((s) => <li key={s}>{s}</li>)}</ol>
            </>
          )}
          {(i.fixPrompt || i.verifyCmd) && (
            <div className="copy-row">
              {i.fixPrompt && <span>AI에게 맡길 프롬프트 <CopyButton text={i.fixPrompt} label="수정 프롬프트 복사 (Claude/GPT에 붙여 넣기)" /></span>}
              {i.verifyCmd && <span>확인 명령 <CopyButton text={i.verifyCmd} label="고친 뒤 확인 명령 복사" /></span>}
            </div>
          )}
        </div>
      </details>
      <div className="issue-actions no-print"><IgnoreButton scanId={scanId} issueId={i.id} ignored={ignored} /></div>
    </article>
  );
}

export default async function Result({ params }: { params: Promise<{ scanId: string }> }) {
  const { scanId } = await params;
  const r = loadScan(scanId);
  if (!r) notFound();

  const ignored = ignoredFor(r.target);
  const a = applyIgnores(r, ignored);
  const hist = history(r, a.active);
  const bd = breakdown(a.active);
  const c = counts(a.active);
  const delta = r.prevScan ? a.score - r.prevScan.score : null;

  return (
    <main>
      <a className="back no-print" href="/">← 새로 검사하기</a>

      <div className="r-head">
        <div>
          <h1>점검 결과</h1>
          <div className="r-target">{r.target}</div>
          <div className="r-when">{new Date(r.scannedAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', hour12: false })}</div>
          {r.siteProfile?.length ? <div className="profile-pills">{r.siteProfile.map((p) => <span key={p}>{PROFILE_LABEL(p)}</span>)}</div> : null}
        </div>
        <div className="toolbar no-print">
          <CopyButton text={summaryText(r, ignored)} label="결과 요약 복사" />
          <PrintButton />
          <a className="btn btn-icon" href={`/api/report/${r.scanId}`} download title="Word 리포트(.doc) 내려받기" aria-label="Word 리포트(.doc) 내려받기"><Icon name="download" /></a>
        </div>
      </div>

      <section className="stats" aria-label="점검 요약">
        <div className="stat wide">
          <div className="stat-label">종합 점수</div>
          <div className="score-row">
            <span className={`score-num ${a.grade}`}>{a.score}</span><span className="score-of">/ 100</span>
            <span className={`grade-chip ${a.grade}`}>{a.grade} 등급</span>
          </div>
          <div className={`bar ${a.grade}`} role="img" aria-label={`점수 ${a.score}점`}><i style={{ width: `${Math.max(a.score, 2)}%` }} /></div>
          {a.profilePenalty > 0 && <div className="weighted">기본 {a.baseScore}점에서 서비스 유형 가중치 −{a.profilePenalty}점 적용 → 최종 {a.score}점</div>}
        </div>

        <div className="stat wide">
          <div className="stat-label">위험 항목 (남은 문제 {a.active.length}건)</div>
          <div className="sev-grid">
            {bd.rows.map((x) => (
              <div key={x.severity} className={`sev-cell ${x.severity}${x.count === 0 ? ' zero' : ''}`}>
                <b>{x.count}</b>
                <span>{SEVERITY_LABEL[x.severity]}</span>
                {x.points > 0 && <small>−{x.points}점</small>}
              </div>
            ))}
          </div>
        </div>

        <div className="stat">
          <div className="stat-label">지난 점검과 비교</div>
          {r.prevScan && delta !== null ? (
            <>
              <div className={`delta ${delta > 0 ? 'up' : delta < 0 ? 'down' : 'same'}`}>{delta > 0 ? `▲ +${delta}` : delta < 0 ? `▼ ${delta}` : '변화 없음'}{delta !== 0 && '점'}</div>
              <div className="stat-sub">지난 {r.prevScan.grade} {r.prevScan.score}점 → 이번 {a.grade} {a.score}점</div>
            </>
          ) : (
            <div className="stat-sub" style={{ marginTop: 0 }}>이 대상은 첫 점검입니다.</div>
          )}
        </div>

        <div className="stat">
          <div className="stat-label">해결 · 남은 항목</div>
          <div className="pair">
            <div className="fixed-n"><b>{hist ? hist.fixed.length : '-'}</b><span>해결됨</span></div>
            <div><b>{a.active.length}</b><span>남음</span></div>
          </div>
          {!hist && <div className="stat-sub">지난 점검이 있으면 해결된 항목이 표시됩니다.</div>}
        </div>
      </section>
      <p className="stats-note">
        확실 {c.sure}건 · 의심 {c.maybe}건{a.hidden.length > 0 && ` · 무시한 것 ${a.hidden.length}건 제외`}
        {bd.exempt > 0 && ` · 의심·플랫폼 제한 ${bd.exempt}건은 감점하지 않음`}
      </p>

      {hist && (
        <details className="card compare hist">
          <summary>지난 검사와 비교 · 해결됨 {hist.fixed.length}건 · 새로 생김 {hist.added.length}건</summary>
          {hist.fixed.length > 0 && <ul>{hist.fixed.map((x) => <li key={x.id} className="fixed"><span className="lab">해결</span>{x.title} <small className="muted">({x.id})</small></li>)}</ul>}
          {hist.added.length > 0 && <ul>{hist.added.map((x) => <li key={x.id} className="added"><span className="lab">신규</span>{x.title} <small className="muted">({x.id})</small></li>)}</ul>}
        </details>
      )}

      {r.platform && (
        <p className={`plat${r.platform.fixable ? ' fix' : ''}`}>
          호스팅 플랫폼: <b>{r.platform.name}</b> — {r.platform.guide}
          {!r.platform.fixable && ` (헤더 이슈 ${r.issues.filter((i) => i.platformControlled).length}건은 점수에서 제외)`}
        </p>
      )}
      {r.notices && r.notices.length > 0 && (
        <section className="notice"><b>검사 범위 안내</b><ul>{r.notices.map((n) => <li key={n}>{n}</li>)}</ul></section>
      )}
      {r.errors.length > 0 && (
        <section className="fail"><b>실패한 검사</b><ul>{r.errors.map((e) => <li key={e}>{e}</li>)}</ul></section>
      )}

      {a.active.length === 0 && <p className="panel">발견된 문제가 없습니다. (검사 범위 밖의 문제는 알 수 없습니다)</p>}
      {CATEGORIES.map((cat) => {
        const list = a.active.filter((i) => i.category === cat).sort(byRisk);
        if (!list.length) return null;
        return (
          <section key={cat}>
            <div className="group">{cat} <span className="count">{list.length}건 발견</span></div>
            {cat === '법' && <p className="law-note">{LAW_NOTICE}</p>}
            {list.map((i) => <IssueCard key={i.id} i={i} scanId={r.scanId} ignored={false} />)}
          </section>
        );
      })}

      {a.hidden.length > 0 && (
        <details className="more no-print" style={{ marginTop: 28 }}>
          <summary>무시한 이슈 {a.hidden.length}건 (점수에서 제외됨)</summary>
          <div style={{ marginTop: 10 }}>{a.hidden.sort(byRisk).map((i) => <IssueCard key={i.id} i={i} scanId={r.scanId} ignored />)}</div>
        </details>
      )}
    </main>
  );
}
