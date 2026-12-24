/**
 * Two changes made to one document at the same time, both kept: what was done here, and what Autora (or the person on another page) did
 * meanwhile, put together from the copy both began with. A window used to take the other's whole document and say that the person's last
 * change was not kept, though they had moved one thing and Autora had made another.
 *
 * Only plain data goes in (what JSON holds). Things in a list are told apart by their id, wherever they stand in it. Games' editor has this
 * file too (scripts/prepare-gdevelop-editor.mjs), and its things are known by a uuid or a name.
 */
type Thing = Record<string, unknown>;

const same = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);
const isThing = (x: unknown): x is Thing => !!x && typeof x === "object" && !Array.isArray(x);

/** What tells the things of these lists apart, or null when nothing does: such a list is one value. */
function keyOf(lists: unknown[][]): string | null {
  if (!lists.some((l) => l.length) || !lists.every((l) => l.every(isThing))) return null;
  return ["id", "persistentUuid", "name"].find((key) => lists.every((l) => {
    const seen = l.map((x) => (x as Thing)[key]);
    return seen.every((v) => typeof v === "string") && new Set(seen).size === seen.length;
  })) ?? null;
}

/** `added`, each put into `order` after the one it followed in its own list. */
function putIn(order: string[], added: Set<string>, own: string[]): string[] {
  const out = [...order];
  own.forEach((id, i) => {
    if (!added.has(id)) return;
    let at = -1;
    for (let k = i - 1; k >= 0 && at < 0; k--) at = out.indexOf(own[k]!);
    out.splice(at + 1, 0, id);
  });
  return out;
}

/** `doc` holds both. `lost` is where both changed the same value, or one took away what the other changed: there the other's work stands,
    but for a thing taken away there and changed here, which stays (nobody's work goes with it). */
export function together<T>(base: T, mine: T, theirs: T): { doc: T; lost: string[] } {
  const lost: string[] = [];
  const list = (b: unknown[], m: unknown[], t: unknown[], at: string): unknown[] | null => {
    const key = keyOf([b, m, t]);
    if (!key) return null;
    const ids = (l: unknown[]) => l.map((x) => (x as Thing)[key] as string);
    const by = (l: unknown[]) => new Map(l.map((x) => [(x as Thing)[key] as string, x]));
    const [was, here, there] = [by(b), by(m), by(t)], kept = new Map<string, unknown>();
    for (const id of new Set([...there.keys(), ...here.keys()])) {
      const [w, h, o] = [was.get(id), here.get(id), there.get(id)], where = `${at}.${id}`;
      if (h !== undefined && o !== undefined) kept.set(id, value(w, h, o, where));
      else if (o !== undefined) { if (w === undefined) kept.set(id, o); else if (!same(o, w)) { kept.set(id, o); lost.push(where); } }
      else if (w === undefined || !same(h, w)) kept.set(id, h);
    }
    // The order is whoever's changed it, theirs when both did; what only the other list has goes in beside its neighbour.
    const common = new Set(ids(b).filter((id) => here.has(id) && there.has(id)));
    const inBoth = (l: unknown[]) => ids(l).filter((id) => common.has(id));
    const [lead, rest] = same(inBoth(t), inBoth(b)) ? [m, t] : [t, m];
    const first = ids(lead).filter((id) => kept.has(id));
    return putIn(first, new Set(ids(rest).filter((id) => kept.has(id) && !first.includes(id))), ids(rest)).map((id) => kept.get(id));
  };
  const value = (b: unknown, m: unknown, t: unknown, at: string): unknown => {
    if (same(m, t) || same(m, b)) return t;
    if (same(t, b)) return m;
    if (isThing(m) && isThing(t)) {
      const was = isThing(b) ? b : {}, out: Thing = {};
      for (const k of new Set([...Object.keys(t), ...Object.keys(m)])) {
        const v = value(was[k], m[k], t[k], at ? `${at}.${k}` : k);
        if (v !== undefined) out[k] = v;
      }
      return out;
    }
    if (Array.isArray(m) && Array.isArray(t)) {
      const both = list(Array.isArray(b) ? b : [], m, t, at);
      if (both) return both;
    }
    lost.push(at);
    return t;
  };
  return { doc: value(base, mine, theirs, "") as T, lost };
}
