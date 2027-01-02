// @flow
/**
 * The editor's half of the Games piece's menu (src/components/GameWindow.tsx; docs/PANACEA-SPEC.md).
 *
 * The menu is drawn by Autora's window, the same right-click menu every piece has, and this is what it
 * drives: each entry is one thing the editor's own toolbar, tabs and menus did, run with the editor's own
 * members (the scene editor's methods, MainFrame's openLayout and the rest, handed over as
 * window.__autoraEditor.rail by patches.mjs). The editor's old toolbar and tab strip are hidden, not
 * removed (autora.css), so nothing the editor could do is lost.
 *
 *   window -> editor   {autoraGameCmd: 'run', id}    an entry was picked (ids are in `run` below)
 *   editor -> window   {autoraGame: true, rail}      what the entries should say now (see `stateOf`)
 *                      {autoraGame: true, playing}   a game started or stopped playing in the window
 *                      {autoraGame: true, near | keys}   what the game being played says (BrowserPreviewWindow.js)
 *                      {autoraGame: true, menu: {x, y}}  a right-click on the scene, or the menu key: open the menu there
 *
 * The state is read from the editor every few hundred milliseconds and sent only when it changed.
 */
import { canRedo, canUndo } from '../Utils/History';
import newNameGenerator from '../Utils/NewNameGenerator';
import { addDefaultLightToAllLayers } from '../ProjectCreation/CreateProject';
import {
  isPlaying,
  playFullScreen,
  stopPlaying,
} from '../ExportAndShare/BrowserExporters/BrowserPreview/BrowserPreviewWindow';
import { tellAutora } from './session';

type Hands = {
  openLayout: (string, any) => void,
  toggleProjectManager: () => void,
  projectManagerOpen: boolean,
  openResources: () => void,
  openShareDialog: () => void,
  launchNewPreview: () => Promise<void>,
  onSceneAdded: () => void,
  itemModified: () => void,
  openGlobalSearch: () => void,
  openPreferences: () => void,
  activeTab: () => any,
};

const editor = (): any => (window: any).__autoraEditor;
const hands = (): ?Hands => {
  const e = editor();
  return e && e.rail ? e.rail : null;
};

const PANELS = {
  objects: 'objects-list',
  properties: 'properties',
  layers: 'layers-list',
  instances: 'instances-list',
  groups: 'object-groups-list',
};

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

/** The scene editor of a tab, when the tab is one. */
const sceneEditorOf = (tab: any): any =>
  tab && tab.kind === 'layout' && tab.editorRef && tab.editorRef.editor
    ? tab.editorRef.editor
    : null;

/** The scene a tab is for, by name (a scene's editor and its events editor are both "of" it). */
const sceneNameOf = (tab: any): ?string =>
  tab && (tab.kind === 'layout' || tab.kind === 'layout events')
    ? tab.projectItemName
    : null;

const scenesOf = (project: any): Array<string> => {
  const out = [];
  for (let i = 0; i < project.getLayoutsCount(); i++) {
    out.push(project.getLayoutAt(i).getName());
  }
  return out;
};

/** The name of the object the person has picked: an instance on the canvas, else one in the Objects list. */
const pickedObject = (scene: any): ?string => {
  if (!scene) return null;
  const instances = scene.instancesSelection
    ? scene.instancesSelection.getSelectedInstances()
    : [];
  if (instances.length) return instances[0].getObjectName();
  const listed = scene.state && scene.state.selectedObjectFolderOrObjectsWithContext;
  if (listed && listed.length && listed[0].objectFolderOrObject) {
    const item = listed[0].objectFolderOrObject;
    if (item.isFolder && item.isFolder()) return null;
    return item.getObject().getName();
  }
  return null;
};

/** What the tools should look like now: which are lit, which are dimmed, and the scenes to switch to. */
export const stateOf = (): ?{ [string]: any } => {
  const e = editor();
  const h = hands();
  if (!e || !h || !e.project) return null;
  const tab = h.activeTab();
  const scene = sceneEditorOf(tab);
  const name = sceneNameOf(tab);
  const display = scene && scene.editorDisplay;
  const visible = (panel: string): boolean =>
    !!(display && display.isEditorVisible && display.isEditorVisible(panel));
  const settings = scene && scene.state && scene.state.instancesEditorSettings;
  return {
    // Which editor is showing: the scene, its events, or something else (resources, a dialog's page).
    on: tab && tab.kind === 'layout' ? 'scene' : tab && tab.kind === 'layout events' ? 'events' : 'other',
    scene: name || null,
    scenes: scenesOf(e.project),
    playing: isPlaying(),
    mode: settings && settings.gameEditorMode === 'embedded-game' ? '3d' : '2d',
    grid: !!(settings && settings.grid),
    canUndo: scene ? canUndo(scene.state.history) : false,
    canRedo: scene ? canRedo(scene.state.history) : false,
    picked: pickedObject(scene) || null,
    instances: scene ? scene.instancesSelection.getSelectedInstances().length : 0,
    panels: {
      objects: visible(PANELS.objects),
      properties: visible(PANELS.properties),
      layers: visible(PANELS.layers),
      instances: visible(PANELS.instances),
      groups: visible(PANELS.groups),
    },
    projectManager: !!h.projectManagerOpen,
    // Something of the editor's own lies over the page: a dialog, or the drawer of the game's parts.
    covered: !!h.projectManagerOpen || !!document.querySelector('[role="dialog"]'),
  };
};

