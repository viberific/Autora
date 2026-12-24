/**
 * What a browser leaves out of a page it does not call secure, and out of a frame with no origin.
 *
 * Autora on a home server is mostly opened at a plain http address (http://umbrel.local). There `crypto.randomUUID`,
 * `crypto.subtle` and `navigator.clipboard` do not exist, and the editor leans on all three: the stages of every change to the
 * file are named by an id and checked by their SHA-256, so a blank page, an undo, a filled form and a merge each failed without
 * a word, and Copy ended in "Cannot read properties of undefined". On https the ids and the digest are the browser's own; its
 * clipboard is refused to this frame at any address (a permissions policy), so copying is always done here.
 */

/** The digest of `data`, as `crypto.subtle.digest("SHA-256", data)` gives it (FIPS 180-4). */
export function sha256(data: Uint8Array): Uint8Array<ArrayBuffer> {
  const k = K, h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  // The message, a 1 bit, zeros, and its length in bits: the last one or two blocks are made apart, so a large file is not copied.
  const whole = data.length - (data.length % 64), rest = data.subarray(whole);
  const tail = new Uint8Array(rest.length < 56 ? 64 : 128);
  tail.set(rest);
  tail[rest.length] = 0x80;
  const ends = new DataView(tail.buffer);
  ends.setUint32(tail.length - 8, Math.floor(data.length / 0x20000000));
  ends.setUint32(tail.length - 4, (data.length * 8) >>> 0);
  const w = new Uint32Array(64);
  const turn = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  const blocks = (bytes: Uint8Array) => {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let at = 0; at < bytes.length; at += 64) {
      for (let i = 0; i < 16; i++) w[i] = view.getUint32(at + i * 4);
      for (let i = 16; i < 64; i++) {
        const a = w[i - 15], b = w[i - 2];
        w[i] = w[i - 16] + (turn(a, 7) ^ turn(a, 18) ^ (a >>> 3)) + w[i - 7] + (turn(b, 17) ^ turn(b, 19) ^ (b >>> 10));
      }
      let [a, b, c, d, e, f, g, last] = h;
      for (let i = 0; i < 64; i++) {
        const one = (last + (turn(e, 6) ^ turn(e, 11) ^ turn(e, 25)) + ((e & f) ^ (~e & g)) + k[i] + w[i]) | 0;
        const two = ((turn(a, 2) ^ turn(a, 13) ^ turn(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        last = g; g = f; f = e; e = (d + one) | 0; d = c; c = b; b = a; a = (one + two) | 0;
      }
      h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += last;
    }
  };
  if (whole) blocks(data.subarray(0, whole));
  blocks(tail);
  const out = new Uint8Array(32), view = new DataView(out.buffer);
  h.forEach((v, i) => view.setUint32(i * 4, v));
  return out;
}

/** The first 32 bits of the fractions of the cube roots of the first 64 primes, which is what SHA-256 mixes in. */
const K = (() => {
  const out = new Uint32Array(64);
  for (let n = 2, i = 0; i < 64; n++) {
    let prime = true;
    for (let d = 2; d * d <= n; d++) if (n % d === 0) { prime = false; break; }
    if (prime) out[i++] = Math.floor((Math.cbrt(n) % 1) * 0x100000000);
  }
  return out;
})();

/** A version 4 UUID from the browser's own random numbers, which every page has. */
export function uuid(): `${string}-${string}-${string}-${string}-${string}` {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const hex = Array.from(b, (n) => n.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const bytesOf = (data: BufferSource): Uint8Array =>
  ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : new Uint8Array(data);

/** Words on the clipboard by the older way, which a frame may use after a press. The keys go back to what had them. */
async function writeText(text: string): Promise<void> {
  const had = document.activeElement, picked = getSelection();
  const kept = picked && picked.rangeCount ? picked.getRangeAt(0).cloneRange() : null;
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.cssText = "position:fixed;top:0;left:0;opacity:0;pointer-events:none";
  document.body.appendChild(area);
  area.select();
  let ok = false;
  try { ok = document.execCommand("copy"); } catch { /* refused */ }
  area.remove();
  if (had instanceof HTMLElement && had !== document.body) had.focus({ preventScroll: true });
  if (kept && picked) { picked.removeAllRanges(); picked.addRange(kept); }
  if (!ok) throw new DOMException("The browser did not take the words to copy.", "NotAllowedError");
}

export function installPlain(): void {
  const give = (on: object, name: string, value: unknown) => {
    try { Object.defineProperty(on, name, { value, configurable: true }); } catch { /* the browser keeps its own */ }
  };
  if (typeof crypto.randomUUID !== "function") give(crypto, "randomUUID", uuid);
  if (!crypto.subtle) {
    give(crypto, "subtle", {
      digest: async (how: string | { name: string }, data: BufferSource) => {
        const name = (typeof how === "string" ? how : how.name).toUpperCase();
        if (name !== "SHA-256") throw new DOMException(`${name} needs a secure page.`, "NotSupportedError");
        return sha256(bytesOf(data)).buffer;
      },
    });
  }
  // A frame with no origin: only the page opened on its own has a clipboard it may use.
  if (window.parent !== window || !navigator.clipboard) give(navigator, "clipboard", { writeText });
}
