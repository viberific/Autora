import { useSyncExternalStore } from "react";

/**
 * next/navigation for a window that is one editor: the only place it ever goes
 * is to another project (or out of the project, which the window handles).
 * The address is kept here, not in the URL: a frame's URL is not its own to
 * move around.
 */
type Where = { projectId: string | null };

let where: Where = { projectId: new URLSearchParams(location.search).get("project") };
const listeners = new Set<() => void>();
const projectIn = (href: string): string | null => /^\/editor\/([^/?#]+)/.exec(href)?.[1] ?? null;

/** Called with the project the editor moved to, or null when it left the project. */
let onMove: (projectId: string | null) => void = () => undefined;
export function whenMoved(fn: (projectId: string | null) => void): void {
  onMove = fn;
}

/**
 * The project that is read and on the page. It is a moment behind the one gone to: the editor clears its files, asks for the
 * project's, and takes that answer for all there are, so a clip that came in between was wiped (its file gone, its picture black).
 * Nothing is done to a project before it has arrived.
 */
let arrived: string | null = null;
let onArrive: () => void = () => undefined;
export function whenArrived(fn: () => void): void {
  onArrive = fn;
}
/** Said by the editor (components/providers/editor-provider.tsx in the overlay) when a project is read. */
export function arrivedAt(projectId: string): void {
  arrived = projectId;
  if (hasArrived()) onArrive();
}
export const hasArrived = (): boolean => where.projectId !== null && where.projectId === arrived;

function go(href: string) {
  const projectId = projectIn(href);
  if (projectId !== where.projectId) arrived = null;
  where = { projectId };
  for (const l of listeners) l();
  onMove(projectId);
}

export function openProject(projectId: string | null): void {
  go(projectId ? `/editor/${projectId}` : "/projects");
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

export function useCurrentProject(): string | null {
  return useSyncExternalStore(subscribe, () => where.projectId, () => null);
}

const router = { push: go, replace: go, back: () => undefined, forward: () => undefined, refresh: () => undefined, prefetch: () => undefined };

export function useRouter() {
  return router;
}
export function useParams(): Record<string, string> {
  const projectId = useCurrentProject();
  return projectId ? { project_id: projectId } : {};
}
export function usePathname(): string {
  const projectId = useCurrentProject();
  return projectId ? `/editor/${projectId}` : "/";
}
export function useSearchParams(): URLSearchParams {
  return new URLSearchParams();
}
