/**
 * Every word the PDF editor says, as the rest of Autora writes it: sentence case and one spelling, a pane called as the menu entry that opens
 * it, and no word of the program it was written for (a desktop one, with its engines and its operations). Data and rules only, so a test can
 * read it; wording.ts hands it to the editor.
 */
import { PANELS, TOOLS } from "./piece-menu";

/** Names, languages and keys keep their capital. */
const KEEPS = /^(Alex|Alt|Autora|Bates|Canada|Canadian|Chinese|Ctrl|Enter|English|Esc|Finnish|Ghostscript|Latin|Libertinus|Mongolian|Morgan|Roman|Serif|Shift|Tab|To|Type|Unicode|Windows)$/;
/** A sentence is written as one already, and may name a button. */
const SENTENCE = /[.;!?]\s|[.!?]$/;
/** Legal texts, whose capitals are their own. */
const LAW = /^panel\.redactProps\./;

export function sentenceCase(text: string): string {
  if (SENTENCE.test(text)) return text;
  return text.replace(/(?<=[\w%&)}"']\s+\(?|\w\s\+\s|\w[-/])[A-Z][a-z]+\b/g, (word) => (KEEPS.test(word) ? word : word.toLowerCase()));
}

/** "Colour", "centre", "optimise", as Autora's own menus say; what stands in {{braces}} is the editor's, not a word. */
export function spelled(text: string): string {
  return text.split(/(\{\{.*?\}\})/).map((part, i) => (i % 2 ? part : part
    .replace(/\b((?:re|un)?[Cc])olor/g, "$1olour")
    .replace(/\b([Cc])enter(ed)?\b/g, (_all, c: string, ed?: string) => `${c}entre${ed ? "d" : ""}`)
    .replace(/\b([Gg])ray/g, "$1rey")
    .replace(/\b([Hh])onor/g, "$1onour")
    .replace(/\b([Cc])anceled\b/g, "$1ancelled")
    .replace(/\b([Cc])ounterclockwise\b/g, (_all, c: string) => (c === "C" ? "Anticlockwise" : "anticlockwise"))
    .replace(/\b(author|optim|organ|recogn|linear|raster|initial|minim|maxim|custom|normal|summar|character|token|synchron)iz(e|ed|es|er|ing|ation|ations)\b/gi, "$1is$2")
    .replace(/\blicense\b/g, "licence").replace(/\bLicenses\b/g, "Licences"))).join("");
}

const PAGES_ASKED = "Pages, like 1,3,5-9 (or all)", PAGES_WRONG = "Write the pages like 1,3,5-9, or all.";
const plain = (label: string) => label.replace(/…$/, "");
/** Each pane and side panel by the name its entry has in the right-click menu. */
const PANES = Object.fromEntries([
  ...Object.values(TOOLS).flatMap((t) => (t.opens ? [[`cmd.tools.open.${t.opens}`, plain(t.label)]] : [])),
  ...Object.entries(PANELS).flatMap(([id, p]) => [[`navpanel.${id}`, p.label], [`cmd.view.navPanel.${id}`, p.label]]),
]) as Record<string, string>;

/** Said nothing instead: an empty string counts as one that is missing, and the editor's own would show. */
export const NOTHING = " ";
const OURS: Record<string, string> = {
  ...PANES,
  // Panes, and the parts of one, whose entry opens a part
  "cmd.tools.open.prepareform": TOOLS.prepareform!.label,
  "cmd.tools.open.takeoff": TOOLS.takeoff!.label,
  "cmd.tools.open.export": TOOLS.extract!.label,
  "cmd.tools.open.comment": TOOLS.comments!.label,
  "cmd.tools.panel.rotate": "Turn",
  "cmd.tools.panel.delete": "Delete",
  "cmd.tools.panel.split": "Split",
  "cmd.tools.panel.optimize": "Pack tighter",
  "cmd.tools.panel.grayscale": "Make it grey",
  "cmd.tools.panel.pdfa": "For archives (PDF/A)",
  "cmd.tools.panel.pdf_version": "PDF version",
  "cmd.tools.panel.encrypt": "Set a password",
  "cmd.tools.panel.decrypt": "Remove the password",
  "cmd.tools.panel.prepareform": "Find the fields",
  "cmd.tools.panel.forms": "Fill in",
  "cmd.tools.panel.document_js": "Scripts",
  "cmd.tools.panel.search_redact": "Find",
  "cmd.tools.panel.sanitize": "Hidden information",
  "cmd.tools.panel.extract_text": "Words",
  "cmd.tools.panel.tablereview": "Tables",
  "cmd.tools.panel.accessibility": "Check",
  "cmd.tools.panel.repair": "Repair",
  "cmd.tools.panel.rebuild": "Rebuild",
  "cmd.tools.panel.compare": "Compare",

  // Pages
  "panel.rotate.angle": "Turn",
  "panel.rotate.cw90": "To the right",
  "panel.rotate.ccw90": "To the left",
  "panel.rotate.flip180": "Upside down",
  "panel.rotate.rotate": "Turn",
  "panel.rotate.rotating": "Turning…",
  "panel.rotate.done": "Pages turned: {{pages}}.",
  "panel.rotate.pagesLabel": PAGES_ASKED,
  "panel.rotate.badPages": PAGES_WRONG,
  "panel.delete.pagesLabel": "Pages to delete, like 2,4,6-8",
  "panel.delete.badPages": "Write the pages like 2,4,6-8.",
  "panel.delete.enterPages": "Say which pages first.",
  "panel.delete.done": "Pages deleted: {{count}}. Left: {{remaining}}.",
  "panel.split.rangesLabel": "Pages of each file, like 1-5,10-15",
  "panel.split.enterRanges": "Say which pages go into each file first.",
  "panel.pageBoxes.blurb": "Drag a rectangle on the page round what to keep, or say how much to take off each edge. Nothing is deleted: cropping only hides it.",
  "panel.pageBoxes.box": "What to crop",
  "panel.pageBoxes.crop": "What is seen (crop box)",
  "panel.pageBoxes.pagesLabel": PAGES_ASKED,
  "panel.pageBoxes.badPages": PAGES_WRONG,
  "panel.pageBoxes.enterMargin": "Say how much to take off at least one edge.",
  "panel.pageBoxes.cropDrawn": "Drawn on page {{page}}. Look at the margins, then press Apply.",
  "panel.pageBoxes.autoBlurb": "Measures what is on each page and crops to that. Nothing is deleted.",
  "panel.pageBoxes.autoMargin": "Room to leave round it (pt)",
  "panel.pageBoxes.autoPreview": "Measure",
  "panel.pageBoxes.autoApply": "Remove the margins",
  "panel.pageLabels.blurb": "The number each page goes by: i, ii, iii for the first pages, say, then 1, 2, 3. A set starts on a page and runs until the next one. With none, pages are simply counted.",
  "panel.pageLabels.addRange": "Add a set",
  "panel.pageLabels.duplicateStart": "Two sets start on the same page.",
  "panel.pageLabels.invalid": "Those sets cannot be used as they are.",

  // Merge, and files in and out
  "dialog.combine.title": "Merge files",
  "dialog.combine.empty": "PDFs, pictures, Word files, sheets and decks. What is not a PDF yet comes in as its pages.",
  "dialog.combine.viaNone": "As it is",
  "dialog.combine.viaImage": "One page, at its own size",
  "dialog.combine.combine": "Merge",
  "dialog.combine.combining": "Merging…",
  "dialog.combine.target": "Put the pages in",
  "dialog.combine.targetAppend": "This PDF",
  "dialog.combine.planned_one": "{{count}} page in all.",
  "dialog.combine.planned_other": "{{count}} pages in all.",
  "dialog.combine.badRange": "Write the pages like 1-3,5.",
  "dialog.exportDoc.title.txt": "Text",
  "dialog.exportDoc.title.xlsx": "Spreadsheet",
  "dialog.exportDoc.title.pptx": "Presentation",
  "dialog.exportDoc.pages": "Pages, like 1,3",
  "dialog.exportImages.title": "Pictures of the pages",
  "dialog.exportImages.pages": "Pages, like 1-3,5",
  "dialog.exportImages.fmt.png": "PNG, one picture a page",
  "dialog.exportImages.fmt.jpeg": "JPEG, one picture a page",
  "dialog.exportImages.fmt.tiff": "TIFF, all pages in one file",
  "dialog.props.title": "Properties",
  "dialog.props.openProtect": "Open Password…",
  "dialog.props.tab.initialView": "How it opens",
  "dialog.props.removeAll": "Remove all of these…",
  "panel.extractText.pagesLabel": "Pages, like 1,3 (or all)",
  "panel.extractText.extract": "Get the words",
  "panel.extractText.extracting": "Reading…",
  "panel.extractText.extractingBtn": "Reading…",
  "panel.compare.openSecond": "Choose a second PDF to compare this one with.",
  "panel.compare.openAnotherPdf": "Choose a file…",
  "panel.compare.truncated": "(the rest is left out)",

  // Compress
  "panel.compress.screen": "For a screen (72 dpi, smallest)",
  "panel.compress.ebook": "For reading (150 dpi)",
  "panel.compress.printer": "For printing (300 dpi)",
  "panel.compress.prepress": "For a print shop (300 dpi, best)",
  "panel.compress.mrc": "A scanned document",
  "panel.compress.custom": "My own",
  "panel.compress.dpiLabel": "Pictures at {{dpi}} dpi",
  "panel.compress.thenOptimize": "Then pack it tighter",
  "panel.compress.thenOptimizeHint": "Packs what is left closer together, and lets a browser show the first page before the rest has arrived.",
  "panel.compress.mrcHint": "Keeps the words of a scan sharp and makes the paper behind them small.",
  "panel.compress.mrcPreset": "How small",
  "panel.compress.mrcSuggest": "Most of these pages are scans. A scanned document gets much smaller this way.",
  "panel.compress.mrcPresetHintArchival": "Every letter stays exactly as it was scanned. The largest of the three.",
  "panel.compress.mrcPresetHintSmallest": "The smallest file. The shape of a letter may change.",
  "panel.compress.mrcVerify": "Check the words afterwards",
  "panel.optimize.optimize": "Pack it",
  "panel.optimize.optimizing": "Packing…",
  "panel.optimize.compressStreams": "Pack its parts together",
  "panel.optimize.compressStreamsHint": "A smaller file that looks the same.",
  "panel.optimize.linearize": "Ready for the web",
  "panel.optimize.linearizeHint": "A browser shows the first page before the rest has arrived.",
  "panel.optimize.stripMeta": "Without its properties",
  "panel.optimize.stripMetaHint": "Takes out the author, title, dates and the like.",
  "panel.optimize.audit.blurb": "What the size of the file is made of. The largest is what is worth changing.",
  "panel.optimize.audit.rerun": "Measure again",
  "panel.optimize.audit.running": "Measuring…",
  "panel.grayscale.blurb": "Every colour becomes a grey.",
  "panel.pdfa.level": "Kind",
  "panel.pdfa.claimNote": "The file says it is of this kind. Whether it meets the whole standard is not checked here.",
  "panel.pdfVersion.set": "Set",
  "panel.pdfVersion.target": "New version",

  // Password
  "panel.encrypt.userPass": "Password to open it",
  "panel.encrypt.userPassPlaceholder": "Empty: opens without one",
  "panel.encrypt.ownerPass": "Password to change it",
  "panel.encrypt.ownerPassPlaceholder": "Empty: the same one",
  "panel.encrypt.allowedReaders": "What others may do without it",
  "panel.encrypt.allowedRecipients": "What they may do",
  // What was checked, in the three counts a person acts on; what does not apply to this file is not news.
  "panel.a11y.summaryLine": "{{failed}} to fix · {{review}} to look at yourself · {{warnings}} could be better · {{passed}} fine",
  "panel.a11y.categoryCount": "{{passed}} of {{applicable}} fine",
  "panel.preflight.summaryLine": "{{failed}} to fix · {{review}} to look at yourself · {{warnings}} could be better · {{passed}} fine",
  "panel.encrypt.a11yNote": "Screen readers can always read it.",
  "panel.encrypt.encrypt": "Protect",
  "panel.encrypt.encrypting": "Protecting…",
  "panel.encrypt.enterPassword": "Write at least one password.",
  "panel.encrypt.ownerNeeded": "Write a password to change it: without one these limits do nothing.",
  "panel.encrypt.recipientsBlurb": "Whoever holds one of these certificates can open the file, with no password. Takes .cer, .crt, .pem and .der files.",
  "panel.decrypt.decrypt": "Remove the password",
  "panel.decrypt.decrypting": "Removing it…",
  "panel.decrypt.done": "Done. It opens without a password.",
  "panel.decrypt.passwordPlaceholder": "Its password",

  // Put on every page
  "panel.hf.tokensPrefix": "You can write",
  "panel.hf.tokenPage": "the page's number",
  "panel.hf.tokenPages": "how many there are",
  "panel.hf.tokenBates": "a number that runs on (Bates)",
  "panel.hf.emptySkips": "An empty box prints nothing.",
  "panel.hf.batesStart": "First Bates number",
  "panel.hf.pagesLabel": "Pages, like 1-5 (or all)",
  "panel.hf.badRange": "Write the pages like 1-5, or all.",
  "panel.hf.enterText": "Write something in at least one box.",
  "panel.hf.stamped_one": "On {{count}} page.",
  "panel.hf.stamped_other": "On {{count}} pages.",
  "panel.watermark.source": "Made of",
  "panel.watermark.over": "Over what is there",
  "panel.watermark.under": "Behind what is there",
  "panel.watermark.pagesLabel": "Pages, like 1,3,5 (or all)",
  "panel.watermark.badPages": "Write the pages like 1,3,5, or all.",
  "panel.watermark.scriptsNote": "Thai, Devanagari and some other scripts cannot be drawn here.",
  "panel.watermark.imageNote": NOTHING,
  "panel.watermark.pdfNote": NOTHING,
  "panel.watermark.emptyText": "Write the words first.",
  "panel.watermark.noImage": "Choose a picture first.",
  "panel.watermark.noPdf": "Choose a PDF first.",

  // Forms
  "panel.prepareForm.blurb": "Finds the lines and boxes of a form that was made to be printed, and offers them as fields. Nothing changes until you create the ones you keep.",
  "panel.prepareForm.detect": "Find the fields",
  "panel.prepareForm.scopePages": "Some pages",
  "panel.prepareForm.sigFieldsBlurb": "A signature field can lock other fields: whoever signs it fixes what they say.",
  "panel.prepareForm.fieldPropsBlurb": "What a field shows, what it takes, and what it works out from the fields round it.",
  "panel.docjs.blurb": "These run when the PDF is opened in a reader that runs them. Here they are only read and written, never run.",
  "panel.docjs.heading": "Scripts in",
  "panel.docjs.empty": "This PDF has no scripts of its own.",
  "panel.docjs.addScript": "Add a script",
  "panel.docjs.placeholder": "// JavaScript",

  // Redact
  "panel.searchRedact.runOcr": "Clean up a scan",
  "panel.sanitize.blurb": "What is in the file besides the pages you see. Nothing goes until you tick it and remove it.",
  "panel.sanitize.selectAll": "Tick all that nobody would miss",
  "panel.sanitize.selectNone": "Untick all",
  "panel.sanitize.nothingChecked": "Tick what to remove.",
  "panel.sanitize.apply_one": "Remove {{count}} kind",
  "panel.sanitize.apply_other": "Remove {{count}} kinds",
  "panel.sanitize.clean": "None in here.",
  "panel.sanitize.category.metadata": "Title, author, dates and the like",
  "panel.sanitize.category.unreferenced_objects": "Leftovers nothing uses",

  // Scans, tables, counts
  "panel.scanEnhance.blurb": "Each correction is measured first and told here before anything changes. Pages that are not scans stay as they are.",
  "panel.scanEnhance.deskew": "Straighten",
  "panel.scanEnhance.orientation": "Turn pages upright",
  "panel.scanEnhance.maxSkew": "Lean to look for, up to (°)",
  "panel.scanEnhance.confidence": "How sure to be before turning a page",
  "panel.scanEnhance.quality": "Quality of the pictures",
  "panel.scanEnhance.noScans": "None of these pages is a scan.",
  "panel.tableReview.blurb": "Finds the tables on the page. Drag what each one covers and where its columns fall, then export them.",
  "panel.tableReview.scopePages": "Some pages",
  "panel.takeoff.groups": "What to count",
  "panel.takeoff.addGroup": "New count",
  "panel.takeoff.empty": "Nothing to count yet. Add a count, then press each thing on the page; press a mark again to take it away.",
  "panel.takeoff.placeLegend": "Put the totals on the page",
  "panel.takeoff.legendHint": "A table of the counts as they are now. Put it down again when they change.",
  "panel.takeoff.legendPlaced": "The totals are on the page.",
  "panel.takeoff.nothingToLegend": "Nothing is counted yet.",
  "canvas.count.noGroups": "Add a count in the Count pane first.",

  // Repair, portfolio, steps in a row
  "panel.repair.blurb": "Mends a PDF that is damaged inside, and keeps its comments, bookmarks and properties.",
  "panel.repair.validateFirst": "Check it first",
  "panel.repair.valid": "Nothing is wrong with this PDF.",
  "panel.recover.reportTitle": "What came back",
  "panel.portfolio.notPortfolio": "A portfolio is one PDF with other files of any kind inside it. This PDF is not one.",
  "panel.portfolio.convert": "Make this PDF a portfolio",
  "panel.portfolio.convertBlurb": "Files attached to it already go in.",
  "panel.portfolio.createBlurb": "Puts any files into one PDF, with a cover page.",
  "panel.portfolio.pickAndCreate": "Choose files…",
  "panel.ga.heading": NOTHING,
  "panel.ga.empty": "None yet. Put steps in a row, such as a watermark, then compress, then a password, and run them all at once.",
  "panel.ga.new": "New…",
  "panel.ga.newAction": "New row of steps",
  "panel.ga.editAction": "Edit the steps",
  "panel.ga.namePlaceholder": "Name",
  "panel.ga.saveAction": "Save",
  "panel.ga.backToActions": "Back",
  "panel.ga.done": "Done. Each step can be undone.",
  "panel.ga.stopped": "A step did not work, so it stopped there. The steps before it can be undone.",
  "panel.ga.exportTitle": "Save these steps as a file, to use elsewhere",
  "panel.ga.importTitle": "Steps saved as a file before",

  "canvas.find.placeholder": "Find in this PDF",
  "nav.search.placeholderOpen": "Find in this PDF",
  "nav.search.typeToSearchOpen": NOTHING,
  "imageres.range": "{{images}}, from {{min}} to {{max}} dpi, half of them over {{median}}.",
  "imageres.scanPages": "Pages that are scans: {{scanned}} of {{pages}}.",
  "imageres.scanned": "A scanned document. Pages that are scans: {{scanned}} of {{pages}}.",
  "panel.symbols.hint": "Drag one onto the page, or pick one as the mark of a count.",
  "panel.symbols.noArmedGroup": "Start a count first, then pick its mark.",
  "panel.sig.signBlurb": "Signs the file without showing anything on the page. Here signs this PDF, and Undo takes it back; a copy leaves this one as it is.",
  "panel.sig.signInPlace": "Sign it here",
  "panel.sig.signSaveCopy": "Sign a copy…",
  "panel.links.draw.hint": "Drag a rectangle on the page, over words or a picture, then say where it goes.",
  "panel.links.file.hint": "Only its name is written in the PDF: the file has to be beside it wherever it is read.",
  "shell.commandMissing": "The PDF editor cannot do that here ({{command}}).",
  "panel.forms.scriptsPreferenceHint": "Turn on “Run a form’s own scripts” in Preferences to run these, shut off from the network and your files.",
  "panel.common.workingOn": "In:",
  "panel.common.useSelection": "The selected pages",
  "panel.common.useSelectionTitle": "The pages selected in the Pages panel",
};

/** What a string says here, by its name in the editor's catalogue and what it says there. */
export const inWords = (key: string, text: string): string => OURS[key] ?? (LAW.test(key) ? text : spelled(sentenceCase(text.replace(/\bSpectra PDF\b/g, "the PDF editor"))));
export const OUR_KEYS: readonly string[] = Object.keys(OURS);
