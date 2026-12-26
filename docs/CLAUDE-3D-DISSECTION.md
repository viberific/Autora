# Claude 3D Builds — deep hands-on dissection, and what Autora 3D must match

Researched 25 Dec 2026 from the live "Push-pull bike" artifact (claude.ai/artifact/RFL6yMN57DS9wQQpxCMWfq),
its 149 published files, the 3D Builds type instructions (~40 KB), the Partdown language reference,
the bike's own Partdown files, its Try it scene, its stress tests, and the command output captured
in the build conversation. Everything below is observed, not guessed.

---

## 1. What Claude 3D actually is (the architecture)

It is **not** a mesh editor. It is a **text-first CAD system with a live page on top**.

- A design is a folder of **text files** in a language called **Partdown** (`partdown 3`).
  - `NAME.part` — one part: params, sketches, features, material, colour, how it is made.
  - `NAME.asm` — the assembly: `use part = part("x.part")`, joints, placement.
  - `design.json` — title, units, risks, notes.
  - `*.test.txt` — stress tests. `*.stress.txt` — saved results.
  - `*.tab.txt` — tabs beside the model (Try it, Build it, or your own: sliders, readouts, charts).
  - `manifest.txt`, `plates.txt`, `printer.txt`, `test-edges.txt`, `saved-views.json`.
- **Claude writes the files; the page compiles them.** The page builds `main.asm` (or `main.part`)
  and re-renders whenever a file is saved. This is the whole trick: the model *is* source code,
  so it is diffable, reviewable, versioned, and re-derivable.
- **A real kernel does the geometry.** The page loads `artifact-type/v3/kernel/cad.mjs`,
  `kernel/whole/whole.mjs` (41 KB), `wasm.mjs`, `editor.mjs`, `solver.mjs` (47 KB) — a WASM-backed
  CAD kernel plus a physics solver. Claude does not compute geometry; it calls a CLI (`cli.mjs`)
  that drives the same kernel headlessly.
- **The CLI is the agent's hands.** `$cad <project> --picture look.png`, `--manifest new`,
  `--view front,iso`, `--move`, `--test all`, `--try try.png`, `--tab NAME`, `--final`,
  `--redraw FILE`, `--migrate`, `--refs`, `--as-seen`. It prints notes, overlaps, gaps, test
  results, simulation readouts — the things the page does not show.
- **A solver runs the physics.** `solver.mjs` + MuJoCo-style rigid-body simulation (the type
  ships `physics/mujoco.txt`). Joints, motors, contacts, friction, gravity, actors.
- **The page is a viewer + editor + tab runner.** View cube, click/circle comments, hand edits,
  measure, section, explode, versions, Share > Export (STEP/STL/3MF), Try it, Build it.

**Consequence for Autora:** Claude 3D's power is not one feature — it is the loop
*write text → compile → measure → simulate → show → iterate*, with every check available to the agent
as a command. Autora 3D today is *interactive geometry* (shapes, booleans, sculpt, rig, physics
try) driven by tools; it has no text design language, no headless verification CLI, no tabs, no
build package. That is the real gap.

---

## 2. The Partdown language (what a design is written in)

A part file is a sequence of named statements, one per line:

```
partdown 3
part "Shelf bracket" {
  material "6061-T6"
  param width = 40 mm in 20..80 mm "Width"
  sketch foot_plan on xy { outline = rect(width, depth, center: [0, -depth / 2]) }
  foot = extrude(foot_plan, thick)
  foot_screws = hole(foot.top, at: row(...), d: screw_d)
  inner_corner = fillet(edges(foot.top, wall, concave), 4 mm)
}
```

Key language features observed:

- **Params** with ranges and labels (`param t = 2 mm in 1..5 mm "Wall thickness"`). The person
  sees these first and can drag them.
- **Sketches on planes**: `sketch name on xy|xz|yz { ... }`; outlines from `rect`, `circle`,
  `slot`, `polygon`, `path` (with `line`, `arc`, `spline`), `text`, `import` (SVG/DXF), `gear`.
- **2D shape algebra**: `+` union, `-` cut, `&` intersect; `move`, `turn`, `mirror`, `offset`,
  `round`, `spin`, `scale`.
