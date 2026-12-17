/**
 * Slash commands: things typed into the box that are said to Autora itself
 * rather than to the agent.
 *
 * Kept free of React so what matches what can be tested on its own.
 */

export type CommandId =
  | "stop" | "new" | "retry" | "continue" | "remember" | "close" | "live"
  | "config" | "mind" | "automations" | "code" | "sessions" | "system" | "clear" | "model" | "thinking";

export type Command = {
  id: CommandId;
  /** What is typed after the slash. */
  name: string;
  /** One line, shown beside it in the menu. */
  hint: string;
  /** Takes the rest of the line as its argument; picking it from the menu
      leaves the box open for that rather than running at once. */
  arg?: string;
  /** Only offered while a turn is running. */
  whileRunning?: boolean;
  /** Older names that still run it when typed in full, but are not offered. */
  aliases?: string[];
  /** Its argument is one of a list, offered as it is typed (choicesFor). */
  choices?: "models" | "thinking";
};

/** One thing a command's argument can be, as the menu offers it after the command's name. */
export type Choice = {
  /** What runs: typed after the command, or sent when picked. */
  value: string;
  label: string;
  hint: string;
};

const COMMANDS: Command[] = [
  { id: "stop", name: "stop", hint: "Stop the agent now", whileRunning: true },
  { id: "continue", name: "continue", hint: "Carry on from where it stopped" },
  { id: "retry", name: "retry", hint: "Send your last message again" },
  { id: "remember", name: "remember", hint: "Save something to memory", arg: "…" },
  { id: "new", name: "new", hint: "Start a new session" },
  { id: "clear", name: "clear", hint: "Start this chat over, with the same settings" },
  { id: "model", name: "model", hint: "Choose the model for this chat", arg: "model", choices: "models" },
  { id: "thinking", name: "thinking", hint: "Fast, or how hard to think", arg: "level", choices: "thinking" },
  { id: "close", name: "close", hint: "Close the browser" },
  { id: "live", name: "live", hint: "Start live voice chat" },
  { id: "sessions", name: "sessions", hint: "Open the session list" },
  { id: "mind", name: "mind", hint: "Open what Autora remembers" },
  { id: "automations", name: "automations", hint: "Open what runs on its own: flows, schedules, triggers", aliases: ["schedules", "cron", "triggers", "hooks", "flows"] },
  { id: "code", name: "code", hint: "Open your code, side by side with it in plain English", aliases: ["ide", "editor"] },
  { id: "config", name: "settings", hint: "Open settings and API keys", aliases: ["config"] },
  { id: "system", name: "system", hint: "Open status and logs" },
];

/** A draft read as a command: the name so far, and anything after it. */
function parseCommand(draft: string): { name: string; arg: string; typingName: boolean } | null {
  const match = /^\/([a-z-]*)(?:(\s+)([\s\S]*))?$/i.exec(draft);
  if (!match) return null;
  return { name: match[1].toLowerCase(), arg: (match[3] ?? "").trim(), typingName: !match[2] };
}

/** What the menu offers for this draft: nothing unless the name is still
    being typed, and then the commands it could still become. */
export function suggest(draft: string, running: boolean): Command[] {
  const parsed = parseCommand(draft);
  if (!parsed || !parsed.typingName) return [];
  return COMMANDS
    .filter((c) => running || !c.whileRunning)
    .filter((c) => c.name.startsWith(parsed.name));
}

/** The command a finished draft names, if it names one exactly. A path like
    "/etc/hosts" or an unknown word is not a command and goes to the agent as
    written. */
export function resolve(draft: string): { command: Command; arg: string } | null {
  const parsed = parseCommand(draft.trim());
  if (!parsed) return null;
  const command = COMMANDS.find((c) => c.name === parsed.name || c.aliases?.includes(parsed.name));
  return command ? { command, arg: parsed.arg } : null;
}

/** /thinking's levels, as the header's pill names them. */
const THINKING_CHOICES: Choice[] = [
  { value: "auto", label: "Auto", hint: "Each message picks Fast or how hard to think" },
  { value: "fast", label: "Fast", hint: "No thinking: quickest, cheapest" },
  { value: "low", label: "Low", hint: "Thinks a little" },
  { value: "medium", label: "Medium", hint: "Thinks it through" },
  { value: "high", label: "High", hint: "Thinks hard: slower, costs more" },
];

/** The level a /thinking argument names, as the session stores it (null: Automatic), or undefined for no level. */
export function thinkingSetting(arg: string): "off" | "low" | "medium" | "high" | null | undefined {
  const a = arg.trim().toLowerCase();
  if (a === "auto" || a === "automatic") return null;
  if (a === "fast" || a === "off" || a === "none") return "off";
  if (a === "low" || a === "medium" || a === "high") return a;
  return undefined;
}

/**
 * The choices a draft like "/model son" or "/thinking " offers: the command's list, narrowed by every word typed after
 * it (in the label or the value, any order). Null when the draft is not a command with a list, or its name is still
 * being typed (the command menu is showing then).
 */
export function choicesFor(draft: string, lists: { models: Choice[] }): { command: Command; choices: Choice[] } | null {
  const parsed = parseCommand(draft);
  if (!parsed || parsed.typingName) return null;
  const command = COMMANDS.find((c) => c.name === parsed.name || c.aliases?.includes(parsed.name));
  if (!command?.choices) return null;
  const all = command.choices === "models" ? lists.models : THINKING_CHOICES;
  const words = parsed.arg.toLowerCase().split(/\s+/).filter(Boolean);
  const choices = all.filter((c) => {
    const text = `${c.label} ${c.value}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
  return { command, choices };
}
