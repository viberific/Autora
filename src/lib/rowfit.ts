import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";

/** How much room to spare a thing waits for before it comes back into the row, so an edge dragged by a pixel does not make it flicker. */
const SLACK = 8;

const px = (v: string) => (v.endsWith("px") ? parseFloat(v) : 0);
const width = (el: Element) => el.getBoundingClientRect().width;

/** What stands in the row: a slot is `display: contents`, has no box of its own, and what is in it is in the row. */
const standing = (row: Element): HTMLElement[] => ([...row.children] as HTMLElement[]).flatMap((k) => {
  const css = getComputedStyle(k);
  if (css.display === "contents") return standing(k);
  return css.display === "none" || css.visibility === "hidden" || css.position === "absolute" ? [] : [k];
});

/** As wide as it is, to the fraction (whole pixels added up over a dozen things read a full row as too full), or, squeezed until what is
    in it sticks out, as wide as that needs. */
const wants = (k: HTMLElement) => (k.scrollWidth > k.clientWidth + 1 ? k.scrollWidth + k.offsetWidth - k.clientWidth : width(k));

/** A name's words in full: what of them is cut off is hidden in the name itself or in something inside it. */
const words = (name: HTMLElement) => width(name) + Math.max(0, ...[name, ...name.querySelectorAll("*")].map((e) => (e.clientWidth ? e.scrollWidth - e.clientWidth : 0)));

/**
 * How far a row has to give way for everything in it to fit: 0 is all of it whole, and each step lets go of more, up to `steps`.
 *
 * What gives way says at which step (`data-gives-way="2"`). It leaves the row, the styles making it absolute and hidden so that it still
 * has its width; or its component draws it shorter, and how wide it was whole is remembered here. A name takes what is left
 * (`data-name-room="120"`): the row fits while the name gets that much, or all its words when they need less (it is held to it with
 * `--name-min`); one given a width of its own (a `flex-basis` in pixels) counts as that wide. At the last step names take what they get.
 *
 * The step is worked out from those widths, one at a time, and is taken back only when what it won fits again. A margin guessed for each
 * thing would not do: two that each fit only while the other is away would trade places for ever.
 */
export function useRowFit(ref: RefObject<HTMLElement | null>, steps: number): number {
  const [step, setStep] = useState(0);
  const whole = useRef(new WeakMap<Element, number>());
  const measure = useRef<() => void>(() => undefined);
  const watched = useRef<{ row: Element; stop: () => void } | null>(null);

  /* On every render: what is in the row, and how wide, changes with the component this is in. Settled before it is painted. */
  useLayoutEffect(() => {
    measure.current = () => {
      const row = ref.current;
      /* A menu open in the row hangs out of its pill and counts as its width: while one is open the row keeps the room it had, so the pill
         does not shrink under the finger that pressed it. */
      if (!row || row.querySelector('[aria-expanded="true"]')) return;
      const css = getComputedStyle(row), gap = px(css.columnGap), last = step === steps;
      const room = width(row) - px(css.paddingLeft) - px(css.paddingRight) - px(css.borderLeftWidth) - px(css.borderRightWidth);
      let need = -gap, won = 0;
      for (const k of standing(row)) {
        need += wants(k) + gap;
        const name = k.matches("[data-name-room]") ? k : k.querySelector<HTMLElement>("[data-name-room]");
        if (!name) continue;
        const least = Math.min(Number(name.dataset.nameRoom), Math.ceil(words(name))), own = px(getComputedStyle(name).flexBasis);
        name.style.setProperty("--name-min", last ? "0px" : `${least}px`);
        need += (last ? least : Math.max(least, own)) - width(name);
        if (last) won += Math.max(0, own - least);
      }
      for (const k of row.querySelectorAll<HTMLElement>("[data-gives-way]")) {
        const when = Number(k.dataset.givesWay), its = getComputedStyle(k), wide = width(k);
        if (its.display === "none") continue;
        if (when > step) whole.current.set(k, wide);
        else if (when === step) won += its.position === "absolute" ? wide + px(getComputedStyle(k.parentElement!).columnGap) : Math.max(0, (whole.current.get(k) ?? wide) - wide);
      }
      if (need > room + 0.5 && !last) setStep(step + 1);
      else if (step > 0 && need + won + SLACK <= room) setStep(step - 1);
    };
    measure.current();
    const row = ref.current;
    if (watched.current?.row === row) return;
    watched.current?.stop();
    watched.current = null;
    if (!row) return;
    /* What changes without a render here: the row's own width, what the canvas puts in the header's slots, and the room it gives the chat's name. */
    const again = () => flushSync(() => measure.current());
    const resized = new ResizeObserver(again), changed = new MutationObserver(again), styled = new MutationObserver(again);
    resized.observe(row);
    changed.observe(row, { childList: true, characterData: true, subtree: true });
    styled.observe(row, { attributes: true, attributeFilter: ["style"] });
    watched.current = { row, stop: () => { for (const w of [resized, changed, styled]) w.disconnect(); } };
  });
  useEffect(() => () => { watched.current?.stop(); watched.current = null; }, []);
  return step;
}