- **Features (3D ops)**: `extrude`, `revolve`, `cut`, `hole` (counterbore, countersink, thread
  sizes M8x1 / 8-32 / G1/4, draft, point), `fillet`, `chamfer` (variable radius, between faces),
  `shell`, `split`, `lip`/groove, `loft`, `gear` (module, pressure angle, backlash, cone/bevel,
  helical via loft, ring gear `inside: true`).
- **Named faces/edges** as first-class references: `foot.top`, `wall.front`, `edges(block.top,
  block.sides)`, `seam.floor`, `block.left`. This is how a feature knows what to act on.
- **Frames / placement**: `frame name = place(origin: [...], z: [...], x: [...])`.
- **Materials & making**: `material "6061-T6"`, `color "#1d4f4c"`, `made by print`, `or made by
  print(process: "SLS"), material "PA12"`, `bought`, `mass 300 g`, `com [...]`, `designation
  "ISO 4762 M3 x {length:mm}"`, `warning "WHY"`.
- **Checks in the file**: `check no_collisions(sweep: [pedal])`, `min_wall`, etc.
- **Comments with meaning**: `// why:` (reason a later edit might wrongly undo), `// rough:`
  (guessed size), `//off` (suppressed feature/part).
- **Units**: design declares `units`; engineering vs metric vs everyday; round sizes in the
  user's country's units.

The assembly file adds **joints**:

```
joint steer = revolute(frame.steer, fork.steer, same_way: true, limit: -45..45 deg, at: 0 deg)
joint pedal = revolute(frame.cranks, crankset.axle, same_way: true, limit: 0..360 deg, at: 50 deg)
joint rod_big = revolute(crankset.lobe_center, rod.big, same_way: true, free: true, at: -50 deg)
joint link_top = ball(rocker.tip, link.up, same_way: true, limit: 60 deg)
close rod_top = revolute(rod.small, arm.rod_pin, same_way: true)   // closes a loop
joint pedal_r = revolute(..., follows: pedal, ratio: -1, at: -50 deg)
joint rear_roll = revolute(frame.rear_axle, rear_wheel.axle, same_way: true, follows: pedal, ratio: 2.33)
joint rear_disc_fit = fixed(..., offset_a: place(origin: [0, 0, 56 mm], ...))
```

Joint vocabulary: `revolute` (limit, `at`, `free`, `same_way`), `ball` (limit), `fixed`, `slider`,
`follows` + `ratio` (gear/belt coupling), `offset_a`/`offset_b` (placement), `close` (loop closure),
`free` (unconstrained). Plus `frame ... = place(...)` for named coordinate frames.

**This is the mechanical heart**: the bike's motion is defined entirely by these joints — pedals
drive a lobe, the lobe drives a rod, the rod drives a lever, the lever drives links to the saddle,
a swivel crosses the steering axis so the drive works while steering, and the wheels follow the
pedal at ratio 2.33. Nothing is animated by hand.

---

## 3. The bike, dissected (the worked example)

**Design:** a full-size belt-driven city bike that takes drive from arms + core + legs but looks
normal. Dark green, brown leather saddle/grips, ~36 bodies, 14.242 kg.

**Mechanism (from main.asm + frame.part):**
- A tall handlebar post rocks ~96 mm (later a "glide" saddle version: 60 mm saddle glide).
- The rocking drives a **rod inside the seat/down tube** to an **off-centre lobe on the crank
  axle** (eccentric), which helps turn the pedals — one push and one pull per pedal turn.
- Timing: arms work hardest as pedals pass top/bottom (where legs are weakest); core braces.
- Steering: the drive passes through a **swivel on the steering axis** so turning doesn't affect it.
- A **Drive/Lock dial** on the frame (roughed in) to hold the bars still.
- Belt drive, disc brakes, lights, calipers, rotors, pedals that counter-rotate (`ratio: -1`),
  wheels follow pedal at `ratio: 2.33`.

**Files in the final version (36 parts + metadata):** arm, bearing_cover, belt, brake_lever,
caliper, crankset, drive_link, fork, frame, front_light, grip, handlebar, headset, lever, link,
mode_dial, pedal, pivot_bolt, rear_light, rear_link, rod, rotor, saddle, saddle_head, seatpost,
shift_pin, stem, tire, wheel — each a `.part.txt` with params, sketches, features, material,
colour, `made by`, `or made by`, comments.

