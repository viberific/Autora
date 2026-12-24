// @flow
import { t } from '@lingui/macro';
import { type StorageProvider, type FileMetadata } from '../index';
import { serializeToJSObject } from '../../Utils/Serializer';
import { asPage, getAutoraSession, gameApi, tellAutora } from '../../Autora/session';
import { POSITIONAL_ARGUMENTS_KEY, type AppArguments } from '../../Utils/Window';

export const AUTORA_STORAGE_NAME = 'AutoraStorage';

/** The newest revision of the game this editor knows of: the one it loaded, or the one it saved. */
let knownRevision = -1;

/**
 * A save is sent again for as long as Autora cannot be reached, and the window around says so once it lasts: what src/lib/away.ts does for
 * the pieces that save from Autora's own page.
 */
const through = async (send: () => Promise<Response>): Promise<Response> => {
  let late = null, told = false;
  try {
    for (let wait = 400; ; wait = Math.min(wait * 2, 4000)) {
      try {
        const res = await send();
        const nobody = [502, 503, 504].includes(res.status) && !/json/.test(res.headers.get('content-type') || '');
        if (!nobody) return res;
      } catch (err) {
        if (!(err instanceof TypeError)) throw err;
      }
      if (!late) late = setTimeout(() => { told = true; tellAutora({ away: true }); }, 2500);
      await new Promise(done => {
        const go = () => { clearTimeout(t); window.removeEventListener('online', go); done(); };
        const t = setTimeout(go, wait);
        window.addEventListener('online', go);
      });
    }
  } finally {
    if (late) clearTimeout(late);
    if (told) tellAutora({ away: false });
  }
};

/** The game as Autora has it, and which revision that is. */
export const readGame = async (): Promise<{ project: any, rev: number }> => {
  const res = await through(() => fetch(gameApi('/project'), { cache: 'no-store' }));
  const body = await res.json().catch(() => null);
  if (!res.ok || !body || !body.project) {
    throw new Error((body && body.error) || `Autora answered ${res.status}`);
  }
  return { project: body.project, rev: Number(body.rev || 0) };
};

/** Saves what was made from revision `rev`, and says which one it is now. Null when the game had moved on since (Autora changed it, or the person did on another page). */
export const writeGame = async (project: any, rev: number): Promise<?number> => {
  const res = await through(() => fetch(gameApi('/project'), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...asPage() },
    body: JSON.stringify({ project, ifRev: rev }),
  }));
  const body = await res.json().catch(() => null);
  if (res.status === 409) return null;
  if (!res.ok) throw new Error((body && body.error) || `Autora answered ${res.status}`);
  return Number((body && body.rev) || rev);
};

/**
 * Where the game is kept: Autora's server, one project per chat. It is what the agent's game_*
 * tools work on too, so what the person changes here is what the agent sees next, and the
 * other way round. There is no dialog to choose a place: the place is the chat.
 */
export default ({
  internalName: AUTORA_STORAGE_NAME,
  name: t`Autora`,
  hiddenInOpenDialog: true,
  hiddenInSaveDialog: true,
  getFileMetadataFromAppArguments: (appArguments: AppArguments) => {
    const session = getAutoraSession();
    if (!session) return null;
    // Positional arguments are not used: the chat is the whole address of the game.
    void appArguments[POSITIONAL_ARGUMENTS_KEY];
    return { fileIdentifier: session };
  },
  createOperations: () => ({
    onOpen: async (fileMetadata: FileMetadata) => {
      const { project, rev } = await readGame();
      knownRevision = rev;
      return { content: project };
    },
    onSaveProject: async (project: gdProject, fileMetadata: FileMetadata) => {
      const rev = await writeGame(serializeToJSObject(project), knownRevision);
      if (rev === null || rev === undefined) {
        // The editor's wire puts the two together (Autora/bridge.js).
        window.dispatchEvent(new CustomEvent('autora-game-conflict'));
        return { wasSaved: false, fileMetadata };
      }
      knownRevision = rev;
      return { wasSaved: true, fileMetadata: { ...fileMetadata, lastModifiedDate: Date.now() } };
    },
  }),
}: StorageProvider);
