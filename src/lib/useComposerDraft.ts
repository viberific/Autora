/**
 * What is in the message box, for each chat: its words and the files, notebooks and folders going with them.
 *
 * Each chat has its own. One box shared by all of them had the words typed in one chat waiting to be sent in the next,
 * and a reload lost them (docs/REVIEW-2027-01.md, J-B6). Kept in this browser, the newest KEEP chats; an incognito chat's
 * is held in memory only.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Attachment } from "./attachments";
import type { NotebookRef } from "./notebooks";

type FolderRef = { id: string; name: string };
interface ChatDraft {
  text: string;
  files: Attachment[];
  books: NotebookRef[];
  folders: FolderRef[];
  /** What was being written when a command was asked for from a button (`/model`): back in the box once it is done. */
  aside?: string;
}
type Change<T> = T | ((now: T) => T);

const KEY = "autora-drafts";
const KEEP = 30;
const NO_DRAFT: ChatDraft = { text: "", files: [], books: [], folders: [] };

const blank = (d: ChatDraft) => !d.text && !d.aside && d.files.length + d.books.length + d.folders.length === 0;

/** The box's new words: a command that is over, or was let go of, gives back what it was put in front of. */
function withText(d: ChatDraft, text: string): ChatDraft {
  if (d.aside === undefined || text.startsWith("/")) return { ...d, text };
  const { aside, ...rest } = d;
  return { ...rest, text: joined(aside, text) };
}

/** Words added under the ones already there, which are never replaced. */
export const joined = (had: string, more: string) => (had.trim() && more.trim() ? `${had.trimEnd()}\n${more}` : had.trim() ? had : more);

/** A command in the box, with what was being written set aside for when it is done. */
export const withCommand = (d: ChatDraft, command: string): ChatDraft =>
  (d.text.trim() && !d.text.startsWith("/") ? { ...d, text: command, aside: d.text } : { ...d, text: command });

function readKept(): Record<string, ChatDraft> {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    const list = <T,>(v: unknown) => (Array.isArray(v) ? v.filter((x) => typeof (x as { id?: unknown } | null)?.id === "string") as T[] : []);
    return Object.fromEntries(Object.entries(raw as Record<string, Partial<ChatDraft> | null>).map(([id, d]) => [id, {
      text: typeof d?.text === "string" ? d.text : "", files: list<Attachment>(d?.files), books: list<NotebookRef>(d?.books), folders: list<FolderRef>(d?.folders),
      ...(typeof d?.aside === "string" ? { aside: d.aside } : {}),
    }]));
  } catch {
    return {};
  }
}

/** The chats with something waiting in their message box: New chat does not hand one of them out as an empty chat. */
export const chatsWithDrafts = () => Object.entries(readKept()).filter(([, d]) => !blank(d)).map(([id]) => id);

/** One chat's draft in what is kept, newest last; the others are as another window may have left them. */
function keep(id: string, draft: ChatDraft) {
  try {
    const { [id]: _was, ...rest } = readKept();
    const all = Object.entries(blank(draft) ? rest : { ...rest, [id]: draft }).slice(-KEEP);
    if (all.length > 0) localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(all)));
    else localStorage.removeItem(KEY);
  } catch {
    // No room or not allowed: it is still in the box.
  }
}

export function useComposerDraft(chat: string | null, incognito: string | null) {
  const here = chat ?? "";
  const [drafts, setDrafts] = useState<Record<string, ChatDraft>>(readKept);
  const draft = drafts[here] ?? NO_DRAFT;
  const at = useRef(here);
  // Before anything a person can press, so a change goes to the chat on the screen.
  useLayoutEffect(() => { at.current = here; }, [here]);

  /** Change a chat's draft: the one on the screen, or the one a message or an upload set out from. */
  const change = useCallback((to: (now: ChatDraft) => ChatDraft, of: string = at.current) => {
    setDrafts((all) => ({ ...all, [of]: to(all[of] ?? NO_DRAFT) }));
  }, []);

  // Typed before the chat had an id: the first one that opens has it.
  const early = drafts[""];
  useEffect(() => {
    if (!here || !early || blank(early)) return;
    setDrafts(({ "": first, ...all }) => ({ ...all, [here]: all[here] && !blank(all[here]) ? all[here] : first ?? NO_DRAFT }));
  }, [here, early]);

  // Written a moment after the last key, and at once when the page goes or another chat opens.
  useEffect(() => {
    if (!here || here === incognito) return;
    const write = () => keep(here, draft);
    const soon = window.setTimeout(write, 300);
    window.addEventListener("pagehide", write);
    return () => { window.clearTimeout(soon); window.removeEventListener("pagehide", write); write(); };
  }, [here, incognito, draft]);

  const set = useMemo(() => {
    const part = <K extends "files" | "books" | "folders">(key: K) => (to: Change<ChatDraft[K]>, of?: string) =>
      change((d) => ({ ...d, [key]: typeof to === "function" ? (to as (now: ChatDraft[K]) => ChatDraft[K])(d[key]) : to }), of);
    return {
      setDraft: (to: Change<string>, of?: string) => change((d) => withText(d, typeof to === "function" ? to(d.text) : to), of),
      setAttached: part("files"), setAttachedBooks: part("books"), setAttachedFolders: part("folders"),
    };
  }, [change]);
  return { draft: draft.text, attached: draft.files, attachedBooks: draft.books, attachedFolders: draft.folders, change, ...set };
}
