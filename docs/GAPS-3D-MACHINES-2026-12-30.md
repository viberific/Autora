# Building an airplane engine in Autora 3D: what was missing, 30 December 2026

A civilian five-cylinder radial engine for a light aircraft (51 parts, 105 x 110 mm cylinders, master rod and links, cam ring, pushrods, rockers,
sprung valves, propeller) was built with the `design_*` tools alone, to find out what an agent has to do by hand that Claude's
3D Builds, or Autora, should do for it. The rule for this list: whatever had to be worked out or scripted outside is a gap, and
gets built in. Older findings are in `REVIEW-3D-2026-12-30.md`.

It now runs in one of Autora's own scenes: started by a starter, then alone at 1,486 rpm, 52 kW from the gas and 37 kW into the propeller, all
five cylinders firing in order. The smaller engine in `autora-3d/examples/engine` is the one kept as a test. Left in the radial: the
idler grazes the cam ring's teeth by 6 mm³ (its gears were drawn by hand, before `make: "gear"`).

## Built in now

| What had to be done by hand | Now |
|---|---|
| Looking up melting points, hot strength, fatigue | 95 materials by grade, with everyday names (`physics/materials.ts`), all in `design_calculate {what: "material"}` |
| Every sum: wall for a pressure, gears, springs, shafts, bolts, bearings, fits, cams, fins, engine size, cycle and loads, tyre pressure | 36 sums in `design_calculate`, each with its limits and what it assumes |
| Involute teeth and which way to turn them so they mesh | `make: "gear"` with `meshes`; a wrong distance is refused with the right one |
| Cams, rods with eyes, counterweights, turned parts, coil springs, bolts, bent pipes and rings, rings of parts | the other ready-made shapes, along any axis, `around` and `along` |
| Slanting and horizontal parts written as triangle lists | any `axis`, or `from` and `to` |
| The gas: a script outside Autora pushed the pistons | `engine` in a scene: intake, compression, burn, heat into the walls, knock, exhaust; the books of heat and work add up |
| Copying forces from a run into a strength test, and guessing at wear | `from_joint`, a saved test's `from`, `load of` in a scene; how many times it may come and go |
| One friction figure for every joint | `bearing`: dry, greased, oiled or ball, rubbing by load and speed |
| The propeller's drag, a starter that lets go | `loads` and `starter` in a scene |
| Finding parts that run through each other | "no overlaps" in a scene; clashes as drawn in the review |
| Noticing what was forgotten | `design_run` starts with a review: WRONG, LOOK, NOT PROVED |
| Knowing how to write such a design at all | `design_get {example: "engine"}`: an engine that runs |

Faults it brought to light, mended: light valves jumped through their seats (the step now follows the springs); a pin that closes a loop opened by 0.3 mm at
speed; "parts that stop each other" said none when they were drawn in each other or the ground was in the way; gears lying on the
ground flew off; gears set wrong became one lump; an electric motor left on the crank braked the engine and passed for rubbing; a sweep refused a slider in a closed loop.

## Still missing, by what it costs

Machines of other kinds, and the general maths behind all of them: `GAPS-3D-ENGINEERING-2026-12-31.md`.

1. **A real CAD kernel.** No fillets over joined shapes, shells, sweeps along a path, threads, tapered or draughted walls, sketches with
   constraints, or STEP in and out. 3D Builds has these. Castings here look like stacked blocks. This is the next piece of work: `intent/2026-12-31-cad-kernel.md`.
2. **Heat in the parts, by the engine.** How hot each part gets from the watts it is given is worked out now (`physics_heat`), and what that leaves of its strength. The engine's
   scene does not yet hand its own heat over to it: the watts are typed in.
3. **Loads, as far as they go.** What a joint carries now becomes a strength test's load, with how many times it may come and go. It is the hardest
   moment alone, held still: the part's own flinging about (a rod's own inertia along its length) is not spread through it.
4. **Forces at a pin that closes a loop** are found to about a tenth; two such pins pulling against each other sideways cannot be told apart. Such a pin has no
   bearing of its own to rub, and the rider's weight is all on the seat, none on grips and pedals.
5. **Springs are drawn stiff.** The coil does not shorten on screen while the joint it stands for moves.
6. **Belts, chains, thick soft parts.** Only as sums, or as a `ratio` between joints; cloth, rope and drawn springs bend since 0.9.559. Liquids are weight in what holds them: they do not flow, and will not (see `intent/2026-12-31-cad-kernel.md`).
7. **Touching costs too much**, and what touches has one grip figure whether it slides or not (only bearings tell the two apart). Cams and tappets touch as many-sided shapes, and each corner loses a little. The radial's 20 cam followers and rockers take
   about 13 kW at 1,480 rpm where the usual rule for an engine that size gives about 7 for everything that rubs. Power at the shaft reads low.
8. **Speed.** The radial takes 26 s to compile and about 50 s for each second of running; the example engine 1 s and about 8 s.
9. **In the window.** DONE: Try it plays the design's scenes (0.9.554), lets the person pick which, and follows a speed, angle or pressure on a graph in its menu (0.9.559). Still not drawn there: props, cameras and sound of a scene.
10. **Making it.** No bought parts to pick (bearings, plugs, rings by number), no drawings with tolerances, no laser or mill files. 3D Builds makes cut files, build steps and
   costs.
11. **Electronics and control.** Batteries, switches, lamps, motors and simple parts work (`circuit_*`); no boards, chips or programs.

## What is an estimate

The gas is one evenly mixed zone with a normal burn (Wiebe) and heat loss (Woschni); the valves are plain holes. About a tenth out
for an ordinary four-stroke. Strengths are handbook figures of sound metal. None of it is a reason to build or fly anything: an
engine that carries people is certified by testing real ones.
