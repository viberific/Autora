# Archived themes (pre-stone, 0.9.497 and earlier)

From 0.9.498 Autora has exactly two themes: **Charcoal** (dark stone) and
**Sandstone** (light stone), chosen by the local clock in auto mode.

These files are the themes that came before, kept for reference only:

- `styles-0.9.497.css` — the whole stylesheet as it stood in 0.9.497: the eight
  colour themes (Autora Violet, Hermes Teal, Nous Blue, Midnight, Ember, Mono,
  Cyberpunk, Rosé) and the frosted **Glass** rules.
- `theme-0.9.497.ts` — that version's theme list and types.

Nothing imports them: they are not part of the build, ship in no bundle, and
can be deleted without breaking anything. A saved settings file that still
names an old theme (`violet`, `ember`, …) is migrated to auto mode on load.
