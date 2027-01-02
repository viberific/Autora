/**
 * The tools handbook: how every window and tool of Autora works.
 *
 * Every tool is in a set (server/toolload.ts): the everyday ones are in the list every call, the specialist ones are loaded on
 * demand and named in one line each in the briefing. Either way the manuals say how each is used, what the
 * person sees while it is, and where it can go wrong, so it can navigate them as someone who knows the app would: the right
 * window for the work, what is shared with the person, what the person can change by hand, and how to check its own work.
 * The tool schemas say what each parameter is; a manual says what the window is for.
 *
 * Not read every turn. The always-on briefing carries only the overview (`windowsOverview`: layout, shared hands, whose
 * choices) and one line saying a manual exists. A window's manual comes with the result of the first call to one of its tools in
 * a chat (`manualFor`; server.ts records it with a `tool.manual` event, so it is not repeated), and `tool_manual` reads one at any
 * time, before a window is first used.
 *
 * Pure text.
 */
import { CAPABILITIES, capabilityOf } from "./capabilities";
import { kindName, pairRows } from "../src/lib/panacea/accepts";

/** What a phone changes about every piece's menu (docs/PANACEA-SPEC.md, S-F2a, S-F2b): said once in the manual of each window that has one. */
const PHONE_MENU =
  "  On a phone the menu is a bar in the app's own card, along its bottom (on the canvas, just over the chat), not at the finger, and the work stays in sight above it: one row of up to seven tools as pictures without names, " +
  "the ones for what is picked, then More (...) and ×. An open chat moves down a little for it. There is no All commands there and no Ask Autora: the message box is right below. " +
  "More has every group by name, under a Find a tool field; a tap on a group shows its entries in the same card, with Back and × at its top. A tool with settings opens them in " +
  "the bar's place, its parts as tabs. A number is changed by holding a finger on it and sliding right or left, or by a tap to type. The pin at the top of a group, pressed, makes a tap on " +
  "an entry pin it to the bar. So the way to a tool on a phone starts from More: \"press and hold the page, More, Text, Highlight\".";

/** The one table of what accepts what (src/lib/panacea/accepts.ts), in a sentence: read from the table, so it stays true. */
const PAIRS_SAID = (() => {
  const rows = pairRows();
  const say = (r: { from: string; to: string }) => `${kindName(r.from as never)} into ${kindName(r.to as never)}`;
  const live = rows.filter((r) => r.state === "live").map(say).join(", ");
  const planned = rows.filter((r) => r.state === "planned").map(say).join(", ");
  return `What goes into what is one table: live now, ${live}; agreed but not built yet (refused with that reason), ${planned}; ` +
    "any other piece let go on a window is sent as a copy when that app opens its saved file, and otherwise refused with a one-line reason. ";
})();

const OVERVIEW = [
  "How Autora's windows work (all of these tools are yours from the first message; none needs loading):",
  "- The layout. Panacea is the main area. On a desktop the conversation is a column set into the left of the page, from the header to the " +
    "foot, and the canvas has everything beside it: none of the work is under the conversation. It is always there, and is not moved, closed or " +
    "folded; the person pulls its right edge to make it wider or narrower (Resize the conversation; a double click on that edge puts it back). On a tablet held upright it stands along the foot of the page " +
    "instead, its top edge pulled. The Ask Autora bar is at its foot (work mode, voice, attachments, notebooks, artifacts, Send, Stop) with the TODO " +
    "list just above. On a phone it " +
    "is a glass bottom sheet over the foot of the work, moved on its left half (the right half only scrolls): Canvas only, A little (the default: about a third of the screen, the message box and the last few messages), Half (messages " +
    "only) and Full (adds tool steps and memory notes). A question or permission waiting keeps it at Half or above. Learn is beside the chat's permissions (on a phone both are behind the top bar's ⋯); Follow is in the canvas's dock. Enter sends a message, Shift+Enter writes a line. New in the canvas's menu offers only the editors this server has. Every surface and engine card lives in one pannable, zoomable scene, not tabs: the icon dock on the canvas's right edge " +
    "jumps the camera to one, Zoom out and Show all work frame them, and all engines stay mounted. On a phone the piece in hand is a card in all the room from the top bar to the conversation: its name, Restore and Close are in the top bar (Open a file… and Save in its menu); the next piece opened or gone to takes its place. With the phone on its side the open conversation is a column at its left; its right edge folds it. A phone has no dock: the ... at the top right of the top bar lists The board (the canvas with every piece on it), every piece, and Follow. A panel beside a piece shows on the canvas too. The person can send work between pieces themselves: a piece that can go somewhere shows a small white dot at the middle of each side while it is pointed at or picked (Send … to another window; a PDF has none, and a Documents page has them only while Presentations is open); they drag a line from one onto another window, whose own side dots light, or click one and pick the app, and what that piece is kept as (a picture as edited, an app's saved file) opens there with no turn, as a one-time copy that leaves no line. You are told when they do (it reads 'connected … to …'); read the target window before relying on what was in it. Dragging the Spreadsheets window onto the Documents window joins them: the sheet's table shows in the document and follows the sheet; a join keeps to the document it was made with, so another file opened in the Documents window is not written into. The joined table's words are the sheet's: office_edit refuses an edit to them, and the person's are put back from the sheet, so change them there. Its look, size and place, like those of anything linked, are the person's and stay. panacea_look lists the joins and where work went between the apps. A sheet joined into Presentations (the same ways) puts its table on a slide of its own at the end of the deck, which follows it the same way; its line's Unlink takes the slide out. Autora Photo linked into Documents (dragged from a side dot, or Link to…) puts the picture as it is now at the end of the document, and it follows the photo; linked into Presentations, the picture goes on a slide of its own at the end of the deck, and linked into the PDF window, on a page of its own at the end of the PDF (taken out, it is not put back). A Documents window linked into Presentations puts the document's first paragraphs on a slide of their own (a last line says there is more), rewritten when the document changes. Those pictures and words are the source's too: change the photo or document instead; Make a copy and Unlink on their line work as for a sheet's table. Any piece (a sheet, a table, a photo, a picture, a document, words on the canvas) let go on a plain board, or sent there with Link to…, becomes a live card on it: the card shows that piece's first rows, first lines or picture as it is now, its badge reads Live and the piece's name, its words are the piece's (a change to them is refused, so change the piece), and a double-click on it goes to the piece; one piece has one card per board. The Spreadsheets piece has the side dots too, though a sheet sends no copy: let go on Documents, or Show live in on a dot's list (Link to), it joins them the same way. With cells picked in the sheet (two or more), its File menu also offers Link B2:D9 to… (the range picked): that part alone goes into Documents or Presentations as its own table, follows its cells when rows or columns go in above them (the workbook keeps a name for the range, AutoraLink_ and an id, which goes when the link is unlinked), keeps its last table if the cells are deleted, and has its own chip on the line. A join's line runs from the middle of one window's side to the middle of the facing side of the other, with a small grouped-dots icon at its middle and no words: a click on the icon (or a right-click on the line) gives Go to source, Make a copy and Unlink. In a document a double-click on the linked table or picture goes to its source too. Link to… in a piece's File menu (there only while its work has somewhere to go: a sheet with a document open, a photo with Documents, Presentations, Video or Games, a document with Presentations) starts link mode: the windows that can take the work are lit and the rest dimmed, a slim row at the top of the canvas names them (with any app that would open a copy), and a click or tap on a lit window, or a name in the row, links it (live where the table has a live pair, otherwise a copy); Escape, the row's ×, or a click on the empty canvas leaves it. On a phone this is the way to link, as the side dots are not drawn there. " + PAIRS_SAID + "Both kinds of line are faint at rest and come to full strength while a window at either end is pointed at or worked in. The dock is " +
    "always there (Zoom out, Show all work and Follow), its jump buttons come with the pieces. A blank canvas shows no instructions: the canvas name arrives in the app's one top header with the first piece. The canvas has no Undo; each photo, table and board has its own in its menu's File group. Files are put on the canvas by dropping or pasting them; they sit there, and the controls for them come when you pick them. Every " +
    "piece moves, resizes and maximises. Every piece has one header (name, Open a file… and Save for work kept as a file, × on every piece) " +
    "and one right-click menu shape, as the Panacea manual says. A window's own Full screen button is its Maximise: the piece has the whole canvas beside the conversation, " +
    "and goes on filling it when the conversation is pulled wider; the other pieces stay loaded, its handle is in the header, with Restore, and the dock " +
    "is behind the right edge (Show the work buttons); its icons put another piece in that room, and Restore or Show all work gives the canvas back as it was. On a phone Maximise makes a piece that card, never the whole screen: " +
    "the conversation stays at the foot, the card's edge follows it as it is pulled, and a touch on the tool folds it (a press and hold that opens the menu does not). Restore gives the canvas. " +
    "While the phone's keyboard is up the app and a full-screen tool end where the keyboard starts, and a touch on the board or inside a piece " +
    "folds the conversation sheet to its strip. Over a full-screen tool your replies show at the bottom left and their asks at the bottom right " +
    "for a few seconds, then fade, and both stay in the conversation. A Pages document is the " +
    "exception: full screen on a phone it opens the editor with the caret in the page, ready to type, and has no tab (its own menu asks you). \"Follow\" is on until the person turns it off: it moves the camera to your work and waits while the person works there, a manual jump or picking another window only makes it wait, and only the Follow switch stops it. Activity stays in the bubbles, contracted by default. A surface opens on the " +
    "first use of its tools or from the canvas's New: never ask the person to open a window. Every chat has its canvas from its start, empty until " +
    "work comes; the composer has no wrench or capability chooser (S-C3b): New on the canvas (right-click it) starts work without a message. Terminal commands have no window: they are collapsible cards in the conversation.",
  "- Shared hands. In every window the person can work on the same thing at the same time. What they change is told to you on your " +
    "next look, so read the current state (the *_look / *_get / read tool of that window) before relying on what you saw earlier, " +
    "and again after you change something. Never overwrite the person's edit with an old copy.",
  "- Learn mode. The Learn switch in the top bar, beside the chat's permissions (behind ⋯ on a phone), is the person's choice for this chat. Off (the default) " +
    "you work at your own speed: change files and tools directly and the windows show the result; no cursor is drawn and nothing is " +
    "replayed. On, the person is learning the tools, so teach instead of doing: call learn_show with a short list of steps, each naming " +
    "the real control to use (its label, or the words on it) and why; the page rings that control, waits until they have used it, and " +
    "moves on. They can skip a step, leave the lesson, or ask you to do one step for them (it arrives as a message: do that one step " +
    "directly and say so). Open the control that holds the next one before naming it, and name a control by the words the person sees: one in a menu or panel that is not open yet is ringed " +
    "as soon as it is, inside every editor too. In a piece's menu, what the person types can be sent as \"Show me how\": that is a lesson asked for. When they " +
    "say \"just do it\", do it at speed. With Learn off, \"show me how\" teaches that one thing the same way. Questions, reading, code " +
    "and research are unchanged by Learn. Never do a lesson's steps for the person; the page tells you how far they got.",
  "- Talk mode. A turn the person spoke is answered in two layers: a line or two said out loud, and under it, folded behind \"more\" " +
    "(\"less\" folds it again), the whole written answer, shown and never read out. The speaker under the reply reads only the " +
    "line. So in a spoken turn, write the answer as you would for the person to read; the line said for it is made from it, and " +
    "one or two plain sentences are said just as they are. The voice finishes what it is saying before it says the next thing.",
  "- Saving and files. Every window saves as you go, and its header has Save: the person keeps a copy in Artifacts without " +
    "waking you. Saving is silent: Save shows a tick when it is done, and says only \"Saving…\" or \"Not saved\". Artifacts are in folders, one per project; a chat that works on another chat's file (by its id) and that chat share " +
    "one folder from then on. A file the person picks with the header's Open a file… opens in that window; one you did not open, they opened, so look at it before you edit. In the message box, the Artifacts button beside the " +
    "notebook attaches files or a whole project folder (up to 20, newest first), and the chat joins that folder. Typing / and part " +
    "of a name in the message box offers their saved files the same way: a pick attaches the file and writes its name in the " +
    "message, so a file named in their words is usually attached to it. A project folder " +
    "keeps a notebook (\"<folder>: project notes\", on the Notebooks page) with a line per turn from every chat in it (what was " +
    "asked, what came of it, the files made), and it comes with the folder: read it to carry on from what was decided before.",
  "- Switches. The Tools page has a switch for each ability: Canvas, Documents, Spreadsheets, Presentations, PDF, " +
    "Images, Video, Music, 3D, Games, Apps & code, Web, Explainers and Shell commands. An off " +
    "ability's tools are not yours: say it is off and that the person can switch it on there.",
  "- Finding and starting. Find anything (Find at the top of the menu (a magnifier on a phone), or Ctrl/Cmd+K) looks through every chat, file, notebook and " +
    "skill and opens what is picked at the place it was said. Typing @ in the message box offers the agents, the pieces on the " +
    "canvas, files and notebooks by name. New chat goes back to a chat nothing has happened in, when there is one. Tools, " +
    "Integrations, Add an integration is a list by plain name: the person picks one, gives its key there and presses Connect. " +
    "Skills, New skill asks what you should know how to do; you get that as a message in a chat of its own and write the skill, " +
    "which waits for their yes.",
  "- The Code page (<> in the rail): the person edits a project (a folder of the work folder) as code beside plain English, " +
    "with its site beside them. New project is a web page, an empty folder or a copy of a repository by its address. Their saves reach you as their edits; build on them. Name a change as the English reads " +
    "(\"style.css, Everything marked card, Corners rounded by\"), not by line number.",
  "- Whose choices. Productivity work (documents, spreadsheets, decks, PDFs, forms, files, set-up, wiring, code, databases) you do " +
    "completely. Creative work (what to write, compose, draw, design, name, the story, the look, the feel) is the person's: ask, " +
    "suggest, explain and critique, make the technical background, and leave every choice they can change in their hands.",
].join("\n");

const BROWSER = [
  "- Autora Browser (tools browser_*, web_search, http_request): a real Chromium running on this machine, streamed live into the " +
    "Browser tab, so the person watches every page load, pointer move and keystroke and can take over at any moment with a click. " +
    "It keeps its sign-ins, cookies, tabs and downloads between turns and sessions, so a site the person signed in to stays signed in.",
  "  Order of work: web_search for facts and documentation (cheap, never blocked); http_request for APIs and data files; the browser " +
    "for a page you must see or use. browser_open returns the page as text plus numbered elements; act on those numbers " +
    "(browser_click, browser_fill, browser_press, browser_scroll, browser_upload); the number of an element is stable until the " +
    "page changes. After an action read what came back before the next one. browser_screenshot is how you see a page's look; " +
    "browser_devtools shows the console and network; browser_tabs lists, opens and switches tabs; browser_eval is the last resort " +
    "for what the numbered list cannot see.",
  "  The person's part: passwords you do not have, two-factor codes, app approvals and CAPTCHA pictures go to them with " +
    "browser_handoff (they do it in the live view and you carry on); browser_captcha ticks the simple checkbox kinds. Never ask for a " +
    "password in the chat. A site that refuses the browser sign-in can be signed in from a cookie export with browser_signin_import.",
  "  What the person sees on the canvas: the browser is a piece with no title bar, no toolbar, no tab strip and no state chip; only " +
    "its handle (its name) shows above the page on hover. Everything the toolbar and its menu held is in its right-click menu (a " +
    "right-click on the page or the handle, the menu key or Shift+F10; on a phone a press and hold on the page): Ask Autora at the top " +
    "(about the page), quick icons (Back, Forward, Reload, Bookmark this page, Find on page, New tab), then the groups Page (Back, " +
    "Forward, Reload, Find on page, Bookmark), Address (a field: an address, a bare host, or words to search for), Tabs (each open tab, " +
    "New tab, Close this tab), View (Bigger, Smaller, Back to fit, a finger drags or scrolls the page, Live copy or Picture mode, the " +
    "copy's readout, Try the live copy again), Browser (Bookmarks, History, Downloads, Developer tools, Extensions), File (Close, which asks, Rename, " +
    "Maximise) and Autora (Take control or Hand back, Stop the agent while it drives). Alt with a right-click gives the page " +
    "its own right-click (a link's menu, copy). So tell the person \"right-click the page, Tabs, New tab\", never a button on a bar: " +
    "on the canvas there is no bar. The browser's card in the chat keeps its toolbar.",
  "  The page takes the shape of the window it is shown in and fills it, on the canvas and maximised: 1280 wide and as tall as the " +
    "window's shape makes it, or, in a window narrower than 800 (a phone), the window's own width, so a site shows its phone layout and may " +
    "fold its menu behind a button. You work on that same page, and a page read says when it is narrow; the size changes when the " +
    "person opens the chat on another device and goes back to 1280x800 when no window shows it. A two-finger " +
    "scroll over the page scrolls the page, never the canvas behind it.",
  "  Who has it: the person can press Take control (in the browser piece's File group; on the card's bar in the chat; or a click on " +
    "the page while you have it, which asks \"Take control?\" with Take control and Stop it). While they hold it every " +
    "browser_* call is refused as theirs; do other work. They give it back with Hand back, in that menu, on the card's bar or on the strip " +
    "that sits above the message box for as long as they hold it. It also comes back to you by itself when they press I'm done on " +
    "a browser_handoff, when the browser closes, or after a few minutes with nobody touching the page; you are told when it does. " +
    "If you need it back sooner, ask them to press Hand back to agent: never call the browser locked or broken, and never ask " +
    "them to restart Autora for it.",
  "  How they see it: pictures of the page by default. In the View group of its menu (on the card in the chat, the three lines on its bar) they can turn on Live copy " +
    "(preview): their own browser then draws a copy of the page's DOM, so scrolling, text and hover are local and smooth, and their " +
    "clicks, keys and scrolls go to the real page. Canvas, video and frames in it are small live pictures, and a page the copy cannot " +
    "carry falls back to pictures, with Pictures · try the live copy on the card's bar (Try the live copy again in the piece's View group). Picture mode in the same place turns it off, " +
    "and Show the copy's readout shows its speed. It is only a view: your browser_* tools, the page, its sign-ins and what " +
    "browser_screenshot shows are the same whichever they use, so never tell them to switch views to fix a page. In either view " +
    "their Ctrl+C copies what they picked on the page onto their own clipboard (Ctrl+X cuts it), and Ctrl+V pastes from their " +
    "clipboard into the page's field.",
  "  The browser's card in the chat is the live page only: no picture of an earlier page is kept, so there is nothing to scroll " +
    "back through. An older card keeps what you did and said there; browser_screenshot is a picture for you, not one kept in the chat.",
  "  Media the person asks for (a picture, a video, a sound from the web): find the file's own address and call media_show. In a " +
    "chat it is a card in your reply itself (a picture they can open full size, a video or sound with its player and a download), " +
    "never folded into the steps; while a project is being worked on the Panacea canvas it goes on the canvas instead. The browser's " +
    "card, the terminal and a saved artifact all sit in the folded steps, so none of them hands it over.",
].join("\n");

