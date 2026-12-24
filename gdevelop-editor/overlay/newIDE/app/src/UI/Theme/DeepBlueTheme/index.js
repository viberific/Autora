import { createGdevelopTheme } from '../CreateTheme';

import styles from './DeepBlueThemeVariables.json';
import './DeepBlueThemeVariables.css';

/**
 * Autora's colours on GDevelop's dark theme. Autora's window passes its theme in the address
 * (?theme=<json of its --bg, --s1, ... custom properties>, src/components/GameWindow.tsx), and each
 * colour the Deep Blue theme is made of is swapped for the Autora token that plays the same part:
 * the page behind (--bg), the panels (--s1, --s2), the lines (--s4), the three greys of text and
 * the accent, and it is a light theme when Autora's is. Without it, or outside Autora, it is Deep Blue as GDevelop made it.
 */
const readTokens = () => {
  try {
    const raw = new URLSearchParams(window.location.search).get('theme');
    const tokens = raw ? JSON.parse(raw) : null;
    return tokens && typeof tokens === 'object' ? tokens : null;
  } catch (error) {
    return null;
  }
};

const ROLES = {
  '#0d1117': '--bg',
  '#161b22': '--s1',
  '#21262d': '--s2',
  '#30363d': '--s4',
  '#c9d1d9': '--text',
  '#8b949e': '--text-2',
  '#6e7681': '--text-3',
  '#58a6ff': '--accent',
  '#79c0ff': '--accent-light',
};
/** A switch in the properties: greys of its own, made for a dark ground. */
const ROLES_LIGHT = {
  '#2b2b2b': '--s4',
  '#e6e6e6': '--s1',
  '#6f6f6f': '--s1',
  '#080808': '--s2',
};

const tokens = readTokens();

/** A colour's red, green and blue, however it is written. */
const rgbOf = colour => {
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(colour || '');
  if (hex) return hex.slice(1).map(h => parseInt(h, 16));
  const nums = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/.exec(colour || '');
  return nums ? nums.slice(1).map(Number) : null;
};

/** Whether Autora is light: the editor then has to call itself light too, or its icons and what cannot be used now are drawn white. */
const ground = rgbOf(tokens && tokens['--bg']);
const light = !!ground && ground[0] * 0.299 + ground[1] * 0.587 + ground[2] * 0.114 > 140;

/** The part each colour plays, by its red, green and blue. */
const roles = {};
for (const [hex, token] of Object.entries({ ...ROLES, ...(light ? ROLES_LIGHT : {}) }))
  roles[String(rgbOf(hex))] = token;

/* Deep Blue writes its colours in hex, and some as rgb() (the words of a rule) or thinned with rgba(), and lights things up with a
   thin white: each is the token's own, as thin as it was. */
const recolor = value => {
  if (typeof value !== 'string' || !tokens) return value;
  return value.replace(/#[0-9a-fA-F]{6}\b|rgba?\([^)]*\)/g, written => {
    const rgb = rgbOf(written);
    const alpha = /^rgba\(.*,\s*([\d.]+)\)$/.exec(written);
    const thin = alpha && Number(alpha[1]) < 1;
    const role = roles[String(rgb)] || (thin && String(rgb) === '255,255,255' ? '--text' : null);
    const token = role && tokens[role];
    if (!token) return written;
    const own = rgbOf(token);
    return thin && own ? `rgba(${own.join(', ')}, ${alpha[1]})` : token;
  });
};

const themed = {};
for (const key of Object.keys(styles)) themed[key] = recolor(styles[key]);

// The same values as custom properties, for the parts of the editor that are drawn with CSS (GDevelop names them in kebab-case).
if (tokens && typeof document !== 'undefined') {
  const kebab = key =>
    '--' + key.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
  const style = document.createElement('style');
  style.textContent = `.DeepBlueTheme {\n${Object.keys(themed)
    .map(key => `  ${kebab(key)}: ${themed[key]};`)
    .join('\n')}\n}\n`;
  document.head.appendChild(style);
}

export default createGdevelopTheme({
  styles: themed,

  rootClassNameIdentifier: 'DeepBlueTheme',
  paletteType: light ? 'light' : 'dark',
  gdevelopIconsCSSFilter: 'hue-rotate(-10deg) saturate(50%)',
});
