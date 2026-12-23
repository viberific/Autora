/** A sentence with every file it names called by its name alone, not by where it lies (wording.ts). `told` is what was put into the sentence. */
export function namesOnly(said: string, told: Readonly<Record<string, unknown>>): string {
  for (const value of Object.values(told)) {
    if (typeof value !== "string" || !/^\/[^/]+\/./.test(value)) continue;
    said = said.split(value).join(value.split(/, (?=\/)/).map((path) => path.replace(/\/+$/, "").split("/").pop()!).join(", "));
  }
  return said;
}
