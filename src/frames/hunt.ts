/**
 * Whether someone is hunting for a tool: a piece's menu opened and put away again with nothing used, three times in a short
 * while. The menu they open next then has "Show me how" in it, once (docs/LEARN.md): an offer inside something they opened
 * themselves, so nothing appears on its own (S-P4), and ignored, it is gone. Used by the canvas's menu and the editors'. Pure.
 */
export const SHORT_WHILE = 75_000;
const TRIES = 3;

export function hunt() {
  let tries: number[] = [];
  return {
    /** The menu is opening: whether it should offer to show them. */
    opened(now: number): boolean {
      tries = tries.filter((t) => now - t < SHORT_WHILE);
      const offer = tries.length >= TRIES;
      if (offer) tries = []; else tries.push(now);
      return offer;
    },
    /** Something in it was used, or said to Autora: they found what they were after. */
    used(): void { tries = []; },
  };
}

/** Whether pressing or changing this in a menu is using something, and not finding the way: a group that opens, Back, the way out. */
export const isUse = (t: EventTarget | null): boolean => {
  const b = t instanceof Element ? t.closest("button, input, select, textarea") : null;
  return !!b && !b.matches('[aria-haspopup], [aria-label="Back"], [aria-label="Close the menu"], [aria-label="Ask Autora"], [aria-label="Find a tool"], [aria-label^="Type a command"]');
};

/** What is said to Autora when someone asks to be shown: the words they typed, or that they cannot find it. */
export const showMe = (typed = ""): string => (typed ? `Show me how: ${typed}` : "I can't find the tool I need here. Ask me what I want to do, then show me how.");
