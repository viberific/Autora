/** Whether a game can be played by the person it is for: controlled, seen, and tuned. Nothing here is a mistake the engine would complain of. */
import { FEEL_VARIABLE } from "./game-rules";

type Json = any;
const asArray = (v: unknown): Json[] => (Array.isArray(v) ? v : []);

/** Behaviors the engine moves with the arrows by itself (each can be told not to), and objects that are made to be touched. */
const SELF_STEERED = /^(PlatformBehavior::PlatformerObjectBehavior|TopDownMovementBehavior::TopDownMovementBehavior|Physics3D::PhysicsCharacter3D|Physics3D::PhysicsCar3D)$/;
const TOUCHED = /^(DraggableBehavior::Draggable)$|Button|Joystick|TextInput/;
/** An instruction or a line of code that reads the keys, the pointer or a gamepad. */
const LISTENS = /Key(FromText)?(Just)?(Pressed|Released)|AnyKey|MouseButton|SourisSurObjet|CursorX|CursorY|MouseX|MouseY|Touch|Gamepad|isKeyPressed|wasKey|getInputManager|addEventListener/;

/** What would make the game a poor one to play though nothing in it is wrong: said by game_check, before the agent calls it ready. */
export function playability(project: Json): string[] {
  const found: string[] = [];
  const own = new Set(asArray(project.eventsFunctionsExtensions).map((e: Json) => String(e?.name)));
  const shared = asArray(project.objects);
  const answers = (o: Json) => TOUCHED.test(String(o?.type)) || asArray(o?.behaviors).some((b: Json) => (SELF_STEERED.test(String(b?.type)) && b.ignoreDefaultControls !== true) || TOUCHED.test(String(b?.type)) || own.has(String(b?.type).split("::")[0]!));
  const everything = JSON.stringify([asArray(project.layouts).map((l: Json) => l?.events), project.externalEvents, project.eventsFunctionsExtensions]);
  const anything = asArray(project.layouts).some((l: Json) => asArray(l?.instances).length || asArray(l?.events).length);
  if (anything && !LISTENS.test(everything) && ![...shared, ...asArray(project.layouts).flatMap((l: Json) => asArray(l?.objects))].some(answers)) {
    found.push("Nothing in the game answers the person: no rule reads a key, the mouse or a touch, and no object moves by itself with the arrows. Unless it is only to be watched, give the player controls (game_catalog \"key pressed\", a Platformer or Top-down behavior, or game_template player-3d).");
  }
  for (const layout of asArray(project.layouts)) {
    const solid = new Set([...shared, ...asArray(layout?.objects)].filter((o: Json) => String(o?.type).startsWith("Scene3D::")).map((o: Json) => o.name));
    if (!asArray(layout?.instances).some((i: Json) => solid.has(i?.name))) continue;
    const rules = JSON.stringify(layout.events ?? []);
    if (!asArray(layout.layers).some((l: Json) => asArray(l?.effects).some((e: Json) => /Light$/.test(String(e?.effectType)))) && !/THREE\.\w*Light|::\w*Light/.test(rules)) {
      found.push(`The 3D scene "${layout.name}" has no light, so lit things in it are black: give its base layer the effects Scene3D::HemisphereLight and Scene3D::DirectionalLight (isCastingShadow for shadows).`);
    }
    if (!/Scene3D::(SetCamera|TurnCamera|Camera)|scene3d\.camera|getThreeCamera/.test(rules) && !/Scene3D::(SetCamera|TurnCamera)|scene3d\.camera|ThirdPerson|FirstPerson/.test(everything)) {
      found.push(`Nothing places the camera in the 3D scene "${layout.name}", so it is seen flat from above: copy game_template player-3d (a camera behind the player) or camera-3d.`);
    }
  }
  const code = asArray(project.layouts).some((l: Json) => /"inlineCode":"(?:[^"\\]|\\.){600,}/.test(JSON.stringify(l?.events ?? [])));
  const has = (name: string) => [project, ...asArray(project.layouts)].some((h: Json) => asArray(h?.variables).some((v: Json) => v?.name === name && v.type === "structure" && asArray(v.children).length));
  if (code && !has(FEEL_VARIABLE.name)) {
    found.push("The game has rules in JavaScript but no Feel variable, so the person cannot change how it plays without reading code: keep the speeds, jump, gravity and camera distance in it (game_template feel) and read them from there every frame. They then have them as sliders in the menu, while they play.");
  }
  return found;
}
