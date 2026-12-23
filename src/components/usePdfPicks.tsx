import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { LibraryPicker } from "./LibraryPicker";
import { pdfPick, pickAccept, pickAnswer, pickFits, type PdfPick } from "../lib/pdfPicks";
import type { ArtifactInfo } from "../lib/notebooks";

/** One file into the window's own folder on the server, where the editor can read it: its path there (server/spectra.ts, `/pick`). */
async function hand(session: string, file: ArtifactInfo | File): Promise<string> {
  const at = `/api/spectra/pick?session=${encodeURIComponent(session)}`;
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
 * `answer` takes one of the editor's commands and gives what to answer it with, or null when the command asks for no file.
 */
export function usePdfPicks(session: string): { answer: (command: string, args: unknown) => Promise<unknown> | null; picker: ReactNode; cancel: () => void } {
  const [pick, setPick] = useState<PdfPick | null>(null);
  const waiting = useRef<{ pick: PdfPick; done: (value: unknown) => void; fail: (err: unknown) => void } | null>(null);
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
    return new Promise((done, fail) => {
      waiting.current = { pick: asked, done, fail };
      setPick(asked);
    });
  }, [cancel]);

  const take = useCallback((files: readonly (ArtifactInfo | File)[]) => {
    const w = waiting.current;
    if (!w) return;
    waiting.current = null;
    setPick(null);
    Promise.all((w.pick.several ? files : files.slice(0, 1)).map((f) => hand(session, f))).then((paths) => w.done(pickAnswer(w.pick, paths)), w.fail);
  }, [session]);

  const filter = useCallback((f: ArtifactInfo) => !!pick && pickFits(pick, f.name), [pick]);
  const device = useMemo(() => (pick ? { accept: pickAccept(pick), several: !!pick.several, onFiles: take } : undefined), [pick, take]);
  return {
    answer, cancel,
    picker: pick && <LibraryPicker tabs={["files"]} title={pick.title} action="Use" filter={filter} single={!pick.several} device={device}
      onClose={cancel} onPick={(picked) => take(picked.files)} />,
  };
}
