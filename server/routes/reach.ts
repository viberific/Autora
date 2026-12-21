/**
 * How this box is reached: the desktop relay (its status, the address its client should dial, and the client script
 * itself, see server/desktop.ts), the Home page that lists every app here with the two ways in (server/home.ts), and
 * the addresses behind both, as Settings shows and changes them (server/addresses.ts).
 * Moved out of server.ts as it was; the listener's port arrives in `deps`.
 */

import type { Express, Request, Response } from "express";
import { relayClientSource, relayPlace, relayStatus } from "../desktop";
import { homePage } from "../home";
import { effectiveAddresses, environmentAddresses, lanHostSetting, lanUrlSetting, savedAddresses, setAddresses } from "../addresses";
import { allowedHost } from "../crosssite";

export function reachRoutes(app: Express, deps: { port: number }) {
  const { port } = deps;

  /** Where this server can be reached from the machine being relayed: the
      address asked for if there is one, the house address when the page came
      in over a public name, and otherwise the address the page came in on.
      See relayPlace in server/desktop.ts for why that order. */
  const relayAddress = (req: Request) => {
    const encrypted = Boolean((req.socket as { encrypted?: boolean }).encrypted);
    const secure = encrypted || req.headers["x-forwarded-proto"] === "https";
    const place = relayPlace({
      asked: req.query.address,
      // Written into a script that runs on somebody's machine: only a plain
      // host and port is used, whatever the header says.
      host: req.headers["host"],
      secure,
      lanUrl: lanUrlSetting(),
    });
    return place ?? {
      ws: `ws://127.0.0.1:${port}/ws/desktop-relay`,
      http: `http://127.0.0.1:${port}`,
      host: `127.0.0.1:${port}`,
    };
  };

  app.get("/api/relay", (req: Request, res: Response) => {
    const where = relayAddress(req);
    /** The house address, when the deployment names one: the alternative the
        page offers for a machine that is at home while the tab is not. */
    const lan = relayPlace({ asked: lanUrlSetting() });
    res.json({
      ...relayStatus(),
      ws_url: where.ws,
      download: `${where.http}/relay.py`,
      address: where.host,
      lan_url: lan?.http ?? null,
      lan_ws_url: lan?.ws ?? null,
      access_token_supported: true,
      install: "pip install websockets mss pyautogui pillow",
      run: "python relay.py",
    });
  });

  /**
   * The relay client itself.
   *
   * This was a two-line stub that printed "ready" and exited, which is why the
   * desktop has never worked: the instructions were real, the websocket route
   * dropped the connection, and the file at the end of the curl was a joke.
   * See server/desktop.ts for the source and the protocol it speaks.
   */
  app.get("/relay.py", (req: Request, res: Response) => {
    res.setHeader("Content-Type", "text/x-python");
    res.setHeader("Content-Disposition", 'attachment; filename="relay.py"');
    res.send(relayClientSource(relayAddress(req).ws));
  });

  /* Home: every app on this box, with the two ways in. */
  /* Served here rather than from a file on the host so it survives an
     update and a restart, and so the origin of the request can decide which
     address is listed first. See server/home.ts. */
  app.get("/home", (req: Request, res: Response) => {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.send(homePage({
      host: req.headers["host"],
      secure: Boolean((req.socket as { encrypted?: boolean }).encrypted) || req.headers["x-forwarded-proto"] === "https",
      lanOrigin: lanUrlSetting(),
      lanName: lanHostSetting(),
    }));
  });

  /* The names and home address this installation is reached at: what the environment gives, what the person saved
     here, and what is in force (server/addresses.ts). Settings, System, Addresses. */
  const addresses = () => ({ saved: savedAddresses(), environment: environmentAddresses(), effective: effectiveAddresses() });
  app.get("/api/addresses", (_req: Request, res: Response) => {
    res.json(addresses());
  });
  app.put("/api/addresses", (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const done = setAddresses(
      { allowedHosts: body.allowedHosts, devHosts: body.devHosts, lanUrl: body.lanUrl, lanHost: body.lanHost },
      { host: req.headers.host, stillAllowed: (host, allowed) => allowedHost(host, allowed) },
    );
    if (!done.ok) return res.status(400).json({ error: done.error });
    res.json(addresses());
  });
}
