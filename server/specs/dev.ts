/**
 * Dev mode: Autora editing its own source live, in a copy the person opens in another tab (server/devmode.ts).
 */

import type { ToolSpec } from "../tools";

export const devSPECS: ToolSpec[] = [
  {
    name: "autora_dev",
    group: "terminal",
    risky: true,
    description:
      "Dev mode, for when the person wants to change Autora itself (its page, its server, its agent, its harness). start: " +
      "checks out Autora's own source, starts a dev copy of it with live reload, and returns the folder to edit and the " +
      "address the person opens it at in a new tab, beside their own Autora, which is not changed. Then edit the files in " +
      "that folder with the usual file tools (absolute paths); a page change shows in the copy at once, a server change " +
      "restarts it in seconds. The embedded editors (office/ and its shim, the PDF, video, game, 3D and photo editors) are the installed build in the copy: an edit to them ships but does not show live. Follow the repository's CLAUDE.md there. status: what changed, and the copy's last log " +
      "lines (look after a server edit). checkpoint: the person is happy with what is there now, so it becomes the last " +
      "good version. revert: throw away every edit since the last good version (to: \"start\" goes back to where the edits " +
      "began); do it at once when the person says revert or something broke. ship: only when the person has said to keep " +
      "the changes: it asks them on a card, then commits, raises the release, pushes a branch and opens a pull request (or " +
      "adds to the one this run already opened); nothing is merged. stop: ends the copy, keeping the edits on disk.",
    parameters: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["start", "status", "checkpoint", "revert", "ship", "stop"] },
        to: { type: "string", enum: ["good", "start"], description: "revert: the last good version (default) or where the edits began." },
        label: { type: "string", description: "checkpoint: a few words on what this good version has." },
        title: { type: "string", description: "ship: the pull request's title, a short plain sentence." },
        notes: {
          type: "string",
          description: "ship: one to three sentences for the release notes and the pull request, saying what the person will notice.",
        },
      },
      required: ["action"],
    },
  },
];
