/**
 * A deck is worked on in an engine, which has what the person just did seconds before the file does. Nothing that brings a page up to date
 * may read the file over it: a connection that went and came back (a phone in a tunnel, Autora started again) undid the last seconds.
 * And stopping Autora writes them down (server/officeengine.ts).
 *
 * Needs the deck engine built (node scripts/build-office.mjs); skipped without it.
 *
 *   npx tsx tests/deck-catches-up.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { keptRev, moveOn, sign, type Signed } from "../server/frompage";
import { createOfficeEngines } from "../server/officeengine";
import { hostBuilt } from "../server/officehost";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  await fn();
  passed += 1;
  console.log(`  ok  ${name}`);
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const words = (data: Buffer) => Object.entries(unzipSync(new Uint8Array(data))).filter(([n]) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
  .map(([, x]) => strFromU8(x).replace(/<[^>]+>/g, " ")).join(" ");

const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const TREE = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>';
/** A deck of one slide with a box on it that says `text`. */
function slidesFile(text: string): Buffer {
  const x = (s: string) => strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${s}`), type = "application/vnd.openxmlformats-officedocument.presentationml";
  const rels = (...to: Array<[string, string]>) => x(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${to.map(([kind, at], i) =>
    `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${kind}" Target="${at}"/>`).join("")}</Relationships>`);
  return Buffer.from(zipSync({
    "[Content_Types].xml": x(`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>
      <Override PartName="/ppt/presentation.xml" ContentType="${type}.presentation.main+xml"/><Override PartName="/ppt/slides/slide1.xml" ContentType="${type}.slide+xml"/>
      <Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="${type}.slideLayout+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="${type}.slideMaster+xml"/></Types>`),
    "_rels/.rels": rels(["officeDocument", "ppt/presentation.xml"]),
    "ppt/presentation.xml": x(`<p:presentation ${NS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst><p:sldId id="256" r:id="rId2"/></p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/></p:presentation>`),
    "ppt/_rels/presentation.xml.rels": rels(["slideMaster", "slideMasters/slideMaster1.xml"], ["slide", "slides/slide1.xml"]),
    "ppt/slides/slide1.xml": x(`<p:sld ${NS}><p:cSld><p:spTree>${TREE}<p:sp><p:nvSpPr><p:cNvPr id="2" name="Box"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="900000" y="900000"/><a:ext cx="6000000" cy="1500000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr/><a:p><a:r><a:t>${text}</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`),
    "ppt/slides/_rels/slide1.xml.rels": rels(["slideLayout", "../slideLayouts/slideLayout1.xml"]),
    "ppt/slideLayouts/slideLayout1.xml": x(`<p:sldLayout ${NS}><p:cSld name="Blank"><p:spTree>${TREE}</p:spTree></p:cSld></p:sldLayout>`),
    "ppt/slideLayouts/_rels/slideLayout1.xml.rels": rels(["slideMaster", "../slideMasters/slideMaster1.xml"]),
    "ppt/slideMasters/slideMaster1.xml": x(`<p:sldMaster ${NS}><p:cSld><p:spTree>${TREE}</p:spTree></p:cSld><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>`),
    "ppt/slideMasters/_rels/slideMaster1.xml.rels": rels(["slideLayout", "../slideLayouts/slideLayout1.xml"]),
  }));
}

/** One window with a deck in it, as server/officedesk.ts keeps it. */
function desk(dir: string, data: Buffer, body: Signed) {
  const it = { kind: "pptx" as const, data, problem: null as string | null, body };
  const pushes: Array<{ page: string; channel: string }> = [];
  const engines = createOfficeEngines<string>({
    dir, desk: () => it, changed: () => undefined, thing: { docx: "Documents", xlsx: "Sheets", pptx: "Slides" },
    saved: (_key, next, page) => {
      try { words(next); } catch { return "not a deck"; }
      sign(body, page); moveOn(body); body.by = "person";
      it.data = next;
      return null;
    },
    pushed: (_key, _rev, channel, _args, page) => { pushes.push({ page, channel }); },
  });
  const write = (page: string, text: string, holds = body.rev) =>
    engines.invoke("w", 1, page, holds, "slides:edit-text", [{ slideIndex: 0, sourceId: "sp_0", paragraphs: [{ runs: [{ text, srcRun: 0 }], level: 0, srcPara: 0 }] }], []);
  const given = (page: string) => pushes.filter((p) => p.page === page && p.channel === "slides:deck-changed").length;
  return { it, engines, write, given };
}

