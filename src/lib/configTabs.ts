/**
 * Config's sections, kept apart from Settings.tsx so that the shell can read a tab name from the address bar without
 * pulling the whole Settings page (and every card it imports) into the first download: Settings itself is lazy.
 *
 * Five sections, in the order the menu shows them. Each is a topic rather than a screen: the model it talks to, what it
 * can reach, the keys that pay for it, how it sounds and warns, and how it looks. What it does on its own (budget, time
 * zone, schedules) is on the Automations page.
 */
export type ConfigTab = "model" | "tools" | "keys" | "voice" | "appearance";

export const CONFIG_TABS: { id: ConfigTab; label: string }[] = [
  { id: "model", label: "Model" },
  { id: "tools", label: "Tools" },
  { id: "keys", label: "Keys" },
  { id: "voice", label: "Voice & alerts" },
  { id: "appearance", label: "Appearance" },
];

export const isConfigTab = (v: unknown): v is ConfigTab =>
  CONFIG_TABS.some((t) => t.id === v);
