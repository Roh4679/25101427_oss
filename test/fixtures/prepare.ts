import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { z } from "zod";
import { fakeKey } from "../fake-key.js";

// fixture 준비 (fixtures/README.md "fixture 준비"): 골든 테스트와 데모가 함께 쓴다.
// 임시 폴더에 복사 → fixture.setup.json의 파일(.env 등) 생성 → git init → .gitignore를 지켜 add·commit.
// 그래서 .env 같은 파일은 저장소에 두지 않고, 판정은 실제 git 상태로 한다.

// keys: 자리표시 이름 → 가짜 키 모양. 준비할 때 앱 파일·files 안의 자리표시를 실행 시점에 만든 키로 바꾼다
// (저장소에 진짜처럼 보이는 키를 두지 않는다: GitHub 푸시 보호·서비스 유출 알림 방지, test/fake-key.ts)
const keySpec = z.object({ prefix: z.string(), length: z.number().int().min(16), charset: z.enum(["mixed", "upper_digit", "hex"]).optional() }).strict();
const setupSchema = z
  .object({ keys: z.record(z.string().regex(/^FAKE_KEY_[A-Z_]+$/), keySpec).optional(), files: z.record(z.string(), z.string()) })
  .strict();

const readSetup = (dir: string) => {
  const file = join(dir, "fixture.setup.json");
  return existsSync(file) ? setupSchema.parse(JSON.parse(readFileSync(file, "utf8"))) : undefined;
};

// fixture가 준비할 때 넣는 가짜 키 원문 (리포트에 원문이 없는지 확인하는 테스트용)
export function fixtureKeys(dir: string): Record<string, string> {
  const keys = readSetup(dir)?.keys ?? {};
  return Object.fromEntries(Object.entries(keys).map(([token, k]) => [token, fakeKey(k.prefix, k.length, token, k.charset)]));
}

// fixture 앱이 아닌 파일 (정답지·준비 파일)
const NOT_APP = new Set(["fixture.setup.json", "expected.json", "expected.draft.json"]);

// 자연 발생 fixture는 정답지(expected.json)가 확정된 앱만 실행한다 (사용자 결정 2026-12-05).
// 사용자가 정답을 다 붙이기 전에 도구 결과를 보면 평가가 오염된다. 모든 자동 실행이 이 함수를 거친다.
const isNatural = (dir: string) => /[\\/]fixtures[\\/]natural[\\/]/.test(resolve(dir));

// group 폴더(fixtures/intentional, fixtures/natural) 안에서 정답지가 확정된 앱 폴더
export const confirmedFixtures = (group: string): string[] =>
  existsSync(group) ? readdirSync(group).map((n) => join(group, n)).filter((d) => existsSync(join(d, "expected.json"))) : [];

export function prepareFixture(dir: string): string {
  if (isNatural(dir) && !existsSync(join(dir, "expected.json")))
    throw new Error(`정답지가 확정되지 않은 자연 발생 fixture는 실행하지 않습니다: ${basename(dir)} (expected.json을 확정한 뒤 실행)`);
  const root = join(mkdtempSync(join(tmpdir(), "vs-fixture-")), basename(dir));
  cpSync(dir, root, { recursive: true, filter: (src) => !NOT_APP.has(basename(src)) });

  const setup = readSetup(dir);
  if (setup) {
    for (const [path, content] of Object.entries(setup.files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), content);
    }
    const keys = Object.entries(fixtureKeys(dir));
    if (keys.length > 0)
      for (const rel of readdirSync(root, { recursive: true, encoding: "utf8" })) {
        const abs = join(root, rel);
        if (!statSync(abs).isFile()) continue;
        const text = readFileSync(abs, "utf8");
        const out = keys.reduce((t, [token, key]) => t.replaceAll(token, key), text);
        if (out !== text) writeFileSync(abs, out);
      }
  }

  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=fixture", "-c", "user.email=fixture@example.com", "-c", "core.autocrlf=false", ...args], {
      cwd: root,
      stdio: "ignore",
    });
  git("init", "-q");
  git("add", "-A"); // .gitignore가 무시하는 파일은 추가되지 않는다
  git("commit", "-q", "--allow-empty", "-m", "fixture");
  return root;
}
