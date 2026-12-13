/**
 * The models each vendor said it has, kept on disk next to the settings, so a restart (an Umbrel update, a reboot) does not
 * shrink every picker back to the short table Autora ships until someone presses Check or Refresh again (the person,
 * 2026-12-13: "those that do [connect] don't show all the models available"). Holds only model ids, names and prices: no keys.
 */
import fs from "node:fs";
import path from "node:path";
import { PROVIDERS, rememberModels, type ModelSpec } from "./providers";
import { stateFilePath } from "./state";

const fileOf = (dir?: string) => path.join(dir ?? path.dirname(stateFilePath()), "models.json");

/** What was listed before, put back into the pickers. A missing or unreadable file is no lists, never a failure. */
export function loadModelLists(dir?: string): number {
  let raw: unknown;
  try { raw = JSON.parse(fs.readFileSync(fileOf(dir), "utf8")); } catch { return 0; }
  if (!raw || typeof raw !== "object") return 0;
  let n = 0;
  for (const [id, models] of Object.entries(raw as Record<string, unknown>)) {
    if (!PROVIDERS.some((p) => p.id === id) || !Array.isArray(models)) continue;
    const good = models.filter((m): m is ModelSpec => !!m && typeof m === "object" && typeof (m as ModelSpec).id === "string");
    rememberModels(id, good);
    n += good.length;
  }
  return n;
}

/** One vendor's list as it answered now, replacing what it said before. */
export function saveModelList(providerId: string, models: ModelSpec[], dir?: string): void {
  const file = fileOf(dir);
  let all: Record<string, ModelSpec[]> = {};
  try { all = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, ModelSpec[]>; } catch { /* the first one */ }
  all[providerId] = models;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(all));
    fs.renameSync(tmp, file);
  } catch (err) {
    console.warn(`[models] could not keep ${providerId}'s model list: ${err instanceof Error ? err.message : String(err)}`);
  }
}
