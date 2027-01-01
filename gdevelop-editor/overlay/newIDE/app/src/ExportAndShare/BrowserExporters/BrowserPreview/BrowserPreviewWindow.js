// @flow
import { displayBlackLoadingScreenOrThrow } from '../../../Utils/BrowserExternalWindowUtils';
import { tellAutora } from '../../../Autora/session';

let nextPreviewWindowId = 0;

/** The id of the box a game plays in, inside the editor's page (see Autora/autora.css). */
export const PLAY_ID = 'autora-play';

export const isPlaying = (): boolean => !!document.getElementById(PLAY_ID);

/** The frame the game plays in, while it does. */
const playFrame = (): ?HTMLIFrameElement => {
  const box = document.getElementById(PLAY_ID);
  return box ? (box.querySelector('iframe'): any) : null;
};

/** Whether the person is in the editor, and not writing in the chat: this page's frame is where the keys are on Autora's page. */
const personIsHere = (): boolean => {
  const here: any = window.frameElement;
  return !here || here.ownerDocument.activeElement === here;
};
/** Put the game away: the box goes, and the window it was in is `closed`, which the editor already handles. */
export const stopPlaying = () => {
  const box = document.getElementById(PLAY_ID);
  if (box) {
    box.remove();
    // The keys went with the game's frame: the scene has them now.
    if (personIsHere()) window.focus();
  }
  tellAutora({ playing: false });
};

/* One of the editor's own dialogs is up (it shows one while it makes the game): it holds the keys, and takes them back from anything else. */
const dialogUp = (): boolean =>
  Array.from(document.querySelectorAll('.MuiDialog-root')).some(
    (el: any) => el.getAttribute('aria-hidden') !== 'true' && getComputedStyle(el).visibility !== 'hidden'
  );
let giving = null;
/**
 * The keys are the game's while one plays, as soon as no dialog holds them. A page can have let go of them without its frame being any
 * less the active element (its dialog went, a menu beside it was pressed), and focus() on that does nothing: the window takes them
 * first, then the game.
 */
export const giveKeysToGame = (tries?: number = 50) => {
  clearTimeout(giving);
  const frame = playFrame();
  if (!frame || !personIsHere()) return;
  if (dialogUp()) {
    if (tries > 0) giving = setTimeout(() => giveKeysToGame(tries - 1), 100);
    return;
  }
  if (document.activeElement === frame && document.hasFocus()) return;
  window.focus();
  if (document.activeElement === frame) frame.blur();
  frame.focus();
};

export const playFullScreen = () => {
  const frame = playFrame();
  if (frame && frame.requestFullscreen) frame.requestFullscreen().then(() => frame.focus(), () => {});
};

/** A setting changed while the game plays is changed in it as well (GDJS/Runtime/autora-play.js). The game has no origin to name. */
export const tellGame = (message: { [string]: any }) => {
  const frame = playFrame();
  if (frame && frame.contentWindow) frame.contentWindow.postMessage(message, '*');
};

/* What the game says (autora-play.js) goes on to Autora's window, which draws the menu and Stop. It is code from anywhere, so only
   these few things are taken from it, each made what it should be. */
window.addEventListener('message', (event: any) => {
  const frame = playFrame();
  const said = event.data && event.data.autoraPlay;
  if (!frame || event.source !== frame.contentWindow || !said || typeof said !== 'object') return;
  if (said.stop) stopPlaying();
  else if (said.menu) tellAutora({ menu: { x: Math.round(Number(said.menu.x) || 0), y: Math.round(Number(said.menu.y) || 0) } });
  else if (typeof said.near === 'boolean') tellAutora({ near: said.near });
  else if (Array.isArray(said.keys)) {
    tellAutora({
      keys: said.keys.slice(0, 40).map(k => ({ key: String(k && k.key).slice(0, 20), says: String(k && k.says).slice(0, 20) })),
    });
  }
});
// The window gives the editor the keys as its menu closes: a game that plays has them.
window.addEventListener('focus', (event: any) => {
  if (event.target === window) setTimeout(() => giveKeysToGame(), 0);
});

/**
 * Where a preview plays. GDevelop opens a pop-up window for it; Autora plays the game in the window
 * the person is already in: a box over the scene with the game in it and nothing else (S-W1), so
 * building and play-testing are one place and nothing is blocked as a pop-up. Stop, Restart and Full
 * screen are in the piece's menu, and a Stop that shows when it is reached for is drawn by Autora's
 * window (src/components/GameWindow.tsx).
 *
 * The box holds an iframe, and the iframe's window is what the preview launcher gets back: it sets that
 * window's location to the game, focuses it, and watches whether it is `closed`, all of which an
 * iframe's window answers. The game itself is served by Autora in a sandbox of its own (no origin), so
 * it cannot reach the editor or Autora's API.
 *
 * This is called right after a click, as the pop-up was, and returns at once; the launcher fills it in.
 */
export const immediatelyOpenNewPreviewWindow = (
  project: gdProject
): WindowProxy => {
  stopPlaying();

  const box = document.createElement('div');
  box.id = PLAY_ID;
  box.className = 'autora-play';
  box.setAttribute('role', 'region');
  box.setAttribute('aria-label', 'Playing your game');

  const frame = document.createElement('iframe');
  frame.className = 'autora-play-frame';
  frame.name = 'GDevelopPreview' + nextPreviewWindowId++;
  frame.title = 'Your game';
  frame.setAttribute('allow', 'fullscreen; autoplay; gamepad');
  frame.setAttribute('allowfullscreen', '');
  box.append(frame);
  document.body.appendChild(box);

  const previewWindow = frame.contentWindow;
  if (!previewWindow) {
    box.remove();
    throw new Error("Can't show the game: the play box could not be made.");
  }
  displayBlackLoadingScreenOrThrow(previewWindow);
  // Keys go to the game as soon as it is there, and again when it is clicked.
  frame.addEventListener('load', () => giveKeysToGame());
  tellAutora({ playing: true });

  return previewWindow;
};