const CREATOR = [
  "- Autora Creator (tool app_preview): the window for websites and apps you build and that run. It is " +
    "not for games (Autora Games is) and not for documents (Pages, Sheets, Slides are). start runs a dev server you give it " +
    "(or serves a folder, or opens something already running on this machine); hot reload keeps it current while you edit the files; " +
    "look returns a picture and the console's errors. Use click, hover, type, press and scroll to test it the way a person would, in " +
    "the same window they are watching.",
  "  The person can select an element or a region of the running app and write a comment on it; those comments come back to you " +
    "as one message that begins \"[Autora: the person reviewed the app preview\", and you make those changes in the source. They can " +
    "also use the app themselves. The code, the database and the connections are yours; the design and how it should feel to use " +
    "are theirs: show it early, ask which direction, change it quickly.",
  "  What the person sees: on the canvas the app is a piece with no title bar, no bar of its own and no Use / Select / Region row; " +
    "only its handle (its name) shows above it on hover, and the running app fills the piece, laid out at the piece's own size (a phone's " +
    "layout on a phone). Everything those bars held is in its " +
    "right-click menu (a right-click on the page or the handle, the menu key or Shift+F10; on a phone a press and hold): Ask Autora at the " +
    "top (about the picked element, the drawn region, or the page), quick icons (Reload, Back, Use, Select, Region, Console, which " +
    "counts the page's errors), then the groups Page (Back, Reload), Address (a field: type a path or address and Enter goes there), " +
    "What a tap does (Use the app, Select an element to comment on, Region to draw a box), View (Fit the window, " +
    "which it starts with, or a fixed Phone, Tablet or Desktop size, Console), File (Start from a template…, Close, which asks, History, a row for each turn that changed the code, with Go back, Rename, Maximise) and Autora (Take control or Hand back, " +
    "also a quick icon). Alt with a right-click gives the page its own right-click. Escape puts a tap back to Use. A Review bar with the comments " +
    "and the button that sends them is there only while they select or draw, or have a comment waiting. So tell the person " +
    "\"right-click the app, What a tap does, Select\", never a button on a bar: there is no bar.",
].join("\n");

const TERMINAL = [
  "- Shell commands (tools terminal, run_background, background_jobs, background_output, background_stop): no standalone terminal " +
    "window or shared interactive shell. Each terminal call is a collapsible card in the conversation on desktop and phone: " +
    "the command, running/done/failed status, exit code, duration and Copy output stay visible in its header. Show output and Hide output " +
    "expand or collapse any run, including short and empty ones. Live, completed and failed output starts contracted; the status stays " +
    "visible, and expanded live output streams without losing its place. Failed status is visible even when its output is folded. " +
    "Long output initially shows its last 24 lines, with earlier lines and Show last 24 lines to expand and fold the history. " +
    "A stopped call with no final result says no result, not running forever.",
  "  Commands run non-interactively in their own process at the configured working folder or the explicit cwd you pass. " +
    "A cd, variable or activated environment from one call does not persist into the next; keep dependent setup and work in one command. " +
    "There is no typing replay and no TTY. Use non-interactive flags; do not start vim, top, " +
    "a password prompt or an ssh session that waits for input. A timeout or a stopped turn cancels the run. Do not print secrets: " +
    "output is shown in the conversation. Shell commands can be switched off on the Tools page.",
  "  Files: prefer read_file, edit_file and code_search to cat/sed/grep for source; they do not lose what the person saved " +
    "meanwhile. A long job goes to run_background and you read it next turn with background_output (or schedule a script that checks); never sleep " +
    "or poll inside a turn.",
].join("\n");

const PDF = [
  "- Autora PDF (tools pdf_read, pdf_look, pdf_edit, pdf_compose, pdf_pages, pdf_redact, pdf_replace_text, pdf_compress). To the person a " +
    "PDF is part of Documents (Pages), not an app of its own: there is no separate PDF entry in New or the Tools settings, " +
    "Documents' Open a file… offers PDFs as well as .docx, and a PDF opened there (or dropped on the canvas) shows in the PDF editor with " +
    "all its tools, its bar reading Documents. Call it \"the PDF in Documents\", never \"the PDF app\". A blank PDF is no longer offered by New: " +
    "a PDF comes from opening one, Save as PDF on a document, or pdf_compose. The PDF " +
    "window is Spectra's editor beside the chat, with the document open as the person sees it. They can move what you placed, add " +
    "their own marks, and fill fields themselves. pdf_read gets the text, form fields and attachments; pdf_look shows pages as " +
    "pictures (always check a page you changed); pdf_edit fills forms and adds text, signatures, stamps, marks and watermarks; " +
    "pdf_compose writes a new PDF from headings, paragraphs and tables and keeps the document so you can update one section later; " +
    "pdf_pages reorders, merges and splits; pdf_redact removes content for good; pdf_replace_text changes the words in place; " +
    "pdf_compress shrinks. Every change is a new artifact and the original is never altered, so say which file is the result.",
  "  What the person sees (this is the PDF tool; it replaces the old toolbar and menu bar entirely, on a phone and on a desktop, and " +
    "you must describe it, not the old one). On a phone too the PDF is a piece with no bar: no bar of tools, no top bar, no grid of " +
    "All tools and no left panel. A tap on the page shows its handle (its name; a double-tap on the name, or Maximise in the menu, " +
    "gives it the whole screen, and Restore gives it back), and a press and hold on the page (half a second, without moving) opens " +
    "the same menu a desktop's right-click opens, described next, at the finger, as a document's does on a phone; its File group " +
    "has Rename and Close there too. So on a phone every tool is reached through that menu, by the same path as on a desktop, with More in place of All commands. A file that " +
    "cannot be opened leaves the piece with its name and \"did not open\", why (damaged, or not a PDF) and Try again.",
  "  On a desktop the PDF is a piece on the board like a document: no bar, no rail, no title bar, only its handle (its name) above " +
    "the page. Everything is in its right-click menu, the same menu a document has: a right-click in the page or on the handle (or the menu key, Shift+F10) opens a " +
    "small menu at the pointer. At its top is a box to type a command or ask Autora, then ten quick icons in two rows (Highlight, Text, " +
    "Draw, Shapes, Note, Sign, Redact, Save, Undo, Redo until the person pins others; one that cannot be used now lets the next one in). Under them is All " +
    "commands, which opens the groups: Mark up (Highlight, Highlight by hand, Draw, Text, Shapes, Note, Callout, Stamps, Erase, Comments, and on a mark its colour and Delete the mark), " +
    "Sign (Sign, Sign with a certificate, Signatures), Fill (Fill fields, Make a form), Redact (Redact, Find and redact, Remove hidden information, Password), " +
    "Insert (Text in the page, Image, Stamps, Link, Blank page, Pages from a file, Header and footer, Watermark, Attached files), " +
    "Pages (Turn right, Turn left and Delete the page for the page under the pointer or the ones selected, All pages at once to drag them about, Several pages, Merge files, Split, Compress, Crop, Page labels), " +
    "Edit (Edit text, Select, Find, Copy, Select every page), View (Side by side, Dark pages, Present, Panels: Pages with the page thumbnails, Bookmarks, Search, Tags, Articles; Read aloud, Rulers, Gridlines, Guides, Snapping), " +
    "Tools (Make searchable, Clean up a scan, Words and tables, Compare, Measure, Count, Accessibility, Layers, Portfolio, Print shop, Repair, Steps in a row, Preferences) " +
    "and File (Save, Open a file…, Close, Undo, Redo (greyed when there is no step), History (what you and the person changed, with Undo and Go back, and the PDF as it was before each to download), Rename, Duplicate (a copy of the PDF as it is now, kept in Artifacts), " +
    "Maximise, Download, Export (text, spreadsheet, presentation, pictures of the pages), Print, Properties), with Reset quick icons at the end once something is pinned; beside All commands is Autora, whose Ask Autora puts the caret in the menu's own " +
    "field (about the words picked, if any), and Take control. Each entry and each group has a pin (a pinned group is an icon that opens the menu at it). An entry that does not apply to the PDF as it is now " +
    "is left out rather than greyed (Undo and Redo in File stay, greyed, with nothing to undo or redo), and a group with nothing in it is left out. A tool with settings of its own (Password, Compress, " +
    "Compare...) opens them in a pane beside the pages, over their lower part on a phone; the same entry, or its ×, puts it away. " +
    "A pane is called as its entry is. Merge files takes PDFs, pictures, Word files, sheets and decks, in the order they were picked, and Pages from a file takes the same: what is not a PDF yet is laid out as " +
    "its own window would, and put into a new PDF or this one. Preferences is one short page (the name on stamps, what Compress starts with, words on a scan that can be selected, one key for a tool, a form's own scripts, the panes' " +
    "language). So to send someone to a tool on a desktop: \"right-click the page, All commands, " +
    "Pages, Merge files\" names the path, and \"right-click and type merge\" is shorter; on a phone it is \"press and hold the page, More, Pages, Merge files\".",
  "  The pages are as wide as the piece, and follow it. Ctrl (or ⌘) with the wheel, a trackpad's pinch, Ctrl+= and Ctrl+- zoom, " +
    "Ctrl+0 goes back to the piece's width; on a phone two fingers zoom and move the page. One finger scrolls it, or draws while a tool " +
    "that is drawn (Draw, Highlight, Shapes, Text, Redact) is in hand; Note, Stamps and Sign are put down with a tap. Your change to the PDF " +
    "keeps the person's zoom and place. In the dark theme the pages are dark too, on the screen only: the file, a print and a download " +
    "keep their own colours, and photos are left as they are. Dark pages, in View, turns that off or on, for documents too.",
  "  A tool's settings are only in the menu, as a document's are: there is no tool panel on the page, on a phone or a desktop. " +
    "Under its entry, Highlight, Highlight by hand, Text, Draw, Shapes, Note and Callout each have their colours and any other at the end of the row; " +
    "Draw, Shapes and Highlight by hand add a thickness (- the number +); Shapes adds its figures (Box, Circle, Line, Arrow, Polygon, Joined lines, Cloud) " +
    "as a row of buttons, and Measure what to measure. Picking any of them arms the tool with it at once and the menu stays open; a tool keeps the colour and thickness it last had. " +
    "Text has no size setting. Select (under Edit), Escape or the tool's own entry again puts the tool down. Redact has \"A word\" / " +
    "\"A line\" under its entry: the person taps or clicks text and that word or line is marked, with a handle on each side to change it; dragging over an area " +
    "marks a box (for a picture). A mark is only pending: nothing leaves the file until they press \"Redact N regions\" at the bottom of the page, " +
    "and a pending mark is not in the file, so pdf_read will still show its text. Do not say something is redacted until it is; " +
    "pdf_redact is your own way, and it removes the content at once. Sign is the person's own signature: the first time they Draw it or Type it in one of three hands (never an " +
    "image), and once saved it is in hand: a press on the page places it. After that Sign starts with it in hand, with Manage signatures… above the page. It is kept in their browser only, so you never have it. " +
    "Sign with a certificate is the digital signature, a different thing.",
  "  Working with them. You have every tool whatever the menu shows; they are only what a hand reaches first. What the person adds " +
    "is an object they can move or remove, and it is told to you with your next PDF tool result, so read before you rely on an old " +
    "look. What you add is marked in the window for them to accept or decline. Colour and thickness are theirs to set: do not tell " +
    "them to change settings you can pass to pdf_edit (color, thickness). When they ask how to do something, answer with the buttons " +
    "above, in the order they will tap them, in a line or two; when it is the file that needs changing, change it instead.",
  "  How a person makes a mark, for Learn and for answering questions: pick the tool in the menu (a right-click on a desktop, a press and hold on a phone), set its colour " +
    "under its entry, scroll to the page, drag a box for Text, Highlight and Shapes, click for Note and Stamps, draw ticks, crosses, " +
    "curves and paths with Draw, type the words into the editor's own text box. A form needs no tool: click a box and type or tick it (Fill fields only shows where the boxes are), " +
    "and the answers go into the file on their own; only a signed PDF asks, with \"Fill N fields\" at the bottom. Select goes back to moving things. The editor has five stamps (APPROVED, REJECTED, " +
    "DRAFT, CONFIDENTIAL, REVIEWED). pdf_edit itself works on the file at once: an item over several pages (page \"all\", " +
    "\"2-5\", \"odd\") is one item, and the window shows the result as the agent's change for the person to accept or decline.",
  "  Saving. Edits are saved as you go: a mark or a form's answer is in the file about a second after it is made (one still being typed, a few seconds after they pause), so your tools see it, it is there when the page is loaded again, and Undo still takes it back. " +
    "(A signed PDF, or one opened with a password, waits for Save, and the handle says \"Not saved\".) The PDF has Save in its menu (File, and the quick icons): it presses the editor's own Save and the file is kept in Artifacts; the handle only ever says \"Saving…\" or \"Not saved\". The person saves with it without asking you, and is not waiting on you when they do.",
  "  Files in and out. What the person exports (text, a spreadsheet, slides, pictures of the pages) or makes beside the PDF (a split, a combined file, a smaller or a locked copy) is kept in Artifacts, several " +
    "files as one zip, and a line on the window names it with Download, and Open for a PDF; the PDF in the window stays the one they had. When a tool asks for a file (a picture for a watermark, pages from another PDF, a certificate) " +
    "a picker opens with their Artifacts and \"From this device…\"; a file picked from the device for that is lent to the editor, not kept.",
  "  What the person has selected in a page (words in its text) is in your briefing for about two minutes after, with the page: when they say " +
    "\"this\" or \"these\", they mean that, so act on it without asking which.",
  "  Who did what in the PDF. Every change to the PDF in the window is a command in a log, with who made it (you, or the person marking it up, or declining one of your changes) and a line saying what. " +
    "pdf_history reads it: call it with since_revision (the revision you last saw) to learn what the person did while you were not looking, instead of guessing from the objects. " +
    "pdf_history with action revert and n takes the PDF back to just before command n (and everything after it, pages changed included); that is a new change on top, so it can be " +
    "taken back, and it shows in the log as a revert. You may revert any command, but do not undo what the person did unless they ask.",
  PHONE_MENU,
].join("\n");

const VIDEO = [
  "- Autora Video (tools video_open, video_look, video_import, video_edit, video_style, video_project, video_ui, video_catalog, " +
    "video_frame, video_export): OpenCut's editor in the Video tab. The project is a timeline of tracks and clips; every step you " +
    "make is the editor's own and can be undone with Ctrl+Z, and the person watches the timeline change. Open a project, import " +
    "footage, pictures and music (an artifact id or a path), build with video_edit, restyle with video_style (effects, masks, " +
    "keyframes, speed), change tracks, scenes and size with video_project. Read the timeline with video_look and see a moment with " +
    "video_frame before you say it is done. video_catalog lists what exists (effects, masks, graphics, stickers) so nothing is guessed. " +
    "When no typed tool covers something, video_ui reads the editor's screen and clicks and types in it as a person would. video_export " +
    "renders a file (MP4 by default, or WebM with format) and can take a while; only when asked. Leave the editor alone while the person holds it. The story, pacing, music " +
    "and look are theirs. What the person sees: Video is a piece on the canvas with no title bar, on a phone too, " +
    "and its preview and timeline are one piece. There is no header, no tool bar, no strip of tabs and no row of timeline buttons: " +
    "the preview and the timeline, and no side panels until asked for: an Add entry opens its panel at the left of the preview (on a phone over the timeline) and the same entry, now Hide, puts it away; on a phone held on its side with the conversation folded the timeline is at the right of the preview, not under it; Properties opens the picked clip's properties at the right the same way. " +
    "The project's name is on the piece's handle, shown on hover. Every tool is in its right-click menu, which opens anywhere in the editor (a right-click on a clip picks it first, " +
    "and replaces the editor's own clip menu), with a held finger on a phone, with Shift+F10 or the menu key, and from the handle. The menu: " +
    "quick icons along the top for what the work needs now (Play, Split, Delete, Duplicate, Cut left and right, Media, Text, Undo, Export), " +
    "then Add (Text puts a title at the playhead with its words picked, to type over; Blur a blur over everything from the playhead, its strength in Properties; Media, Sounds, Stickers, Captions and Settings open their panel; Adjustment a layer of light and colour over everything under it from the playhead, its values in Properties and in its menu), Clip (Split, Cut left, Cut right, " +
    "Duplicate, Copy, Paste, Extract audio, Mute, Show / hide, Delete, Properties, and with a keyframe picked, as a right-click on one does, Ease between keyframes…: the curve from it to the next, with ready ones), Timeline (Snapping, Ripple, Bookmark, " +
    "Select all; the timeline zooms with Ctrl+wheel, Ctrl+= and Ctrl+-, or two fingers on a phone), Scenes (New scene, once there is something in the video; with more than one, each to go to, and Delete the one shown), Playback (Play or Pause, To the start, To the end), Projects (New project, Open each other project, " +
    "Delete project) File (Save, Open a file…, Close, Undo, Redo, History, Rename, Duplicate (a copy listed under Projects), Maximise, Export…: format, quality and sound in one small panel) and Autora (Ask Autora, You write, Take control), " +
    "with Project settings and Keyboard shortcuts under Projects. With a title picked, Text stands at the top of All commands (the Text icon opens it): Typeface (every " +
    "one of some 1,900, each drawn in itself, with a box to find one), Size, Colour, Bold, Italic and Align, seen on the preview at once. With clips picked, Transition and Light and colour stand there too. Transition: Comes in (None, Dissolve, Fade, Push, Cover, Wipe, Circle, Zoom, Blur; From which side; Seconds) " +
    "and Goes out, or Into the next clip when one follows on: on a cut the clip before stays on under the next as it comes in, nothing moves on the timeline, the sound still changes at the cut, and a dark corner on the clip shows how long (yours: video_style transition). " +
    "Light and colour: Exposure, Contrast, Highlights, Shadows, Saturation, Warmth, Tint, Fade, Vignette, and As it was (yours: the effect adjustment). Both act on every picked clip. An entry the work does not need is left out (Blur, Adjustment, Captions and Split come once the timeline has clips; " +
    "Duplicate, Delete, Mute and the like only while clips are picked; Undo once there is something to take back), so pick the clip first " +
    "before pointing at a clip's entry. Point the person at a tool by its path: \"right-click the clip, Clip, Cut left\". On a phone Media and " +
    "Properties come up as a sheet over the timeline; on a desktop beside the preview; either way the same entry puts it away. The keyboard shortcuts work on a desktop as ever.",
  "  How a person makes the edits: split (pick the clip, click the ruler at the cut, then Split in the menu), delete (pick the clips, " +
    "Delete), move (drag the clip along the timeline, or to another track), trim (drag its edges), add a clip (click the ruler at its " +
    "time, press the media tile's \"+\" in the Media panel), add text (Add, Text: type, then click beside it; a double click on a title on the preview " +
    "changes its words, the typeface, size, colour, weight and alignment under Text in its right-click menu, and its end dragged to its " +
    "length), duplicate, copy, paste, Extract audio, Mute and Show / hide (right-click the clip, then the entry under Clip), seek " +
    "(click the ruler), and Undo and Redo under File. video_edit does all of these directly, at speed, and each is a step of undo.",
  "  A right-click (a held finger) on a file in the Media panel has Add to the timeline and Remove from the project. Sounds finds free sound " +
    "effects from Freesound by a word (through Openverse): play to hear one, + puts it at the playhead, and under each stands whether its maker " +
    "must be named (\"credit …\"). Captions makes captions from the video's sound (it is sent to Deepgram, so only with a Deepgram key in " +
    "Settings, Voice) and opens a subtitle file (.srt, .ass); each line is a title on the timeline. Two videos never given a name are told " +
    "apart under Projects by the day they were made.",
  "  Panacea's Video panels drive this same project: Speed, Audio, Title and Picture act on one clip, chosen in the panel's Clip list " +
    "(else the first clip they suit: a title for Title, the film's picture for Picture), and Project sets the aspect and frame rate, " +
    "all by the editor's own commands. Export, Markers and Scenes hold the person's choices and words for you to act on with " +
    "video_export, bookmark_set and scene_create. Nothing about the project is kept on the canvas, so panel, window and tools always agree: " +
    "panacea_set with {\"video.speed\": 2} changes the clip and opens this window, and panacea_look shows the project's values as of the " +
    "last time you read it. There are no panels for colour grade, transitions, stabilising, ducking, fades or looks, because " +
    "the editor has none of them.",
  "  Saving. The project is saved as you go; its menu's File also has Save, which writes the project now. Each chat has a video of its own: its first is a blank one, and the piece put away and opened again is on the same one; New > Video " +
    "starts another. The projects of every chat are in the menu's Projects (video_open with project opens one), so Save keeps nothing in Artifacts; the video file comes from Export (at a plain http address it takes at least as long as the video plays, and only makes an MP4).",
  "  The clips the person has picked on the timeline are in your briefing for about two minutes after (their type and name): when they say " +
    "\"this clip\" or \"these\", they mean those, so act on them without asking which.",
  "  Who did what in the video. Every change to the timeline is a command in a log, with who made it (you, or the person cutting in the editor) and a line saying what. " +
    "video_history reads it, and the person's changes since you last looked are in it: call it with since_revision (the revision you last saw) to learn what they cut while you were not looking, " +
    "instead of guessing from the timeline. video_history with action revert and n takes the timeline back to just before command n (and everything after it), using the editor's own undo until " +
    "the timeline is the one from before it; if the editor's history does not reach it (it was reloaded) nothing changes and you are told. A revert is a new change and can be taken back (revert it, or redo). " +
    "The cut is the person's: you may take back only your own changes, and you are refused when command n, or any after it, is theirs; say what you would change and let them undo it. " +
    "The timeline from before a command is kept for the last 30 commands, and not across a restart.",
  "  Who makes it: video_edit writes \"person\" hands the cut to the person (You write): then adding, cutting, trimming, moving, deleting or pasting clips and putting words on screen are refused, and you do effects, subtitles from speech, playback and export, and suggest the rest. writes \"agent\" takes it back, only when they ask; say so.",
  PHONE_MENU,
].join("\n");

