# Animation on the canvas: characters that walk, run and wave

Problem:
Nothing in Autora moves a character. A video wants somebody walking through it, a game wants a hero's walk cycle, and both meant leaving
for another program or asking a picture model for frames that do not match.

Outcome wanted (the person, 2027-01-02: "Canvas animation"; `docs/BACKLOG.md`, section 5: "put a character here and here and say make
him walk"):
1. An Animation piece on the canvas, under New > Media: a stage with a small cast drawn by Autora (a woman, a man, a child, a robot, a dog,
   a cat), or a picture of the person's own moved like a paper puppet.
2. What a character does is a list of moves with a time and, for a walk, a run or a jump, a place to go to. A walk takes as long as
   the distance asks, and a foot on the ground stays where it stands.
3. The person and Autora edit the same list: by hand on the stage and its timeline, or by asking.
4. It leaves as a see-through video for the Video editor, as pictures for a game's Sprite, or as one picture.

Who / what it touches: a new kind in `src/lib/panacea/kinds.ts` (`anim.ts` the work, `figures.ts` the drawing), `AnimView.tsx`, its menu, the
agent's `panacea_animate`, `panacea_export`, the handbook.

Constraints: the story, the look and the timing are the person's; Autora does what is asked and no more. Controls in the right-click menu;
the timeline is there while the piece is the one being worked on and goes with it. Nothing starts on its own. No new server program: the
container has no ffmpeg, so the page draws and writes the file.

Open questions:
- Other ways to a character (splitting a picture into limbs, 3D figures from the 3D tool) come after this one is used.
