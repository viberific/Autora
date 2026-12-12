import { pieceAction, pieceStatusOf } from "../pieceBus";
import { sure, sureOr } from "../sure";
import type { WorkspaceMode } from "../workspace";

/**
 * Closing a piece of work (docs/PANACEA-SPEC.md, S-W8). It always asks. Work that is not saved gets three answers, Save,
 * Don't save and Cancel, and Save closes only once the save went through; the question says how many other pieces show
 * this one's work (its joins), since they lose it too.
 */
export async function closeAsking(mode: WorkspaceMode, title: string, shownIn: number, close: () => void): Promise<void> {
  const where = shownIn ? ` It is shown in ${shownIn === 1 ? "one other piece" : `${shownIn} other pieces`}, which ${shownIn === 1 ? "loses" : "lose"} it.` : "";
  if (pieceStatusOf(mode).unsaved) {
    const answer = await sureOr(`${title} has changes that are not saved.${where}`, "Save", "Don't save");
    if (answer === "cancel") return;
    if (answer === "yes" && !(await savedNow(mode))) return;
    close();
    return;
  }
  if (await sure(`Close ${title}?${where}`, "Close")) close();
}

/** Save the piece and wait for it: true once its handle no longer says it is not saved; false if the save failed or never came. */
async function savedNow(mode: WorkspaceMode): Promise<boolean> {
  if (!pieceAction(mode, "save")) return false;
  const start = Date.now();
  while (Date.now() - start < 20_000) {
    await new Promise((r) => setTimeout(r, 250));
    const s = pieceStatusOf(mode);
    if (!s.saving && !s.unsaved) return true;
    // The save ended and the piece still says "Not saved": it failed, and the handle says why. The piece stays open.
    if (!s.saving && Date.now() - start > 2_000) return false;
  }
  return false;
}