**What Claude did to get there (the loop, visible in the conversation):**
- 13 Artifact writes, 41 Bash runs, 27 Reads, 1 AskUserQuestion.
- Wrote a Python geometry helper (`g.py`, `geo.py`) to solve linkage positions numerically
  (four-bar / eccentric geometry) and fed the numbers into Partdown params.
- Ran `$cad --picture` repeatedly, read the picture, fixed overlaps/fillets.
- Wrote `push.test.txt` and `post.test.txt` stress tests, ran `--test all`, iterated until
  margins passed (3.1× and 2.2×).
- Wrote `try_it.tab.txt` (3 scenes: Ride it, Inside the drive, Steer it) and ran `--try`.
- Wrote `compare_effort.tab.txt` — a formula-driven tab (sliders for push force, cadence, leg
  power; live readouts; a chart) estimating arms add ~14 W before losses.
- Ended with a plain-English report: what it tested, what passed (estimated), what remains risky
  (hard braking in Drive, pinch point, untested frame/fork/welds/wear), and a safety caveat.

**Note on the report's honesty:** Claude explicitly says "estimated passes, never facts", lists
what was NOT checked (frame, fork, welds, long-term wear, braking, pinch), and asks for a
qualified check. This is written into the type instructions as a hard rule.

---

## 4. Try it — the physics scene (the part Brian called out)

Try it is a **JSON tab** (`try_it.tab.txt`) that the page plays. It is far richer than a
"simulate" button. Observed vocabulary:

- **Scene**: `title`, `duration`, `expect` (pass conditions, e.g. `"turns of pedal over 5"`,
  `"joint of steer over 15 deg"`, `"1060 mm <= frame.wheelbase <= 1120 mm"`), `inputs` (design
  params that must hold), `camera` (`from` angles, `at`, `span`), `place` (e.g. `living_room`),
  `design` (`fixed`, `at`, `flexible: ["belt"]`), `physics: 8`.
- **Sliders**: `name`, `id`, `range`, `value`, `step`, `shownAs` (`spin (rpm)`, `force (N)`,
  `power (W)`, `force (kg)`). Driven values feed formulas and the scene.
- **Readouts**: up to three live figures — `speed`, `rise`, `travel`, `tilt`, `sag`, `joint`,
  `turns`, `effort`, `push`, or `text` with a formula. `{arms as power (W)}`.
- **Formulas (`let`)**: `"arms": "pull * 2 * frame.glide * cadence / 1 rev"` — the design's own
  params (`frame.glide`, `frame.hand_travel`, `crankset.crank`) are usable in formulas, so the
  readout updates when the person changes the design. Units-aware (`as power (W)`).
- **Props**: `model` (a library of ~80 lifelike objects: phone, mug, bottle, bicycle, car,
  astronaut…) or `shapes` (`box`, `cylinder`, `ball`, `tube`, `lathe`, `prism`, `text`), with
  `material`, `mass`, `fixed`, `at`, `turn`, `on`, `copies`, `speed`, `finish`, `ghost`.
- **Ropes**: `path`, `color`, `d`, `stiffness`, `winds` (a drum on a joint that winds it in).
- **Actors**: `model` (man, woman, boy, girl, teen, older_man/woman, heavy_man/woman, worker,
  scientist, cat, dog, horse…), `at`, `facing`, `pose` (`stand sit crouch lie wave clap cheer`),
  custom `poses` placing `hips`, `chest`, `hand_l`, `foot_l`, mirrored. A seated actor adds
  weight; an actor can `walk`, `run`, `climb`, `jump`, `look`, and can `by: "ann.hand_r"` do a
  carry/push/drive in place of the page's hand.
- **Steps**: `t`, `for`, `drive` (a joint to a target: `"pedal"` to `"50 deg + cadence * 12 s"`,
  `"steer"` to `"25 deg"`, with `most: "60 N·m"` and a `button` label), `hand`, `change`
  (opacity/scale/shift/color/glow of a part or prop), `carry`, `push` (force vector, ramp),
  `actor`, `sound`, `camera`.
- **Joints in the scene**: `spring`, `rest`, `damping` per joint (e.g. `steer: spring 0.02
  N·m/deg`).
- **Grips**: how a bare hand holds a part (`wrap`, `tool`, `hook`, `pen`, `pinch`, `edge`,
  `claw`, `palm`, `finger`; `at`, `from`, `thumb`).
