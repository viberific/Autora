/**
 * The tools handbook (server/handbook.ts): each window has a manual, tools map to the right one, the overview every turn
 * points at them, and `tool_manual` reads one.
 *
 *   npx tsx tests/handbook.test.ts
 */
import assert from "node:assert/strict";
import { PDF_GROUPS, describe } from "../spectra-editor/src/autora/piece-menu";
import fs from "node:fs";
import path from "node:path";

const stateDir = path.resolve(`.test-handbook-${process.pid}`);
fs.mkdirSync(stateDir, { recursive: true });
process.once("exit", () => fs.rmSync(stateDir, { recursive: true, force: true }));
process.env.AUTORA_STATE_DIR = stateDir;
const { MANUAL_IDS, manualId, manualText, windowsOverview } = await import("../server/handbook");
const { capabilityBriefing, runTool, findTool } = await import("../server/tools");
const { MENU_MAP } = await import("./office-shims");

let passed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

await test("every window has a manual that names its tools", () => {
  const expect: Record<string, string[]> = {
    browser: ["Autora Browser", "browser_handoff"], creator: ["Autora Creator", "app_preview"], terminal: ["Shell commands", "run_background"],
    pdf: ["Autora PDF", "pdf_compose"], video: ["Autora Video", "video_ui"], studio: ["Autora Music", "studio_make"],
    panacea: ["Panacea", "panacea_bespoke"],
    office: ["Pages, Sheets and Slides", "office_create"], cad: ["Autora 3D", "cad_shape_measure"], game: ["Autora Games", "game_catalog"], photo: ["Autora Photo", "photo_edit"],
    phone: ["Autora Phone", "phone_screen"],
    widgets: ["Widgets", "widget_show"],
  };
  assert.deepEqual([...MANUAL_IDS].sort(), Object.keys(expect).sort());
  for (const id of MANUAL_IDS) for (const needle of expect[id]) assert.ok(manualText(id).includes(needle), `${id} lacks ${needle}`);
});

await test("the overview tells the agent how the person works on the Code page", () => {
  const text = windowsOverview();
  assert.ok(text.includes("The Code page (<> in the rail)"), "no Code page entry");
  assert.match(text, /Their saves reach you as their edits/);
  assert.match(text, /Name a change as the English reads/);
});

await test("Music, Video, Games and Photo say who makes the work, and how the switch is set (answer 11)", () => {
  const makers: [(typeof MANUAL_IDS)[number], string][] = [["video", "video_edit writes"], ["studio", "studio_song writes"], ["game", "game_edit writes"], ["photo", "photo_edit writes"]];
  for (const [id, tool] of makers) {
    assert.ok(manualText(id).includes(`Who makes it: ${tool}`), `${id} lacks who makes it`);
  }
});

