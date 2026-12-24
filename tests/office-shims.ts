/**
 * The office editors' shims (office/shim/), for the tests that run them against a stand-in page or read a rule out of them.
 * `SHIMS` is what office/vite/editor.mjs puts at the top of every editor's page, in its order; `standIn` is such a page.
 */
import assert from "node:assert/strict";
import { shim as read, SHIM_NAMES as names } from "../office/shims.mjs";

const script = (file: string) => `<script>${read(file)}</script>`;
export const SHIMS = names.map(script).join("");
/** One editor's own shim ("docs.js"), which the build puts after those. */
export const appShim = (app: "docs" | "sheets" | "slides") => script(`${app}.js`);

/** A rule cut out of the shims, between the comments `name:begin` and `name:end`, as a function returning `ret`. */
export function rule<T>(name: string, ret = name): T {
  for (const file of names) {
    const found = new RegExp(`/\\* ${name}:begin \\*/([\\s\\S]*?)/\\* ${name}:end \\*/`).exec(read(file));
    if (found) return new Function(`${found[1]}\nreturn ${ret};`)() as T;
  }
  return assert.fail(`no shim marks ${name}:begin and ${name}:end`);
}

/** An entry of office/shim/menu-map.js: a piece's own by its name ("@save"), a command of the editor's, or a group inside a group. */
export interface MapEntry { id: string; label: string; icon: string; key?: string; says?: string; was?: string; items?: undefined }
export interface MapGroup { name: string; icon: string; items: (string | MapEntry | MapGroup)[]; tab?: string; hush?: string | string[]; label?: undefined }
export interface MenuMap { groups: MapGroup[]; defaults: string[]; first: Record<string, string[]>; lists: string[]; leave: RegExp[] }
/** What is in the right-click menu of each editor, as the shim says it. */
const MAPPED = (() => {
  const window: { __autoraMenuMap?: Record<"docs" | "sheets" | "slides", MenuMap>; __autoraMenuSay?: (id: string, label: string) => string } = {};
  new Function("window", read("menu-map.js"))(window);
  return window;
})();
export const MENU_MAP = MAPPED.__autoraMenuMap!;
/** How the menu writes one of the choices of an editor's own list. */
export const choiceInWords = MAPPED.__autoraMenuSay!;
/** Every entry under a group, with the way there ("Table > Size"). */
export function entriesIn(group: MapGroup, path: string[] = []): { id: string; label: string; icon: string; path: string; says?: string; was?: string }[] {
  const here = [...path, group.name];
  return group.items.flatMap((it) => typeof it === "string" ? [{ id: it, label: it, icon: "", path: here.join(" > ") }]
    : it.items ? entriesIn(it as MapGroup, here) : [{ id: it.id!, label: it.label!, icon: it.icon, path: here.join(" > "), says: it.says, was: it.was }]);
}

/** The commands of a document on the ribbon, by tab, each named as GenOffice names it: menu-map.js finds them by these names. */
const TABS: Record<string, string[]> = {
  Home: ["Bold (Ctrl+B)", "Italic (Ctrl+I)", "Underline (Ctrl+U)", "Strikethrough", "Font color", "Text highlight color", "Bullets", "Numbering", "Align left", "Center", "Align right", "Justify",
    "Increase indent", "Decrease indent", "Line spacing", "Cut", "Copy", "Paste", "Select all", "Find", "Find and replace text"],
  Insert: ["Table", "Picture", "Hyperlink", "Page break", "Chart", "Equation"],
  Layout: ["Size", "Margins", "Orientation", "Columns", "Breaks"],
  References: ["Table of contents", "Insert footnote"],
  Review: ["Add a comment on the selection", "Track changes", "Spelling"],
  View: ["Print layout", "Web layout", "Show/hide the ruler"],
};
const STYLES = ["Normal", "Heading 1", "Heading 2", "Quote"];

/**
 * A page that stands in for GenOffice's document editor, with every shim in it: a ribbon whose tabs open one at a time, the title row's
 * Undo and Redo, and `body` as the document. What is pressed is kept, by name, in `window.__pressed`.
 */
export const standIn = (body: string, { tabs = TABS, head = "" }: { tabs?: Record<string, string[]>; head?: string } = {}) => `<!doctype html><html><head><meta charset="utf-8">${head}</head><body style="margin:0;background:#222">
  <div class="title-row"><button class="qa-btn" title="Undo (Ctrl+Z)">Undo</button><button class="qa-btn" title="Redo (Ctrl+Y)">Redo</button></div>
  <div class="ribbon"><div class="ribbon-tabs"></div><div class="ribbon-body"></div></div>
  <div id="root">${body}</div>
  <footer class="status-bar">status</footer>
  <script>(() => {
    const TABS = ${JSON.stringify(tabs)}, bar = document.querySelector(".ribbon-tabs"), body = document.querySelector(".ribbon-body");
    window.__pressed = [];
    const button = (title) => { const b = document.createElement("button"); b.title = title; b.textContent = title.split(" (")[0]; b.onclick = () => window.__pressed.push(b.textContent); return b; };
    for (const b of document.querySelectorAll(".qa-btn")) b.onclick = () => window.__pressed.push(b.textContent);
    const show = (tab) => {
      for (const b of bar.children) b.classList.toggle("active", b.textContent === tab);
      body.replaceChildren(...TABS[tab].map(button));
      if (tab !== "Home") return;
      const gallery = document.createElement("div");
      gallery.className = "style-gallery";
      gallery.append(...${JSON.stringify(STYLES)}.map(button));
      body.append(gallery);
    };
    for (const tab of Object.keys(TABS)) { const b = document.createElement("button"); b.className = "ribbon-tab"; b.textContent = tab; b.onclick = () => show(tab); bar.append(b); }
    show(Object.keys(TABS)[0]);
  })();</script>
  ${SHIMS}</body></html>`;