- **Sounds**: synthesized layers (`sine/square/noise`, `frequency`, `pulse`, `level`) plus
  physics-made contact/gear/motor/footstep/liquid sounds.
- **Illustrating**: `flow` tubes (moving texture, glow/gloss/glass, `grain`), `change` steps
  (appear, grow, melt, heat, turn see-through).
- **Simulation output** (from `--try`): per-scene readouts, stalls (`drive pedal STALLED at 610,
  peak effort 71.2 N·m`), contacts (`Parts that stop each other: frame and lever`), actor
  reach warnings (`leans 35° to reach grip_right, 1.1 arm's lengths away`), what was NOT checked
  (`Strength NOT CHECKED for …`), and the main result.

**What Try it is, in one line:** a scripted, parameterised, physics-simulated playable scene
that a non-programmer can scrub with sliders and that the agent can verify headlessly.

---

## 5. Stress tests — the strength part

A `.test.txt` is a JSON test: `title`, `format`, `target` (safety factor, e.g. 2), `down`,
`body` (which part), `clamps` (named, with `faces` and optional `between`), `forces` (named,
`faces`, `force` [x,y,z], `supports`), `inputs` (design params it depends on).

The kernel solves it and reports:
- `TEST "Hard pull, lever" — FAIL against a target of 2. Safety factor 1.98 in "4130 steel",
  which yields at 435 MPa.`
- Pass → safety factor vs target, weakest part, where.
- A `.stress.txt` holds the result, shown as a tab in the page.

**Rules the type enforces:** decide what passing means before testing; report a pass as
*estimated*, never a fact; never loosen criteria to get a pass; a test leaves out heat, tipping,
repeated/sudden loads, screws and welds — say so; if a hazard remains, put it in the test so the
tab doesn't show a pass.

**Limits observed in the bike's own output:** "Strength NOT CHECKED for details and spans under
160 mm, screws, glue, bearings, gear teeth, buckling, creep, grain, and its parts hitting each
other. Parts that touch count as glued." and "NOT CHECKED … since it has a flexible part / is in
a closed linkage / material has no known breaking strength."

---

## 6. Build it — the build package

A `.tab.txt` written by Claude (until then the page shows a basic per-part file list). It is
"what to buy, cut and assemble":
- **Parts list** — every part, its material, how it is made, quantity.
- **Assembly steps** — ordered, with `work` (the operation) and the parts involved.
- **Shopping list / supplies** — bought items with `designation` (e.g. `ISO 4762 M3 x {length:mm}`).
- **Printable templates** — `plates.txt`, `printer.txt` (printer choice, bed), `test-edges.txt`.
- **Print bed** — parts laid out for the chosen printer; **3MF** export.
- **Cut settings** for laser/paper (`paper` with `tabs`).
- Tabs can be `wiring` or `sewing` too.

---

## 7. The rest of the surface (what the person sees and can do)

- **View**: view cube, front/iso/etc., select, hide, turn, **section**, **explode**, saved views,
  open a tab, suggest views. `--help view` answers "how/where" questions and drives the view.
- **Comments**: click or circle a spot on the model → a comment naming the body/part and a point
  in that part's own axes (mm); a selection names parts or the features that made the faces;
  pen strokes (drawn on a screenshot) are read as rough sketches and placed where drawn.
- **Hand edits**: the person can draw or duplicate parts, drag sizes, edit in the page; these
  arrive as `edits` count and `dirty` flag; Claude must re-read before changing.
- **Versions**: named versions (`v2`), `restore_version`, `--help versions`. Compare versions.
- **Measure**: gaps, fit, draft, undercuts, thickness, faces, clashes, thin walls, tolerance.
- **Export / import**: STEP, STL, 3MF out; STEP/STL/3MF/OBJ/DXF/SVG in; mesh→STEP convert.
- **Safety check**: a dedicated `--help safety` pass when `risks` (child, weight, injury, fire)
  are unchecked; `couldInjure` in design.json; a plain-text offer.
- **Errors**: a Fix button on page errors; `--help errors`.
- **Sub-agents / auto mode**: "You talk, agents build" — background forks do the work while
  Claude stays free to talk; `--sub-agent <work>` for separate simulations/parts.
- **Send**: to a printer or other device (`--help send`), asking first.
- **Other programs**: rebuild in another CAD via connectors, numbers and names only.

