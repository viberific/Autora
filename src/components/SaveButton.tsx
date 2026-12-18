
/* The windows' Save is in each piece's menu now (docs/PANACEA-SPEC.md); what is left here is what they share for it. */

/** What a window's keep route answered, as the line the button shows. */
export async function keptAs(res: Response): Promise<string> {
  const body = (await res.json().catch(() => null)) as { name?: string; error?: string } | null;
  if (!res.ok) throw new Error(body?.error ?? `Autora answered ${res.status}`);
  return body?.name ? `Kept in Artifacts as ${body.name}` : "Saved";
}

/** A moment for edits still on their way (the windows save a short pause after the last one). */
export const settle = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
