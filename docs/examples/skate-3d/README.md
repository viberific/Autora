# Skate park

A 3D skateboarding game for Autora Games, made the way the agent makes one: the engine's own shapes, four JavaScript rules, no pictures or sounds to fetch.
`tests/ui-game-play.test.ts` plays it.

    node docs/examples/skate-3d/park.mjs skate-park.json

Then, in Games: File, Open a file…, `skate-park.json`, and Play.

| Key | On the ground | In the air |
| --- | --- | --- |
| Up / W | push | 360 flip, held with X |
| Left, Right / A, D | steer | spin |
| Down / S | brake | heelflip, held with X |
| Space | hold, let go: ollie | |
| X | kickflip | flip |
| C | pop shuvit | shuvit |
| Z | | grab, for as long as it is held |
| R | start again | |

Rails and ledges are ground by landing on them. Two minutes, five letters, and a line of tricks is worth its points times how many there were.

- `park.mjs` lays out the park, the light and the words, and writes the project. Every ramp is an ordinary 3D box: move them, turn them, add more.
  Any box is solid; one with Rail or Ledge in its name can be ground.
- `park.js` reads the boxes as the scene begins. `ride.js` is how it rides, `rider.js` the figure and the camera, `score.js` the words and the sound.
- How it feels is the `Feel` variable, which is the menu's Feel: eight speeds and forces and the camera's distance, changed while it plays.
