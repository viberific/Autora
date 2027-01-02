/**
 * The Code page's side of /api/code (server/routes/code.ts): projects in the work folder, their files, finding where a
 * thing picked on the site is written, and the model's two jobs (a line over each part, rewriting a part).
 */

export type ProjectKind = "web" | "react" | "node" | "python" | "godot" | "files";
export interface CodeProject { name: string; kind: ProjectKind; site: string | null; changed: number }
export interface CodeEntry { path: string; dir: boolean; size: number; text: boolean }
export interface Match { path: string; line: number; from: number; to: number; why: string; score: number }

/** A refusal from the server, with its status, and for a save that lost a race, what the file is now. */
export class CodeApiError extends Error {
  constructor(readonly status: number, message: string, readonly hash?: string) { super(message); }
}

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({})) as { error?: string; hash?: string };
  if (!res.ok) throw new CodeApiError(res.status, data.error ?? `The server said ${res.status}.`, data.hash);
  return data as T;
}

const qs = (o: Record<string, string>) => new URLSearchParams(o).toString();

export const codeApi = {
  projects: () => call<{ projects: CodeProject[] }>("GET", "/api/code/projects").then((r) => r.projects),
  copyRepo: (repo: string, name: string) => call<{ project: CodeProject }>("POST", "/api/code/projects", { repo, name }).then((r) => r.project),
  newProject: (name: string, starter: "web" | "empty") =>
    call<{ project: CodeProject }>("POST", "/api/code/projects", { name, starter }).then((r) => r.project),
  tree: (project: string) => call<{ files: CodeEntry[] }>("GET", `/api/code/tree?${qs({ project })}`).then((r) => r.files),
  read: (project: string, path: string) => call<{ text: string; hash: string }>("GET", `/api/code/file?${qs({ project, path })}`),
  hash: (project: string, path: string) =>
    call<{ hash: string }>("GET", `/api/code/file?${qs({ project, path, hashOnly: "1" })}`).then((r) => r.hash),
  write: (project: string, path: string, text: string, base: string | null) =>
    call<{ hash: string }>("PUT", "/api/code/file", { project, path, text, base: base ?? undefined }).then((r) => r.hash),
  create: (project: string, path: string, dir = false) => call("POST", "/api/code/new", { project, path, dir }),
  rename: (project: string, from: string, to: string) => call("POST", "/api/code/rename", { project, from, to }),
  remove: (project: string, path: string) => call("POST", "/api/code/delete", { project, path }),
  find: (project: string, picked: { tag?: string; id?: string; classes?: string[]; text?: string }) =>
    call<{ matches: Match[] }>("POST", "/api/code/find", { project, ...picked }).then((r) => r.matches),
  explain: (path: string, sections: { hash: string; title: string; code: string }[], cachedOnly = false) =>
    call<{ notes: Record<string, string> }>("POST", "/api/code/explain", { path, sections, cachedOnly }).then((r) => r.notes),
  rewrite: (a: { path: string; text: string; from: number; to: number; before: string; after: string }) =>
    call<{ code: string }>("POST", "/api/code/rewrite", a).then((r) => r.code),
  guide: (a: { path: string; text: string; from: number; to: number; english: string; question: string }) =>
    call<{ answer: string; code: string | null }>("POST", "/api/code/guide", a),
  siteUrl: (project: string) => `/api/code/site/${encodeURIComponent(project)}/`,
};
