/**
 * A number changed by sliding a finger along its field, so the keyboard is not needed for it (docs/PANACEA-SPEC.md, S-F2c): right for
 * more, left for less, a unit at a time at first and faster the further the finger goes. A tap still brings the keyboard, for an exact
 * number. Shared by the page's own menus (panacea/MenuControls.tsx, Atoms.tsx) and the editors' (frames/menu.ts).
 */
export interface Scrub {
  /** The number it holds as the finger comes down; null when it holds none. */
  now: () => number | null;
  min?: number; max?: number;
  /** One unit; without it, by how wide the range is. */
  step?: number;
  /** The number under way: shown, and not yet given to the work. */
  show: (v: number) => void;
  /** Where it rests, or is let go: one change to the work, so one step to undo. */
  give: (v: number) => void;
  /** The finger is off it. */
  done?: () => void;
}

/** Travel before it is a slide and not a tap; travel to a unit; and where it starts to go faster, in pixels. */
const SLOP = 6, UNIT = 7, FAR = 70, FAST = 1.5;
/** A finger that rests this long has the number it is on tried in the work. */
const REST_MS = 180;

/** Units for a finger that has gone `px`, whole and signed: the way back retraces the way there. */
export function unitsFor(px: number): number {
  const far = Math.max(0, Math.abs(px) - SLOP), near = Math.min(far, FAR);
  return Math.sign(px) * Math.round(near / UNIT + (far - near) / FAST);
}
export function stepOf({ step, min, max }: Pick<Scrub, "step" | "min" | "max">): number {
  if (step) return step;
  const wide = (max ?? Infinity) - (min ?? -Infinity);
  return wide <= 2 ? 0.01 : wide <= 20 ? 0.1 : 1;
}

export function scrubField(field: HTMLInputElement, of: () => Scrub): () => void {
  let id: number | null = null, x0 = 0, from = 0, sliding = false, value = 0, given = 0, rest = 0;
  // Sideways is the number; up and down still scrolls the menu it is in.
  field.style.touchAction = "pan-y";
  const give = () => { window.clearTimeout(rest); if (value !== given) { given = value; of().give(value); } };
  const down = (e: PointerEvent) => {
    // Being typed in, a finger in it moves the caret as in any field.
    if (e.pointerType === "mouse" || id !== null || document.activeElement === field) return;
    const at = of().now();
    if (at === null || !Number.isFinite(at)) return;
    id = e.pointerId; x0 = e.clientX; from = value = given = at; sliding = false;
    // The phone's own long press would pick the words in it.
    field.style.userSelect = field.style.webkitUserSelect = "none";
  };
  const move = (e: PointerEvent) => {
    if (e.pointerId !== id) return;
    const px = e.clientX - x0;
    if (!sliding) {
      if (Math.abs(px) < SLOP) return;
      sliding = true;
      field.setPointerCapture(e.pointerId);
      field.classList.add("is-sliding");
    }
    const { min = -Infinity, max = Infinity, show, ...more } = of(), step = stepOf({ min, max, ...more });
    const next = Math.max(min, Math.min(max, Number((from + unitsFor(px) * step).toFixed(4))));
    if (next === value) return;
    value = next;
    show(value);
    window.clearTimeout(rest);
    rest = window.setTimeout(give, REST_MS);
  };
  const end = (e: PointerEvent) => {
    if (e.pointerId !== id) return;
    id = null;
    field.classList.remove("is-sliding");
    field.style.userSelect = field.style.webkitUserSelect = "";
    if (sliding) { give(); of().done?.(); }
  };
  // The press that ends a slide is not a tap: no caret, so no keyboard.
  const click = (e: Event) => { if (sliding) { sliding = false; e.preventDefault(); e.stopPropagation(); } };
  const mouse = (e: Event) => { if (sliding) e.preventDefault(); };
  const hold = (e: Event) => { if (id !== null) e.preventDefault(); };
  field.addEventListener("pointerdown", down); field.addEventListener("pointermove", move);
  field.addEventListener("pointerup", end); field.addEventListener("pointercancel", end);
  field.addEventListener("click", click, true); field.addEventListener("mousedown", mouse); field.addEventListener("contextmenu", hold);
  return () => {
    window.clearTimeout(rest);
    field.removeEventListener("pointerdown", down); field.removeEventListener("pointermove", move);
    field.removeEventListener("pointerup", end); field.removeEventListener("pointercancel", end);
    field.removeEventListener("click", click, true); field.removeEventListener("mousedown", mouse); field.removeEventListener("contextmenu", hold);
  };
}
