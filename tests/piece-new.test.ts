/**
 * New is new (docs/PANACEA-SPEC.md, S-C3a): Image, Music, 3D model and Game started again in a chat that has one already give
 * a blank one, the work that was there is in Artifacts first, and Save on the new one never writes over what was saved of the
 * old. A piece's name is kept with it on the server, so Save uses it and another device shows it.
 *
 * Images, 3D and Games need their editors built; without one, that part says so and is skipped.
 *
 *   npx tsx tests/piece-new.test.ts
 */
import assert from "node:assert/strict";
import { startApp } from "./e2e-harness";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

interface File { id: string; name: string; session?: string; app?: string }
interface Kind {
  app: "studio" | "cad" | "game" | "photo";
  label: string;
  /** What Save writes, and what a piece about to be replaced is kept as (what Open a file takes back whole). */
  saved: string;
  kept: string;
  /** Put something in it, as the person's hand would. */
  work(session: string): Promise<void>;
  /** Whether that something is in it now. */
  has(session: string): Promise<boolean>;
}

async function main() {
  const app = await startApp();
  const api = async (method: string, path: string, body?: unknown) => {
    const r = await app.api(method, path, body);
    assert.ok(r.status < 300, `${method} ${path}: ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
    return r.body;
  };
  const files = async (session: string): Promise<File[]> => ((await api("GET", "/api/artifacts")).artifacts as File[]).filter((a) => a.session === session);
  const names = async (session: string) => (await files(session)).map((f) => f.name).sort();
  const kinds: Kind[] = [
    {
      app: "studio", label: "Music", saved: "song.json", kept: "song.json",
      async work(s) {
        const { doc, rev } = await api("GET", `/api/studio/${s}/doc`);
        doc.tracks.push({ id: "t1", name: "Lead", instrument: "keys", volume: 0.8, pan: 0, mute: false, solo: false, clips: [] });
        await api("PUT", `/api/studio/${s}/doc`, { doc, rev });
      },
      has: async (s) => (await api("GET", `/api/studio/${s}/doc`)).doc.tracks.some((t: { name: string }) => t.name === "Lead"),
    },
    {
      app: "cad", label: "3D", saved: "glb", kept: "model.json",
      async work(s) {
        const { doc, rev } = await api("GET", `/api/cad/${s}/doc`);
        doc.bodies[0].name = "Lid";
        await api("PUT", `/api/cad/${s}/doc`, { doc, rev });
      },
      has: async (s) => (await api("GET", `/api/cad/${s}/doc`)).doc.bodies.some((b: { name: string }) => b.name === "Lid"),
    },
    {
      app: "game", label: "Games", saved: "json", kept: "json",
      async work(s) {
        const { project, rev } = await api("GET", `/api/game/${s}/project`);
        project.layouts[0].objects.push({ name: "Hero", type: "Sprite", variables: [], effects: [], behaviors: [], animations: [] });
        await api("PUT", `/api/game/${s}/project`, { project, ifRev: rev });
      },
      has: async (s) => (await api("GET", `/api/game/${s}/project`)).project.layouts[0].objects.some((o: { name: string }) => o.name === "Hero"),
    },
    {
      app: "photo", label: "Images", saved: "png", kept: "pcraft",
      async work(s) {
        app.script.push({ tools: [{ name: "photo_edit", args: { commands: [{ id: "layer.new.layer", params: { name: "Glow" } }] } }] }, { text: "Done." });
        await app.turn(s, "touch up this photo: add a layer for a glow");
      },
      has: async (s) => (await api("GET", `/api/photo/${s}`)).layers === 2,
    },
  ];
  try {
    for (const k of kinds) {
      const s = await app.newSession("Harbour", "build");
      const route = `/api/${k.app}/${s}`;
      if ((await app.api("GET", route)).status === 503) { console.log(`  skip  ${k.label} is not built`); continue; }
      const back = `${k.label}: what was there is in Artifacts, opens again whole`;

      await test(`${k.label}: New with nothing in it yet keeps nothing`, async () => {
        await api("POST", `${route}/open?new=1`);
        await api("POST", `${route}/open?new=1`);
        assert.deepEqual(await names(s), []);
      });

      await test(`${k.label}: Duplicate keeps a copy in Artifacts that opens as the work itself, and leaves the piece as it was (S-W3)`, async () => {
        const d = await app.newSession("Copied", "build");
        await api("POST", `/api/${k.app}/${d}/open?new=1`);
        await k.work(d);
        const first = await api("POST", `/api/${k.app}/${d}/keep?copy=1`);
        assert.match(first.name, new RegExp(` copy\\.${k.kept.replace(/\./g, "\\.")}$`));
        assert.deepEqual(await names(d), [first.name]);
        assert.notEqual((await api("POST", `/api/${k.app}/${d}/keep?copy=1`)).name, first.name, "a second copy has a name of its own");
        assert.ok(await k.has(d));
      });

      await test(`${k.label}: a name given to the piece is the server's, and Save uses it`, async () => {
        await k.work(s);
        assert.ok(await k.has(s));
        if (k.app === "studio") {
          const { doc, rev } = await api("GET", `${route}/doc`);
          await api("PUT", `${route}/doc`, { doc: { ...doc, name: "Tide" }, rev });
        } else {
          await api("POST", `/api/pieces/${s}/name`, { app: k.app, name: "Tide" });
          assert.equal((await api("GET", route)).name, "Tide");
        }
        assert.equal((await api("POST", `${route}/keep`)).name, `Tide.${k.saved}`);
        assert.equal((await api("POST", `${route}/keep`)).name, `Tide.${k.saved}`, "a second Save writes the same file");
      });

      let kept = "";
      await test(`${k.label}: New on a piece with work in it gives a blank one`, async () => {
        const out = await api("POST", `${route}/open?new=1`);
        assert.ok(!(await k.has(s)), "blank");
        assert.equal((await api("GET", route)).open, true);
        assert.match(String(out.kept), new RegExp(`^Tide.*\\.${k.kept.replace(".", "\\.")}$`), "it says what the old one is kept as");
        kept = out.kept;
        assert.notEqual((await api("GET", route)).name, "Tide", "the new one does not take the old one's name");
      });

      await test(`${k.label}: Save on the new one leaves the old one's files alone`, async () => {
        const before = await files(s);
        const bytes = async (f: File) => {
          const r = await fetch(`${app.base}/api/artifacts/${f.id}`);
          assert.equal(r.status, 200);
          return Buffer.from(await r.arrayBuffer()).toString("base64");
        };
        const old = new Map(await Promise.all(before.map(async (f) => [f.id, await bytes(f)] as const)));
        if (k.app !== "studio") await api("POST", `/api/pieces/${s}/name`, { app: k.app, name: "Tide" });
        const saved = await api("POST", `${route}/keep`);
        assert.ok(!before.some((f) => f.name === saved.name), `${saved.name} is a name no file had`);
        for (const f of before) assert.equal(await bytes(f), old.get(f.id), `${f.name} is as it was`);
      });

      await test(back, async () => {
        const file = (await files(s)).find((f) => f.name === kept)!;
        const asked = await app.api("POST", `/api/sessions/${s}/load`, { app: "panacea", artifact: file.id, replace: true });
        assert.equal(asked.status, 200, JSON.stringify(asked.body));
        assert.ok(await k.has(s));
      });
    }

    await test("a name is refused for a piece Autora does not name, or with nothing in it", async () => {
      const s = await app.newSession("Names", "build");
      assert.equal((await app.api("POST", `/api/pieces/${s}/name`, { app: "video", name: "x" })).status, 400);
      assert.equal((await app.api("POST", `/api/pieces/${s}/name`, { app: "cad", name: "  " })).status, 400);
      assert.equal((await app.api("POST", "/api/pieces/nope/name", { app: "cad", name: "x" })).status, 404);
    });
  } finally {
    await app.stop();
  }
  console.log(`\n${passed} passed`);
}

main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
