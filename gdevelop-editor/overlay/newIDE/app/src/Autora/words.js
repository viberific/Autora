/**
 * The game editor's words, in Autora's. What the engine calls events, events sheets and external events are the game's rules, as
 * the piece's menu, Autora itself and the search all call them; an external layout is one several scenes share. A line said its
 * own way is in SAID; the rest go through `rules()`.
 *
 * Only what the engine says changes. What the person wrote (a scene called "Big event") is put into a line after its words are
 * changed, so it stays as written; and an extension's own events (a peer's, an analytics service's) are not rules, so are left.
 */

const SAID = {
  'Events define the rules of a game.': 'Rules say what happens in the game, and when.',
  'External events': 'Shared rules',
  'Start by adding new external events.': 'Rules that several scenes use.',
  'Start by adding a new external layout.': 'Things placed once, for several scenes.',
  'Start by adding a new extension.': 'Ready-made abilities and tools.',
  'Start by adding a new gameplay test.': 'Rules that play the game and check it.',
  Resources: 'Pictures & sounds',
  'Resources are automatically added to your project whenever you add an image, a font or a video to an object or when you choose an audio file in events. Choose a resource to display its properties.':
    'Pick a file to see what it is.',
  'Search in project': 'Search this game',
  'Read the doc': 'Read the guide',
};

/** The engine's core says these itself, in no table of messages. */
const OF_THE_CORE = /\b(sub-events?|this event|(the|an) event for|repeat the event|events already|for each event|end of the events|previous events|picked in the event|standard event|event group|containing events|into events|events editor|external events|external layouts?)\b/i;

const asIn = (was, is) => (was[0] === was[0].toUpperCase() ? is[0].toUpperCase() + is.slice(1) : is);

export const rules = text => text
  .replace(/\bexternal events\b/gi, was => asIn(was, 'shared rules'))
  .replace(/\ban external layout\b/gi, was => asIn(was, 'a shared layout'))
  .replace(/\bexternal layout/gi, was => asIn(was, 'shared layout'))
  .replace(/\bthe (scene )?events from the events sheet\b/gi, was => asIn(was, 'the rules'))
  .replace(/\bsub[- ]events?\b/gi, was => asIn(was, /s$/i.test(was) ? 'sub-rules' : 'sub-rule'))
  .replace(/\bevents? sheets?\b/gi, was => asIn(was, 'rules'))
  .replace(/\ban event\b/gi, was => asIn(was, 'a rule'))
  .replace(/\bevents?\b/gi, was => asIn(was, /s$/i.test(was) ? 'rules' : 'rule'));

/** One message: a line, or a line made of pieces, some of them the person's own (Lingui compiles those to a function). */
const worded = message => {
  if (typeof message === 'string') return rules(message);
  if (typeof message !== 'function') return message;
  return ask => {
    const line = message((...of) => ({ theirs: ask(...of) }));
    const back = part => (typeof part === 'string' ? rules(part) : part && typeof part === 'object' && 'theirs' in part ? part.theirs : part);
    return Array.isArray(line) ? line.map(back) : back(line);
  };
};

/** The editor's table of messages, said in Autora's words. */
export const inAutorasWords = messages => {
  const said = {};
  for (const id of Object.keys(messages)) said[id] = id in SAID ? SAID[id] : worded(messages[id]);
  return said;
};

/** The same for what the core says: only where it speaks of the game's rules. */
export const coreInAutorasWords = translate =>
  translate && (text => { const said = translate(text); return OF_THE_CORE.test(said) ? rules(said) : said; });
