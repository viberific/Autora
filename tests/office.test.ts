/**
 * The Office tools, on real documents: a Word file made, read, changed and
 * checked; a workbook with formulas that really calculate; a deck read by its
 * element ids and fixed through them. The real engines run, as a child process,
 * so this needs the build (`node scripts/build-office.mjs`); without it the
 * tests say so and pass, as the tools are not offered then either.
 *
 *   npx tsx tests/office.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.AUTORA_STATE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "autora-office-test-"));
const office = await import("../server/office");
const artifacts = await import("../server/artifacts");
const modes = await import("../server/modes");
const toolload = await import("../server/toolload");
const render = await import("../server/officerender");

let passed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

const shown: { id: string; name: string }[] = [];
const pictures: { alt: string; caption: string | null }[] = [];
const opened: { name: string; working: string | null }[] = [];
const ctx = {
  session: "s-test",
  cwd: os.tmpdir(),
  room: 12_000,
  showFile: (f: { id: string; name: string }) => { shown.push(f); },
  putBlob: () => "blob",
  showImage: (_blob: string, alt: string, caption: string | null) => { pictures.push({ alt, caption }); },
  // The PDF window, as far as these tools use it.
  desk: {
    current: () => null,
    open: (next: { name: string; working: string | null }) => { opened.push({ name: next.name, working: next.working }); },
    show: () => undefined,
    news: () => "",
  } as any,
  cancelled: () => false,
  onCancel: () => undefined,
};
const run = (name: string, args: Record<string, any>) => office.runOfficeTool(name, args, ctx);

console.log("office tools");

await test("an escape written inside a string comes out as the character, in every string of a spec", () => {
  const out = office.realCharacters({ pages: [{ footer: "Acme \\u2014 2026", notes: ["a \\u00e9", { t: "\\ud83d\\ude00" }] }], n: 3 });
  assert.equal(out.pages[0].footer, "Acme \u2014 2026");
  assert.equal(out.pages[0].notes[0], "a \u00e9");
  assert.equal((out.pages[0].notes[1] as { t: string }).t, "\u{1F600}");
  assert.equal(out.n, 3);
  assert.equal(office.realCharacters("a literal \\\\u2014 stays"), "a literal \\\\u2014 stays");
});

await test("the Tools page can switch them off, and they are then not offered", async () => {
  const tools = await import("../server/tools");
  const on = tools.toolSettings();
  if (!office.officeDir()) {
    // No build, nothing to offer, whatever the switches say (see windowOff).
    // Nothing is asserted here: windowOff reads the same directory again, so a
    // build running beside this test would make the two disagree.
    console.log("  (not built: the Office tools are not offered, so their switches are not checked)");
    return;
  }
  assert.equal(tools.windowOff("office_read", on), false);
  const none = { ...on, pages: { enabled: false }, sheets: { enabled: false }, slides: { enabled: false } };
  assert.equal(tools.windowOff("office_read", none), true);
  assert.equal(tools.windowOff("office_read", { ...none, sheets: { enabled: true } }), false, "one app left on keeps the tools");
  assert.equal(tools.windowOff("pdf_read", none), false, "the PDF tools are a switch of their own");
});

await test("each app is a switch of its own: a file of a kind that is off is refused, the others are not", async () => {
  const state = await import("../server/state");
  const into = state.mergeTools(structuredClone((await import("../server/tools")).toolSettings()), { office: { enabled: false } });
  assert.deepEqual([into.pages.enabled, into.sheets.enabled, into.slides.enabled], [false, false, false], "an older settings file's one switch turns all three");
  const back = state.mergeTools(into, { sheets: { enabled: true } });
  assert.deepEqual([back.pages.enabled, back.sheets.enabled, back.slides.enabled], [false, true, false]);
  // The refusal is the Office tools', which are only there once built.
  if (!office.officeDir()) { console.log("  (not built: the refusal is not checked)"); return; }
  const refused = await office.runOfficeTool("office_create", { type: "pptx", name: "x" }, { ...ctx, off: ["pptx"] });
  assert.equal(refused.ok, false);
  assert.match(refused.summary, /Autora Slides.*switched off/);
});

await test("they are registered, held in planning only where they change something, and loaded on demand", () => {
  const family = toolload.FAMILIES.find((f) => f.id === "office")!;
  for (const n of ["office_guide", "office_read", "office_edit", "office_check", "office_look", "office_pdf", "office_create", "office_convert"]) assert.ok(family.match(n), n);
  assert.ok(family.words.test("make me a PowerPoint deck") && family.words.test("fix report.docx") && family.words.test("the budget spreadsheet"));
  assert.ok(!family.words.test("what time is it"));
  assert.ok(modes.looksOnly("office_read") && modes.looksOnly("office_check") && modes.looksOnly("office_guide") && modes.looksOnly("office_look"));
  assert.ok(!modes.looksOnly("office_edit", {}) && modes.looksOnly("office_edit", { dry_run: true }));
  assert.ok(!modes.looksOnly("office_create", {}) && !modes.looksOnly("office_convert", {}));
});

if (!office.officeDir()) {
  console.log("  (not built: node scripts/build-office.mjs -- the rest is skipped)");
  console.log(`\n${passed} passed`);
  process.exit(0);
}

await test("the guide lists the operations, and asks for a domain it knows", async () => {
  const g = await run("office_guide", { domain: "docs" });
  assert.ok(g.ok && /findReplace/.test(g.summary), g.summary.slice(0, 200));
  assert.ok((await run("office_guide", { domain: "slides" })).ok);
  assert.equal((await run("office_guide", { domain: "nope" })).ok, false);
  assert.equal((await run("office_guide", { domain: "docs", topic: "../etc" })).ok, false);
});

let docId = "";
await test("a Word file is made from Markdown, saved as an artifact and shown in the thread", async () => {
  const r = await run("office_create", { type: "docx", name: "report", markdown: "# Quarterly report\n\nRevenue grew by twelve percent.\n\n- North\n- South\n" });
  assert.ok(r.ok, r.summary);
  const art = artifacts.listArtifacts().find((a) => a.name === "report.docx")!;
  assert.ok(art && art.origin === "agent" && art.size > 1000);
  assert.equal(shown.at(-1)?.id, art.id);
  docId = art.id;
});

await test("it reads back as blocks with the indexes edits aim at", async () => {
  const r = await run("office_read", { file: docId });
  assert.ok(r.ok, r.summary);
  assert.match(r.summary, /\[0\] heading h1: Quarterly report/);
  assert.match(r.summary, /Revenue grew by twelve percent/);
});

await test("an edit of the agent's own file updates it in place; a dry run writes nothing", async () => {
  const before = artifacts.listArtifacts().length;
  const ops = [{ op: "findReplace", find: "twelve percent", replace: "fourteen percent" }];
  const dry = await run("office_edit", { file: docId, ops, dry_run: true });
  assert.ok(dry.ok && /Dry run/.test(dry.summary), dry.summary);
  assert.equal(artifacts.listArtifacts().length, before);
  assert.match((await run("office_read", { file: docId })).summary, /twelve percent/, "still unchanged");
  const r = await run("office_edit", { file: docId, ops });
  assert.ok(r.ok && /Updated artifact/.test(r.summary), r.summary);
  assert.equal(artifacts.listArtifacts().length, before, "no second copy");
  assert.match((await run("office_read", { file: docId })).summary, /fourteen percent/);
});

await test("the person's own file is never overwritten: the edit lands beside it", async () => {
  const bytes = fs.readFileSync(artifactPathOf(docId));
  const mine = artifacts.saveArtifact({ origin: "user", name: "mine.docx", data: bytes, mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
  const r = await run("office_edit", { file: mine.id, ops: [{ op: "findReplace", find: "fourteen", replace: "fifteen" }] });
  assert.ok(r.ok && /Saved as artifact/.test(r.summary) && /mine-edited\.docx/.test(r.summary), r.summary);
  assert.deepEqual(fs.readFileSync(artifactPathOf(mine.id)), bytes, "the original is byte for byte what it was");
});

await test("tracked changes are recorded when asked, and a Word file is checked", async () => {
  const r = await run("office_edit", { file: docId, ops: [{ op: "findReplace", find: "North", replace: "Nordic" }], track: true, author: "Autora" });
  assert.ok(r.ok, r.summary);
  const revs = await run("office_read", { file: docId, include: ["revisions"] });
  assert.match(revs.summary, /revisions/i);
  const c = await run("office_check", { file: docId });
  assert.ok(c.ok, c.summary);
});

await test("a bad operation is refused with the engine's reason, and nothing is saved", async () => {
  const before = artifacts.listArtifacts().length;
  const r = await run("office_edit", { file: docId, ops: [{ op: "noSuchOp" }] });
  assert.equal(r.ok, false);
  assert.match(r.summary, /noSuchOp|unknown/i);
  assert.equal(artifacts.listArtifacts().length, before);
  assert.equal((await run("office_edit", { file: docId, ops: "not json" })).ok, false);
  assert.equal((await run("office_edit", { file: docId })).ok, false);
});

await test("files that are not Office files, or are not there, are said so", async () => {
  const txt = artifacts.saveArtifact({ origin: "user", name: "notes.txt", data: Buffer.from("hi") });
  assert.match((await run("office_read", { file: txt.id })).summary, /not a document, spreadsheet or presentation file/);
  assert.match((await run("office_read", { file: "file_0000000000000000" })).summary, /There is no document/);
});

await test("a PowerPoint deck is built from a spec, read by element id, edited through those ids and checked", async () => {
  const spec = { pages: [{ title: "Hello", type: "cover", background: "#0E1A2B", elements: [
    { type: "shape", shape: "rect", x: 80, y: 80, w: 600, h: 120, fill: "#1F3A5F", paragraphs: [{ align: "left", runs: [{ text: "Quarterly review", sizePt: 40, color: "#FFFFFF" }] }] },
  ] }] };
  const made = await run("office_create", { type: "pptx", name: "deck", spec });
  assert.ok(made.ok, made.summary);
  const deck = artifacts.listArtifacts().find((a) => a.name === "deck.pptx")!;
  const read = await run("office_read", { file: deck.id });
  assert.ok(read.ok, read.summary);
  const el = /(e_[0-9a-f]+) shape/.exec(read.summary)?.[1];
  assert.ok(el, read.summary);
  assert.match(read.summary, /Slide 0 \(s_1\)/);
  assert.match(read.summary, /"Quarterly review"/);
  const edit = await run("office_edit", {
    file: deck.id,
    ops: [{ op: "setText", target: { slide: 0, el }, paragraphs: [{ runs: [{ text: "Q3 review" }] }] }],
  });
  assert.ok(edit.ok, edit.summary);
  assert.match((await run("office_read", { file: deck.id })).summary, /"Q3 review"/);
  const audit = await run("office_check", { file: deck.id });
  assert.ok(audit.ok, audit.summary);
});

if (!office.sidecarPath()) {
  console.log("  (no spreadsheet engine built -- the Excel tests are skipped)");
} else {
  let bookId = "";
  await test("a workbook is made with formulas that really calculate, and read back with values and formulas", async () => {
    const r = await run("office_create", { type: "xlsx", name: "budget", rows: [["Item", "Qty", "Price", "Total"], ["Widget", 3, 4.5, "=B2*C2"], ["Gadget", 2, 10, "=B3*C3"]] });
    assert.ok(r.ok, r.summary);
    bookId = artifacts.listArtifacts().find((a) => a.name === "budget.xlsx")!.id;
    const read = await run("office_read", { file: bookId, range: "A1:D3" });
    assert.ok(read.ok, read.summary);
    assert.match(read.summary, /2: .*D=13\.5/);
    assert.match(read.summary, /3: .*D=20/);
    assert.match(read.summary, /formulas: .*D2=B2\*C2/);
  });

  await test("a workbook's sheet is Sheet1, as in Excel, whoever starts it, and not the name of a file it was made from", async () => {
    const csv = await run("office_create", { type: "xlsx", name: "from-csv", csv: "a,b\n1,2" });
    assert.ok(csv.ok, csv.summary);
    const blank = artifacts.saveArtifact({ origin: "user", name: "blank.xlsx", mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", data: await office.blankOffice("xlsx") });
    for (const file of [bookId, artifacts.listArtifacts().find((a) => a.name === "from-csv.xlsx")!.id, blank.id]) {
      const read = await run("office_read", { file, range: "A1:B2" });
      assert.match(read.summary, /\bSheet1\b/, read.summary);
    }
  });

  await test("cells are changed and the dependent formulas follow", async () => {
    const r = await run("office_edit", { file: bookId, cells: [{ cell: "B2", value: 10 }, { cell: "A5", value: "Sum" }, { cell: "D5", formula: "=SUM(D2:D3)" }] });
    assert.ok(r.ok, r.summary);
    const read = await run("office_read", { file: bookId, range: "A1:D5" });
    assert.match(read.summary, /2: .*D=45/, read.summary);
    assert.match(read.summary, /5: .*D=65/, read.summary);
    const c = await run("office_check", { file: bookId });
    assert.ok(c.ok, c.summary);
  });

  await test("a sheet converts to CSV and back", async () => {
    const csv = await run("office_convert", { file: bookId, to: "csv" });
    assert.ok(csv.ok, csv.summary);
    const art = artifacts.listArtifacts().find((a) => a.name === "budget.csv")!;
    assert.match(fs.readFileSync(artifactPathOf(art.id), "utf8"), /Widget,10,4\.5,45/);
    const back = await run("office_convert", { file: art.id, to: "xlsx", output: "budget-again.xlsx" });
    assert.ok(back.ok, back.summary);
  });
}

/* Who writes a Pages document's words (docs/PANACEA-SPEC.md, S-G1): with the document open in the window and handed to the
   person, new words and accepting changes are refused, rewording is only a tracked proposal, and formatting is free. */
