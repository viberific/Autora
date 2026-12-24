/**
 * Which saved files each app can load (the Load button in its bar; server/loadfile.ts does the loading).
 *
 * Browser-safe functions, because the page's picker and the server's route must agree on this: what the picker
 * offers is what the route accepts.
 */
import { panaceaFileRoute } from "./panacea/file-formats";

export type LoadApp = "pdf" | "pages" | "sheets" | "slides" | "photo" | "video" | "studio" | "cad" | "game" | "panacea";
export const LOAD_APPS: LoadApp[] = ["pdf", "pages", "sheets", "slides", "photo", "video", "studio", "cad", "game", "panacea"];

const OFFICE_EXT: Record<"pages" | "sheets" | "slides", string> = { pages: "docx", sheets: "xlsx", slides: "pptx" };

/** What each app takes, in words for the picker's heading. */
export const LOAD_WHAT: Record<LoadApp, string> = {
  pdf: "a PDF",
  pages: "a document or a PDF",
  sheets: "a spreadsheet",
  slides: "a presentation",
  photo: "a picture",
  video: "a video, a sound or a picture",
  studio: "a song you saved",
  cad: "a model you saved, or a mesh (GLB, OBJ or STL) to add to it",
  game: "a game you saved, or a picture, sound or font for it",
  panacea: "a file to work on",
};

/** What a device's own file dialog is told each app can open; no word for the canvas, which says itself what it cannot. A song, a model and a
    game are JSON files with more to their names than an ending, which that dialog knows nothing of. */
export const LOAD_ACCEPT: Partial<Record<LoadApp, string>> = {
  pdf: ".pdf",
  pages: ".docx,.pdf",
  sheets: ".xlsx",
  slides: ".pptx",
  photo: "image/png,image/jpeg,image/webp,image/gif,image/bmp,image/tiff,.psd",
  video: "video/*,audio/*,image/*",
  studio: ".json",
  cad: ".json,.glb,.gltf,.obj,.stl",
  game: ".json,.glb,.gltf,.ttf,.otf,.woff,.woff2,image/*,audio/*",
};

/** JSON files that name the app they are for. */
const OWNED_JSON = /\.(song|model|panacea)\.json$/;

/** The app a file opens in when it is loaded into `app`: Pages takes PDFs too, in the PDF editor (docs/PANACEA-SPEC.md, S-D4). */
export function loadTarget(app: LoadApp, file: { name: string; mime: string }): LoadApp {
  return app === "pages" && loadable("pdf", file) ? "pdf" : app;
}

/** Whether this app's Load offers this file: what it opens itself, and for Pages a PDF as well. */
export function offered(app: LoadApp, file: { name: string; mime: string }): boolean {
  return loadable(app, file) || loadTarget(app, file) !== app;
}

/** Whether this app can use this file, by what it is. */
export function loadable(app: LoadApp, file: { name: string; mime: string }): boolean {
  const name = file.name.toLowerCase();
  const mime = file.mime.toLowerCase();
  switch (app) {
    case "pdf": return mime === "application/pdf" || name.endsWith(".pdf");
    case "pages": case "sheets": case "slides": return name.endsWith(`.${OFFICE_EXT[app]}`);
    case "photo": return /^image\/(png|jpeg|webp|gif|bmp|tiff)$/.test(mime) || /\.(png|jpe?g|webp|gif|bmp|tiff?|psd)$/.test(name);
    case "video": return /^(video|audio|image)\//.test(mime) || /\.(mp4|mov|webm|mkv|mp3|wav|m4a|ogg|aac|png|jpe?g|gif|webp)$/.test(name);
    case "studio": return name.endsWith(".song.json");
    /* A plain .json may be a saved model or a saved game (the server reads it to find out), but one that says whose it is
       (.song.json, .model.json, .panacea.json) belongs to that app alone: a song was being offered to 3D and to Games. */
    case "cad": return name.endsWith(".model.json") || (name.endsWith(".json") && !OWNED_JSON.test(name)) || /\.(glb|gltf|obj|stl)$/.test(name);
    case "game": return (name.endsWith(".json") && !OWNED_JSON.test(name)) || /^(image|audio|font)\//.test(mime) || /\.(png|jpe?g|gif|webp|svg|mp3|wav|ogg|ttf|otf|woff2?|glb|gltf)$/.test(name);
    case "panacea": {
      const route = panaceaFileRoute({ file: name, name });
      // The server reads generic JSON and checks that it is a GDevelop project.
      return route.status !== "unsupported" || route.reason === "ambiguous-json";
    }
  }
}
