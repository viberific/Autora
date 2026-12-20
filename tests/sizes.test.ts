/**
 * The size ratchet (docs/REVIEW-2026-12.md R17.1): the largest files and functions may shrink, never grow.
 *
 * A source file stays under FILE_LINES and a function under FUNCTION_LINES, unless it is listed below with its own
 * ceiling, which is its size when it was listed (rounded up to the next 50). When a change makes one smaller, lower its
 * ceiling in the same commit; when a change would push one over, split the work out (a module, a hook, a route file)
 * rather than raising the number. docs/MAP.md names the big ones without sizes, so this file is where they are kept.
 *
 *   npx tsx tests/sizes.test.ts
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import ts from "typescript";

const FILE_LINES = 1_500;
const FUNCTION_LINES = 400;

/** Files over FILE_LINES, at most this many lines. */
const FILES: Record<string, number> = {
  "server.ts": 8500,
  "server/browser.ts": 5050,
  "server/gamedesk.ts": 1850,
  "server/llm.ts": 1600,
  "server/officedesk.ts": 1800,
  "server/pdf.ts": 3150,
  "server/specs/cad.ts": 2750,
  "server/state.ts": 1650,
  "server/tools.ts": 4750,
  "src/App.tsx": 3250,
  "src/components/Settings.tsx": 1850,
  "src/components/Thread.tsx": 1700,
  "src/components/panacea/Board.tsx": 2250,
  "src/lib/derive.ts": 1650,
  "src/lib/voice.ts": 1750,
};

/** Functions over FUNCTION_LINES, by "file name", at most this many lines. */
const FUNCTIONS: Record<string, number> = {
  "src/App.tsx App": 3000,
  "src/components/panacea/Board.tsx Board": 2150,
  "server.ts runTurn": 2050,
  "server/tools.ts runToolUnredacted": 1850,
  "server.ts startServer": 1500,
  "src/components/ScreencastCell.tsx ScreencastCell": 1300,
  "src/lib/derive.ts derive": 1000,
  "src/components/AppPreview.tsx AppPreview": 1000,
  "src/components/PanaceaWindow.tsx PanaceaWindow": 850,
  "src/components/Settings.tsx Settings": 800,
  "src/components/panacea/ConversationFlow.tsx ConversationFlow": 700,
  "src/lib/voice.ts useSpeech": 650,
  "src/components/pages/ArtifactsPage.tsx ArtifactsPage": 650,
  "src/components/StudioWindow.tsx StudioWindow": 600,
  "src/components/pages/MindPage.tsx MindPage": 600,
  "src/components/OfficeWindow.tsx OfficeWindow": 550,
  "server/routes/browser.ts browserRoutes": 500,
  "server/routes/settings.ts settingsRoutes": 500,
  "src/components/pages/CodePage.tsx CodePage": 500,
  "server.ts toolContextFor": 500,
  "server.ts handle": 450,
  "src/components/SecretStore.tsx SecretStore": 450,
  "src/components/MirrorView.tsx MirrorView": 450,
  "src/components/KnowledgeWeb.tsx Graph": 450,
  "server/spectra/commands.ts runCommand": 450,
};

/** Autora's own source: not the embedded editors' upstream trees, not tests. */
const sources = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "*.ts", "*.tsx"], { encoding: "utf8" })
  .split("\n")
  .filter((f) => f && !/^(spectra-editor|opencut-editor|gdevelop-editor|autora-3d|office|tests)\//.test(f) && fs.existsSync(f));

const lines = (text: string) => text.split("\n").length - (text.endsWith("\n") ? 1 : 0);

/** Every named function, method or function-valued const, with its length in lines. */
function functionsOf(file: string, text: string): [string, number][] {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const found: [string, number][] = [];
  const visit = (n: ts.Node) => {
    let name = "";
    if (ts.isFunctionDeclaration(n) && n.name) name = n.name.text;
    else if (ts.isMethodDeclaration(n) && ts.isIdentifier(n.name)) name = n.name.text;
    else if ((ts.isArrowFunction(n) || ts.isFunctionExpression(n)) && ts.isVariableDeclaration(n.parent) && ts.isIdentifier(n.parent.name)) name = n.parent.name.text;
    if (name) {
      const length = sf.getLineAndCharacterOfPosition(n.end).line - sf.getLineAndCharacterOfPosition(n.getStart()).line + 1;
      found.push([`${file} ${name}`, length]);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return found;
}

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`  ok  ${name}`);
}

const texts = new Map(sources.map((f) => [f, fs.readFileSync(f, "utf8")]));
const fileSizes = new Map([...texts].map(([f, t]) => [f, lines(t)]));
const functionSizes = new Map([...texts].flatMap(([f, t]) => functionsOf(f, t)));

console.log("the size ratchet");

test("no file grew past its ceiling, and no new file passed the limit", () => {
  const over = [...fileSizes]
    .filter(([f, n]) => n > (FILES[f] ?? FILE_LINES))
    .map(([f, n]) => `${f}: ${n} lines, ceiling ${FILES[f] ?? FILE_LINES}`);
  assert.deepEqual(over, [], "split the new work out rather than raising the ceiling");
});

test("no function grew past its ceiling, and no new function passed the limit", () => {
  const over = [...functionSizes]
    .filter(([f, n]) => n > (FUNCTIONS[f] ?? FUNCTION_LINES))
    .map(([f, n]) => `${f}: ${n} lines, ceiling ${FUNCTIONS[f] ?? FUNCTION_LINES}`);
  assert.deepEqual(over, [], "extract a piece of it rather than raising the ceiling");
});

test("a ceiling follows its file or function down, and goes when it is gone", () => {
  const stale = [
    ...Object.entries(FILES).filter(([f, c]) => !fileSizes.has(f) || (fileSizes.get(f) ?? 0) + 100 <= c || (fileSizes.get(f) ?? 0) <= FILE_LINES)
      .map(([f, c]) => `${f}: ceiling ${c}, now ${fileSizes.get(f) ?? "gone"}`),
    ...Object.entries(FUNCTIONS).filter(([f, c]) => !functionSizes.has(f) || (functionSizes.get(f) ?? 0) + 100 <= c || (functionSizes.get(f) ?? 0) <= FUNCTION_LINES)
      .map(([f, c]) => `${f}: ceiling ${c}, now ${functionSizes.get(f) ?? "gone"}`),
  ];
  assert.deepEqual(stale, [], "lower these ceilings (or remove them) so the room is not spent again");
});

console.log(`\nsizes: ${passed} passed`);
