/** Small string helpers shared across the server. */

/** Text made safe to put inside HTML, an attribute's double quotes included. */
export const escapeHtml = (text: string): string =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Text matched literally inside a regular expression. */
export const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** "1 frame", "3 frames". */
export const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;

/** A value from a request or a file as a trimmed string of at most `max` characters, with NUL bytes taken out. */
export const cleanText = (value: unknown, max: number): string => String(value ?? "").replace(/\u0000/g, "").trim().slice(0, max);

/** `text` cut to at most `max` characters, the last of them an ellipsis when anything was cut. */
export const ellipsize = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** A file's name as it is said to a person: without the ending of an Office file or a picture. */
export const plainName = (name: string): string => name.replace(/\.(docx|xlsx|pptx|png|jpe?g|webp|gif|svg)$/i, "").trim() || name;
