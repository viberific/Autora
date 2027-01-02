/**
 * The standing agreements (server/autonomy.ts): what the agent has been told it need not ask about again, as a list
 * the person can read on Tools > Computer & web and take back, one at a time or all at once. Moved out of server.ts as it was.
 */

import type { Express, Request, Response } from "express";
import { listRules, revoke as revokeRule, revokeAll } from "../autonomy";

export function autonomyRoutes(app: Express) {
  /* What has already been agreed: the list the person can read and take
     back. Added by the agent, by them on an approval card, or by saying
     "do not ask again". */
  app.get("/api/autonomy", (_req: Request, res: Response) => {
    res.json({ rules: listRules() });
  });

  app.delete("/api/autonomy/:id", (req: Request, res: Response) => {
    if (!revokeRule(req.params.id)) {
      res.status(404).json({ error: "There is no agreement with that id." });
      return;
    }
    res.json({ ok: true });
  });

  /* Everything at once, for the morning after an over-eager day of yeses. */
  app.delete("/api/autonomy", (_req: Request, res: Response) => {
    res.json({ ok: true, removed: revokeAll() });
  });
}