---

## 8. What Autora 3D has today (checked against origin/main)

74 `cad_*` tools in `autora-3d/src/core/tools.ts`, plus `server/caddesk.ts`. Capabilities:

- **Shapes**: `shape_add` (box, roundedBox, sphere, cylinder, triangle, wedge, pentagon, hexagon,
  octagon, star), `shape_draw` (polygon/rect/circle extrude), `shape_cut`, `shape_move`,
  `shape_turn`, `shape_resize`, `shape_set`, `shape_duplicate`, `shape_delete`, `shape_faces`,
  `shape_edges`, `shape_measure`, `face_set`, `face_push`, `edge_bevel`.
- **Booleans/joins**: `shapes_join`, `shapes_subtract`, `manifoldBoolean`.
- **Groups/library/repeat**: `group_*`, `library_*` (save/place/export/import/thumbnail/share),
  `repeat_set`, `repeat_remove`, `object_unlink`.
- **Organic**: `sculpt_blend`, `sculpt_loft`, `sculpt_smooth`, `sculpt_figure`, `sculpt_apply`,
  `mesh_import` (GLB/glTF/OBJ/STL), `mesh_build`, `hair_set`/`hair_groom`.
- **Surfaces/look**: `surface_set` (glass, metal, velvet, skin, patterns, pictures, relief),
  `scene_look` (studio/daylight/sunset/night, exposure).
- **Rig**: `rig_add` (bip29/custom), `rig_bind`, `rig_bone_set`, `rig_pose`, `rig_get`.
- **Physics**: `physics_set` (materials, density, friction, bounce, fixed), `physics_get`,
  `physics_try` (drop, gravity, tilt, loads, pushes, motors, expectations), `physics_load`
  (strength: how much before it bends/breaks, weakest shape), `joint_set` (hinge, slider, ball,
  fixed, motor, spring, resist, follows), `joint_remove`.
- **UI**: `ui_view`, `ui_select`, `ui_apart` (explode), `ui_xray`, `ui_strength`, `ui_try`,
  `ui_screenshot`.
- **History**: `history_log`, `history_undo`, `history_redo` (undo/redo stack, 100 deep).
- **Export**: STL, OBJ, GLB, JSON. **Import**: GLB/glTF, OBJ, STL.
- **No**: 3MF, STEP, DXF, SVG import; print bed; assembly steps; parts list; shopping list;
  printable templates; named versions; text design language; headless check CLI; tabs; actors;
  props library; scene scripts; formulas; section view (10 files mention "section" — need to
  confirm it is a real section tool); a "Build it" package.

---

## 9. The replication gap list, ranked

**Tier 1 — the things Brian called out (build, test, mechanics, physics):**

1. **The design-as-text + compile + headless-check loop.** Autora needs a design file format
   (or a serialised doc) the agent can write, and a CLI that compiles it, renders a picture,
   runs checks, stress tests and Try it, and prints plain results. Without this, Autora's 3D
   cannot be verified the way Claude 3D's is. *This is the keystone.*
2. **A real joint/mechanism model that drives motion.** Autora has `joint_set` (hinge, slider,
   ball, fixed, motor, spring, follows) and `physics_try`, but no **loop closure**, no
   **eccentric/cam**, no **gear/belt ratio chains** beyond `follows`, no **named frames**, no
   **swivel across an axis**, no **limit/at** in the Partdown sense. The bike's whole mechanism
   is these. Autora must be able to express: revolute with limits, ball with limit, fixed with
   offset, follows with ratio, close a loop, free joints, named frames.
3. **Try it as a scripted, parameterised, playable scene.** Autora's `physics_try` is a
   one-shot "let it go for N seconds and report". Claude's Try it is a **scene**: multiple
   scenes, sliders wired to design params, live readouts via formulas, actors with poses,
   props, steps (drive a joint to a target with a torque cap, push, carry, change opacity/scale,
   camera moves), sounds, grips, expectations, and a headless run that reports stalls, contacts
   and reach warnings. This is the biggest visible gap.
4. **Stress tests as first-class, saved, verifiable objects.** Autora's `physics_load` tests
   the whole model or a shape; Claude's tests are **named, saved, targeted** (specific body,
   named clamps, named forces, a target safety factor, inputs), produce a saved result tab, and
   carry the honesty rules (estimated pass, what was left out). Autora needs per-part tests with
   clamps/forces/target and a saved result.
