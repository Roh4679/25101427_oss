import { describe, expect, it } from "vitest";
import { loadDefaultKnowledge, unverifiedArticles } from "../scan.js";
import { buildResults } from "../score/results.js";
import type { PageRoute, Result } from "../types.js";
import { evaluate } from "./evaluate.js";
import type { Config } from "../config.js";

// 실제 지식 베이스(knowledge/kr) 항목마다 통과·실패 케이스 (CLAUDE.md 테스트 규칙)
const KB = loadDefaultKnowledge();

function status(facts: Record<string, unknown>): Record<string, Result> {
  const map = new Map(Object.entries({ scan_mode: "static", ...facts }));
  const evals = new Map(KB.obligations.map((o) => [o.id, evaluate(o, map, "static", KB.labels)]));
  return Object.fromEntries(buildResults(KB.obligations, evals, {}, "static").results.map((r) => [r.id, r]));
}

const form = (consent: Record<string, unknown> = { present: true, optional_prechecked: false, prechecked: [] }) => ({ file: "a.tsx", line: 1, fields: [{ name: "email", kind: "email" }], consent });
const PERSONAL = { collects_personal_info: true, personal_forms: [form()] };
const POLICY_TEXT =
  "개인정보의 처리 목적 / 수집하는 개인정보 항목 / 보유 및 이용 기간 / 처리의 위탁 및 국외 이전 / Google Analytics 사용, 쿠키는 브라우저 설정에서 거부 / 외부 서비스 / 개인정보 보호책임자";
const privacy = (text?: string): PageRoute => ({ path: "/privacy", source: "file-route", ...(text ? { text } : {}) });

