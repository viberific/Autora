/** Whether the page is light or dark now, as its own `color-scheme` says (styles/01-foundation.css). */
export function schemeNow(): "light" | "dark" {
  return getComputedStyle(document.documentElement).colorScheme.includes("light") ? "light" : "dark";
}
