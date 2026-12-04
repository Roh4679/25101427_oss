#!/usr/bin/env node
import { findApps, lockFilesFor } from "./scanner/apps.js";
import { existsSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { Command, CommanderError, Help, Option } from "commander";
import { lockPackages, mergePackages, queryOsv, type AuditResult } from "./adapters/osv.js";
import { CHECKLIST_FILE, provided, type ChecklistFile } from "./checklist/index.js";
import { loadConfig, UserError } from "./config.js";
import { renderExplain, renderStale } from "./reporters/explain.js";
import { renderHtml } from "./reporters/html.js";
import { renderJson } from "./reporters/json.js";
import { renderMarkdown } from "./reporters/markdown.js";
import { renderFixPrompt } from "./reporters/prompt.js";
import { renderSarif } from "./reporters/sarif.js";
import { renderTerminal } from "./reporters/terminal.js";
import { BROWSER_ORDER, launchBrowser, loadLiveTools, type BrowserName } from "./rules/live/browser.js";
import { crawl, type CrawlOptions, type LiveResult } from "./rules/live/crawl.js";
import { loadSession, saveSession, SESSION_MAX_DAYS, sessionFile, type StorageState } from "./rules/live/session.js";
import { loadDefaultKnowledge, scan, TOOL_VERSION } from "./scan.js";
import { collectFiles } from "./scanner/files.js";
import { hashRoutes } from "./scanner/routes/code-routes.js";
import { exitCodeOf } from "./score/index.js";
import type { Report } from "./types.js";

type Format = "terminal" | "json" | "markdown" | "html" | "sarif";

interface ScanFlags {
  live?: string;
  browser?: BrowserName;
  session: boolean; // --no-session이면 false
  network: boolean;
  ai?: boolean;
  region?: "kr" | "global";
  format: Format;
  output?: string;
  config?: string;
}

function checkFlags(flags: ScanFlags) {
  if (flags.browser && !flags.live) throw new UserError("--browser는 --live와 함께 쓰세요.");
  if (flags.live && !/^https?:\/\//i.test(flags.live)) throw new UserError(`--live 주소는 http:// 또는 https://로 시작해야 합니다: ${flags.live}`);
  if (flags.ai) throw new UserError("--ai는 아직 지원하지 않습니다.");
}

function projectRoot(dirArg: string | undefined): string {
  const root = resolve(dirArg ?? ".");
  if (!existsSync(root) || !statSync(root).isDirectory()) throw new UserError(`폴더가 없습니다: ${root}`);
  return root;
}

// 사용자가 준 URL과 같은 origin만 연다. 설정 파일 pages의 같은 origin 주소도 함께 연다.
async function renderLive(url: string, pages: string[], preferred: BrowserName | undefined, opts: CrawlOptions): Promise<LiveResult> {
  const tools = await loadLiveTools();
  const browser = await launchBrowser(tools, preferred);
  try {
    return await crawl(tools, browser, url, pages, opts);
  } finally {
    await browser.close();
  }
}

// 위험한 링크 목록 + (있으면) 저장한 로그인 세션. 세션은 --live 주소와 origin이 같고 7일 안일 때만 쓴다.
function crawlOptions(root: string, flags: ScanFlags, warn: (m: string) => void): CrawlOptions {
  const opts: CrawlOptions = { skip: loadDefaultKnowledge().crawlSkip };
  if (!flags.session || !flags.live) return opts;
  const file = sessionFile(root);
  const loaded = loadSession(file);
  if (loaded.status === "expired") warn(`저장한 로그인 세션이 ${SESSION_MAX_DAYS}일이 지나 쓰지 않습니다 (${loaded.createdAt.slice(0, 10)} 저장). vibe-signoff login으로 다시 로그인하세요.`);
  if (loaded.status === "invalid") warn(`로그인 세션 파일을 읽지 못해 쓰지 않습니다: ${file}. vibe-signoff login으로 다시 저장하세요.`);
  if (loaded.status !== "ok") return opts;
  const origin = new URL(flags.live).origin;
  if (loaded.session.origin !== origin) {
    warn(`저장한 로그인 세션은 ${loaded.session.origin} 용이라 ${origin} 검사에는 쓰지 않습니다.`);
    return opts;
  }
  return { ...opts, storageState: loaded.session.state, sessionCreatedAt: loaded.session.created_at };
}

// login: 보이는 브라우저에서 사람이 직접 로그인 → Enter → 세션(쿠키·저장소)만 사용자 홈에 저장. 비밀번호는 보지 않는다.
async function runLogin(dirArg: string | undefined, flags: { live: string; browser?: BrowserName }): Promise<number> {
  if (!/^https?:\/\//i.test(flags.live)) throw new UserError(`--live 주소는 http:// 또는 https://로 시작해야 합니다: ${flags.live}`);
  const root = projectRoot(dirArg);
  const tools = await loadLiveTools();
  const browser = await launchBrowser(tools, flags.browser, false);
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(flags.live).catch(() => undefined);
    process.stdout.write(
      [
        "열린 브라우저 창에서 직접 로그인하세요. 이 도구는 비밀번호를 보지 않고, 로그인한 뒤의 세션(쿠키)만 저장합니다.",
        "실제 사용자 데이터가 바뀌지 않도록 테스트 계정·스테이징 환경을 권장합니다.",
        "",
      ].join("\n"),
    );
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    await rl.question("로그인을 마쳤으면 Enter를 누르세요: ");
    rl.close();
    const state = (await context.storageState()) as StorageState;
    const file = sessionFile(root);
    saveSession(file, new URL(flags.live).origin, state);
    process.stdout.write(
      `세션을 저장했습니다: ${file}\n이제 vibe-signoff scan --live ${flags.live} 가 이 세션으로 로그인 뒤 화면까지 검사합니다 (${SESSION_MAX_DAYS}일 동안, 끄려면 --no-session).\n이 파일은 비밀값입니다. 다른 사람과 공유하지 마세요.\n`,
    );
    return 0;
  } finally {
    await browser.close();
  }
}

// OSV: package-lock.json의 공개 레지스트리 패키지 이름·버전만 보낸다. 실패해도 검사는 계속한다 (N/A + 경고).
// lock 파일은 앱마다 찾는다 (하위 폴더 앱, apps.ts lockFilesFor). 같은 이름@버전은 한 번만, 어느 앱에서든 배포용이면 배포용
async function auditDependencies(root: string, warn: (m: string) => void): Promise<AuditResult | undefined> {
  const files = collectFiles(root);
  const locks = lockFilesFor(findApps(files), files.filter((f) => /(?:^|\/)package-lock\.json$/.test(f.path)).map((f) => f.path));
  const packages = mergePackages(locks.flatMap((p) => lockPackages([{ path: "package-lock.json", content: files.find((f) => f.path === p)!.content }]) ?? []));
  if (locks.length === 0) {
    warn("package-lock.json이 없어 의존성 취약점(OSV)을 조회하지 않았습니다.");
    return undefined;
  }
  try {
    return await queryOsv(packages);
  } catch (e) {
    warn(`OSV 조회에 실패해 의존성 취약점 검사를 건너뜁니다 (${(e as Error).message}).`);
    return undefined;
  }
}

const RENDER: Record<Exclude<Format, "terminal">, (r: Report) => string> = { json: renderJson, markdown: renderMarkdown, html: renderHtml, sarif: renderSarif };

function write(text: string, output?: string) {
  if (output) writeFileSync(output, text);
  else process.stdout.write(text);
}

async function runScan(dirArg: string | undefined, flags: ScanFlags): Promise<number> {
  checkFlags(flags);
  const root = projectRoot(dirArg);
  const config = loadConfig(flags.config ? resolve(flags.config) : join(root, "signoff.config.json"), Boolean(flags.config));
  const early: string[] = [];
  const audit = flags.network ? await auditDependencies(root, (m) => early.push(m)) : undefined;
  // 설정 파일 pages + 정적 분석으로 찾은 해시 라우트(버튼으로만 바뀌는 화면 포함)를 직접 방문한다
  const { visit = [], ...kindPages } = config.pages ?? {};
  const extra = flags.live ? [...Object.values(kindPages).filter((v): v is string => Boolean(v)), ...visit, ...hashRoutes(collectFiles(root))] : [];
  const live = flags.live ? await renderLive(flags.live, extra, flags.browser, crawlOptions(root, flags, (m) => early.push(m))) : undefined;
  const { report, warnings } = scan(root, config, { network: flags.network, region: flags.region ?? config.region ?? "kr" }, undefined, { live, audit });

  for (const w of [...early, ...warnings]) process.stderr.write(`경고: ${w}\n`);
  // 터미널에 바로 출력할 때만 너비에 맞춰 줄을 나눈다 (긴 줄을 터미널이 접으면 공백이 사라져 보인다)
  const width = !flags.output && process.stdout.isTTY ? process.stdout.columns : undefined;
  write(flags.format === "terminal" ? renderTerminal(report, width) : RENDER[flags.format](report), flags.output);
  return exitCodeOf(report.score.verdict);
}

// fix --rule <id>: 수정 요청문. 정적 검사 결과로 만든다 (네트워크·브라우저 없이)
function runFix(dirArg: string | undefined, flags: { rule: string; config?: string; region?: "kr" | "global" }): number {
  const kb = loadDefaultKnowledge();
  if (!kb.obligations.some((o) => o.id === flags.rule)) throw new UserError(`지식 베이스에 없는 의무입니다: ${flags.rule} (vibe-signoff explain으로 id를 확인하세요)`);
  const root = projectRoot(dirArg);
  const config = loadConfig(flags.config ? resolve(flags.config) : join(root, "signoff.config.json"), Boolean(flags.config));
  const { report } = scan(root, config, { network: false, region: flags.region ?? config.region ?? "kr" }, kb);
  const r = report.results.find((x) => x.id === flags.rule)!;
  if (r.status === "pass" || r.status === "na") {
    process.stdout.write(`${flags.rule}은(는) ${r.status === "pass" ? "통과" : "해당 없음"}이라 고칠 내용이 없습니다.\n`);
    return 0;
  }
  process.stdout.write(renderFixPrompt(report, r));
  return 0;
}

function runExplain(id: string): number {
  const o = loadDefaultKnowledge().obligations.find((x) => x.id === id);
  if (!o) throw new UserError(`지식 베이스에 없는 의무입니다: ${id}`);
  process.stdout.write(renderExplain(o));
  return 0;
}

// checklist [dir]: 터미널이면 하나씩 묻고 <dir>/signoff.checklist.json에 저장한다. --print면 묻지 않고 보여 주기만.
async function runChecklist(dirArg: string | undefined, flags: { print?: boolean }): Promise<number> {
  const root = projectRoot(dirArg);
  const kb = loadDefaultKnowledge();
  const { report } = scan(root, {}, { network: false, region: "kr" }, kb);
  const files = collectFiles(root);
  const ask = !flags.print && process.stdin.isTTY && process.stdout.isTTY;
  const rl = ask ? createInterface({ input: process.stdin, output: process.stdout }) : undefined;
  const answers: ChecklistFile["answers"] = {};
  process.stdout.write("수동 체크리스트 (점수에는 넣지 않습니다)\n\n");
  try {
    for (const [i, item] of kb.checklist.entries()) {
      process.stdout.write(`${i + 1}. ${item.question}\n${provided(item, report, files).map((l) => `   - ${l}\n`).join("")}`);
      if (!rl) {
        process.stdout.write("\n");
        continue;
      }
      const a = (await rl.question("   답 (y: 예 / n: 아니오 / 엔터: 건너뛰기): ")).trim().toLowerCase();
      answers[item.id] = { answer: a === "y" || a === "예" ? "yes" : a === "n" || a === "아니오" ? "no" : "skip" };
      process.stdout.write("\n");
    }
  } finally {
    rl?.close();
  }
  if (rl) {
    const file = join(root, CHECKLIST_FILE);
    writeFileSync(file, `${JSON.stringify({ answered_at: new Date().toISOString().slice(0, 10), answers }, null, 2)}\n`);
    process.stdout.write(`답을 저장했습니다: ${file}\n다음 scan 리포트에 참고용으로 붙습니다.\n`);
  } else {
    process.stdout.write("답하려면 터미널에서 직접 실행하세요 (--print 없이).\n");
  }
  return 0;
}

function runKnowledge(flags: { stale?: string }): number {
  const days = Number(flags.stale ?? 365);
  if (!Number.isInteger(days) || days < 0) throw new UserError("--stale에는 0 이상의 정수(일)를 주세요.");
  process.stdout.write(renderStale(loadDefaultKnowledge().obligations, days));
  return 0;
}

// ---- 한국어 도움말 (commander 기본 영어 문구 대신)
class KoreanHelp extends Help {
  override commandUsage(cmd: Command): string {
    return super.commandUsage(cmd).replace("[options]", "[옵션]").replace("[command]", "[명령]");
  }
  override optionDescription(o: Option): string {
    const extra = [
      ...(o.argChoices ? [`선택: ${o.argChoices.join(", ")}`] : []),
      ...(o.defaultValue !== undefined && !o.negate && typeof o.defaultValue !== "boolean" ? [`기본값: ${String(o.defaultValue)}`] : []),
    ];
    return extra.length > 0 ? `${o.description} (${extra.join(", ")})` : o.description;
  }
  override formatHelp(cmd: Command, helper: Help): string {
    const width = helper.padWidth(cmd, helper);
    const item = (term: string, desc: string) => (desc ? `  ${term.padEnd(width + 2)}${desc}` : `  ${term}`);
    const out = [`사용법: ${helper.commandUsage(cmd)}`, ""];
    const desc = helper.commandDescription(cmd);
    if (desc) out.push(desc, "");
    const args = helper.visibleArguments(cmd).map((a) => item(helper.argumentTerm(a), helper.argumentDescription(a)));
    if (args.length > 0) out.push("인자:", ...args, "");
    const opts = helper.visibleOptions(cmd).map((o) => item(helper.optionTerm(o), helper.optionDescription(o)));
    if (opts.length > 0) out.push("옵션:", ...opts, "");
    const cmds = helper.visibleCommands(cmd).map((c) => item(helper.subcommandTerm(c), helper.subcommandDescription(c)));
    if (cmds.length > 0) out.push("명령:", ...cmds, "");
    return out.join("\n");
  }
}

// commander 오류 코드 → 한국어
export function koreanCommanderError(e: CommanderError): string {
  const q = [...e.message.matchAll(/'([^']+)'/g)].map((m) => m[1]);
  switch (e.code) {
    case "commander.unknownOption":
      return `알 수 없는 옵션입니다: ${q[0] ?? ""}`;
    case "commander.unknownCommand":
      return `알 수 없는 명령입니다: ${q[0] ?? ""}`;
    case "commander.missingArgument":
      return `필요한 인자가 없습니다: ${q[0] ?? ""}`;
    case "commander.optionMissingArgument":
      return `옵션에 값이 필요합니다: ${q[0] ?? ""}`;
    case "commander.missingMandatoryOptionValue":
      return `꼭 필요한 옵션이 없습니다: ${q[0] ?? ""}`;
    case "commander.invalidArgument": {
      const choices = e.message.match(/Allowed choices are (.+)\.$/)?.[1];
      return `${q[0] ?? "값"}에 쓸 수 없는 값입니다: ${q[1] ?? ""}${choices ? ` (선택: ${choices})` : ""}`;
    }
    case "commander.excessArguments":
      return "인자가 너무 많습니다.";
    default:
      return e.message.replace(/^error:\s*/, "");
  }
}

const cli = new Command()
  .name("vibe-signoff")
  .description("바이브코딩으로 만든 웹 서비스를 배포 전에 점검합니다")
  .version(TOOL_VERSION, "-V, --version", "버전을 봅니다")
  .helpCommand("help [command]", "명령의 도움말을 봅니다");

// 모든 명령에: 한국어 도움말, 오류는 아래 catch에서 한국어로 쓴다 (commander 기본 영어 출력 끔)
const configure = (c: Command) => {
  c.createHelp = () => new KoreanHelp();
  return c.exitOverride().configureOutput({ outputError: () => undefined }).helpOption("-h, --help", "도움말을 봅니다");
};
configure(cli);

configure(
  cli
    .command("scan")
    .description("프로젝트를 검사하고 점수와 판정을 출력합니다")
    .argument("[dir]", "검사할 폴더 (기본: 현재 폴더)")
    .option("--live <url>", "렌더링 검사할 URL (실행 중인 개발 서버 주소)")
    .addOption(new Option("--browser <name>", "렌더링에 쓸 브라우저 (기본: chrome → msedge → chromium 순서로 찾음)").choices(BROWSER_ORDER))
    .option("--no-session", "저장한 로그인 세션(vibe-signoff login)을 쓰지 않습니다")
    .option("--no-network", "OSV 조회 등 외부 요청을 끕니다")
    .option("--ai", "LLM 의미 검사를 켭니다 (아직 지원하지 않음)")
    .addOption(new Option("--region <region>", "지역 기준").choices(["kr", "global"]))
    .addOption(new Option("--format <format>", "리포트 형식").choices(["terminal", "json", "markdown", "html", "sarif"]).default("terminal"))
    .option("--output <file>", "리포트 저장 경로")
    .option("--config <file>", "설정 파일 (기본: <dir>/signoff.config.json)")
    .action(async (dir: string | undefined, flags: ScanFlags) => {
      process.exitCode = await runScan(dir, flags);
    }),
);

configure(
  cli
    .command("login")
    .description("브라우저에서 직접 로그인해 세션을 저장합니다 (scan --live가 로그인 뒤 화면까지 검사)")
    .argument("[dir]", "프로젝트 폴더 (기본: 현재 폴더, 세션은 사용자 홈에 저장)")
    .requiredOption("--live <url>", "로그인할 서비스 주소")
    .addOption(new Option("--browser <name>", "사용할 브라우저").choices(BROWSER_ORDER))
    .action(async (dir: string | undefined, flags: { live: string; browser?: BrowserName }) => {
      process.exitCode = await runLogin(dir, flags);
    }),
);

configure(
  cli
    .command("fix")
    .description("의무 하나의 AI 수정 요청문을 출력합니다 (Cursor·Claude 등에 붙여 넣기)")
    .requiredOption("--rule <id>", "의무 id (예: privacy/policy-page)")
    .argument("[dir]", "검사할 폴더 (기본: 현재 폴더)")
    .addOption(new Option("--region <region>", "지역 기준").choices(["kr", "global"]))
    .option("--config <file>", "설정 파일 (기본: <dir>/signoff.config.json)")
    .action((dir: string | undefined, flags: { rule: string; config?: string; region?: "kr" | "global" }) => {
      process.exitCode = runFix(dir, flags);
    }),
);

configure(
  cli
    .command("explain")
    .description("의무의 법적 근거, L·I·P와 가중치 근거를 보여 줍니다")
    .argument("<id>", "의무 id (예: commerce/refund-policy)")
    .action((id: string) => {
      process.exitCode = runExplain(id);
    }),
);

configure(
  cli
    .command("checklist")
    .description("수동 체크리스트에 답합니다 (점수 제외, 답은 다음 리포트에 참고용으로 붙음)")
    .argument("[dir]", "검사할 폴더 (기본: 현재 폴더)")
    .option("--print", "묻지 않고 질문과 자료만 보여 줍니다")
    .action(async (dir: string | undefined, flags: { print?: boolean }) => {
      process.exitCode = await runChecklist(dir, flags);
    }),
);

configure(
  cli
    .command("knowledge")
    .description("지식 베이스 상태를 보여 줍니다")
    .option("--stale <일>", "조문이 미확인이거나 확인한 지 N일이 지난 의무 (기본 365)")
    .action((flags: { stale?: string }) => {
      process.exitCode = runKnowledge(flags);
    }),
);

try {
  await cli.parseAsync();
} catch (err) {
  if (err instanceof CommanderError) {
    // 도움말·버전 출력은 정상 종료
    if (err.code === "commander.helpDisplayed" || err.code === "commander.version" || err.code === "commander.help") process.exitCode = 0;
    else {
      process.stderr.write(`명령줄 오류: ${koreanCommanderError(err)}\n도움말: vibe-signoff --help\n`);
      process.exitCode = 2;
    }
  } else if (err instanceof UserError) {
    process.stderr.write(`오류: ${err.message}\n`);
    process.exitCode = 2;
  } else {
    process.stderr.write(`예상하지 못한 오류: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}\n`);
    process.exitCode = 2;
  }
}