async function main() {
  if (!hostBuilt("slides")) { console.log("  skip  the deck engine is not built"); return; }
  const dirs: string[] = [];
  const folder = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), "autora-deck-")); dirs.push(d); return d; };
  const body = (rev = 100): Signed => ({ ...keptRev({ rev, by: "person" }) });
  const jobs = [
    test("a page whose connection came back keeps what it did since the last save, and the box it types in is left alone", async () => {
      const { it, engines, write, given } = desk(folder(), slidesFile("Hello"), body());
      await write("pageaaaa", "Hello herring");
      const had = given("pageaaaa");
      await engines.follow("w", 1, "pageaaaa", it.body.rev);
      assert.equal(given("pageaaaa"), had, "nobody else changed the deck: it is not handed to the page again");
      assert.equal((await engines.invoke("w", 1, "pageaaaa", it.body.rev, "slides:is-dirty", [], [])).value, true, "the change is still there");
      await engines.saveAll();
      assert.match(words(it.data), /Hello herring/);
      engines.stop("w");
    }),
    test("what another page did while the connection was away is given to it, with what no file has yet", async () => {
      const { it, engines, write, given } = desk(folder(), slidesFile("Hello"), body());
      await write("pageaaaa", "Hello one");
      await write("pagebbbb", "Hello two");
      // The engine tells the pages of each other's changes by itself, a moment later; one that is away never hears it.
      for (const end = Date.now() + 5000; !given("pageaaaa") && Date.now() < end;) await sleep(50);
      await sleep(300);
      const had = given("pageaaaa");
      await engines.follow("w", 1, "pageaaaa", it.body.rev);
      assert.equal(given("pageaaaa"), had + 1, "it is handed the deck");
      await engines.saveAll();
      assert.match(words(it.data), /Hello two/);
      engines.stop("w");
    }),
    test("a page goes on with a deck that nothing changed as Autora started again, and it is drawn as wide as before", async () => {
      const dir = folder(), first = desk(dir, slidesFile("Hello"), body());
      await first.engines.viewFor("w", 1, "pageaaaa");
      const file = path.join(dir, "w.work.pptx");
      await first.engines.invoke("w", 1, "pageaaaa", 100, "slides:open-path", [file, 1280], []);
      first.engines.stop("w");
      const next = desk(dir, first.it.data, body());
      const { value } = await next.write("pageaaaa", "Hello again", 100);
      assert.equal(next.given("pageaaaa"), 0, "the box the person types in is not closed under them");
      assert.equal((value as { widthPx?: number }).widthPx, 1280);
      next.engines.stop("w");
    }),
    test("what the engine wrote as Autora stopped, and nobody had read, is taken at the next start; half a file is not", async () => {
      const dir = folder(), file = path.join(dir, "w.work.pptx"), newer = slidesFile("Hello newer");
      fs.writeFileSync(file, newer);
      const kept = desk(dir, slidesFile("Hello"), body());
      await kept.engines.viewFor("w", 1, "pageaaaa");
      assert.match(words(kept.it.data), /Hello newer/);
      kept.engines.stop("w");
      fs.writeFileSync(file, newer.subarray(0, newer.length / 2));
      const half = desk(dir, slidesFile("Hello"), body());
      await half.engines.viewFor("w", 1, "pageaaaa");
      assert.match(words(half.it.data), /Hello/);
      assert.match(words(fs.readFileSync(file)), /Hello/, "the file is whole again");
      half.engines.stop("w");
    }),
    test("half a file, seen as it is written, is waited for and not called broken", async () => {
      const dir = folder(), file = path.join(dir, "w.work.pptx"), { it, engines } = desk(dir, slidesFile("Hello"), body());
      await engines.viewFor("w", 1, "pageaaaa");
      const next = slidesFile("Hello whole");
      fs.writeFileSync(file, next.subarray(0, next.length / 2));
      await engines.settle("w");
      assert.equal(it.problem, null);
      fs.writeFileSync(file, next);
      await engines.settle("w");
      assert.match(words(it.data), /Hello whole/);
      assert.equal(it.problem, null);
      engines.stop("w");
    }),
  ];
  try { await Promise.all(jobs); } finally { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); }
  console.log(`\n${passed} passed`);
}

main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
