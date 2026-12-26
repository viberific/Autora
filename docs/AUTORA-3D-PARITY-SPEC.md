# Autora 3D — Claude 3D parity spec (Tier 1)

Concrete formats and CLI contract for the Tier 1 build. Written 25 Dec 2026.
Everything here is a proposal to implement, not a claim of what exists. The engine
(`autora-3d/src/core/index.ts`) already runs headless in Node via
`dist/autora-3d-engine/engine.mjs` (esbuild bundle + manifold-3d.wasm + mujoco.wasm).

---

## 1. Design file — `design.json`

One file per project, compiles into the existing `Doc` (round-trips with `doc_get`/`doc_set`).

```json
{
  "format": "autora-3d/1",
  "title": "Push-pull bike",
  "units": "metric",
  "params": { "wheelbase": { "value": 1080, "min": 1060, "max": 1120, "unit": "mm", "label": "Wheelbase" } },
  "parts": [
    { "name": "frame", "file": "parts/frame.json" }
  ],
  "assembly": "main.asm.json",
  "tabs": ["try_it.tab.json", "compare_effort.tab.json"],
  "tests": ["push.test.json", "post.test.json"]
}
```

A part file (`parts/frame.json`) is the Doc's own shape/group data for that part, plus
`material`, `color`, `madeBy`, `mass`, `com`, `params` and `checks`:

```json
{
  "part": "Frame",
  "material": "6061-T6",
  "color": "#1d4f4c",
  "madeBy": ["print"],
  "params": { "wall": 2.5 },
  "shapes": [ { "kind": "box", "width": 40, "depth": 60, "height": 50, "x": 0, "y": 0, "elevation": 0 } ],
  "checks": [ "no_collisions(sweep: [pedal])" ]
}
```

The assembly file (`main.asm.json`) holds placements and joints:

```json
{
  "assembly": "Push-pull bike",
  "use": [ { "name": "frame", "part": "parts/frame.json" },
           { "name": "fork", "part": "parts/fork.json" } ],
  "frames": { "steer": { "origin": [0,0,700], "z": [0,0,1], "x": [1,0,0] } },
  "joints": [
    { "name": "steer", "kind": "revolute", "a": "frame.steer", "b": "fork.steer",
      "limit": [-45, 45], "at": 0, "sameWay": true },
    { "name": "pedal", "kind": "revolute", "a": "frame.cranks", "b": "crankset.axle",
      "limit": [0, 360], "at": 50 },
    { "name": "rear_roll", "kind": "revolute", "a": "frame.rear_axle", "b": "rear_wheel.axle",
      "follows": "pedal", "ratio": 2.33 },
    { "name": "rod_top", "kind": "revolute", "a": "rod.small", "b": "arm.rod_pin", "close": true }
  ]
}
```

**Joint kinds to support:** `revolute` (limit, at, sameWay, free), `ball` (limit), `slider`
(limit), `fixed` (offset), `follows` + `ratio`, `close` (loop closure), `free`, `motor`,
`spring`, `resist`. Named `frames` = `place(origin, z, x)`.

---

## 2. CLI — `autora-3d/scripts/cad-cli.mjs`

```
node autora-3d/scripts/cad-cli.mjs <project-dir> [options]
```

| Option | What it does | Prints |
|---|---|---|
| `--check` | compile + run every check in the design | pass/fail per check, overlaps, gaps, thin walls; exit 1 on fail |
| `--picture out.png` | render the model to a PNG | path + size |
| `--view front,iso` | choose the views for `--picture` | — |
| `--test [name]` | run stress tests (all, or one) | per test: PASS/FAIL, safety factor, weakest part, what was NOT checked |
| `--try [tab]` | run a Try it scene headlessly | per scene: readouts, stalls (with peak effort), contacts, reach warnings, what was NOT checked |
| `--export stl\|glb\|obj\|3mf` | export the model | file path |
| `--build-it` | generate the Build it package | parts list, steps, shopping list, print bed, 3MF |
| `--manifest new\|old` | first run / update | — |
| `--refs r12,r34` | resolve hashed view references | names |

Exit codes: 0 ok, 1 a check/test failed, 2 bad input. Every result is plain text on stdout.
The CLI must be deterministic and must not need a browser.

---

## 3. Try it scene — `*.tab.json`