/** The scene editor, switching to the scene first when something else is showing. */
const sceneEditor = async (): Promise<any> => {
  const h = hands();
  const e = editor();
  if (!h || !e || !e.project) return null;
  const now = sceneEditorOf(h.activeTab());
  if (now) return now;
  const name = sceneNameOf(h.activeTab()) || scenesOf(e.project)[0];
  if (!name) return null;
  h.openLayout(name, { openEventsEditor: false, openSceneEditor: true, focusWhenOpened: 'scene' });
  for (let i = 0; i < 20; i++) {
    await sleep(100);
    // Asked anew each time: `h` still says which page was up when it was handed over, so a tool asked for from the rules brought the
    // scene up and then did nothing.
    const scene = sceneEditorOf(hands().activeTab());
    if (scene && scene.editorDisplay) return scene;
  }
  return null;
};

/** A button of the editor's own toolbar, found by what it says (the events sheet has no ids on its buttons). */
const toolbarButton = (words: Array<string>): ?HTMLElement => {
  const all = Array.from(document.querySelectorAll('button, [role="button"]'));
  return (
    all.find(b => {
      const said = `${b.getAttribute('aria-label') || ''} ${b.getAttribute('title') || ''}`.toLowerCase();
      return words.some(w => said.includes(w));
    }) || null
  );
};

const addScene = (): ?string => {
  const e = editor();
  const h = hands();
  if (!e || !h || !e.project) return null;
  const project = e.project;
  const name = newNameGenerator('Scene', n => project.hasLayoutNamed(n));
  const layout = project.insertNewLayout(name, project.getLayoutsCount());
  layout.setName(name);
  layout.updateBehaviorsSharedData(project);
  addDefaultLightToAllLayers(layout);
  h.onSceneAdded();
  h.itemModified();
  return name;
};

/** When a game was last started: one that began after a change has it already. */
let startedAt = 0;
const playAgain = async () => {
  const h = hands();
  if (!h) return;
  startedAt = Date.now();
  stopPlaying();
  await h.launchNewPreview();
};

/** The game was changed by someone else while it plays here: it starts again as it is now, once the changes have stopped coming. */
const AGAIN_MS = 1500;
let again: ?TimeoutID = null;
export const playAsChanged = () => {
  const changedAt = Date.now();
  if (again) clearTimeout(again);
  again = setTimeout(() => {
    again = null;
    if (isPlaying() && startedAt < changedAt) playAgain().catch(err => console.warn('[autora rail] play again', err));
  }, AGAIN_MS);
};

