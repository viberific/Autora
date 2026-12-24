import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { LibraryPicker } from "./LibraryPicker";
import { asPages, pdfPick, pickAccept, pickAnswer, pickFits, type PdfPick } from "../lib/pdfPicks";
import { errorMessage } from "../lib/errors";
import type { ArtifactInfo } from "../lib/notebooks";

/** "a", "a and b", "a, b and c". */
const inARow = (names: string[]): string => (names.length < 2 ? names.join() : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

/** One file into the window's own folder on the server, where the editor can read it: its path there (server/spectra.ts, `/pick`). */
async function hand(session: string, file: ArtifactInfo | File, pages: boolean): Promise<string> {
  const at = `/api/spectra/pick?session=${encodeURIComponent(session)}${pages ? "&as=pages" : ""}`;
  const res = file instanceof File
    ? await fetch(at, { method: "POST", headers: { "Content-Type": "application/octet-stream", "X-File-Name": encodeURIComponent(file.name) }, body: file })
    : await fetch(`${at}&artifact=${encodeURIComponent(file.id)}`, { method: "POST" });
  const body = await res.json().catch(() => ({})) as { path?: string; error?: string };
  if (!res.ok || !body.path) throw new Error(body.error ?? `${file.name} could not be read (${res.status}).`);
  return body.path;
}

/**
 * The PDF editor's "choose a file" steps, answered by the page (lib/pdfPicks.ts): Autora's own picker, with what is saved in Artifacts and
 * whatever is on the person's device. A file from the device is only lent to the editor: it is not kept in Artifacts, as it may be the
 * certificate they sign with.
 *
 * `answer` takes one of the editor's commands and gives what to answer it with, or null when the command asks for no file. `busy` is what
 * to say while a Word file is being laid out, which takes a few seconds. A file that cannot be read is told by `onTrouble`, and the others go on.
 */
export function usePdfPicks(session: string, onTrouble: Dispatch<SetStateAction<string | null>>): { answer: (command: string, args: unknown) => Promise<unknown> | null; picker: ReactNode; busy: string | null; cancel: () => void } {
  const [busy, setBusy] = useState<string | null>(null);
  const [pick, setPick] = useState<PdfPick | null>(null);
  const waiting = useRef<{ pick: PdfPick; done: (value: unknown) => void } | null>(null);
  const cancel = useCallback(() => {
    const w = waiting.current;
    waiting.current = null;
    setPick(null);
    w?.done(pickAnswer(w.pick, []));
  }, []);
  // The window going away answers what was still asked.
  useEffect(() => cancel, [cancel]);

  const answer = useCallback((command: string, args: unknown): Promise<unknown> | null => {
    const asked = pdfPick(command, args);
    if (!asked) return null;
    cancel(); // one question at a time: a second one is the person having gone on
    return new Promise((done) => {
      waiting.current = { pick: asked, done };
      setPick(asked);
    });
  }, [cancel]);

  const take = useCallback((files: readonly (ArtifactInfo | File)[]) => {
    const w = waiting.current;
    if (!w) return;
    waiting.current = null;
    setPick(null);
    const picked = w.pick.several ? files : files.slice(0, 1), laid = picked.filter((f) => asPages(w.pick, f.name));
    if (laid.length) setBusy(`Making pages of ${inARow(laid.map((f) => f.name))}…`);
    void Promise.allSettled(picked.map((f) => hand(session, f, laid.includes(f)))).then((got) => {
      setBusy(null);
      const paths = got.flatMap((g) => (g.status === "fulfilled" ? [g.value] : []));
      const why = got.find((g) => g.status === "rejected")?.reason as Error | undefined;
      if (why) {
        const said = errorMessage(why);
        onTrouble(said);
        setTimeout(() => onTrouble((now) => (now === said ? null : now)), 12_000);
      }
      w.done(pickAnswer(w.pick, paths));
    });
  }, [session, onTrouble]);

  const filter = useCallback((f: ArtifactInfo) => !!pick && pickFits(pick, f.name), [pick]);
  const device = useMemo(() => (pick ? { accept: pickAccept(pick), several: !!pick.several, onFiles: take } : undefined), [pick, take]);
  return {
    answer, cancel, busy,
    picker: pick && <LibraryPicker tabs={["files"]} title={pick.title} action="Use" filter={filter} single={!pick.several} device={device}
      onClose={cancel} onPick={(picked) => take(picked.files)} />,
  };
}
