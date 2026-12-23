import { Fragment, memo, useState, type ReactNode } from "react";
import { copyText } from "../lib/clipboard";
import { splitImages } from "../lib/images";
import { useMore } from "../lib/more";
import { InlineImage } from "./ImageCell";
import { IconCheck, IconCopy } from "./Icons";

/**
 * The agent's replies, as the Markdown they are written in.
 *
 * Hand-rolled over the subset models actually produce -- headings, lists,
 * quotes, fenced code, tables, emphasis, links -- and built as React elements
 * rather than an HTML string, so nothing in a reply is ever parsed as markup
 * by the browser. It runs over the whole reply on every streamed token, so it
 * has to tolerate half-written input: an unclosed fence is code to the end,
 * an unclosed `**` is just two asterisks.
 *
 * A fence whose language is exactly `detail` is not code but a folded
 * disclosure: its first line is the label on a closed <details> and the rest
 * is Markdown again, so the dense material an agent's colleagues need (a
 * number, a path, a source, a command) sits behind a toggle and the visible
 * words stay short. It works wherever this component does -- thread replies,
 * the forum, notebooks.
 *
 * Memoised on its two props, so a reply that is not the one streaming is
 * never parsed again because something else in the thread changed.
 */
export const Markdown = memo(function Markdown({ text, streaming = false }: { text: string; streaming?: boolean }) {
  return <div className={`md ${streaming ? "is-streaming" : ""}`.trim()}>{blocks(text, streaming)}</div>;
});

type Block =
  | { kind: "p"; lines: string[] }
  | { kind: "h"; level: number; text: string }
  | { kind: "code"; lang: string; body: string }
  | { kind: "detail"; label: string; body: string; open: boolean }
  | { kind: "quote"; lines: string[] }
  | { kind: "list"; ordered: boolean; start: number; items: string[] }
  | { kind: "table"; head: string[]; sides: Side[]; rows: string[][] }
  | { kind: "hr" };
/** The side a table's column stands on: left when it does not say. */
type Side = "right" | "center" | undefined;

const FENCE = /^\s*(```|~~~)\s*([\w+-]*)\s*$/;
const HEADING = /^(#{1,6})\s+(.*)$/;
const BULLET = /^\s*[-*+]\s+(.*)$/;
const ORDERED = /^\s*(\d{1,4})[.)]\s+(.*)$/;
const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/;
/** How far a line is set in, a tab counting as four. */
const inset = (line: string) => line.match(/^[ \t]*/)![0].replace(/\t/g, "    ").length;
/** The line with that much of it taken off. */
const outset = (line: string, by: number) => line.replace(/^[ \t]*/, (s) => " ".repeat(Math.max(0, s.replace(/\t/g, "    ").length - by)));
const isTable = (lines: string[], i: number) => lines[i].includes("|") && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1]);
const TABLE_SEP = /^(?=.*(?:\||--))\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

function parse(text: string): Block[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const out: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];

    const fence = line.match(FENCE);
    if (fence) {
      const body: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith(fence[1])) body.push(lines[i++]);
      const closed = i < lines.length;
      i += 1; // the closing fence, if it has arrived yet
      if (fence[2] === "detail") {
        /* The first line is the label on the toggle; the rest is Markdown in
           its own right. An empty body is a label with nothing behind it yet,
           and an unclosed fence is an open disclosure to the end -- the same
           tolerance the code fence has, because a streaming reply is parsed
           halfway through all the time, and a post whose closing fence never
           arrived must not have its whole body folded away out of sight. */
        const [first = "", ...rest] = body;
        out.push({ kind: "detail", label: first.trim() || "Detail", body: rest.join("\n"), open: !closed });
      } else {
        out.push({ kind: "code", lang: fence[2], body: body.join("\n") });
      }
      continue;
    }
    if (!line.trim()) { i += 1; continue; }

    const heading = line.match(HEADING);
    if (heading) {
      out.push({ kind: "h", level: heading[1].length, text: heading[2].replace(/\s#+\s*$/, "") });
      i += 1;
      continue;
    }
    if (RULE.test(line)) { out.push({ kind: "hr" }); i += 1; continue; }

    if (isTable(lines, i)) {
      const head = cells(line);
      const sides = cells(lines[i + 1]).map((c): Side => (!c.endsWith(":") ? undefined : c.startsWith(":") ? "center" : "right"));
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i].includes("|") && lines[i].trim()) rows.push(cells(lines[i++]));
      out.push({ kind: "table", head, sides, rows });
      continue;
    }

    if (/^\s*>/.test(line)) {
      const quoted: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) quoted.push(lines[i++].replace(/^\s*>\s?/, ""));
      out.push({ kind: "quote", lines: quoted });
      continue;
    }

    if (BULLET.test(line) || ORDERED.test(line)) {
      const list = readList(lines, i);
      out.push({ kind: "list", ordered: list.ordered, start: list.start, items: list.items });
      i = list.next;
      continue;
    }

    const para: string[] = [];
    while (
      i < lines.length && lines[i].trim() && !FENCE.test(lines[i]) && !HEADING.test(lines[i]) &&
      !BULLET.test(lines[i]) && !ORDERED.test(lines[i]) && !/^\s*>/.test(lines[i]) && !RULE.test(lines[i]) && !isTable(lines, i)
    ) para.push(lines[i++]);
    out.push({ kind: "p", lines: para });
  }
  return out;
}

/**
 * A list from line `from` on. What is set in under an item, a blank line or not between, is the item's own and is Markdown again (`blocks`):
 * another list, a step's code, a second paragraph. Models set those in by two, three or four spaces as it comes, so anything two or more past
 * the item's mark counts.
 */
function readList(lines: string[], from: number): { ordered: boolean; start: number; items: string[]; next: number } {
  const ordered = !BULLET.test(lines[from]), MARK = ordered ? ORDERED : BULLET, left = inset(lines[from]);
  const items: string[][] = [];
  const isItem = (line: string) => MARK.test(line) && inset(line) < left + 2;
  let i = from;
  for (; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) {
      // Between two items, or before more of this one. Otherwise the list has ended.
      let after = i;
      while (after < lines.length && !lines[after].trim()) after += 1;
      if (after === lines.length || (inset(lines[after]) < left + 2 && !isItem(lines[after]))) break;
      if (!isItem(lines[after])) items.at(-1)!.push("");
      i = after - 1;
    } else if (isItem(line)) items.push([line.match(MARK)!.at(-1)!]);
    else if (inset(line) >= left + 2) items.at(-1)!.push(line);
    else break;
  }
  return {
    ordered, start: ordered ? Number(lines[from].match(ORDERED)![1]) : 1, next: i,
    items: items.map(([first, ...rest]) => {
      const by = Math.min(...rest.filter((l) => l.trim()).map(inset));
      return [first, ...rest.map((l) => outset(l, by))].join("\n");
    }),
  };
}

/** A row's cells. A pipe in `code`, or written `\|`, is part of its cell. */
function cells(row: string): string[] {
  const parts = row.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "").match(/(?:`[^`]*`|\\\||[^|])*(?:\||$)/g) ?? [];
  return parts.slice(0, parts.at(-1) === "" && !parts.at(-2)?.endsWith("|") ? -1 : undefined)
    .map((c) => c.replace(/(?<!\\)\|$/, "").trim().replace(/\\\|/g, "|"));
}

