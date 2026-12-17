import type { SyntaxNode } from "@lezer/common";

/** A node's children, in order. */
export function kids(n: SyntaxNode | null | undefined): SyntaxNode[] {
  const out: SyntaxNode[] = [];
  for (let c = n?.firstChild ?? null; c; c = c.nextSibling) out.push(c);
  return out;
}

/** The first child with one of these names. */
export function child(n: SyntaxNode | null | undefined, ...names: string[]): SyntaxNode | null {
  for (let c = n?.firstChild ?? null; c; c = c.nextSibling) if (names.includes(c.name)) return c;
  return null;
}

/** The children with one of these names. */
export function children(n: SyntaxNode | null | undefined, ...names: string[]): SyntaxNode[] {
  return kids(n).filter((c) => names.includes(c.name));
}

export const textOf = (src: string, n: SyntaxNode | null | undefined) => (n ? src.slice(n.from, n.to) : "");

