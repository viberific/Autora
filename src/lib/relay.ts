import { useEffect, useState } from "react";
import { every } from "./poll";

/* The desktop relay's state, for the header (App) and Settings' relay card (components/RelaySetup.tsx), which is
   loaded with Settings. */
type RelayStatus = {
  connected: boolean;
  platform: string | null;
  screen: { w: number | null; h: number | null };
  since: number | null;
  ws_url: string;
  download: string;
  install: string;
  run: string;
};

/** Ask the server whether a relay is connected, and keep asking. */
export function useRelay(pollMs = 8000): RelayStatus | null {
  const [status, setStatus] = useState<RelayStatus | null>(null);

  useEffect(() => {
    let alive = true;
    const read = () =>
      fetch("/api/relay")
        .then((r) => r.json())
        .then((body) => { if (alive) setStatus(body); })
        .catch(() => undefined);
    void read();
    const stop = every(read, pollMs);
    return () => { alive = false; stop(); };
  }, [pollMs]);

  return status;
}