```json
{
  "format": "autora-3d/1",
  "title": "Try it",
  "about": "Ride on a trainer",
  "physics": 8,
  "place": "living_room",
  "design": { "fixed": true, "at": [0,0,30], "flexible": ["belt"] },
  "let": { "arms": "pull * 2 * frame.glide * cadence / 1 rev" },
  "sliders": [
    { "name": "Pedal speed", "id": "cadence", "range": ["20 rpm","80 rpm"], "value": "45 rpm", "step": "5 rpm", "shownAs": "spin (rpm)" },
    { "name": "Average push and pull", "id": "pull", "range": [0,"200 N"], "value": "100 N", "step": "10 N", "shownAs": "force (N)" }
  ],
  "readouts": [ { "name": "Arms add, before losses", "text": "{arms as power (W)}" } ],
  "props": { "block": { "material": "Rubber", "fixed": true, "at": ["frame.front_x",0,0],
             "shapes": [ { "box": ["260 mm","150 mm","28 mm"], "at": [0,0,14], "round": 8, "color": "#3b4044" } ] } },
  "camera": { "from": ["28 deg","9 deg"], "at": [0,0,820], "span": "2.9 m" },
  "scenes": [
    { "title": "Ride it", "duration": "14 s",
      "expect": ["turns of pedal over 5"],
      "inputs": ["1060 mm <= frame.wheelbase <= 1120 mm"],
      "actors": { "rider": { "model": "woman", "at": ["saddle",0,0,62], "facing": 0, "pose": "sit_ride" } },
      "steps": [ { "t": "0.8 s", "for": "12 s", "drive": "pedal", "to": "50 deg + cadence * 12 s",
                   "hand": false, "most": "60 N·m", "button": "Ride" } ] }
  ]
}
```

**Headless `--try` must report:** per-scene readouts, `drive X STALLED at <deg>, peak effort <N·m>`,
`Parts that stop each other: A and B`, actor reach warnings, `Strength NOT CHECKED for …`, and the
main result. This is the honesty contract: a pass is "estimated", never a fact.

---

## 4. Stress test — `*.test.json`

```json
{
  "format": "autora-3d/1",
  "title": "Hard push, link",
  "target": 2,
  "body": "drive_link",
  "clamps": [ { "name": "Shaft", "faces": [[[x,14,z],[x,-14,z]]] } ],
  "forces": [ { "name": "Rider, right", "faces": [[[x,y,z]]], "force": [500,0,-750], "supports": false },
              { "name": "Drive rod", "faces": [[[x,y,z]]], "force": [R,0,Z], "supports": true } ],
  "inputs": ["frame.link","frame.arm"]
}
```

Result saved as `*.stress.json` and shown as a tab. Report: `PASS (estimated) 3.1x against a
target of 2` or `FAIL … safety factor 1.98`, weakest shape, where, and what was left out
(heat, tipping, repeated/sudden loads, screws, welds; details under 160 mm; flexible parts;
closed linkages; materials with no known breaking strength).

---

## 5. Build it — `build.tab.json`

```json
{
  "format": "autora-3d/1",
  "title": "Build it",
  "parts": [ { "name": "frame", "material": "6061-T6", "madeBy": ["machine"], "qty": 1 } ],
  "steps": [ { "n": 1, "work": "drill", "parts": ["frame"], "text": "Drill the 4 mm holes" } ],
  "shopping": [ { "name": "M4 bolt", "designation": "ISO 4762 M4 x 12", "qty": 4 } ],
  "printer": { "bed": [220,220,250], "process": "FDM" },
  "plates": [ { "plate": 1, "parts": ["frame"] } ],
  "templates": []
}
```

3MF export: a real zip with `[Content_Types].xml`, `_rels/.rels`, `3D/3dmodel.model`
(vertices + triangles, millimetres, Z up). Print bed: lay parts out on the chosen bed,
report what fits and what does not.

---

## 6. Named versions (Tier 2, if time)

`version_save {name}`, `version_list`, `version_restore {name}`, `version_compare {a,b}` —
alongside the existing undo/redo; stored per model, not in the undo stack.

---

## 7. Acceptance (what Reggie will check)

1. A small mechanism design (a crank → rod → lever, and a gear pair with `follows` ratio)
   written as `design.json` + `main.asm.json` compiles, `--check` passes, `--picture` renders,
   `--try` turns the crank without binding and reports the ratio holds.
2. A `*.test.json` on one part returns PASS/FAIL with a safety factor and the not-checked list.
3. `--export 3mf` produces a file that opens as a valid 3MF; the print bed report says what fits.
4. Build it lists parts, steps, shopping and templates.
5. The window still works: the 74 existing tools, undo/redo, and the model the agent writes is
   the model the person sees.