await test("the overview puts the conversation where it is: a column set into the left on a desktop", () => {
  const text = windowsOverview();
  assert.match(text, /On a desktop the conversation is a column set into the left of the page, from the header to the foot, and the canvas has everything beside it/);
  assert.match(text, /pulls its right edge to make it wider or narrower \(Resize the conversation/);
  assert.match(text, /On a tablet held upright it stands along the foot of the page instead/);
  assert.doesNotMatch(text, /panel on the right|Retract conversation|edge tab|window floating|Move conversation|bottom left with a gap/);
  // Full screen is the board's Maximise, and what it does on a phone.
  assert.match(text, /Full screen button is its Maximise/);
  assert.match(text, /On a phone Maximise makes a piece that card, never the whole screen/);
  assert.match(text, /a touch on the tool folds it \(a press and hold that opens the menu does not\)/);
  assert.match(text, /the card's edge follows it as it is pulled/);
  assert.doesNotMatch(text, /bubble, a round button|onto the X at the foot|slim tab at the screen's edge/);
  // The piece in hand has all the room there (S-F1a), and the canvas is Show all work's.
  assert.match(text, /On a phone the piece in hand is a card in all the room from the top bar to the conversation/);
  assert.match(text, /A phone has no dock: the \.\.\. at the top right of the top bar lists The board \(the canvas with every piece on it\), every piece, and Follow/);
  assert.match(text, /With the phone on its side the open conversation is a column at its left; its right edge folds it/);
  // The work has the room on a phone (S-F7): above the conversation and the keyboard, and reaching into a piece folds the sheet.
  assert.match(text, /end where the keyboard starts/);
  assert.match(text, /inside a piece folds the conversation sheet to its strip/);
  assert.match(text, /Restore gives the canvas\. While the phone's keyboard/);
  // A document full screen on a phone (S-F6): ready to type, no tab, what is said passes over the page.
  assert.match(text, /A Pages document is the exception: full screen on a phone it opens the editor with the caret in the page/);
  assert.match(text, /your replies show at the bottom left and their asks at the bottom right/);
});

await test("the browser manual says who has the browser and how it comes back", () => {
  const browser = manualText("browser");
  for (const needle of ["Take control", "Hand back to agent", "strip", "above the message box", "I'm done", "by itself", "never ask"]) {
    assert.ok(browser.includes(needle), `the browser manual lacks "${needle}"`);
  }
});

await test("the browser manual says a click on the page asks to take control, and Maximise gives the page the window's shape", () => {
  const browser = manualText("browser");
  for (const needle of ["a click on the page while you have it", "Take control?", "The page takes the shape of the window it is shown in", "never the canvas"]) {
    assert.ok(browser.includes(needle), `the browser manual lacks "${needle}"`);
  }
});

await test("the browser manual says the card is the live page, with no earlier pages kept", () => {
  assert.ok(manualText("browser").includes("no picture of an earlier page is kept"));
});

await test("the browser manual says fetched media is handed over in the reply, or on the canvas during a project", () => {
  const browser = manualText("browser");
  for (const needle of ["media_show", "a card in your reply itself", "never folded into the steps", "goes on the canvas instead"]) {
    assert.ok(browser.includes(needle), `the browser manual lacks "${needle}"`);
  }
});

await test("the browser manual says how the person sees the page: pictures, or the live copy", () => {
  const browser = manualText("browser");
  for (const needle of ["Live copy (preview)", "Picture mode", "falls back to pictures", "Pictures · try the live copy", "only a view"]) {
    assert.ok(browser.includes(needle), `the browser manual lacks "${needle}"`);
  }
});

await test("every retained engine's manual identifies its integrated Panacea work mode", () => {
  for (const id of MANUAL_IDS.filter((id) => id !== "terminal" && id !== "panacea")) {
    const text = manualText(id);
    assert.ok(text.startsWith("Panacea ·"), `the ${id} manual must describe its workspace mode`);
    assert.ok(text.includes("not separate applications"), `the ${id} manual must not claim a standalone app`);
  }
});

await test("the PDF manual teaches the window as it is now: the menu, values in it, tap to redact, sign", () => {
  const pdf = manualText("pdf");
  for (const needle of ["any other at the end of the row", "takes PDFs, pictures, Word files, sheets and decks", "Preferences is one short page", "Redact N regions", "pending", "never an image", "replaces the old toolbar", "there is no tool panel on the page", "Shapes adds its figures", "On a desktop the PDF is a piece", "All commands", "Reset quick icons", "page thumbnails", "the same menu a document has", "did not open"]) {
    assert.ok(pdf.includes(needle), `the PDF manual lacks "${needle}"`);
  }
  assert.ok(!/menu bar of|Mark up, Fill & sign|Menu bar/.test(pdf), "and says nothing of the bar it replaced, except that it is replaced");
  // Every group and entry by the name it has in the menu (spectra-editor/src/autora/piece-menu.ts).
  const words = pdf.toLowerCase();
  for (const g of PDF_GROUPS) for (const it of g.items) {
    const name = typeof it === "string" ? describe(it)!.label : it.name;
    if (["Colour of the mark", "Clear the guides", "First page on its own", "Select no pages"].includes(name)) continue; // said another way, or beside the one that is
    assert.ok(words.includes(name.replace(/…$/, "").toLowerCase()), `the PDF manual does not name "${name}" (${g.name})`);
  }
});

await test("the Pages manual says a phone's full screen has one way back, the board's, and no note on how the pages are worked", () => {
  const pages = manualText("office");
  for (const needle of ["Maximise (or a double-tap on the handle's name) is the way into full screen and Restore the way out", "no note on how"]) assert.ok(pages.includes(needle), `the Pages manual lacks "${needle}"`);
});

await test("the Music manual teaches the piece's right-click menu and not the bars it replaced (MD-2)", () => {
  const music = manualText("studio");
  assert.ok(!music.includes("All tools"), "no All tools any more");
  for (const needle of ["no title bar", "right-click menu", "transport stays on the piece", "in the piano roll", "Add track", "Split, Duplicate and Delete", "no old toolbar", "whatever is shown", "Export audio (.wav)"]) {
    assert.ok(music.includes(needle), `the Music manual lacks "${needle}"`);
  }
});

await test("the Apps manual teaches the piece's right-click menu and not the bar it replaced (MD-3)", () => {
  const app = manualText("creator");
  for (const needle of ["no title bar, no bar of its own", "right-click menu", "What a tap does", "Fit the window", "a fixed Phone, Tablet or Desktop size", "only while they select or draw", "a row for each turn that changed the code", "Take control or Hand back", "Alt with a right-click", "there is no bar"]) {
    assert.ok(app.includes(needle), `the Apps manual lacks "${needle}"`);
  }
});

await test("the Web manual teaches the browser piece's right-click menu and not the toolbar it replaced on the canvas (MD-3)", () => {
  const web = manualText("browser");
  for (const needle of ["no title bar, no toolbar, no tab strip", "right-click menu", "Tabs (each open tab", "Bigger, Smaller, Back to fit", "Take control or Hand back", "Alt with a right-click", "on the canvas there is no bar"]) {
    assert.ok(web.includes(needle), `the Web manual lacks "${needle}"`);
  }
});

await test("the Games manual teaches the piece's menu, Play in the window and the rules sheet, and no tool bar", () => {
  const game = manualText("game");
  assert.ok(!/All tools|tool bar \(down|pin any tool/.test(game), "no tool bar or All tools in the Games manual");
  for (const needle of ["no window bar and no tool bar", "right-click menu", "Add object", "Abilities", "inside the window", "Rules", "Back to the scene", "whatever is shown", "Export web game", "a finger held on it", "Search the rules…", "Preferences",
    "A list opens beside the scene on a computer and on a phone on its side"]) {
    assert.ok(game.includes(needle), `the Games manual lacks "${needle}"`);
  }
});

await test("the 3D manual teaches the piece's menu and not the bars, rail, pane and cards it replaced (MD-6)", () => {
  const cad = manualText("cad");
  for (const needle of ["Panacea piece with no window bar", "right-click menu", "A right-click picks what is under the pointer first", "finger held",
    "Shift+F10", "Ask Autora", "up to ten icons", "Add", "Edit", "Combine", "Shape (Size & position", "Push & pull", "Edges", "Surface (Material", "Model (Parts", "Library", "View",
    "Send to", "File", "left out, not dimmed", "Pick several", "independent copy", "Edit inside", "its entries can be ringed",
    "on a handle too", "On a phone the model can be turned", "On a phone the menu is a bar in the app's own card, along its bottom", "There is no All commands there", "More has every group by name", "holding a finger on it and sliding", "happen at once, with no question: Undo brings it back"]) {
    assert.ok(cad.includes(needle), `the 3D manual lacks "${needle}"`);
  }
  for (const gone of ["open All tools", "parts pane runs down", "Search by name", "round, coloured tool bar", "Clear the model…", "the Rig card", "Hair card", "Light card", "Export & file", "window's top bar"]) {
    assert.ok(!cad.includes(gone), `the 3D manual still teaches "${gone}"`);
  }
});

await test("the Office manual teaches the one right-click menu, and none of the bars it replaced", () => {
  const office = manualText("office");
  for (const needle of ["no title bar, no ribbon, no tool bar, no card and no status bar", "The right-click menu is where every tool is, the same menu in all three", "shortcuts work as ever"]) {
    assert.ok(office.includes(needle), `the Office manual lacks "${needle}"`);
  }
  for (const gone of ["All tools", "old ribbon tab", "pin any of them", "tool bar along the bottom", "window's top bar", "Beside Save the bar has", "Learn's old", "still gives the slide editor's own menu", "at the foot of the window"]) {
    assert.ok(!office.includes(gone), `the Office manual still says "${gone}"`);
  }
});

/* The manual is what the agent sends people by: every group it can name is one the menu has, in the menu's order, and the ten default icons are the
   menu's own (office/shim/menu-map.js). */
await test("the Office manual names every group of the three menus, in their order, and their default icons", () => {
  const office = manualText("office").replace(/\s+/g, " ");
  const said = { docs: "Documents", sheets: "Sheets", slides: "Slides" } as const;
  for (const kind of ["docs", "sheets", "slides"] as const) {
    // What is under the pointer comes first, then the groups that are always there, from Text (a deck's from Slide) on.
    const groups = MENU_MAP[kind].groups, from = groups.findIndex((g) => g.name === (kind === "slides" ? "Slide" : "Text"));
    const always = groups.slice(from).filter((g) => g.name !== "Autora");
    const list = always.map((g) => { const inner = (g.items as { name?: string; items?: unknown }[]).filter((i) => i.items).map((i) => i.name); return inner.length ? `${g.name} (${inner.join(", ")})` : g.name; }).join(", ");
    assert.ok(office.includes(`${said[kind]}: ${list}.`), `${kind}: ${list}`);
    for (const g of groups.slice(0, from)) assert.match(office, new RegExp(`only while there is such a thing[^.]*\\b${g.name}\\b`), `${kind}: ${g.name}, only while there is one`);
  }
});


await test("the Office manual teaches a piece with no window: a handle, everything in its right-click menu", () => {
  const office = manualText("office");
  for (const needle of ["no window around it", "a slim handle", "a click renames it", "a double-click maximises the page and gives it back",
    "two rows of five", "saying why it is there", "what the person pinned first, then the defaults", "a slot never moves when a tool is used", "is passed over",
    "File is the same in the three: Save, Open a file…, New document", "Close always asks", "work that is not saved gets Save, Don't save and Cancel", "Reset quick icons", "It is also the search",
    "right-click the page, All commands, Text, Highlight", "right-click and type highlight", "opens it where the entry was, and it stays until the person chooses"]) {
    assert.ok(office.includes(needle), `the Office manual lacks "${needle}"`);
  }
});


await test("the Video manual teaches the piece and its menu, not the tool bar and header it replaced (MD-4)", () => {
  const video = manualText("video");
  for (const needle of ["no title bar, on a phone too", "preview and timeline are one piece", "no header, no tool bar, no strip of tabs", "right-click on a clip picks it first",
    "with a held finger on a phone", "the timeline is at the right of the preview, not under it", "Clip (Split, Cut left", "Projects (New project", "Take control", "right-click the clip, Clip, Cut left", "keyboard shortcuts work"]) {
    assert.ok(video.includes(needle), `the Video manual lacks "${needle}"`);
  }
  for (const gone of ["All tools", "pin any of them", "round, coloured tool bar", "window's top bar"]) assert.ok(!video.includes(gone), `the Video manual still says "${gone}"`);
});

await test("the Photo manual teaches the piece's menu and not the menu bar, toolbox or tool bar it replaced (MD-7)", () => {
  const photo = manualText("photo");
  for (const needle of ["no menu bar, no toolbox", "no window bar and no tool bar", "right-click menu", "Move and select", "Filter", "Download as a PNG", "keyboard shortcuts work", "whatever is shown",
    "the settings of the tool in hand", "Typeface (every one", "A finger held still opens the menu", "two fingers move and zoom", "Turn into pixels"]) {
    assert.ok(photo.includes(needle), `the Photo manual lacks "${needle}"`);
  }
  for (const gone of ["All tools", "round, coloured tool bar", "pin any tool or command", "window's top bar", "Type and shapes"]) assert.ok(!photo.includes(gone), `the Photo manual still says "${gone}"`);
});

await test("the Office manual says how a person makes the edits office_edit makes: words typed over, a cell clicked, a box opened on its slide", () => {
  const office = manualText("office");
  for (const needle of ["How a person makes the edits", "the cell is clicked, typed into and confirmed with Enter", "box is opened on its slide", "directly"]) {
    assert.ok(office.includes(needle), `the Office manual lacks "${needle}"`);
  }
});

await test("every window's manual says where its Save is and what it keeps; the overview says how folders work", () => {
  const kept: Record<string, string> = {
    pdf: "kept in Artifacts", office: "Saved by you", studio: ".song.json", panacea: ".panacea.json", cad: "GLB", game: "GDevelop project", photo: "PNG", video: "writes the project now",
  };
  for (const [id, needle] of Object.entries(kept)) {
    const text = manualText(id as Parameters<typeof manualText>[0]);
    assert.ok(text.includes("has Save"), `the ${id} manual does not say it has Save`);
    assert.ok(text.includes(needle), `the ${id} manual lacks "${needle}"`);
  }
  const overview = windowsOverview();
  for (const needle of ["its header has Save", "header's Open a file…", "without waking you", "folders, one per project", "share one folder"]) {
    assert.ok(overview.includes(needle), `the overview lacks "${needle}"`);
  }
});

await test("the shell manual teaches collapsible conversation runs, not an interactive terminal window", () => {
  const t = manualText("terminal");
  for (const needle of ["collapsible card in the conversation", "Show output", "Hide output", "Copy output", "no standalone terminal", "does not persist", "no TTY", "timeout", "run_background"]) {
    assert.ok(t.includes(needle), `the Terminal manual lacks "${needle}"`);
  }
  assert.doesNotMatch(t, /Typed into the shell|their Terminal tab|live pseudo-terminal/);
});

await test("the Video manual says Panacea's Video panels drive the project, with a Clip list", () => {
  const video = manualText("video");
  for (const needle of ["Panacea's Video panels drive this same project", "Clip list", "panacea_set", "no panels for colour grade"]) {
    assert.ok(video.includes(needle), `the Video manual lacks "${needle}"`);
  }
});

await test("the Video manual says how a person makes the edits video_edit makes", () => {
  const v = manualText("video");
  for (const needle of ["How a person makes the edits", "click the ruler at the cut", "drag the clip along the timeline", "Add, Text: type, then click beside it", "Add to the timeline and Remove from the project", "only with a Deepgram key", "directly, at speed", "at a plain http address"]) {
    assert.ok(v.includes(needle), `the Video manual lacks "${needle}"`);
  }
});

await test("the 3D manual teaches checks, versions, comments and drawings, and what the strength test now covers", () => {
  const cad = manualText("cad");
  for (const needle of ["Run its checks", "Lay it out on a print bed", "Go back to this", "Leave a comment", "Mark done", "cad_design_set", "cad_design_run", "min_wall(", "cad_design_calculate", "example engine", "example rotary", "work_out", "guide", "chambers", "OUTSIDE", "ready-made shapes", "no overlaps", "NOT PROVED", "95 real materials", "no_collisions(sweep", "CANNOT SAY", "it is not a pass", "3MF", "bucklesAtKg", "Bends like cloth", "What it does, in Try it", "Graph, while it runs", "What to cut, and how it goes together", "Cut files (DXF)"]) {
    assert.ok(cad.includes(needle), `the 3D manual lacks "${needle}"`);
  }
  assert.ok(!cad.includes("long thin parts buckling"), "buckling is no longer left out");
});

await test("the 3D manual teaches organic forms: blend, loft, smooth, and that the person decides the form", () => {
  const cad = manualText("cad");
  for (const needle of ["cad_sculpt_blend", "cad_sculpt_loft", "cad_sculpt_smooth", "tapered capsules", "mirror", "Work big to small", "they decide the character of the form",
    "rounded boxes", "carve:true", "parts apply in order", "color paints the surface", "cad_mesh_build", "cad_sculpt_style", "cad_sculpt_detail", "No figures are kept ready", "inside out", "not built from parts", "combine closed mesh shapes"]) {
    assert.ok(cad.includes(needle), `the 3D manual lacks "${needle}"`);
  }
});

await test("the 3D manual teaches looking with cad_scene_view and the generation mode, only when the person asks", () => {
  const cad = manualText("cad");
  for (const needle of ["cad_scene_view", "replace: id", "Generating a model", "asks you outright", "never offer to", "cad_sculpt_figure", "What is wrong", "Block out", "Look again", "theirs to shape"]) {
    assert.ok(cad.includes(needle), `the 3D manual lacks "${needle}"`);
  }
  assert.ok(!cad.includes("(a view, cad_scene_get)"), "the manual no longer points at a view tool that did not exist");
});

await test("the 3D manual teaches Try it, what parts are made of and joints, and that how much the agent does is the person's to say", () => {
  const cad = manualText("cad");
  for (const needle of ["Try it and Joints: see Trying it", "brings the model alive", "exactly where it was drawn", "Start over (R)", "Press and hold any part that is not bolted down", "a grey hand takes hold of it", "worked along it", "runs as its own first scene says", "stops for the hand", "pulls a loose thing along the ground", "works out how to use it", "cad_physics_check", "Bolted down", "Turns about", "The other way round", "Goes with",
    "cad_physics_get", "cad_physics_set", "cad_joint_set", "cad_physics_try", "from none of it to all of it", "and wait", "you do the whole job", "never call something strong or safe", "Two kinds of shape", "three groups"]) {
    assert.ok(cad.includes(needle), `the 3D manual lacks "${needle}"`);
  }
});

await test("the 3D manual teaches playing with a model: running it, somebody in the seat, their eyes", () => {
  const cad = manualText("cad");
  for (const needle of ["Run its motor", "Turn it over", "Put someone in the seat", "Stand someone on it", "Stand someone beside it", "press the pedals round", "Look through their eyes", "Take the person out", "Go in closer", "Who (an adult or a child)", "person: adult", "Air pressure in psi", "80 psi"]) {
    assert.ok(cad.includes(needle), `the 3D manual lacks "${needle}"`);
  }
});

await test("the 3D manual teaches heat, X-ray, circuits, filling and Auto graphics, and that liquids do not move", () => {
  const cad = manualText("cad");
  for (const needle of ["Section view", "Take away", "X-ray", "Heat map", "Makes heat", "Kept at a temperature", "cad_physics_heat", "ambientC", "cad_circuit_set", "cad_circuit_run", "a tapped switch works in Try it", "Fill it with", "cad_physics_fill", "does not slosh or pour", "Graphics, in Model, is Auto", "always showing every shape", "Light goes through it"]) {
    assert.ok(cad.includes(needle), `the 3D manual lacks "${needle}"`);
  }
});

await test("the 3D manual teaches Form and Machine, and what joints carry", () => {
  const cad = manualText("cad");
  for (const needle of ["Form and Machine.", "Tools for", "Follow what I pick", "Turn into clay", "Ready-made parts", "In Form you guide", "In Machine you do the engineering", "As hard as when it was tried", "from_joint", "comingAndGoing", "Runs on (", "their weight on the seat", "load of pin"]) {
    assert.ok(cad.includes(needle), `the 3D manual lacks "${needle}"`);
  }
});

await test("the 3D manual teaches Air in Try it, and that its figures are an estimate", () => {
  const cad = manualText("cad");
  for (const needle of ["Slow motion, Air,", "Air is off to start with", "still air blows on every loose part", "glides when it falls or is thrown", "glide ratio", "not a wind tunnel", "air (true for still air", "launch (a throw", "airDensity"]) {
    assert.ok(cad.includes(needle), `the 3D manual lacks "${needle}"`);
  }
});

await test("the 3D manual teaches looking inside, and what is round a model that is tried", () => {
  const cad = manualText("cad");
  for (const needle of ["View starts with See through (X)", "Take apart (E", "How far", "Every shape", "Put back together", "Around it (Fits the model", "Held upright", "a workbench with a ruler"]) {
    assert.ok(cad.includes(needle), `the 3D manual lacks "${needle}"`);
  }
});

await test("the 3D manual teaches the strength test, and what it leaves out", () => {
  const cad = manualText("cad");
  for (const needle of ["Strength: see Testing strength", "Test its strength", "drags the end of the arrow", "It pushes", "Spread over", "Held by", "Show the bend bigger", "Stop testing", "cad_physics_load", "3 times what it is for", "buckling", "needs a proper check"]) {
    assert.ok(cad.includes(needle), `the 3D manual lacks "${needle}"`);
  }
});

await test("the 3D manual teaches the menu's Rig and the cad_rig_* tools", () => {
  const cad = manualText("cad");
  for (const needle of ["the menu's Model, Rig", "Add skeleton", "bip29", "cad_rig_bind", "cad_rig_pose", "cad_rig_bone_set", "rig:true", "stale"]) {
    assert.ok(cad.includes(needle), `the 3D manual lacks "${needle}"`);
  }
});

await test("the 3D manual teaches surfaces, hair and light: where each control is, and that grooming is the person's", () => {
  const cad = manualText("cad");
  for (const needle of ["cad_surface_set", "cad_hair_set", "cad_scene_look", "Texture", "Picture…", "Grow hair", "Grow fur", "Comb, Cut, Lengthen and Puff", "hair_groom", "is refused to you", "their strokes stay", "Bends light", "Back to the finish", "STL never does", "Panacea's 3D panels"]) {
    assert.ok(cad.includes(needle), `the 3D manual lacks "${needle}"`);
  }
  assert.ok(!cad.includes("no textures are read"), "the manual no longer says textures are not read");
});

await test("the Games and 3D manuals teach the bridge: game_from_model, the feel words, following the model, the person's Send", () => {
  const games = manualText("game");
  for (const needle of ["game_from_model", "Physics3D", "bouncy", "physics:false", "ground:true", "follows the model", "mesh for a static body only", "3D physics panel"]) {
    assert.ok(games.includes(needle), `the Games manual lacks "${needle}"`);
  }
  const cad = manualText("cad");
  for (const needle of ["game_from_model", "Send to: Games", "fixed in place", "follows this model"]) assert.ok(cad.includes(needle), `the 3D manual lacks "${needle}"`);
});

await test("the 3D manual teaches the command log: who did what, history_log since a revision, and the person's own commands", () => {
  const cad = manualText("cad");
  for (const needle of ["Who did what", "cad_history_log", "since_revision", "the person's own hand and are not given to you", "history_revert"]) {
    assert.ok(cad.includes(needle), `the 3D manual lacks "${needle}"`);
  }
});

await test("the Office manual teaches the workbook's and deck's command log: who did what, office_history, revert, no person-only commands", () => {
  const text = manualText("office");
  for (const needle of ["Who did what in a workbook, a deck or a document", "office_history", "since_revision", "app says sheets, slides or pages", "just before command n", "shows in the log as a revert", "no commands that are the person's alone", "Undo takes the last back, Go back an earlier one and all that came after it", "The same list is in the File group of a PDF, a song, a video, a picture and a 3D model", "words in paragraphs in Pages"]) {
    assert.ok(text.includes(needle), needle);
  }
});

await test("the Office manual teaches who writes a Pages document: You write, writes person, tracked proposals only", () => {
  const office = manualText("office");
  for (const needle of ["starts as yours to write", "Autora, You write hands", "office_edit writes \"person\"", "office_read says so first",
    "goes in only as tracked changes", "new words and accept_changes / reject_changes are refused", "only when they ask you to write"]) {
    assert.ok(office.includes(needle), `the Office manual lacks "${needle}"`);
  }
});

await test("the Office manual says where a sheet's and a deck's own things are", () => {
  const text = manualText("office");
  for (const needle of ["a click on a cell shows nothing over the grid", "The defaults are, in a document, Bold", "in a sheet, Bold, Italic, Underline, Cell colour, AutoSum", "in a deck, Bold, Italic, Underline, Text colour, New slide, Layout, Present",
    "With a picture, a chart or a shape picked they are that thing's own", "Chart, Picture or Shape in a sheet", "or of what it is also called", "its name in Word, Excel or PowerPoint included", "Every entry and group has a pin", "a right-click on a sheet's tab is about that sheet", "a right-click on a slide of the strip is about that slide, and one in words being typed is about those words",
    "Export as images… in a deck and Download this sheet as .csv in a sheet"]) {
    assert.ok(text.includes(needle), needle);
  }
});


await test("the Panacea manual says a phone's long press opens a piece's menu in its card, above the keyboard (NA-8, MN-11)", () => {
  const text = manualText("panacea");
  for (const needle of ["a long press, which opens it along the bottom of the piece's card", "the menu moves up to stay above it"]) assert.ok(text.includes(needle), needle);
});

await test("the Panacea manual says a photo's and a table's settings come in a few groups, not a row each", () => {
  const text = manualText("panacea");
  for (const needle of ["the same ones in the same order every time, each setting in one of them", "a photo has Light (Exposure, Contrast", "Delete: each for the cell that was right-clicked), Filter (words in any cell", "a board has Cards (Add a card, Tidy) and Colour"]) assert.ok(text.includes(needle), needle);
  assert.ok(!text.includes("each one of the library's panels for"), "no row for each panel");
  for (const needle of ["two rows of five at most", "used often (three times or more)", "a right-click or P on one of those icons pins it",
    "every piece's menu says All commands", "Ask Autora's field is also the menu's search", "the last row is Ask Autora"]) assert.ok(text.includes(needle), needle);
});

await test("the PDF manual says its menu has an Autora group beside All commands (PD-1)", () => {
  assert.ok(manualText("pdf").includes("beside All commands is Autora, whose Ask Autora puts the caret in the menu's own"));
});


await test("the Office manual says what the person has picked reaches the briefing, so \"this\" means it", () => {
  const text = manualText("office");
  for (const needle of ["is in your briefing for about two minutes", "they mean that, so act on it without asking which"]) {
    assert.ok(text.includes(needle), needle);
  }
});

await test("the canvas manual names the header's model chip and the harness log's dot", () => {
  const text = manualText("panacea");
  for (const needle of ["the chat's name takes half the header", "a chip naming the model this chat is on", "an amber dot that is there only while something in Autora went wrong"]) {
    assert.ok(text.includes(needle), needle);
  }
});

await test("the windows overview says the dock is always there and every piece has one header and one menu shape, which the Panacea manual spells out", () => {
  const panacea = manualText("panacea");
  for (const needle of ["File is in one order for every piece: Save, Open a file…", "Reset quick icons " , "and Autora (Ask Autora about this, You write, Take control)", "a double-click maximises it, and × closes it", "the same setting as `writes`"]) {
    assert.ok(panacea.includes(needle), needle);
  }
  const text = windowsOverview();
  for (const needle of ["The dock is always there (Zoom out, Show all work and Follow)", "Open a file… and Save for work kept as a file", "× on every piece", "one right-click menu shape, as the Panacea manual says", "A blank canvas shows no instructions", "the canvas name arrives in the app's one top header", "The canvas has no Undo; each photo, table and board has its own", "The joined table's words are the sheet's: office_edit refuses an edit to them"]) {
    assert.ok(text.includes(needle), needle);
  }
});

await test("the Games manual teaches game_play: it plays the game, brings back pictures and errors, and the agent still asks how it feels", () => {
  const text = manualText("game");
  for (const needle of ["Playing the game", "game_play", "(press, hold, wait, click, shot)", "the errors the game threw", "with fresh false it plays the last preview", "ask the person how it plays"]) {
    assert.ok(text.includes(needle), needle);
  }
});

await test("the Photo manual teaches the command log and that the look is the person's: only your own changes can be taken back", () => {
  const text = manualText("photo");
  for (const needle of ["Who did what in the picture", "photo_history", "since_revision", "just before command n", "shows in the log as a revert", "you may take back only your own changes", "the last 10 commands"]) {
    assert.ok(text.includes(needle), needle);
  }
});

await test("the Video manual teaches the command log and that the cut is the person's: only your own changes can be taken back", () => {
  const text = manualText("video");
  for (const needle of ["Who did what in the video", "video_history", "since_revision", "just before command n", "the editor's own undo", "nothing changes and you are told", "you may take back only your own changes", "the last 30 commands"]) {
    assert.ok(text.includes(needle), needle);
  }
});

await test("the Music manual teaches the command log and that music is the person's: only your own changes can be taken back", () => {
  const text = manualText("studio");
  for (const needle of ["Who did what in the song", "studio_history", "since_revision", "just before command n", "shows in the log as a revert", "you may take back only your own changes", "the last 30 commands"]) {
    assert.ok(text.includes(needle), needle);
  }
});

await test("the PDF manual teaches the command log: who did what, pdf_history, revert", () => {
  const text = manualText("pdf");
  for (const needle of ["Who did what in the PDF", "pdf_history", "since_revision", "just before command n", "shows in the log as a revert", "declining one of your changes"]) {
    assert.ok(text.includes(needle), needle);
  }
});

await test("the PDF, Video and Photo manuals say what the person has picked reaches the briefing, so \"this\" means it", () => {
  for (const [id, needle] of [["pdf", "selected in a page"], ["video", "picked on the timeline"], ["photo", "layer the person is on"]] as const) {
    const text = manualText(id);
    assert.ok(text.includes(needle), `${id}: ${needle}`);
    assert.ok(text.includes("act on") && text.includes("without asking which"), `${id}: acts without asking`);
  }
});




await test("the Office manual says a phone's long press opens the same floating menu, above the keyboard, not a sheet", () => {
  const office = manualText("office");
  assert.ok(office.includes("a press and hold opens the same floating menu when the finger lifts"), "the Office manual lacks the phone's floating menu");
  assert.ok(office.includes("kept above the keyboard"), "the Office manual lacks that the menu stays above the keyboard");
  assert.ok(!office.includes("sheet from the bottom"), "the Office manual still says the phone menu is a sheet");
  // Picking words and moving the caret with a finger (S-F4, S-F5).
  assert.ok(office.includes("a press and hold on words picks the word under the finger"), "the Office manual lacks how a finger picks words");
  assert.ok(office.includes("with a handle at each end to trim or grow them"), "the Office manual lacks the pick's handles");
  assert.ok(office.includes("dragging that handle moves the caret a letter at a time"), "the Office manual lacks the caret handle");
});

await test("the Video manual says the menu follows the work: clip entries only with clips picked, Undo only with something to take back", () => {
  const video = manualText("video");
  for (const needle of ["An entry the work does not need is left out", "only while clips are picked", "Undo once there is something to take back", "pick the clip first"]) {
    assert.ok(video.includes(needle), `the Video manual lacks "${needle}"`);
  }
});

await test("the Photo manual says the menu follows the picture: Undo once there is something to take back, only what can run now", () => {
  const photo = manualText("photo");
  for (const needle of ["only what the moment needs", "Move, Select, Crop", "pressing the icon of the tool already in hand opens them", "Undo and Redo once there is something to take back", "Only commands that can run now are listed", "is the editor's own"]) {
    assert.ok(photo.includes(needle), `the Photo manual lacks "${needle}"`);
  }
});

await test("the PDF manual says a phone's PDF is a piece with no bar or grid: every tool through the menu a press and hold opens (PD-7)", () => {
  const pdf = manualText("pdf");
  for (const needle of ["On a phone too the PDF is a piece with no bar", "a press and hold on the page (half a second, without moving) opens", "has Rename and Close there too", "on a phone it is \"press and hold the page, More, Pages, Merge files"]) {
    assert.ok(pdf.includes(needle), `the PDF manual lacks "${needle}"`);
  }
  for (const gone of ["The bar follows the work", "open All tools", "one floating bar", "Maximise is called Full screen"]) assert.ok(!pdf.includes(gone), `the PDF manual still says "${gone}"`);
});

await test("the PDF and document manuals say how a page is zoomed, what a finger does, and that dark pages are on the screen only (S-W1a)", () => {
  const pdf = manualText("pdf"), office = manualText("office");
  for (const needle of ["as wide as the piece", "two fingers zoom and move the page", "put down with a tap", "keeps the person's zoom and place", "Dark pages, in View, turns that off or on"]) assert.ok(pdf.includes(needle), `the PDF manual lacks "${needle}"`);
  assert.ok(office.includes("In the dark theme it is a dark page with light words, on the screen only"));
  assert.ok(!/in both themes/.test(office), "no white paper in the dark theme");
});

await test("the Music and Games manuals say the tools shown are only what the work needs", () => {
  const music = manualText("studio");
  for (const needle of ["shows only what the song needs", "an empty song has Add track and Song", "while a clip is picked"]) assert.ok(music.includes(needle), `the Music manual lacks "${needle}"`);
  const game = manualText("game");
  for (const needle of ["only what the moment needs", "Abilities once an object is picked", "Delete once something on the scene is picked"]) assert.ok(game.includes(needle), `the Games manual lacks "${needle}"`);
});

await test("the 3D manual says the menu is contextual and what to pick first", () => {
  const cad = manualText("cad");
  for (const needle of ["The menu is contextual", "with nothing made it is Add, View and File", "Sculpt only for a mesh shape", "tell them what to pick first"]) {
    assert.ok(cad.includes(needle), `the 3D manual lacks "${needle}"`);
  }
});

await test("the 3D manual teaches the sculpt tool as the person's hand, and not to rebuild what they sculpted", () => {
  const cad = manualText("cad");
  for (const needle of ["Sculpting by hand", "Grab", "Carve or Shift", "Finer surface", "one undo step", "you have no brush tool, on purpose", "Do not rebuild a shape they have sculpted"]) {
    assert.ok(cad.includes(needle), `the 3D manual lacks "${needle}"`);
  }
});

await test("the 3D manual teaches mesh import: the tool, the formats, what a mesh cannot do, and Load adding one", () => {
  const cad = manualText("cad");
  for (const needle of ["cad_mesh_import", "GLB (or glTF), OBJ or STL", "bytes never go through the conversation", "size sets its longest side", "no outline, faces, bevels or holes", "Open a file… in its menu takes a .glb", "without replacing it"]) {
    assert.ok(cad.includes(needle), `the 3D manual lacks "${needle}"`);
  }
});

await test("the 3D manual says Panacea's 3D panels drive the model, with a Part list", () => {
  const cad = manualText("cad");
  for (const needle of ["Panacea's 3D panels drive this same model", "Part list", "panacea_set", "no panels for rotation"]) {
    assert.ok(cad.includes(needle), `the 3D manual lacks "${needle}"`);
  }
});

await test("the 3D manual says how a person works the modeller, and what has no control for a lesson", () => {
  const cad = manualText("cad");
  for (const needle of ["How a person works the modeller", "a shape from Add", "Draw a shape for outlines", "Size & position", "Shift for each after the first", "dragging the ring", "Curved edge", "Undo and Redo in File", "change the model directly, at speed", "cad_doc_set", "a lesson on those is in words"]) {
    assert.ok(cad.includes(needle), `the 3D manual lacks "${needle}"`);
  }
});

await test("the Music manual says Panacea's Music panels drive the song, with a Track list for a track's controls", () => {
  const music = manualText("studio");
  for (const needle of ["Panacea's Music panels drive this same song", "Track list", "panacea_set", "Drum pattern", "no panels for envelope"]) {
    assert.ok(music.includes(needle), `the Music manual lacks "${needle}"`);
  }
});

await test("the Music manual says how a person makes the edits the studio tools make", () => {
  const music = manualText("studio");
  for (const needle of ["How a person makes the edits", "Song tray", "Add track", "piano roll", "drum grid", "directly"]) {
    assert.ok(music.includes(needle), `the Music manual lacks "${needle}"`);
  }
});

await test("the Panacea manual teaches laying out the windows: the person's gestures and the agent's, kept with the canvas", () => {
  const p = manualText("panacea");
  for (const needle of ["Layout. The apps' windows", "Tidy in the canvas menu's", "panacea_arrange: `windows`", "`tidy`", "front first"]) {
    assert.ok(p.includes(needle), `the Panacea manual lacks "${needle}"`);
  }
});

await test("the Games manual carries what the usability trial found: quoted keys, internal slots, lights, the camera every frame, placeholder shapes", () => {
  const g = manualText("game");
  for (const needle of ["QUOTED", "never fires", "slot 0 is internal", "camera-3d", "EVERY frame", "ambient light and a sun", "ball that is shaded", "100000", "ChangeSprite", "second layer set to 2d"]) {
    assert.ok(g.includes(needle), `the Games manual lacks "${needle}"`);
  }
});

await test("the 3D manual says there is a Sphere, and that a batch cannot use an id made earlier in it", () => {
  const c = manualText("cad");
  for (const needle of ["Sphere (a true ball", "cannot use an id made earlier in the same batch"]) {
    assert.ok(c.includes(needle), `the 3D manual lacks "${needle}"`);
  }
  assert.ok(manualText("game").includes("runs after the 3D calls that change the model"));
});

await test("the Panacea manual teaches the canvas as it is: no toolbar, the library and atoms, nothing on its own, a piece's menu, fading, the history", () => {
  const p = manualText("panacea");
  for (const needle of ["single workspace", "there from a chat's start", "share one camera", "no nested canvas", "right-side icons", "same dotted grid", "about twenty ready-made panels", "at most 8 controls in view", "Keep in library", "Nothing arrives on its own",
    "right-click menu", "Right-click for tools", "Auto fix, Before and after", "there is no More panels…", "Send to", "Close (which asks)", "Rename, Duplicate, Link to…, Maximise", "then Ctrl+V or Paste on the canvas, puts a copy of it there", "the chat shows one Add button", "Not this", "put away", "right-click the grid and pick New, Think & data, Control…, or press /", "always a new one", "is kept in Artifacts first", "Ask Autora", "Undo and Redo", "no history bar", "It has no title", "behind More", "denser panels", "Whose choices", "Open on canvas", "the same piece menu as a photo's or a table's", "A board has no bar", "glows for a moment", "a connector's menu (a click or right-click on the line) has Direction, Label and Delete the connector"]) {
    assert.ok(p.includes(needle), `the Panacea manual lacks "${needle}"`);
  }
});

await test("the Panacea manual teaches documents as Pages documents, and whose words they are", () => {
  const p = manualText("panacea");
  for (const needle of ["a Pages document (a .docx)", "no document of the canvas's own", "office_create", "office_edit", "Pasted words",
    "kept in Artifacts as Markdown", "creative is the person's", "do not write it"]) {
    assert.ok(p.includes(needle), `the Panacea manual lacks "${needle}"`);
  }
  assert.ok(!p.includes("panacea_doc"), "the retired canvas document's tool is not taught");
});

await test("the Panacea manual teaches nested native composition and stable context-aware adaptation", () => {
  const text = manualText("panacea");
  for (const needle of ["panacea_place parts", "one root", "recipe, tree or parts", "focused surface kind", "Typing and dragging", "pinned panels", "person's caret"]) {
    assert.ok(text.includes(needle), `the Panacea manual lacks ${needle}`);
  }
});

await test("the Panacea manual says whose words a panel's fields are, how to switch it, and that unplanned work comes here", () => {
  const p = manualText("panacea");
  for (const needle of ["text or list fields", "\"You write\"", "\"Autora writes\"", "switches it in the panel's menu", "values refuse those fields", "panacea_arrange writes", "say you did", "no other window was made for"]) {
    assert.ok(p.includes(needle), `the Panacea manual lacks "${needle}"`);
  }
});

await test("the Panacea manual says what a right-click on the empty grid offers", () => {
  const text = manualText("panacea");
  for (const needle of ["right-click the empty grid for its menu", "Document, Spreadsheet or Slides,", "Open a file…", "Paste (what was copied", ".panacea.json, opens as the canvas", "Save canvas (once there is work)", "finger held on the empty grid opens the same menu", "Shift+arrows size it", "Control…", "Show all work, Tidy)", "Ask Autora's field at the top", "Ctrl+= and Ctrl+-"]) {
    assert.ok(text.includes(needle), needle);
  }
});

await test("the Pages manual says the menu is small, at the pointer, with Ask Autora on top and no zoom in it", () => {
  const text = manualText("office");
  for (const needle of ["It is a small menu at the pointer", "not dimmed", "Ask Autora, a field with the caret in it", "Zoom is not in the menu", "Ctrl+= and Ctrl+-", "no scroll bar", "not steps of ten", "keeps the zoom the person chose"]) {
    assert.ok(text.includes(needle), needle);
  }
  assert.ok(!text.includes("Zoom in, Zoom out, Zoom…"), "the zoom entries are gone from Page");
});

await test("the manual teaches Save among the Pages defaults, and Link to… in File in the one order (S-W3)", () => {
  const text = manualText("office");
  assert.ok(text.includes("Heading 1, Centre, Save, Undo, Redo"), "Save is in the Pages default row");
  assert.ok(text.includes("typing zoom in Ask Autora offers none"), "the launcher offers no zoom");
  assert.ok(!text.includes("there is no Link to… yet"), "Documents links into Presentations: Link to… is there while it can go somewhere");
  assert.ok(text.includes("Rename, Duplicate (a copy of the file kept in Artifacts), Link to…"), "Link to… sits after Duplicate, as in every File group");
  // Take control is Autora's now, not File's (S-W6).
  assert.ok(!/Take control, Link to…/.test(`${text} ${manualText("pdf")}`), "no File group teaches Take control");
});

await test("the Pages manual says # opens Ask Autora at the caret, ready to send, and still makes a heading at a line's start", () => {
  const text = manualText("office");
  for (const needle of ["A # typed in the middle of a line", "opens Ask Autora at the caret", "with the caret in its field", "a # at the very start of an empty line still types, for a heading"]) {
    assert.ok(text.includes(needle), needle);
  }
});

await test("the Panacea manual teaches boards: cards, links, questions, the panel, and whose words they are", () => {
  const p = manualText("panacea");
  for (const needle of ["Boards.", "panacea_surface board:", "panacea_look board:", "panacea_board", "Autora asks", "drag from the dot", "Answer", "Tidy",
    "Ask me questions", "Colour, Connect to and Delete the card", "a switch in its menu's Autora group", "(op ask: a question, ending with ?", "may not add, rewrite or remove their cards", "Markdown outline"]) {
    assert.ok(p.includes(needle), `the Panacea manual lacks "${needle}"`);
  }
});
await test("the Panacea manual distinguishes real flowcharts from idea boards", () => {
  for (const text of ["Flowcharts are explicit", "not renamed mind maps", "Shape", "connector", "SVG by default", "guide/agent"]) {
    assert.ok(manualText("panacea").includes(text), `flowchart manual lacks ${text}`);
  }
});

await test("the Panacea manual says how a person works the canvas", () => {
  const p = manualText("panacea");
  for (const needle of ["How a person works the canvas", "typing its name in the picker",
    "dragging a slider", "with More opened", "dragged by its title bar", "a table pasted, a file dropped",
    "words are typed in", "linked by dragging a dot", "glide to where you set them", "a Board or Flowchart",
    "planned in the chat's to-do list (todo)", "there is no project strip and no phases",
    "moves by the handle over its corner", "Maximise", "one-time copy and draws no line", "the same entry reads Restore", "right-click a card (or press the menu key on it) for its own menu", "A panel is a light widget: its name and Close"]) {
    assert.ok(p.includes(needle), `the Panacea manual lacks "${needle}"`);
  }
  assert.ok(!p.includes("not done by hand yet"), "the Panacea manual still says writing is not done by hand");
  // What a window looks like at rest, and what the person no longer sees printed on it (docs/archive/TRY-IT-2026-11-11-PANACEA.md).
  for (const needle of ["the work and its name, nothing else", "fade when the work moves elsewhere", "column header sorts", "newest piece",
    "asking for one chart leaves one", "planning first", "yours to write", "folds the conversation to its strip", "says so in place of the editor"]) {
    assert.ok(p.includes(needle), `the Panacea manual lacks "${needle}"`);
  }
  assert.ok(!p.includes("Save native work"), "the canvas's Save is called Save");
});

await test("the PDF manual says how a person makes a mark, and that pdf_edit works on the file at once", () => {
  const pdf = manualText("pdf");
  for (const needle of ["How a person makes a mark", "A form needs no tool", "Fill N fields", "works on the file at once", "accept or decline"]) {
    assert.ok(pdf.includes(needle), `the PDF manual lacks "${needle}"`);
  }
});

await test("the Office manual says how Pages' bold, italic and underline are put on", () => {
  assert.ok(manualText("office").includes("bold, italic or underline put on or taken off words"));
});

await test("the PDF manual says marks are kept as they are made, where exports go, and how a file is picked", () => {
  const pdf = manualText("pdf");
  for (const needle of ["about a second after it is made", "Undo still takes it back", "waits for Save", "is kept in Artifacts, several files as one zip", "From this device…", "lent to the editor, not kept"]) {
    assert.ok(pdf.includes(needle), `the PDF manual lacks "${needle}"`);
  }
});

await test("the PDF manual says an item over several pages is one item", () => {
  assert.ok(manualText("pdf").includes("is one item"));
});

await test("the Video manual says the fields a title is typed into, and that the edits are made directly", () => {
  const video = manualText("video");
  for (const needle of ["a double click on a title on the preview", "With a title picked, Text stands at the top", "Extract audio", "seek (click the ruler)", "directly, at speed"]) {
    assert.ok(video.includes(needle), `the Video manual lacks "${needle}"`);
  }
});

await test("the Music manual says an instrument is chosen in the track's menu and a velocity set with the Force slider", () => {
  const music = manualText("studio");
  for (const needle of ["Instrument", "Force slider"]) {
    assert.ok(music.includes(needle), `the Music manual lacks "${needle}"`);
  }
});

await test("the Games manual says the person controls a game that plays, and what makes one worth playing", () => {
  const game = manualText("game");
  for (const needle of ["hands it the keys at once", "buttons under the thumbs", "Stop (Esc", "Feel is sliders", "changes the game being played as it runs", "starts again by itself", "Controls (game_template controls)", "game_template player-3d", "no light or camera", "which keys the game listened for"]) {
    assert.ok(game.includes(needle), `the Games manual lacks "${needle}"`);
  }
  assert.ok(!/a box with Restart/.test(game), "no bar over a game that plays");
});
await test("the Games manual says Panacea's Game panels drive the game, with an Object list", () => {
  const game = manualText("game");
  for (const needle of ["Panacea's Game panels drive this same game", "Object list", "panacea_set", "no panels for camera"]) {
    assert.ok(game.includes(needle), `the Games manual lacks "${needle}"`);
  }
});

await test("the Photo manual says how a person runs a command, and that photo_edit runs at once", () => {
  const photo = manualText("photo");
  for (const needle of ["A person runs a command", "picking it in the menu", "command's own dialog", "runs at once on the server"]) {
    assert.ok(photo.includes(needle), `the Photo manual lacks "${needle}"`);
  }
});

await test("a tool finds its window's manual, and a tool with no window finds none", () => {
  assert.equal(manualId("browser_click"), "browser");
  assert.equal(manualId("web_search"), "browser");
  assert.equal(manualId("media_show"), "browser");
  assert.equal(manualId("app_preview"), "creator");
  assert.equal(manualId("terminal"), "terminal");
  assert.equal(manualId("pdf_edit"), "pdf");
  assert.equal(manualId("studio_clip"), "studio");
  assert.equal(manualId("panacea_place"), "panacea");
  assert.equal(manualId("office_edit"), "office");
  assert.equal(manualId("cad_batch"), "cad");
  assert.equal(manualId("photo_edit"), "photo");
  assert.equal(manualId("game_edit"), "game");
  assert.equal(manualId("widget_show"), "widgets");
  assert.equal(manualId("todo"), null);
  assert.equal(manualId("memory_search"), null);
});

await test("the overview every turn explains the layout and points at the manuals", async () => {
  const overview = windowsOverview();
  for (const needle of ["Panacea is the main area", "column set into the left", "Resize the conversation", "goes on filling it when the conversation is pulled wider", "its handle is in the header, with Restore", "the dock is behind the right edge (Show the work buttons)", "canvas from its start", "Show the work buttons", "drag a line from one onto another window", "without a message", "no wrench or capability chooser", "icon dock on the canvas's right edge", "stay mounted", "manual jump", "Follow", "tool_manual", "Shell commands", "Show all work", "Ask Autora bar", "bottom sheet", "left half", "Canvas only", "A little (the default", "at Half or above", "TODO", "contracted by default"]) {
    assert.ok(overview.includes(needle), `the overview lacks ${needle}`);
  }
  assert.doesNotMatch(overview, /x on its tab|Autora Terminal|Working on/);
  // The switch beside Follow, and what turning it off changes for the agent.
  assert.ok(overview.includes("Learn mode") && overview.includes("learn_show") && overview.includes("at your own speed"));
  // Talk mode's two layers: what is said, and the written answer folded under it.
  assert.ok(overview.includes("Talk mode") && overview.includes('folded behind "more"') && overview.includes("never read out"));
  // Video: the name is on the handle, and what the editor's own row held (the projects menu, Export) is in the piece's menu.
  assert.match(manualText("video"), /Projects \(New project, Open each other project/);
  const briefing = await capabilityBriefing();
  assert.ok(briefing.includes("How Autora's windows work"));
  assert.ok(!briefing.includes("a real Chromium running on this machine"), "the manuals are not in the briefing");
});

await test("the organization is briefed once, and the lead is told it routes the work", async () => {
  const briefing = await capabilityBriefing();
  const said = briefing.split("You run this organization, so you may shape it with the agents tool").length - 1;
  assert.equal(said, 1, "the hiring text is emitted once, not twice");
  assert.match(briefing, /Autora leads, plans and routes the work/);
});

await test("tool_manual returns a manual, and refuses a window that does not exist", async () => {
  const spec = findTool("tool_manual")!;
  assert.ok(spec);
  const ctx = { session: "s", onOutput: () => undefined } as never;
  const ok = await runTool(spec, { window: "Studio" }, ctx);
  assert.equal(ok.ok, true);
  assert.ok(ok.summary.includes("Autora Music"));
  const bad = await runTool(spec, { window: "nope" }, ctx);
  assert.equal(bad.ok, false);
  assert.ok(bad.summary.includes("browser, creator"));
});

await test("the general manual says every window has Open a file…, and what the composer's Artifacts button attaches", () => {
  const text = windowsOverview();
  for (const needle of ["the header's Open a file…", "opens in that window", "you did not open", "the Artifacts button beside the notebook", "project folder", "up to 20", "project notes", "comes with the folder",
    "Typing / and part of a name in the message box", "writes its name in the message"]) {
    assert.ok(text.includes(needle), `the windows overview lacks "${needle}"`);
  }
});

await test("the browser manual says the person's copy and paste reach their own clipboard", () => {
  const text = manualText("browser");
  assert.match(text, /Ctrl\+C copies what they picked on the page onto their own clipboard/);
  assert.match(text, /Ctrl\+V pastes from their clipboard into the page's field/);
});

await test("the Panacea manual says a dropped file opens where it is let go and no dropped file goes without a word", () => {
  const text = manualText("panacea");
  for (const needle of ["opens where it was let go", "at that spot (the nearest free one when another piece is there", "put into the open one, or opened in its place, leaves that piece where it is", "One drop opens at most four files", "named in a note"]) assert.ok(text.includes(needle), needle);
});

await test("the Panacea manual says a board's and a flowchart's exports run straight from the menu, without asking Autora", () => {
  const text = manualText("panacea");
  for (const needle of ["a table: Filter, Sort, Rename, Duplicate, Link to…, Maximise, Export CSV", "save the file to the project straight away without asking you", "resizing the window closes it", "keyboard coming up does not"]) assert.ok(text.includes(needle), needle);
});

await test("the manuals say saving is silent: a tick, and only Saving… and Not saved in words (S-W5)", () => {
  assert.ok(windowsOverview().includes("Saving is silent: Save shows a tick when it is done"), "the overview");
  assert.ok(manualText("pdf").includes("only ever says \"Saving…\" or \"Not saved\""), "the PDF manual");
});

await test("the overview teaches joins: what one does, that it keeps to its document, and that panacea_look lists the links", () => {
  const text = windowsOverview();
  for (const needle of ["joins them: the sheet's table shows in the document and follows the sheet", "another file opened in the Documents window is not written into", "panacea_look lists the joins", "faint at rest and come to full strength", "The Spreadsheets piece has the side dots too", "a small grouped-dots icon at its middle and no words", "white dot at the middle of each side", "Link to… in a piece's File menu", "starts link mode", "On a phone this is the way to link", "What goes into what is one table: live now, Spreadsheets into Documents, Spreadsheets into Presentations, Spreadsheets into a board,", "Images into Documents, Images into Presentations, Images into Documents (PDF), Images into a board, Documents into Presentations, Documents into a board", "on a page of its own at the end of the PDF", "puts its table on a slide of its own", "agreed but not built yet", "a photo into Documents"]) assert.ok(text.includes(needle), needle);
});

await test("the handbook says a canvas piece has no frame and its grip shows only when pointed at (NA-1)", () => {
  const text = manualText("panacea");
  for (const needle of ["a canvas piece has no frame", "a board or flowchart floats with no edge", "its resize grip shows only while it is pointed at or worked on"]) assert.ok(text.includes(needle), needle);
});
await test("the handbook says a double-click on a piece's name maximises it and its outline moves it (PC-5, PC-4)", () => {
  const text = manualText("panacea");
  for (const needle of ["a double-click maximises the piece and a second gives it back", "or the outline of a picture, table or document, moves it"]) assert.ok(text.includes(needle), needle);
  assert.ok(manualText("office").includes("a double-click maximises the page and gives it back"));
});
await test("the handbook names the keys the canvas menus show (S-S4, PC-13)", () => {
  const text = manualText("panacea");
  for (const needle of ["The canvas menus show each entry's key", "Rename F2, Duplicate Ctrl+D", "Delete on a picked piece closes it (asking first)"]) assert.ok(text.includes(needle), needle);
});
await test("the handbook no longer says pieces move by a title bar, Pages has a node, or the dock is bottom-left (HB-1 to HB-5)", () => {
  const all = [windowsOverview(), ...MANUAL_IDS.map((id) => manualText(id))].join("\n");
  for (const stale of ["Every window on the board (an app's, a photo, a table, a board) moves by its", "and the node that links it to another piece", "Show all work in the bottom-left", "has a node in its title bar (Send", "has a node on its handle", "The Spreadsheets piece has a node too"]) assert.ok(!all.includes(stale), stale);
  for (const needle of ["each moves by the handle over its corner", "a PDF has none, and a Documents page has them only while Presentations is open", "on a phone, once a tap picks it", "in the dock along the"]) assert.ok(all.includes(needle), needle);
});
await test("the Sheets menu opens from the keyboard and lets formatting keys through", () => {
  const o = manualText("office");
  assert.ok(o.includes("the menu key or Shift+F10 opens it at the caret or the picked cell"));
  assert.ok(o.includes("Escape twice and then Tab goes on to what is next"));
  assert.ok(o.includes("A deck has the same switch (Autora, You write, in its menu"));
  // Sheets and Slides lose their bars (S-K2, S-K3; Brian's answers 9 and 10).
  assert.ok(o.includes("formula bar (with the name box) shows only while a cell is being edited, slim, over that cell"));
  assert.ok(o.includes("the notes pane is put away when it opens, and Notes, in Slide, brings it back"));
  assert.ok(o.includes("with the menu open and nothing typed they still reach the work"));
  assert.ok(o.includes("Ctrl+S is the menu's Save"));
  assert.ok(!o.includes("Formatting, Data, Formula and Autora"), "the older Sheets menu is not described");
});

await test("a PDF's menu leaves out what does not apply rather than greying it (PD-6)", () => {
  assert.ok(manualText("pdf").includes("is left out rather than greyed"));
});

await test("panels no longer dim or go when the work moves on (CV-21)", () => {
  const all = [windowsOverview(), ...MANUAL_IDS.map((id) => manualText(id))].join("\n");
  assert.ok(!all.includes("the old work's panels dim"));
  assert.ok(all.includes("panels stay as they are: nothing dims or goes by itself"));
});

await test("in Pages Ctrl+S is the menu's Save (PC-9)", () => {
  assert.ok(manualText("office").includes("Ctrl+S is the menu's Save"));
});

await test("pins and earlier asks survive a reload in the same browser (MN-2)", () => {
  const office = manualText("office");
  assert.match(office, /Pins, what is used most and earlier asks are kept in this browser, so a reload keeps them/);
  assert.match(office, /another device starts fresh/);
});

await test("the Office File group has Duplicate, which keeps a copy in Artifacts", () => {
  assert.ok(manualText("office").includes("Duplicate (a copy of the file kept in Artifacts)"));
});

await test("the PDF File group has Duplicate too", () => {
  assert.ok(manualText("pdf").includes("Duplicate (a copy of the PDF as it is now, kept in Artifacts)"));
});

await test("a join's chip opens Go to, Make a copy and Unlink (S-L8)", () => {
  assert.ok(manualText("panacea").includes("Make a copy (the table stays in the document as its own, editable, and the join ends)"));
});

await test("Music copies, cuts and pastes clips on the keys (S-S1)", () => {
  assert.ok(manualText("studio").includes("Ctrl+V puts it into the picked track at the playhead"));
});

await test("the canvas's menus pin entries into their row of icons (S-M5, NA-5)", () => {
  assert.ok(manualText("panacea").includes("Each entry has a pin (or P on the keys) that puts it in the row of icons at the top"));
});

await test("the Panacea manual carries the canvas's details the overview leaves out", () => {
  const p = manualText("panacea");
  for (const needle of ["Save canvas and Open a file… (a saved canvas opens as the canvas) are in the canvas's right-click menu", "says why in one line rather than doing nothing",
    "asks Insert (put in at the end of the open one), Open beside or Replace", "Several documents can be open at once, each its own Documents piece", "While Sheets is closed a joined document keeps the table as it was",
    "makes it wait a few seconds (its dock button pulses) before it carries on", "its handle shows a pulse and the line of what you are doing"]) assert.ok(p.includes(needle), needle);
});

await test("the Office manual says Font, Font size, colours and Line spacing are controls inside the menu (MN-3, S-M3)", () => {
  const office = manualText("office");
  assert.ok(manualText("pdf").includes("Picking any of them arms the tool with it at once and the menu stays open"), "the PDF manual");
  for (const needle of ["its comments open in a pane beside the page", "has its control right under it", "Font size is a stepper", "Text colour, Highlight and Cell colour a row of swatches", "One with choices (Font, Line spacing, Margins, Borders, Layout) opens them beside it"]) assert.ok(office.includes(needle), needle);
  // The other live links (LK-3): a photo into Documents or Presentations, a document's words onto a slide.
  for (const needle of ["Autora Photo linked into Documents", "puts the document's first paragraphs on a slide of their own", "are the source's too", "becomes a live card on it", "a double-click on it goes to the piece", "also offers Link B2:D9 to…", "follows its cells when rows or columns go in above them", "keeps its last table if the cells are deleted"]) assert.ok(windowsOverview().includes(needle), needle);
  assert.ok(office.includes("File also has Link B2:D9 to…"), "a part of a sheet links on its own");
});

await test("the manuals say a phone's document, sheet, deck and song have no bar, only the handle and the menu (DO-7)", () => {
  const all = [manualText("office"), manualText("studio")].join(" ");
  assert.ok(all.includes("a piece with no window around it (docs/PANACEA-SPEC.md), on a phone too"));
  assert.ok(all.includes("Page view, in File, goes back from the editor to the pictures"));
  assert.ok(all.includes("On a phone Music has no bar either"));
  assert.ok(!all.includes("keeps its bar"), "no manual says a phone keeps a bar");
  assert.ok(!all.includes("Maximise is called Full screen"));
});

await test("the Panacea manual says how the dock folds many pieces into one list", async () => {
  const m = manualText("panacea");
  assert.match(m, /more than four pieces their jump buttons fold into one Pieces button/);
  assert.match(m, /grouped by kind with a Find field/);
});

await test("a sent copy draws no line between windows (S-X14, LK-14)", () => {
  assert.ok(manualText("panacea").includes("is a one-time copy and draws no line"));
});

await test("the Panacea manual lists New's four groups (S-C3a, CV-8)", () => {
  const m = manualText("panacea");
  for (const g of ["Write (Document, Spreadsheet, Slides)", "Media (Image, Video, Music, Animation)", "Build (3D model, Game, App…)", "Think & data (Board, Flowchart, Table, Web page…)", "Rows and columns (Add a row below", "Enter goes down, Tab across"]) assert.ok(m.includes(g), g);
});

await test("the Panacea manual says how an animation is made, by the person and by Autora", () => {
  const m = manualText("panacea");
  for (const g of ["Your tool is panacea_animate", "A picture of yours…", "Walk, Run or Jump here, to the place that was pressed", "Space plays and stops", "At its own pace, Change to, Delete this move", "Export video (.webm, see-through", "format frames, `who` and `move`"]) assert.ok(m.includes(g), g);
});

await test("Video's side panels show only when asked for, and transitions, light and colour are the picked clip's (S-X2, S-M3)", () => {
  const o = manualText("video");
  for (const n of ["no side panels until asked for", "Properties opens the picked clip's properties at the right", "Adjustment a layer of light and colour over everything under it", "Into the next clip when one follows on", "Light and colour: Exposure, Contrast", "Delete, Properties, and with a keyframe picked"]) assert.ok(o.includes(n), n);
  for (const stale of ["the assets panel at the left, the preview, the properties at the right", "Properties on a phone)", "Effects, Transitions, Captions, Adjustment)", "Transitions and Adjustment are left out"]) assert.ok(!o.includes(stale), stale);
});

await test("Music's tracks and clips are renamed from the right-click menu, with no ⋯ menu or name bar of their own (S-M1, S-X2)", () => {
  const o = manualText("studio");
  for (const n of ["Rename, Duplicate track, Clear clips, Delete track)", "Instrument (the picked track's instrument as chips", "Clip (Split at the playhead, or Split in half when the playhead is not in the clip, Rename, Duplicate", "a drum part with hits has no Instrument", "for drums it is Step length", "no ⋯ beside a track, no bar over the piano roll", "the menu's File also has Save (and Ctrl+S)"]) assert.ok(o.includes(n), n);
  for (const stale of ["named in the piano roll's name field", "a track's menu (Duplicate", "the window's top bar (beside the song's name"]) assert.ok(!o.includes(stale), stale);
});

await test("the Panacea manual says Ctrl+D duplicates a piece and every menu writes its keys the same way (S-S1, S-S4)", () => {
  const o = manualText("panacea");
  assert.ok(o.includes("Duplicate Ctrl+D (a copy of the piece being worked on"));
  assert.ok(o.includes("Every piece's menu writes its keys the same way"));
  assert.ok(o.includes("⌘, ⇧ and ⌥ on a Mac"));
});

await test("Ctrl+S in 3D is the window's Save (S-S1, PC-10)", () => {
  assert.ok(manualText("cad").includes("Ctrl+S is the window's Save"));
});

await test("several picked pieces move together and share one menu (S-C5a, CV-13)", () => {
  const text = manualText("panacea");
  assert.ok(text.includes("one menu for all of them (Copy, Cut and Duplicate when they are all photos, tables and boards, then Tidy, Align by their left or top edges, and Close, asked once"));
});

await test("a sheet and a deck have no bar on a desktop; Rename and Close are in their menus (answers 9 and 10)", () => {
  const text = manualText("office");
  assert.ok(text.includes("no tool bar, no card and no status bar on any of them"));
  assert.ok(text.includes("New document (or spreadsheet, presentation), Close, Undo, Redo, History, Rename"), "Rename and Close are in File, in the one order");
});

await test("an editor that never comes up says the file did not open, with Reload", () => {
  assert.ok(manualText("office").includes("If the editor has not come up after twenty seconds, it says the file did not open, with Reload"));
});

await test("Follow is on until the person turns it off: a jump or a pick only makes it wait", () => {
  assert.ok(windowsOverview().includes("only the Follow switch stops it"));
});

await test("the phone is a piece: no bar or row of keys, its keys and Take control in its right-click menu", () => {
  const text = manualText("phone");
  for (const needle of ["no window bar and no row of keys", "Back, Home, Recents and Take control", "Phone group (Back, Home, Recents, Scroll down, Scroll up)",
    "With no phone connected the menu has only File"]) assert.ok(text.includes(needle), needle);
});

console.log(`\n${passed} passed`);
fs.rmSync(stateDir, { recursive: true, force: true });
process.exit(0);
