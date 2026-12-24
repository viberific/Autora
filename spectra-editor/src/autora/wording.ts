/**
 * What Spectra says (its words: `renderer/locales`), put as Autora says things (in-words.ts), and where it was written for a program on
 * somebody's desk, as it is here. A file the server keeps for this window is called by its name: where it lies on the server's disk means
 * nothing to the person, and it is in Artifacts for them already.
 */
import i18next from "i18next";
import { NOTHING, inWords } from "./in-words";
import { namesOnly } from "./names";

/** English, the one language Autora speaks; another language keeps Spectra's own words. */
const SAYS: Record<string, string> = {
  "canvas.readAloud.errorUnavailable": "This browser has no voices to read with.",
  "canvas.sign.stampBlurb": "The stamp is drawn at the box you placed. The signed copy is a new file, kept in Artifacts; this one is left as it is.",
  "canvas.sign.fieldBlurb": "The signature fills this field. The signed copy is a new file, kept in Artifacts; this one is left as it is.",
  "dialog.combine.planned_zero": NOTHING,
  "dialog.gsMissing.route": "Autora's server is without Ghostscript, the program this needs. An update of Autora puts it back.",
  "dialog.signature.title": "Your signatures",
  "dialog.signature.aria": "Your signatures",
  "dialog.signature.blurb": "Kept in this browser only. A signature goes into a document when you place it, and never before.",
  "dialog.signature.facesUnavailable": "The handwriting styles could not be read. You can still draw your signature.",
  "dialog.signature.typeHint": "Type your name, then choose a style.",
  "dialog.signer.cscNote": "Only a digest of the signed part goes to the signing service; the document itself does not. This window never asks for the PIN or one-time password the service uses.",
  "dialog.signer.cscProviderNote": "Register with your signing service, then paste the client ID it gave you.",
  "panel.common.gsRequired": "Autora's server is without Ghostscript, the program this needs. An update of Autora puts it back.",
  "panel.common.iccLicenceRequired": "The colour profiles this needs have a licence of their own, which has not been accepted. Everything else works without them.",
};

/** Sentences whose `path` is a place inside the document, not a file. */
const INSIDE = /^panel\.a11y\.where\./;

export function installWording(): void {
  const theirs = i18next.getResourceBundle("en", "chrome") as Record<string, string>;
  i18next.addResourceBundle("en", "chrome", { ...Object.fromEntries(Object.entries(theirs).map(([key, text]) => [key, inWords(key, text)])), ...SAYS }, true, true);
  i18next.use({
    type: "postProcessor", name: "autora-names",
    process: (said: string, key: string | string[], options: Record<string, unknown>) => (INSIDE.test(String([key].flat()[0])) ? said : namesOnly(said, options)),
  });
  i18next.options.postProcess = ["autora-names"];
}
