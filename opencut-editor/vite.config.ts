import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import wasm from "vite-plugin-wasm";

/**
 * OpenCut's editor, built as Autora's video window page.
 *
 * OpenCut is a Next.js app; its editor is a client-side React tree that reaches
 * Next in a handful of places (links, images, the router). Rather than edit
 * those files, the `next/*` names are aliased to Autora's own stand-ins
 * (src/autora/shims/), the same way spectra-editor/ answers Spectra's Tauri
 * calls. Where the editor keeps its projects (IndexedDB, OPFS) is replaced by
 * files under overlay/web/, which keep them on Autora's server instead.
 */
const shim = (name: string) => path.resolve(import.meta.dirname, "src/autora/shims", name);

/**
 * OpenCut fetches its public files (the font atlas, effect previews) by absolute
 * path, `/fonts/...`, which on its own site is its own root. Here the page is
 * served under /opencut-editor/, where `/fonts/` is Autora's own folder, so the
 * paths are made relative to the page: the files that were copied in beside it.
 */
const publicBeside = (): Plugin => ({
  name: "autora-public-beside-page",
  enforce: "pre",
  transform(code, id) {
    if (!id.includes("/src/web/") || !/["'`]\/(fonts|effects|flags|shapes|icons)\//.test(code)) return null;
    return { code: code.replace(/(["'`])\/(fonts|effects|flags|shapes|icons)\//g, "$1./$2/"), map: null };
  },
});

/**
 * Small edits to OpenCut's own files, made as they are read. The agent has to
 * find a clip or a track on the screen to move its cursor to it, and OpenCut's
 * timeline gives neither a handle, so two attributes are added where they are
 * made; and one field the wasm renderer wants under another name is sent under
 * both. The pinned commit is what these lines are read from; if a newer one
 * moves them the build stops here, rather than the cursor quietly pointing
 * nowhere or an effect layer quietly failing.
 */
const BACKGROUND = "/src/web/components/editor/panels/assets/views/settings/background.tsx";
const MARKS: Array<{
  file: string;
  from: string;
  to: string;
  insertBefore?: string;
  insertText?: string;
}> = [
  {
    file: "/src/web/timeline/components/timeline-element.tsx",
    // The attribute the wasm side reads is added on the line before the click handler. Anchor on the handler's body
    // (onElementClick), not on its opening line: src/web is gitignored, so CI reads a pristine upstream copy where the
    // handler is the original one-line arrow, while a working copy may have grown the hold guard. Anchoring on the body
    // keeps the mark working for both, and the attribute still lands inside the opening tag.
    from: "onElementClick({ event, element })",
    to: "onElementClick({ event, element })",
    insertBefore: "onClick={(event)",
    insertText: "\t\t\t\t\t\tdata-element-id={element.id}\n",
  },
  {
    file: "/src/web/timeline/components/timeline-track.tsx",
    from: "aria-label={`Select ${track.name} track`}",
    to: "data-track-id={track.id} aria-label={`Select ${track.name} track`}",
  },
  {
    // The wasm renderer reads this one variant's field in snake_case; OpenCut sends it in camelCase, so a scene effect
    // (an effect layer) threw "missing field `effect_pass_groups`" on every frame. Both are sent; the one it does not
    // read is ignored.
    file: "/src/web/services/renderer/compositor/frame-descriptor.ts",
    from: 'type: "sceneEffect",\n\t\t\teffectPassGroups: [node.resolved.passes],',
    to: 'type: "sceneEffect",\n\t\t\teffectPassGroups: [node.resolved.passes],\n\t\t\teffect_pass_groups: [node.resolved.passes],',
  },
  // Clips coming in and going out (src/autora/plain/dress.ts), a blurred background with them; and light and colour among the effects.
  { file: "/src/web/services/renderer/scene-builder.ts", from: "\t\tfor (const element of elements) {\n\t\t\tif (element.type === \"effect\") {", to: "\t\tfor (const element of dressed(elements, nodes)) {\n\t\t\tif (element.type === \"effect\") {" },
  { file: "/src/web/services/renderer/scene-builder.ts", from: "\tfor (const element of elements) {\n\t\tif (element.type !== \"video\"", to: "\tfor (const element of dressed(elements, nodes)) {\n\t\tif (element.type !== \"video\"" },
  { file: "/src/web/services/renderer/scene-builder.ts", from: "const PREVIEW_MAX_IMAGE_SIZE = 2048;", to: 'import { dressed } from "../../../autora/plain/dress";\nconst PREVIEW_MAX_IMAGE_SIZE = 2048;' },
  { file: "/src/web/effects/definitions/index.ts", from: "const defaultEffects = [blurEffectDefinition];", to: 'import { adjustDefinition } from "../../../autora/adjust";\nconst defaultEffects = [blurEffectDefinition, adjustDefinition];' },
  // The halves of a clip cut in two do not go out and come in again at the cut.
  { file: "/src/web/commands/timeline/element/split-elements.ts", from: "\t\t\t\treturn splitResult;", to: '\t\t\t\treturn this.retainSide === "both" ? halves(splitResult) : splitResult;' },
  { file: "/src/web/commands/timeline/element/split-elements.ts", from: "export class SplitElementsCommand", to: 'import { halves } from "../../../../autora/transitions";\nexport class SplitElementsCommand' },
  // A browser that can draw with neither WebGPU nor WebGL: the preview asked for its canvas, which threw, and the whole editor went blank.
  // It says so in the picture's place, and everything else works.
  {
    file: "/src/web/preview/components/index.tsx",
    from: "\t\tif (!mount) return;\n\t\tconst outputCanvas = renderer.getOutputCanvas();",
    to: '\t\tif (!mount) return;\n\t\tif (!isGpuAvailable()) {\n\t\t\tmount.textContent = "This browser cannot draw the picture: it has neither WebGPU nor WebGL.";\n\t\t\treturn;\n\t\t}\n\t\tconst outputCanvas = renderer.getOutputCanvas();',
  },
  { file: "/src/web/preview/components/index.tsx", from: "if (!renderTree || renderingRef.current) return;", to: "if (!renderTree || renderingRef.current || !isGpuAvailable()) return;" },
  // Paused, or played to the end, at a plain http address: the picture that stayed was the one the clip had got to, up to a quarter second away.
  { file: "/src/web/preview/components/index.tsx", from: "\t\t\trenderTree === lastSceneRef.current\n", to: "\t\t\trenderTree === lastSceneRef.current &&\n\t\t\t!clipFrames.owes()\n" },
  { file: "/src/web/preview/components/index.tsx", from: "function usePreviewSize() {", to: 'import { clipFrames } from "../../../autora/plain/frames";\nfunction usePreviewSize() {' },
  { file: "/src/web/preview/components/index.tsx", from: "function PreviewCanvas(", to: 'import { isGpuAvailable } from "@/services/renderer/gpu-renderer";\nfunction PreviewCanvas(' },
  // The flags' folder without a slash after it, which the rule above does not see: every flag was its name in words.
  { file: "/src/web/stickers/providers/flags.ts", from: 'DEFAULT_FLAGS_BASE_URL = "/flags"', to: 'DEFAULT_FLAGS_BASE_URL = "./flags"' },
  // Typing in a title can be started by Add > Text, not by a double click alone; and one left empty goes (src/autora/title.ts).
  { file: "/src/web/preview/controllers/preview-interaction-controller.ts", from: "\tcommitTextEdit(): void {\n\t\tif (!this.editingTextState) return;\n\n\t\tthis.editingTextState = null;\n\t\tthis.deps.timeline.commitPreview();\n",
    to: "\ttypeIn(what: EditingTextState): void {\n\t\tif (this.editingTextState || this.deps.preview.isMaskMode()) return;\n\t\tthis.editingTextState = what;\n\t\tthis.notify();\n\t}\n\n" +
      "\tcommitTextEdit(): void {\n\t\tconst typed = this.editingTextState;\n\t\tif (!typed) return;\n\n\t\tthis.editingTextState = null;\n\t\tthis.deps.timeline.commitPreview();\n\t\ttypedTitle(typed);\n" },
  { file: "/src/web/preview/controllers/preview-interaction-controller.ts", from: "export class PreviewInteractionController {", to: 'import { typedTitle } from "../../../autora/title";\nexport class PreviewInteractionController {' },
  { file: "/src/web/preview/hooks/use-preview-interaction.ts", from: "useEffect(() => () => controller.destroy(), [controller]);",
    to: "useEffect(() => { const over = typesTitles((what) => controller.typeIn(what)); return () => { over(); controller.destroy(); }; }, [controller]);" },
  { file: "/src/web/preview/hooks/use-preview-interaction.ts", from: "export function usePreviewInteraction(", to: 'import { typesTitles } from "../../../autora/title";\nexport function usePreviewInteraction(' },
  // The panel by its menu entry's name, and each file by its id, so a right-click on one can say what can be done with it (src/autora/piece.tsx).
  { file: "/src/web/components/editor/panels/assets/views/assets.tsx", from: 'title="Assets"', to: 'title="Media"' },
  { file: "/src/web/components/editor/panels/assets/views/assets.tsx", from: '<SelectableItem className={cn(!isGrid && "w-full")} id={item.id}>', to: '<SelectableItem className={cn(!isGrid && "w-full")} id={item.id} data-media-id={item.id}>' },
  // A sticker is a file of the editor's that is drawn and read back: asked for in a way a frame with no origin may read, or it stops
  // the renderer.
  { file: "/src/web/services/renderer/nodes/sticker-node.ts", from: "\t\t\timage.src = url;", to: '\t\t\timage.crossOrigin = "anonymous";\n\t\t\timage.src = url;' },
  { file: "/src/web/components/editor/panels/assets/drag-overlay.tsx", from: "Drag and drop videos, photos, and audio files here", to: "Add videos, photos or sound" },
  // How strong a blurred background is, shown by the page itself: drawn by the video's own renderer it was painted over the video.
  { file: BACKGROUND, from: '<canvas\n\t\t\t\t\tref={canvasRef}\n\t\t\t\t\tclassName="absolute inset-0 h-full w-full object-cover"\n\t\t\t\t/>',
    to: '<img src="./effects/preview.jpg" alt="" className="absolute inset-0 h-full w-full object-cover" style={{ filter: `blur(${blur.value / 60}px)`, transform: "scale(1.2)" }} />' },
  { file: BACKGROUND, from: 'title: "Pattern craft"', to: 'title: "Patterns"' },
  { file: BACKGROUND, from: 'title: "Syntax UI"', to: 'title: "Gradients"' },
  // Files are kept by Autora's server, not in the browser: its room for a site has no say, and one that was not kept is said, with why.
  { file: "/src/web/media/processing.ts", from: "if (!storageCheck.canStore) {", to: "if (false) {" },
  { file: "/src/web/media/processing.ts", from: "`Unsupported file type: ${file.name}`", to: "`${file.name} is not a video, a picture or a sound`" },
  { file: "/src/web/media/processing.ts", from: "`Couldn't process ${file.name}`", to: "`${file.name} could not be read`" },
  { file: "/src/web/media/processing.ts", from: "toast.error(`Failed to process ${file.name}`);", to: "toast.error(`${file.name} could not be read`);" },
  { file: "/src/web/core/managers/media-manager.ts", from: "if (storageService.isQuotaExceededError({ error })) {", to: "{" },
  { file: "/src/web/core/managers/media-manager.ts", from: 'toast.error("Not enough browser storage", {', to: "toast.error(`${newAsset.name} was not kept`, {" },
  { file: "/src/web/commands/media/add-media-asset.ts", from: "if (storageService.isQuotaExceededError({ error })) {", to: "{" },
  { file: "/src/web/commands/media/add-media-asset.ts", from: 'toast.error("Not enough browser storage", {', to: "toast.error(`${this.asset.name} was not kept`, {" },
  // Keys by their names on a keyboard, and a way back that is not a red alarm.
  { file: "/src/web/actions/components/shortcuts-dialog.tsx", from: "{keyPart}\n", to: '{({ escape: "Esc", backspace: "Backspace" } as Record<string, string>)[keyPart.toLowerCase()] ?? (keyPart.length === 1 ? keyPart.toUpperCase() : keyPart)}\n' },
  { file: "/src/web/actions/components/shortcuts-dialog.tsx", from: 'variant="destructive" onClick={resetToDefaults}', to: 'variant="outline" onClick={resetToDefaults}' },
];
const markSources = (): Plugin => ({
  name: "autora-patch-sources",
  enforce: "pre",
  transform(code, id) {
    const marks = MARKS.filter((m) => id.endsWith(m.file));
    if (!marks.length) return null;
    let out = code.replace(/\r\n/g, "\n");
    for (const m of marks) {
      if (!out.includes(m.from)) throw new Error(`autora-patch-sources: ${m.file} no longer has ${m.from}`);
      if (m.insertBefore && m.insertText) {
        // Put the attribute on its own line before the click handler, keeping that line's indentation. Skipped if it is
        // already there, so a working copy that was patched by hand builds the same as a pristine one.
        if (!out.includes(m.insertText.trim())) {
          const at = out.indexOf(m.insertBefore);
          if (at < 0) throw new Error(`autora-patch-sources: ${m.file} has no ${m.insertBefore}`);
          const lineStart = out.lastIndexOf("\n", at) + 1;
          out = out.slice(0, lineStart) + m.insertText + out.slice(lineStart);
        }
      }
      out = out.replace(m.from, m.to);
    }
    return { code: out, map: null };
  },
});

export default defineConfig({
  base: "./",
  publicDir: path.resolve(import.meta.dirname, "src/web-public"),
  plugins: [publicBeside(), markSources(), react(), wasm()],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src/web"),
      "next/link": shim("link.tsx"),
      "next/image": shim("image.tsx"),
      "next/navigation": shim("navigation.ts"),
      "next/script": shim("script.tsx"),
      "next/font/google": shim("font.ts"),
      // The media library as the editor sees it: one that also works at a plain http address.
      "mediabunny-itself": path.resolve(import.meta.dirname, "node_modules/mediabunny/dist/modules/src/index.js"),
      mediabunny: shim("mediabunny.ts"),
    },
  },
  // OpenCut reads process.env.NODE_ENV in a few places; Vite fills that one in.
  define: { "process.env.NEXT_PUBLIC_SITE_URL": '"http://localhost"', "process.env.NEXT_RUNTIME": "undefined" },
  build: {
    outDir: path.resolve(import.meta.dirname, "../dist/opencut-editor"),
    emptyOutDir: true,
    target: "esnext",
    chunkSizeWarningLimit: 16000,
  },
  worker: { format: "es", plugins: () => [wasm()] },
});
