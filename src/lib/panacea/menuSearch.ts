/**
 * Ask Autora's field in a right-click menu is also its search (S-M9): as the person types, the tools whose names fit
 * come up under the field, and a click or Enter runs one. Only a tool whose name holds every word typed comes up, each
 * word as the start of one of its words ("exp" finds Export PNG, "bl wh" finds Black & white), or, when none does, what
 * the words mean ("image" is Picture: ../../frames/words.ts), so a question such as "make the sky brighter" matches
 * nothing and goes to Autora as words. Pure: the menu gives it what it has.
 */
import { meanings, means } from "../../frames/words";

/** One thing in the menu that can be found: an entry, an entry inside a group, or a group of controls. */
interface Findable {
  label: string;
  /** The group it sits in, if any: "Clip", "File". Its words count too, after the label's. */
  group?: string;
}

const words = (s: string): string[] => s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").split(/[^a-z0-9]+/).filter(Boolean);

/** How well `q` names `f`: 0 when it does not. Its very name beats one that starts with what was typed, and that one beats one that only holds it. */
export function matchScore(q: string, f: Findable): number {
  const want = words(q);
  if (!want.length) return 0;
  const own = words(f.label);
  const group = words(f.group ?? "");
  const fits = (pool: string[]) => want.every((w) => pool.some((x) => x.startsWith(w)));
  if (!fits([...own, ...group])) return 0;
  const typed = want.join(" ");
  if (own.join(" ") === typed) return 4;
  if (own.join(" ").startsWith(typed)) return 3;
  return fits(own) ? 2 : 1;
}

/** The best few for `q`, best first; among equals, the menu's own order. Each one once, by label and group. */
export function topMatches<T extends Findable>(q: string, pool: readonly T[], limit = 3): T[] {
  const seen = new Set<string>();
  const want = pool.some((f) => matchScore(q, f) > 0) ? null : meanings(words(q));
  const meant = (f: T) => (!want ? 0 : means(want, words(f.label)) ? 2 : means(want, [...words(f.label), ...words(f.group ?? "")]) ? 1 : 0);
  return pool
    .map((f, i) => ({ f, i, s: matchScore(q, f) || meant(f) }))
    .filter(({ f, s }) => {
      if (s <= 0) return false;
      const key = `${f.group ?? ""}\u0000${f.label}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .slice(0, limit)
    .map(({ f }) => f);
}