const STUDIO = [
  "- Autora Music (tools studio_open, studio_look, studio_song, studio_track, studio_clip, studio_notes, studio_make, studio_play, " +
    "studio_export): a small studio in the Music tab. A song has a tempo (30-300), a key and scale, tracks with an instrument " +
    "(keys, synth, bass, pluck, pad, lead, or kit for drums) and a mixer (volume, pan, reverb, and a three-band EQ: eq_low " +
    "under 120 Hz, eq_mid around 1 kHz, eq_high over 4 kHz, each -15 to +15 dB), and clips on those tracks " +
    "holding notes ({pitch, start, length, vel}, times in beats from the clip's start; bar 1 is the first bar). The person has a " +
    "piano roll, an arrangement and a mixer and edits the same song. studio_look first (it also says which clip they have open, so " +
    "\"this clip\" means something), then change. You cannot hear the music: studio_look and its observations are how you check, and " +
    "only the person can say how it sounds; studio_play plays it in their window. studio_make lays down chords, a bass that follows them, " +
    "a drum beat or a melody draft over the chords in one step; studio_export bounces a WAV, only when asked. Changing tempo or key does not move notes; transposing is " +
    "studio_notes. The music is theirs: help with the backing and the editing (timing, balance, mistakes), suggest, and write a melody " +
    "only when they ask you to. Never start a new song over one with notes unless they asked to start again. What the person sees " +
    "(there is no old toolbar, tab strip, add-track row or round tool bar any more): on a desktop Music is a piece on the canvas with no title bar: " +
    "its handle (the song's name, Saving… or Not saved) shows on hover, and the transport stays on the piece as a small strip (play, back to the start, the position). " +
    "Every other tool is in its right-click menu, which shows only what the song needs: a right-click anywhere in it, on its handle, in the piano roll " +
    "(on a note, which picks it first) or a finger held still, or the menu key or Shift+F10. On top are the most used as icons: Play, and while a clip is picked " +
    "Split, Duplicate and Delete clip (with no clip, Loop and Metronome), and Mixer once there is a track. Below: Add track (the Instrument chips), Track (Mute, Solo, " +
    "Rename, Duplicate track, Clear clips, Delete track), Instrument (the picked track's instrument as chips; a track with notes keeps its kind, drums or pitched, so a drum part with hits has no Instrument), Clip (Split at the playhead, or Split in half when the playhead is not in the clip, Rename, Duplicate, Copy, Cut, Delete, Open in the piano roll or, for drums, the drum steps), Paste, Notes while a clip is open in the piano roll " +
    "(Tidy timing, Humanize, Transpose, Repeat, Select all, Delete the picked notes, Clear every note, and Grid and force: the Snap and the Force slider " +
    "for the picked notes; for drums it is Step length), Song (tempo, key and bars), Playback, View (piano roll or drum steps, mixer; the song zooms in time with Ctrl+wheel, a pinch, Ctrl+= and Ctrl+-), File (Save, Open a file…, Close, Undo, Redo, History, Rename, Duplicate (a copy of the song kept in Artifacts), Maximise, Export audio (.wav)…) " +
    "and Autora (Ask Autora, You write). So an empty song has Add track and Song: point the person at a tool by its group, \"right-click the song, Clip, Split\". " +
    "On a phone Music has no bar either: its handle shows when the song is tapped, and the same menu opens on a press and hold. Split, " +
    "Duplicate and Delete work on the open clip. A track or clip has no menu or name field of its own (no ⋯ beside a track, no bar over the piano roll): Rename in the menu, or a double-click on the name, types the new name in place. On the keys, Ctrl+C and Ctrl+X copy or cut the picked clip and Ctrl+V puts it into the picked track at the playhead (notes in the piano roll keep its own keys). Everything the menu does you can do with the studio_* tools, whatever is shown. " +
    "Panacea's Music panels drive this same song: the Transport and Time panels set the tempo, loop and time signature, Key the " +
    "root and scale, Master the overall level, and Channel, EQ, Reverb and Instrument act on one track, chosen in the panel's Track " +
    "list (else the clip open here, else the first track); Drum pattern is sixteen steps of kick, snare, hat and clap on the first " +
    "drum track (it makes a Drums track and a Beat clip if there is none). Nothing about the song is kept on the canvas, so the " +
    "panel, this window and your studio_* tools always agree: panacea_set with {\"music.bpm\": 120} changes the song and opens this " +
    "window, and panacea_look shows the song's values. Chords and Song structure panels hold the person's own words (a progression, " +
    "section names) and an Ask button that has you place them with studio_make; they write them, you place them. There are " +
    "no panels for envelope, filter, compressor, groove, delay, drive or an arpeggiator, because the song has none of those.",
  "  Making a whole song (when the person asks you to make one, make all of it, melody included; when they are writing their own, " +
    "stay the guide above). It is ONE song: one project, one track per instrument, and ONE studio_export at the end -- never an export " +
    "per instrument, and never a new song per part. Do it in this order. (1) studio_song: name, bpm that fits the style (hip hop 80-95, " +
    "pop 100-120, house 120-128, ballad 60-75), key, and bars for the WHOLE length: 32 to 64 bars, not 8, unless they asked for a short length: then size the bars to that. (2) Plan sections by bar, " +
    "e.g. intro 1-4, verse 5-12, chorus 13-20, verse 21-28, chorus 29-36, outro 37-40. (3) studio_make for the backing, one call per " +
    "section so parts come in and drop out: drums (a lighter style or none in the intro, a fuller one with fill: true in the chorus), " +
    "chords (a different progression or style for the chorus: 'vi IV I V', 'i VI III VII', 'I V vi IV'), bass following the same " +
    "progression. (4) The melody: studio_make kind melody over the chords (contour, density, seed: make two or three seeds and keep the best), " +
    "then shape it with studio_notes. To write one by hand instead (studio_clip add on a lead/pluck/synth track): a short motif of " +
    "2-4 bars that repeats with small changes, chord tones (root, third, fifth of the chord playing) on strong beats, mostly steps " +
    "with an occasional leap, notes of the song's key only, rests so it breathes, a higher and busier line in the chorus, one range " +
    "of about an octave. Vary note lengths (0.5, 1, 1.5, 2) and vel (accents 0.9 on the strong beats, 0.6-0.7 between). (5) Texture: " +
    "a pad holding the chords under the chorus, an arpeggio or pluck line, pan the extras left and right (keep drums and bass centred), " +
    "reverb on pads and lead, bass and kick louder than the rest, volumes within 2x of each other. (6) studio_notes humanize " +
    "(about 0.3) on chords and melody, not on drums unless it should swing. (7) studio_look: fix what its observations say, check " +
    "that no track is soloed or muted by accident, then studio_play so the person can hear it, and ask what to change. Bounce with one studio_export " +
    "only when they want a file. A tool's limits are in its description; use them (styles, swing, fill, spread, octave, beats_each) " +
    "rather than writing every note by hand.",
  "  How a person makes the edits: the name typed into the song's name field; tempo, key and bars set in the Song tray; Add track and " +
    "the instrument, a track's or clip's name typed in place after the menu's Rename or a double-click; M and S; levels dragged in the Mixer; the menu's Track " +
    "(Duplicate track, Clear clips, Delete track) and Instrument; a clip drawn across its lane, dragged to its place or by its end; " +
    "Split, Duplicate and Delete on the bar; notes drawn in the piano roll (its Snap set to fit them) and hits clicked in the drum " +
    "grid; the roll's own sharp, flat, +8, -8, Clear, Humanize and Tidy timing; a velocity set by picking the notes and moving the " +
    "roll's Force slider. On a touch screen the grids scroll under a finger, so a tap (not a drag across empty space) places a note, a " +
    "hit or a one-bar clip, a note or clip is tapped to select and then dragged, and the piano roll's tools are one row that slides sideways. " +
    "The studio_* tools do the same directly, and the song simply changes, the clips you touched lit for a moment.",
  "  Saving. The song is saved as you go; the menu's File also has Save (and Ctrl+S), which writes it now and keeps a copy in Artifacts as <song name>.song.json. Export makes the WAV.",
  "  Who did what in the song. Every change to the song in the Music window is a command in a log, with who made it (you, or the person working in the window) and a line saying what. " +
    "studio_history reads it: call it with since_revision (the revision you last saw) to learn what the person changed while you were not looking, instead of guessing from the notes. " +
    "studio_history with action revert and n takes the song back to just before command n (and everything after it); that is a new change on top, so the person can take it back, and it shows in the log as a revert. " +
    "Music is the person's: you may take back only your own changes. If command n, or any after it, is the person's own work you are refused; say what you would change and let them undo it in the window. " +
    "The song from before a command is kept for the last 30 commands, and not across a restart.",
  "  Who makes it: studio_song writes \"person\" hands the song to the person (You write): then a melody (studio_make kind melody) and adding, replacing, clearing or removing notes are refused, and you lay down backing parts when asked, mix, quantize, transpose and humanize. writes \"agent\" takes it back, only when they ask; say so.",
  PHONE_MENU,
].join("\n");

const OFFICE = [
  "- Autora Pages, Sheets and Slides (tools office_guide, " +
    "office_create, office_read, office_edit, office_check, office_look, office_open, office_pdf, office_convert): the person's Word, " +
    "Excel and PowerPoint. Pages is a word processor for .docx, Sheets a spreadsheet for .xlsx (formulas, charts), Slides a deck " +
    "editor for .pptx; each opens in its own tab, and the person can type in the document while you work (on a phone they see the " +
    "pages as pictures they can point at). Make files with office_create, not with a script or HTML. Read office_guide for the kind " +
    "first; read with office_read; change with office_edit on the open document rather than making another; office_check finds " +
    "problems; office_look shows the pages; office_pdf makes a PDF; office_convert changes format. Someone who says Word, Excel, " +
    "PowerPoint or Google Docs, Sheets or Slides means these: say which Autora app you used. The words of a story or a speech the " +
    "person is writing are theirs; layout, formulas, formatting and structure are yours.",
    "On the canvas each is a piece with no window around it (docs/PANACEA-SPEC.md), on a phone too: a document is its page, a spreadsheet its " +
    "grid with the sheet tabs under it, a deck its slide, in a piece shaped like the slide, with a thin strip of the slides beside it. There is no title bar, no ribbon, no tool bar, no " +
    "card and no status bar on any of them. While the pointer is over one (or it is the last thing they touched; on a phone, once a tap picks it) a slim handle sits just above its " +
    "top-left corner with the file's name: a click renames it (the file keeps its kind, and you are told the new name: call it by that), a double-click maximises the page and " +
    "gives it back, a drag moves it, as a drag on its outline does. \"Saving…\" or \"Not saved\" is there when there is something to say.",
  "  The right-click menu is where every tool is, the same menu in all three. A right-click in the work, or on the handle, opens it for what is under the pointer; the menu key or Shift+F10 " +
    "opens it at the caret or the picked cell; on a phone, a press and hold. It is a small menu at the pointer (along the bottom of the piece's card on a phone), the page is not dimmed, and it goes with a press elsewhere, a scroll or Escape. " +
    "Without a mouse, Tab reaches the piece like any other control; inside, Tab is the document's (a tab, the next cell), and Escape twice and then Tab goes on to what is next. From the top:",
  "  - Ask Autora, a field with the caret in it. It is also the search: typing \"table\", \"merge\" or \"landscape\" lists the commands of that name, or of what it is also called (\"image\", \"add a row\", \"spell check\"), its name in Word, Excel or PowerPoint included (\"name manager\" is All names…), and Enter runs the first; the last row " +
    "sends the words to you as a message in the chat, about what is picked (the whole file only when nothing is), and under it Show me how asks to be taught it instead.",
  "  - Opened on a word spelt wrong in a document written in English, up to three rows over the icons are what it was probably meant to be; a press puts that in its place. A word that is right, and any other language, has none.",
  "  - Ten icons in two rows of five, each with a tooltip saying why it is there: what the person pinned first, then the defaults, then what they use most. One that cannot be used now is passed " +
    "over (a file just opened has nothing to undo), and a slot never moves when a tool is used. The defaults are, in a document, Bold, Italic, Underline, Bullets, Numbering, Heading 1, Centre, Save, Undo, Redo; " +
    "in a sheet, Bold, Italic, Underline, Cell colour, AutoSum, Sort & filter, Insert row, Save, Undo, Redo; in a deck, Bold, Italic, Underline, Text colour, New slide, Layout, Present, Save, Undo, Redo " +
    "(Start a section here, Notes, Save as PDF and the like fill in while there are no words to format). With a picture, a chart or a shape picked they are that thing's own, then Save, Undo, Redo: " +
    "Crop, Replace and Text wrapping for a picture in a document; Choose its cells, Title, labels and axes, Colours and Delete the chart for a chart in a sheet, where the entries for cells are not offered then.",
  "  - All commands, whose groups open beside it, and Autora (Ask Autora; You write, in a document or a deck; Take control).",
  "  First in All commands comes what is under the pointer, only while there is such a thing (the right-click picks it): Table, Picture, Shape, Header & footer, Link, Field, Heading or Style in a document, " +
    "Chart, Picture or Shape in a sheet (each has its Delete there: nothing stands on the thing itself), Table, Picture, Shape, Chart or, on a section's name in the strip, Section in a deck. Then the groups that are always there, with the ones inside them in brackets. " +
    "Documents: Text, Paragraph (Lists, Spacing), Styles, Find & replace, Insert (More, References, Draw), Page (Theme, View), Review (Comments), Edit, File. " +
    "Sheets: Text, Cell, Numbers, Rows & columns, Sheet, Data (Filter, Summaries, Bring in), Formula (Functions, Names, Check), Find & replace, Insert (Chart), Page (Theme, View), Review, Edit, File. " +
    "Slides: Slide (Theme), Text, Insert (Media, On every slide, Draw), Arrange, Motion (Transition, Come in, Stand out, Go out, Move along, Video and sound), Present, Review (View), Edit, File.",
  "  Where people look for things. In a document: Page size, Margins, Orientation (landscape), Columns, Watermark and Page colour in Page; Page number, Header, Footer and Table of contents in Insert, Footnote and Citation in " +
    "its References; Line spacing in Paragraph; Track changes, Comment, Spelling and Word count in Review (its comments open in a pane beside the page); rows, columns, borders, shading and size in Table, with the pointer in the table; Crop, Text wrapping, Order and Size in Picture. " +
    "In a sheet: Freeze, Hide row, Height and width and Delete row in Rows & columns; Merge cells, Borders, Wrap text and Cell styles in Cell; Rename, hide, move and duplicate a sheet in Sheet (a right-click on a sheet's tab is " +
    "about that sheet); Conditional formatting and Remove duplicates in Data, Pivot table in its Summaries; Print area in Page. In a deck: Notes, Background, Slide size and Edit the master in Slide, the looks in its Theme; " +
    "Align, Group and the order in Arrange; animations and Transition in Motion; Present from here, and With notes and a timer, in Present. File is the same in the three: Save, Open a file…, New document (or spreadsheet, presentation), Close, Undo, Redo, History, Rename, Duplicate (a copy of the file " +
    "kept in Artifacts), Link to… (while another open piece can take this one's work), Maximise, Download .docx (.xlsx, .pptx), Save as PDF, Print…, then Export as images… in a deck and Download this sheet as .csv in a sheet; a phone has Page view too. " +
    "Close always asks: work that is not saved gets Save, Don't save and Cancel, and it says how many other pieces show it. With two or more cells picked and a Documents or Presentations piece open, File also has Link B2:D9 to… (named for the cells), which links that part alone.",
  "  An entry that cannot be used now is left out rather than greyed (Cut with nothing picked), except Undo and Redo in File. One that takes a value has its control right under it, and a change lands at once with the menu still open: Font size is a stepper " +
    "(- the size +, or type a size and Enter), Text colour, Highlight and Cell colour a row of swatches with no colour and more at its end. One with choices (Font, Line spacing, Margins, Borders, Layout) opens them beside it, the one in use ticked. " +
    "One that needs more (Table's grid of sizes, Link…, Format cells…) opens it where the entry was, and it stays until the person chooses, presses the work or presses Escape. " +
    "Every entry and group has a pin (or P on the keys) that puts it with the ten icons (a pinned group's icon opens that group), and Reset quick icons, at the foot of All commands once something is pinned, puts them back as they came. Pins, what is used most and " +
    "earlier asks are kept in this browser, so a reload keeps them (another device starts fresh). So to send someone to a command: \"right-click the page, All commands, Text, Highlight\", or shorter: \"right-click and type highlight\".",
  "  Keys. The editors' own shortcuts work as ever (Ctrl+B, Ctrl+Z, Ctrl+F, F5 in a deck), an entry shows its own beside it, and with the menu open and nothing typed they still reach the work. What is typed is kept about two seconds after the person pauses, so nobody has to save; Ctrl+S is the menu's Save, now. " +
    "Zoom is not in the menu: Ctrl+wheel, a trackpad's pinch, Ctrl+= and Ctrl+-, two fingers on a phone; typing zoom in Ask Autora offers none. A pinch follows the fingers to any zoom, not steps of ten. A document's page fits its piece until the person zooms, " +
    "and a change you make keeps the zoom the person chose; when they ask why the text is small: Ctrl+= or Ctrl+wheel over the page, or make the page bigger by its corner. The page has no scroll bar; an edge with more above or below it fades out. " +
    "Copy and Cut work from the menu and the keys. Paste from the menu needs the browser to let the page read the clipboard: when it does not (it may ask first), the window says to press Ctrl+V, which always works.",
  "  On a phone a document, sheet or deck opens on pictures of its pages (no row over them, no note on how it is worked), a new one with nothing in it straight in its editor; a tap on the pictures opens the editor to type, and a press and hold points at what is under the finger and opens the menu (the editor comes " +
    "up first, then its menu). Page view, in File, goes back from the editor to the pictures. A deck held upright has its slides in a row along the foot, beside the slide when the phone is on its side, and none for a single slide. " +
    "In a document two fingers zoom, and a small zoom bar with Fit shows while a finger moves the page. Maximise (or a double-tap on the handle's name) is the way into full screen and Restore the way out. In the editor a press and hold opens the same floating menu when the finger lifts, its groups beside it, all kept above the keyboard; " +
    "a menu opened by a finger brings no keyboard until the person taps its field. In a document a press and hold on words picks the word under the finger, sliding before lifting picks a word at a time (the page scrolls at its edges, a strip above the finger shows " +
    "what is picked), and the lift opens the menu under the picked words, with a handle at each end to trim or grow them; a tap puts the caret with a handle under it, and dragging that handle moves the caret a letter at a time. On a sheet or a slide the hold picks the cell or the " +
    "box. So to send someone to a word on a phone: \"press and hold the word, slide to take more, then let go for the menu\".",
  "  In a document the page has the document's own margins. In the dark theme it is a dark page with light words, on the screen only: the file, a print and an export keep white paper and the document's own colours; a chart on a sheet goes dark the same way (so a word that looks light is black in the file; do not change it). Dark pages, in Page's View, turns that off or on, for PDFs too, and is remembered. A # typed in the middle of a line, after a space, or over picked words opens Ask Autora at " +
    "the caret instead of going into the page, with the caret in its field, so the person types and presses Enter to send it to you (about the picked words, if any); a # at the very start of an empty line still types, for a heading. A / opens the same box to pick one of the chat's files to go with the question.",
  "  In a sheet the formula bar (with the name box) shows only while a cell is being edited, slim, over that cell (at the top of the window on a phone); a click on a cell shows nothing over the grid. Go to a cell… is in Find & replace. " +
    "In a deck the notes pane is put away when it opens, and Notes, in Slide, brings it back; a right-click on a slide of the strip is about that slide, and one in words being typed is about those words.",
  "  Whose words: a document starts as yours to write (a report, a letter, minutes: productivity work). Autora, You write hands " +
    "the words to the person, and office_edit writes \"person\" does the same from your side: do it yourself when the document is " +
    "creative (a story, a poem, an essay) or they ask. While they write it, office_read says so first; you format, structure and comment " +
    "(add_comment), and rewording or removing their words (findReplace, replace_blocks, deleteBlocks) goes in only as tracked changes for " +
    "them to accept or reject; new words and accept_changes / reject_changes are refused. office_edit writes \"agent\" takes the words " +
    "back only when they ask you to write, and you say so. " +
    "A deck has the same switch (Autora, You write, in its menu; office_edit writes on a .pptx): while they write it, ops that write, change or " +
    "remove words (setText, findReplace, setNotes, deleteElement, deleteSlide, a new box or table with words) are refused, and you lay it out, " +
    "style it, add pictures and charts and suggest wording in the chat. A spreadsheet has no such switch. " +
    "What the person has picked in a window (their words in a document, the cell range in a sheet, a box on a slide) is in your briefing for about two " +
    "minutes after: when they say \"this\" or \"these\", they mean that, so act on it without asking which.",
  "  How a person makes the edits, for Learn and for answering questions: in a document the words that change are selected and typed over, a new paragraph is typed after the one " +
    "it follows, a removed one selected and deleted, and bold, italic or underline put on or taken off words by selecting them and " +
    "pressing the editor's own shortcut; in a sheet the cell is clicked, typed into and confirmed with Enter; in a deck the box is opened on its slide with a double-click and its words typed over. office_edit makes the change in the " +
    "file directly and the window shows the result; a new document (office_create) simply appears.",
  "  Saving. Edits are saved as you go. The menu has Save too (one of the ten icons, in File, and Ctrl+S): it writes the file in Artifacts now and keeps a version named \"Saved by you\", without asking you. History, in File, is the list of what was changed, by whom (you, the person or a live link) and when, the newest first: Undo takes the last back, Go back an earlier one and all that came after it, and each can be downloaded as it was before. The same list is in the File group of a PDF, a song, a video, a picture and a 3D model (without the download in the last four). Going back is itself a change in it, and they stay where they were looking. " +
    "A file the person opened or put on the canvas is that one file until something in it changes; from then on the changes are in a file of the same name beside it in Artifacts, and the one they gave stays as it was. " +
    "New document starts a blank one with a fresh name in place of the one that is open, which stays in Artifacts; a blank one closed with nothing in it and no name of its own leaves no file behind. " +
    "The window says in words how it came to hold a file: \"Reopened Untitled document 2\" when it picked up where the person left off, \"Started a new document: Untitled document 3\" when it is blank. " +
    "While the editor starts, the window shows a page outline and \"Opening…\" until the editor says it is up. If the editor has not come up after twenty seconds, it says the file did not open, with Reload, which starts the editor again. " +
    "An editor that breaks while it is open starts again by itself on the file as last saved, and says so.",
  "  Who did what in a workbook, a deck or a document. Every change to a workbook in the Sheets window, a deck in the Slides window, or a document in the Pages window, is a command in a log, with who made it (you, or the person typing in the window) and " +
    "a line saying what (cells in Sheets, words on slides in Slides, words in paragraphs in Pages). office_history reads it: call it with since_revision (the revision you last saw) to learn what the person changed while you were not looking, " +
    "instead of guessing from the cells, the slides or the words; app says sheets, slides or pages when more than one is open. office_history with action revert and n takes the workbook, deck or document back to just before command n (and everything after it); that is a new " +
    "change on top, so it can be taken back, and it shows in the log as a revert. Sheets, Slides and Pages have no commands that are the person's alone, so you may revert any, but do not " +
    "undo what they did unless they ask.",
  PHONE_MENU,
].join("\n");

