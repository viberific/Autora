/**
 * The editors' frames' small remembered items (their pins, what is used most, earlier asks: src/lib/frameStore.ts), kept
 * on the server as well as in the browser, so the same person finds their pins in another browser or on another device
 * (docs/PANACEA-SPEC.md, S-M5, S-T4; MN-2). Only small `autora-` items are kept, and only so many of them.
 */
import fs from "node:fs";
import path from "node:path";
import express, { type Express } from "express";
import { stateDir } from "./state";

const KEY = /^autora-[\w.-]{1,80}$/;
const MAX_VALUE = 4000;
const MAX_TOTAL = 64_000;

type Items = Record<string, string>;

/** The items with this one set (a string) or forgotten (null); unchanged when the key or value is not one to keep. */
export function withItem(items: Items, key: unknown, value: unknown): Items | null {
  if (typeof key !== "string" || !KEY.test(key)) return null;
  const next = { ...items };
  if (value === null || value === undefined) { delete next[key]; return next; }
  if (typeof value !== "string" || value.length > MAX_VALUE) return null;
  next[key] = value;
  const size = Object.entries(next).reduce((n, [k, v]) => n + k.length + v.length, 0);
  return size > MAX_TOTAL ? null : next;
}

const file = () => path.join(stateDir(), "frame-store.json");

function read(): Items {
  try {
    const raw = JSON.parse(fs.readFileSync(file(), "utf8")) as unknown;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    const out: Items = {};
    for (const [k, v] of Object.entries(raw)) if (KEY.test(k) && typeof v === "string" && v.length <= MAX_VALUE) out[k] = v;
    return out;
  } catch { return {}; }
}

export function frameStoreRoutes(app: Express): void {
  app.get("/api/frame-store", (_req, res) => { res.json({ items: read() }); });
  app.put("/api/frame-store", express.json({ limit: "8kb" }), (req, res) => {
    const body = (req.body ?? {}) as { key?: unknown; value?: unknown };
    const next = withItem(read(), body.key, body.value);
    if (!next) return res.status(400).json({ error: "That is not an item a frame keeps." });
    try {
      fs.mkdirSync(path.dirname(file()), { recursive: true });
      const tmp = `${file()}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(next));
      fs.renameSync(tmp, file());
    } catch { return res.status(500).json({ error: "It could not be kept." }); }
    res.json({ ok: true });
  });
}
