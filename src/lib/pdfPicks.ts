/**
 * The files the PDF editor asks for while it works: a picture to stamp, pages from another PDF, a certificate to sign with.
 *
 * It is a desktop program's editor and asks for each with a command of its own, answered by a file dialog. In Autora the window answers them
 * (components/usePdfPicks.tsx) with the picker every other "Open a file…" uses; here is what each may be, as the editor's own dialogs had it.
 */

export interface PdfPick {
  /** The picker's title. */
  title: string;
  /** Endings it takes; null is any file. */
  ext: readonly string[] | null;
  several?: boolean;
  /** It is for the pages: a Word file, a sheet or a deck is handed over as a PDF of them. */
  pages?: boolean;
  /** Several files, answered with null rather than none when nothing was picked. */
  orNull?: boolean;
}

const PDF = ["pdf"], PICTURE = ["png", "jpg", "jpeg", "bmp", "gif", "webp"];
const STAMP = [...PICTURE, "jpe", "tif", "tiff", "dib", "jp2", "j2k", "j2c", "jpc", "jpf", "jpx", "avif", "heic", "heif"];
/** What Autora's own editors draw as pages (server/officerender.ts): the PDF editor is handed those, as nothing in it reads an Office file. */
const OFFICE = ["docx", "xlsx", "pptx"];

const PICKS: Record<string, PdfPick> = {
  open_files_dialog: { title: "Pick files", ext: [...PDF, ...OFFICE], several: true, pages: true },
  pick_create_pdf_sources: { title: "Pick files to put together", ext: [...PDF, ...STAMP, "ps", "eps", ...OFFICE], several: true, pages: true },
  pick_watermark_image: { title: "Pick a picture", ext: STAMP },
  pick_watermark_pdf: { title: "Pick a PDF", ext: PDF },
  pick_image_file: { title: "Pick a picture", ext: PICTURE },
  pick_certificate_file: { title: "Pick your certificate (PFX or P12)", ext: ["pfx", "p12"] },
  pick_pem_file: { title: "Pick a certificate or key", ext: ["pem", "key", "crt", "cer", "der"] },
  pick_icc_file: { title: "Pick a colour profile", ext: ["icc", "icm"] },
  pick_form_data_file: { title: "Pick form data (FDF or XFDF)", ext: ["fdf", "xfdf"] },
  pick_dictionary_files: { title: "Pick a dictionary (its AFF and DIC files)", ext: ["aff", "dic"], several: true, orNull: true },
  pick_any_file: { title: "Pick a file", ext: null },
  pick_any_files: { title: "Pick files", ext: null, several: true },
};

/** What this command of the editor's asks the person for; null when it asks for nothing. */
export function pdfPick(command: string, args?: unknown): PdfPick | null {
  const pick = Object.hasOwn(PICKS, command) ? PICKS[command]! : null;
  if (command === "pick_image_file" && (args as { includeSvg?: unknown } | null)?.includeSvg === true) return { ...pick!, ext: [...PICTURE, "svg"] };
  return pick;
}

const ending = (name: string): string => name.toLowerCase().split(".").pop() ?? "";

/** Whether a file may be picked, by its ending. */
export const pickFits = (pick: PdfPick, name: string): boolean => pick.ext === null || pick.ext.includes(ending(name));

/** Whether a picked file is handed over as a PDF of its pages. */
export const asPages = (pick: PdfPick, name: string): boolean => !!pick.pages && OFFICE.includes(ending(name));

/** The device's own file dialog, told the same. */
export const pickAccept = (pick: PdfPick): string | undefined => pick.ext?.map((e) => `.${e}`).join(",");

/** What the editor is answered with: a path, a list of them, or its own word for "nothing picked". */
export function pickAnswer(pick: PdfPick, paths: string[]): string | string[] | null {
  if (!pick.several) return paths[0] ?? null;
  return paths.length || !pick.orNull ? paths : null;
}