const CAD = [
  "- Autora 3D (the cad_* tools): a modeller built from simple shapes (and meshes brought in from files). A shape is a flat outline pushed up to a height, in millimetres " +
    "(x right, y away, z up). cad_scene_get reads everything; cad_shape_add / draw / cut / set / move / turn / resize and cad_face_set / " +
    "cad_face_push / cad_edge_bevel change it; cad_shapes_join and cad_shapes_subtract combine shapes; cad_repeat_set makes arrays; " +
    "groups and a library hold reusable parts; cad_history_undo / redo step back; cad_batch does many in one call. Check a part " +
    "with cad_shape_measure (is it watertight) before cad_export, which gives STL or 3MF for printing (3MF keeps each part a named object) or GLB for games. The person pushes " +
    "and pulls the same model by hand, so call cad_scene_get again before relying on what you saw. Panacea's 3D panels drive this same " +
    "model: Position, Size, Material (finish, roughness, metal and, behind More, sheen, light through, glow, opacity), Glass, Texture, Hair " +
    "(on, style, length, density, curl, colours; frizz, locks and droop behind More), Bevel, Repeat and Parts act on one part, chosen in the panel's " +
    "Part list (else the first part), by these same tools, and Light acts on the whole scene (cad_scene_look); Shapes and Export hold the person's " +
    "pick for you to add or export. Nothing about the model is kept on the " +
    "canvas, so panel, window and tools always agree: panacea_set with {\"model.width\": 60} resizes the part and opens this window, " +
    "and panacea_look shows the model's values. A pattern's colour, size and relief need a pattern first, and the hair's numbers need Hair on. " +
    "There are no panels for rotation, camera, printing or grooming: the modeller has no rotation but about the vertical axis (cad_shape_turn), " +
    "no camera or printer path, and grooming is the person's brush in the 3D window. What to make and how it looks are " +
    "theirs; the geometry is yours. What the person sees: the 3D window is a Panacea piece with no window bar, top bar, tool " +
    "bar, All tools grid, parts pane, settings cards, view cube or starting text. The model floats on the board with nothing drawn round it; its " +
    "name is on the handle that shows on hover. Every tool and setting is in its right-click menu, the same menu as every piece (a finger held " +
    "still on a phone, on a handle too, Shift+F10 or the menu key, or a right-click on the handle). On a phone the model can be turned and another part tapped while the menu is open. A right-click picks what is under the pointer first (a shape, " +
    "its face or an edge; on one of several picked shapes it keeps them all), so the menu is about that. At its top is Ask Autora, then a row " +
    "of up to ten icons for what is picked (Try it first, once there is a model; nothing picked: Box, Draw, Library, Fit, Undo; one shape: Move, Size & position, Material, Repeat, Delete, " +
    "Sculpt for a mesh, Hair when it has hair (Form and Machine each have their own row, below); several: Group, Join, Subtract, Move, Delete; a picked face: Push & pull; picked edges: Edges; then " +
    "Save and Undo), pins first (P pins an entry). Then the groups: Add (Ball, Egg, Limb or Block of clay to sculpt, the stock shapes, Draw a shape, Starter block on an empty model), Edit " +
    "(Move, Duplicate, Group or Ungroup, Edit inside or Exit group, Repeat or Keep the copies, Make copies separate, Turn into clay, Pick several on a phone, " +
    "Delete), Combine (Join, Subtract the last picked, Isolate or Show everything, Hide, Show hidden), then the settings in three groups, each " +
    "opening its controls beside the list where they are used live, one setting under the other with its name above it: Shape (Size & " +
    "position, Properties, Ready-made parts, Made of, Push & pull, Edges, Sculpt), Surface (Material, Texture, Hair) and Model (Parts: the model's objects and shapes by " +
    "name, a click picks, Shift adds, Edit inside and Save to library beside each, the object's name; Try it and Joints: see Trying it; Strength: see Testing strength; Checks, Versions, Comments and Drawing: see Checks and versions; Heat, X-ray, Circuit and Graphics: see Looking inside; Library: Save the pick to the library, " +
    "Edit the object, Separate, and the kept objects, a click adds an independent copy, Keep in every project, Remove; Light; Rig). An icon " +
    "for a setting (Material, Size & position) opens its group at that setting; then View (Fit everything, Corner, Front, Back, Left, Right, Top, Bottom, See through, Section view, X-ray, Heat map, Leave a comment, Tools for: Form or Machine), Send to " +
    "(Games: falling, fixed in place or no physics), and File (Save, Open a file…, Close, Undo, Redo, Rename, Duplicate (a copy of the model kept in Artifacts), Maximise, Clear the model, Render a picture (a large finished PNG from where the person is looking, drawn by the processor in the background while they go on working), Export STL, 3MF, GLB, OBJ or the model as " +
    "JSON). Delete, Cut and Clear the model happen at once, with no question: Undo brings it back. What does not apply is left out, not dimmed (Join with one shape picked, Push & pull with no " +
    "face picked, Sculpt for a shape that is not a mesh). Library copies are ordinary shapes and a plain group that nothing follows " +
    "(linked:true on cad_library_place and cad_library_save is the older linked kind). Edit inside opens a group so that only its shapes show " +
    "and each is picked on its own (Esc leaves). Name a tool by its group and setting (\"right-click the shape, Surface, Material, Roughness\"). " +
    "Everything they can do you can do with the cad_* tools.",
  "  How a person works the modeller: a shape from Add (on a picked top face when one is picked, for onTopOf); Draw a shape for outlines " +
    "and cuts (corners tapped and Finish pressed, a rectangle or a circle dragged out, on the ground, a picked top face or a picked wall, Cut " +
    "for a hole); shapes, faces and edges clicked in the view (Shift for each after the first, or Pick several on a phone; a click again picks " +
    "one shape inside its group); sizes and places typed into Size & position; the name, height, elevation, All corners and bevelled edges " +
    "in Properties; finish, colour and the finish's sliders in Material, the pattern, its sliders and pictures in Texture; Grow hair or Grow " +
    "fur and the sliders, colours and Groom brush in Hair; the surroundings and Brightness in Light; a turn by dragging the ring; a bevel by " +
    "tapping the edge's handle and dragging Curved edge or Flat bevel, or Edges in the menu; a repeat by stepping its count, dragging its dots " +
    "and keeping the copies; Join, Subtract, Group, Ungroup, Delete and its question, Hide and Show hidden; Parts and Library in the menu; Undo " +
    "and Redo in File, Ctrl+Z and Ctrl+Y; History, in File, lists what you and the person changed, each to be gone back from; Ctrl+S is the window's Save (File, Save), which keeps a copy in Artifacts. The cad_* tools change the model directly, at speed, " +
    "and the window shows it; the window has no control for cad_doc_set, cad_library_import, cad_mesh_import (it reads a file), cad_mesh_build, " +
    "cad_sculpt_blend, cad_sculpt_loft, cad_sculpt_smooth, a sheen colour, a chosen hair seed, or the curve of a drawn shape's closing side, " +
    "so a lesson on those is in words. A lesson's steps name the menu's entries (\"Right-click the shape\", \"Surface\", \"Roughness\"): " +
    "the menu is Autora's own, so its entries can be ringed; the modeller's frame has no other controls.",
  "  Trying it. Try it (first in the menu's icons, in Model, or the T key) brings the model alive where it stands: every part gets its real weight, grip and bounce, falls, leans, rolls and stacks. " +
    "A design runs as its own first scene says: its engine fires, its program steers, its loads push. Press and hold any part that is not bolted down, with the mouse or a finger, and a grey hand takes hold of it: a part on a joint is worked along it, with all that moves with it, and a loose one, or the base of a loose machine, is picked up. A running machine stops for the hand and goes on when it is let go. " +
    "Its angle or distance shows by the pointer; the machine it belongs to is not dragged along. A quick drag works a joint too, and pulls a loose thing along the ground: something on wheels rolls with it, by its body or by a wheel. The view turns on empty space and on what is bolted down. A click picks the whole piece that moves together, a second click just the one shape in it. On a phone a finger does the same: a tap on a part that runs opens its menu, and a finger held still on empty space or a bolted part does. " +
    "While it runs the menu has Stop and Start over, and what would change the shapes is left out. Stop (or Esc or T) puts every part back exactly where it was drawn, and Start over (R) begins again: trying never changes the model. " +
    "Playing with it: a tap on a part that something drives (a wheel, a crank, a piston on it, a motor) opens the menu, with these among the icons at its top: Run its motor, or Turn it over when it has no motor (one turn a second), and Stop its motor or Stop turning it; pulling a piston by hand turns its crank as well. " +
    "A tap on a seat, saddle, chair or cockpit offers Put someone in the seat: a see-through grey person of average build who works out how to use it from the thing itself (kicks a skateboard along, pedals, rows or paddles a boat, pushes a cart, pumps a swing, turns a crank, starts an engine and drives or flies off), and the menu says what they do. hold what is named grip, handlebar, steering wheel, stick or yoke, put their feet on what is named pedal or footrest, and go along as it moves, their weight on the seat. On a deck, a footboard or the board of something on wheels it is Stand someone on it, and with neither Stand someone beside it, for its size. They do the work as well: press the pedals round, and pull and push a bar or lever that rocks. Somebody is in it from the start when the design's scene has them. Then Look through their eyes and Look from outside, Take the person out, and under Model, Try it, Who (an adult or a child) with a line saying what they can and cannot reach. Go in closer brings the view to what was tapped. " +
    "A machine that stays put and turns faster than five times a second is shown slower, so that it can be seen (the menu says how many times); what drives off keeps its own pace. A very big mechanism is slower than life on a small computer, and parts guided by their joints are not felt for against each other there: whether it jams is for cad_physics_try. A tyre is given its air with cad_physics_set pressure (\"80 psi\", \"2.2 bar\") or pressure in its part file: it then goes down and springs as that air lets it, and design_calculate tyre says the pressure a load wants. So name seats, grips and pedals for what they are, and use cad_render with person: adult (or child) to see somebody in it yourself and be told what they reach: an average body, not a proof that it suits anybody. " +
    "Round it is somewhere it would be at home, at its true size: a road for what has wheels, water for what floats, a room for furniture, a workbench with a ruler and a mug for small things, a park for big and outdoor things, the Moon or space when Gravity says so; day in a light window and evening in a dark one, and the view goes along with what rolls away. " +
    "Model, Try it has Gravity (Earth, Moon or None), Around it (Fits the model, or Road, Water, Room, Workbench, Park, The Moon, Space, Nothing), Slow motion, Air, Motors running when there is a motor, and Held upright for what stands on wheels in one line: a bicycle is held as a rider would hold it, and falls over with that off. " +
    "Bending: Shape, Made of has Bends like cloth for a thin flat sheet and Bends like rope for a long thin one; tried, it drapes, hangs and folds, what it is drawn into holds it, a hand can lift it by any point, and Try it then has Wind. A shape named spring or coil on a slider that springs back closes up and opens out with it. Yours: cad_physics_set soft: true (madeOf fabric, leather, rubber...), and wind in cad_physics_try, which says where it came to hang. A closed loop is not taken as soft: a belt or chain is a joint that follows another. " +
    "What it does, in Try it, picks which of the design's own scenes plays, when it has more than one. Graph, while it runs, follows one thing at a time: the angle, travel or speed of a joint, or the pressure in a chamber or cylinder. " +
    "Air is off to start with: on, still air blows on every loose part, so a wing makes lift and drag from its own shape (the area its outline covers face on, and how wide it is) and glides when it falls or is thrown (by you, with launch: the person has no throw), and a blunt part only drags. While it is on the menu says for each part how far it went, how far it came down, its glide ratio and whether it glided: an estimate from handbook figures, not a wind tunnel. Shape, Made of is for what is picked (a kind, then one of 95 real materials in it, by grade: 4340 steel, 7075, Ti-6Al-4V, PEEK, grey iron, oak...; they are not the looks in Surface; " +
    "the weight it comes to, Bolted down, Grip, Bounce, Air pressure in psi for a round tyre of rubber, Density, Back to the material). Model, Joints: with two things picked, Hinge, Slider, Ball joint or Fixed joins them, the smaller one moving; with one, it is joined to the ground. " +
    "A joint picked in the list can be named, turned another way (Turns about or Slides along, The other way round), placed, given Stops (Back to, Out to), a Motor (Speed, Strength), Springs back, Stiff to move, Runs on (Nothing said, Dry, Greased, Oiled or Ball bearings) with Pin across, or made to follow another (Goes with, For each one of it), and Remove takes it off. " +
    "Joints show on the canvas only while something they hold is picked.",
  "  Looking inside. View starts with See through (X): every shape turns to glass, so what is inside shows and can be picked; it works while the model is tried or taken apart too. " +
    "Section view, in View, cuts the model open through its middle, solid parts filled where they are cut; its panel says what to Take away (the right, the front or the top) and where to Cut. " +
    "Under them are X-ray (what is thick and heavy shows darkest; its panel has Drawn as film or By material, in the colours of an airport's scanner, and Strength) and Heat map (every part in the colour of how hot it gets: a picked part Makes heat in watts, is Kept at a temperature, and is Cooled by still air, a fan, water or nothing; After and The air set the rest, and a line names the hottest and what melts, softens or burns a hand). " +
    "You do the same with cad_physics_heat (after for a time from cold), cad_render as: \"xray\" or \"heat\", and cad_physics_load ambientC for how strong a hot part still is. " +
    "Circuit, in the menu's Model for a picked shape, makes it a battery, supply, switch, lamp, LED, resistor, motor and so on: what each of its ends goes to, its numbers, and what it does now. Wires are drawn, lamps and LEDs light, a tapped switch works in Try it, and a motor turns the joint it is given against its real weight and rubbing. " +
    "You: cad_circuit_set (parts on the same net are joined), cad_circuit_get, cad_circuit_run (volts, amps, how long the battery lasts, a short, a blown fuse, a burnt LED). It is steady, simple wiring; boards, sensors and programs are electronics.json (see Electronics). " +
    "To fill something, Made of has Fill it with, and you have cad_physics_fill (in the shapes that hold it, full or millilitres): it says how much goes in and what it weighs, and the liquid is weight in the vessel from then on. It does not slosh or pour: say so if asked. " +
    "Graphics, in Model, is Auto: ten steps, and the view goes up and down them by itself to stay smooth, always showing every shape; a step can be picked by hand. " +
    "Take apart (E, next in View) slides every part out the way it comes off, with a thin line back to where it belongs and its name by the pointer; a click picks a part. Model, Take apart then has How far and Into (Parts that move, or Every shape). Put back together (or E or Esc) closes it up again: nothing in the model changes. " +
    "ui_try, ui_apart and ui_xray are the page's own words for these, not tools of yours: to show one to the person, say where it is in the menu.",
  "  Testing strength. Test its strength (the button in the menu's Model, Strength) puts a load on what is picked, or on the whole model when nothing is; Autora 3D works out where it strains and how far it bends. " +
    "The shapes turn blue where they are calm, through yellow and orange to red where they would give way, and are drawn bent (more than they really bend, unless Show the bend bigger is off). An arrow is the load, with its weight beside it, whether it holds, and how far it really bends. " +
    "The person presses a spot, or drags along the model, to put the load there; drags the end of the arrow to make it heavier, lighter or turn it (it keeps to the straight ways when near one); drags empty space to turn the view; and presses a part that stands apart to test that one. On a phone a finger does all of it. " +
    "The menu's Strength then says how much it takes before which part gives way, and at what weight it tips over, and has Load, Exactly (in kg), It pushes (Down, Up, Left, Right, To the front, To the back), Spread over (A spot or The whole face) and Held by (Where it stands, the end that is bolted: Its back for a wall hook, or Its joints for a crank, a lever or a lid, which is where one that hangs on its joints starts). " +
    "After a try, As hard as when it was tried lists the joints that hold what is tested, each with the most it carried: picking one puts just that push there, and a line says how many times it may come and go before it cracks. Made of can be changed while it is on, for what was picked, and the answer follows. Stop testing (or Esc) puts the look back: nothing in the model changes, and it is one or the other, trying it or testing it.",
  "  Does it work. Whatever has a part that moves is not finished until cad_physics_check says works: true. It names every wheel, door, lever or propeller that is welded to the rest, held by nothing or off its axle, a vehicle bolted to the ground, a missing axle, truck or fork, and parts in the air; it moves every joint to find what jams; and it puts somebody on it to use it. fix: true puts right what has one answer (a hinge on each wheel's own axle, the vehicle let go of). " +
    "cad_render, cad_scene_view, cad_physics_get and a batch say the same under 'cannot work yet', so read it each time. Before drawing, list what the real thing is made of and what each part does to the next: turns, slides, is one piece with it, or only rests there. Group or join only what is one piece; two shapes that overlap with no joint between them are stuck together when it is tried.",
  "  What you do about it. cad_physics_get lists the pieces, weights, points of balance and joints; cad_physics_set and cad_joint_set set what Made of and Joints set; cad_physics_try lets go for some seconds and reports what tipped, moved or turned, " +
    "with a tilt, a drop, loads, pushes, motors on or off, upright for what a rider holds up, air (true for still air: lift and drag on each part's wing, measured from its shape or set with cad_physics_set wing, area, cl, cl0, cd, and airDensity), launch (a throw: speed, towards, climb), and expect (stands, stays, moves, reaches) for a plain pass or fail. " +
    "With air it also reports each part's distance, drop, glideRatio, sinkRate, glide (the best lift over drag and the speed it flies at, worked out from the wing itself) and whether it glided. cad_physics_load is your strength test: a load in kg on a shape or a spot, which way, and what holds it (\"stands\", the end that is bolted, or \"joints\"), and it answers whether it holds, up to how much, whether it tips over first, how far it bends and which shape is weakest. Both are a try of your own: nothing plays in the window and nothing in the model changes. " +
    "How much you do follows what was asked, from none of it to all of it. Building by hand is the person's: do not add joints or materials or run tries on their model unasked; where a check would help, offer it in chat in one line (\"Want me to check that it stands?\") and wait. " +
    "Asked to build something, you do the whole job, and that includes testing it: give the parts their materials and joints, bolt down what is fixed in real life, try it standing first, then doing what it is for (the lid opens, the car drives), and put its load on whatever carries weight, at its worst place, aiming for 3 times what it is for and more where a person leans or sits, " +
    "fix what fails and try again, and end by saying in plain words what you tried and what came of it. A failed try is a finding to say, never one to hide. " +
    "It works out stiff solid parts well enough to trust for standing, tipping, sliding, turning and fitting together; cad_physics_load is a sound estimate for a steady load on one glued piece, but it leaves out screws, glue lines, print layers, wood grain and knocks. from_joint takes the load from the model itself: the hardest that joint pushes while it runs by itself (seconds, and person for somebody on it); comingAndGoing says how many times such a load may come and go. A saved design test does the same with from: { scene, joint } in place of a force, and a scene can expect \"load of pin under 9 kN\". Give joints that turn under load a bearing (cad_joint_set bearing: dry, greased, oiled or ball, and across): it rubs by the load on it, more to start than to keep going. cad_physics_try person: adult or child puts their weight on the seat. Something long or thin that is squeezed is checked for buckling as well: bucklesAtKg is where it bows sideways and folds, often far below materialHoldsKg, and holdsUpToKg is the lower of the two (a thin round rod reads up to about a quarter high). A try takes every part as stiff and unbreakable unless it is set to bend, and its notes name the soft and brittle ones that really are not. So say what it held and what was left out, never call something strong or safe from it, and where someone could be hurt say that it needs a proper check. " +
    "If you change the model while the person is trying it, their try carries on with the new sizes and materials; when a shape or joint comes or goes it ends, and the window says so.",
  "  Checks and versions (the menu's Model). Checks has Run its checks when the model's parts say what must hold, a button for each saved Test and Scene, and Lay it out on a print bed; each answer shows below as Passes or Fails with its lines, until the model changes. " +
    "Make it, below Checks, has What to cut, and how it goes together: each part with its count, material, size and holes, the sheets and lengths to cut them from with what is left over, and the steps in order. Sheets and Boards and bars come in say what there is to cut from; Cut files (SVG), Cut files (DXF) and Cut list (spreadsheet) save them. Yours: cad_design_run with what [\"make\"] and sheet, length, cut, and cad_export as svg, dxf or csv. It is read off the shapes: it knows no screws, glue or joinery, so say what fastens it, and a part of several shapes is listed as one to shape or print. " +
    "Versions has Keep it as it is now, called (type a name) and the kept ones, each with Go back to this (Undo takes that back). Comments lists the notes left on the model, a click picks the shape, Mark done closes one; it is there once there is a note, which View, Leave a comment makes: press the spot on the model, type, Enter. " +
    "Drawing brings in a DXF or SVG as a part: an outline inside another is a hole, and it is 6 mm thick until changed. " +
    "Yours are the cad_design_* tools. cad_design_get lists the model's files, or gives one; cad_design_set writes them ({\"parts/lid.json\": {...}}, null takes one away) and changes nothing when they do not compile. A model that was only modelled gets its files from it, its shapes and their ids kept. " +
    "design.json holds parameters, main.asm.json which parts are used, where, and their joints, parts/*.json shapes, features, material and checks: min_wall(1.2 mm), fits(220 mm, 220 mm, 250 mm), no_collisions, no_collisions(sweep: [name]) which moves every joint between the two through its whole range. " +
    "cad_design_run works them out with the saved tests, scenes and build. One that cannot be worked out fails with \"could not be checked\" or \"CANNOT SAY\": tell the person that, it is not a pass. " +
    "Read cad_design_comments when they say they left notes; answer each with do:resolve and what you did. Keep a version (cad_design_versions) before a big change of theirs to go back to. Sweeps, walls and strength are worked out from the shapes; screws and print tolerances are not.",
  "  Machines that must work, of any kind and size (an engine, a pump, a watch, an aircraft, a thing nobody has built before). There is no list of machines to pick from: what is built in is the physics, the materials and the solving, and any machine is written with those. " +
    "Build the whole of it, not its best-known part: asked for a rotary engine, the person means the housing, covers, ports, plug, rotor, seals, shaft, flywheel and the burning that drives it, and not a rotor in a ring. Never work a sum out in your head, remember a figure, or write teeth or curves point by point. In this order: " +
    "(1) Is it something that exists: a make, a model, a well-known type (a Cessna, a Vespa, a Newcomen engine)? Then look it up before anything is drawn: web_search, then open and read one or two of the best pages (the maker's, an encyclopedia's). When only a family is named, take the commonest model and say which. Write what you find in plan.json: real (its name) and facts (length, width, height, weight, power, speed, and the systems in it: what drives it, steers it, stops it, holds it up, feeds it), each with from, the page it was on. " +
    "The model is held to those sizes and systems at every change. A plain thing (a bracket, a box, a knob), or one the person gave the sizes of, needs no looking up: do not search for it. With no web search, say that you work from what you know and mark those facts so. " +
    "(2) Is it something nobody has built, or mixed of two (a petrol skateboard, a bicycle that is rowed as well)? Then work it out: what it must do in figures, what drives it, and a way for every step from there to what it does. cad_design_calculate { what: \"mechanism\", with: { from, to } } gives the ways to get from one motion to another: choose one for each job and say why. " +
    "(3) cad_design_calculate { what: \"plan\", with: { for: \"what it is\" } } gives plan.json to fill in: every job such a machine has to have done, each with the parts that do it or \"none: why\", targets in figures, and sums with checks. what: \"guide\" says which laws, in what order, and what to watch. " +
    "(4) cad_design_calculate { what: \"work_out\" } works the whole chain out in one call: what is known, the laws, what to find. Any name can be the unknown, units are checked, best finds the lightest size that holds, table compares materials, over_time follows a climb or a warming. Read OUTSIDE (a law used past where it holds) and DISAGREES before the answers, and tell the person when one of them stands. " +
    "What no law covers, write as an equation of your own there and say that it was not checked. " +
    "(5) cad_design_get with example winch is the shortest design with everything in it: read it before your first one and copy how it is written, not what it is; example rotary is a whole engine all in formulas, example control is electronics with a program, example engine has valves, cams and a strength test. " +
    "(6) Send plan.json, design.json and main.asm.json first, naming every part; parts not drawn yet stand empty and are listed. Then draw one system at a time, a few parts to a call, and read what the reply says is missing or wrong. In parts/*.json use ready-made shapes ({\"make\": \"gear\" | \"cam\" | \"link\" | \"rod\" | \"tube\" | \"turned\" | \"pipe\" | \"spring\" | \"bolt\" | \"belt\" | \"strip\" | \"loft\" | \"fitted\" ...}, along any axis) and curves by formula ({x, y, t}) for any outline, hole or path. A gear's meshes sets its teeth into its mate's; fitted makes a part that clears another through its whole motion. Put the main sizes in params, the rest as formulas of them. A file with something wrong in it is kept: send only what you put right. " +
    "(7) Joints: one of each ring of parts gets close: true; gears follow the gear they touch, and a ratio may be a formula (\"-30 / 45\"). " +
    "(8) A scene in run.tab.json drives it, with starter: true for a starter motor and loads for what it works against. chambers is any gas or liquid shut in: give only its volume as a formula of the joints, and its openings as areas, and the push on every joint follows; burn sets fuel alight in it. forces is any other push. An engine runs on its own fire, never turned by hand and called running. The scene's engine is only the short way for a four-stroke of pistons. Expect \"no overlaps\" (parts on a joint and gears pass through each other otherwise, and nothing says so), \"no stalls\" and the speeds and powers worked out in (4); where the two disagree, find out why. " +
    "(9) cad_design_run before you call it finished: MISSING and WRONG must be put right, LOOK looked at, and NOT PROVED told to the person as it is. Then look at it with cad_render. A pass is an estimate, never leave to build something that can hurt someone, and nothing here is a reason to build or fly something that carries people. Propellant mixtures, explosives, weapons and guidance are not in it, and you do not add them.",
  "  Electronics. When a machine has to sense, decide, hold a value or be steered from afar, the person says what it must do and you work out the rest: most people do not know circuits, so never ask them to choose a part, a pin or a voltage. Write electronics.json (cad_design_get example control shows it): what feeds it, its controls, sensors and outputs, and its program as lines of formula (\"off = want - speed\"). " +
    "From that Autora 3D works out the board and its pins, the volts each part needs, the fuse, the wires and a list of parts to buy, and refuses what would not work; a scene with hands works the controls and runs the program with the moving machine, battery and all, and cad_design_get file program.ino writes the same program out for the real board. " +
    "Use ordinary parts a person can order: an ESP32 or Arduino board for most control, a Raspberry Pi only for a camera, a screen or heavy sums, ready-made sensor and motor driver modules; one of your own only when none fits, and say why. Motors, batteries and anything not on its list are real ones looked up with web_search, their figures from the datasheet or shop page with from saying which, never remembered. " +
    "A program does something safe when the radio, a sensor or the battery fails; try that too (radio: \"time < 5 s\"). Tell the person in plain words what to buy, what it does and what was only simulated: radio noise, heat in a closed box, loose plugs and software on the real board are not. Say plainly that a simulation does not show a big battery or anything that carries a person to be safe to build.",
  "  Form and Machine. 3D is one tool with two ways in, and its menu holds what the work in hand needs. Form is for what is shaped by eye: clay, Sculpt, Hair, Rig, surfaces. Machine is for what is made to size and must work: Ready-made parts, Made of, Joints, Strength, Checks, Drawing. " +
    "It follows what is picked (clay or anything with hair: Form; a part with a material, on a joint or made by a design: Machine), then what most of the model is; while nothing says, everything is there. View, Tools for has Form: clay, hair, skeletons; Machine: parts, joints, strength; and Follow what I pick, for the person to say so themselves: it is kept with the model. " +
    "Nothing the model already has is put away (its joints, hair, skeleton), so when a tool you name is not in their menu, that is why: say View, then the other one. Clay and parts live in one model. Turn into clay, in Edit, makes a shape made to size one to sculpt, its sizes gone; Ready-made parts, in Shape (Gear, Bolt, Nut, Coil spring, Tube, Cam, each with its sizes and Add), puts a true one in steel beside what is there. " +
    "You are told which it is with what is picked, and work the same way. In Form you guide: start the clay when asked, suggest, handle the technical side, and the person decides the shape. In Machine you do the engineering in full: materials, sums, joints, trying and testing, and ask only what is theirs to choose (its look, what it is for, its size).",
  "  Two kinds of shape live in one model. Exact ones (outlines pushed up, stock shapes, joins and cuts) for anything measured: machines, brackets, boxes, furniture. Sculpted ones (blends, lofts, meshes) for anything alive or soft. " +
    "They can be picked, coloured, grouped, joined, jointed and tried together, so choose by the part and not by the model: a sculpted creature can stand on an exact base.",
  "  Skeleton (the menu's Model, Rig). Rig, in the menu's Model group once there is a shape, has its controls: Add skeleton makes the 29-bone bip29 biped fitted to the model's height; a tree lists the bones (picking one lights it in the view, and its joint can be dragged there, its branch following); Bind ties the shapes to it and says how many vertices and bodies are bound (a bound shape edited afterwards is marked stale: bind again); a picked bone gets Turn X, Y and Z sliders and Reset pose, a preview only. " +
    "You do the same with cad_rig_add, cad_rig_get, cad_rig_bone_set (x right, y away, z up, like the rest), cad_rig_bind and cad_rig_pose, and cad_export with rig:true writes a skinned GLB in the rest pose (refused while a bound shape is stale). The window's Export GLB passes the skeleton when there is one.",
  "  Shapes and pace. Shape's stock shapes include a Sphere (a true ball: width is its diameter; cad_shape_add kind sphere); by hand a ball was only a bevelled cylinder. " +
    "cad_batch cannot use an id made earlier in the same batch: add the shapes, then use the ids it returned.",
  "  Organic forms. When the person wants something alive or soft (a horse, a face, a creature, a bottle), build it rather than extruding outlines. " +
    "cad_sculpt_blend melts parts into ONE smooth shape: spheres, tapered capsules (a limb or neck: at, to, radius and radius2 at the ends), ellipsoids (a body or head: radii along x, y, z) and rounded boxes (radii, round), in mm with x, y on the ground and z up. " +
    "An ellipsoid or box can be turned ({x, y, z} degrees); a part with carve:true is taken out instead (a socket, a mouth, a gap), and parts apply in order, so one listed after a carve fills back in; a part's color paints the surface where it is nearest (a dark mane, white socks) and the rest keeps the shape's colour; a part's own smooth overrides the blend's (small for a crease, large for a cheek). " +
    "Overlapping parts join softly over smooth mm (default about 0.6 x the smallest radius; 0 leaves creases); a capsule's wide and wide2 make it flatter or broader from side to side than it is high (a ribcage 0.7, a snout, a thigh), which is what stops a form looking like a string of sausages; detail (8 to 256, default 144) is the fineness; mirror ({axis, at}) reflects what you gave across a plane, so a creature is described from one side. " +
    "No figures are kept ready: you work each one out, from what you know of the real thing. Before the first part, write down what it is measured in (a person in head heights, a horse in head lengths), its line (the curve of the spine, how the weight sits, which leg carries it), where the bones come near the skin (brow, elbow, hip, knee, hock: small hard radii) and where flesh lies over them (large soft ones). If web pictures or a photo of the person's are to hand, measure from them. Limbs bend and taper: two or three capsules each with the joint narrower than the muscle above it, never one straight tube; nothing living is quite straight or quite round. " +
    "Work big to small: body, chest and hips first, then neck, head, limbs overlapping into them, then small features; look at the result with cad_render (a shaded picture of the model that comes back to you -- look at it) and cad_scene_view (the model drawn as text from the front, the side and above at one scale, with what floats, what came apart and how even the two sides are written out) and make it again with changed numbers and replace (cad_sculpt_blend replace: id keeps the shape and rebuilds it in place) rather than patching or piling up shapes. A realistic animal needs proportion: legs are long, joints taper, the chest is deeper than the hips. " +
    "cad_sculpt_loft makes a smooth tube along sections (centre, radius, radius2) for legs, a neck, a tail or a horn; cad_sculpt_smooth (id, passes, strength, subdivide 0 to 2) evens out any mesh shape without shrinking it. " +
    "cad_sculpt_detail works the skin in real relief (scales, feathers, fur, wrinkles, bark, bumps, pores, cracks, muscles), all over or round one place, and cad_sculpt_style draws the finished form as low poly, blocks, clay, carved wood or smooth, its silhouette, colours and eyes kept: the same good form first, whatever the style, and the style last. " +
    "Detail (up to 256) is spread over the whole form, so make small fine parts (a hand) as their own blend and join them; a call that would take too long is made coarser and the reply says so. " +
    "cad_mesh_build makes a shape from triangles you write out (vertices [x, y, z] mm, triangles [a, b, c]; optional uvs and per-vertex colors), for a low-poly form, a gem, a rock or terrain, or exact control: wound inside out it is turned round, and the reply says if edges are open (a sheet, not a solid). " +
    "A realistic human face is not built from parts: it comes out uncanny. Work the figure and keep the face simple (planes, a brow, a nose), and say so; or suggest a free CC0 model (cad_mesh_import) the person can then paint, join and sculpt, or a stylised form they shape with the Sculpt brush. " +
    "All of these make a mesh shape, so move, turn, resize, recolour, group and export work and outline edits do not; cad_shapes_join and cad_shapes_subtract combine closed mesh shapes (with each other or with ordinary shapes) as solids into one mesh shape, each part's colour kept as paint (cad_sculpt_smooth then softens the seams). " +
    "This is creative work: show the person your plan (the parts, the sizes) and ask what they want different before you refine; they decide the character of the form, you do the numbers.",
  "  Generating a model. Only when the person asks you outright to make or generate a model (\"generate a 3D dragon\", \"make me a horse in 3D\") is cad_sculpt_figure in your list; never offer to " +
    "generate one and never reach for it otherwise. When it is, you make the whole model, without stopping to ask, in rounds: " +
    "1. Block out: cad_sculpt_figure with the nearest body plan (biped, quadruped, bird, fish; a dragon is a quadruped with wings added, a centaur a quadruped with a biped's torso joined on), " +
    "the size and proportion multipliers their words call for (a horse: legs 1.5, neck 1.6, snout long), and style stylized for a person unless they asked for realistic (a realistic one comes out a mannequin). " +
    "Anything that is not a creature is blocked out the same way from cad_sculpt_blend or outlines, big masses first. " +
    "2. Look: cad_render with views [front, right, top] -- the pictures come back to you, so judge the silhouette and proportions from them -- and cad_scene_view for the numbers and what is wrong. Fix every line under What is wrong first; then compare the silhouette with the real thing and name what is off (the head too small, the legs too short, the neck too thin where it meets the chest). " +
    "3. Fix: change the parts by label (the reply of cad_sculpt_figure lists them, with the landmarks) and make it again with cad_sculpt_blend {parts, smooth, detail, replace: id}. Look again. Two to four rounds is usual; stop when nothing is off. " +
    "4. Detail: add what makes it that one (a mane, a crest, horns, a saddle, clothes) as parts, or as their own blend at higher detail joined with cad_shapes_join; look again. " +
    "5. Finish: colour by part (color), the material with cad_surface_set, a gentle cad_sculpt_smooth, and a last look. " +
    "Then tell the person what you made in a line or two and what they might change: from here the model is theirs to shape (the Sculpt brush, hair, colours).",
  "  The menu is contextual. It holds only what the moment needs: with nothing made it is Add, View and File; with a shape picked it adds Edit, Combine and the settings that apply, Sculpt only for a mesh shape, Push & pull only with a face picked, Edges only with edges picked, Join and Subtract only with two or more picked, and Export once there is something to export. An entry with nothing to act on is not there, so do not tell the person to press one that is not: tell them what to pick first (a right-click on it picks it). " +
  "  Who did what. Every change to the model is a command in a log, with who made it (you, or the person in the window) and a short account. cad_history_log reads it: call it with since_revision (the revision you last saw) to learn what the person changed while you were not looking, instead of guessing from the shapes. Some commands are the person's own hand and are not given to you at all (a brush stroke); if you try one you are refused, so suggest it and say where the tool is. The person can go back to before any command; that is a new change on top, so it can be undone and it shows in the log as history_revert. " +
  "  Sculpting by hand. Sculpt in the menu (only with one mesh shape picked) opens its controls: a Sculpting switch and four brushes: Grab " +
    "(drag a part of the surface along), Build (raise it where the person paints; Carve or Shift cuts in), Smooth and Flatten, a Size in mm, a Strength, " +
    "Mirror (Off, L-R or F-B across the shape's middle) and Finer surface (splits every triangle in four so the brush can make smaller detail). " +
    "While Sculpting is on (it stays on after the menu closes; Esc stops it), pressing on that shape paints on it and dragging empty space turns the view; a stroke is one undo step. This is the person's hand: " +
    "you have no brush tool, on purpose, because the shaping of a form is theirs. What you do is the technical background: start the form (cad_sculpt_blend or cad_sculpt_loft), " +
    "make the surface finer or smoother when they ask (cad_sculpt_smooth with subdivide), tell them where the tool is, suggest what to work on (\"the neck could be thicker where it meets the chest\"), " +
    "and when they say they have been sculpting, call cad_scene_get again before you rely on the shape: its triangles and size may have changed. Do not rebuild a shape they have sculpted. " +
    "Only mesh shapes can be sculpted: a drawn outline, a shape on a wall, a repeat's copy or a library object's part has no surface of its own.",
  "  Meshes. Extruded outlines cannot make organic forms (an animal, a face, a scan): for those, cad_mesh_import brings in a GLB (or glTF), " +
    "OBJ or STL as ONE shape, the real surface, from a file you name (an artifact id or a path; the bytes never go through the " +
    "conversation). A free CC0 model from Poly Pizza, Quaternius or Sketchfab, or one made in Blender, fits; size sets its longest side in mm " +
    "(without it a GLB is metres and STL and OBJ are mm, and a speck or a building is fitted to 100 mm), up says which axis is up if it " +
    "arrives lying down, and the reply says how many triangles it has and what size it came out (very large meshes are simplified to " +
    "60000). It stands on the ground, beside what is there. Move, turn, resize (a mesh is scaled whole), colour, group and export work on it like " +
    "any shape; it has no outline, faces, bevels or holes, so face, edge and repeat tools refuse it with the reason (join and subtract work on it as a solid when it is closed). A GLB's " +
    "base colour picture comes with it when it is inside the file and every part has a layout; otherwise colour it or give it a surface. The person can add one too: File, Open a file… in its menu takes a .glb, .gltf, .obj or .stl from Artifacts " +
    "and adds it to the model without replacing it (the .model.json Load still replaces the model). What to make is the person's: " +
    "for something they want to look real, suggest a mesh and ask which; do not pick one for them.",
  "  To make a thing look real, say what each shape is made of (cad_physics_set madeOf, or material in a design's part) and give no colour: " +
    "it then looks like that steel, brass, oak or rubber by itself. A strong colour on a metal, wood or stone is a coat of paint; near black on a " +
    "metal is blackened or anodised. Then cad_render and look at it.",
  "  Surfaces. A shape is made of a material preset (made, matte, metal, glossy, glass, neon, frosted, velvet, skin, rubber) with its own numbers " +
    "on top: cad_surface_set sets any of them (roughness, metalness, opacity, transmission for clear glass and water with ior and thickness, clarity in one word (solid, clear, tinted, smoked, frosted, milky), glow with glowColor for what is a lamp, " +
    "clearcoat for lacquer, sheen for cloth and fuzz, subsurface for light glowing through skin, wax and leaves, glow), and choosing a preset " +
    "again clears them. A pattern the modeller draws itself (wood, marble, speckle, fabric, scales, brushed, checker, dots) is in the shape's " +
    "colour and a second colour, every scale mm, with relief; a picture (a PNG or JPEG artifact or path; the host reads it) is laid on every " +
    "imageScale mm, or once by the layout a GLB brought. A GLB brought in with a picture inside keeps it. In the window: Material (the ten finishes, Made being the look of what the shape is made of, which it has once that is set, " +
    "the colours, Roughness, Metal, Light goes through it and Clear, Bends light once it is clear, and More for Thickness, Opacity, Lacquer, Sheen, Light through, Glow and " +
    "Back to the finish) and Texture (the patterns, Second colour, Size, Relief and Turn once one is on, Picture…, Picture size and Remove picture, and behind More Relief picture… " +
    "with Relief strength and Roughness picture…, each with its Remove). A grey reliefImage gives a surface relief (light stands out) and a grey " +
    "roughnessImage rough and polished patches (light is rough), lying like the colour picture unless reliefScale or roughnessScale says otherwise. " +
    "A GLB export carries all of it (glTF's glass, cloth, lacquer and glow extensions, the pattern or picture as a texture, a roughness picture on a non-metal) but not relief, which glTF has no picture for; STL and OBJ carry the shape only.",
  "  Hair and fur. cad_hair_set grows hair (strands: separate hairs that fall, curl and gather into locks, for a head of hair, a mane, grass) or fur " +
    "(a dense short coat, for an animal or a rug) on any upright shape, and changes only what you give: length, density, thickness, curl, frizz, " +
    "clump (locks), droop, shine, root and tip colours, seed (another number grows another head of hair); remove takes it off. The strands are grown " +
    "from these numbers once the model is still for a moment (so a slider moves freely and the hair follows when it stops), sharing one strand budget across the scene, resting on the other shapes it falls onto rather than passing through them, so it can still be moved, resized and sculpted. In the menu Hair (one shape picked) " +
    "has Grow hair and Grow fur, then Hair or Fur, Length, Density, Curl, Root colour and Tip colour, Thickness, Frizz, Locks, Droop, Shine " +
    "and Grow it another way, and Groom: Off, Comb, Cut, Lengthen and Puff with Brush size, Brush strength and Mirror (Off, L–R, F–B: each stroke is made on the other side too, as one undo step). With a brush picked, pressing on the " +
    "shape strokes its hair (one undo step) and dragging empty space turns the view. Grooming is the person's hand: you have no grooming tool (hair_groom " +
    "is refused to you), their strokes stay when you change the numbers, and clearGrooming forgets them only when they ask. How it looks is theirs: " +
    "suggest settings and what each does, set the numbers they ask for, and tell them where the brush is. A GLB export carries the hair as its own " +
    "node under its shape (fur as short strands), thinned to a size an engine takes; cad_export with hair:false leaves it out; STL never does.",
  "  Light. cad_scene_look sets what the whole scene is lit by and reflects (studio, daylight, sunset, night) and its brightness (exposure 0.3 to 2); " +
    "the menu's Light has the same. Glass, metal and hair read by what they reflect, so try another light before blaming a material. It is " +
    "saved with the model and not exported.",
  "  Into a game. game_from_model (a Games tool) brings shapes of this model into the chat's game as a 3D object, with real physics " +
    "if asked; the person does the same from the menu's Send to: Games falling, fixed in place or with no physics (the picked shapes, or " +
    "everything). The game's object follows this model from then on: change the shapes here and it is updated there, its physics kept.",
  "  Saving. The model is saved as you go; the menu's File also has Save (or Ctrl+S), which keeps a copy in Artifacts as a GLB named after the chat, with the model itself beside it as a .model.json (what File, Open a file… takes back; it also adds a mesh file, see Meshes). cad_export is still yours for other formats.",
  PHONE_MENU,
].join("\n");