5. **Build it — the build package.** Parts list, assembly steps, shopping list with
   `designation`, printable templates, print bed + printer choice, 3MF. Autora has none of it.
6. **3MF export + print bed.** Autora exports STL/OBJ/GLB/JSON only. 3MF is the print format
   Claude 3D leads with; a print bed (layout parts for a chosen printer) is the companion.

**Tier 2 — the editing/verification surface:**

7. **Named versions + compare + restore** (Autora has undo/redo, not named versions).
8. **Section view** (confirm whether Autora's "section" is a real cut view; Claude has it).
9. **Photo / sketch / CAD input**: attach a photo or sketch, redraw it as an editable part;
   import STEP/3MF/DXF/SVG. Autora imports GLB/OBJ/STL only.
10. **Click-to-change annotation**: click/circle a spot → a comment naming the part and a point
    in that part's own axes; pen strokes read as rough sketches. Autora has `ui_select` but not
    the comment/stroke loop.
11. **Formulas / live readouts**: design params usable in formulas, units-aware readouts
    (`as power (W)`), charts. Autora has `figures.ts` — check how far it goes.
12. **Actors and props**: a library of lifelike props and human/animal actors with poses, so a
    Try it scene can show a rider on a trainer, not just rigid bodies.
13. **Safety check** as a pass with `risks` and `couldInjure`, and the honesty rules in the
    agent's instructions.

**Tier 3 — nice to have:**

14. STEP export (needs a B-rep kernel or a mesh→STEP converter; the only heavy one).
15. DXF/SVG import; laser/paper templates; `wiring`/`sewing` tabs.
16. Sounds, flows, illustrating steps.
17. Sub-agents / auto mode for parallel design work.

---

## 10. Critique of "replicate it all" (per Brian's standing rule)

- **Do not** try to clone Partdown verbatim. Autora already has a stronger *interactive* geometry
  core (sculpt, rig, hair, surfaces, booleans, undo/redo, library). The win is to add the
  **text/CLI/verification loop and the scene/test/build layer** on top of it, not to replace it.
- **Do** build Tier 1 first, in this order: (1) design file + headless check CLI, (2) joints with
  loop closure/ratios/frames, (3) Try it scenes, (4) saved stress tests, (5) Build it + 3MF +
  print bed. Each is independently useful and testable.
- **Costly/risky:** STEP export (B-rep kernel) — defer; 3MF is cheap by comparison and covers
  the print use case. Actors/props library is a content job, not a kernel job — do a small set
  first (rider, trainer, block).
- **The single highest-leverage thing** is the headless CLI: once Autora 3D can be compiled,
  pictured, measured, stress-tested and simulated from a command, every other capability becomes
  checkable by Reggie and by the agent, exactly as Claude 3D's is.

---

## 11. Evidence index (where each claim came from)

- 3D Builds type instructions (~40 KB): the spec for Partdown, the command, safety, stress
  tests, tabs, Try it, Build it, versions, comments, pen strokes, units, sub-agents.
- Partdown reference (`kernel/partdown.md`, 3 reads): language, shapes, features, gears,
  frames, fillets, holes, threads, lofts, splits, lips.
- `main.asm.txt` + `frame.part.txt` + `crankset.part.txt` + `drive_link.part.txt` etc.: the bike's
  joints and mechanism.
- `try_it.tab.txt` (3 scenes) + `compare_effort.tab.txt`: the Try it scene format, sliders,
  readouts, formulas, actors, props, steps, charts.
- `push.test.txt`, `post.test.txt`: the stress-test JSON format.
- `--try` output: stalls, contacts, reach warnings, "Strength NOT CHECKED…", main result 14.4 W.
- `--test` output: "FAIL against a target of 2. Safety factor 1.98 in 4130 steel".
- Claude's final report: what it tested, estimated passes 3.1×/2.2×, remaining risks.
- Autora `origin/main`: 74 `cad_*` tools, exporters (STL/OBJ/GLB/JSON), meshImport
  (GLB/OBJ/STL), physics (try, load, joints), history, UI tools; no 3MF/STEP/DXF/SVG, no print
  bed, no assembly/build package, no named versions.

---

## 12. What was built in Autora 3D (Tier 1, 26 Dec 2026)

Branch `feat/3d-builds-parity`, worktree `/data/work/a2-3dparity`, commit `e2303df5`.
Everything below is verified by running it, not by reading the code.

**The design file (`design.json`) and project loader** — `autora-3d/src/project/design.ts` (788 lines).
A project is a folder: `design.json` (title, params with min/max/unit, parts, assembly, tabs, tests,
notes), `parts/*.json` (shapes, material, colour, madeBy, frames, params, checks), `main.asm.json`
(use list, named frames, joints). `compile(files)` turns it into the existing `Doc`, so the window,
the 76 tools and undo/redo all still work on it. `decompile(doc)` writes it back out.

**The formula engine** — `quantity.ts` (290 lines). Dimensional arithmetic: lengths, angles, force,
torque, power, time, with unit words (`mm`, `deg`, `rpm`, `N`, `N·m`, `W`, `s`, `rev`), so a design
can say `90 deg + speed * 6 s` and be checked for sense.

**Joints** — `physics/joints.ts`, `world.ts` (from the Claude Code run, verified here).
Revolute/hinge, ball, slider, fixed; limits, `at`, `sameWay`, `free`; `follows` + `ratio`; `close`
for loop closure (a crank, rod and lever back to the frame); named `frames` = place(origin, z, x).
Measured on the linkage example: the crank turns 3 turns, `g2` follows `g1` at ratio −0.5 and the
measured ratio is −0.5 (holds), the rocker swings 51.4°, no drive stalls, 4 of 4 expectations pass.

**Try it scenes** — `scene.ts` (887 lines). A `*.tab.json` with sliders wired to design params,
`let` formulas, readouts, props, actors, scenes with `expect` and `inputs` lines, and `steps`
(`drive` a joint to a target with a torque cap, `change` opacity). `runTab` runs it headlessly and
reports per scene: drives (reached / peak effort / stalled), follows (ratio measured vs declared),
readouts, input and expectation checks, parts that stop each other, reach warnings, and what was
NOT checked. `sceneText` prints it in Claude's own line style.

**Stress tests** — `stress.ts` (168 lines) + `physics/strength.ts` (multi-force `solveAll`, face
clamps). A `*.test.json` names the body, clamps (faces), forces (faces, [x,y,z], supports), target
safety factor and inputs. The runner maps it onto the existing FEM `StrengthTest`, solves, and
writes a `*.stress.json` result tab. Output: PASS/FAIL against the target, safety factor, weakest
shape and where, load at which it gives way, bend, tip-over load, notes, and the not-checked list.
Example: the lever at 40 N gives 2.91× against a target of 2, bends 0.97 mm — PASS (estimated).

**The strength engine is real physics, and proven so** — `validate.ts`. A 200×20×6 mm aluminium
cantilever, clamped at one end, 50 N at the other, checked against Euler-Bernoulli beam theory:
root stress 6FL/bt² = 83.33 MPa expected, 80.08 got (3.9% off); tip bend FL³/3EI = 5.368 mm
expected, 5.316 got (1.0% off); load that gives way = 144 N expected, 150.4 got (4.4% off).
It is a linear-elastic lattice (springs, strain tensors, handbook strengths: PLA 3000 MPa stiff /
45 MPa yield, aluminium 69 GPa / 240 MPa, steel 200 GPa / 250 MPa), not random numbers.

**Design checks** — `checks.ts`. `min_wall(n)`, `fits(x,y,z)`, `no_collisions(sweep:[...])` are
evaluated against the real geometry (thinnest side, bounding box, manifold overlap volume). The
linkage's five checks pass with real numbers (e.g. crank 12×37×6 mm fits 220×220×250).

**3MF export and print bed** — `threemf.ts`. A real 3MF: a store-only zip (no dependency, works in
Node and the browser) holding `[Content_Types].xml`, `_rels/.rels`, `3D/3dmodel.model` with one
object per part, vertices and triangles in mm, Z up. Verified: valid zip, CRC ok, 6 objects, 526
triangles. `layOut` places printed parts on a bed with a gap, wrapping to a new plate, and reports
what fits and what does not (all 5 printed parts fit a 220×220×250 bed on one plate).

**Build it** — the CLI reads `build.tab.json` and prints the parts list, assembly steps, shopping
list (with designations), templates and the print bed report.

**The headless CLI** — `autora-3d/scripts/cad-cli.mjs` (204 lines), also `npm run cad` and
`npm run validate:strength` in `autora-3d/package.json`:

    node autora-3d/scripts/cad-cli.mjs <project-dir> [--check] [--test [name]] [--try [tab]]
        [--export 3mf|stl|glb|obj|json] [--build-it] [--bed WxDxH] [--validate] [--all]

Exit 0 ok, 1 a check/test failed, 2 bad input. Deterministic, no browser. `--test` saves the result
as `*.stress.json` beside the test.

**Verification run** — `tsc --noEmit` clean, `npm run build:engine` clean, `npm run build:app` clean
(8.7 s), the full CLI on `examples/linkage` exits 0 with every section above, and the 76 existing
tools are intact.

**Still to do (Tier 2, not built):** named versions (`version_save/list/restore/compare`), section
view, DXF/SVG/STEP import, click-to-change comments, a headless `--picture` PNG renderer (the
engine has no software rasteriser; the window renders with WebGL), and the UI surface for the new
tabs inside the Autora 3D window.

---

## 13. What was built in Autora 3D (Tier 2, 26 Dec 2026)

Branch `feat/3d-builds-parity`, commits `6a4bc912` and `ebd46a25`. Every piece below was run, not just written.

**Named versions** — `project/versions.ts`. `--version-save <name> [--note]` snapshots the design's own text files into
`versions/<slug>.json` and lists them in `versions.json` (parts, shapes, joints, params, when). `--versions` lists them,
`--version-restore <name>` puts a version's design files back (keeping the store and results), `--version-diff <a>
[--with <b>]` says what changed file by file and field by field (arrays of named things diff by name: added, removed,
changed). In the window: the Design tab's Versions section saves and restores.

**Drawings brought in** — `project/drawing.ts`. DXF (LINE, LWPOLYLINE with bulges, POLYLINE, CIRCLE, ARC; loose lines
joined into closed loops where their ends meet) and SVG (path with M/L/H/V/C/S/Q/T/A/Z, rect, circle, ellipse, polygon,
polyline; width in mm or the viewBox sets the scale). `--import-drawing <file> --height mm` writes the outlines as a part
(`draw` shapes), adds it to `design.json` and the assembly, and the run compiles it. Verified: an 80×50 mm SVG became 3
shapes (72×42 mm outline), a DXF became 2 outlines (60×40 mm).

**Comments on the model** — `project/comments.ts`. A comment is a point in model mm, its text, the part or shape, when,
and whether it is done with an answer. `--comment "…" --at x,y,z [--on part]`, `--comments`, `--resolve <id> [--answer]`.
In the window: **Comment** mode picks a point on the model and opens the note box; the note is saved to the design's
`comments.json`.

**A picture with no browser** — `project/png.ts`. A software rasteriser (z-buffer, flat shading from the face normal and a
key light, orthographic camera) over the shapes' real triangles, written as a PNG with stored deflate blocks (no
dependency). `--picture [file.png] [--size WxH] [--from x,y,z]`. Verified: 720×540, 27% of pixels drawn, 52 shades — a
real render of the linkage, not a blank frame.

**Section view** — a clipping plane in the 3D window (`ModelViewer3D`, `renderer.localClippingEnabled`), toggled beside
See through, with a control to pick the axis (X/Y/Z) and slide the plane along it. In the piece menu: View → Section
view, with a Section panel (axis + position + off).

**Design tab in the parts pane** — `components/DesignPane.tsx`, wired as a fourth tab (Shapes · Objects · Library ·
Design). It runs the same code as the CLI: Checks (pass/fail with real numbers), Tests (run a saved stress test and see
the PASS/FAIL, safety factor, weakest spot), Try it (run a scene and see drives, ratios, stalls, expectations), Build it
(parts, steps, shopping, templates, print bed), Versions (save/restore), Comments.

**Panacea principles** — the embedded window is a piece: its right-click menu (`autora/piece.ts`) is the only surface it
draws, so every new control is in the menu as data (Section view + a cut-plane panel, Leave a comment), not only in the
standalone app's bars. `tests/ui-cad-piece.test.ts` holds that every control the rail had is in the menu.

**Still to do:** STEP import/export (needs a B-rep kernel), and a section plane that also caps the cut (a solid fill
where the plane crosses a shape).
