/**
 * The models each vendor said it has, kept on disk next to the settings, so a restart (an Umbrel update, a reboot) does not
 * shrink every picker back to the short table Autora ships until someone presses Check or Refresh again (the person,
 * 2026-12-13: "those that do [connect] don't show all the models available"). Holds only model ids, names and prices: no keys.
 */
import fs from "node:fs";
import path from "node:path";
import { listModels } from "./llm";
import { PROVIDERS, rememberModels, type ModelSpec } from "./providers";
import { baseUrlFor, keyFor, stateFilePath, usableProvider } from "./state";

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

/** When each vendor last answered with its list, in this process. Empty after a restart, so the first sweep asks them all. */
const listedAt = new Map<string, number>();

/** One vendor's list as it answered now, replacing what it said before. */
export function saveModelList(providerId: string, models: ModelSpec[], dir?: string): void {
  listedAt.set(providerId, Date.now());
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

/** How old a vendor's list may get before it is asked again. Vendors add models weekly, sometimes daily (DeepSeek's dated
    V4.1 Flash snapshot, 2026-12-14), and the lists were only asked for when someone pressed Check or Refresh, so a new model
    stayed missing from every picker until then (the person, 2026-12-15). */
export const MODEL_LIST_MAX_AGE_MS = 6 * 3600_000;

interface RefreshDeps {
  list?: typeof listModels;
  usable?: (id: string) => boolean;
  now?: number;
  dir?: string;
}

/**
 * Ask every connected vendor that publishes a list (and has not answered within MODEL_LIST_MAX_AGE_MS) what it has now, and
 * keep the answers. A vendor that does not answer keeps the list it had; one failure never stops the others. Returns the ids
 * that answered.
 */
export async function refreshModelLists(deps: RefreshDeps = {}): Promise<string[]> {
  const list = deps.list ?? listModels;
  const usable = deps.usable ?? usableProvider;
  const now = deps.now ?? Date.now();
  const due = PROVIDERS.filter((p) => p.listable && !p.cli && usable(p.id) && now - (listedAt.get(p.id) ?? 0) >= MODEL_LIST_MAX_AGE_MS);
  const answered: string[] = [];
  await Promise.all(due.map(async (p) => {
    try {
      const models = await list(p.id, keyFor(p.id), baseUrlFor(p.id));
      if (models.length === 0) return;
      rememberModels(p.id, models);
      saveModelList(p.id, models, deps.dir);
      answered.push(p.id);
    } catch (err) {
      console.warn(`[models] ${p.label} did not list its models: ${err instanceof Error ? err.message : String(err)}`);
    }
  }));
  return answered.sort();
}

/** Keep the pickers current without anyone pressing Refresh: once shortly after start, then on a timer. */
export function keepModelListsFresh(): void {
  setTimeout(() => void refreshModelLists(), 20_000).unref();
  setInterval(() => void refreshModelLists(), 3600_000).unref();
}
