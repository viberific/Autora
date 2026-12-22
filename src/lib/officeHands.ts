/**
 * What the page does for an Office editor in its frame (office/shim/hands.js), because the frame has no origin of its own: the
 * clipboard, handing a file to the person's device, opening a link, and taking the files a command needs to the server.
 */

/** One thing on a clipboard: the same content in each kind it is offered in. */
type ClipKinds = Record<string, Blob>;

/** Only in answer to a click or a key: a frame that has not just been used gets nothing of the clipboard, and puts nothing on it. */
function justUsed() {
  if (navigator.userActivation && !navigator.userActivation.isActive) throw new Error("nobody asked for the clipboard");
}

export async function readClipboard(): Promise<ClipKinds[]> {
  justUsed();
  if (!navigator.clipboard) throw new Error("this browser gives a page the clipboard only over https");
  if (!navigator.clipboard.read) return [{ "text/plain": new Blob([await navigator.clipboard.readText()], { type: "text/plain" }) }];
  const items = await navigator.clipboard.read();
  return Promise.all(items.map(async (item) => Object.fromEntries(await Promise.all(item.types.map(async (type) => [type, await item.getType(type)] as const)))));
}

export async function writeClipboard(items: unknown): Promise<void> {
  justUsed();
  if (!navigator.clipboard?.write) throw new Error("this browser gives a page the clipboard only over https");
  const list = (Array.isArray(items) ? items : []).map((kinds) =>
    Object.fromEntries(Object.entries((kinds ?? {}) as Record<string, unknown>).filter((e): e is [string, Blob] => e[1] instanceof Blob)));
  await navigator.clipboard.write(list.filter((k) => Object.keys(k).length > 0).map((k) => new ClipboardItem(k)));
}

/** A file name that any device takes. */
const nameFor = (name: unknown, fallback: string) =>
  String(name ?? "").replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-").trim().slice(0, 120) || fallback;

/**
 * Hand files over as a download: one as it is, several in one archive called `as`. `{name}` in a name is `stem`, what the person
 * calls the document: the editor in the frame knows only the file its engine works on.
 */
export async function giveFiles(files: unknown, as: unknown, stem: string): Promise<void> {
  const called = (name: unknown, fallback: string) => nameFor(String(name ?? "").replace("{name}", () => stem), fallback);
  const list = (Array.isArray(files) ? files : []).filter((f): f is { name?: unknown; blob: Blob } => (f as { blob?: unknown })?.blob instanceof Blob);
  if (!list.length) throw new Error("there was nothing to hand over");
  let blob = list[0]!.blob;
  let name = called(list[0]!.name, "file");
  if (list.length > 1) {
    const { zipSync } = await import("fflate");
    // Pictures are packed already: stored as they are.
    const entries = await Promise.all(list.map(async (f, i) => [called(f.name, `file-${i + 1}`), [new Uint8Array(await f.blob.arrayBuffer()), { level: 0 }]] as const));
    blob = new Blob([zipSync(Object.fromEntries(entries) as Parameters<typeof zipSync>[0]) as Uint8Array<ArrayBuffer>], { type: "application/zip" });
    name = `${called(as, "files")}.zip`;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Open a link from a document in a tab of its own. Anything but a web address, an email or a phone number is left alone. */
export function openLink(url: unknown): void {
  let to: URL;
  try { to = new URL(String(url)); } catch { return; }
  if (!["http:", "https:", "mailto:", "tel:"].includes(to.protocol)) return;
  window.open(to.href, "_blank", "noopener,noreferrer");
}

/** The most one file may hold: what a document kept in Artifacts may hold (server/artifacts.ts). */
const MOST = 50 * 1024 * 1024;

/** Take the files a command needs to the server, one after another; what comes back names them for the call itself. */
export async function sendFiles(files: unknown, address: (name: string) => string): Promise<string[]> {
  const out: string[] = [];
  for (const file of (Array.isArray(files) ? files : []).filter((f): f is File => f instanceof File)) {
    if (file.size > MOST) throw new Error(`${file.name} is too large: a file can be 50 MB at most.`);
    const res = await fetch(address(file.name), { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: file });
    const got = (await res.json().catch(() => ({}))) as { file?: string; error?: string };
    if (!res.ok || !got.file) throw new Error(got.error ?? `the server answered ${res.status}`);
    out.push(got.file);
  }
  return out;
}
