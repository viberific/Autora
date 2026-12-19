/**
 * Reading a fetch response's body with a ceiling. A response of unknown size read with `res.text()` is held whole in
 * memory however big it turns out to be, and only then cut: a large or endless reply from a page the agent or an
 * automation fetched could take the server's memory with it. These stop reading at the limit and cancel the rest.
 */

/** Up to `limit` bytes of a body, as they came; `truncated` when there was more (and what was read stops at the limit). */
export async function readBytes(res: Response, limit: number): Promise<{ data: Buffer; truncated: boolean }> {
  const reader = res.body?.getReader();
  if (!reader) return { data: Buffer.alloc(0), truncated: false };
  const chunks: Buffer[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (size + value.byteLength > limit) {
      chunks.push(Buffer.from(value.subarray(0, limit - size)));
      await reader.cancel().catch(() => undefined);
      return { data: Buffer.concat(chunks), truncated: true };
    }
    chunks.push(Buffer.from(value));
    size += value.byteLength;
  }
  return { data: Buffer.concat(chunks), truncated: false };
}

/** Up to `limit` bytes of a body as UTF-8 text; `truncated` when there was more. */
export async function readCapped(res: Response, limit: number): Promise<{ text: string; truncated: boolean }> {
  const { data, truncated } = await readBytes(res, limit);
  return { text: data.toString("utf8"), truncated };
}
