/**
 * Autora has been told to stop (an update, a restart), and takes up to several seconds over it. A change taken in that time was answered as
 * kept and then went with the process. So from the first moment none is taken: it is answered as a proxy answers for a server that is away,
 * which has a page hold what was made and send it again to the Autora that comes up (src/lib/away.ts).
 */
import type { NextFunction, Request, Response } from "express";
import { errorMessage } from "../src/lib/errors";

/** How long what had already arrived is waited for. */
const ARRIVED_MS = 1500;

export class Stopping {
  private on = false;
  private open = 0;
  private quiet: () => void = () => undefined;
  private readonly last: (() => unknown)[];

  /** `last`: what is to be written down before Autora goes, one after another, once nothing more comes in. */
  constructor(...last: (() => unknown)[]) { this.last = last; }

  /** Express middleware, before anything reads a body. */
  readonly guard = (req: Request, res: Response, next: NextFunction) => {
    if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") return next();
    // Not JSON, on purpose: that is what tells it from an answer of Autora's own.
    if (this.on) return void res.status(503).set("Connection", "close").type("text/plain").send("Autora is starting again.");
    this.open += 1;
    res.once("close", () => { this.open -= 1; if (!this.open) this.quiet(); });
    next();
  };

  /** Nothing more is taken, from now on. Done when what had arrived before is answered, and the last of it written. */
  async begin(): Promise<void> {
    this.on = true;
    if (this.open) {
      let timer: NodeJS.Timeout | undefined;
      await new Promise<void>((done) => { this.quiet = done; timer = setTimeout(done, ARRIVED_MS); });
      clearTimeout(timer);
    }
    for (const write of this.last) await Promise.resolve().then(write).catch((err: unknown) => console.warn(`[shutdown] something was not written: ${errorMessage(err)}`));
  }
}