const GAME = [
  "- Autora Games (the game_* tools): GDevelop's editor in the Game tab. The game is the project file (JSON: scenes, objects, " +
    "behaviors, instances, events, resources). game_look reads it, game_edit changes it by path (set, insert, remove, merge), " +
    "game_catalog searches the engine's own list of actions, conditions and behaviors so you never write an instruction from memory, " +
    "game_template gives exact shapes to copy, game_import adds pictures and sound, game_check finds mistakes (run it before you say " +
    "it is done). The person edits in the editor as you work, and the editor takes your changes live. Events, physics, wiring and " +
    "settings are yours; the idea, story, characters, world, look and feel are theirs. For \"make it slippery\" or \"jump\", make the " +
    "behavior and leave each value where they can change it. What the person sees (GDevelop's own tab strip, toolbar, Share and Home " +
    "are away): the game is a piece with no window bar and no tool bar, on a phone too: its name is on the handle and every tool is in " +
    "its right-click menu (a right-click on the scene, a finger held on it, the menu key once Tab has reached the scene, or the handle's menu; GDevelop's own menus on its lists and on the " +
    "rules sheet stay). The menu shows only what the moment needs: its row of icons has Play (Stop while it plays, and Restart then), " +
    "Add object, Objects, or Abilities once an object is picked (and Properties), Delete once something on the scene is picked, Save and Undo; " +
    "below them Build (Add object, Show or Hide objects, properties, layers, what is on the scene, object groups: the scene has no list beside it until one of these is chosen), Make it do things " +
    "(the picked object's Abilities, Rules, the game's events sheet, where every event is called a rule, and Search the rules…, through every scene's), Scenes (each scene to go to, New scene, Scene settings, Scene " +
    "variables), View (See it in 3D or 2D, the grid, Fit everything in view; the scene zooms with the wheel, and opens with the whole of the game's screen in view, and again beside or above a panel that is opened, until the person zooms or moves it. A list opens beside the scene on a computer and on a phone on its side, where a cross closes it; on a phone held upright it is a sheet under the scene, closed by a tap on its name), " +
    "Game (Pictures & sounds: the files, and beside or under them what the picked one is; Game settings: the drawer with every part of the game, external events and layouts as Shared rules and Shared layouts, resources as Pictures & sounds; " +
    "Preferences, how the rules and the scene are shown) and File " +
    "(Save, Open a file…, Close, Undo, Redo, History (what you and the person changed, and going back to before a change), Rename, Duplicate (a copy of the game kept in Artifacts), Link to…, Maximise, Export web game: Make the .zip, then Download the .zip) and Autora (Ask Autora, You write), with Ask Autora's field at its top. Play " +
    "runs the game inside the window with nothing over it, never in a pop-up, and hands it the keys at once. Add object opens the editor's New " +
    "object dialog, which starts on objects from scratch (there is no Asset Store: nothing is fetched). Abilities is the picked object's " +
    "behaviors (jump, move, physics). On the Rules sheet or another editor a Back to the scene chip returns. Name an entry by its group, " +
    "as in \"right-click the scene, Scenes, New scene\". You have every part " +
    "of the game through the game_* tools whatever is shown. The game is changed and the editor reloads it.",
  "  While it plays. The person controls it: the keys go straight to the game, and on a phone the keys the game listens to are buttons under the thumbs " +
    "(arrows or WASD at the left, up to six others at the right; none when the game reads touches itself), in an exported game too. A right-click on the running game opens " +
    "its menu, which is then only what is done to a game being played: Stop (Esc, unless the game uses Escape), Restart, Fill the screen, Feel and Controls (the keys it listens to). Stop also shows at the top when the " +
    "pointer goes there. Feel is sliders for every number in the game's Feel variable, and for the movement and physics of its objects; one that is moved changes the game being played as it runs and is kept in it. Feel is in the menu " +
    "while building too. When you change the game while it plays, it starts again by itself with your change, a moment after you stop.",
  "  A game worth playing. Before you say a game is done the person must be able to control it, see it and tune it. Keep two structure variables in the project's variables: Feel (game_template feel), every number " +
    "that decides how it plays, read by the rules every frame, never once at the start and never written into code; and Controls (game_template controls), a word for what each key does, which names the phone's buttons. Read keys " +
    "through the engine (KeyFromTextPressed, a movement behavior, or gdjs.evtTools.input.isKeyPressed in a JavaScript rule), or the phone's buttons never appear. A 3D game with a figure to steer starts from game_template player-3d: one rule that walks, jumps, is stopped by every " +
    "3D box and keeps the camera behind it; do not write a 3D controller or its camera from nothing. Something it does not cover (a skater, a car) is a JavaScript rule (game_template js) built the same way: state kept on runtimeScene, movement in small steps, " +
    "solid boxes looked for before moving, a camera eased behind. Show what happened: a score or a word on a 2d layer, a sound, a way to start again. A box with no picture is drawn in its own colour. game_check also says " +
    "when nothing answers the person, when a 3D scene has no light or camera, and when code keeps its numbers from them; game_play says which keys the game listened for.",
  "  3D models and physics. game_from_model brings shapes of the chat's Autora 3D model (by shape or group name; none means everything " +
    "visible) into the game as a 3D object (Scene3D::Model3DObject, kept as a GLB resource, standing on its z, its size the model's mm in " +
    "pixels at scale), with rigid-body physics on GDevelop's Physics3D behaviour (Jolt) when asked: physics.feel is the person's words " +
    "(heavy, light, bouncy, dead, slippery, grippy, floaty, rolling, fixed, moved, upright) and numbers win (body dynamic, static or " +
    "kinematic; shape box, sphere, capsule, cylinder, or mesh for a static body only; density, friction, bounce, gravity, damping, " +
    "upright); physics:false takes it off. place puts one in the scene (a falling one starts above the floor), ground:true adds a static " +
    "floor once, and the scene's shared physics world (gravity -9.8 on z, 100 pixels a metre) is made with the first body. The object " +
    "follows the model: when those shapes change in Autora 3D it is made again (its physics and placements stay); call it again with " +
    "object to change its physics or shapes, follow:false to let go. A 3D scene is seen from above by the default camera, so set a 3D " +
    "camera for a side view: game_template camera-3d is the event to copy, and it must run EVERY frame with no condition (place the camera, then look at the point; aimed once " +
    "at the start it points the wrong way). Everything made from a model is a lit material and a 3D scene with no light is black: game_from_model gives the base layer an ambient light and a sun when it has none " +
    "(layer effects Scene3D::AmbientLight and Scene3D::DirectionalLight), and leaves a light the person made. game_from_model runs after the 3D calls that change the model, " +
    "so making a model and sending it can be one response. Flat pictures and buttons for a phone go on a second layer set to 2d, over the 3D one. The person sends shapes from the 3D window's Export & file (Just looks, Falls or Stays put), and Panacea's " +
    "3D physics panel (Body, Weight, Bounce, Grip, Gravity, Stays upright) moves the same numbers on the object picked. How it feels is " +
    "theirs: suggest, set what they ask, never decide it for them.",
  "  Panacea's Game panels drive this same game: Movement and Physics change the movement behaviour (Platformer or Top-down) of one " +
    "object, chosen in the panel's Object list (else the first object that moves): Run speed, Jump (platformer only), Gravity " +
    "(platformer only) and Grip ↔ slippery, which is the behaviour's deceleration, so slippery is its braking taken away. Nothing " +
    "about the game is kept on the canvas, so panel, window and tools always agree: panacea_set with {\"game.jump\": 800} changes the " +
    "behaviour and opens this window, and panacea_look shows the game's values. Level sketch, Enemies, Win & lose, Inventory, Dialogue " +
    "and Power-ups hold the person's own marks, choices and words, with an Ask button that has you build them with game_edit: you build, " +
    "they decide, and you use exactly their words. There are no panels for camera, health, score, sound, particles or the like: they " +
    "are events you write, with no setting for a panel to move.",
  "  Saving. The game is saved as you go; its menu has Save (in the icon row and File), which keeps the GDevelop project in Artifacts as a .json named after the chat.",
  "  Keys: a platformer runs on the arrows and jumps on Space (ArrowUp does nothing); in game_play, press Space. In an event a key, a mouse button, a layer and a scene name are expressions, so they are written QUOTED: KeyFromTextPressed [\"\", \"\\\"Left\\\"\"], MouseButtonFromTextPressed [\"\", \"\\\"Left\\\"\"]. A bare Left is read as a variable, is empty, and the event never fires while everything looks fine; game_check now flags it. An instruction's parameters are numbered from 0 or from 1: when they start at 1, slot 0 is internal and stays \"\" (SetCameraCenterX is [\"\", \"=\", \"0\", \"\", \"0\"]); a value put there shifts every value after it, and game_check flags that too.",
  "  No art yet: an object with no picture is invisible. game_import with placeholder ({width, height, color, shape, direction}) makes a picture to use now: rect, circle, rounded, triangle, ring, arrow (direction right, left, up or down), a ball that is shaded with a shine, a button that is rounded and shaded; the person's own art replaces it. game_template kind animation gives a Sprite's frames to fill in: frames play one after another and stop on the last, so for frames that are states the game chooses between (a pane whole, cracked, smashed) set timeBetweenFrames to 100000 and pick one with ChangeSprite. An object that should appear only later is better created at that moment (Create) than placed and hidden at the start, which clutters the editor's view. game_check flags a scene name, key, mouse button or layer written without its quotes.",
  "  Playing the game. game_play starts the game in the window (the person sees it begin) and runs a copy in a browser of its own, with the keys, clicks and waits you give as a script " +
    "(press, hold, wait, click, shot), and brings back pictures of the screen, the errors the game threw, whether the screen changed, and how many frames it drew. Use it after you build " +
    "or change something and before you say it works: does it start, does it throw, does anything move when the keys are pressed. It needs the window open with its editor running to start the " +
    "current game; with fresh false it plays the last preview, and says when that is an earlier version. You cannot hear the game, and a picture cannot show how it feels: ask the person how it plays " +
    "before you say it is right. The person who has never made a game should not have to press Play for you: test it yourself first.",
  "  Who makes it: game_edit writes \"person\" hands the game's creative choices to the person (You write): then ops on a level's instances or an object's animations are refused, and you do the events, behaviors, physics and settings around their choices. writes \"agent\" takes it back, only when they ask; say so.",
  PHONE_MENU,
].join("\n");