/**
 * While a reply is still arriving, its words are drawn one element each, so
 * each new word can fade in as it lands -- spoken rather than printed. React
 * keeps every word it has already drawn (same place, same key), so only the
 * new ones animate. Once the reply is done it is plain text again.
 */
function words(text: string, key: string): ReactNode[] {
  return text.split(/(?<=\s)/).map((w, i) => <span key={`${key}w${i}`} className="md-w">{w}</span>);
}

/** Lines of one paragraph, each on its own. */
const broken = (lines: string[], live: boolean) => lines.map((l, i) => <Fragment key={i}>{i > 0 && <br />}{inlineOf(l, live)}</Fragment>);
const blocks = (text: string, live = false): ReactNode[] => drawn(parse(text), live);

function drawn(all: Block[], live: boolean): ReactNode[] {
  const inline = (t: string) => inlineOf(t, live);
  return all.map((b, key) => {
    switch (b.kind) {
      case "p":
        return <p key={key}>{broken(b.lines, live)}</p>;
      case "h": {
        const Tag = (`h${Math.min(b.level + 2, 6)}`) as "h3" | "h4" | "h5" | "h6";
        return <Tag key={key}>{inline(b.text)}</Tag>;
      }
      case "code":
        return <CodeBlock key={key} lang={b.lang} body={b.body} />;
      case "detail":
        return <Detail key={key} label={b.label} body={b.body} open={b.open} live={live} />;
      case "quote":
        return <blockquote key={key}>{blocks(b.lines.join("\n"), live)}</blockquote>;
      case "list": {
        const items = b.items.map((item, i) => {
          const task = item.match(/^\[([ xX])\]\s+(.*)$/s);
          if (!task) return <li key={i}>{ofItem(item, live)}</li>;
          return (
            <li key={i} className="is-task">
              <span className={`md-check ${task[1] !== " " ? "on" : ""}`}>{task[1] !== " " && <IconCheck size={10} />}</span>
              <div className="md-task">{ofItem(task[2], live)}</div>
            </li>
          );
        });
        return b.ordered
          ? <ol key={key} start={b.start}>{items}</ol>
          : <ul key={key}>{items}</ul>;
      }
      case "table":
        return (
          <Wide key={key}>
            <table>
              <thead><tr>{b.head.map((c, i) => <th key={i} data-side={b.sides[i]}>{inline(c)}</th>)}</tr></thead>
              <tbody>
                {b.rows.map((r, i) => <tr key={i}>{b.head.map((_, j) => <td key={j} data-side={b.sides[j]}>{inline(r[j] ?? "")}</td>)}</tr>)}
              </tbody>
            </table>
          </Wide>
        );
      case "hr":
        return <hr key={key} />;
    }
  });
}

