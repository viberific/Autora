/**
 * How the phone's conversation sheet moves (ConversationFlow.tsx): under a finger, and gliding between its three heights.
 *
 * What keeps it smooth, and must stay true:
 *   - Nothing is written on the sheet's root or its parent but the root's own height. An inherited custom property there
 *     styles every message again (0.9.545: 1,600 elements, three times a move, which left a glide 2 frames on a phone).
 *   - The message list is laid out once, at the tallest height of the move, and the sheet's own list box clips it. A frame
 *     moves that box's top edge; it never lays the thread out.
 *   - The steps behind the conversation are laid out once too, and slide out from behind the bubbles by transform.
 *   - A menu over it leaves it less height (chatLayout.ts, leaveSheet): it rests at that, with `data-pressed` and a height of its own,
 *     until the menu goes and it has glided back. The work keeps the room of a half sheet all that while (frameCoordinates.ts).
 *   - Every height it settles at is worked out before it moves (`rest`), so the last frame of a move is the resting sheet and
 *     nothing jumps when it settles.
 */
import { SHEET_MOVED, onSheetRoom, sheetRoomNow } from "./chatLayout";
import { menuFoot } from "../../lib/frameCoordinates";
import { sheetHeights } from "./sheetHeights";

/** A finger must move this far before a press is a drag rather than a tap. */
const SLOP = 8;
/** How far ahead, in ms, a flick carries the sheet when it is let go. */
const FLICK = 180;
/** A finger that has rested this long before lifting is not flicking. */
const RESTED = 80;
/** The levels: canvas only, half, full (ConversationFlow.tsx, LEVELS). */
const HALF = 1, FULL = 2;

export interface SheetHost {
  level: () => number;
  /** A question or permission is waiting: it may not go below half. */
  locked: () => boolean;
  empty: () => boolean;
  setLevel: (target: number) => void;
}

export interface SheetMotion {
  press: (y: number) => void;
  drag: (y: number) => void;
  /** The finger lifted. True when it had only tapped. */
  release: () => boolean;
  /** The level has changed: glide to it from wherever the sheet is. */
  toLevel: () => void;
  /** Tells the canvas's buttons, which stand on the sheet, where it is. */
  place: () => void;
  stop: () => void;
}

/** What a move needs to know, read once for all of it. */
interface Room { parentH: number; parentTop: number; foot: number; half: number; full: number; peek: number; rest: number[]; around: number }
interface Press { y: number; lastY: number; lastT: number; speed: number; startH: number; active: boolean }
/** One thing in the thread that sits lower while the steps are put away: by how much, and whether it is a step. */
interface Slide { el: HTMLElement; by: number; step: boolean }

const clamp = (n: number) => Math.max(0, Math.min(1, n));
const px = (value: string) => parseFloat(value) || 0;