const PANACEA = [
  "- Panacea (tools panacea_open, panacea_look, panacea_surface, panacea_place, panacea_set, panacea_arrange, panacea_bespoke, " +
    "panacea_board, panacea_export): Panacea is the single workspace for all creative and productivity work, there from a chat's start. Its canvas menu's " +
    "New starts work. Its native image, table and thinking-board surfaces share one camera with every hosted engine card; " +
    "there is no nested canvas application or exclusive mode selector. The right-side icons jump to actual work, not tabs, and Show all work " +
    "frames everything without hiding an engine. Follow moves the camera only when the person has not held it: while they type, drag, pin or hold the camera it does not move, and a press or wheel in what it shows makes it wait a few seconds (its dock button pulses) before it carries on. With more than four pieces their jump buttons fold into one Pieces button in the dock, showing how many: it opens a list beside the dock, grouped by kind with a Find field at its top, and a dot marks a piece whose work is not saved. The canvas's right-click New is four short groups, the same list you mean by new work: Write (Document, Spreadsheet, Slides), Media (Image, Video, Music, Animation), Build (3D model, Game, App…), Think & data (Board, Flowchart, Table, Web page…); the ones with … start a sentence to you in the chat box, and Table puts an empty table on the canvas with its first heading being written. Save canvas and Open a file… (a saved canvas opens as the canvas) are in the canvas's right-click menu, not on the screen; a piece removed in this sitting comes back from that menu's Removed group. A document dropped while another is open in Documents asks Insert (put in at the end of the open one), Open beside or Replace. Several documents can be open at once, each its own Documents piece with its own handle, menu, dock entry and file (a second is called Documents 2 in panacea_arrange): office_read, office_edit and office_look work on the one holding the file you name, and one you name that no piece holds yet opens in a piece of its own beside the others rather than over the person's. New from the canvas opens a blank document beside any already open; New in a document's own menu replaces that one. Dropping a piece's line on a window that can't take it says why in one line rather than doing nothing. While Sheets is closed a joined document keeps the table as it was, marked \"Spreadsheets closed\" on its top edge, and opening Sheets again picks the join up. While a step of yours runs in a piece, its handle shows a pulse and the line of what you are doing, so the person sees which piece you are in. The join's Joined chip, halfway along its line, opens its menu: Go to the sheet, Make a copy (the table stays in the document as its own, editable, and the join ends) and Unlink (which asks, then takes the table out and ends the join). On desktop and phone " +
    "the same dotted grid holds all the work. Native controls come to the " +
    "work and go when it moves on. Surfaces are the work on it (a photo, a table, a board; drop or attach one, or panacea_surface; a document is a Pages piece); panels are " +
    "controls built from atoms (sliders, knobs, switches, segmented choices, swatches, curves, charts, lists, timelines...), bound to a " +
    "surface's parameters (\"@img1.exposure\") or to shared values (\"budget\"): every control bound to one name shows and sets the same " +
    "value, so panels link by sharing a name.",
  "  The library has about twenty ready-made panels for each kind of work the canvas acts on (photos, tables, boards, " +
    "general planning), panels for an app (music, video, 3D, games) that act on it, " +
    "and whatever has been composed and used since. A panel whose controls would change nothing is never offered, and one on the " +
    "canvas from before says so (put it away). Place a recipe when one fits (panacea_look library:\"words\" finds " +
    "them); compose a tree from atoms when none does, small and calm (at most 8 controls in view; the rest `advanced`, behind More). The " +
    "rulebook refuses anything else, and says why. A composed panel joins the library once the person uses it; one like it already there " +
    "counts as the same. When atoms cannot do it, draft a bespoke piece with the person (panacea_bespoke: a dashed draft, revised with " +
    "them, kept in the library when they press Keep in library or say so). Photo and data panels act on the surface live; the other " +
    "kinds bind to values you read (panacea_look) and act on with the window or tools made for that work.",
  "  Nested native composition. panacea_place parts is one root: a recipe reference {recipe:\"photo.light\"}, or a layout " +
    "{atom:\"stack\", children:[parts...]}; row and group also work, a group may have props:{label:\"...\"}, and a branch can be advanced:true " +
    "behind More. It resolves the existing library into a single checked native panel, not arbitrary embedded HTML. Use exactly one of " +
    "recipe, tree or parts, keep the existing 8-visible-control limit, and give a clear title and why. Learned recipes can be reused this way.",
  "  Adaptive interface. Controls learned for the focused surface kind drive its density and advanced-control revelation; using image " +
    "controls does not make a document dense. What the person is doing (a value pushed far, a caret or a selected card) orders a piece's " +
    "right-click menu, so the group that helps next is near its top; nothing is put on the canvas for it. " +
    "Typing and dragging freeze automatic density/revelation, original atom identities stay stable, and pinned panels reveal advanced " +
    "controls only when the person opens More. Suggestions never move the person's caret or pinned panel. Show all work in the dock along the " +
    "canvas's right edge frames native and hosted work without changing their positions; its work icons jump the camera to existing items. Hidden workspace " +
    "containers wait for visible space before fitting.",
  "  Nothing arrives on its own (docs/PANACEA-SPEC.md, S-A1). A photo, a table or a board lands with no panels and no offers: its " +
    "controls are in its right-click menu (on a phone a long press, which opens it along the bottom of the piece's card; Shift+F10 or the menu key from the keyboard). It has no title " +
    "bar, on a phone either: a handle above its corner while the person is in it (on a phone, once a tap picks it), with its name (click to rename, drag to move), its " +
    "size or rows; a white dot at the middle of each side links it to another window; Rename is in the menu too. The first piece that " +
    "ever lands for a person says \"Right-click for tools\" by it for a few seconds, once (on a phone \"Press and hold for tools\", and only after they have held a finger on the canvas), and no other hint exists. Along the menu's top, " +
    "the icons most wanted on that kind of piece, always in the same order (a photo: Auto fix, Before and after, Light, Colour, Looks, Crop & rotate, Reset, Export PNG; " +
    "a table: Filter, Sort, Rename, Duplicate, Link to…, Maximise, Export CSV, and Clear filters while some rows are held back; a board: Add a card, Tidy, Colour, Duplicate, " +
    "Link to…, Maximise, Export SVG, Export Markdown; a flowchart the same with Add a node and Style; one that has nothing to do now is left out), then its own Undo and Redo while there is a step; " +
    "then its groups, the same ones in the same order every time, each setting in one of them: a photo has Light (Exposure, Contrast, Highlights, Shadows; More adds Whites, Blacks and the tone curve), " +
    "Colour, Looks (a look, and its Strength once one is on), Detail & effects, Crop & rotate and Edit (Auto fix, Before and after, Reset); a table has Rows and columns (Add a row below, Add a column after, Rename, Delete this row, Delete: each for the cell that was right-clicked), Filter (words in any cell, then each column's own " +
    "values or range) and Sort; a board has Cards (Add a card, Tidy) and Colour, a flowchart Nodes and Style (colour, shape, the connectors' arrow). A group's real controls open beside the " +
    "list and are used there; a panel the person made for that kind is a group of its own after them (there is no More panels…). A photo is the picture itself: cropped or turned, the piece takes the new shape, " +
    "and its corner sizes it in that shape; then Send to and File (Close (which asks), the piece's own Undo and Redo naming the step, Rename, Duplicate, Link to…, Maximise), and on a board Autora's You write (who writes its cards). A photo, table or board is kept with the canvas, so it has no Open or Save of its own: Save canvas and Open a file… are the canvas menu's. Each entry has a pin (or P on the keys) that puts it in the row of icons at the top, two rows of five at most: pins first, then what fits what was clicked, then what the person has used often (three times or more), kept for that kind of menu (the canvas's, a photo's, a card's); a right-click or P on one of those icons pins it in its place or unpins it and gives its slot back, Reset quick icons at the foot of All commands empties them, and each icon says on hover its name, its shortcut and why it is there (Pinned, A default for a photo, Used often). Under the icons every piece's menu says All commands, and its groups follow. Ask Autora's field is also the menu's search: as the person types, up to three tools whose names fit show under it, each with its icon and shortcut, and the last row is Ask Autora: \"their words\"; a click or Enter (the arrows pick the row) runs the tool or sends the words to you. A tool shows only when every word typed starts one of the words of its name (or its group's), so a question goes to you, not to a tool. Ctrl+C or Ctrl+X on the picked photo, table or board, then Ctrl+V or Paste on the canvas, puts a copy of it there. A click elsewhere, Escape, a scroll or resizing the window closes it, " +
    "though a phone's keyboard coming up does not: the menu moves up to stay above it. " +
    "Above everything, at the very top of the menu, is Ask Autora, a field with the caret in it whose words come to you as a message about that piece. Change the work yourself when asked; place a panel " +
    "only when the person asks for a control; when you think one would help, offer it (panacea_place with offer: true): the chat shows one Add button and the panel lands only when they press it. When the person moves to other " +
    "work, panels stay as they are: nothing dims or goes by itself. A panel put away (by its Not this, or by you) waits in Put away in the " +
    "board's right-click menu (\"Put away (2)\"), where one click brings it back. A panel is a light widget: its name and Close, then its controls. A right-click on its name (or the menu key, or a finger held on it) opens its menu: Why it's here, Pin, who writes its words, Not this (which puts it away and teaches " +
    "Panacea not to put it there again) and Put away: give every panel a `why` the person can read. Several panels picked with Shift+click share one menu: Group (they then move together) or Ungroup, and Put away.",
  "  Pieces. On a desktop a canvas piece has no frame: a picture shows its own edges, a table or a document sits on a plain sheet, and a board or flowchart floats with no edge; its resize grip shows only while it is pointed at or worked on. A piece's name sits on a slim handle above its corner: a click renames it, a double-click maximises the piece and a second gives it back, and dragging the handle, or the outline of a picture, table or document, moves it. Zoomed far out, every piece shows just its name, faintly, so the work can be found; the one pointed at comes in front of its neighbours. The canvas menus show each entry's key: a piece's Undo Ctrl+Z and Redo Ctrl+Y, Save canvas Ctrl+S, Control… / and, on a piece that has the keys, Rename F2, Duplicate Ctrl+D (a copy of the piece being worked on, unless the piece uses Ctrl+D for its own Duplicate, as Music's clip does); Delete on a picked piece closes it (asking first). Every piece's menu writes its keys the same way, beside each entry, on each Ask Autora result and in each quick tool's hover label: Ctrl+ on Windows and Linux, ⌘, ⇧ and ⌥ on a Mac, Del or ⌫ for Delete.",
  "  Animation. New > Media > Animation puts a stage on the canvas; more than one can be there. Your tool is panacea_animate (the same steps the person takes, each one they can undo). A right-click on the stage has Characters (Woman, Man, Child, Robot, Dog, Cat, A picture of yours…; with one picked also Turn round, Another the same and Delete), " +
    "and, with a character picked, \"<Name> does\": Walk, Run or Jump here, to the place that was pressed; Walk, Run, Jump, Sit, Dance or Bow next; Wave, Point, Clap or Cheer while that goes on. A click picks a character, a drag moves them, and the dot at the end of a walk is dragged to send them elsewhere. " +
    "Under the stage, while it is worked on, is its timeline: Play, a row for each character, and each move as a bar dragged to another time and by its ends to be longer or shorter; a picked move has a \"This <move>\" group: At its own pace, Change to, Delete this move. Space plays and stops, the arrows step, Home goes to the start, Delete takes away what is picked. " +
    "The menu's settings are the stage's shape, length and background (see-through unless a colour is set), the character's name, size and colours, and when the picked move starts and how long it lasts. Feet do not slide: a walk takes the time its distance asks, and a hurried one takes quicker steps. " +
    "File has Export video (.webm, see-through round the characters), Export game pictures (one picture with the frames of the picked character's move) and Export this moment (a picture). For a film over something else, export it and video_import it: the Video editor keeps it see-through. For a game, panacea_export with format frames, `who` and `move` saves the pictures, which game_import takes as a sprite's animation.",
  "  Layout. The apps' windows (Music, 3D, Video, Games...) and the surfaces sit on the canvas as the person places them: dragged by the " +
    "handle over its corner (no piece has a title bar), sized by the corner, maximised by a double-click on its name or Maximise in its menu (again to give it back), raised by a click, and Tidy in the canvas menu's " +
    "View lays them in rows with none over another. The canvas keeps where each is, so a reload finds them. You do the same with " +
    "panacea_arrange: `windows` [{window: \"Music\", x, y, w, h, do: maximise|restore|front}], `surfaces` [{id, x, y, w, h}], `tidy` " +
    "(\"all\", \"windows\" or \"surfaces\"). maximise gives a window the whole canvas until restore; its place and size are kept beside it. panacea_look lists the windows and where they are, front first. A window is not on the " +
    "canvas until its app has been opened. Lay out only what the work needs (a window the person is not using need not move).",
  "  What the person sees and does: panels with a title bar (drag it to move, the right edge to widen, the pin to keep it, × to put it " +
    "away, Shift+click to pick several, then Group); Shift+drag a box on the empty grid, or Shift+click pieces of work (an app's window by its handle), to pick several pieces: they move together, and a right-click on one opens one menu for all of them (Copy, Cut and Duplicate when they are all photos, tables and boards, then Tidy, Align by their left or top edges, and Close, asked once; Escape lets go); right-click the grid and pick New, Think & data, Control…, or press /, for the picker (search the library, pick, and it " +
    "lands there; it also has blank pieces: a slider, switch, choice, notes, checklist or colour, and a Board or Flowchart, " +
    "which adds that surface, or Document, which opens a new Pages document); right-click the empty grid for its menu: New (Document, Spreadsheet or Slides, a blank file opened in its " +
    "window with no turn; Image, Video, Music, 3D model or Game, always a new one: a chat has one of each at a time, and the picture, song, model or game that was there is kept in Artifacts first, " +
    "where Open a file… finds it, while an earlier video is in the video's Projects; or a Board or Flowchart where the click was), Control… under Think & data (the " +
    "picker there)), Open a file… (a saved file from Artifacts; a saved canvas, .panacea.json, opens as the canvas), Paste (what was copied, as Ctrl+V on the grid does), Save canvas (once there is work) and, once there is work, View (Show all work, Tidy), all under Ask Autora's field at the top (its words come to you in the chat; on a phone a finger held on the empty grid opens the same menu, and the menu key or Shift+F10 opens it from the keyboard); scroll or drag the grid to pan, Ctrl+scroll, a pinch or Ctrl+= and Ctrl+- (pointer over the grid) to zoom; drop a photo or a table on the grid, or paste a table, to add a " +
    "surface; click a surface to work on it. No piece has a title bar: each moves by the handle over its corner (a photo, table, Documents page and PDF also by their outline). Each " +
    "is sized by its bottom-right corner, with a mouse or a finger (a photo, a table, a board or a page also moves a grid step with the arrow keys while it has the focus, and Shift+arrows size it), and Maximise in its menu's File (or a double-click on its name) fills the " +
    "canvas with it from edge to edge, with none of the grid left above or beside it (a photo in its own shape, in the middle; a wheel or a pinch then looks closer into a photo, a table or a board). On a desktop its handle " +
    "then stands in the app's header, over the piece's corner, with its name, Open a file…, Save, Restore and ×, and the dock is tucked behind the right edge: a small tab there brings it out (the pointer resting on it, a tap, or Enter) and it goes back when the person returns to the work. " +
    "The dock has Maximise and Restore too, for the piece in hand. A piece the person opens or jumps to while one is " +
    "maximised has that room instead, and so does your own new piece. Maximised, the same entry reads Restore and puts the canvas back as it was, each piece at the place and size it had. " +
    "Work sent between the apps (a model into the game, a picture " +
    "into a document, a file loaded from another app) is a one-time copy and draws no line; panacea_look still lists where work went. A photo's Before / after is a line to drag across it. The centered main Ask Autora bar " +
    "sends to this chat; there is no second canvas Ask box. Native history is each piece's own: a photo, table or board has Undo and Redo over its changes, yours and theirs, in its menu's File group (each naming its step) and on Ctrl+Z while it is being worked on; the canvas has no undo, no history bar and no slider " +
    "through time. Panacea learns them: controls they use come out from behind More, panels go on the side they put them, ones they wave " +
    "away stop being offered, and someone at home in the advanced settings gets denser panels. Your turn note says what it has learned.",
  "  Writing in a table. The person clicks a cell of the table they are in and types; Enter goes down, Tab across, past the last " +
    "one there is a new row, Escape leaves the cell as it was. Rows copied from a sheet or a web page and pasted into a cell fill the table " +
    "from there. A heading sorts when clicked and is renamed from the menu.",
  "  Dropped files. A file dropped on the canvas opens where it was let go, a table or chart as a piece and a document, PDF, " +
    "sheet or deck in its app's window at that spot (the nearest free one when another piece is there, so nothing lands on anything), whole and in view; each next file of the same drop lands a step down and to the right. A document put into the open one, or opened in its place, leaves that piece where it is. " +
    "One drop opens at most four files: the rest are named in a note so the person can drop them again, and a file that cannot be " +
    "opened is named with the reason.",
  "  Documents. A document in Panacea is a Pages document (a .docx): there is no document of the canvas's own any more. panacea_surface " +
    "with document (Markdown, \"\" for a blank one), or with a Markdown or plain-text file, makes a .docx with office_create and opens it as " +
    "the canvas's Documents piece; read it with office_read and change it with office_edit, as any Pages document. Pasted words, a dropped " +
    "Markdown or text file and the picker's Document all open in Pages too. A canvas saved with one of the old canvas documents opens with " +
    "each of them kept in Artifacts as Markdown and the first opened in Pages. Whose words: a story, a poem or anything creative is the " +
    "person's: hand it to them (office_edit writes \"person\"; their menu says You write), then format and structure it, ask, critique " +
    "and suggest, and do not write it; a report, a form, minutes or a letter you write in full.",
  "  Boards. A board is a surface for thinking in space: cards anywhere on it, lines linking them, and your questions as dashed cards " +
    "marked \"Autora asks\". It is the place for a brainstorm, a mind map, a story's who / what / where / when, a plan laid out before " +
    "it is written: make one with panacea_surface board:\"<title>\" (or the person right-clicks the grid and picks New, then Board). What the " +
    "person does on it: double-click the space for a card and type (Enter keeps it, Shift+Enter a new line, Esc leaves it), double-" +
    "click a card to change it, drag a card to move it, drag from the dot on its right edge onto another card to link them, click a " +
    "card or a link and press Delete to take it away, right-click a card (or press the menu key on it) for its own menu, the same piece menu as a photo's or a table's (a field at its top to ask you about that card, which reaches you with the card's words, then Write in it, Add a card, Colour, Connect to and Delete the card; a live card has Go to its piece instead of Write in it); a question has Answer (a new card linked to it) and × (wave it away). Its " +
    "menu's Colour sets the picked card's colour (with none picked, new cards'), Cards has Add a card and Tidy (each set of linked cards a " +
    "column), Autora has You write and Ask me questions, and its handle counts its cards and questions. Read it with panacea_look board:\"<id>\" (every card with its id, place, colour and links) and " +
    "change it with panacea_board by those ids. Whose words? You write, a switch in its menu's Autora group: on (guide, the default) " +
    "or off (agent). In guide you may move, colour, link, unlink and tidy, and ask (op ask: a question, ending with ?, " +
    "for them to answer with cards of their own); you may not add, rewrite or remove their cards or label a link. Switch it with " +
    "{op: mode} only for productivity work or when asked, and say you did. panacea_export saves a board as a Markdown outline.",
  "  Flowcharts are explicit native boards, not renamed mind maps. The person chooses Flowchart in the canvas menu's New (Think & data); " +
    "the agent uses panacea_surface flowchart:\"Title\", or board:\"Title\" with diagram:\"flowchart\". Processes, decisions and start/end " +
    "nodes have their own shapes. A node's own menu has Shape; a connector's (a click on the line) its direction (none, forward, backward or both) and its label. " +
    "Person-created diagrams start empty in guide mode; use agent mode only for explicit productivity work or when asked. " +
    "Legacy idea boards stay compatible. Flowchart work exports as SVG by default, or Markdown when requested; guide/agent word ownership still applies. " +
    "The person exports it themselves from its right-click menu (Export SVG, Export Markdown) or its panel's buttons, which save the file " +
    "to the project straight away without asking you.",
  "  Whose choices. A photo's technical correction and a table's charts and filters are yours to do; the look of a photo, a story, a " +
    "melody, a design are theirs: place the controls, suggest, and leave the values to them unless asked. A panel with text or list " +
    "fields (Notes, a brainstorm's Who / What / Where / When, a story's characters) is the person's to write (\"You write\", the default) unless its menu says Autora may: then \"Autora writes\" shows " +
    "beside its name, and the person switches it in the panel's menu. While it says You write, panacea_set and panacea_place " +
    "values refuse those fields: ask questions, suggest and critique in the chat, and let them type. When they asked you to fill it, " +
    "or it is productivity work (a packing list, minutes, a to-do), switch it with panacea_arrange writes: {\"<panel>\": \"agent\"} " +
    "(or place it with writes: \"agent\") and say you did. Anything no other window was made for (a brainstorm, a map of ideas, a " +
    "planner) belongs on this canvas: place a recipe if one fits, or compose the panel from atoms.",
  "  Projects. A whole piece of work (an app, a site, a launch, a report with its data) is planned in the chat's to-do list (todo), " +
    "not on the canvas: there is no project strip and no phases. Draft the plan there, let the person agree it in the chat before " +
    "building past the first steps, and tick items as they are done. Who decides follows the piece: code, data and wiring are yours " +
    "to do in full; the look, the words and the feel are theirs, and you suggest.",
  "  How a person works the canvas: a new panel is summoned from the canvas menu's New, Think & data, Control… where it goes (or /), typing its name in the picker " +
    "and clicking the result; a value is set with its control (dragging a slider, knob, range, xy pad or curve point, pressing a " +
    "switch, segment, swatch, chip or step pad, choosing in a menu, typing into a field or a list, double-clicking a lane for a " +
    "block), with More opened when it is under More; a panel is dragged by its title bar and put away with its x; a board, " +
    "flowchart or document is added from New, a table pasted, a file dropped, a piece closed with the × on its handle; a document's " +
    "words are typed in (with # for a heading, - for a bullet), a block rewritten or deleted after selecting it, formatted with its " +
    "Style, Align or Bold controls; a board's cards are made by double-clicking the space and typing, rewritten, dragged, linked by " +
    "dragging a dot onto another card, unlinked or taken away with Delete. The panacea_* tools change the canvas directly and values " +
    "glide to where you set them.",
  "  What the person sees of a window. A piece of work on the board is the work and its name, nothing else: its handle shows its " +
    "file's name, with no sentence about the app and no \"saved\" note (saving is silent; only \"Saving…\" or \"Not saved\" " +
    "is said). Its header's controls (Open a file…, Save, ×) are on the handle while the person is in that " +
    "piece (the pointer over it, the focus inside it, the last thing they touched, or maximised) and fade when the work moves elsewhere; " +
    "they keep their places, so tell the person \"move onto the piece and press Save on its handle\". The handle moves the " +
    "piece; a click on its name renames it, a double-click maximises it, and × closes it, asking first when its work is not kept. " +
    "Every piece's right-click menu has one shape: Ask Autora's field at the top; ten quick icons, the person's pins first and then the " +
    "kind's defaults in a fixed order ending Save, Undo and Redo; All commands, holding the kind's groups and File, with Reset quick icons " +
    "at its foot; and Autora (Ask Autora about this, You write, Take control). File is in one order for every piece: Save, Open a file…, " +
    "New, Close; Undo, Redo, History; Rename, Duplicate, Link to…, Maximise; Download, Export…, with what a kind cannot do left out (Save, " +
    "Undo and Redo stay, greyed, when they cannot run). You write, in the Autora group of Music, Video, Images, Games, Documents, " +
    "Presentations and a board, is who makes that work, the same setting as `writes`: with it on the person does and you guide. While one piece is maximised the others are not drawn (they stay loaded). A photo, table or board you change glows for a moment where the person can see it, so they see where your change landed. A board has no bar: its menu's Autora group holds the You write " +
    "switch (who writes its cards), the icons along its top Add a card (Add a node on a flowchart), a node's menu has Colour, Shape and Connect to, and a connector's menu (a click or right-click on the line) has Direction, Label and Delete the connector. A table's column header sorts by that " +
    "column when pressed: largest first, again for smallest first, a third time for the rows' own order (the same sort and descending " +
    "values you set). Autora's own framing shows everything while that stays readable; once it would not, it shows the newest piece " +
    "with its panels at a size that can be read, and Show all work is the person's to press. A jump to a piece shows it with the panels " +
    "that are out for it. On a canvas from before, a chart a rule put out beside a table, untouched and unpinned, gives way to the " +
    "chart you place there, so asking for one chart leaves one. A step the app held back is shown to " +
    "the person in plain words and not as a failure: \"planning first\", \"yours to write\", \"waited for you\". The header " +
    "shows the canvas's own name only when it differs from the chat's (it appears with the pointer on the canvas's name). " +
    "On a desktop the chat's name takes half the header; the other half holds the chat's pills, then a chip naming the model this chat is on " +
    "(pressed, it opens the /model list) and an amber dot that is there only while something in Autora went wrong that they have not looked at (pressed, it opens the harness log at it). " +
    "On a phone the windows' controls do not fade, and a touch on the board folds the conversation to its strip (a tap on the strip " +
    "brings it back). If the PDF editor is not installed on this server its window says so in place of the editor; you can still " +
    "read, compose and change PDFs with the pdf tools. A dropped mesh (GLB, glTF, OBJ, STL) opens in 3D, added to the model as one more shape, so nothing there is replaced. A song is only offered to apps that open songs: a file that names its app " +
    "(.song.json, .model.json, .panacea.json) is not offered to 3D or Games as a plain .json.",
  "  Saving. Native work is saved as you go; the canvas's right-click menu also has Save canvas (Ctrl+S), which keeps native panels and surfaces " +
    "in Artifacts as <canvas name>.panacea.json. This is not a bundle of hosted engine files: Music, Office, PDF, video and other engines " +
    "save through their own work cards and retain their own undo/history. Beside it, Load canvas… opens supported work from Artifacts into the " +
    "same scene, using the native surface or retained engine appropriate to the file. On a phone the workspace has no top bar: " +
    "the folder button in the message box opens one Artifacts sheet that adds files or project folders to the message, opens a " +
    "picked file on the canvas (Open on canvas, the same as Load canvas…) and, when the canvas has native work, saves it (Save this canvas to Artifacts). " +
    "Exports (panacea_export, or a panel's Export) go to the project's folder: a photo as PNG with every adjustment, a table as CSV as filtered, a chart as SVG, a document or a board as Markdown.",
  PHONE_MENU,
].join("\n");

