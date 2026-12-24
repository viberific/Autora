/**
 * What people call things that a menu calls something else, for the search in Ask Autora's field (S-M9). Used by the editors' menu
 * (menu.ts) and the canvas's (src/lib/panacea/menuSearch.ts), and only when the words as typed name nothing: "add an image" is
 * Picture, "page numbers" Page number, "cell color" Cell colour. What fits nothing even then is for Autora. Pure.
 */

/** Words that are one word to the person typing. */
const SAME: readonly string[][] = [
  ["add", "insert", "new", "create"], ["delete", "remove", "erase"], ["clear", "remove", "reset"], ["duplicate", "copy", "clone"], ["unhide", "hide", "show"], ["find", "search"],
  ["picture", "image", "photo", "pic", "img"], ["link", "hyperlink", "url"], ["chart", "graph"], ["sound", "audio", "music", "song"], ["video", "movie", "clip"], ["comment", "note", "annotate"],
  ["colour", "color"], ["centre", "center"], ["grey", "gray"], ["bigger", "larger", "enlarge", "increase"], ["smaller", "shrink", "decrease", "reduce"],
  ["protect", "lock", "password"], ["export", "download"], ["font", "typeface"], ["present", "play", "slideshow"], ["order", "layer", "arrange"], ["opacity", "transparency", "transparent"],
  ["border", "edge", "frame"], ["rotate", "turn", "spin"], ["flip", "mirror"], ["settings", "options", "preferences", "properties"], ["currency", "money", "dollar", "euro", "pound"],
  ["volume", "louder", "quieter", "loudness"], ["speed", "faster", "slower", "tempo"],
];
/** What says nothing about which tool is meant. */
const SMALL = new Set(["a", "an", "the", "my", "this", "that", "it", "some", "to", "please", "make"]);
/** What is done to a thing. One alone names no tool: "delete" is not Delete the table for someone with words picked. */
const DOING = new Set(["add", "insert", "new", "create", "delete", "remove", "erase", "clear", "reset", "duplicate", "copy", "clone", "unhide", "hide", "show"]);
/** More words than this is a sentence. */
const MOST = 4;

/** Each word that counts in what was typed, with everything it may be called; null when it names no tool. */
export function meanings(typed: readonly string[]): string[][] | null {
  const want = typed.filter((w) => !SMALL.has(w));
  if (!want.length || want.length > MOST || want.every((w) => DOING.has(w))) return null;
  return want.map((w) => {
    const one = w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w;
    return [...new Set([w, one, ...SAME.filter((set) => set.includes(w) || set.includes(one)).flat()])];
  });
}

/** Whether every one of those words starts a word of a tool's. */
export const means = (want: readonly string[][], words: readonly string[]): boolean => want.every((ways) => ways.some((way) => words.some((w) => w.startsWith(way))));
