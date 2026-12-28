/** The sheet's open height in pixels, for a room this tall: half. It matches the stylesheet's (ConversationFlow.css).
    `peek` is not a stop the sheet can rest at (the in-between "a little" level was removed on 2026-12-28): it is the
    height at which the retracted strip's preview has fully given way to the messages, which the sheet's --flow-p runs
    between. */
export function sheetHeights(parentH: number): { half: number; peek: number } {
  const half = Math.max(parentH * 0.55, Math.min(parentH, 320));
  return { half, peek: Math.min(half, Math.max(parentH * 0.36, Math.min(parentH, 260))) };
}
