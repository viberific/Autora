/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useMemo, useState } from 'react';
import type { Doc } from '../core/doc';
import type { Scan, ScanOptions } from '../components/scanView';
import { heated, warmSteps, type Warm } from '../physics/warm';

/** How the heat map is worked out: after how long, and in what air. */
export interface WarmChoice { after: number | null; ambientC: number }

export interface ScanState {
  scan: ScanOptions;
  warmth: WarmChoice;
  /** The temperatures; null while they are worked out, or when they are not asked for. */
  warm: Warm | null;
  /** Why there are none. */
  trouble: string | null;
  onScan: (patch: Partial<ScanOptions>) => void;
  onWarmth: (patch: Partial<WarmChoice>) => void;
}

/** X-ray and heat map: which is on, and the temperatures while the heat map is, worked out a little at a time as the model changes. */
export function useScan(doc: Doc, extra: Map<string, number> | undefined, playing: boolean): ScanState {
  const [scan, setScan] = useState<ScanOptions>({ kind: null, inks: 'film', exposure: 1 });
  const [warmth, setWarmth] = useState<WarmChoice>({ after: null, ambientC: 20 });
  const [found, setFound] = useState<{ warm: Warm | null; trouble: string | null }>({ warm: null, trouble: null });
  // While it is tried, what is hot glows and the air over it wavers.
  const on = scan.kind === 'heat' || (playing && heated(doc.bodies, extra));
  useEffect(() => {
    if (!on) { setFound({ warm: null, trouble: null }); return; }
    let gone = false;
    let timer = 0;
    // A slider being dragged is waited for.
    timer = window.setTimeout(() => {
      const steps = warmSteps(doc.bodies, { ambientC: warmth.ambientC, ...(warmth.after ? { after: warmth.after } : {}), ...(extra ? { extra } : {}) });
      const go = () => {
        if (gone) return;
        try {
          const until = performance.now() + 12;
          for (;;) {
            const s = steps.next();
            if (s.done) return setFound({ warm: s.value, trouble: null });
            if (performance.now() > until) break;
          }
          timer = window.setTimeout(go, 0);
        } catch (e) {
          setFound({ warm: null, trouble: e instanceof Error ? e.message : String(e) });
        }
      };
      go();
    }, 120);
    return () => { gone = true; window.clearTimeout(timer); };
  }, [on, doc.bodies, warmth, extra]);
  return useMemo(() => ({
    scan, warmth, warm: on ? found.warm : null, trouble: found.trouble,
    onScan: (patch) => setScan((o) => ({ ...o, ...patch })),
    onWarmth: (patch) => setWarmth((o) => ({ ...o, ...patch })),
  }), [scan, warmth, found, on]);
}
export type { Scan };
