import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Call `fn` every `ms` while the tab is visible, and once when it comes back.
 * A tab in the background has nobody to show a refreshed list to, and on a
 * phone the app sitting in the background kept the radio and the server busy
 * for every page that polled. Returns what stops it.
 */
export function every(fn: () => unknown, ms: number): () => void {
  const timer = window.setInterval(() => { if (!document.hidden) void fn(); }, ms);
  const onVisible = () => { if (!document.hidden) void fn(); };
  document.addEventListener("visibilitychange", onVisible);
  return () => {
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", onVisible);
  };
}

/** Fetch `url` as JSON now and every `ms` while the tab is visible. A failure
    leaves what was there; the next poll will pick it up. */
export function usePoll<T>(url: string, ms: number): T | null {
  const [data, setData] = useState<T | null>(null);
  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const res = await fetch(url);
        if (res.ok && alive) setData(await res.json() as T);
      } catch {
        /* the next poll will pick it up */
      }
    };
    void load();
    const stop = every(load, ms);
    return () => { alive = false; stop(); };
  }, [url, ms]);
  return data;
}

/** GET as JSON. Throws when the server says no: its refusal is never taken for the answer. */
export async function readJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  return await res.json() as T;
}

/**
 * A page's own read, now and every `ms`. `unread` while it has failed and nothing has come yet, for the page to say so
 * (components/Unread.tsx); a later one that fails leaves what is there. `again` asks now.
 */
export function useRead(read: () => Promise<unknown> | undefined, ms?: number): { unread: boolean; again: () => void } {
  const [unread, setUnread] = useState(false);
  const came = useRef(false);
  const again = useCallback(() => {
    Promise.resolve(read()).then(() => { came.current = true; setUnread(false); }, () => { if (!came.current) setUnread(true); });
  }, [read]);
  useEffect(() => {
    again();
    return ms ? every(again, ms) : undefined;
  }, [again, ms]);
  return { unread, again };
}
