/** Kept apart from the Load button, so the app can load a file without the button and its picker in the first download. */
import type { LoadApp } from "./loadable";
import type { ArtifactInfo } from "./notebooks";
import { sure } from "./sure";

export type LoadResult = { kind?: string; engine?: string; artifact?: string; name?: string; said?: string; error?: string; replaceRequired?: boolean };

/**
 * Open a saved file in an app with no turn: the request Load makes, asking before it replaces open work. Null when
 * the person chose to keep what is open; throws with the reason it was refused.
 */
export async function loadInto(app: LoadApp, session: string, file: Pick<ArtifactInfo, "id">): Promise<LoadResult | null> {
  const request = (replace = false) => fetch(`/api/sessions/${encodeURIComponent(session)}/load`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ app, artifact: file.id, ...(replace ? { replace: true } : {}) }),
  });
  let res = await request();
  let body = (await res.json().catch(() => ({}))) as LoadResult;
  if (res.status === 409 && body.replaceRequired) {
    if (!(await sure(`${body.error ?? "This replaces open work."} Save a copy first if you want to keep it.`, "Replace work"))) return null;
    res = await request(true);
    body = await res.json().catch(() => ({})) as LoadResult;
  }
  if (!res.ok) throw new Error(body.error ?? `Autora answered ${res.status}`);
  return body;
}
