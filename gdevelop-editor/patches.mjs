/**
 * Edits to GDevelop's own files (see scripts/prepare-gdevelop-editor.mjs). Each is
 * { file, find, replace }: `find` must be in the file exactly once (or `all: true`),
 * or the build fails, so a newer GDevelop that moved a line is found at build time.
 * Paths are from the root of the checkout; the editor is newIDE/app/src.
 */
import fs from "node:fs";

const SRC = "newIDE/app/src/";
/** The person's hands on a running game (overlay/GDJS/Runtime/autora-play.js): written into the page itself, so that an exported game has them too. */
const play = (file) => fs.readFileSync(new URL(`./overlay/GDJS/Runtime/${file}`, import.meta.url), "utf8");

export const PATCHES = [
  // ---- GDevelop asked its own servers for its shop, its courses and its awards each time the editor opened. Autora has none of these: the
  // question is answered here, before it is sent (overlay Autora/offline.js, loaded before anything that asks). ----
  {
    file: SRC + "index.js",
    find: `import 'element-closest';`,
    replace: `import './Autora/offline';
import 'element-closest';`,
  },
  // ---- A 3D box with no picture is its own colour. GDevelop draws its "missing picture" (a magenta mark) on it, over the tint the person
  // or the agent chose, so every plain box of a 3D game looked broken, in the editor and in the game. ----
  {
    file: "GDJS/Runtime/pixi-renderers/pixi-image-manager.ts",
    find: `            map: this.getThreeTexture(resourceName),`,
    replace: `            map: resourceName ? this.getThreeTexture(resourceName) : null,`,
    all: true,
  },
  {
    file: SRC + "ObjectsRendering/PixiResourcesLoader.js",
    find: `            map: texture,
            side: useTransparentTexture ? THREE.DoubleSide : THREE.FrontSide,
            transparent: useTransparentTexture,`,
    replace: `            map: resourceName ? texture : null,
            side: useTransparentTexture ? THREE.DoubleSide : THREE.FrontSide,
            transparent: useTransparentTexture,`,
    all: true,
  },
  // And that colour is the one that was chosen: GDevelop hands it to the 3D engine as an amount of light, so 90;150;90 came out a pale mint. Only
  // on a box with no picture: a tint over a picture stays as GDevelop mixes it.
  {
    file: "Extensions/3D/Cube3DRuntimeObjectPixiRenderer.ts",
    find: `        .map((component) => component / 255);
`,
    replace: `        .map((component) => component / 255);
      if (
        [0, 1, 2, 3, 4, 5].every(
          (face) => !this._cube3DRuntimeObject.getFaceAtIndexResourceName(face)
        )
      )
        normalizedTint.splice(
          0,
          3,
          ...new THREE.Color().setRGB(
            normalizedTint[0],
            normalizedTint[1],
            normalizedTint[2],
            THREE.SRGBColorSpace
          )
        );
`,
  },
  {
    file: "Extensions/3D/JsExtension.js",
    find: `            objectsRenderingService.rgbOrHexToHexNumber(this._tint)
          )
          .map((component) => component / 255);

        for (
          let i = 0;
          i < this._threeObject.geometry.attributes.position.count;`,
    replace: `            objectsRenderingService.rgbOrHexToHexNumber(this._tint)
          )
          .map((component) => component / 255);
        if (this._faceResourceNames.every((name) => !name))
          normalizedTint.splice(
            0,
            3,
            ...new THREE.Color().setRGB(
              normalizedTint[0],
              normalizedTint[1],
              normalizedTint[2],
              THREE.SRGBColorSpace
            )
          );

        for (
          let i = 0;
          i < this._threeObject.geometry.attributes.position.count;`,
  },
  // ---- Previews take the game's own files. A resource Autora keeps (a picture, a sound, a 3D model the agent or the person
  // added) has the server's address, /api/game/<chat>/assets/<file>, not a full URL; GDevelop's in-browser file system only
  // tracks full URLs and leaves any other file uncopied ("Copy not done"), so a preview asked for a file it never had. The
  // copy is now made: fetched from Autora and stored with the preview's other files before the preview starts. ----
  {
    file: SRC + "ExportAndShare/BrowserExporters/BrowserSWFileSystem.js",
    find: `    console.warn(
      '[BrowserSWFileSystem] Copy not done from',
      source,
      'to',
      dest
    );
    return true;
  };`,
    replace: `    if (source.startsWith('/api/game/')) {
      // Autora: one of the game's own files, on this origin. Fetched and stored beside the preview's other files.
      const relativePath = dest.replace(this.rootUrl, '');
      this._pendingCopies.push(
        fetch(source)
          .then(response => {
            if (!response.ok) throw new Error('HTTP ' + response.status);
            return response.arrayBuffer();
          })
          .then(bytes => putFile('/' + relativePath, bytes, getContentType(dest)))
          .catch(error => console.error('[BrowserSWFileSystem] Could not copy', source, error))
      );
      return true;
    }
    console.warn(
      '[BrowserSWFileSystem] Copy not done from',
      source,
      'to',
      dest
    );
    return true;
  };`,
  },
  {
    file: SRC + "ExportAndShare/BrowserExporters/BrowserSWFileSystem.js",
    find: `  _pendingDeleteOperations: Array<Promise<any>> = [];`,
    replace: `  _pendingDeleteOperations: Array<Promise<any>> = [];

  // Autora: copies of the game's own files (see copyFile), finished before the preview starts.
  _pendingCopies: Array<Promise<any>> = [];`,
  },
  {
    file: SRC + "ExportAndShare/BrowserExporters/BrowserSWFileSystem.js",
    find: `      await Promise.all(uploadPromises);`,
    replace: `      await Promise.all(uploadPromises);
      await Promise.all(this._pendingCopies);`,
  },
  {
    file: SRC + "ExportAndShare/BrowserExporters/BrowserSWFileSystem.js",
    find: `    '.svg': 'image/svg+xml',`,
    replace: `    '.svg': 'image/svg+xml',
    '.webp': 'image/webp',
    '.glb': 'model/gltf-binary',
    '.gltf': 'model/gltf+json',
    '.mp3': 'audio/mpeg',
    '.ogg': 'audio/ogg',
    '.wav': 'audio/wav',
    '.m4a': 'audio/mp4',
    '.ttf': 'font/ttf',
    '.otf': 'font/otf',
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',`,
  },
  {
    file: "newIDE/app/scripts/import-GDJS-Runtime.js",
    find: `const fs = require('fs');`,
    replace: `const fs = require('fs');
const { spawnSync } = require('node:child_process');`,
  },
  {
    file: "newIDE/app/scripts/import-GDJS-Runtime.js",
    find: `  const output = shell.exec(\`node scripts/build.js --out \${outPath}\`, {
    cwd: path.join(gdevelopRootPath, 'GDJS'),
  });
  if (output.code !== 0) {
    shell.exit(0);
  }`,
    replace: `  const output = spawnSync(process.execPath, [
    path.join(gdevelopRootPath, 'GDJS', 'scripts', 'build.js'), '--out', outPath,
  ], { cwd: path.join(gdevelopRootPath, 'GDJS'), stdio: 'inherit' });
  if (output.error) throw output.error;
  if (output.status !== 0) throw new Error('GDJS runtime build failed: ' + output.status);`,
  },
  // ---- One theme: Autora's (UI/Theme/DeepBlueTheme/index.js), under GDevelop's default name so nothing has to be told. ----
  {
    file: SRC + "UI/Theme/ThemeRegistry.js",
    find: `export const themes = {
  ['GDevelop default Dark']: DefaultDarkTheme,
  ['GDevelop default Light']: DefaultLightTheme,
  ['Blue Dark']: BlueDarkTheme,
  ['Nord']: NordTheme,
  ['Solarized Dark']: SolarizedDarkTheme,
  ['One Dark']: OneDarkTheme,
  ['Rosé Pine']: RosePineTheme,
  ['Deep Blue']: DeepBlueTheme,
};`,
    replace: `void [DefaultDarkTheme, DefaultLightTheme, BlueDarkTheme, NordTheme, SolarizedDarkTheme, OneDarkTheme, RosePineTheme];
export const themes = {
  ['GDevelop default Dark']: DeepBlueTheme,
};`,
  },

  // ---- No AI: the entry points. (The AI itself is stubbed in overlay/.../AiGeneration/.) ----
  {
    file: SRC + "MainFrame/index.js",
    find: `  const hideAskAi =
    !!authenticatedUser.limits &&
    !!authenticatedUser.limits.capabilities.classrooms &&
    authenticatedUser.limits.capabilities.classrooms.hideAskAi;`,
    replace: `  const hideAskAi = true;`,
  },
  {
    file: SRC + "MainFrame/TabsTitlebar.js",
    find: `  const hideAskAi =
    !!limits &&
    !!limits.capabilities.classrooms &&
    limits.capabilities.classrooms.hideAskAi;`,
    replace: `  const hideAskAi = true;`,
  },
  {
    file: SRC + "ProjectCreation/NewProjectSetupDialog.js",
    find: `  const isAskAiHiddenByClassroom =
    !!limits &&
    !!limits.capabilities.classrooms &&
    limits.capabilities.classrooms.hideAskAi;`,
    replace: `  const isAskAiHiddenByClassroom = true;`,
  },
  {
    file: SRC + "MainFrame/Preferences/PreferencesDialog.js",
    find: `  {
    name: 'ask-ai',
    label: t\`Ask AI\`,
    getIcon: ({ color, fontSize }) => (
      <RobotFaceIcon fontSize={fontSize} color={color} />
    ),
  },
`,
    replace: ``,
  },
  {
    file: SRC + "GameplayTests/GameplayTestProperties.js",
    find: `            <FlatButton
              fullWidth
              color="ai"
              leftIcon={<RobotIcon size={16} />}
              label={<Trans>Edit with AI</Trans>}
              onClick={onEditWithAi}
            />
`,
    replace: ``,
  },
  {
    file: SRC + "InGameEditorExtensionErrors/InGameEditorExtensionErrorsIndicator.js",
    find: `                <RaisedButton
                  color="ai"
                  label={<Trans>Ask the AI to fix</Trans>}
                  onClick={() => {
                    setAnchorElement(null);
                    onAskAiToFix();
                  }}
                />
`,
    replace: ``,
  },

  // ---- The game's runtime comes with the editor (dist/gdevelop-editor/GDJS), not from GDevelop's servers. ----
  {
    file: SRC + "GameEngineFinder/BrowserS3GDJSFinder.js",
    find: "  let gdjsRoot = `https://resources.gdevelop-app.com/GDJS-${getIDEVersionWithHash()}`;",
    replace: "  let gdjsRoot = new URL('./GDJS', window.location.href).href;\n  void getIDEVersionWithHash;",
  },

  // ---- The menus: what is left is what works here (the game is the chat's, kept by Autora; there is no account). ----
  {
    file: SRC + "MainFrame/MainMenu.js",
    find: `      {
        label: i18n._(t\`Create a game\`),
        accelerator: getElectronAccelerator(shortcutMap['CREATE_NEW_PROJECT']),
        onClickSendEvent: 'main-menu-create-project',
      },
      { type: 'separator' },
      {
        label: i18n._(t\`Open...\`),
        accelerator: getElectronAccelerator(shortcutMap['OPEN_PROJECT']),
        onClickSendEvent: 'main-menu-open',
      },
      {
        label: i18n._(t\`Open Recent\`),
        submenu:
          recentProjectFiles.length > 0
            ? recentProjectFiles.map(item => ({
                label: item.fileMetadata.fileIdentifier,
                onClickSendEvent: 'main-menu-open-recent',
                eventArgs: item,
              }))
            : [
                {
                  label: i18n._(t\`No recent project\`),
                  enabled: false,
                },
              ],
      },
      { type: 'separator' },
`,
    replace: ``,
  },
  {
    file: SRC + "MainFrame/MainMenu.js",
    find: `      {
        label: i18n._(t\`Save as...\`),
        accelerator: getElectronAccelerator(shortcutMap['SAVE_PROJECT_AS']),
        onClickSendEvent: 'main-menu-save-as',
        enabled: canSaveProjectAs,
      },
      {
        label: i18n._(t\`Show version history\`),
        onClickSendEvent: 'main-menu-show-version-history',
        enabled: !!project,
      },
      { type: 'separator' },
      {
        label: i18n._(t\`Invite collaborators\`),
        accelerator: getElectronAccelerator(
          shortcutMap['INVITE_COLLABORATORS']
        ),
        onClickSendEvent: 'main-menu-invite-collaborators',
        enabled: !!project,
      },
      {
        label: i18n._(t\`Export (web, iOS, Android)...\`),`,
    replace: `      { type: 'separator' },
      {
        label: i18n._(t\`Export as a web game...\`),`,
  },
  {
    file: SRC + "MainFrame/MainMenu.js",
    find: `      { type: 'separator' },
      {
        label: i18n._(t\`Close Project\`),
        accelerator: getElectronAccelerator(shortcutMap['CLOSE_PROJECT']),
        onClickSendEvent: 'main-menu-close',
        enabled: !!project,
      },
`,
    replace: ``,
  },
  {
    file: SRC + "MainFrame/MainMenu.js",
    find: `      {
        label: i18n._(t\`Open Debugger\`),
        onClickSendEvent: 'main-menu-open-debugger',
        enabled: !!project,
      },
`,
    replace: ``,
  },
  {
    file: SRC + "ProjectManager/index.js",
    find: `                    new LeafTreeViewItem(
                      new ActionTreeViewItemContent(
                        gameDashboardItemId,
                        i18n._(t\`Game Dashboard\`),
                        onOpenGamesDashboardDialog,
                        'res/icons_default/graphs_black.svg'
                      )
                    ),
`,
    replace: ``,
  },

  // ---- No telemetry: GDevelop's analytics (and Autora's page allows no connection but its own, besides). ----
  {
    file: SRC + "Utils/Analytics/EventSender.js",
    find: `  if (isDev) {
    console.info('Development build - Analytics disabled');
    return;
  }

  ensureGDevelopEditorAnalyticsReady()`,
    replace: `  if (isDev || isDev === false) {
    console.info('Analytics disabled (Autora)');
    return;
  }

  ensureGDevelopEditorAnalyticsReady()`,
  },

  {
    file: SRC + "Utils/Analytics/EventSender.js",
    find: `const ensureGDevelopEditorAnalyticsReady = async () => {
  if (gdevelopEditorAnalytics) {`,
    replace: `const ensureGDevelopEditorAnalyticsReady = async () => {
  // Autora: the analytics script is GDevelop's, loaded from its servers; it is not loaded.
  if (isDev || !isDev) return;
  if (gdevelopEditorAnalytics) {`,
  },

  // ---- No service worker: previews are served by Autora, and a worker at this page's scope would have no business here. ----
  {
    file: SRC + "ServiceWorkerSetup.js",
    find: `export function registerServiceWorker() {
`,
    replace: `export function registerServiceWorker() {
  return; // Autora: no service worker (gdevelop-editor/patches.mjs).
`,
  },

  // ---- The editor's hands, for the bridge to Autora's window (overlay/.../Autora/bridge.js). ----
  {
    file: SRC + "MainFrame/index.js",
    find: `  const previewLoading = previewLoadingRef.current;
`,
    replace: `  // Autora: the bridge to the window around this editor opens, saves and watches the game (Autora/bridge.js).
  React.useEffect(() => {
    // $FlowFixMe[prop-missing]
    window.__autoraEditor = {
      open: openFromFileMetadataWithStorageProvider,
      save: () => saveProject({ skipNewVersionWarning: true }),
      hasUnsavedChanges,
      saving: isSavingProject,
      project: state.currentProject,
      // The rail's hands (Autora/rail.js): what the person's tool bar does, with the editor's own members.
      rail: {
        openLayout,
        toggleProjectManager,
        projectManagerOpen,
        openResources,
        openShareDialog,
        launchNewPreview,
        onSceneAdded,
        itemModified: _onProjectItemModified,
        // The scene or events editor the person is looking at (null on any other tab).
        activeTab: () => getCurrentTabForPane(state.editorTabs, 'center'),
        openGlobalSearch,
        openPreferences: () => openPreferencesDialog(true),
      },
    };
  });

  const previewLoading = previewLoadingRef.current;
`,
  },

  // ---- Own files go to Autora's server, not to GDevelop's cloud. ----
  {
    file: SRC + "ResourcesList/FileToCloudProjectResourceUploader.js",
    find: `        const results: UploadedProjectResourceFiles = await uploadProjectResourceFiles(
          authenticatedUser,
          cloudProjectId,
          selectedFiles,
          (current: number, total: number) => {
            setUploadProgress((current / total) * 100);
          }
        );`,
    replace: `        const results: UploadedProjectResourceFiles = await uploadResourceFilesToAutora(
          selectedFiles,
          (current: number, total: number) => {
            setUploadProgress((current / total) * 100);
          }
        );`,
  },
  {
    file: SRC + "ResourcesList/FileToCloudProjectResourceUploader.js",
    find: `import {
  type UploadedProjectResourceFiles,
  uploadProjectResourceFiles,
  PROJECT_RESOURCE_MAX_SIZE_IN_BYTES,
} from '../Utils/GDevelopServices/Project';`,
    replace: `import { type UploadedProjectResourceFiles } from '../Utils/GDevelopServices/Project';
import {
  uploadResourceFilesToAutora,
  PROJECT_RESOURCE_MAX_SIZE_IN_BYTES,
} from '../Autora/upload';`,
  },
  {
    file: SRC + "ResourcesList/FileToCloudProjectResourceUploader.js",
    find: `  const canUploadWithThisStorageProvider =
    storageProvider.internalName === 'Cloud' && !!fileMetadata;
  const isConnected = !!authenticatedUser.authenticated;`,
    replace: `  const canUploadWithThisStorageProvider =
    storageProvider.internalName === 'AutoraStorage' && !!fileMetadata;
  const isConnected = true;`,
  },
  {
    file: SRC + "ResourcesList/FileToCloudProjectResourceUploader.js",
    find: `              newResource.setOrigin('cloud-project-resource', url || '');`,
    replace: `              newResource.setOrigin('url', url || '');`,
  },
  // ---- The "New object" dialog: no Asset Store (Autora has no connection to it; it only showed an error). ----
  {
    file: SRC + "AssetStore/NewObjectDialog.js",
    find: `  const [currentTab, setCurrentTab] = React.useState(
    getNewObjectDialogDefaultTab()
  );`,
    replace: `  void getNewObjectDialogDefaultTab;
  const [currentTab, setCurrentTab] = React.useState('new-object');`,
  },
  {
    file: SRC + "AssetStore/NewObjectDialog.js",
    find: `            fixedContent={
              <Tabs
                value={currentTab}
                onChange={setCurrentTab}
                options={[
                  {
                    label: <Trans>Asset Store</Trans>,
                    value: 'asset-store',
                    id: 'asset-store-tab',
                  },
                  {
                    label: <Trans>New object from scratch</Trans>,
                    value: 'new-object',
                    id: 'new-object-from-scratch-tab',
                  },
                ]}
                // Enforce scroll on mobile, because the tabs have long names.
                variant={isMobile ? 'scrollable' : undefined}
              />
            }`,
    replace: `            fixedContent={void Tabs}`,
  },
  {
    // Bitmap text, 3D cube and Tile map would send the person to the store's pack results (the same error).
    file: SRC + "AssetStore/NewObjectDialog.js",
    find: `      if (enumeratedObjectMetadata.assetStoreTag) {
        // When the object is from an asset store, display the objects from the pack
        // so that the user can either pick a similar object or skip to create a new one.
        setSelectedCustomObjectEnumeratedMetadata(enumeratedObjectMetadata);
      } else if (enumeratedObjectMetadata.requiredExtensions) {`,
    replace: `      if (enumeratedObjectMetadata.requiredExtensions) {`,
  },
  // The effect dialog has a store tab of its own: off, so it opens on "from scratch" with no tabs.
  {
    file: SRC + "EffectsList/NewEffectDialog.js",
    find: `  const canAddEffectFromStore = target === 'layer';`,
    replace: `  const canAddEffectFromStore = false;`,
  },
  // ---- The window's tool bar takes the place of the toolbar and the phone's bottom row (autora.css hides them). ----
  {
    file: SRC + "UI/Toolbar.js",
    find: `        className="almost-invisible-scrollbar"
        style={{
          ...styles.toolbar,`,
    replace: `        className="almost-invisible-scrollbar autora-toolbar"
        style={{
          ...styles.toolbar,`,
  },
  {
    file: SRC + "SceneEditor/SwipeableDrawerEditorsDisplay/BottomToolbar.js",
    find: `      <Paper background="medium" square style={styles.container}>`,
    replace: `      <Paper
        background="medium"
        square
        style={{ ...styles.container, display: 'none' }}
      >`,
  },
  // ---- A scene opens as the scene alone, like the Video window's preview: its lists and properties open from the menu when they are
  // wanted (docs/PANACEA-SPEC.md). A layout the person made is kept; GDevelop's own first one, which it had stored unasked, is not. ----
  {
    file: SRC + "SceneEditor/MosaicEditorsDisplay/index.js",
    find: `const initialMosaicEditorNodes = {`,
    replace: `const chosenLayout = (stored: any): any =>
  stored && JSON.stringify(stored) !== JSON.stringify(gdevelopsLayout) ? stored : null;
const gdevelopsLayout = {`,
  },
  {
    file: SRC + "SceneEditor/MosaicEditorsDisplay/index.js",
    find: `          getDefaultEditorMosaicNode('scene-editor') || initialMosaicEditorNodes`,
    replace: `          chosenLayout(getDefaultEditorMosaicNode('scene-editor')) || 'instances-editor'`,
  },
  // The layout is remembered at once, not two seconds after: the agent's edit reopens the project (Autora/bridge.js), and a list opened just
  // before it was shut again.
  {
    file: SRC + "UI/EditorMosaic/index.js",
    find: `        onPersistNodes(stripSourceReferences(hidableMosaicNode));
      }
    }, 2000);`,
    replace: `        onPersistNodes(stripSourceReferences(hidableMosaicNode));
      }
    }, 100);`,
  },
  // A pane beside the scene opens as wide as what it says (264 px), whatever the piece's own width: a fifth of a small piece cut its words.
  {
    file: SRC + "UI/EditorMosaic/NodesHandling.js",
    find: `const BOUNDARY_LEFT_FIRST = 20; // Left boundary: left = 20%, rest = 80%
const BOUNDARY_RIGHT_FIRST = 75; // Right boundary: rest being 80%, right will be visually: 80*(100%-75%) = 20%`,
    replace: `const PANE = 264;
const paneShare = (beside: number): number =>
  Math.min(50, (100 * PANE) / Math.max(1, window.innerWidth - beside));`,
  },
  // The one at the right is measured in what the one at the left leaves: it keeps its width when that one opens.
  {
    file: SRC + "UI/EditorMosaic/NodesHandling.js",
    find: `    if (!hadLeft) leftSplit = BOUNDARY_LEFT_FIRST; // first time left appears`,
    replace: `    if (!hadLeft) {
      leftSplit = paneShare(0);
      if (rightStack && rightSplit != null)
        rightSplit = Math.max(50, 100 - (100 - rightSplit) / (1 - leftSplit / 100));
    }`,
  },
  {
    file: SRC + "UI/EditorMosaic/NodesHandling.js",
    find: `BOUNDARY_LEFT_FIRST`,
    replace: `paneShare(0)`,
    all: true,
  },
  {
    file: SRC + "UI/EditorMosaic/NodesHandling.js",
    find: `BOUNDARY_RIGHT_FIRST; // first`,
    replace: `100 - paneShare(leftStack ? PANE : 0); // first`,
  },
  {
    file: SRC + "UI/EditorMosaic/NodesHandling.js",
    find: `BOUNDARY_RIGHT_FIRST`,
    replace: `100 - paneShare(0)`,
    all: true,
  },
  // ---- A scene's own menu is the piece's (docs/PANACEA-SPEC.md, S-M1), however it was asked for: a right-click, or a finger held on
  // it, which the scene reads itself and answered with this menu, whose entry under the finger was pressed as it lifted. ----
  {
    file: SRC + "SceneEditor/index.js",
    find: `    if (this.contextMenu) {
      this.contextMenu.open(x, y, {`,
    replace: `    if (this.contextMenu && !sceneMenu(x, y)) {
      this.contextMenu.open(x, y, {`,
  },
  {
    file: SRC + "SceneEditor/index.js",
    find: `import { type LastSelectionType } from './EditorsDisplay.flow';`,
    replace: `import { type LastSelectionType } from './EditorsDisplay.flow';
import { sceneMenu } from '../Autora/rail';`,
  },
  // A zoom is reported a second after it, with the settings as they were then: a switch to 3D (or of the grid) made in between was undone,
  // and the game was kept so. The zoom is written into the settings themselves, so what they are by now has both.
  {
    file: SRC + "SceneEditor/index.js",
    find: `    (instancesEditorSettings: InstancesEditorSettings) => {
      this.setInstancesEditorSettings(instancesEditorSettings);
    },`,
    replace: `    () => {
      this.setInstancesEditorSettings({
        ...this.state.instancesEditorSettings,
      });
    },`,
  },
  // As long as in every other piece.
  {
    file: SRC + "InstancesEditor/LongTouchHandler.js",
    find: `const delay = 600; // ms`,
    replace: `const delay = 450; // ms`,
  },
  // ---- What the piece says or holds itself is not said twice ----
  // Saving is silent (S-W5): the piece's own handle says "Saving…" when it lasts, and "Not saved".
  {
    file: SRC + "MainFrame/index.js",
    find: `_replaceSnackMessage(i18n._(t\`Project properly saved\`));`,
    replace: `_closeSnackMessage();`,
    all: true,
  },
  {
    file: SRC + "MainFrame/index.js",
    find: `      _showSnackMessage(i18n._(t\`Saving...\`), null);`,
    replace: ``,
  },
  {
    file: SRC + "MainFrame/index.js",
    find: `              _replaceSnackMessage(i18n._(t\`Saving...\`), null),`,
    replace: `              _closeSnackMessage(),`,
  },
  // The drawer's File, View and Help: Save and Export are the piece's menu's, as are its search and preferences now, and the rest
  // are links to GDevelop's own pages and shop.
  {
    file: SRC + "ProjectManager/index.js",
    find: `            {!shouldHideMainMenu && (
              <ProjectManagerMainMenu`,
    replace: `            {/* Autora: in the piece's menu. */ !window.__autoraEditor && !shouldHideMainMenu && (
              <ProjectManagerMainMenu`,
  },
  // Each panel is named as the entry that opens it.
  {
    file: SRC + "SceneEditor/SwipeableDrawerEditorsDisplay/index.js",
    find: `  properties: <Trans>Instance properties</Trans>,
  'object-groups-list': <Trans>Objects groups</Trans>,
  'instances-list': <Trans>Instances</Trans>,`,
    replace: `  properties: <Trans>Properties</Trans>,
  'object-groups-list': <Trans>Object groups</Trans>,
  'instances-list': <Trans>What is on the scene</Trans>,`,
  },
  {
    file: SRC + "SceneEditor/MosaicEditorsDisplay/index.js",
    find: "t`Instances List`",
    replace: "t`What is on the scene`",
  },
  {
    file: SRC + "SceneEditor/MosaicEditorsDisplay/index.js",
    find: "t`Object Groups`",
    replace: "t`Object groups`",
  },
  // ---- A phone on its side has no height for a sheet along the foot (two rows of it, over half of the scene): there the panel stands
  // beside the scene, with the whole height and a cross of its own. On one held upright the scene has the room above the sheet. ----
  {
    file: SRC + "SceneEditor/SwipeableDrawerEditorsDisplay/index.js",
    find: `const noop = () => {};`,
    replace: `const noop = () => {};

/** The width of a panel standing beside the scene, 0 where it is a sheet along the foot. */
const widthBeside = (width: number, height: number): number =>
  height < 500 && width >= 520 && width > height * 1.3
    ? Math.min(340, Math.max(240, Math.round(width * 0.4)))
    : 0;
/** A half open sheet's share of the height (SwipeableDrawer.js). */
const SHEET = 0.42;`,
  },
  {
    file: SRC + "SceneEditor/SwipeableDrawerEditorsDisplay/index.js",
    find: `        {({ width, height }) => (
          <div style={styles.container}>`,
    replace: `        {({ width: fullWidth, height }) => {
          const panelWidth = widthBeside(fullWidth, height);
          const width =
            drawerOpeningState === 'closed' ? fullWidth : fullWidth - panelWidth;
          const sceneHeight =
            drawerOpeningState === 'halfOpen' && !panelWidth
              ? height - Math.round(height * SHEET)
              : height;
          return (
          <div style={{ ...styles.container, width: width || '100%', flex: 'none' }}>`,
  },
  {
    file: SRC + "SceneEditor/SwipeableDrawerEditorsDisplay/index.js",
    find: `                  height={height}
                  width={width}`,
    replace: `                  height={sceneHeight}
                  width={width}`,
  },
  {
    file: SRC + "SceneEditor/SwipeableDrawerEditorsDisplay/index.js",
    find: `                  marginBottom={bottomContainerHeight}`,
    replace: `                  marginBottom={panelWidth ? 0 : bottomContainerHeight}`,
  },
  {
    file: SRC + "SceneEditor/SwipeableDrawerEditorsDisplay/index.js",
    find: `              style={styles.bottomContainer}`,
    replace: `              style={
                panelWidth
                  ? { ...styles.bottomContainer, right: 0, width: panelWidth }
                  : styles.bottomContainer
              }`,
  },
  {
    file: SRC + "SceneEditor/SwipeableDrawerEditorsDisplay/index.js",
    find: `                maxHeight={height}`,
    replace: `                maxHeight={height}
                beside={panelWidth > 0}`,
  },
  {
    file: SRC + "SceneEditor/SwipeableDrawerEditorsDisplay/index.js",
    find: `          </div>
        )}
      </FullSizeMeasurer>`,
    replace: `          </div>
          );
        }}
      </FullSizeMeasurer>`,
  },
  {
    file: SRC + "SceneEditor/SwipeableDrawerEditorsDisplay/SwipeableDrawer.js",
    find: `import useSwipeGesture from './UseSwipeGesture';`,
    replace: `import useSwipeGesture from './UseSwipeGesture';
import IconButton from '../../UI/IconButton';
import Cross from '../../UI/CustomSvgIcons/Cross';`,
  },
  {
    file: SRC + "SceneEditor/SwipeableDrawerEditorsDisplay/SwipeableDrawer.js",
    find: `  containerRef: {| current: ?HTMLDivElement |},
  controls: ?React.Node,`,
    replace: `  containerRef: {| current: ?HTMLDivElement |},
  controls: ?React.Node,
  beside: boolean,`,
  },
  {
    file: SRC + "SceneEditor/SwipeableDrawerEditorsDisplay/SwipeableDrawer.js",
    find: `        backgroundColor: getBackgroundColor(gdevelopTheme, 'light'),
      }}
      onClick={props.onClick}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
      onTouchMove={onTouchMove}
    >
      <ColumnStackLayout noMargin>
        <div style={styles.topBarHandleContainer}>`,
    replace: `        backgroundColor: getBackgroundColor(gdevelopTheme, 'light'),
        ...(props.beside ? { borderRadius: 0 } : {}),
      }}
      onClick={props.beside ? undefined : props.onClick}
      onTouchStart={props.beside ? undefined : onTouchStart}
      onTouchEnd={props.beside ? undefined : onTouchEnd}
      onTouchMove={props.beside ? undefined : onTouchMove}
    >
      <ColumnStackLayout noMargin>
        <div
          style={{
            ...styles.topBarHandleContainer,
            ...(props.beside ? { display: 'none' } : {}),
          }}
        >`,
  },
  {
    file: SRC + "SceneEditor/SwipeableDrawerEditorsDisplay/SwipeableDrawer.js",
    find: `            justifyContent={props.controls ? 'space-between' : 'flex-start'}`,
    replace: `            justifyContent={
              props.controls || props.beside ? 'space-between' : 'flex-start'
            }`,
  },
  {
    file: SRC + "SceneEditor/SwipeableDrawerEditorsDisplay/SwipeableDrawer.js",
    find: `            {props.controls}
          </Line>`,
    replace: `            {props.controls}
            {props.beside && (
              <IconButton
                size="small"
                aria-label="Close the panel"
                onClick={props.onClick}
              >
                <Cross />
              </IconButton>
            )}
          </Line>`,
  },
  {
    file: SRC + "SceneEditor/SwipeableDrawerEditorsDisplay/SwipeableDrawer.js",
    find: `  topBarControls?: ?React.Node,
|};`,
    replace: `  topBarControls?: ?React.Node,
  beside: boolean,
|};`,
  },
  {
    file: SRC + "SceneEditor/SwipeableDrawerEditorsDisplay/SwipeableDrawer.js",
    find: `      ? 0
      : openingState === 'halfOpen'`,
    replace: `      ? 0
      : props.beside
      ? props.maxHeight
      : openingState === 'halfOpen'`,
  },
  {
    file: SRC + "SceneEditor/SwipeableDrawerEditorsDisplay/SwipeableDrawer.js",
    find: `        animation: animationOpeningState
          ?`,
    replace: `        animation: animationOpeningState && !props.beside
          ?`,
  },
  {
    file: SRC + "SceneEditor/SwipeableDrawerEditorsDisplay/SwipeableDrawer.js",
    find: `        controls={props.topBarControls}`,
    replace: `        controls={props.topBarControls}
        beside={props.beside}`,
  },
  // A game with more than one scene opened with its drawer over the scene, unasked. Its scenes are in the menu, under Scenes.
  {
    file: SRC + "MainFrame/index.js",
    find: `      if (currentProject.getLayoutsCount() > 1) {
        openProjectManager(true);
      } else {
        openProjectManager(false);
      }`,
    replace: `      openProjectManager(false);`,
  },
  // ---- Export: short and true. It makes a .zip, not a folder, and on a phone on its side its button was below the fold, under a row of
  // other companies' logos. ----
  {
    file: SRC + "ExportAndShare/GenericExporters/HTML5Export.js",
    find: `            This will export your game to a folder. You can then upload it on a
            website/game hosting service and share it on marketplaces and gaming
            portals like CrazyGames, Poki, Game Jolt, itch.io, Newgrounds...`,
    replace: `            The whole game as a web page, in a .zip: for a website of your own or
            a place for games such as itch.io.`,
  },
  {
    file: SRC + "ExportAndShare/GenericExporters/HTML5Export.js",
    find: `      <Line justifyContent="center">
        <ItchIo color="secondary" style={iconStyle} />
        <GameJolt color="secondary" style={iconStyle} />
        <Poki color="secondary" style={iconStyle} />
        <CrazyGames color="secondary" style={iconStyle} />
        <NewsGround color="secondary" style={iconStyle} />
      </Line>
    </Column>`,
    replace: `    </Column>`,
  },
  {
    file: SRC + "ExportAndShare/GenericExporters/HTML5Export.js",
    find: `import ItchIo from '../../UI/CustomSvgIcons/ItchIo';
import GameJolt from '../../UI/CustomSvgIcons/GameJolt';
import Poki from '../../UI/CustomSvgIcons/Poki';
import CrazyGames from '../../UI/CustomSvgIcons/CrazyGames';
import NewsGround from '../../UI/CustomSvgIcons/NewsGround';
import { useResponsiveWindowSize } from '../../UI/Responsive/ResponsiveWindowMeasurer';
`,
    replace: ``,
  },
  {
    file: SRC + "ExportAndShare/GenericExporters/HTML5Export.js",
    find: `const getIconStyle = ({ isMobile }: {| isMobile: boolean |}) => {
  return {
    height: isMobile ? 30 : 48,
    width: isMobile ? 30 : 48,
    margin: 10,
  };
};

`,
    replace: ``,
  },
  {
    file: SRC + "ExportAndShare/GenericExporters/HTML5Export.js",
    find: `  const { isMobile } = useResponsiveWindowSize();
  const iconStyle = getIconStyle({ isMobile });
`,
    replace: ``,
  },
  {
    file: SRC + "ExportAndShare/GenericExporters/HTML5Export.js",
    find: `<Trans>Export as a HTML5 game</Trans>`,
    replace: `<Trans>Make the .zip</Trans>`,
  },
  {
    file: SRC + "ExportAndShare/GenericExporters/HTML5Export.js",
    find: `<Trans>Exporting...</Trans>`,
    replace: `<Trans>Making it…</Trans>`,
  },
  {
    file: SRC + "ExportAndShare/GenericExporters/HTML5Export.js",
    find: `      <Text>
        <Trans>
          You can now upload the game to a web hosting service to play it.
        </Trans>
      </Text>
`,
    replace: ``,
  },
  {
    file: SRC + "ExportAndShare/GenericExporters/HTML5Export.js",
    find: `            Your game won't work if you open the index.html file on your
            computer. You must upload it to a web hosting platform (Itch.io,
            Poki, CrazyGames etc...) or a web server to run it.`,
    replace: `            It plays once it is on a website. Opened as a file on a computer it
            stays blank.`,
  },
  {
    file: SRC + "ExportAndShare/BrowserExporters/BrowserHTML5Export.js",
    find: `<Trans>Download the exported game</Trans>`,
    replace: `<Trans>Download the .zip</Trans>`,
  },
  // ---- What the engine calls events are the game's rules everywhere: one place says so for every line (Autora/words.js). ----
  {
    file: SRC + "Utils/i18n/GDI18nProvider.js",
    find: `import { getTranslationFunction } from './getTranslationFunction';`,
    replace: `import { getTranslationFunction } from './getTranslationFunction';
import { coreInAutorasWords, inAutorasWords } from '../../Autora/words';`,
  },
  {
    file: SRC + "Utils/i18n/GDI18nProvider.js",
    find: `          ...editorCatalog.messages,`,
    replace: `          ...inAutorasWords(editorCatalog.messages),`,
  },
  {
    file: SRC + "Utils/i18n/GDI18nProvider.js",
    find: `gd.getTranslation = getTranslationFunction(i18n);`,
    replace: `gd.getTranslation = coreInAutorasWords(getTranslationFunction(i18n));`,
  },
  // ---- Search: it looks through the rules (GDevelop's event sheets), so it says so, and its page starts as its field alone. ----
  {
    file: SRC + "MainFrame/EditorContainers/GlobalSearch/GlobalEventsSearchEditor.js",
    find: `t\`Search in all event sheets...\``,
    replace: `t\`Search the rules of every scene\``,
  },
  {
    file: SRC + "MainFrame/EditorContainers/GlobalSearch/GlobalEventsSearchEditor.js",
    find: `                <div style={styles.emptyStateContainer}>
                  <SearchIcon style={styles.emptyStateIcon} />
                  <Text noMargin align="center" color="secondary">
                    <Trans>
                      Enter a query and press Search to find matches across all
                      event sheets in your project.
                    </Trans>
                  </Text>
                </div>
              ) :`,
    replace: `                <div />
              ) :`,
  },
  {
    file: SRC + "MainFrame/EditorContainers/GlobalSearch/GlobalEventsSearchEditor.js",
    find: `Found 1 match in 1 event sheet<`,
    replace: `Found 1 match<`,
  },
  {
    file: SRC + "MainFrame/EditorContainers/GlobalSearch/GlobalEventsSearchEditor.js",
    find: `Found 1 match in {groups.length} event sheets`,
    replace: `Found 1 match in {groups.length} places`,
  },
  {
    file: SRC + "MainFrame/EditorContainers/GlobalSearch/GlobalEventsSearchEditor.js",
    find: `matches in 1 event sheet
`,
    replace: `matches in 1 place
`,
  },
  {
    file: SRC + "MainFrame/EditorContainers/GlobalSearch/GlobalEventsSearchEditor.js",
    find: `                                {groups.length} event sheets
`,
    replace: `                                {groups.length} places
`,
  },
  // ---- Pictures & sounds: the files first, and what one of them is beside them, or under them on a phone. GDevelop gave two thirds
  // of the room to a pane that says nothing until a file is picked. ----
  {
    file: SRC + "ResourcesEditor/index.js",
    find: `  direction: 'row',
  first: 'properties',
  second: 'resources-list',
  splitPercentage: 66,`,
    replace: `  direction: window.innerWidth < 600 ? 'column' : 'row',
  first: 'resources-list',
  second: 'properties',
  splitPercentage: 60,`,
  },
  // ---- Preferences: what does something here. The rest is GDevelop's own business (its updates, its language and theme, its account,
  // its help, its developers), or the piece's (saving). ----
  {
    file: SRC + "MainFrame/Preferences/PreferencesDialog.js",
    find: `  const getSectionContent = (
    sectionName: PreferencesSectionName
  ): SectionContent => {
`,
    replace: `  const getSectionContent = (
    sectionName: PreferencesSectionName
  ): SectionContent => {
    const all = allOfSection(sectionName);
    const settings = all.settings.filter(({ id }) => WORKS_HERE.includes(id));
    return settings.length ? { ...all, settings } : { settings };
  };
  const allOfSection = (sectionName: PreferencesSectionName): SectionContent => {
`,
  },
  {
    file: SRC + "MainFrame/Preferences/PreferencesDialog.js",
    find: `const sections: Array<PreferencesSection> = [`,
    replace: `const WORKS_HERE = [
  'scene-editor-layout',
  'resources-editor-layout',
  'extension-editor-layout',
  'backdrop-click-behavior',
  'events-sheet-object-thumbnails',
  'events-sheet-assignment-operators',
  'events-sheet-indent-scale',
  'events-sheet-escape-key-behavior',
  'deprecated-instruction-warning',
  'show-js-type-error',
  'open-diagnostic-report-automatically',
  'block-preview-on-diagnostic-errors',
  'show-basic-profiling-counters',
  'use-3d-editor',
];

const sections: Array<PreferencesSection> = [`,
  },
  {
    file: SRC + "MainFrame/Preferences/PreferencesDialog.js",
    find: "label: t`Previews & Saves`,",
    replace: "label: t`Playing it`,",
  },
  {
    file: SRC + "MainFrame/Preferences/PreferencesDialog.js",
    find: `        currentTab === 'preferences' && !isMobile ? (`,
    replace: `        false ? (`,
  },
  {
    file: SRC + "SceneEditor/InstanceOrObjectPropertiesEditorContainer.js",
    find: `            <Trans>Instance properties</Trans>`,
    replace: `            <Trans>Properties</Trans>`,
  },
  // ---- The whole screen of the game in view, whatever room there is for it (a phone's): GDevelop's zoom to start with goes by the
  // game's size alone, and "to fit the content" did nothing in a scene with nothing in it yet. ----
  {
    file: SRC + "InstancesEditor/index.js",
    find: `    const areaRectangle = this._getAreaRectangle();
    this.setZoomFactor(
      getRecommendedInitialZoomFactor(
        Math.max(areaRectangle.width(), areaRectangle.height())
      )
    );
    this.scrollTo(areaRectangle.centerX(), areaRectangle.centerY());`,
    replace: `    this.fitViewToRectangle(this._getAreaRectangle(), { adaptZoom: true });`,
  },
  {
    file: SRC + "InstancesEditor/index.js",
    find: `import {
  getRecommendedInitialZoomFactor,
  type InstancesEditorSettings,
} from './InstancesEditorSettings';`,
    replace: `import { type InstancesEditorSettings } from './InstancesEditorSettings';`,
  },
  {
    file: SRC + "InstancesEditor/index.js",
    find: `    if (contentAABB) this.fitViewToRectangle(contentAABB, { adaptZoom: true });
  };`,
    replace: `    this.fitViewToRectangle(contentAABB || this._getAreaRectangle(), { adaptZoom: true });
  };`,
  },
  // The scene in 3D has the scene's room: this left space for the tabs and the tool bar, which are not there.
  {
    file: SRC + "EmbeddedGame/EmbeddedGameFrame.js",
    find: `        top: 38 + 40, // Height of the tabs + toolbar.`,
    replace: `        top: 0,`,
  },
  // The scene is a stop for the keyboard, with a name and the ring in autora.css (S-Y1, S-Y3): the editor's only one was the preview's
  // frame, empty behind it.
  { file: SRC + "InstancesEditor/index.js", find: `    this.pixiRenderer.view.style.outline = 'none';\n`, replace: `` },
  {
    file: SRC + "InstancesEditor/index.js",
    find: `    this.pixiRenderer.view.setAttribute('tabIndex', -1);`,
    replace: `    this.pixiRenderer.view.setAttribute('tabIndex', 0);
    this.pixiRenderer.view.setAttribute('role', 'application');
    this.pixiRenderer.view.setAttribute('aria-label', 'Scene');`,
  },
  {
    file: SRC + "EmbeddedGame/EmbeddedGameFrame.js",
    find: `          tabIndex={0}
          // Listened on the iframe itself`,
    replace: `          tabIndex={previewIndexHtmlLocation ? 0 : -1}
          // Listened on the iframe itself`,
  },
  // A game is played by whoever is there, with the keys or the fingers they have.
  { file: "GDJS/Runtime/index.html", find: `        /* GDJS_CUSTOM_STYLE */`, replace: `${play("autora-play.css")}
        /* GDJS_CUSTOM_STYLE */` },
  { file: "GDJS/Runtime/index.html", find: `    <!-- GDJS_CUSTOM_HTML -->
	<script>`, replace: `    <!-- GDJS_CUSTOM_HTML -->
	<script>
${play("autora-play.js")}
	</script>
	<script>` },
  {
    file: "GDJS/Runtime/index.html",
    find: `        game.getRenderer().bindStandardEvents(game.getInputManager(), window, document);`,
    replace: `        game.getRenderer().bindStandardEvents(game.getInputManager(), window, document);
        window.autoraPlay(game);`,
  },
];
