import { sayOnCanvas } from "../lib/panaceaBridge";

/* The windows' Save is in each piece's menu now (docs/PANACEA-SPEC.md); what is left here is what they share for it. */

/** What a window's keep route answered, as the line the button shows. */
export async function keptAs(res: Response): Promise<string> {
  const body = (await res.json().catch(() => null)) as { name?: string; error?: string } | null;
  if (!res.ok) throw new Error(body?.error ?? `Autora answered ${res.status}`);
  return body?.name ? `Kept in Artifacts as ${body.name}` : "Saved";
}

/** Duplicate for a piece the server holds the file of: what is on screen is written first, then its copy goes to Artifacts. */
export async function makeCopy(app: "studio" | "photo" | "game" | "cad", sessionId: string, written: () => Promise<unknown>): Promise<void> {
  await written();
  const res = await fetch(`/api/${app}/${encodeURIComponent(sessionId)}/keep?copy=1`, { method: "POST" });
  const body = (await res.json().catch(() => null)) as { name?: string; error?: string } | null;
  if (!res.ok) throw new Error(body?.error ?? `Autora answered ${res.status}`);
  sayOnCanvas(`Made a copy, ${body?.name ?? "a copy"}, kept in Artifacts`);
}

/** A moment for edits still on their way (the windows save a short pause after the last one). */
export const settle = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
