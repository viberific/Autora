# A real CAD engine under Machine

**Problem.** Autora 3D's Machine side should be a proper CAD program. Its solids are triangle meshes: they join, cut and weigh right, but they cannot round the edge where two
joined shapes meet, hollow a part to a wall, cut a real thread, sweep a profile along a path, or read and write STEP, which is what every machine shop asks for.

**Outcome wanted.** In this order, each worth having by itself:

1. OpenCascade (about 10 MB, loaded only when such a tool is first used) for those five. Proved first on one part: a bracket with rounded joins, saved as STEP and opened in another CAD program.
2. Sketches held by sizes and rules (parallel, tangent, equal), and the steps of a part kept so that an early one can be changed.
3. Drawings with sizes and tolerances, and standard bolts, bearings and rings to pick.

**Who, and what it touches.** The person designing a part, and the agent doing it for them. `autora-3d/src/utils/manifoldBoolean.ts`, `core/`, `autora/piece.ts` (Machine only), export and import, the `cad_*` tools.

**Constraints.** It must stay light with no graphics card (an Intel N95): nothing is loaded until it is needed. Form, the organic side, stays as it is. The licence is LGPL: it is loaded as its own file.
Settings only in the right-click menu. No show for its own sake: flames, sparks and moving liquids were tried and dropped.

**Open questions.** Are old parts turned into exact ones when first edited, or kept as meshes? How long does the first use take to load on the N95?
