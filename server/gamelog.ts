/**
 * What differs between two versions of a game, as a colleague would say it: for Games' History (piecehistory.ts), where every
 * change arrives as a whole GDevelop project. Pure, so `tests/gamelog.test.ts` runs it without a server.
 */
import { plural } from "./text";

type Json = Record<string, any>;
const MAX_LINES = 6;
const list = (v: unknown): Json[] => (Array.isArray(v) ? v : []);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const named = (v: unknown) => new Map(list(v).map((x) => [String(x?.name ?? ""), x]));

/** What came, went and changed in a list of named things, a line each way. */
function things(before: unknown, after: unknown, noun: string, where: string, changed: (name: string, a: Json, b: Json) => string[]): string[] {
  const was = named(before), now = named(after);
  const added = [...now.keys()].filter((n) => !was.has(n)), gone = [...was.keys()].filter((n) => !now.has(n));
  // One gone and one come that is otherwise the same was given another name.
  if (added.length === 1 && gone.length === 1 && same({ ...was.get(gone[0]!), name: "" }, { ...now.get(added[0]!), name: "" })) return [`renamed the ${noun} ${gone[0]} to ${added[0]}${where}`];
  const say = (names: string[]) => (names.length > 3 ? plural(names.length, noun) : `the ${noun}${names.length > 1 ? "s" : ""} ${names.join(", ")}`);
  return [
    ...(added.length ? [`added ${say(added)}${where}`] : []),
    ...(gone.length ? [`removed ${say(gone)}${where}`] : []),
    ...[...now].flatMap(([n, b]) => { const a = was.get(n); return a && !same(a, b) ? changed(n, a, b) : []; }),
  ];
}

const object = (where: string) => (name: string, a: Json, b: Json): string[] => {
  const abilities = things(a.behaviors, b.behaviors, "ability", ` of ${name}${where}`, (n) => [`changed the ability ${n} of ${name}${where}`]);
  return abilities.length && same({ ...a, behaviors: 0 }, { ...b, behaviors: 0 }) ? abilities : [`changed ${name}${where}`, ...abilities];
};

/** Where things stand in a scene: how many came, went or moved. Each placed thing has an id of its own. */
function placed(a: Json, b: Json, where: string): string[] {
  const key = (i: Json) => String(i.persistentUuid ?? `${i.name}:${i.x}:${i.y}`);
  const was = new Map(list(a.instances).map((i) => [key(i), i])), now = new Map(list(b.instances).map((i) => [key(i), i]));
  const added = [...now.keys()].filter((k) => !was.has(k)).length, gone = [...was.keys()].filter((k) => !now.has(k)).length;
  const moved = [...now].filter(([k, i]) => was.has(k) && !same(was.get(k), i)).map(([, i]) => String(i.name));
  return [
    ...(added ? [`placed ${plural(added, "thing")}${where}`] : []),
    ...(gone ? [`took ${plural(gone, "thing")} off${where}`] : []),
    ...(moved.length ? [moved.length === 1 ? `moved or resized ${moved[0]}${where}` : `moved or resized ${plural(moved.length, "thing")}${where}`] : []),
  ];
}

/** The changes between two games, one short line each (at most six; the rest are counted). */
export function describeGameChange(before: Json, after: Json): string[] {
  const only = list(after.layouts).length === 1 && list(before.layouts).length === 1;
  const scene = (name: string, a: Json, b: Json): string[] => {
    const where = only ? "" : ` in ${name}`;
    const lines = [
      ...things(a.objects, b.objects, "object", where, object(where)),
      ...placed(a, b, where),
      ...(same(a.events, b.events) ? [] : [`changed the rules${where}`]),
      ...things(a.variables, b.variables, "variable", where, (n) => [`changed the variable ${n}${where}`]),
      ...things(a.layers, b.layers, "layer", where, (n) => [`changed ${n ? `the layer ${n}` : "the base layer"}${where}`]),
    ];
    return lines.length ? lines : [`changed the scene ${name}`];
  };
  const lines = [
    ...(before.properties?.name !== after.properties?.name ? [`renamed the game to "${after.properties?.name}"`] : []),
    ...things(before.layouts, after.layouts, "scene", "", scene),
    ...things(before.objects, after.objects, "object", " for every scene", object(" for every scene")),
    ...things(before.variables, after.variables, "variable", " for the whole game", (n) => [`changed the variable ${n} for the whole game`]),
    ...things(before.resources?.resources, after.resources?.resources, "file", "", (n) => [`changed the file ${n}`]),
    ...(same({ ...before.properties, name: "" }, { ...after.properties, name: "" }) ? [] : ["changed the game's settings"]),
  ];
  if (!lines.length) return same(before, after) ? [] : ["changed the game"];
  return lines.length > MAX_LINES ? [...lines.slice(0, MAX_LINES), `and ${lines.length - MAX_LINES} more`] : lines;
}

/** What every turn is told of Games: that it is there, its tools, and what is the person's to choose. */
export function gameBriefing(on: boolean): string {
  if (!on) {
    return "- Autora Games (the game window, GDevelop's editor): switched off on the Tools page. Do not try to make a game with it, and if asked, say it is off.";
  }
  return (
    "- Autora Games (the game window, GDevelop's editor): available. Tools: game_open, game_look, game_edit, game_check, game_catalog, " +
    "game_template, game_import and game_play (play the game and see it). The game is the project file GDevelop saves (JSON: scenes, objects, behaviors, instances, events, " +
    "resources); read and change it with game_look and game_edit (set, insert, remove, merge at a path such as " +
    "layouts[Scene].objects[Player].behaviors). The person sees it change in the editor beside the chat and can change anything by " +
    "hand: call game_look again before relying on what you saw. Never write an instruction from memory: search the engine's own list " +
    "with game_catalog (exact type and parameter order), copy shapes from game_template, and run game_check and game_play before you say a game is " +
    "done. The technical work (events, behaviors, physics, wiring, the settings that make it run) is yours: do it completely. The " +
    "creative choices (the idea, the story, the characters, the world, the look, how it feels, the levels) are theirs: ask, suggest " +
    "and explain, and let them choose; if they ask for an action or a property (\"make it slippery\", \"jump\"), make it and leave " +
    "every setting where they can change it."
  );
}