/** What an item says: its words with no paragraph round them, then whatever else is under it. */
function ofItem(item: string, live: boolean): ReactNode {
  const all = parse(item), [first] = all;
  if (first?.kind !== "p") return drawn(all, live);
  return <>{broken(first.lines, live)}{drawn(all.slice(1), live)}</>;
}

/**
 * A folded section under a post or a reply: closed when it lands, so the words
 * on screen stay the short, human ones, and one click or Enter away when a
 * colleague wants the detail. Memoised on its props like the rest of this
 * file, so the body is parsed once and not again on every token of a reply
 * that is streaming somewhere else.
 *
 * `open` is for the one case that is not a landing: a fence whose closing line
 * has not arrived, where folding the sender's words away would hide them.
 *
 * Native <details>/<summary>: the folding, the keyboard and the accessibility
 * come from the browser, not from a click handler of ours.
 */
const Detail = memo(function Detail({ label, body, open, live }: { label: string; body: string; open: boolean; live: boolean }) {
  return (
    <details className="md-detail" open={open || undefined}>
      <summary className="md-detail-head">{label}</summary>
      {body.trim() ? <div className="md-detail-body">{blocks(body, live)}</div> : null}
    </details>
  );
});

/** A table, which scrolls sideways in its own box when it is wider than the message. */
function Wide({ children }: { children: ReactNode }) {
  return <div ref={useMore<HTMLDivElement>()} className="md-table">{children}</div>;
}

function CodeBlock({ lang, body }: { lang: string; body: string }) {
  const [copied, setCopied] = useState(false);
  const box = useMore<HTMLPreElement>();
  return (
    <div className="md-code">
      <div className="md-code-top">
        <span>{lang || "code"}</span>
        <button
          className="md-copy"
          onClick={() => {
            void copyText(body).then((ok) => {
              if (!ok) return;
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1400);
            });
          }}
          aria-label="Copy code"
        >
          {copied ? <IconCheck size={12} /> : <IconCopy size={12} />}
          {copied ? "copied" : "copy"}
        </button>
      </div>
      <pre ref={box}><code>{body}</code></pre>
    </div>
  );
}

/** `code`, **bold**, *italic*, ~~strike~~, [links](url), bare links, and
    pictures wherever they were written. */
const INLINE =
  /(`+)([\s\S]*?[^`])\1(?!`)|\\([*_`[\]|~#<>$])|\*\*\*([^*\n]+?)\*\*\*|\*\*((?:[^*\n]|\*(?!\*))+?)\*\*|__([^_\n]+?)__|(?<![\w*])\*(?!\s)([^*\n]+?)\*(?![\w*])|(?<!\w)_(?!\s)([^_\n]+?)_(?!\w)|~~([^~\n]+?)~~|\[([^\]\n]+)\]\(\s*<?([^()\s>]+)>?\s*\)|(https?:\/\/[^\s<>"'`)\]]+[^\s<>"'`)\].,;:!?])/g;

function inlineOf(text: string, live: boolean): ReactNode[] {
  const inline = (t: string) => inlineOf(t, live);
  const plain = (t: string, key: string): ReactNode => (live ? <Fragment key={key}>{words(t, key)}</Fragment> : t);
  const out: ReactNode[] = [];
  splitImages(text).forEach((piece, p) => {
    if (piece.kind === "image") {
      out.push(<InlineImage key={`i${p}`} url={piece.url} alt={piece.alt} />);
      return;
    }
    const s = piece.text;
    let at = 0;
    for (const m of s.matchAll(INLINE)) {
      const start = m.index ?? 0;
      if (start > at) out.push(plain(s.slice(at, start), `${p}t${at}`));
      const k = `${p}-${start}`;
      if (m[1]) out.push(<code key={k}>{m[2]}</code>);
      else if (m[3]) out.push(plain(m[3], k));
      else if (m[4]) out.push(<strong key={k}><em>{inline(m[4])}</em></strong>);
      else if (m[5] || m[6]) out.push(<strong key={k}>{inline(m[5] || m[6])}</strong>);
      else if (m[7] || m[8]) out.push(<em key={k}>{inline(m[7] || m[8])}</em>);
      else if (m[9]) out.push(<del key={k}>{inline(m[9])}</del>);
      else if (m[10]) out.push(link(m[11], inline(m[10]), k));
      else if (m[12]) out.push(link(m[12], m[12], k));
      at = start + m[0].length;
    }
    if (at < s.length) out.push(plain(s.slice(at), `${p}t${at}`));
  });
  return out;
}

function link(href: string, label: ReactNode, key: string): ReactNode {
  // Only real destinations: a `javascript:` link in a reply is not one.
  if (!/^(https?:|mailto:)/i.test(href)) return <Fragment key={key}>{label}</Fragment>;
  return <a key={key} href={href} target="_blank" rel="noreferrer noopener">{label}</a>;
}
