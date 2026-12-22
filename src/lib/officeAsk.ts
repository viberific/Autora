import type { OfficeKind } from "./officedesk";

/**
 * What a document in its frame asks of the chat it is in (office/shim/ask.js): the files it can name with "/", and the words
 * typed for Autora at "#", at Ask Autora or in the menu.
 */
const APP_NAME: Record<OfficeKind, string> = { docx: "Pages", xlsx: "Sheets", pptx: "Slides" };

/** The chat's artifacts, and those of the folder it is in. */
export async function chatFiles(sessionId: string): Promise<{ id: string; name: string; mime: string }[]> {
  const res = await fetch("/api/artifacts", { cache: "no-store" });
  const data = (res.ok ? await res.json().catch(() => ({})) : {}) as {
    artifacts?: { id: string; name: string; mime?: string; session?: string; folder?: string }[];
    chats?: Record<string, string>;
  };
  const chats = data.chats ?? {};
  const folder = chats[sessionId];
  const inFolder = (a: { session?: string; folder?: string }) => !!folder && (a.folder ?? (a.session ? chats[a.session] : undefined)) === folder;
  return (Array.isArray(data.artifacts) ? data.artifacts : [])
    .filter((a) => a.session === sessionId || inFolder(a))
    .map((a) => ({ id: a.id, name: a.name, mime: a.mime ?? "" }));
}

/** A few words either side of the pick, kept to one line with no straight quote, as an attribute. */
const near = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").replace(/"/g, "\u201d").slice(0, 80);

/** Words for Autora from the document, sent to its chat as the person's message, with what they had picked. Throws when it does not arrive. */
export async function askFromDocument(sessionId: string, kind: OfficeKind, asked: Record<string, unknown>): Promise<void> {
  const instruction = String(asked.instruction ?? "").trim();
  const attachments = Array.isArray(asked.attachments) ? asked.attachments.filter((x): x is string => typeof x === "string" && x.length > 0) : [];
  if (!instruction && !attachments.length) return;
  const range = String(asked.range ?? "");
  const picked = String(asked.text ?? "");
  // What is around the pick, so the agent changes the right one of several alike (server/docask.ts reads these back).
  const around = (["before", "after"] as const).map((k) => (near(asked[k]) ? ` ${k}="${near(asked[k])}"` : "")).join("");
  const line = `[Autora ${APP_NAME[kind]}${range ? `: ${range}` : ""}] ${instruction}`;
  const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/message`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    // `fromDoc`: it came from the document, so the server skips the thinking and answers right away.
    body: JSON.stringify({ text: picked ? `${line}\n<selection${around}>\n${picked}\n</selection>` : line, fromDoc: true, ...(attachments.length ? { attachments } : {}) }),
  });
  if (!res.ok) throw new Error(`the server answered ${res.status}`);
}