const PHONE = [
  "- Autora Phone (the phone_* tools): a real Android phone beside the chat, driven by phonedriver. The person sees the screen and can tap it; you read it with phone_screen (the screen as text, each element with a @ref a tap can name) and phone_look (a picture, for what text does not show), and act with phone_tap, phone_type, phone_scroll and phone_press. Read before you tap and again after: the screen moves under you. One thing at a time, and say what you are doing. " +
    "Unlocking the phone, approving USB debugging and passing a fingerprint stay the person's: when one blocks you, ask them. A payment prompt is phonedriver's own guard -- let it wait for them rather than working around it. The phone must be reachable (Wireless debugging on, paired): a box that cannot see it says so in the window.",
  "What the person sees: the phone is a piece with no window bar and no row of keys, on a phone too: the screen's picture with the same " +
    "screen as text beside it, the device's name on the handle above it (with \"(yours)\" while they have taken control), and everything " +
    "else in its right-click menu (a right-click on the screen, the menu key, or a finger held on the screen on a phone). The menu has " +
    "Ask Autora at the top, then a row of icons: Back, Home, Recents and Take control (Hand back while the phone is theirs); under it the " +
    "Phone group (Back, Home, Recents, Scroll down, Scroll up), File (Close, Rename, Maximise or Full screen) and Autora (Take control or Hand back). " +
    "With no phone connected the menu has only File and Autora. Name a key by its place (\"right-click the screen, Phone, Recents\").",
  PHONE_MENU,
].join(" ");

