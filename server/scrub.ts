/**
 * Blanks what looks like a secret, by its shape, in text that is about to be kept: a log line on disk outlives the moment it
 * was printed in. The secrets Autora has been given are blanked by their value (state.ts, credentials.ts); this is for the
 * ones it was never told, which a program printed or an address carried. Blunt on purpose: a word too many costs nothing.
 */

const HIDDEN = "[hidden]";
/** Not a secret: already blanked, a placeholder, or a plain word for "there is none". */
const NOT = String.raw`(?!\[|\{\{|\*|<|(?:true|false|null|none|undefined|missing|required|expired|invalid|ok)\b)`;

const SHAPES: [RegExp, string][] = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, HIDDEN],
  // Authorization: Bearer x, and a bearer token by itself.
  [/\b((?:proxy-)?authorization["']?\s*[:=]\s*["']?)(?:(?:bearer|basic|token|digest)\s+)?(?!\[)[^\s"',;]+/gi, `$1${HIDDEN}`],
  [/\b(bearer\s+)(?=[\w.~+/=-]*\d)[\w.~+/=-]{12,}/gi, `$1${HIDDEN}`],
  // name=value, name: "value", and a name in an address's query.
  [new RegExp(String.raw`((?:password|passwd|passphrase|passcode|pwd|secret|api[-_ ]?key|access[-_]?key|private[-_]?key|cookie)["']?\s*[:=]\s*["']?)${NOT}([^\s"',;&]{3,})`, "gi"), `$1${HIDDEN}`],
  [new RegExp(String.raw`(token["']?\s*[:=]\s*["']?)${NOT}(?!\d{1,9}(?:\D|$))([^\s"',;&]{6,})`, "gi"), `$1${HIDDEN}`],
  [/([?&](?:key|sig|signature|code|auth|session|sid)=)(?!\[)[^\s&"']{6,}/gi, `$1${HIDDEN}`],
  // user:password@host
  [/(\/\/[^\s/:@]+:)(?!\[)[^\s/@]+@/g, `$1${HIDDEN}@`],
  // Keys known by how they begin.
  [/\b(?:sk|pk|rk)[-_](?:[a-z]+[-_])*[A-Za-z0-9_-]{16,}/g, HIDDEN],
  [/\b(?:gh[pousr]_|github_pat_|glpat-|hf_|npm_|xox[abeprs]-|xapp-|ya29\.|dop_v1_|shpat_)[\w.-]{10,}/g, HIDDEN],
  [/\bAIza[\w-]{30,}/g, HIDDEN],
  [/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, HIDDEN],
  [/\beyJ[\w-]{8,}\.[\w-]{8,}(?:\.[\w-]*)?/g, HIDDEN],
];

export function scrubSecrets(text: string): string {
  let out = text;
  for (const [shape, instead] of SHAPES) out = out.replace(shape, instead);
  return out;
}
