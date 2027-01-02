// The sections of the Tools page. Kept apart from the page itself so the app can read them without loading the page.
// What is made on the canvas, what Autora reaches the computer and the web with, and the services connected to it.
export type ToolTab = "canvas" | "computer" | "integrations";

export const TOOL_TABS: { id: ToolTab; label: string }[] = [
  { id: "canvas", label: "Canvas" },
  { id: "computer", label: "Computer & web" },
  { id: "integrations", label: "Integrations" },
];

/** Which one an address asks for, old addresses included: Integrations was a page (?page=mcp), and Settings had a Tools tab. */
export function toolTabFrom(search: string): ToolTab {
  const params = new URLSearchParams(search), page = params.get("page")?.toLowerCase(), tab = params.get("tab");
  if (page === "mcp" || page === "integrations") return "integrations";
  if (page === "config" || page === "settings") return "computer";
  return TOOL_TABS.find((t) => t.id === tab)?.id ?? "canvas";
}
