import "./storage-shim";
import "./autora.css";
import "@fontsource-variable/inter";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ThemeProvider } from "next-themes";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import Editor from "@/app/editor/[project_id]/page";
import { EditorCore } from "@/core";
import { announce, onTheme, ready, store, trouble } from "./bridge";
import { installCommands } from "./commands";
import { answerLessons } from "../../../src/frames/learn";
import { preferences, watchPreferences } from "./storage-shim";
import { clipFrames } from "./plain/frames";
import { hasArrived, openProject, useCurrentProject, whenArrived, whenMoved } from "./shims/navigation";

/** Preferences are kept as one record on the server, under this key. */
const PREFS = { ns: "autora", key: "preferences" };

async function restorePreferences(): Promise<void> {
  if (!preferences) return;
  const saved = await store<{ values?: Record<string, string> } | null>({ op: "get", ...PREFS }).catch(() => null);
  for (const [k, v] of Object.entries(saved?.values ?? {})) preferences.setItem(k, v);
  let timer: ReturnType<typeof setTimeout> | undefined;
  watchPreferences(() => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const values: Record<string, string> = {};
      for (let i = 0; i < (preferences?.length ?? 0); i++) {
        const k = preferences?.key(i);
        if (k) values[k] = preferences?.getItem(k) ?? "";
      }
      void store({ op: "set", ...PREFS, value: { id: PREFS.key, values } }).catch(() => undefined);
    }, 800);
  });
}

answerLessons();

clipFrames.isPlaying = () => EditorCore.getInstance().playback.getIsPlaying();

/** Autora's theme, as the window reads it off its own page. */
onTheme((vars) => {
  const root = document.documentElement;
  for (const [name, value] of Object.entries(vars)) {
    if (/^--a-[a-z0-9-]+$/.test(name) && typeof value === "string") root.style.setProperty(name, value);
  }
});

/** The project to open: the one this chat is on, else a new one. Never one of another chat's: New is new (S-C3), and a clip dropped into a
    fresh chat is not cut into whatever film was touched last. Those are in the menu's Projects. */
async function firstProject(): Promise<string> {
  const asked = new URLSearchParams(location.search).get("project");
  if (asked) return asked;
  /* No answer is not "none": asked again (the server may be restarting) before a new one is started, which would leave the person's
     work behind a stray blank one. `wait` is another page of the same chat starting it just now. */
  for (let tries = 0; tries < 30; tries++) {
    const mine = await store<{ id: string | null; wait: boolean }>({ op: "mine", ns: "video-editor-projects/projects" }).catch(() => null);
    if (mine?.id) return mine.id;
    if (mine && !mine.wait) return "new";
    await new Promise((r) => setTimeout(r, mine ? 300 : 1000));
  }
  throw new Error("Autora did not say which video project this chat is on");
}

function App() {
  const projectId = useCurrentProject();
  return (
    <ThemeProvider attribute="class" forcedTheme="dark" defaultTheme="dark" disableTransitionOnChange>
      <TooltipProvider>
        {/* In Autora's own colours (autora.css), not green for done and red for wrong. */}
        <Toaster richColors={false} />
        {projectId && <Editor key={projectId} />}
      </TooltipProvider>
    </ThemeProvider>
  );
}

/* A start that fails is said to the window, which shows it, and the agent waiting on it hears it at once instead of
   waiting out the time. (The editor's own "Failed to load project" says so too: components/providers/editor-provider.tsx
   in the overlay.) Stray errors in the page are not reported: a harmless one would stop the agent waiting for an editor
   that is about to come up. */
async function start(): Promise<void> {
  await restorePreferences();
  const editor = EditorCore.getInstance();
  const sync = () => {
    const p = editor.project.getActiveOrNull();
    announce({ projectId: p?.metadata.id ?? null, name: p?.metadata.name ?? null });
  };
  /* Ready is said once there is a project to work on, not when the page is up: a command that arrived between
     the two would find nothing to act on. */
  let said = false;
  const settled = () => {
    sync();
    if (!said && hasArrived() && editor.project.getActiveOrNull() && !editor.project.getIsLoading()) {
      said = true;
      ready();
    }
  };
  editor.project.subscribe(settled);
  whenArrived(settled);
  whenMoved(sync);
  installCommands();
  openProject(await firstProject());
  createRoot(document.getElementById("root") as HTMLElement).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

start().catch((err: unknown) => trouble(err instanceof Error ? err.message : String(err)));