await test("You write: on the open document new words are refused, rewording is only tracked, formatting and comments are free", async () => {
  if (!office.officeDir()) { console.log("       (skipped: no Office build)"); return; }
  const { officeHooks } = await import("../server/officedesk");
  const win = officeHooks("s-writes");
  const wctx = { ...ctx, session: "s-writes", win };
  const runW = (name: string, args: Record<string, any>) => office.runOfficeTool(name, args, wctx);
  const made = await runW("office_create", { type: "docx", name: "story", markdown: "# The keeper\n\nThe door was open.\n" });
  assert.ok(made.ok, made.summary);
  assert.ok(win.at("docx"), "the story is open in the window");
  assert.equal(win.writes("docx"), "agent", "a document starts as Autora's to write");
  const handed = await runW("office_edit", { file: "story.docx", writes: "person" });
  assert.ok(handed.ok, handed.summary);
  assert.equal(win.writes("docx"), "person");
  const fresh = await runW("office_edit", { file: "story.docx", ops: [{ op: "insert_content", html: "<p>Then a storm came.</p>" }] });
  assert.equal(fresh.ok, false);
  assert.match(fresh.summary, /writes new words[\s\S]*You write/);
  const untracked = await runW("office_edit", { file: "story.docx", track: false, ops: [{ op: "findReplace", find: "was open", replace: "stood open" }] });
  assert.equal(untracked.ok, false);
  assert.match(untracked.summary, /tracked change/);
  assert.equal((await runW("office_edit", { file: "story.docx", ops: [{ op: "accept_changes" }] })).ok, false, "their answer to a change is theirs");
  const proposed = await runW("office_edit", { file: "story.docx", ops: [{ op: "findReplace", find: "was open", replace: "stood open" }] });
  assert.ok(proposed.ok, proposed.summary);
  assert.match(proposed.summary, /tracked/);
  const styled = await runW("office_edit", { file: "story.docx", ops: [{ op: "setFont", target: { blockIndexes: [0] }, italic: true }] });
  assert.ok(styled.ok, styled.summary);
  const read = await runW("office_read", { file: "story.docx" });
  assert.match(read.summary, /^The person writes this document's words/);
  const back = await runW("office_edit", { file: "story.docx", writes: "agent", ops: [{ op: "insert_content", html: "<p>A report line.</p>" }] });
  assert.ok(back.ok, back.summary);
  assert.equal(win.writes("docx"), "agent");
  assert.match((await runW("office_edit", { file: "report.docx", writes: "person" })).summary, /open in the (Autora )?Pages window/, "only the open document has the switch");
});

/* A deck has the same switch (answer 11): while the person writes it, ops that write, change or remove words are refused. */
await test("You write on a deck: words are refused, the look is free; a spreadsheet has no switch", async () => {
  if (!office.officeDir()) { console.log("       (skipped: no Office build)"); return; }
  const { officeHooks } = await import("../server/officedesk");
  const win = officeHooks("s-writes-deck");
  const wctx = { ...ctx, session: "s-writes-deck", win };
  const runW = (name: string, args: Record<string, any>) => office.runOfficeTool(name, args, wctx);
  const made = await runW("office_create", { type: "pptx", name: "talk", spec: { pages: [{ title: "My talk", elements: [
    { type: "shape", shape: "rect", x: 80, y: 80, w: 600, h: 120, fill: "#1F3A5F", paragraphs: [{ runs: [{ text: "One idea" }] }] },
  ] }] } });
  assert.ok(made.ok, made.summary);
  assert.equal(win.writes("pptx"), "agent", "a deck starts as Autora's to write");
  assert.ok((await runW("office_edit", { file: "talk.pptx", writes: "person" })).ok);
  assert.equal(win.writes("pptx"), "person");
  const words = await runW("office_edit", { file: "talk.pptx", ops: [{ op: "findReplace", find: "One idea", replace: "Two ideas" }] });
  assert.equal(words.ok, false);
  assert.match(words.summary, /their words[\s\S]*You write/);
  assert.match((await runW("office_read", { file: "talk.pptx" })).summary, /^The person writes this deck's words/);
  assert.ok((await runW("office_edit", { file: "talk.pptx", writes: "agent" })).ok);
  assert.equal(win.writes("pptx"), "agent");
  const book = await runW("office_create", { type: "xlsx", name: "numbers", rows: [["a", 1]] });
  assert.ok(book.ok, book.summary);
  await assert.rejects(async () => { const r = await runW("office_edit", { file: "numbers.xlsx", writes: "person" }); if (!r.ok) throw new Error(r.summary); }, /not a spreadsheet/);
});

await test("Word converts to Markdown and HTML, and other formats it cannot make are said so", async () => {
  const md = await run("office_convert", { file: docId, to: "md" });
  assert.ok(md.ok, md.summary);
  assert.match(fs.readFileSync(artifactPathOf(artifacts.listArtifacts().find((a) => a.name === "report.md")!.id), "utf8"), /# Quarterly report/);
  const odt = await run("office_convert", { file: docId, to: "odt" });
  assert.equal(odt.ok, false);
  assert.match(odt.summary, /converts to md or html/);
});

if (!render.editorBuilt("docs")) {
  console.log("  (the Word editor is not built -- the page and PDF tests are skipped)");
} else {
  await test("a Word document is drawn as pages, by the editor's own layout", async () => {
    const r = await run("office_look", { file: docId, pages: "1" });
    assert.ok(r.ok, r.summary);
    assert.equal(r.images?.length, 1, "the picture is in the result for the model");
    assert.match(r.summary, /report\.docx, page 1/);
    assert.equal(pictures.length, 1, "and in the conversation");
    assert.match(pictures[0].caption ?? "", /report\.docx · page 1 of \d+/);
  });

  await test("a PDF has the pages the window shows: a break inside a paragraph is one, and every page has its margins", async () => {
    const { strToU8, zipSync } = await import("fflate");
    const { PDFDocument } = await import("@cantoo/pdf-lib");
    const part = (xml: string) => strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>${xml}`), main = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
    const pages = async (body: string) => (await PDFDocument.load(await render.renderToPdf("docx", Buffer.from(zipSync({
      "[Content_Types].xml": part('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
      "_rels/.rels": part('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
      "word/document.xml": part(`<w:document xmlns:w="${main}"><w:body>${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`),
    })), "pages.docx"))).getPageCount();
    const p = (runs: string) => `<w:p>${runs}</w:p>`, br = '<w:br w:type="page"/>';
    const exact = '<w:pPr><w:spacing w:before="0" w:after="0" w:line="720" w:lineRule="exact"/></w:pPr>';
    const [broken, plain] = await Promise.all([
      pages(p("<w:r><w:t>One</w:t></w:r>") + p(`<w:r>${br}</w:r>`) + p(`<w:r><w:t>Two</w:t>${br}<w:t>Three</w:t></w:r>`)),
      // 18 lines of half an inch are the nine inches between the margins.
      pages(Array.from({ length: 54 }, (_, i) => p(`${exact}<w:r><w:t>Line ${i + 1}</w:t></w:r>`)).join("")),
    ]);
    assert.deepEqual([broken, plain], [3, 3]);
  });

  await test("Word to PDF is a PDF artifact that opens in the PDF editor", async () => {
    const r = await run("office_pdf", { file: docId });
    assert.ok(r.ok, r.summary);
    const pdf = artifacts.listArtifacts().find((a) => a.name === "report.pdf")!;
    assert.ok(pdf && pdf.mime === "application/pdf");
    assert.equal(fs.readFileSync(artifactPathOf(pdf.id)).subarray(0, 5).toString(), "%PDF-");
    assert.deepEqual(opened.at(-1), { name: "report.pdf", working: pdf.id });
    // The same through convert.
    const again = await run("office_convert", { file: docId, to: "pdf", output: "second.pdf" });
    assert.ok(again.ok, again.summary);
    assert.equal(opened.at(-1)?.name, "second.pdf");
  });
}

if (!render.editorBuilt("slides")) {
  console.log("  (the PowerPoint editor is not built -- the deck page tests are skipped)");
} else {
  await test("a deck is drawn slide by slide, by the PowerPoint editor itself, and goes to the PDF editor as a PDF", async () => {
    const deck = artifacts.listArtifacts().find((a) => a.name === "deck.pptx")!;
    const r = await run("office_look", { file: deck.id, pages: "1" });
    assert.ok(r.ok, r.summary);
    assert.equal(r.images?.length, 1);
    assert.match(r.summary, /deck\.pptx, page 1/);
    const pdf = await run("office_pdf", { file: deck.id });
    assert.ok(pdf.ok, pdf.summary);
    assert.equal(opened.at(-1)?.name, "deck.pdf");
  });
}

if (!render.editorBuilt("sheets") || !office.sidecarPath()) {
  console.log("  (the Excel editor or its engine is not built -- the workbook page tests are skipped)");
} else {
  await test("a workbook is drawn as printed, with its formulas worked out", async () => {
    const book = artifacts.listArtifacts().find((a) => a.name === "budget.xlsx")!;
    const r = await run("office_look", { file: book.id, pages: "1" });
    assert.ok(r.ok, r.summary);
    assert.equal(r.images?.length, 1);
    const pdf = await run("office_pdf", { file: book.id });
    assert.ok(pdf.ok, pdf.summary);
    assert.equal(opened.at(-1)?.name, "budget.pdf");
  });
}

function artifactPathOf(id: string): string {
  return artifacts.artifactPath(id);
}

console.log(`\n${passed} passed`);
