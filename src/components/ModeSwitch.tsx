import { IconMonitor, IconMoon, IconSun } from "./Icons";
import { MODES, type Appearance, type ModeId } from "../lib/theme";

/**
 * Dark / light / auto, one setting with two places to reach it: the header's
 * top-right on a desktop, and Settings -> Appearance (where a phone finds it).
 * Both read the same `appearance.mode` and write through the same callback, so
 * they can never disagree.
 *
 * Auto follows the device's own light/dark preference (prefers-color-scheme),
 * not the clock: dark shows Charcoal, light shows Sandstone.
 */
const GLYPH: Record<ModeId, (p: { size?: number }) => JSX.Element> = {
  dark: IconMoon,
  light: IconSun,
  auto: IconMonitor,
};

export function ModeSwitch({
  appearance, onAppearance, variant = "header",
}: {
  appearance: Appearance;
  onAppearance: (next: Appearance) => void;
  /** "header": the compact three-icon toggle. "settings": full-width rows with words. */
  variant?: "header" | "settings";
}) {
  const pick = (mode: ModeId) => onAppearance({ ...appearance, mode });
  const label = MODES.find((m) => m.id === appearance.mode)?.label ?? "Auto";

  if (variant === "settings") {
    return (
      <div className="mode-rows" role="radiogroup" aria-label="Theme mode">
        {MODES.map((m) => {
          const Glyph = GLYPH[m.id];
          const on = appearance.mode === m.id;
          return (
            <button
              key={m.id}
              type="button"
              role="radio"
              aria-checked={on}
              className={`mode-row ${on ? "on" : ""}`}
              onClick={() => pick(m.id)}
            >
              <span className="mode-row-glyph"><Glyph size={16} /></span>
              <span className="mode-row-text">
                <span className="mode-row-name">{m.label}</span>
                <span className="mode-row-hint">{m.hint}</span>
              </span>
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div className="mode-switch" role="radiogroup" aria-label={`Theme mode: ${label}`} title={`Theme: ${label}`}>
      {MODES.map((m) => {
        const Glyph = GLYPH[m.id];
        const on = appearance.mode === m.id;
        return (
          <button
            key={m.id}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={m.label}
            title={m.hint}
            className={`mode-btn ${on ? "on" : ""}`}
            onClick={() => pick(m.id)}
          >
            <Glyph size={15} />
          </button>
        );
      })}
    </div>
  );
}
