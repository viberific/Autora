/**
 * The picture's light and colour (docs/MEDIA-MENUS.md, Video): an effect like Blur, put on one clip or laid over everything for a while,
 * so its values are undone, saved and given keyframes as Blur's strength is. The engine that draws the picture knows no such effect, so it
 * is drawn here (plain/grade.ts) and its pass has a name of its own for plain/dress.ts to find.
 */
export const ADJUST = "adjustment";
export const ADJUST_PASS = "autora-adjust";
export const SETTINGS = [
  { key: "exposure", label: "Exposure", min: -100 }, { key: "contrast", label: "Contrast", min: -100 },
  { key: "highlights", label: "Highlights", min: -100 }, { key: "shadows", label: "Shadows", min: -100 },
  { key: "saturation", label: "Saturation", min: -100 }, { key: "warmth", label: "Warmth", min: -100 }, { key: "tint", label: "Tint", min: -100 },
  { key: "fade", label: "Fade", min: 0 }, { key: "vignette", label: "Vignette", min: 0 },
] as const;
type Key = (typeof SETTINGS)[number]["key"];
/** Each from -1 to 1. */
export type Grade = Record<Key, number>;

/** The values as they are drawn, or null when every one is at rest. */
export function gradeOf(params: Readonly<Record<string, unknown>>): Grade | null {
  const grade = Object.fromEntries(SETTINGS.map(({ key, min }) => {
    const n = Number(params[key] ?? 0);
    return [key, Number.isFinite(n) ? Math.min(100, Math.max(min, n)) / 100 : 0];
  })) as Grade;
  return Object.values(grade).some((v) => v !== 0) ? grade : null;
}

/** As the editor's list of effects has one (effects/definitions/index.ts). */
export const adjustDefinition = {
  type: ADJUST, name: "Adjustment", keywords: ["colour", "color", "light", "grade", "adjust"],
  params: SETTINGS.map(({ key, label, min }) => ({ key, label, type: "number" as const, default: 0, min, max: 100, step: 1 })),
  renderer: {
    passes: [],
    buildPasses: ({ effectParams }: { effectParams: Record<string, unknown> }) => {
      const grade = gradeOf(effectParams);
      return grade ? [{ shader: ADJUST_PASS, uniforms: { ...grade } }] : [];
    },
  },
};
