# Dev mode: Autora editing itself, live

The person tells the agent they want to change Autora itself ("I want to make edits to Autora", "turn on dev mode").
The agent's `autora_dev` tool (`server/devmode.ts`, schema in `server/specs/dev.ts`, the `dev` set in
`server/toolload.ts`) runs a second copy of Autora from its own source, with live reload, that the person opens in a
tab beside the Autora they are using. Their own Autora is the released build and is never changed.

| Action | What happens |
|---|---|
| `start` | Clones `AUTORA_DEV_REPO` (default `viberific/autora`) into `$AUTORA_HOME/dev/autora` once, installs its packages (again only when the lockfile changes), makes a branch `autora-dev/<time>` from `origin/main` (or carries on with the one already there), and starts `tsx watch server.ts` with `NODE_ENV=development` on 127.0.0.1:`AUTORA_DEV_PORT` (8819). Returns the folder to edit and the address to open. |
| `status` | Files changed since the last good version and since main, the open pull request, the copy's last log lines. |
| `checkpoint` | Commits what is there now on the branch and moves `refs/autora-dev/good` to it: the last good version. |
| `revert` | `git reset --hard` to the last good version (or `to: "start"`, where the edits began) and `git clean`; the copy reloads. |
| `ship` | Asks the person on a card every time, whatever the chat's approval setting. On their yes: raises the release as CLAUDE.md requires (package.json, the lock's top two versions, `releaseNotes`), commits, pushes the branch and opens a pull request, or adds to the one this run opened while it is open. Never merges. |
| `stop` | Ends the copy; the edits stay on disk. The copy also stops after 90 minutes with no dev-mode call, and when Autora shuts down. |

## How the tab reaches the copy

The copy listens on this container only. The person opens it at its own name, set as Dev mode's address in Settings,
System, Addresses or in `AUTORA_DEV_HOSTS`: a public hostname on the same Cloudflare tunnel, routed to Autora's own port like Autora's
name, and under the same Cloudflare Access policy, because the copy is a whole Autora with a shell. A request for that
name passes Autora's own gates (the peer gate, the cross-site check) and is handed to the copy, sockets included
(`proxyDev`, `proxyDevUpgrade`, called first in `startServer`'s first middleware and its upgrade handler). A name of
its own rather than a path, because the page asks for `/api` and `/ws` at the root.

Vite's live reload shares the server's own port (`hmr: { server }` in `startServer`), so it works through that one
name; the upgrade handler leaves `vite-hmr` sockets to Vite.

## What the copy has, and what it does not

- Its own settings (`$AUTORA_HOME/dev/home`), so its chats, memory and jobs are not the person's. The provider keys and
  secrets of the person's Autora are passed in its environment, so its agent can answer.
- The embedded editors (Office and its shim, PDF, video, games, 3D, photo) are the installed build: `dist/` in the
  checkout is a link to the running Autora's. An edit under `office/`, `spectra-editor/`, `opencut-editor/`,
  `gdevelop-editor/`, `autora-3d/` or `photo/` ships, but only shows once released; `status` says so.
- GitHub is reached with `GITHUB_TOKEN` (or `GH_TOKEN`) from Settings > Secrets, sent as a header in git's environment
  and never written to `.git/config` or a command line.
- Inside the copy, `autora_dev` refuses (`AUTORA_DEV_CHILD=1`): a copy does not start copies.
- Memory: the copy is a second Node server and Vite in the same 3 GiB container, so it runs only while someone edits.
