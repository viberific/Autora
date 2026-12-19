/**
 * Making a picture from words, with whichever vendor can.
 *
 * `image_generate` used to call Google's Imagen and nothing else, so a box
 * set up with only an OpenAI or OpenRouter key could chat but not draw, and
 * the agent said "no Gemini key" to someone who had never wanted one. Three
 * vendors draw here, each from the key Autora already keeps for it:
 *
 *   gemini      Imagen, through Google's own SDK.
 *   openai      gpt-image-1, through the images endpoint.
 *   openrouter  an image model behind its chat endpoint (the answer carries
 *               the picture as a data URL).
 *
 * The order: the vendor the agent names, if it can draw; then the vendor the
 * chat is using, if it can draw; then the first of the three with a key. A
 * vendor that fails hands over to the next with a key, and the answer says
 * which one drew it, so a bill is never a surprise.
 *
 * Pure apart from the network, which is handed in, so the order, the
 * hand-over and the reading of each answer can be tested without one.
 */

import { GoogleGenAI } from "@google/genai";
import { errorMessage } from "../src/lib/errors";

export const IMAGE_VENDORS = ["gemini", "openai", "openrouter"] as const;
export type ImageVendor = (typeof IMAGE_VENDORS)[number];

const LABEL: Record<ImageVendor, string> = {
  gemini: "Google Imagen",
  openai: "OpenAI gpt-image-1",
  openrouter: "OpenRouter",
};

/** Imagen 4 first; Imagen 3 for an account or region that does not have it yet. */
const IMAGEN_MODELS = ["imagen-4.0-generate-001", "imagen-3.0-generate-002"];
const OPENAI_MODEL = "gpt-image-1";
/** An image model OpenRouter serves through chat completions. */
export const OPENROUTER_IMAGE_MODEL = "google/gemini-2.5-flash-image";

interface ImageDeps {
  /** The key for a vendor, or "" when none is saved. */
  key: (vendor: ImageVendor) => string;
  /** The provider the chat is answering with (state.provider). */
  current: string;
  fetch: typeof fetch;
  /** Imagen through Google's SDK; handed in so a test need not reach Google. */
  imagen?: (key: string, model: string, prompt: string) => Promise<string | null>;
}

interface DrawnImage {
  vendor: ImageVendor;
  label: string;
  mime: string;
  data: Buffer;
}

type DrawOutcome =
  | ({ ok: true; tried: string[] } & DrawnImage)
  | { ok: false; summary: string; tried: string[] };

function isVendor(value: unknown): value is ImageVendor {
  return typeof value === "string" && (IMAGE_VENDORS as readonly string[]).includes(value);
}

/** The vendors to try, in order, among those with a key. */
export function drawOrder(asked: unknown, deps: Pick<ImageDeps, "key" | "current">): ImageVendor[] {
  const order: ImageVendor[] = [];
  const add = (v: unknown) => { if (isVendor(v) && !order.includes(v) && deps.key(v)) order.push(v); };
  add(asked);
  add(deps.current);
  for (const v of IMAGE_VENDORS) add(v);
  return order;
}

async function imagenViaSdk(key: string, model: string, prompt: string): Promise<string | null> {
  const ai = new GoogleGenAI({ apiKey: key });
  const response = await ai.models.generateImages({
    model,
    prompt,
    config: { numberOfImages: 1, outputMimeType: "image/jpeg", aspectRatio: "1:1" },
  });
  return response.generatedImages?.[0]?.image?.imageBytes ?? null;
}

async function drawGemini(prompt: string, key: string, deps: ImageDeps): Promise<{ mime: string; data: Buffer }> {
  const run = deps.imagen ?? imagenViaSdk;
  let last: unknown = null;
  for (const model of IMAGEN_MODELS) {
    try {
      const b64 = await run(key, model, prompt);
      if (b64) return { mime: "image/jpeg", data: Buffer.from(b64, "base64") };
      last = new Error("it returned no picture");
    } catch (err) {
      last = err;
      // Only a model this key cannot use moves on to the older one.
      if (!/not.?found|404|not supported|permission|403/i.test(String(errorMessage(err)))) break;
    }
  }
  throw last instanceof Error ? last : new Error(String(last));
}

async function readError(res: Response): Promise<string> {
  const text = await res.text().catch(() => "");
  try {
    const body = JSON.parse(text);
    return String(body?.error?.message ?? body?.message ?? text).slice(0, 300);
  } catch {
    return text.slice(0, 300) || `HTTP ${res.status}`;
  }
}

async function drawOpenAi(prompt: string, key: string, deps: ImageDeps): Promise<{ mime: string; data: Buffer }> {
  const res = await deps.fetch("https://api.openai.com/v1/images/generations", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: OPENAI_MODEL, prompt, n: 1, size: "1024x1024" }),
    signal: AbortSignal.timeout(180_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${await readError(res)}`);
  const body: any = await res.json();
  const b64 = body?.data?.[0]?.b64_json;
  if (typeof b64 !== "string" || !b64) throw new Error("it returned no picture");
  return { mime: "image/png", data: Buffer.from(b64, "base64") };
}

/** A data URL's type and bytes, or null for anything else (a remote address is not followed). */
export function fromDataUrl(url: unknown): { mime: string; data: Buffer } | null {
  const m = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(String(url ?? ""));
  return m ? { mime: m[1].toLowerCase(), data: Buffer.from(m[2], "base64") } : null;
}

async function drawOpenRouter(prompt: string, key: string, deps: ImageDeps): Promise<{ mime: string; data: Buffer }> {
  const res = await deps.fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: OPENROUTER_IMAGE_MODEL,
      modalities: ["image", "text"],
      messages: [{ role: "user", content: `Generate one image: ${prompt}` }],
    }),
    signal: AbortSignal.timeout(180_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${await readError(res)}`);
  const body: any = await res.json();
  for (const image of body?.choices?.[0]?.message?.images ?? []) {
    const got = fromDataUrl(image?.image_url?.url ?? image?.url);
    if (got) return got;
  }
  throw new Error("it returned no picture");
}

const DRAW: Record<ImageVendor, (prompt: string, key: string, deps: ImageDeps) => Promise<{ mime: string; data: Buffer }>> = {
  gemini: drawGemini,
  openai: drawOpenAi,
  openrouter: drawOpenRouter,
};

/** Draw one picture, trying each vendor with a key in order until one does. */
export async function drawImage(prompt: string, asked: unknown, deps: ImageDeps): Promise<DrawOutcome> {
  const order = drawOrder(asked, deps);
  if (!order.length) {
    return {
      ok: false,
      tried: [],
      summary: "Cannot generate an image: none of the vendors that draw (Google Gemini, OpenAI, OpenRouter) has a key saved. " +
        "A key for any one of them, in Settings, is enough. A connected MCP server with an image tool works too.",
    };
  }
  const tried: string[] = [];
  if (isVendor(asked) && order[0] !== asked) tried.push(`${LABEL[asked]}: no key saved`);
  for (const vendor of order) {
    try {
      const got = await DRAW[vendor](prompt, deps.key(vendor), deps);
      return { ok: true, tried, vendor, label: LABEL[vendor], ...got };
    } catch (err) {
      tried.push(`${LABEL[vendor]}: ${String(errorMessage(err)).slice(0, 200)}`);
    }
  }
  return { ok: false, tried, summary: `Image generation failed with every vendor that has a key (${tried.join("; ")}).` };
}

export function extensionFor(mime: string): string {
  return mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : mime === "image/gif" ? "gif" : "jpg";
}
