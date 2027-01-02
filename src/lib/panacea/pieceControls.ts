/**
 * The settings in a native piece's right-click menu (docs/PANACEA-SPEC.md, S-K6, S-M3): a photo's, a table's or a board's
 * groups, the same ones in the same order every time (S-M6), each of the piece's parameters in one place and only there. They
 * are the panels' own controls (atoms), set on the piece itself, so one used here does what it does on a panel.
 *
 * A control with nothing to do yet waits until it has: how strong a look is, before there is one; a column's filter, when every
 * row says the same; the order, before there is a column to sort by.
 */
import type { AtomKind } from "./atoms";
import { coloursNow, partName, type Actor, type Part } from "./anim";
import { DIRECTION_NAME, SHAPE_NAME } from "./board";
import type { Surface } from "./canvas";
import type { Node } from "./recipe";
import { paramsOf } from "./kinds";

interface ControlGroup {
  id: "light" | "colour" | "looks" | "effects" | "crop" | "filter" | "sort" | "style" | "stage" | "character" | "move";
  name: string;
  tree: Node;
}

/** The colours a card can have, a shade stronger than the card's own so they can be told apart in a small swatch. */
export const CARD_COLOURS = ["yellow", "green", "blue", "pink", "violet", "plain"].map((value) => ({
  value, label: value[0]!.toUpperCase() + value.slice(1), color: value === "plain" ? "var(--s4)" : `color-mix(in srgb, var(--tone-${value}) 62%, var(--s2))`,
}));

const stack = (...children: Array<Node | null>): Node => ({ atom: "stack", children: children.filter((c): c is Node => c !== null) });
const more = (node: Node): Node => ({ ...node, advanced: true });

export function controlGroups(s: Surface): ControlGroup[] {
  const set = (param: string, atom: AtomKind, props: Record<string, unknown> = {}): Node => ({ atom, props, bind: `@${s.id}.${param}` });
  const slider = (param: string, label?: string) => set(param, "slider", label ? { label } : {});
  switch (s.kind) {
    case "image": return [
      { id: "light", name: "Light", tree: stack(slider("exposure"), slider("contrast"), slider("highlights"), slider("shadows"),
        more(slider("whites")), more(slider("blacks")), more(stack({ atom: "histogram", props: { surface: s.id } }, set("curve", "curve")))) },
      { id: "colour", name: "Colour", tree: stack(slider("temperature"), slider("tint"), slider("vibrance"), slider("saturation")) },
      { id: "looks", name: "Looks", tree: stack(set("look", "swatches", { label: "" }), s.params.look && s.params.look !== "none" ? slider("look_amount", "Strength") : null) },
      { id: "effects", name: "Detail & effects", tree: stack(slider("clarity"), slider("grain"), slider("vignette"), slider("fade")) },
      { id: "crop", name: "Crop & rotate", tree: stack(
        set("aspect", "segmented", { options: ["original", "1:1", "4:5", "3:2", "16:9", "9:16"].map((value) => ({ value, label: value.replace(/^[a-z]/, (c) => c.toUpperCase()) })) }),
        slider("straighten"), set("rotate", "segmented"), slider("zoom", "Zoom in"), set("flip_h", "toggle"), set("flip_v", "toggle")) },
    ];
    case "data": {
      const params = paramsOf("data", s.table);
      const columns = (s.table?.columns ?? []).flatMap((c): Node[] => {
        const p = params.find((x) => x.name === `filter.${c.name}`);
        if (!p) return [];
        if (c.type === "number") return p.min !== p.max ? [set(p.name, "range", { label: c.name })] : [];
        return (p.options?.length ?? 0) > 1 ? [set(p.name, "chips", { label: c.name, options: p.options!.map((value) => ({ value, label: value })) })] : [];
      });
      const by = s.table?.columns.find((c) => c.name === s.params.sort);
      return [
        { id: "filter", name: "Filter", tree: stack(set("search", "text", { label: "Search", placeholder: "Words in any cell" }), ...columns,
          isFiltered(s) ? { atom: "button", props: { label: "Clear filters", action: `@${s.id}.clear` } } : null) },
        { id: "sort", name: "Sort", tree: stack(set("sort", "select"),
          by ? set("descending", "toggle", { label: by.type === "number" ? "Largest first" : by.type === "date" ? "Newest first" : "Z to A" }) : null) },
      ];
    }
    case "board": {
      const flow = s.board?.diagram === "flowchart";
      const card = s.board?.cards.some((c) => c.id === s.board?.sel), line = s.board?.links.some((l) => l.id === s.board?.selLink);
      const options = (names: Record<string, string>) => Object.entries(names).map(([value, label]) => ({ value, label }));
      return [{ id: "style", name: flow ? "Style" : "Colour", tree: flow
        ? stack(set("tone", "swatches", { label: card ? "This node" : "New nodes", options: CARD_COLOURS }),
          set("shape", "segmented", { label: "Shape", options: options(SHAPE_NAME) }),
          set("direction", "segmented", { label: line ? "This connector's arrow" : "New connectors' arrow", options: options(DIRECTION_NAME) }))
        : stack(set("tone", "swatches", { label: card ? "This card" : "New cards", options: CARD_COLOURS })) }];
    }
    case "animation": {
      const a = s.anim?.actors.find((x) => x.id === s.anim?.sel);
      return [
        { id: "stage", name: "Stage", tree: stack(set("shape", "segmented", { options: [["wide", "Wide"], ["square", "Square"], ["tall", "Tall"]].map(([value, label]) => ({ value, label })) }),
          set("long", "stepper"), set("clear", "toggle"), s.anim?.back ? set("back", "color") : null) },
        ...(a ? [{ id: "character" as const, name: a.name, tree: characterControls(s, a) }] : []),
        ...(s.anim?.selMove ? [{ id: "move" as const, name: "When", tree: stack(set("from", "stepper", { label: "Starts at" }), set("for", "stepper", { label: "Lasts" })) }] : []),
      ];
    }
    default: return [];
  }
}

/** How tall the picked character is, and its colours. */
function characterControls(s: Surface, a: Actor): Node {
  const set = (param: string, atom: AtomKind, label: string): Node => ({ atom, props: { label }, bind: `@${s.id}.${param}` });
  return stack(set("size", "stepper", "Height"), ...(Object.keys(coloursNow(a)) as Part[]).map((part) => set(part, "color", partName(a.as, part))));
}

/** Some of a table's rows are held back: words searched for, a column's values picked, or a range drawn in from its ends. */
export function isFiltered(s: Surface): boolean {
  if (typeof s.params.search === "string" && s.params.search.trim()) return true;
  return paramsOf("data", s.table).some((p) => {
    const v = s.params[p.name];
    if (!p.name.startsWith("filter.") || !Array.isArray(v)) return false;
    return p.kind === "pair" ? Number(v[0]) > (p.min ?? -Infinity) || Number(v[1]) < (p.max ?? Infinity) : v.length > 0;
  });
}
