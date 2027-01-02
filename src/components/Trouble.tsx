import { useEffect, useState } from "react";
import { TROUBLE } from "../lib/ask";

/** What did not work, over any page, until it is read or a few seconds have gone. */
export function Trouble() {
  const [said, setSaid] = useState<string | null>(null);
  useEffect(() => {
    const hear = (e: Event) => setSaid(String((e as CustomEvent<unknown>).detail));
    window.addEventListener(TROUBLE, hear);
    return () => window.removeEventListener(TROUBLE, hear);
  }, []);
  useEffect(() => {
    if (!said) return;
    const t = window.setTimeout(() => setSaid(null), 10_000);
    return () => window.clearTimeout(t);
  }, [said]);
  if (!said) return null;
  return (
    <div className="toast trouble-toast" role="alert">
      <span>{said}</span>
      <button className="toast-act" onClick={() => setSaid(null)}>OK</button>
    </div>
  );
}
