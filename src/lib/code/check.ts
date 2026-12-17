/**
 * Whether code still reads: how many places a grammar could not follow. A rewrite the model made is refused when it
 * leaves the file with more of these than it had, and the page marks a file that has some.
 */
import { parser as css } from "@lezer/css";
import { parser as html } from "@lezer/html";
import { parser as js } from "@lezer/javascript";
import { parser as json } from "@lezer/json";
import { parser as python } from "@lezer/python";
import { parser as yaml } from "@lezer/yaml";
import type { Lang } from "./model";

const PARSERS: Partial<Record<Lang, { parse: (s: string) => { iterate: (f: { enter: (n: { type: { isError: boolean }; from: number }) => void }) => void } }>> = {
  css, html, json, python, yaml,
  js: js.configure({ dialect: "jsx" }), jsx: js.configure({ dialect: "jsx" }), ts: js.configure({ dialect: "ts" }), tsx: js.configure({ dialect: "jsx ts" }),
};

/** The places the grammar could not follow (empty for a language with no grammar here). */
export function problemsIn(lang: Lang, text: string): number[] {
  const p = PARSERS[lang];
  if (!p) return [];
  const at: number[] = [];
  p.parse(text).iterate({ enter: (n) => { if (n.type.isError) at.push(n.from); } });
  return at;
}
