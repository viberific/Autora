import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { SCREENS } from "./src/lib/screen";

/** `@media (--phone)` in a stylesheet: the names of src/lib/screen.ts, written out as the questions they stand for. */
const screens = {
  postcssPlugin: "autora-screens",
  AtRule: {
    media(rule: { params: string }) {
      const asked = rule.params.replace(/\((--[\w-]+)\)/g, (whole, name: string) => SCREENS[name] ?? whole);
      if (asked !== rule.params) rule.params = asked;
    },
  },
};

export default defineConfig({
  plugins: [react()],
  css: { postcss: { plugins: [screens] } },
  build: { outDir: "dist", assetsDir: "assets" },
  server: {
    host: "0.0.0.0",
    port: 3000,
    watch: {
      ignored: [
        "**/.cache/**",
        "**/gdevelop-editor/work/**",
        "**/spectra-editor/src/renderer/**",
        "**/opencut-editor/src/web/**",
        // Build output; in Autora's dev mode a link to the running build's (server/devmode.ts).
        "**/dist/**",
      ],
    },
  },
});
