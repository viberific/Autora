/**
 * Words for Autora from anywhere but the message box: the Ask field of a piece's menu, a document, a card, a widget, a lesson.
 * They go to the chat as the person's own message. When they do not arrive they come back to the message box, so nothing typed
 * is lost with the menu it was typed in.
 */
const BACK = "autora:words-back";

/** What a piece says beside its own work when they did not arrive; the line at the message box says the same. */
export const UNSENT = "Not sent: Autora could not be reached. Your words are in the message box.";

interface WordsOptions {
  /** What the person wrote, when `text` says more than that to Autora (which piece, what was picked). */
  words?: string;
  /** It came from a piece, so the server skips the thinking and answers right away. */
  fromDoc?: boolean;
  attachments?: string[];
}

/** Sends them. False when they did not arrive, and by then they are in the message box. */
export async function sendWords(session: string, text: string, { words = text, ...rest }: WordsOptions = {}): Promise<boolean> {
  const res = await fetch(`/api/sessions/${encodeURIComponent(session)}/message`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, ...rest }),
  }).catch(() => null);
  if (!res?.ok) window.dispatchEvent(new CustomEvent(BACK, { detail: { session, words } }));
  return !!res?.ok;
}

/** The message box of this chat takes them back. */
export function onWordsBack(session: string, take: (words: string) => void): () => void {
  const hear = (e: Event) => {
    const back = (e as CustomEvent<{ session: string; words: string }>).detail;
    if (back.session === session) take(back.words);
  };
  window.addEventListener(BACK, hear);
  return () => window.removeEventListener(BACK, hear);
}
