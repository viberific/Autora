/**
 * What is left of the canvas's own document, retired (docs/PANACEA-SPEC.md, S-D2; decided 2026-12-12): a canvas saved with
 * one still opens, and server/panacea.ts retireDocuments turns each into Markdown for Pages. Nothing edits one any more,
 * so this reads the saved tree as plain JSON, with no editor behind it.
 */

/** Who writes a piece's words: the person (`guide`) or Autora (`agent`). Boards and documents in Pages use it (S-G1). */
export type DocMode = "guide" | "agent";

/** A canvas document as it was saved: its tree, kept only until it is moved to Pages. */
export interface DocState {
  json: unknown;
  mode: DocMode;
}

type Node = { type?: unknown; text?: unknown; attrs?: Record<string, unknown>; marks?: Array<{ type?: unknown; attrs?: Record<string, unknown> }>; content?: unknown };

const kids = (n: Node): Node[] => (Array.isArray(n.content) ? (n.content as Node[]).filter((c) => c && typeof c === "object") : []);

/** A saved document, or null for anything that is not one. */
export function readDocState(raw: unknown): DocState | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as { json?: unknown; mode?: unknown };
  const json = r.json as Node | undefined;
  if (!json || typeof json !== "object" || json.type !== "doc") return null;
  return { json, mode: r.mode === "agent" ? "agent" : "guide" };
}

function inline(n: Node): string {
  let s = "";
  for (const c of kids(n)) {
    let t = c.type === "hard_break" ? "  \n" : typeof c.text === "string" ? c.text : "";
    const marks = new Set((c.marks ?? []).map((m) => m?.type));
    if (marks.has("code")) t = `\`${t}\``;
    if (marks.has("strike")) t = `~~${t}~~`;
    if (marks.has("strong")) t = `**${t}**`;
    if (marks.has("em")) t = `*${t}*`;
    const link = (c.marks ?? []).find((m) => m?.type === "link");
    if (link) t = `[${t}](${String(link.attrs?.href ?? "")})`;
    s += t;
  }
  return s;
}

const textOf = (n: Node): string => (typeof n.text === "string" ? n.text : kids(n).map(textOf).join(""));

function block(n: Node, prefix = ""): string[] {
  switch (n.type) {
    case "heading": return [`${"#".repeat(Math.min(6, Math.max(1, Number(n.attrs?.level) || 1)))} ${inline(n)}`];
    case "paragraph": return [prefix + inline(n)];
    case "code_block": return ["```", textOf(n), "```"];
    case "horizontal_rule": return ["---"];
    case "blockquote": return kids(n).flatMap((c) => block(c)).map((l) => `> ${l}`);
    case "bullet_list":
    case "ordered_list": {
      const lines: string[] = [];
      kids(n).forEach((item, k) => {
        const mark = n.type === "bullet_list" ? "- " : `${k + 1}. `;
        kids(item).forEach((c, i) => lines.push(...block(c, i === 0 ? mark : "  ")));
      });
      return lines;
    }
    default: return [];
  }
}

/** A saved document's tree as Markdown: headings, lists, quotes, code, rules and bold, italic, struck, code and links. */
export function toMarkdown(json: unknown): string {
  const doc = json as Node;
  if (!doc || typeof doc !== "object") return "";
  return kids(doc).map((n) => block(n).join("\n")).join("\n\n");
}