describe("knowledge/kr 항목별 통과·실패", () => {
  it("로드되고, 의무 32개가 있다", () => {
    expect(KB.obligations.map((o) => o.id).sort()).toEqual([
      "accessibility/axe-summary",
      "accessibility/color-contrast",
      "accessibility/img-alt",
      "accessibility/keyboard-form",
      "advertising/fake-reviews",
      "advertising/unsupported-claims",
      "commerce/business-info",
      "commerce/refund-policy",
      "commerce/terms-display",
      "privacy/account-deletion",
      "privacy/analytics-disclosure",
      "privacy/consent-checkbox",
      "privacy/cookie-before-consent",
      "privacy/cookie-consent",
      "privacy/embed-disclosure",
      "privacy/minimal-collection",
      "privacy/overseas-transfer",
      "privacy/policy-contents",
      "privacy/policy-page",
      "security/admin-api",
      "security/authz-login-only",
      "security/authz-owner-check",
      "security/dangerous-patterns",
      "security/db-access",
      "security/dependencies",
      "security/idor",
      "security/privileged-functions",
      "security/public-storage",
      "security/rls-open-write",
      "security/secret-exposure",
      "ux/button-labels",
      "ux/terms-page",
    ]);
  });

  it("privacy/policy-page: 통과(페이지) / 실패(흔적 없음 → 차단)", () => {
    expect(status({ ...PERSONAL, pages: [privacy()] })["privacy/policy-page"]!.status).toBe("pass");
    expect(status(PERSONAL)["privacy/policy-page"]!.status).toBe("fail");
  });

  it("하위 의무 5개: 본문에 모두 있으면 통과, 처리방침 본문이 비면 실패·확인 필요", () => {
    const facts = {
      ...PERSONAL,
      overseas_services: ["Supabase"],
      analytics_scripts: [{ vendor: "ga4" }],
      external_embeds: [{ domain: "www.youtube.com", tag: "iframe" }],
    };
    const ok = status({ ...facts, pages: [privacy(POLICY_TEXT)] });
    const bad = status({ ...facts, pages: [privacy("개인정보 처리방침")] });
    for (const id of ["privacy/policy-contents", "privacy/overseas-transfer", "privacy/analytics-disclosure", "privacy/embed-disclosure", "privacy/cookie-consent"]) {
      expect(ok[id]!.status, id).toBe("pass");
      expect(bad[id]!.status, id).toMatch(/fail|needs_review/);
    }
    expect(bad["privacy/analytics-disclosure"]!.status).toBe("fail"); // auto
    expect(bad["privacy/policy-contents"]!.status).toBe("needs_review"); // semi
  });

  it("consent-checkbox 원인별 메시지: 체크박스 없음 → 폼 위치, 확인 필요(약한 증거, T196) / 선택 동의 기본 체크 → 그 체크박스 줄, 차단", () => {
    const noBox = status({ ...PERSONAL, personal_forms: [{ ...form({ present: false, optional_prechecked: false }), line: 2 }] })["privacy/consent-checkbox"]!;
    expect(noBox).toMatchObject({
      status: "needs_review",
      message: "개인정보 입력 폼에 동의 체크박스가 보이지 않습니다. 커스텀 컴포넌트나 다른 화면에 있을 수 있으니 확인하세요.",
      findings: [{ location: { file: "a.tsx", line: 2 } }],
    });
    const pre = { present: true, optional_prechecked: true, prechecked: [{ file: "a.tsx", line: 31 }] };
    const r = status({ ...PERSONAL, personal_forms: [form(pre)] })["privacy/consent-checkbox"]!;
    expect(r).toMatchObject({ status: "fail", message: "선택 동의가 미리 체크되어 있습니다.", findings: [{ location: { file: "a.tsx", line: 31 } }] });
  });

  it("secret-exposure 위치 옆에 변수 이름=마스킹 값, .env 노출 이유", () => {
    const r = status({
      env_files_exposed: [{ reason: "not_ignored", file: ".env", line: 1 }],
      secrets_exposed: [
        { rule: "openai-api-key", name: "VITE_OPENAI_API_KEY", masked: "sk-p****", via: "public_env", file: ".env", line: 1 },
        { rule: "openai-api-key", masked: "sk-p****", via: "hardcoded", file: "src/a.js", line: 3 },
      ],
    })["security/secret-exposure"]!;
    expect(r.findings.map((f) => f.detail)).toEqual(["(.gitignore에 없음)", "VITE_OPENAI_API_KEY=sk-p****", "sk-p****"]);
  });

  it("privacy/consent-checkbox: 통과 / 실패(선택 동의 기본 체크)", () => {
    expect(status(PERSONAL)["privacy/consent-checkbox"]!.status).toBe("pass");
    const r = status({ ...PERSONAL, personal_forms: [form({ present: true, optional_prechecked: true })] });
    expect(r["privacy/consent-checkbox"]!.status).toBe("fail");
  });

  describe("ux/terms-page 적용 범위 (재현: trip_help_web, 2026-12-04 — 로그인·개인정보 없는 정보 제공 사이트까지 감점)", () => {
    const AUTH = { auth_signals: [{ kind: "library", name: "next-auth", file: "package.json", line: 3 }] };
    const UGC = { user_content: [{ kind: "db_insert", name: "addDoc", file: "src/post.ts", line: 4 }] };
    const TERMS = { pages: [{ path: "/terms", source: "file-route" }] };

    it("결제 없음 + 로그인·사용자 게시물 없음(정보 제공 사이트) → N/A", () => {
      expect(status({})["ux/terms-page"]).toMatchObject({ status: "na", naReason: "trigger" });
    });
    it("결제 없음 + 로그인 기능(약한 신호 포함) → 적용: 약관 없으면 실패(보통, 차단 아님), 회원 가입 안내 / 있으면 통과", () => {
      const r = status(AUTH)["ux/terms-page"]!;
      expect(r).toMatchObject({ status: "fail", grade: "medium" });
      expect(r.message).toContain("회원 가입이 있는 서비스는 계정 정지·탈퇴 등 이용 규칙을 약관으로 정해 두는 것이 좋습니다");
      expect(status({ ...AUTH, ...TERMS })["ux/terms-page"]!.status).toBe("pass");
    });
    it("결제 없음 + 사용자 게시물(파일 업로드·DB 추가) → 적용, 게시물 안내", () => {
      const r = status(UGC)["ux/terms-page"]!;
      expect(r.status).toBe("fail");
      expect(r.message).toContain("게시물");
      expect(status({ ...UGC, ...TERMS })["ux/terms-page"]!.status).toBe("pass");
    });
    it("결제 있음 → commerce/terms-display가 보고 ux/terms-page는 N/A", () => {
      expect(status({ ...AUTH, payment_sdks: [{ name: "stripe" }] })["ux/terms-page"]).toMatchObject({ status: "na", naReason: "trigger" });
    });
  });

  it("accessibility/img-alt: 통과 / 부분 통과 / 이미지 없으면 N/A", () => {
    expect(status({ img_missing_alt: { total: 2, missing: 0, items: [] } })["accessibility/img-alt"]!.status).toBe("pass");
    expect(status({ img_missing_alt: { total: 2, missing: 1, items: [{ file: "a.html", line: 3 }] } })["accessibility/img-alt"]).toMatchObject({
      status: "partial",
      score: 0.5,
    });
    expect(status({})["accessibility/img-alt"]!.status).toBe("na");
  });

  it("분류되지 않은 필드는 '기타' 대신 라벨(이름)으로", () => {
    const fields = [
      { name: "email", kind: "email", label: "이메일" },
      { name: "nickname", kind: "other", label: "닉네임" },
      { name: "school", kind: "other" },
    ];
    const r = status({ collects_personal_info: true, personal_forms: [{ ...form(), fields }] })["privacy/policy-page"]!;
    expect(r.findings[0]!.policyTodo?.map((t) => t.item)).toEqual([
      "수집 항목: 이메일",
      "분류되지 않은 항목: 닉네임(nickname), school — 처리방침에 알맞은 이름으로 적으세요",
    ]);
  });

  it("parent_hint는 표시 이름으로 (T55)", () => {
    const r = status({ ...PERSONAL, analytics_scripts: [{ vendor: "ga4" }] })["privacy/policy-page"]!;
    expect(r.findings[0]!.policyTodo?.map((t) => t.item)).toEqual(["수집 항목: 이메일", "분석 도구: Google Analytics 4", "쿠키 사용 사실과 거부 방법"]);
  });

  it("security/secret-exposure: 통과 / 실패(노출된 .env, 하드코딩 키) — 확실한 실패라 차단", () => {
    expect(status({ env_files_exposed: [], secrets_exposed: [{ via: "env_file" }] })["security/secret-exposure"]!.status).toBe("pass");
    expect(status({ env_files_exposed: [{ reason: "tracked", file: ".env", line: 1 }] })["security/secret-exposure"]!.status).toBe("fail");
    const r = status({ secrets_exposed: [{ rule: "openai-api-key", masked: "sk-p****", via: "hardcoded", file: "src/a.ts", line: 3 }] });
    expect(r["security/secret-exposure"]).toMatchObject({ status: "fail", grade: "critical", findings: [{ location: { file: "src/a.ts", line: 3 } }] });
  });

  it("T95 제한이 필요한 공개 키만 있으면 키 노출은 확인 필요 (차단 아님)", () => {
    const r = status({ public_keys_needing_restriction: [{ name: "NEXT_PUBLIC_GOOGLE_MAPS_API_KEY", file: ".env", line: 1 }] })["security/secret-exposure"]!;
    expect(r).toMatchObject({ status: "needs_review", mitigated: true });
    expect(r.findings[0]!.message).toContain("허용 도메인(HTTP 리퍼러)");
  });

  it("T184 치명 등급인데 실패 근거가 키워드 증거뿐인 의무 → 차단할 수 없다 (목록이 바뀌면 사용자에게 알린다)", () => {
    const KEYWORD = ["text_contains", "text_absent", "page_text_contains"];
    const critical = KB.obligations.filter((o) => o.factors.L * o.factors.I * o.factors.P >= 18);
    expect(critical.filter((o) => o.evidence.every((e) => KEYWORD.some((k) => k in e) || "review_if" in e)).map((o) => o.id)).toEqual(["commerce/business-info"]);
  });

  it("T166 확실한 실패와 확인 필요가 함께 있으면 확실한 실패가 이긴다 (combine 버그 재현, 2026-12-05)", () => {
    const tracked = { env_files_exposed: [{ reason: "tracked", file: ".env", line: 1 }] };
    const maps = { public_keys_needing_restriction: [{ name: "NEXT_PUBLIC_GOOGLE_MAPS_API_KEY", file: ".env", line: 2 }] };
    // 증거 순서와 상관없이: review_if(확인 필요)가 뒤에 있어도 앞에 있어도 차단
    const r = status({ ...tracked, ...maps })["security/secret-exposure"]!;
    expect(r).toMatchObject({ status: "fail", mitigated: false });
    expect(r.findings.map((f) => f.location?.file ?? "-")).toContain(".env");
  });

  it("T178 키 확인 필요(secrets_suspected)만 있으면 위치·이유를 붙인 확인 필요 (차단 아님, review: true)", () => {
    const suspected = [{ rule: "openai-api-key", name: "label", masked: "sk-F****", via: "hardcoded", reason: "generic", file: "src/a.ts", line: 4 }];
    const r = status({ secrets_suspected: suspected })["security/secret-exposure"]!;
    expect(r).toMatchObject({ status: "needs_review", mitigated: true });
    expect(r.findings).toMatchObject([{ location: { file: "src/a.ts", line: 4 }, detail: "label=sk-F**** (서비스 형식이 아닌 일반 패턴)" }]);
    expect(r.findings[0]!.message).toContain("vibe-signoff-ignore");
    // 서버 전용 .env(env_file)의 확인 필요는 노출이 아니다
    expect(status({ secrets_suspected: [{ ...suspected[0], via: "env_file" }] })["security/secret-exposure"]!.status).toBe("pass");
    // 확실한 키와 함께 있으면 확실한 실패가 이긴다 (T166)
    const both = status({ secrets_suspected: suspected, secrets_exposed: [{ rule: "openai-api-key", masked: "sk-p****", via: "hardcoded", file: "src/b.ts", line: 1 }] });
    expect(both["security/secret-exposure"]).toMatchObject({ status: "fail", mitigated: false });
  });

  it("security/db-access: 통과 / 실패(RLS 없음) / 확인 필요(SQL 없이 .from()) / Supabase·Firebase 안 쓰면 N/A", () => {
    const base = { uses_supabase: true, supabase_migrations: ["supabase/migrations/1.sql"] };
    expect(status(base)["security/db-access"]!.status).toBe("pass");
    expect(status({ ...base, supabase_tables_without_rls: [{ table: "posts", file: "x.sql", line: 1 }] })["security/db-access"]!.status).toBe("fail");
    const review = status({ uses_supabase: true, supabase_migrations: [], supabase_from_calls: [{ file: "a.ts", line: 2 }] })["security/db-access"]!;
    expect(review).toMatchObject({ status: "needs_review", score: 0.5, mitigated: true });
    expect(review.findings[0]!.message).toContain("Supabase 대시보드에서 테이블의 RLS가 켜져 있는지 확인하세요");
    expect(status({})["security/db-access"]!.status).toBe("na");
  });

  it("T96·T97 누구나 읽기·추가 정책 → db-access 확인 필요 (차단 아님), 수정·삭제만 있으면 영향 없음", () => {
    const base = { uses_supabase: true, supabase_migrations: ["1.sql"] };
    for (const command of ["select", "insert"]) {
      const r = status({ ...base, supabase_open_policies: [{ table: "posts", command, file: "1.sql", line: 3 }] })["security/db-access"]!;
      expect(r, command).toMatchObject({ status: "needs_review", mitigated: true });
      expect(r.findings[0]!.message).toContain("누구나 읽거나 추가할 수 있는 정책");
    }
    expect(status({ ...base, supabase_open_policies: [{ table: "posts", command: "update" }] })["security/db-access"]!.status).toBe("pass");
  });

  it("T98·T99 security/rls-open-write: 수정·삭제·전부 using (true) → 실패 0점, 치명 등급이라 차단 (2026-12-04 높음→치명)", () => {
    const run = (facts: Record<string, unknown>, config: Config = {}) => {
      const map = new Map(Object.entries({ scan_mode: "static", uses_supabase: true, ...facts }));
      const evals = new Map(KB.obligations.map((o) => [o.id, evaluate(o, map, "static", KB.labels)]));
      const { results, warnings } = buildResults(KB.obligations, evals, config, "static");
      return { r: results.find((x) => x.id === "security/rls-open-write")!, blocked: results.some((x) => x.grade === "critical" && x.status === "fail"), warnings };
    };
    for (const command of ["update", "delete", "all"]) {
      const { r, blocked } = run({ supabase_open_policies: [{ table: "posts", command, file: "1.sql", line: 5 }] });
      expect(r, command).toMatchObject({ status: "fail", score: 0, grade: "critical", findings: [{ location: { file: "1.sql", line: 5 } }] });
      expect(blocked).toBe(true);
      expect(r.fix).toContain('"security/rls-open-write": "pass"');
    }
    expect(run({ supabase_open_policies: [{ table: "posts", command: "select" }] }).r.status).toBe("pass");
    expect(run({ supabase_open_policies: [] }).r.status).toBe("pass");
    expect(run({}).r.status).toBe("pass");
  });

  it("T99a confirmable: auto지만 confirmations: pass로 풀 수 있다 (경고 없음)", () => {
    const map = new Map<string, unknown>([["uses_supabase", true], ["supabase_open_policies", [{ table: "guestbook", command: "update" }]]]);
    const evals = new Map(KB.obligations.map((o) => [o.id, evaluate(o, map, "static", KB.labels)]));
    const { results, warnings } = buildResults(KB.obligations, evals, { confirmations: { "security/rls-open-write": "pass" } }, "static");
    expect(results.find((x) => x.id === "security/rls-open-write")).toMatchObject({ status: "pass", confirmed: true });
    expect(warnings.join()).not.toContain("rls-open-write");
  });

  describe("권한 검사 (2026-12-04)", () => {
    const SB = { uses_supabase: true, supabase_migrations: ["1.sql"] };
    const lo = (command: string, source = "supabase") => ({ source, target: "orders", command, file: "1.sql", line: 3 });
    const blocked = (rs: Record<string, Result>) => Object.values(rs).some((x) => x.grade === "critical" && x.status === "fail");

    it("authz-owner-check: 로그인만 확인하는 수정·삭제·전부 → 치명 실패(차단), confirmations 안내 / 본인 조건뿐 → 통과", () => {
      for (const command of ["update", "delete", "all"]) {
        const rs = status({ ...SB, authz_login_only: [lo(command)] });
        expect(rs["security/authz-owner-check"], command).toMatchObject({ status: "fail", grade: "critical", findings: [{ location: { file: "1.sql", line: 3 } }] });
        expect(blocked(rs)).toBe(true);
        expect(rs["security/authz-owner-check"]!.fix).toContain('"security/authz-owner-check": "pass"');
      }
      expect(status({ uses_firebase: true, firebase_rules_files: ["firestore.rules"], authz_login_only: [lo("all", "firebase")] })["security/authz-owner-check"]!.status).toBe("fail");
      expect(status({ ...SB, authz_login_only: [lo("select"), lo("insert")] })["security/authz-owner-check"]!.status).toBe("pass");
      expect(status({ ...SB, authz_login_only: [] })["security/authz-owner-check"]!.status).toBe("pass");
      expect(status({})["security/authz-owner-check"]!.status).toBe("na");
    });

    it("authz-login-only: 로그인만 확인하는 읽기·추가, 소유자 필드 바꿔치기 → 확인 필요(높음, 차단 없음) / 없으면 통과", () => {
      for (const command of ["select", "insert"]) {
        const rs = status({ ...SB, authz_login_only: [lo(command)] });
        expect(rs["security/authz-login-only"], command).toMatchObject({ status: "needs_review", grade: "high", findings: [{ location: { file: "1.sql", line: 3 } }] });
        expect(blocked(rs)).toBe(false);
      }
      const transfer = status({ uses_firebase: true, firebase_rules_files: ["firestore.rules"], firebase_owner_field_unchecked: [{ field: "authorId", target: "/posts/{id}", file: "firestore.rules", line: 2 }] });
      expect(transfer["security/authz-login-only"]).toMatchObject({ status: "needs_review", findings: [{ location: { file: "firestore.rules", line: 2 } }] });
      expect(transfer["security/authz-login-only"]!.findings[0]!.message).toContain("request.resource.data");
      expect(status({ ...SB, authz_login_only: [lo("update")] })["security/authz-login-only"]!.status).toBe("pass");
      expect(status({})["security/authz-login-only"]!.status).toBe("na");
    });

    it("SQL·규칙 파일이 없으면 정책을 볼 수 없으므로 authz 두 의무는 N/A (pass로 오해하지 않게, 대시보드 안내는 db-access만)", () => {
      for (const facts of [{ uses_supabase: true, supabase_migrations: [] }, { uses_firebase: true, firebase_rules_files: [] }, { uses_supabase: true }]) {
        const rs = status(facts);
        expect(rs["security/authz-owner-check"]!.status, JSON.stringify(facts)).toBe("na");
        expect(rs["security/authz-login-only"]!.status, JSON.stringify(facts)).toBe("na");
      }
      const dash = status({ uses_supabase: true, supabase_migrations: [], supabase_from_calls: [{ file: "a.ts", line: 1 }] });
      expect(dash["security/db-access"]!.status).toBe("needs_review");
      expect(dash["security/authz-owner-check"]!.status).toBe("na");
      // 규칙 파일이 있으면 적용된다 (문제 없으면 pass)
      expect(status({ uses_firebase: true, firebase_rules_files: ["firestore.rules"], authz_login_only: [] })["security/authz-owner-check"]!.status).toBe("pass");
    });

    it("Firebase 쓰기가 열린 규칙(write·read, write: if true)은 db-access 치명 실패 → 차단 (storage.rules 포함)", () => {
      const rs = status({ uses_firebase: true, firebase_rules_files: ["storage.rules"], firebase_open_rules: [{ file: "storage.rules", line: 2 }] });
      expect(rs["security/db-access"]).toMatchObject({ status: "fail", grade: "critical", findings: [{ location: { file: "storage.rules", line: 2 } }] });
      expect(blocked(rs)).toBe(true);
    });

    it("public-storage: 공개 버킷 → 확인 필요 / 설정 없이 storage 호출 → 대시보드 확인 필요 / 비공개 설정만 → 통과 / storage 안 씀 → N/A", () => {
      const pub = status({ ...SB, storage_configs: ["1.sql"], public_storage_buckets: [{ name: "avatars", file: "1.sql", line: 1 }] })["security/public-storage"]!;
      expect(pub).toMatchObject({ status: "needs_review", grade: "high", findings: [{ location: { file: "1.sql", line: 1 } }] });
      const dash = status({ uses_supabase: true, storage_calls: [{ file: "a.ts", line: 1 }], storage_configs: [] })["security/public-storage"]!;
      expect(dash.status).toBe("needs_review");
      expect(dash.findings[0]!.message).toContain("대시보드에서 버킷 공개 여부");
      expect(status({ ...SB, storage_calls: [{ file: "a.ts", line: 1 }], storage_configs: ["1.sql"], public_storage_buckets: [] })["security/public-storage"]!.status).toBe("pass");
      expect(status(SB)["security/public-storage"]!.status).toBe("na");
    });

    it("privileged-functions: auth 확인 없는 security definer·anon 쓰기 권한 → 확인 필요 / 없으면 통과 / SQL 없음 → N/A", () => {
      const r = status({ ...SB, privileged_sql: [{ kind: "security_definer", name: "delete_order", file: "1.sql", line: 9 }] })["security/privileged-functions"]!;
      expect(r).toMatchObject({ status: "needs_review", grade: "high", findings: [{ location: { file: "1.sql", line: 9 } }] });
      expect(status({ ...SB, privileged_sql: [] })["security/privileged-functions"]!.status).toBe("pass");
      expect(status({ uses_supabase: true, supabase_migrations: [] })["security/privileged-functions"]!.status).toBe("na");
    });

    it("admin-api: 역할 확인 없는 관리자 API → 확인 필요 / 역할 확인 → 통과 / 관리자 API 없음 → N/A", () => {
      const at = { file: "app/api/admin/route.ts", line: 1 };
      expect(status({ admin_api_routes: [{ role_checked: false, ...at }] })["security/admin-api"]).toMatchObject({ status: "needs_review", findings: [{ location: at }] });
      expect(status({ admin_api_routes: [{ role_checked: true, ...at }] })["security/admin-api"]!.status).toBe("pass");
      expect(status({ admin_api_routes: [] })["security/admin-api"]!.status).toBe("na");
    });

    it("idor: ID로 조회하는데 소유자 조건 없음 → 확인 필요 / 소유자 조건 → 통과 / 대상 라우트 없음 → N/A", () => {
      const at = { file: "app/api/orders/[id]/route.ts", line: 1 };
      expect(status({ id_routes: [{ param: "id", owner_checked: false, ...at }] })["security/idor"]).toMatchObject({ status: "needs_review", findings: [{ location: at }] });
      expect(status({ id_routes: [{ param: "id", owner_checked: true, ...at }] })["security/idor"]!.status).toBe("pass");
      expect(status({ id_routes: [] })["security/idor"]!.status).toBe("na");
    });

    it("의도한 공유는 confirmations: pass로 푼다 (확인 필요 항목도)", () => {
      const map = new Map<string, unknown>([["uses_supabase", true], ["supabase_migrations", ["1.sql"]], ["authz_login_only", [lo("update"), lo("select")]]]);
      const evals = new Map(KB.obligations.map((o) => [o.id, evaluate(o, map, "static", KB.labels)]));
      const confirmations = { "security/authz-owner-check": "pass", "security/authz-login-only": "pass" } as const;
      const { results, warnings } = buildResults(KB.obligations, evals, { confirmations }, "static");
      for (const id of Object.keys(confirmations)) expect(results.find((x) => x.id === id), id).toMatchObject({ status: "pass", confirmed: true });
      expect(warnings).toEqual([]);
    });
  });

  describe("로그인 뒤 화면 (2026-12-04)", () => {
    const AUTH = { auth_signals: [{ kind: "call", name: "auth.signUp", file: "a.ts", line: 1 }] };
    const text = (t: string, extra: Record<string, unknown> = {}) => [{ text: t, source: "live", url: "http://a.test/account", ...extra }];

    it("privacy/account-deletion: 로그인 세션으로 본 화면·코드에 탈퇴 기능 → 통과 / 없음 → 확인 필요 / 세션 없음·로그인 기능 없음 → N/A", () => {
      expect(status({ ...AUTH, live_session: true, all_text: text("설정 · 회원 탈퇴") })["privacy/account-deletion"]!.status).toBe("pass");
      expect(status({ ...AUTH, live_session: true, all_text: text("Delete account") })["privacy/account-deletion"]!.status).toBe("pass");
      const none = status({ ...AUTH, live_session: true, all_text: text("내 계정 · 주문 내역") })["privacy/account-deletion"]!;
      expect(none).toMatchObject({ status: "needs_review", grade: "medium" });
      expect(none.fix).toContain('"privacy/account-deletion": "pass"');
      expect(status({ ...AUTH, all_text: text("내 계정") })["privacy/account-deletion"]!.status).toBe("na");
      expect(status({ live_session: true, all_text: text("내 계정") })["privacy/account-deletion"]!.status).toBe("na");
    });

    it("security/secret-exposure: 프로젝트 안의 로그인 세션 파일이 git에 올라가거나 무시되지 않음 → 실패(차단)", () => {
      const r = status({ session_files_exposed: [{ reason: "tracked", file: "playwright/.auth/user.json", line: 1 }] })["security/secret-exposure"]!;
      expect(r).toMatchObject({ status: "fail", grade: "critical", findings: [{ location: { file: "playwright/.auth/user.json", line: 1 } }] });
      expect(r.findings[0]!.message).toContain("로그인 세션");
      expect(status({ session_files_exposed: [] })["security/secret-exposure"]!.status).toBe("pass");
    });
  });

  describe("7단계 의무 통과·실패", () => {
    const PAY = { payment_sdks: [{ name: "토스페이먼츠", file: "package.json", line: 3 }] };
    const text = (...t: string[]) => t.map((x) => ({ text: x, source: "jsx", file: "src/a.jsx", line: 1 }));

    it("commerce/terms-display: 약관 흔적 없음 → 확실한 실패(차단) / 약관 페이지 → 통과 / 결제 없음 → N/A", () => {
      expect(status(PAY)["commerce/terms-display"]).toMatchObject({ status: "fail", grade: "critical" });
      expect(status({ ...PAY, pages: [{ path: "/terms", source: "code-route" }] })["commerce/terms-display"]!.status).toBe("pass");
      expect(status({ ...PAY, all_text: text("이용약관에 동의합니다") })["commerce/terms-display"]).toMatchObject({ status: "needs_review", mitigated: true });
      expect(status({})["commerce/terms-display"]!.status).toBe("na");
    });
    it("commerce/business-info: 4개 → 통과 / 3개(흔적 있음) → 확인 필요 / 흔적 없음 → 확인 필요 (키워드 증거 상한, T183)", () => {
      const four = text("상호: 리셀마켓", "대표자: 홍길동", "사업자등록번호: 123-45-67890", "통신판매업 신고번호: 2026-서울-0000");
      expect(status({ ...PAY, all_text: four })["commerce/business-info"]!.status).toBe("pass");
      expect(status({ ...PAY, all_text: four.slice(0, 3) })["commerce/business-info"]).toMatchObject({ status: "needs_review", score: 0.5 });
      expect(status({ ...PAY, all_text: text("상호: 리셀마켓") })["commerce/business-info"]).toMatchObject({ status: "needs_review", mitigated: true });
    });
    it("commerce/refund-policy: 페이지 본문에 청약철회 → 통과 / 컴포넌트에만 → 확인 필요", () => {
      expect(status({ ...PAY, pages: [{ path: "/checkout", source: "code-route", text: "7일 이내 청약철회" }] })["commerce/refund-policy"]!.status).toBe("pass");
      expect(status({ ...PAY, all_text: text("7일 이내 청약철회") })["commerce/refund-policy"]!.status).toBe("needs_review");
    });
    it("advertising/unsupported-claims: '업계 1위' → 확인 필요(위치 옆에 문구) / 일반 문구 → 통과", () => {
      const r = status({ all_text: text("업계 1위 명품 거래") })["advertising/unsupported-claims"]!;
      expect(r).toMatchObject({ status: "needs_review", findings: [{ detail: "업계 1위 명품 거래" }] });
      expect(status({ all_text: text("정품만 판매합니다") })["advertising/unsupported-claims"]!.status).toBe("pass");
    });
    it("advertising/fake-reviews: 하드코딩 후기 → 확인 필요 / 후기 컴포넌트 없음 → N/A", () => {
      const comp = { review_components: [{ file: "src/Reviews.jsx", line: 1 }] };
      expect(status({ ...comp, hardcoded_reviews: [{ count: 3, file: "src/Reviews.jsx", line: 1 }] })["advertising/fake-reviews"]!.status).toBe("needs_review");
      expect(status({ ...comp, hardcoded_reviews: [] })["advertising/fake-reviews"]!.status).toBe("pass");
      expect(status({})["advertising/fake-reviews"]!.status).toBe("na");
    });
    it("privacy/minimal-collection: 주소·전화번호 → 확인 필요(받는 항목 표시) / 이메일만 → 통과", () => {
      const fields = [{ name: "email", kind: "email" }, { name: "addr", kind: "address" }, { name: "tel", kind: "phone" }];
      const r = status({ ...PERSONAL, personal_forms: [{ ...form(), fields }] })["privacy/minimal-collection"]!;
      expect(r).toMatchObject({ status: "needs_review", findings: [{ detail: "이메일, 주소, 전화번호" }] });
      expect(status(PERSONAL)["privacy/minimal-collection"]!.status).toBe("pass");
      // 결제 SDK가 있으면 배송 안내 문장을 덧붙인다 (판정은 같다, 사용자 결정 2026-11-29)
      const withPay = status({ ...PERSONAL, ...PAY, personal_forms: [{ ...form(), fields }] })["privacy/minimal-collection"]!;
      expect(withPay.status).toBe("needs_review");
      expect(withPay.message).toContain("배송이 필요한 상품이면 전화번호·주소는 필요한 항목입니다. 디지털 상품만 판다면 빼세요.");
      expect(r.message).not.toContain("배송");
    });
    it("ux/button-labels: '클릭'·빈 버튼 → 확인 필요 / 명확한 문구 → 통과", () => {
      const r = status({ buttons: [{ label: "클릭", file: "a.html", line: 3 }, { label: "", file: "a.html", line: 4 }] })["ux/button-labels"]!;
      expect(r.status).toBe("needs_review");
      expect(r.findings.map((f) => f.detail)).toEqual(['"클릭"', "(라벨 없음)"]);
      expect(status({ buttons: [{ label: "결제하기" }] })["ux/button-labels"]!.status).toBe("pass");
    });
    it("security/dependencies: 배포 critical·high → 실패(높음, 차단 아님) / 개발용만 → 통과 / 없음 → 통과 / 조회 안 함(--no-network) → N/A (T209)", () => {
      const audit = [{ name: "zod", version: "4.6.7", vulns: [] }];
      const vuln = {
        dependency_audit: audit,
        dependency_groups: [
          { top: "lodash", packages: 1, vulns: 2, severity: "high", deployed: true, deployed_severity: "high" },
          { top: "eslint", packages: 1, vulns: 1, severity: "critical", deployed: false },
        ],
      };
      const r = status(vuln)["security/dependencies"]!;
      expect(r).toMatchObject({ status: "fail", grade: "high" });
      expect(r.findings.map((f) => f.detail)).toEqual(["lodash 아래 1개 패키지, 취약점 2건 (가장 높은 심각도: high(높음)) → lodash 업데이트"]);
      expect(status({ dependency_audit: audit, dependency_groups: [vuln.dependency_groups[1]] })["security/dependencies"]!.status).toBe("pass");
      expect(r.fix).toContain("간접 의존성은 직접 고칠 수 없으니 상위 패키지를 업데이트하거나 npm audit fix");
      expect(status({ dependency_audit: [{ name: "zod", version: "4.6.7", vulns: [] }] })["security/dependencies"]!.status).toBe("pass");
      expect(status({})["security/dependencies"]!.status).toBe("na");
    });
  });

  it("security/dangerous-patterns: 통과 / 확인 필요(semi)", () => {
    expect(status({ dangerous_patterns: [] })["security/dangerous-patterns"]!.status).toBe("pass");
    expect(status({ dangerous_patterns: [{ kind: "eval", file: "a.ts", line: 1 }] })["security/dangerous-patterns"]!.status).toBe("needs_review");
  });

  it("법적 항목의 조문은 모두 미확인(TODO)이고 references가 있다, 약관·보안은 principle 없음", () => {
    for (const o of KB.obligations) {
      if (o.category === "ux" || o.category === "security") expect(o.principle).toBeUndefined();
      else expect(o.principle, o.id).toMatchObject({ article: "TODO-확인필요", source: null, verified_at: null, references: expect.any(Array) });
    }
    const results = Object.values(status({ ...PERSONAL, pages: [privacy()] }));
    expect(unverifiedArticles(results)).toEqual(["advertising/unsupported-claims", "privacy/policy-page", "privacy/policy-contents", "privacy/consent-checkbox", "privacy/minimal-collection"]);
  });
});
