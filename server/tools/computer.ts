/**
 * The person's desktop, through the relay: computer_screenshot, click, move, type, key and scroll.
 * Part of TOOL_HANDLERS in server/tools.ts, which spreads this list into the one map runTool looks up.
 */
import { relayAction } from "../desktop";
import { pictureFor, type ToolHandler } from "../tools";

export const computerHandlers: [string[], ToolHandler][] = [
  // ------------------------------------------------------- computer --
  [["computer_screenshot"], async (_spec, _args, ctx) => {
    ctx.watchDesktop();
    const result = await relayAction("screenshot");
    if (!result.ok) return { ok: false, summary: result.error ?? "The screenshot failed." };
    const image = String(result.data?.image ?? "");
    if (!image) return { ok: false, summary: "The relay sent back no picture." };
    const buffer = Buffer.from(image, "base64");
    const blob = ctx.putBlob(buffer, "image/jpeg");
    const w = Number(result.data?.w) || null;
    const h = Number(result.data?.h) || null;
    ctx.showScreen("desktop", blob, w && h ? { w, h } : undefined);
    const picture = pictureFor(buffer, "image/jpeg");
    return {
      ok: true,
      summary: [
        "The desktop is now shown in the conversation for the person to see,",
        "and the picture is in this result for you to look at.",
        w && h
          ? `Its screen is ${w}×${h} pixels; click and move coordinates are in that` +
            " space, measured from the top-left."
          : "",
        picture ? "" : "It is too large to hand back as a picture; it is on the person's screen.",
      ].filter(Boolean).join(" "),
      preview: w && h ? `${w}×${h}` : "desktop",
      ...(picture ? { images: [picture] } : {}),
    };
  }],
  [["computer_click"], async (_spec, args, ctx) => {
    ctx.watchDesktop();
    const result = await relayAction(
      args.double ? "double_click" : args.button === "right" ? "right_click" : "click",
      { x: Number(args.x), y: Number(args.y), button: args.button ?? "left" },
    );
    return result.ok
      ? { ok: true, summary: `Clicked at ${args.x},${args.y}.`, preview: `${args.x},${args.y}` }
      : { ok: false, summary: result.error ?? "The click failed." };
  }],
  [["computer_move"], async (_spec, args, ctx) => {
    ctx.watchDesktop();
    const result = await relayAction("move", { x: Number(args.x), y: Number(args.y) });
    return result.ok
      ? { ok: true, summary: `Pointer moved to ${args.x},${args.y}.`,
          preview: `${args.x},${args.y}` }
      : { ok: false, summary: result.error ?? "The move failed." };
  }],
  [["computer_type"], async (_spec, args, ctx) => {
    ctx.watchDesktop();
    const text = String(args.text ?? "");
    const result = await relayAction("type", { text });
    return result.ok
      ? { ok: true, summary: `Typed ${text.length} characters.`,
          preview: text.length > 24 ? `${text.slice(0, 24)}…` : text }
      : { ok: false, summary: result.error ?? "Typing failed." };
  }],
  [["computer_key"], async (_spec, args, ctx) => {
    ctx.watchDesktop();
    const keys = (Array.isArray(args.keys) ? args.keys : [args.keys])
      .filter(Boolean)
      .map(String);
    if (keys.length === 0) return { ok: false, summary: "No keys were given." };
    const result = await relayAction("key", { keys });
    return result.ok
      ? { ok: true, summary: `Pressed ${keys.join(", then ")}.`,
          preview: keys.join(" ") }
      : { ok: false, summary: result.error ?? "The keystroke failed." };
  }],
  [["computer_scroll"], async (_spec, args, ctx) => {
    ctx.watchDesktop();
    const result = await relayAction("scroll", { dy: Number(args.dy ?? -400) });
    return result.ok
      ? { ok: true, summary: `Scrolled by ${args.dy}.`, preview: String(args.dy) }
      : { ok: false, summary: result.error ?? "The scroll failed." };
  }],
];
