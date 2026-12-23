/** What `look` finds, as soon as it finds something: the editor draws and settles in its own time. Null when it has not by then. */
export async function until<T>(look: () => T | null | undefined | false, ms = 1500): Promise<T | null> {
  for (const end = performance.now() + ms; ;) {
    const got = look();
    if (got) return got;
    if (performance.now() > end) return null;
    await new Promise((r) => setTimeout(r, 40));
  }
}
