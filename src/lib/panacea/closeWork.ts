import { pieceAction, pieceStatusOf } from "../pieceBus";
import { leave } from "../leaving";
import { sure, sureOr } from "../sure";
import type { PieceKey } from "../workspace";

/**
 * Closing a piece of work (docs/PANACEA-SPEC.md, S-W8). It always asks. Work that is not saved gets three answers, Save,
 * Don't save and Cancel, and Save closes only once the save went through; the question says how many other pieces show
 * this one's work (its joins), since they lose it too. What an editor still holds (a word only just typed) is kept first, as it is on
 * leaving a chat; after "Don't save" it is not.
 */
export async function closeAsking(mode: PieceKey, title: string, shownIn: number, close: () => void): Promise<void> {
  const where = shownIn ? ` It is shown in ${shownIn === 1 ? "one other piece" : `${shownIn} other pieces`}, which ${shownIn === 1 ? "loses" : "lose"} it.` : "";
  if (pieceStatusOf(mode).unsaved) {
    const answer = await sureOr(`${title} has changes that are not saved.${where}`, "Save", "Don't save");
    if (answer === "cancel") return;
    if (answer === "yes" && !(await savedNow(mode))) return;
    close();
    return;
  }
  if (!(await sure(`Close ${title}?${where}`, "Close"))) return;
  await leave();
  close();
}

/**
 * Closing several picked pieces (S-C5a): one question for all of them, which names the ones that are not saved. Save closes
 * each once its own save went through; one whose save fails stays open, and its handle says why. True unless it was cancelled.
 */
export async function closeManyAsking(pieces: readonly { key?: PieceKey; title: string; close: () => void }[]): Promise<boolean> {
  const all = `Close ${pieces.length} pieces?`;
  const unsaved = pieces.filter((p) => p.key && pieceStatusOf(p.key).unsaved);
  if (!unsaved.length) {
    if (!(await sure(all, "Close"))) return false;
    await leave();
    for (const p of pieces) p.close();
    return true;
  }
  const names = unsaved.map((p) => p.title);
  const which = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)} have` : `${names[0]} has`;
  const answer = await sureOr(`${all} ${which} changes that are not saved.`, "Save", "Don't save");
  if (answer === "cancel") return false;
  await Promise.all(pieces.map(async (p) => {
    if (answer === "yes" && p.key && unsaved.includes(p) && !(await savedNow(p.key))) return;
    p.close();
  }));
  return true;
}

/** Save the piece and wait for it: true once its handle no longer says it is not saved; false if the save failed or never came. */
async function savedNow(mode: PieceKey): Promise<boolean> {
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