export function sheetMotion(root: HTMLElement, host: SheetHost): SheetMotion {
  const find = (selector: string) => root.querySelector<HTMLElement>(selector);
  const list = () => find(".conversation-flow__conversation");
  const navigation = () => root.parentElement?.querySelector<HTMLElement>(":scope > .conversation-flow__work-navigation");
  /** The height on the screen now: a glide starts here, also one that cuts another short. */
  let shown = root.getBoundingClientRect().height;
  let covered = -1;
  let room: Room | null = null;
  let press: Press | null = null;
  let run: Animation | null = null;
  let slides: Slide[] | null = null;
  let frame = 0, guard = 0;

  /** Read with the sheet already moving, so what is read does not depend on the level it is at. */
  const measure = (): Room => {
    const parentH = root.parentElement?.clientHeight ?? 0;
    const look = getComputedStyle(root), column = find(".conversation-flow__column");
    const inner = column ? getComputedStyle(column) : null;
    const foot = px(look.bottom);
    const tall = (selector: string) => find(selector)?.offsetHeight ?? 0;
    const box = root.offsetHeight - root.clientHeight + px(inner?.paddingTop ?? "") + px(inner?.paddingBottom ?? "")
      + tall(".conversation-flow__entry") + tall(".conversation-flow__todos");
    const full = parentH - foot - px(look.getPropertyValue("--flow-full-top"));
    const at = sheetHeights(parentH);
    const half = Math.min(at.half, full), strip = Math.min(box + tall(".conversation-flow__preview"), half);
    const middle = host.empty() ? strip : half;
    // Under a menu: never less than the message box needs.
    const left = sheetRoomNow(), around = box + px(inner?.rowGap ?? ""), most = left === null ? Infinity : Math.max(left, around);
    return {
      parentH, parentTop: root.parentElement?.getBoundingClientRect().top ?? 0, foot, half, full, peek: at.peek, around,
      rest: [host.locked() ? middle : strip, middle, full].map((h) => Math.min(h, most)),
    };
  };

  const toNewest = () => {
    const thread = find(".thread");
    if (thread) thread.scrollTop = thread.scrollHeight;
  };

  /** Lays the message list out for a sheet this tall, once: what it opens on to is already drawn. */
  const pin = (tall: number) => {
    const at = room, thread = find(".thread-wrap");
    if (!at || !thread) return;
    const height = `${Math.max(0, tall - at.around)}px`;
    if (thread.style.getPropertyValue("--flow-glide-h") === height) return;
    thread.style.setProperty("--flow-glide-h", height);
    toNewest();
  };

  const begin = () => {
    if (room) return;
    root.dataset.gliding = "";
    root.style.height = `${shown}px`;
    room = measure();
  };

  /** Lays the steps out, and works out how much lower everything in sight sits without them: from there on a frame only slides. */
  const bringSteps = () => {
    const box = list(), content = find(".thread-content");
    if (slides || !box || !content) return;
    const things = Array.from(content.querySelectorAll<HTMLElement>(":scope > :not(.turn), .turn > :not(.work), .work > *")).reverse();
    const above = (count: number, until: number) => {
      const foot = content.getBoundingClientRect().bottom, found: number[] = [];
      for (let i = 0; i < count; i += 1) {
        found.push(foot - things[i].getBoundingClientRect().bottom);
        if (found[i] > until) break;
      }
      return found;
    };
    delete box.dataset.steps;
    const without = above(things.length, room?.full ?? 0);
    box.dataset.steps = "";
    const withSteps = above(without.length, Infinity);
    slides = without.map((from, i) => ({ el: things[i], by: withSteps[i] - from, step: things[i].classList.contains("flow-detail") }))
      .filter((slide) => slide.step || Math.abs(slide.by) >= 0.5);
    for (const { el } of slides) el.style.willChange = "transform, opacity";
    toNewest();
  };

  const dropSlides = () => {
    for (const { el } of slides ?? []) for (const name of ["transform", "opacity", "will-change"]) el.style.removeProperty(name);
    slides = null;
  };

  /** One frame. Only writes, and only on the few elements that show it. */
  const paint = (h: number) => {
    const at = room;
    if (!at) return;
    shown = h;
    const strip = at.rest[0], open = at.peek > strip ? clamp((h - strip) / (at.peek - strip)) : 1;
    // The strip's two lines and the messages cross over the first stretch of the way up.
    const words = host.locked() || host.empty() ? 1 : clamp(open * 1.8);
    const box = list(), preview = find(".conversation-flow__preview");
    if (box) box.style.opacity = words.toFixed(3);
    if (preview) preview.style.opacity = (1 - words).toFixed(3);
    if (h > at.half + 1) bringSteps();
    if (slides) {
      const q = at.full > at.half ? clamp((h - at.half) / (at.full - at.half)) : 0;
      for (const { el, by, step } of slides) {
        el.style.transform = `translateY(${(by * (1 - q)).toFixed(2)}px)`;
        if (step) el.style.opacity = q.toFixed(3);
      }
    }
    navigation()?.style.setProperty("--flow-sheet-h", `${Math.round(h + at.foot)}px`);
    // A maximised piece ends where the sheet starts, all the way. React sets it again when the sheet rests (useFilled.ts).
    const card = root.parentElement?.querySelector<HTMLElement>(".pw-engine.is-max, .pa-surface.is-max");
    if (!card) return;
    // Or with the menu along its foot (menuDock.ts): folding the sheet under it leaves the piece alone.
    const menu = document.querySelector<HTMLElement>(".pa-board-menu.is-in-card")?.style;
    const docked = menu ? px(menu.top) + px(menu.height) + 8 - at.parentTop : 0;
    const own = menuFoot();
    const end = own !== null ? own - at.parentTop : at.parentH - at.foot - ("pressed" in root.dataset ? at.half : Math.min(h, at.half));
    card.style.height = `${Math.max(120, Math.round((docked > 0 ? Math.min(end, docked) : end) - 16))}px`;
  };

  const halt = () => {
    cancelAnimationFrame(frame);
    window.clearTimeout(guard);
    if (run) { run.onfinish = null; run.cancel(); }
    run = null;
  };

  const place = () => {
    const parent = root.parentElement, at = root.getBoundingClientRect();
    if (!parent) return 0;
    const cover = root.classList.contains("is-beside") || !at.height ? 0 : Math.round(Math.max(0, parent.getBoundingClientRect().bottom - at.top));
    navigation()?.style.setProperty("--flow-sheet-h", `${cover}px`);
    return cover;
  };

  /** At rest, by the stylesheet alone: nothing a move wrote is left on anything. */
  const settle = () => {
    halt();
    const box = list();
    dropSlides();
    if (box) {
      if (host.level() === FULL) box.dataset.steps = ""; else delete box.dataset.steps;
      box.style.removeProperty("opacity");
    }
    find(".thread-wrap")?.style.removeProperty("--flow-glide-h");
    find(".conversation-flow__preview")?.style.removeProperty("opacity");
    // Under a menu it keeps the height it was left; else the stylesheet's.
    if (sheetRoomNow() !== null && host.level() > 0 && !host.empty()) {
      root.dataset.pressed = "";
      root.style.height = `${measure().rest[host.level()]}px`;
    } else {
      delete root.dataset.pressed;
      root.style.removeProperty("height");
    }
    delete root.dataset.gliding;
    room = null;
    toNewest();
    shown = root.getBoundingClientRect().height;
    covered = place();
    window.dispatchEvent(new Event(SHEET_MOVED));
  };

  const toLevel = () => {
    halt();
    if (press?.active) return;
    // Off the screen (another page is open) there is nothing to move, and nothing of it can be measured.
    if (!root.getClientRects().length || root.classList.contains("is-beside") || typeof root.animate !== "function" || matchMedia("(prefers-reduced-motion: reduce)").matches) { settle(); return; }
    begin();
    const from = shown, to = room!.rest[host.level()];
    // Held here until the glide takes over: one cut short is somewhere between its two ends.
    root.style.height = `${from}px`;
    if (Math.abs(from - to) < 2) { settle(); return; }
    pin(Math.max(from, to));
    if (Math.max(from, to) > room!.half + 1) bringSteps();
    const look = getComputedStyle(root);
    const duration = (px(look.getPropertyValue("--dur-3")) || 0.4) * 1000;
    const easing = look.getPropertyValue("--ease").trim() || "ease";
    paint(from);
    const start = () => {
      const glide = root.animate([{ height: `${from}px` }, { height: `${to}px` }], { duration, easing, fill: "both" });
      run = glide;
      glide.onfinish = settle;
      const tick = () => {
        paint(from + (to - from) * (glide.effect?.getComputedTiming().progress ?? 1));
        frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
    };
    /* Its clock starts once the frame that got it ready has been drawn: on a phone that frame is a long one, and a glide
       already running through it was half over before anything was seen to move. */
    frame = requestAnimationFrame(() => { frame = requestAnimationFrame(start); });
    // A page put in the background may never be told that it finished.
    guard = window.setTimeout(settle, duration + 1200);
  };

  /** A menu came over it, changed its height or went. */
  const unhear = onSheetRoom(() => {
    if (root.classList.contains("is-beside") || !host.level() || host.empty()) { if ("pressed" in root.dataset) settle(); return; }
    root.dataset.pressed = "";
    room = null;
    toLevel();
  });

  const release = () => {
    const was = press, at = room;
    press = null;
    if (!was?.active || !at) return !!was;
    const speed = performance.now() - was.lastT > RESTED ? 0 : was.speed;
    const reach = shown - speed * FLICK;
    let target = 0;
    at.rest.forEach((h, i) => { if (Math.abs(h - reach) < Math.abs(at.rest[target] - reach)) target = i; });
    if (host.locked()) target = Math.max(target, HALF);
    if (target === host.level()) { toLevel(); return false; }
    // The level it changes to brings it to toLevel(); should the change be refused, it goes back to where it was.
    guard = window.setTimeout(toLevel, 150);
    host.setLevel(target);
    return false;
  };

  const drag = (y: number) => {
    if (!press) return;
    if (!press.active) {
      if (Math.abs(y - press.y) < SLOP) return;
      halt();
      begin();
      // Measured from here, so the sheet does not jump by what the finger travelled before it took hold.
      Object.assign(press, { active: true, y, lastY: y, lastT: performance.now(), startH: shown });
      pin(room!.full);
    }
    const at = room!, now = performance.now();
    if (y !== press.lastY) {
      press.speed = (y - press.lastY) / Math.max(1, now - press.lastT);
      press.lastY = y;
      press.lastT = now;
    }
    const h = Math.max(at.rest[0], Math.min(at.full, press.startH - (y - press.y)));
    root.style.height = `${h}px`;
    paint(h);
  };

  /* At rest: the height a move starts from, and how tall the history was, which it keeps while it is folded away so that
     the thread stays on its newest message (ConversationFlow.css). */
  const watch = new ResizeObserver(() => {
    if (room) return;
    shown = root.getBoundingClientRect().height;
    const box = list();
    if (box && box.offsetHeight > 0 && !root.classList.contains("is-collapsed")) box.style.setProperty("--flow-history-height", `${box.offsetHeight}px`);
    const cover = place();
    if (cover === covered) return;
    covered = cover;
    window.dispatchEvent(new Event(SHEET_MOVED));
  });
  watch.observe(root);
  const history = list();
  if (history) {
    watch.observe(history);
    if (host.level() === FULL) history.dataset.steps = "";
  }

  return {
    press: (y) => {
      if (press || root.classList.contains("is-beside")) return;
      press = { y, lastY: y, lastT: performance.now(), speed: 0, startH: shown, active: false };
    },
    drag, release, toLevel, place,
    stop: () => {
      unhear();
      if (room) settle();
      watch.disconnect();
      history?.style.removeProperty("--flow-history-height");
      navigation()?.style.removeProperty("--flow-sheet-h");
      window.dispatchEvent(new Event(SHEET_MOVED));
    },
  };
}
