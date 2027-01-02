# Any machine, from a watch to a rocket: what Autora 3D could not work out, 31 December 2026

The owner asked Autora for a rotary engine. It got there in part, slowly, saying that only piston engines are built in. It was right:
the gas, the push on a shaft and half the sums knew one machine by name. The rule for this work: **no machine is built in**. What is
built in is what never changes (physics, materials, geometry, solving), in pieces that fit together, with their units, limits and
what they take for granted. Earlier findings, from a radial engine: `GAPS-3D-MACHINES-2026-12-30.md`.

To find the gaps, machines nobody had written anything for were built with the agent's own tools: a rotary engine, a watch's
going train and balance, a steam engine, a hydraulic press, a nine-metre rocket stage.

## The rotary engine, before and after

| | Before | Now |
|---|---|---|
| Can its gas be worked out | No: "rotor must be a slider" | Yes: each chamber is its volume as a formula of the shaft |
| Its case and rotor | about 190 points worked out by hand | two formulas |
| All its files | no way to finish them | five, 3,000 characters |
| The rotor rolling in its case | reported STALLED at 204 degrees, though it fits | turns; checked for running into its case at 45 moments |
| Working it out | | 4 seconds: drawn in 0.4, reviewed in 0.1, three seconds of running in 3.6 |
| What it says | | 61 kW at 6,100 rpm from 654 cc, 41% of its heat (nothing leaks unless told to; a real one of that size gives about 60 kW) |

It is `design_get {example: "rotary"}`, there to show how a new kind of machine is written.

## Blind spots found, and what closes them

| Blind spot | Now |
|---|---|
| Gas pushed only pistons on a slider | `chambers` in a scene: any space whose volume follows the joints, a gas or a liquid in it, openings, fire, walls. The push on every joint is the pressure times how the volume grows with it, so no shape is special |
| No oil or water under pressure | the same, with a liquid: rams, pumps, brakes. All of them solved together, since oil hardly gives |
| No thrust, lift, drag, magnet or kick in a scene | `forces`: a push on a part or an effort on a joint, as a formula of time, joints, parts and chambers |
| 36 sums, each for one question, one way round | 189 laws (555 equations): any name in one can be the unknown, and several are solved at once (`work_out`) |
| Nothing for flight, orbits, floating, sound, vibration, optics, clocks, plates and shells, shocks, wear, making | laws for each, in `calc/laws/` |
| Units checked in some places | in all of them: a sum whose two sides are not the same kind of thing is refused and says which |
| Sums used where they do not hold, and nobody told | each law has its limits; past them the answer comes with OUTSIDE and why. Figures that contradict each other: DISAGREES |
| How sure is it | "90 mm ± 0.1 mm" is carried through to the answers; `matters` says what an answer hangs on |
| Anything that changes with time (a climb, warming up, a swing) | `over_time`, stiff or not, with what to stop at |
| Picking a size by trying ten | `best`: the lightest, smallest or strongest that keeps every condition, whole numbers and materials included; `table` over sizes |
| Air at a height, gases, liquids, other planets, magnets, fuels, screw threads looked up by hand | in `physics/nature.ts`, by name and temperature |
| Curves only as points | any outline, hole, path or section as `{x, y, t}`; `strip`, `loft` (with wing sections), and `fitted`, a part that clears another through its whole motion |
| Watch-sized parts lost their shape to rounding, metre-sized rounds were many-sided | sizes and facets go by how big the part is; gears have a clock form; bolts any metric thread from M0.3 to M200 |
| A part on a joint that also touches its holder jammed | parts tied by joints no longer push each other by touching; their true shapes are still checked for running into each other |
| Light things on stiff springs or oil shook apart, or needed tiny steps | what is too light for the step is held as heavy as the step can follow, and the step itself can be set |
| Not knowing where to start | `design_calculate {what: "guide"}`: 14 ways in, by what a machine has to do, never by its name |

Speed: a sum takes milliseconds. A design made again keeps what did not change, and a shape is only cut up for touching when something
can touch it.

## Checked against

About 90 sums with a published answer in `tests/engineering-3d.test.ts` (textbook beams, columns, plates, gears, springs, bearings, orbits,
standard atmosphere, nozzle and shock tables, pipe flow, heat exchangers, motors and so on), each said where it is tested, and whole
machines in `tests/any-machine-3d.test.ts`: squeezed air against the gas law, the press against its ratio, the steam engine against
pressure times sweep, the balance against 2π√(I/k), the climb against Newton.

## Still open, by what it costs

1. **A real CAD kernel** (fillets, shells, STEP): unchanged, and its own decision (`intent/2026-12-31-cad-kernel.md`).
2. **Whether a model uses it well is not measured.** `npm run eval -- code` needs model keys. The tools' words were rewritten; how much sooner
   an agent gets there is known only from what it no longer has to do.
3. **Gas in a chamber is one even mix.** Seals leak only through an opening you give; different gases that meet are taken as the
   one that was there; steam does not turn to water; knock is worked out only by the four-stroke `engine`.
4. **A clock's escapement** does not lock and let go tooth by tooth: its kick is put in as a force. The balance's time is right, the
   train is driven.
5. **What bearings carry** from gas needs `faces` (where the chamber pushes); without them only the turning effort is right.
6. **A part keeps its weight** through a scene: a rocket's climb as its tanks empty is `over_time`, not a scene. Scenes last at most 120 s.
7. **Belts and chains** are a `ratio`, not things that move, and a thick soft part (a foam block, a tyre's wall) is stiff. Cloth, rope and drawn springs bend since 0.9.559 (`docs/MODULES.md`, Cloth, rope and springs). Liquids are pressure and weight, they do not slosh.
8. **Air flow round a shape** is by coefficients (wing sections, bluff bodies, speed of sound). No flow is computed over the drawn shape.
9. **The four-stroke example with cams and valves** still takes about 13 s to run: its cams, followers and valves truly touch.
10. **Electronics** now have boards, sensors, drivers and a program that runs with the machine. Simplified: a brushless motor is a plain one, a
   servo or stepper holds its place, radio is a delay and a loss; no electrical noise, no heat in a chip. The program for the real board was
   built against stand-ins for the board's own code, never on a board.
11. **The thinking is the model's.** The plan, the jobs, the mechanisms and the sums catch what is missing or does not add up, and say what would
   put it right; a good idea has still to come from whoever writes the design. Not measured with a small model.
12. **A hand and a person** push and hold; a person does not get up, walk or lean into a bend.

## What it is not for

General engineering for design and learning. Rocket work is ordinary published engineering: nozzles, thrust, tank walls, heat, climbs. There
are no propellant mixtures, explosives, weapons or guidance in it, and none are to be added. None of it is a reason to build or fly
something that carries people: that is certified by testing real ones.
