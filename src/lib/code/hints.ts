/**
 * What a line of the English means, for the card that shows when it is hovered: the idea behind its words ("If",
 * "Repeat", "the element #score") and what each value in it controls and how it is measured. Written by hand, so it is
 * instant, free and the same every time; "Explain this line" asks the model for the rest (CodePage).
 */
import { lineText, type Line, type Translation, type Value } from "./model";

interface Hint { term: string; text: string }

/** Ideas a line's words can carry, tried in order; the first few that match are shown. */
const IDEAS: [RegExp, string, string][] = [
  [/^Otherwise, if\b/, "Otherwise, if", "Checked only when the If above was not true. The steps under it happen when this one is."],
  [/^Otherwise\b/, "Otherwise", "What happens instead when the If above was not true."],
  [/^If it goes wrong|^If something goes wrong/, "If it goes wrong", "Runs only when a step in the Try above fails, so the app can carry on instead of stopping."],
  [/^If nothing went wrong/, "If nothing went wrong", "Runs only when every step in the Try above worked."],
  [/^If\b/, "If", "The steps under it happen only when this is true. When it is not, they are skipped."],
  [/^Try this/, "Try", "Attempts the steps under it. If one of them fails, the steps under “If it goes wrong” run instead of the app stopping."],
  [/^Repeat \S+ times|^Repeat N times/, "Repeat … times", "Does the steps under it again and again, that many times in a row, before moving on."],
  [/^Keep repeating forever/, "Repeat forever", "Does the steps under it again and again until something inside says to stop."],
  [/^Repeat while|^Keep repeating while/, "Repeat while", "Does the steps under it again and again, for as long as this stays true."],
  [/^For each|^For every|^Do this for each/, "For each", "Does the steps under it once for every item in a list, one item at a time."],
  [/^Stop repeating/, "Stop repeating", "Leaves the repeat it is in at once and carries on after it."],
  [/^Stop here/, "Stop here", "Ends these steps now; nothing after it in this part runs."],
  [/^When this file is run by itself/, "When run by itself", "These steps run when this file is started directly, not when another file borrows from it."],
  [/^When someone visits/, "When someone visits", "A web address this program answers. These steps run each time someone opens it."],
  [/^Every frame|^Every physics step|^Every time it is drawn/, "Every frame", "Runs many times a second, once per picture the game draws. Movement and checks usually live here."],
  [/^Every \S+/, "Every …", "Runs over and over on a timer, waiting the time given between each run."],
  [/^After \S+/, "After …", "Waits the time given, then runs the steps under it once."],
  [/^When it first appears|^When it starts|^When it joins the game|^What it does when it starts/, "When it starts", "Runs once, when this first appears or the page first loads."],
  [/^When\b/, "When", "These steps wait until this happens, and run each time it does."],
  [/^Set\b/, "Set", "Changes a value the program keeps, replacing what it was."],
  [/^Add\b/, "Add", "Increases a value the program keeps by this much."],
  [/^Take away\b/, "Take away", "Decreases a value the program keeps by this much."],
  [/^Multiply\b|^Divide\b/, "Multiply / divide", "Changes a value the program keeps by multiplying or dividing it."],
  [/^Remember\b/, "Remember", "Keeps a value under a name so later steps can use it."],
  [/^Gives back|^Give back/, "Gives back", "Hands this answer to whatever asked for these steps, and stops them there."],
  [/^Shows:|^Shows\b/, "Shows", "What this part draws on the screen."],
  [/Pop up a message/, "Pop up a message", "Shows a small box with a message that the person has to close before going on."],
  [/to the console|in the console/i, "The console", "A hidden notepad in the browser for developers. People using the app never see it."],
  [/^Fetch|asks? .* for /, "Fetch", "Asks another computer on the internet for something and waits for its answer."],
  [/saved in this browser|in the browser's storage|localStorage/i, "Saved in the browser", "Kept in this browser, so it is still there the next time the page is opened."],
  [/is the element|the element “/, "Element", "One thing on the page: a button, a picture, a box of text. The name after # is its id; after a dot, a class."],
  [/text content/i, "Text content", "The words shown inside that thing on the page."],
  [/Stop the browser doing its usual thing/, "Its usual thing", "Stops what the browser would normally do, such as following a link or sending a form, so these steps decide instead."],
  [/^Changes\b.*\b(animate|take|wait)/, "Animation", "When this style changes (on hover, say), it slides to the new look over this time instead of jumping."],
  [/^Everything marked/, "Marked", "A class: a name given to things on the page so they share a look. Every one marked with it gets these styles."],
  [/^Screens at most|^Screens at least|^On screens/i, "Screen size", "These styles apply only on screens of that size, so phones and computers can look different."],
  [/while the pointer is over|when the pointer is over/i, "Pointer over", "Applies while the mouse is over it (on a phone, while it is pressed)."],
];

/** What a value's label is about, by the words in it. */
const ABOUT: [RegExp, string][] = [
  [/space inside|padding/i, "Room between the edge of the thing and what is inside it."],
  [/space around|margin/i, "Empty room outside the thing, pushing other things away."],
  [/corner|radius/i, "How curved the corners are. 0 is square; half the height makes a pill."],
  [/speeds up and slows down|easing|timing/i, "How the change moves: at a steady pace, or starting and ending slow."],
  [/blur/i, "How soft the edge is. 0 is sharp; more is softer and wider."],
  [/shadow/i, "Where the shadow falls and how it looks."],
  [/opacity|see-through/i, "How solid it is: 1 is fully solid, 0 is invisible."],
  [/\bspeed\b|velocity/i, "How fast it moves. Bigger is faster."],
  [/gravity/i, "How strongly things are pulled down. Bigger falls faster."],
  [/how long|duration|lasts|takes/i, "How long it takes. Smaller is quicker."],
  [/wait|delay/i, "How long it waits first."],
  [/width|wide/i, "How wide it is."],
  [/height|tall/i, "How tall it is."],
  [/size|font/i, "How big it is."],
  [/turn|rotat/i, "How far it is turned. 360 is a full turn."],
  [/scale|zoom|bigger/i, "How much bigger or smaller it is drawn. 1 is its own size."],
  [/lives|score|points|count/i, "A number the program keeps track of."],
  [/port/i, "Which numbered door on the computer the program listens at."],
];

const UNITS: Record<string, string> = {
  px: "Pixels: dots on the screen. Normal text is about 16 pixels tall.",
  "%": "Percent of the space it sits in.",
  vh: "Percent of the screen's height.",
  vw: "Percent of the screen's width.",
  rem: "Times the page's normal text size (usually 16 pixels).",
  em: "Times the size of this thing's own text.",
  s: "Seconds.",
  ms: "Milliseconds: thousandths of a second. 1000 is one second.",
  deg: "Degrees. 360 is a full turn.",
  fr: "A share of the room left over, split between the parts.",
};

const KIND_WORD: Record<Value["kind"], string> = { number: "The number", colour: "The colour", text: "The words", bool: "The switch", choice: "The choice" };

function valueHint(v: Value): Hint {
  const about = ABOUT.find(([re]) => re.test(v.label))?.[1];
  const bits: string[] = [];
  if (about) bits.push(about);
  // The code's own name for it, so the person learns the words they will meet elsewhere.
  // A label that is already a phrase ("how long the change takes") is not a name the code uses, so it is not offered as one.
  if (v.label && !/\b(how|it|its|the|what|when|where|which|times|point in)\b/i.test(v.label)) bits.push(`In the code it is called “${v.label}”.`);
  switch (v.kind) {
    case "number": {
      const u = v.unit ? UNITS[v.unit] : v.bare ? UNITS[v.bare] : undefined;
      if (u) bits.push(u);
      break;
    }
    case "colour": if (!about) bits.push("A colour."); break;
    case "bool": bits.push("A yes-or-no setting."); break;
    case "choice": if (!about) bits.push("One of a few set options."); break;
    case "text": bits.push(v.secret ? "Looks like a password or key: hidden, and never sent to the AI." : "Words used exactly as written."); break;
  }
  return { term: KIND_WORD[v.kind], text: bits.join(" ") };
}

/** The card for one line: its ideas first, then its values, at most six in all. */
export function hintsFor(t: Translation, line: Line): Hint[] {
  const words = lineText(t, line.parts);
  const out: Hint[] = [];
  const seen = new Set<string>();
  for (const [re, term, text] of IDEAS) {
    if (out.length >= 2) break;
    if (re.test(words) && !seen.has(term)) {
      seen.add(term);
      out.push({ term, text });
    }
  }
  const values = line.parts.flatMap((p) => (typeof p !== "string" && "v" in p && t.values[p.v] ? [t.values[p.v]] : []));
  for (const v of values) {
    if (out.length >= 6) break;
    const h = valueHint(v);
    // Two numbers on one line are told apart by what they are.
    const many = values.filter((x) => x.kind === v.kind).length > 1;
    out.push(many && v.label ? { term: `${h.term}: ${v.label}`, text: h.text } : h);
  }
  if (line.parts.some((p) => typeof p !== "string" && "code" in p) && out.length < 6) {
    out.push({ term: "Grey code", text: "A bit with no plainer reading. “Explain this line” says what it does." });
  }
  return out;
}
