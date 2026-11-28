#!/usr/bin/env node
import { existsSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { Command, CommanderError, Option } from "commander";
import { loadConfig, UserError } from "./config.js";
import { renderJson } from "./reporters/json.js";
import { renderTerminal } from "./reporters/terminal.js";
import { scan, TOOL_VERSION } from "./scan.js";
import { exitCodeOf } from "./score/index.js";
import { BROWSER_ORDER, launchBrowser, loadLiveTools, type BrowserName } from "./rules/live/browser.js";
import { crawl, type LiveResult } from "./rules/live/crawl.js";
import { lockPackages, queryOsv, type AuditResult } from "./adapters/osv.js";
import { collectFiles } from "./scanner/files.js";

interface ScanFlags {
  live?: string;
  browser?: BrowserName;
  network: boolean;
  ai?: boolean;
  region?: "kr" | "global";
  format: "terminal" | "json" | "markdown" | "html" | "sarif";
  output?: string;
  config?: string;
}

// 명세(docs/spec/cli.md)에 있지만 뒤 단계에서 구현하는 옵션
function rejectUnimplemented(flags: ScanFlags) {
  if (flags.browser && !flags.live) throw new UserError("--browser는 --live와 함께 쓰세요.");
  if (flags.live && !/^https?:\/\//i.test(flags.live)) throw new UserError(`--live 주소는 http:// 또는 https://로 시작해야 합니다: ${flags.live}`);
  if (flags.ai) throw new UserError("--ai는 아직 지원하지 않습니다.");
  if (!["terminal", "json"].includes(flags.format))
    throw new UserError(`--format ${flags.format}은 아직 지원하지 않습니다 (8단계에서 추가 예정). terminal 또는 json을 쓰세요.`);
}

// 사용자가 준 URL과 같은 origin만 연다. 설정 파일 pages의 같은 origin 주소도 함께 연다.
async function renderLive(url: string, pages: string[], preferred?: BrowserName): Promise<LiveResult> {
  const tools = await loadLiveTools();
  const browser = await launchBrowser(tools, preferred);
  try {
    return await crawl(tools, browser, url, pages);
  } finally {
    await browser.close();
  }
}

// OSV: package-lock.json의 공개 레지스트리 패키지 이름·버전만 보낸다. 실패해도 검사는 계속한다 (N/A + 경고).
async function auditDependencies(root: string, warn: (m: string) => void): Promise<AuditResult | undefined> {
  const packages = lockPackages(collectFiles(root).filter((f) => f.path === "package-lock.json"));
  if (!packages) {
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

async function runScan(dirArg: string | undefined, flags: ScanFlags): Promise<number> {
  rejectUnimplemented(flags);
  const root = resolve(dirArg ?? ".");
  if (!existsSync(root) || !statSync(root).isDirectory()) throw new UserError(`폴더가 없습니다: ${root}`);

  const config = loadConfig(flags.config ? resolve(flags.config) : join(root, "signoff.config.json"), Boolean(flags.config));
  const early: string[] = [];
  const audit = flags.network ? await auditDependencies(root, (m) => early.push(m)) : undefined;
  const live = flags.live ? await renderLive(flags.live, Object.values(config.pages ?? {}).filter((v): v is string => Boolean(v)), flags.browser) : undefined;
  const { report, warnings } = scan(
    root,
    config,
    { network: flags.network, region: flags.region ?? config.region ?? "kr" },
    undefined,
    { live, audit },
  );

  for (const w of [...early, ...warnings]) process.stderr.write(`경고: ${w}\n`);
  // 터미널에 바로 출력할 때만 너비에 맞춰 줄을 나눈다 (긴 줄을 터미널이 접으면 공백이 사라져 보인다)
  const width = !flags.output && process.stdout.isTTY ? process.stdout.columns : undefined;
  const text = flags.format === "json" ? renderJson(report) : renderTerminal(report, width);
  if (flags.output) writeFileSync(flags.output, text);
  else process.stdout.write(text);
  return exitCodeOf(report.score.verdict);
}

const program = new Command()
  .name("vibe-signoff")
  .description("바이브코딩으로 만든 웹 서비스를 배포 전에 점검합니다")
  .version(TOOL_VERSION)
  .exitOverride()
  .configureOutput({ outputError: (str, write) => write(`명령줄 오류: ${str}`) });

program
  .command("scan")
  .description("프로젝트를 검사하고 점수와 판정을 출력합니다")
  .argument("[dir]", "검사할 폴더 (기본: 현재 폴더)")
  .option("--live <url>", "렌더링 검사할 URL")
  .addOption(new Option("--browser <name>", "렌더링에 쓸 브라우저 (기본: chrome → msedge → chromium 순서로 찾음)").choices(BROWSER_ORDER))
  .option("--no-network", "OSV 조회 등 외부 요청을 끕니다")
  .option("--ai", "LLM 의미 검사를 켭니다")
  .addOption(new Option("--region <region>", "지역 기준").choices(["kr", "global"]))
  .addOption(new Option("--format <format>", "리포트 형식").choices(["terminal", "json", "markdown", "html", "sarif"]).default("terminal"))
  .option("--output <file>", "리포트 저장 경로")
  .option("--config <file>", "설정 파일 (기본: <dir>/signoff.config.json)")
  .action(async (dir: string | undefined, flags: ScanFlags) => {
    process.exitCode = await runScan(dir, flags);
  });

try {
  await program.parseAsync();
} catch (err) {
  if (err instanceof CommanderError) {
    // 도움말·버전 출력은 정상 종료
    process.exitCode = err.code === "commander.helpDisplayed" || err.code === "commander.version" || err.code === "commander.help" ? 0 : 2;
  } else if (err instanceof UserError) {
    process.stderr.write(`오류: ${err.message}\n`);
    process.exitCode = 2;
  } else {
    process.stderr.write(`예상하지 못한 오류: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}\n`);
    process.exitCode = 2;
  }
}
