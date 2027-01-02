/**
 * Something a person pressed, asked of the server, and said when it does not work.
 *
 * A press that fails without a word looks like one that was missed (docs/REVIEW-2027-01.md, J-B21). Asking in the
 * background (a poll, a look at something) stays quiet and is not this.
 */
export const TROUBLE = "autora:trouble";

/** Say something did not work, wherever the person is (Trouble.tsx shows it). */
export const sayTrouble = (text: string) => { window.dispatchEvent(new CustomEvent(TROUBLE, { detail: text })); };

/** Why an answer is no good: the server's own reason, or that there was no answer. */
export async function whyNot(res: Response | null): Promise<string> {
  if (!res) return "Could not reach the server";
  const body = (await res.clone().json().catch(() => null)) as { error?: unknown } | null;
  return typeof body?.error === "string" && body.error ? body.error.replace(/\.\s*$/, "") : `The server refused it (${res.status})`;
}

/** Ask, and say `what` was not done when it was not. The answer, or null. */
export async function ask(what: string, url: string, body?: unknown, method = "POST"): Promise<Response | null> {
  const res = await fetch(url, {
    method, ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  }).catch(() => null);
  if (res?.ok) return res;
  sayTrouble(`${what}. ${await whyNot(res)}.`);
  return null;
}
