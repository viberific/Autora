/**
 * Saved as you go (docs/PANACEA-SPEC.md, S-W5). A mark, a note or a turned page lives in the editor's memory until its Save writes the file, so a
 * page loaded again, or a phone that put the tab away, lost it. The editor's own Save cannot be pressed for the person: it takes the steps
 * Undo goes back over with it. This writes the document as it stands, the marks in it, a moment after the last change, and leaves the editor
 * as it is: still able to undo, still with a Save that settles everything.
 */
import { getCommandContext } from "../renderer/commands/context";
import { isSealed } from "../renderer/lib/sealed-edit";
import { buildCommitBytes, carriesLiveSignature, planCommit } from "../renderer/lib/workspace-commit";
import { showableFile } from "../renderer/state/selectors";
import { invoke } from "./core";
import { announce } from "./host";
import { writeFile } from "./fs";

/** How long the work rests before it is written; longer for a file that is slow to build, so that a big one is not built between every two strokes. */
const REST = 900, LOOK = 300;

type Work = { file: NonNullable<ReturnType<typeof showableFile>>; pages: readonly unknown[]; pending: boolean };

function now(): Work | null {
  const state = getCommandContext()?.state;
  const file = state && showableFile(state);
  if (!state || !file || file.importOnly) return null;
  return { file, pages: state.workspace.documents.filter((d) => d.path === file.path).map((d) => d.pages), pending: state.pageDirtyPaths.includes(file.path) };
}
const same = (a: Work | null, b: Work | null) => a?.file.path === b?.file.path && a?.file.buffer === b?.file.buffer && a?.pending === b?.pending
  && a?.pages.length === b?.pages.length && (a?.pages ?? []).every((p, i) => p === b!.pages[i]);

/** Whether this document can be written with nobody asked: a signature it carries would be broken, and a password it was opened with is not held. */
const unsigned = new WeakMap<object, Promise<boolean>>();
async function mayKeep(work: Work): Promise<boolean> {
  const { buffer } = work.file;
  if (!buffer || isSealed(work.file)) return false;
  if (!unsigned.has(buffer)) unsigned.set(buffer, carriesLiveSignature(buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer)).then((signed) => !signed));
  return unsigned.get(buffer)!;
}

/** The document's file as it is on the page now. Marks waiting in the editor are built into a copy; none waiting, the working copy is the document. */
async function write(work: Work): Promise<void> {
  if (!work.pending) { await invoke("save_as", { workingPath: work.file.workingPath, destPath: work.file.path }); return; }
  const { state } = getCommandContext()!;
  const plan = planCommit(state.workspace, state.files, [work.file.path])[0];
  if (!plan) return;
  const bytes = await buildCommitBytes(plan);
  if (same(work, now())) await writeFile(work.file.path, bytes);
}

export function installKeep(): void {
  let last: Work | null = null, since = 0, took = 0, busy = false;
  /** What the file on disk holds: the document as it was opened, applied or saved, or as it was last written here. */
  let kept: Work | null = null, marked = false, told = true;
  const say = (ok: boolean) => { if (ok !== told) { told = ok; announce("kept", { ok }); } };

  const step = async (atOnce = false) => {
    const work = now();
    if (!work) { last = kept = null; marked = false; return; }
    if (!same(work, last)) { last = work; since = Date.now(); }
    // Opened, applied or saved: the server has put that in the file itself (server/spectra/commands.ts), unless marks were written over it here.
    if (!work.pending && !marked) { kept = work; say(true); return; }
    if (busy || same(work, kept) || (!atOnce && Date.now() - since < Math.max(REST, took * 4))) return;
    busy = true;
    const began = Date.now();
    try {
      if (!(await mayKeep(work))) { say(false); return; }
      await write(work);
      if (same(work, now())) { kept = work; marked = work.pending; say(true); }
    } catch (err) {
      console.warn("the PDF could not be kept as it is", err);
      kept = work; // Tried again with the next change, not every moment.
      say(false);
    } finally {
      took = Date.now() - began;
      busy = false;
    }
  };
  window.setInterval(() => void step(), LOOK);
  document.addEventListener("visibilitychange", () => { if (document.hidden) void step(true); });
}
