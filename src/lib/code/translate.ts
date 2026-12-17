/**
 * Which reader a file gets, by its name, and the one call that reads it. Every reader runs in the browser as the
 * person types and on the server for the agent and the tests: plain functions of the text, nothing else.
 */
import type { Lang, Translation } from "./model";
import { translateCss } from "./css";
import { translateHtml } from "./html";
import { translateJs } from "./js";
import { translatePython } from "./python";
import { translateEnv, translateJson, translateToml, translateYaml } from "./config";
import { translateGdscript, translateText } from "./lines";

export function languageOf(path: string): Lang {
  const name = path.split("/").pop()?.toLowerCase() ?? "";
  if (/^\.env(\..*)?$/.test(name) || name.endsWith(".env")) return "env";
  const ext = name.includes(".") ? name.split(".").pop()! : "";
  switch (ext) {
    case "css": case "scss": case "less": return "css";
    case "html": case "htm": case "svelte": case "vue": return "html";
    case "js": case "mjs": case "cjs": return "js";
    case "jsx": return "jsx";
    case "ts": case "mts": case "cts": return "ts";
    case "tsx": return "tsx";
    case "py": case "pyw": return "python";
    case "json": case "jsonc": case "webmanifest": return "json";
    case "yml": case "yaml": return "yaml";
    case "toml": case "ini": case "cfg": case "conf": return "toml";
    case "gd": return "gdscript";
    default: return "text";
  }
}

/** Words rather than code: read as paragraphs to edit. */
const isProse = (path: string) => /\.(md|markdown|txt|rst)$/i.test(path) || !/\./.test(path.split("/").pop() ?? "");

/** The English for a file. Never throws: a file a reader cannot follow reads line by line instead. */
export function translate(path: string, text: string): Translation {
  const lang = languageOf(path);
  try {
    switch (lang) {
      case "css": return translateCss(text);
      case "html": return translateHtml(text);
      case "js": case "jsx": case "ts": case "tsx": return translateJs(text, lang);
      case "python": return translatePython(text);
      case "json": return translateJson(text, path);
      case "yaml": return translateYaml(text);
      case "toml": return translateToml(text);
      case "env": return translateEnv(text);
      case "gdscript": return translateGdscript(text);
      default: return translateText(text, isProse(path));
    }
  } catch {
    return translateText(text, false);
  }
}

/** What the page calls the language, for its header. */
export const LANG_NAMES: Record<Lang, string> = {
  css: "Styles (CSS)", html: "A web page (HTML)", js: "JavaScript", jsx: "JavaScript with screens (React)", ts: "TypeScript",
  tsx: "TypeScript with screens (React)", python: "Python", json: "Settings (JSON)", yaml: "Settings (YAML)", toml: "Settings",
  env: "Settings for the computer (.env)", gdscript: "A Godot game script", text: "Text",
};
