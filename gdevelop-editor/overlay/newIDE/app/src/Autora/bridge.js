// @flow
/**
 * The editor's wire to Autora's window around it (src/components/GameWindow.tsx), by postMessage:
 *
 *   editor -> window   {ready}            a game is open in the editor
 *   window -> editor   {reload}           the agent changed the game on the server: take it, with what was done here meanwhile, and a game
 *                                         being played starts again with it ({quiet}: a setting it has been told already)
 *   window -> editor   {live}             a setting changed in the piece's menu, for the game being played (BrowserPreviewWindow.js)
 *   editor -> window   {overtaken}        both changed the same thing, and the other's stands
 *   editor -> window   {kept}             a change was saved
 *   window -> editor   {theme}            Autora's colours changed: start again with them
 *   window -> editor   {save}             the person pressed Save: save now, then {saved}
 *   window -> editor   {run}               an entry of the piece's menu was picked, and the editor says what its entries say (rail.js)
 *
 * and, on its own, the saving: the person never has to press Save. A change is saved a moment after
 * it is made, to the same place the agent's tools work on.
 *
 * MainFrame hands the editor's hands over as window.__autoraEditor (patches.mjs): open a game,
 * save it, and whether there are changes not saved yet.
 */
import './caret'; // src/frames/caret.js, copied here by scripts/prepare-gdevelop-editor.mjs.
import { together } from './together'; // src/lib/together.ts, made JavaScript there.
import { AUTORA_STORAGE_NAME, readGame, writeGame } from '../ProjectsStorage/AutoraStorageProvider';
import { serializeToJSObject, unserializeFromJSObject } from '../Utils/Serializer';
import { getAutoraSession, tellAutora, isInAutora } from './session';
import { playAsChanged, startAutoraRail } from './rail';
import { isPlaying, tellGame } from '../ExportAndShare/BrowserExporters/BrowserPreview/BrowserPreviewWindow';

/** How long the person must have been still before what they did is saved. */
const QUIET_MS = 1200;
const CHECK_EVERY_MS = 400;
/** The hands: when they last did something, and whether they are holding something now. A game is not opened again under them. */
let lastTouch = 0;
let holding = false;
const HANDS_MS = 700;
const LONGEST_WAIT_MS = 6000;

type Editor = {
  open: (any, any) => Promise<void>,
  save: () => Promise<any>,
  hasUnsavedChanges: boolean,
  project: any,
  saving: boolean,
};

const editor = (): ?Editor => (window: any).__autoraEditor;

/** The game as the editor would save it, as text: to tell whether it has changed. */
const snapshot = (project: any): string =>
  JSON.stringify(serializeToJSObject(project));

let started = false;
let reloading = false;
/** The game as it was last opened or saved. */
let baseline: ?string = null;

const wait = (ms: number) => new Promise(done => setTimeout(done, ms));

/** A game as Autora keeps it, written as this editor writes one: it fills in what is left out, and only then can two be compared. */
const asWrittenHere = (game: any): any => {
  const gd: libGDevelop = global.gd;
  const project = gd.ProjectHelper.createNewGDJSProject();
  try {
    unserializeFromJSObject(project, game);
    return serializeToJSObject(project);
  } finally {
    project.delete();
  }
};

/** What was done here and is not saved yet, put together with the game as it is there now, and saved. */
const saveBoth = async (began: string, mine: string): Promise<void> => {
  const theirs = await readGame();
  const both = together(JSON.parse(began), JSON.parse(mine), asWrittenHere(theirs.project));
  if ((await writeGame(both.doc, theirs.rev)) === null) return saveBoth(began, mine);
  // Where the view stood, and in which folder an object is listed (the editor lists one it finds nowhere), are nobody's work to have lost.
  if (both.lost.some(at => !/uiSettings|FolderStructure/.test(at))) tellAutora({ overtaken: true });
};

