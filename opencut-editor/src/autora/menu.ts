/**
 * The piece's menu, as this frame knows it (piece.tsx sets it): what the agent's hand can press by name when the editor is a
 * piece and the tools are in the menu the window draws, not on this page (video_ui click, commands.ts).
 */
export interface MenuItem { id: string; label: string; group: string; on?: boolean; keys?: string; needed?: boolean; run: () => void }

let current: () => MenuItem[] = () => [];

export function setMenuItems(fn: () => MenuItem[]): void { current = fn; }

/** The entries the work needs now (S-M6). */
export const menuItems = (): MenuItem[] => current().filter((i) => i.needed !== false);

/** An entry by its label, or by "Group › Label" when two groups have the same one. */
export function menuEntry(label: string): MenuItem | undefined {
  const want = label.trim().toLowerCase();
  if (!want) return undefined;
  const all = menuItems();
  const by = (i: MenuItem) => [i.label.toLowerCase(), `${i.group} › ${i.label}`.toLowerCase(), `${i.group} > ${i.label}`.toLowerCase()];
  const hits = all.filter((i) => by(i).includes(want));
  return hits.length === 1 ? hits[0] : undefined;
}
