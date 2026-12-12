/** A reply as plain words on one line: no code, no link addresses, no markdown marks. */
function plainOf(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[`*_>#~]/g, "")
    .replace(/^\s*[-+]\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
}

const cut = (one: string, max: number) => (one.length > max ? `${one.slice(0, max - 1).trimEnd()}…` : one);

/** The first sentence of a reply, without markdown, cut to a glance. */
export function glance(text: string, max = 110): string {
  const plain = plainOf(text);
  if (!plain) return "";
  const sentence = /^.*?[.!?](?=\s|$)/.exec(plain)?.[0] ?? plain;
  const one = sentence.length >= 12 ? sentence : plain;
  return cut(one, max);
}

/**
 * What a bubble over a full-screen document on a phone says (components/DocBubbles.tsx): the person's ask as they typed it,
 * without the range and the picked words the editor puts in front of it and under it for the agent
 * ("[Autora Pages: Friday] make it Monday\n<selection>…</selection>" reads "make it Monday"), and Autora's reply as its
 * first sentence.
 */
export function askLine(text: string, max = 110): string {
  const own = text
    .replace(/\n?<selection(?:\s[^>]*)?>[\s\S]*?<\/selection>\s*$/, "")
    .replace(/^\[Autora (?:Pages|Sheets|Slides)(?::[^\]]*)?\]\s*/, "");
  return glance(own, max);
}

/** A reply's opening sentences, as many as make a line worth reading ("Done." alone says little), cut to fit. */
export function replyLine(text: string, max = 140): string {
  const plain = plainOf(text);
  const sentences = plain.match(/[^.!?]+(?:[.!?]+(?=\s|$)|$)/g) ?? [];
  let line = "";
  for (const one of sentences) {
    if (line.length >= 24) break;
    line = `${line} ${one.trim()}`.trim();
  }
  return cut(line || plain, max);
}
