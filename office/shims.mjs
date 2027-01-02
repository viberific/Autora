/*
 * Autora's scripts at the top of every Office editor's page, in the order they run: the names are office/shim/shims.json, the files are in
 * office/shim/, and one of them, `menu.js`, is made here (and `learn.js`, below). It is the right-click menu every framed editor draws (src/frames/menu.ts, with its
 * stylesheet), which is TypeScript the PDF editor bundles, as a plain script that leaves `__autoraPieceMenu` behind.
 *
 * Read by the editors' build (office/vite/editor.mjs) and by the tests that run the shims against a stand-in page (tests/office-shims.ts).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
function menu() {
  const css = read("src/frames/menu.css");
  const { outputFiles } = buildSync({ entryPoints: [path.join(root, "src/frames/menu.ts")], bundle: true, write: false, format: "iife", globalName: "__autoraPieceMenu", target: "es2020", charset: "utf8", logLevel: "silent" });
  const code = outputFiles[0].text;
  return `/* src/frames/menu.ts and menu.css, made into a script by office/shims.mjs. */\n${code}\n`
    + `(() => { const style = document.createElement("style"); style.textContent = ${JSON.stringify(css)}; (document.head || document.documentElement).appendChild(style); })();\n`;
}

/** Where a lesson's control is in this editor (src/frames/learn.ts), for Learn mode's ring. */
function learn() {
  const { outputFiles } = buildSync({ stdin: { contents: 'import { answerLessons } from "./src/frames/learn"; answerLessons();', resolveDir: root, loader: "ts" }, bundle: true, write: false, format: "iife", target: "es2020", charset: "utf8", logLevel: "silent" });
  return `/* src/frames/learn.ts, made into a script by office/shims.mjs. */\n${outputFiles[0].text}\n`;
}

/** One shim's text, by its name in office/shim. */
export const shim = (file) => (file === "menu.js" ? menu() : file === "learn.js" ? learn() : read(`office/shim/${file}`));
export const SHIM_NAMES = JSON.parse(read("office/shim/shims.json"));