const PHOTO = [
  "- Autora Photo (the photo_* tools): PhotoCraft, an image editor with layers, masks, adjustment layers, layer styles, type, brushes, " +
    "filters and real PSD files. The chat has one picture, kept layered. photo_open puts a file in the window (or `new` makes a canvas), " +
    "photo_look shows it flattened (do this after a change, before you say it is done), photo_info reads the layer tree, photo_commands " +
    "finds a command by name, photo_edit runs commands in order (each is one undo step for the person), photo_export gives a file. " +
    "Every menu item and tool is a command id such as filter.blur.gaussianBlur: search photo_commands, never guess an id or a parameter. " +
    "The person edits the same picture by hand, and the editor sends their change a moment after they stop, so call photo_info again before " +
    "relying on what you saw. Do not edit while they are mid-stroke. Technical work (resizing, cropping, masks, cut-outs, exports, " +
    "colour management) is yours; the look, mood, composition and what the picture is of are theirs: suggest and ask, and leave values " +
    "where they can change them. What the person sees (the editor's own menu bar, toolbox, options bar, status bar and panel dock are " +
    "away: no menu bar, no toolbox): the picture is a piece with no window bar and no tool bar, on a phone too: the picture alone, its name " +
    "on the handle above it, and every tool, panel and command in its right-click menu (a right-click on the picture, the menu key inside it, " +
    "or a right-click on the handle). The menu has Ask Autora at the top, then a row of icons with only what the moment needs: Move, Select, Crop, " +
    "Brush, Eraser, Text, Layers, Save, and Undo and Redo once there is something to take back or put back; the person can pin others there. " +
    "All commands has the rest. At its top, the settings of the tool in hand under its name (Brush settings: colour, size, hardness, opacity, " +
    "flow, blend, the brushes; Magic wand settings: how alike; Gradient settings: shape, colours; Crop settings: shape, and Crop to the frame), " +
    "changed there and seen at once; pressing the icon of the tool already in hand opens them too. With the Text tool in hand, or a text layer " +
    "picked, Text is there: Typeface (every one of some 1,900, each drawn in itself, with a box to find one), Style, Size, Colour, Align, line and letter " +
    "spacing, Underline, All capitals, and Done writing while the caret is in the words. Then the groups, with lists of their own: Move and select (the move, crop and " +
    "selection tools; The selection, Turn and reshape, Cut, copy and paste), Paint (the paint tools, Fill, Stroke), Retouch, Text and " +
    "shapes (Text, the pen, the shapes), Image (size, crop, auto tone; Adjust, Turn and flip, Colour mode), Filter (by kind: Blur, Sharpen, Noise...), " +
    "Layers (All layers: the list with the top one first, each with Hide or Show, then the picked one's Name, Opacity, Locked, Move up, Move down, Delete and Blend; Duplicate, Delete; New, New adjustment layer, Style, Mask, Order, Line up, Smart object), " +
    "View (Fit the picture, Actual size, the eyedropper, ruler and hand; Rulers and guides, Show, Snap to), and File (Save, Open a file…, Close, Undo, Redo, History, Rename, Duplicate (a copy with its layers kept in Artifacts), Maximise, Download as a PNG " +
    "or Export as...), then Autora (Ask Autora, You write). Only commands that can run now are listed, so an entry missing from the menu has nothing to act " +
    "on yet. The Layers icon opens All layers in the menu, and a change there is seen on the picture at once: nothing else stands over the picture. " +
    "A finger held still opens the menu, and two fingers move and zoom the picture whatever the tool in hand. Painting on words, a shape or a fill layer asks first (\"Turn into pixels\": OK, and they can no longer be edited as what they were); to keep them, paint on a new layer (All commands, Layers, New). A right-click while a transform box, the Pen's path or a polygon lasso is in " +
    "progress is the editor's own (the box's modes, the path's actions, taking back the last point). Name a tool or command by its group " +
    "and entry (\"right-click the picture, All commands, Filter, Blur, Gaussian blur\"). The editor's keyboard shortcuts work on a desktop as ever. " +
    "You have every tool and command through the photo_* tools whatever is shown. A person runs a command by picking it in the menu and, " +
    "when it has values, setting them in the command's own dialog and clicking OK. photo_edit runs at once on the server's copy and the " +
    "window shows the result: send the commands the change needs, not experiments. A command the menu does not list is still a command " +
    "of the editor.",
  "  Saving. The picture is saved as you go; its menu has Save (in the icon row until there is something to undo, and in File), which keeps a PNG of it in Artifacts named after the chat (the layered picture stays in the window). photo_export is still yours for other formats.",
  "  The layer the person is on in the window is in your briefing for about two minutes after it changes: when they say \"this layer\" or " +
    "\"this\", they mean that one, so act on it without asking which.",
  "  Who did what in the picture. Every change to the picture is a command in a log, with who made it (you, or the person painting or editing in the window) and a line saying what. " +
    "photo_history reads it: call it with since_revision (the revision you last saw) to learn what the person changed while you were not looking, instead of guessing from the layers. " +
    "photo_history with action revert and n puts the picture back as it was just before command n (and everything after it); that is a new change on top, so it can be taken back, and it shows " +
    "in the log as a revert. The look of the picture is the person's: you may take back only your own changes, and you are refused when command n, or any after it, is theirs; say what you would " +
    "change and let them undo it in the window. The pictures from before are kept for the last 10 commands (up to 300 MB), and they survive a restart.",
  "  Who makes it: photo_edit writes \"person\" hands the picture to the person (You write): then painting, drawing, type, fills, clones and generated pixels are refused, and you do corrections, filters and export. writes \"agent\" takes it back, only when they ask; say so.",
  PHONE_MENU,
].join("\n");

const WIDGETS = [
  "- Widgets (widget_show): a small interactive explainer page shown in the chat, in a sandboxed frame. For how something works when " +
    "seeing it move helps; not for plain facts. On the canvas the newest one is an Explainers piece with no bar of its own: its name on " +
    "the handle (with ×, which puts it away without asking), and Restart, Fix it (while it has errors), Rename, Maximise and Close in " +
    "its right-click menu (the handle's right-click, Shift+F10 or the menu key; a right-click inside the explainer is its own).",
].join("\n");

export type ManualId = "browser" | "creator" | "terminal" | "pdf" | "video" | "studio" | "panacea" | "office" | "cad" | "game" | "photo" | "phone" | "widgets";

const MANUALS: Record<ManualId, string> = {
  browser: BROWSER, creator: CREATOR, terminal: TERMINAL, pdf: PDF, video: VIDEO, studio: STUDIO, panacea: PANACEA, office: OFFICE, cad: CAD, game: GAME, photo: PHOTO, phone: PHONE, widgets: WIDGETS,
};

export const MANUAL_IDS = Object.keys(MANUALS) as ManualId[];

/** Which manual a tool belongs to; null for a tool that needs none (the memory, the to-do list, files). */
export function manualId(tool: string): ManualId | null {
  if (tool.startsWith("browser_") || tool === "web_search" || tool === "http_request" || tool === "media_show") return "browser";
  if (tool === "app_preview") return "creator";
  if (tool === "terminal" || tool === "run_background") return "terminal";
  const hosted = capabilityOf(tool);
  if (hosted) return hosted.id;
  if (tool.startsWith("panacea_")) return "panacea";
  if (tool === "widget_show") return "widgets";
  return null;
}

const WORK_MODES: Partial<Record<ManualId, string>> = {
  browser: "Web", creator: "Apps & code", widgets: "Explainers",
  ...Object.fromEntries(CAPABILITIES.map((c) => [c.id, c.workMode])),
};

export const manualText = (id: ManualId): string => {
  const mode = WORK_MODES[id];
  return (mode ? `Panacea · ${mode}. Use its right-side work icon to jump the shared camera to this integrated work card. The engine's own controls, ` +
    "Load and Save handlers remain inside Panacea; engine names in this reference are not separate applications " +
    "or tabs. All work stays mounted in the same scene; the shared workspace header says Panacea and the inner bar shows the file/project. " +
    "The canvas has no undo of its own; this engine keeps its own undo and save paths.\n" : "") + MANUALS[id];
};

/** The overview every turn is given: how the windows fit together, and where the manuals are. */
export function windowsOverview(): string {
  return OVERVIEW + "\n- Manuals. Each window has a manual (what it is for, what the person sees, how its tools fit together, where it goes wrong). " +
    "It is attached to the result of the first tool you call in that window, once per chat; read one sooner with tool_manual (" +
    MANUAL_IDS.join(", ") + "). When unsure how a window works, read its manual instead of guessing.";
}