let askedAgain = false;
/** The game has moved on elsewhere: opened again as it is there, once the hands are still, and with what was done here meanwhile. */
const reload = async () => {
  if (reloading) {
    askedAgain = true;
    return;
  }
  if (!editor()) return;
  reloading = true;
  try {
    do {
      askedAgain = false;
      for (const from = Date.now(); (holding || Date.now() - lastTouch < HANDS_MS) && Date.now() - from < LONGEST_WAIT_MS; ) await wait(100);
      for (;;) {
        const e = editor();
        const mine = e && e.project && baseline ? snapshot(e.project) : null;
        if (!mine || !baseline || mine === baseline) break;
        await saveBoth(baseline, mine);
        baseline = mine;
      }
      const e = editor();
      if (!e) return;
      await e.open(
        {
          fileMetadata: { fileIdentifier: getAutoraSession() },
          storageProviderName: AUTORA_STORAGE_NAME,
        },
        { ignoreUnsavedChanges: true, ignoreAutoSave: true }
      );
      // The editor hands over the game it opened with its next drawing.
      await wait(0);
      const now = editor();
      baseline = now && now.project ? snapshot(now.project) : null;
    } while (askedAgain);
  } finally {
    reloading = false;
  }
};

export const startAutoraBridge = () => {
  if (started || !isInAutora()) return;
  started = true;
  // The piece's menu drives the editor from here (rail.js).
  startAutoraRail();

  /*
   * When to save. GDevelop says "there are unsaved changes" for most of what a person does but not
   * for all of it (renaming an object, for one, is not counted), and a game must never lose what was
   * done. So: after anything the hands do (a click, a key, a drag, a field), and once they have been
   * still for a moment, the game is compared with what was last saved, and saved if it differs.
   */
  let announced = false;
  let touched = false;
  let busy = false;
  const touch = () => {
    touched = true;
    lastTouch = Date.now();
  };
  for (const type of ['pointerup', 'keyup', 'input', 'change', 'paste', 'cut', 'drop']) {
    window.addEventListener(type, touch, true);
  }
  window.addEventListener('pointerdown', () => { holding = true; }, true);
  for (const type of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(type, () => { holding = false; }, true);

  setInterval(async () => {
    const e = editor();
    if (!e || !e.project || busy || reloading) return;
    if (!announced) {
      announced = true;
      baseline = snapshot(e.project);
      tellAutora({ ready: true });
      return;
    }
    if (!(touched || e.hasUnsavedChanges) || e.saving) return;
    if (Date.now() - lastTouch < QUIET_MS) return;
    busy = true;
    touched = false;
    try {
      const now = snapshot(e.project);
      if (now === baseline && !e.hasUnsavedChanges) return;
      const saved = await e.save();
      if (saved) {
        baseline = now;
        tellAutora({ kept: true });
      }
    } catch (err) {
      tellAutora({ problem: String((err && err.message) || err) });
    } finally {
      busy = false;
    }
  }, CHECK_EVERY_MS);

  const takeIn = (quiet: boolean) => {
    reload().then(
      () => { if (!quiet && isPlaying()) playAsChanged(); },
      err => tellAutora({ problem: String((err && err.message) || err) })
    );
  };
  window.addEventListener('autora-game-conflict', () => takeIn(true));

  window.addEventListener('message', event => {
    if (event.source !== window.parent || event.origin !== window.location.origin) return;
    const msg = event.data;
    if (!msg || typeof msg !== 'object' || !msg.autoraGameCmd) return;
    if (msg.autoraGameCmd === 'reload') takeIn(msg.quiet === true);
    else if (msg.autoraGameCmd === 'live' && msg.what && typeof msg.what === 'object') tellGame(msg.what);
    else if (msg.autoraGameCmd === 'save') {
      // The window's Save: what is here now, saved now, then said so.
      const e = editor();
      const said = () => tellAutora({ saved: true });
      if (e && e.project && !e.saving && snapshot(e.project) !== baseline) {
        const now = snapshot(e.project);
        e.save().then((ok) => { if (ok) baseline = now; said(); }, said);
      } else said();
    }
    else if (msg.autoraGameCmd === 'theme' && typeof msg.query === 'string') {
      const e = editor();
      const go = () => window.location.replace(`${window.location.pathname}?${msg.query}`);
      if (e && e.project && snapshot(e.project) !== baseline) e.save().then(go, go);
      else go();
    }
  });
};
