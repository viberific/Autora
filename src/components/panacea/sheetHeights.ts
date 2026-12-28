/** The sheet's open heights in pixels, for a room this tall: a little (the message box and the last few messages), and
    half. They match the stylesheet's (ConversationFlow.css). */
export function sheetHeights(parentH: number): { low: number; half: number } {
  const half = Math.max(parentH * 0.55, Math.min(parentH, 320));
  return { low: Math.min(half, Math.max(parentH * 0.36, Math.min(parentH, 260))), half };
}