/** Press a tool. Anything it cannot do right now (nothing picked, no scene) is quietly nothing. */
export const run = async (id: string): Promise<void> => {
  // A menu entry is the person's next step: any menu of the editor's own still open would lie over what it opens.
  closeEditorMenus();
  const h = hands();
  const e = editor();
  if (!h || !e || !e.project) return;
  const tab = h.activeTab();
  const name = sceneNameOf(tab);

  if (id === 'play') {
    if (isPlaying()) stopPlaying();
    else await playAgain();
    return;
  }
  if (id === 'restart') {
    await playAgain();
    return;
  }
  if (id === 'fullScreen') return playFullScreen();
  // Anything else is done to the game being made: it is what shows next.
  if (isPlaying()) stopPlaying();
  if (id === 'rules') {
    const scene = name || scenesOf(e.project)[0];
    if (!scene) return;
    if (tab && tab.kind === 'layout events') {
      h.openLayout(scene, { openEventsEditor: false, openSceneEditor: true, focusWhenOpened: 'scene' });
    } else {
      h.openLayout(scene, { openEventsEditor: true, openSceneEditor: true, focusWhenOpened: 'events' });
    }
    return;
  }
  if (id.startsWith('scene:')) {
    h.openLayout(id.slice(6), { openEventsEditor: false, openSceneEditor: true, focusWhenOpened: 'scene' });
    return;
  }
  if (id === 'newScene') {
    const made = addScene();
    if (made) h.openLayout(made, { openEventsEditor: false, openSceneEditor: true, focusWhenOpened: 'scene' });
    return;
  }
  if (id === 'back') {
    const scene = name || scenesOf(e.project)[0];
    if (scene) h.openLayout(scene, { openEventsEditor: false, openSceneEditor: true, focusWhenOpened: 'scene' });
    return;
  }
  if (id === 'pictures') return h.openResources();
  if (id === 'project') return h.toggleProjectManager();
  if (id === 'export') return h.openShareDialog();
  if (id === 'search') return h.openGlobalSearch();
  if (id === 'preferences') return h.openPreferences();

  // Undo and redo on the events sheet are its own toolbar's.
  if ((id === 'undo' || id === 'redo') && tab && tab.kind === 'layout events') {
    const b = toolbarButton(id === 'undo' ? ['undo the last'] : ['redo the']);
    if (b) b.click();
    return;
  }

  // Everything else is the scene editor's.
  const scene = await sceneEditor();
  if (!scene) return;
  switch (id) {
    case 'addObject': {
      // The new object lands on the scene where the person is looking, rather than only in the list.
      let at = [0, 0];
      try {
        const cursor = scene.editorDisplay
          ? scene.editorDisplay.viewControls.getLastCursorSceneCoordinates()
          : null;
        if (cursor) at = cursor;
      } catch (err) {}
      scene.setState({ newObjectInstanceSceneCoordinates: [at[0], at[1]] });
      if (scene.editorDisplay) scene.editorDisplay.openNewObjectDialog();
      return;
    }
    case 'objects': return scene.toggleObjectsList();
    case 'properties': return scene.toggleProperties();
    case 'layers': return scene.toggleLayersList();
    case 'instances': return scene.toggleInstancesList();
    case 'groups': return scene.toggleObjectGroupsList();
    case 'abilities': {
      const object = pickedObject(scene);
      if (object) scene.editObjectByName({ objectName: object, initialTab: 'behaviors', shouldSelectTheObject: false });
      return;
    }
    case 'sceneSettings': return scene.openSceneProperties();
    case 'sceneVariables': return scene.openSceneVariables(true);
    case 'mode': {
      const now = scene.state.instancesEditorSettings.gameEditorMode;
      return scene.setGameEditorMode(now === 'embedded-game' ? 'instances-editor' : 'embedded-game');
    }
    case 'grid': return scene.toggleGrid();
    case 'zoomIn': return scene.zoomIn();
    case 'zoomOut': return scene.zoomOut();
    case 'fit': return scene.zoomToFitContent();
    case 'undo': return scene.undo();
    case 'redo': return scene.redo();
    case 'delete': return scene.deleteSelection();
    default:
  }
};

let started = false;

/** Listen for the window's tools, and tell it how they should look. */
/** Put away the editor's own open pop-up menus (an open one is an MUI popover that is not hidden): its Escape is the way out. */
const closeEditorMenus = () => {
  /* The editor's build names its classes with a counter after them (MuiPopover-root-1529), so they are matched by how they start. */
  document.querySelectorAll('[class^="MuiPopover-root"], [class*=" MuiPopover-root"]').forEach((el: any) => {
    /* A closed menu that stays mounted is hidden by MUI's own inline style. */
    if (el.style && el.style.visibility === 'hidden') return;
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    /* And a press on its invisible backdrop, which MUI closes the menu on whatever has focus. */
    const backdrop = el.querySelector(':scope > [aria-hidden="true"]');
    if (backdrop) backdrop.click();
  });
};

/** The scene is what is open, and not the rules, a picture or an object's own page. */
const onScene = (): boolean => {
  const h = hands();
  const tab = h ? h.activeTab() : null;
  return !!tab && tab.kind === 'layout';
};
/** The last press was a finger's; and one that opened the menu has yet to lift. */
let finger = false;
let pressed = 0;
let lifting = false;

/** The scene asks for its menu (SceneEditor, patches.mjs): the piece's is it. A right-click is answered where the page hears it
    (startAutoraRail), so here only a held finger is. False where the editor's own menu is to open. */
export const sceneMenu = (x: number, y: number): boolean => {
  if (!onScene()) return false;
  if (finger && !lifting) {
    lifting = true;
    // The press is over as far as the scene is concerned: the finger, moving on, does not drag what it held.
    const canvas = document.elementFromPoint(x, y);
    if (canvas)
      canvas.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerId: pressed, pointerType: 'touch', isPrimary: true }));
    tellAutora({ menu: { x: Math.round(x), y: Math.round(y) } });
  }
  return true;
};

