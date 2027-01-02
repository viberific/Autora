# 3D: soft things, scenes to watch, and making it

Problem:
Autora 3D took everything as stiff, played only a design's first scene with no way to see a speed or a pressure, and stopped at the
screen: nobody was told what to cut, from what, or in which order it goes together.

Outcome wanted (the person, 2027-01-02: "more for 3d"; steps 4 and 6 of `2026-12-25-3d-builds.md`):
1. Cloth drapes, rope hangs and swings, a flag flies, a drawn spring closes up, all in Try it and in the agent's own tries. Built, 0.9.559.
2. The person picks which scene plays and can follow one joint or chamber on a graph. Built, 0.9.559.
3. A cut list, cut files for everything flat (SVG, DXF) and the steps in order. Built, 0.9.559.
4. Belts and chains that run, a scene's cameras and sound. Open.

Who / what it touches: `autora-3d/src/physics/`, `project/live.ts`, `project/making.ts`, the 3D menu, `cad_physics_*`, `cad_design_run`, `cad_export`.

Constraints: controls in the right-click menu only, nothing on its own (S-P3, S-P4). Material, joinery and looks stay the person's: the list
says what the shapes are, never changes them. Estimates, never a promise that something is safe.

Open questions:
- Should grain direction keep a wooden part from being turned on its sheet? Parts lie with their longer side along the sheet now.