export const startAutoraRail = () => {
  if (started) return;
  started = true;
  document.documentElement.classList.add('autora-rail-ui');

  window.addEventListener('message', event => {
    if (event.source !== window.parent || event.origin !== window.location.origin) return;
    const msg = event.data;
    if (!msg || typeof msg !== 'object' || msg.autoraGameCmd !== 'run' || typeof msg.id !== 'string') return;
    run(msg.id).catch(err => console.warn('[autora rail]', msg.id, err));
  });

  // A right-click on the scene opens the piece's menu, drawn by the window at that point. The editor's own menus on its lists
  // (an object's Rename, Edit...) and on the rules sheet stay theirs: only the scene itself is the piece's. The scene reads a held
  // finger itself, and asks `sceneMenu` below.
  window.addEventListener(
    'contextmenu',
    (event: any) => {
      const target = event.target;
      if (!onScene() || !(target instanceof HTMLCanvasElement) || target.closest('[role="dialog"], .autora-play')) return;
      event.preventDefault();
      event.stopPropagation();
      if (!finger) tellAutora({ menu: { x: Math.round(event.clientX), y: Math.round(event.clientY) } });
    },
    true
  );
  window.addEventListener('pointerdown', (event: any) => { finger = event.pointerType === 'touch'; pressed = event.pointerId; lifting = false; }, true);
  /* The finger that held lifts after the menu is up: the click a browser makes of that lift would take the focus back from the menu,
     which closes it. */
  window.addEventListener(
    'touchend',
    (event: any) => {
      if (!lifting || event.touches.length) return;
      lifting = false;
      event.preventDefault();
    },
    { capture: true, passive: false }
  );
  // The menu key, or Shift+F10, anywhere but a field: the menu, near the top left of the scene.
  window.addEventListener(
    'keydown',
    (event: any) => {
      if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
      const t = event.target;
      if (t && t.closest && t.closest('input, textarea, [contenteditable="true"], [role="dialog"]')) return;
      event.preventDefault();
      event.stopPropagation();
      tellAutora({ menu: { x: Math.round(window.innerWidth / 3), y: Math.round(window.innerHeight / 3) } });
    },
    true
  );

  let last = '';
  /* A scene comes up with the whole of the game's screen in view, and so again when the piece is maximised, the phone turned or a
     panel opened beside or under it, until the person zooms or moves the scene by themselves. It opened at a size of its own: on a phone two
     thirds of the game were past the edge. */
  const fits: WeakMap<
    any,
    {| size: string, zoom: ?number, x: ?number, y: ?number |}
  > = new WeakMap();
  const sceneSize = () => {
    const scene = document.querySelector(
      '#scene-editor[data-active=true] #instances-editor-canvas'
    );
    return scene && scene.clientWidth
      ? `${scene.clientWidth}x${scene.clientHeight}`
      : `${window.innerWidth}x${window.innerHeight}`;
  };
  /* A 3D world is not laid out inside the game's screen (its camera goes about in it), so what comes up is all of it. */
  const isWorld = (shown: any) => {
    const layout = shown.props && shown.props.layout;
    const objects = layout && layout.getObjects && layout.getObjects();
    for (let i = 0; objects && i < objects.getObjectsCount(); i++)
      if (objects.getObjectAt(i).getType().startsWith('Scene3D::')) return true;
    return false;
  };
  const fitScene = () => {
    const shown = hands() ? sceneEditorOf(hands().activeTab()) : null;
    if (!shown || !shown.editorDisplay || !shown.state) return;
    const was = fits.get(shown);
    const size = sceneSize();
    if (was && was.size === size) return;
    const zoom = () => shown.state.instancesEditorSettings.zoomFactor;
    const at = () => shown.editorViewPosition2D || { viewX: null, viewY: null };
    const theirs =
      !!was &&
      was.zoom !== null &&
      (zoom() !== was.zoom || at().viewX !== was.x || at().viewY !== was.y);
    const fit = {
      size,
      zoom: was ? was.zoom : null,
      x: was ? was.x : null,
      y: was ? was.y : null,
    };
    fits.set(shown, fit);
    if (theirs) return;
    setTimeout(() => {
      if (!shown.editorDisplay) return;
      if (isWorld(shown)) shown.zoomToFitContent();
      else shown.zoomToInitialPosition();
      setTimeout(() => {
        fit.zoom = zoom();
        fit.x = at().viewX;
        fit.y = at().viewY;
      }, 100);
    }, 250);
  };
  setInterval(() => {
    fitScene();
    // The editor's own toolbar is the scene's old chrome; on any other editor (rules, pictures) it stays, less its preview and share buttons.
    const tab = hands() ? hands().activeTab() : null;
    document.documentElement.setAttribute(
      'data-autora-on',
      tab && tab.kind === 'layout' ? 'scene' : tab && tab.kind === 'layout events' ? 'events' : 'other'
    );
    let now = null;
    try {
      now = stateOf();
    } catch (err) {
      return;
    }
    if (!now) return;
    const text = JSON.stringify(now);
    if (text === last) return;
    last = text;
    tellAutora({ rail: now });
  }, 400);
};
