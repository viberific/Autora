# Media app menus: drafts

Drafts of the right-click menu for each media app, made from the tools each app has today (its rail's `group:` fields,
its bars and its panels), in the same shape as the Documents menu (docs/PANACEA-SPEC.md, S-K1, S-M1 to S-M10). Brian's
answer 14 (2026-12-12): each is drafted here and **checked with Brian one app at a time** before that app is converted.
All of them are built: Music (MD-2), Video (MD-4), Apps and Web (MD-3), 3D (MD-6), Games (MD-5) and Images (MD-7). The person
checks the Games and Images menus as built (docs/PANACEA-CONSISTENCY.md, D-6). Since 2026-12-21 every menu has the Documents
shape and one File order (docs/PANACEA-SPEC.md, S-W3, S-M2): what follows is the middle of each, and the frame below is what
they share.

Every menu has the same frame, so only the middle differs:

- **Quick icons**: ten defaults in a fixed order for the kind, ending Save, Undo, Redo (S-M2a, S-M2b); a default that cannot be
  used now is passed over; the person can pin and unpin (S-M5).
- **All commands**: the app's groups (below, per app), Send to… (S-W6, S-L1a), and **File** in every piece's order (S-W3):
  Save, Open a file…, New, Close (which asks, S-W8); Undo, Redo, History; Rename, Duplicate, Link to…, Maximise; Download,
  Export…. History is one list for every piece (`HistoryList.tsx`): who changed what, when, Undo and Go back. A game keeps no
  log and has none. A kind gives what it can do; Save, Undo and Redo stay, greyed, when they cannot run. Reset quick icons at the foot.
- **Autora**: Ask Autora about this, **You write** (a switch: who makes it, S-G1, `server/writes.ts`) and Take control.
- The piece's **handle** is its header (S-W2): its name, Open a file… and Save for work kept as a file, and Close (×).

A long press on a phone opens the same menu at the finger (S-X7).

## Music (Studio)

Today: a rail (Add track; Split, Duplicate, Delete; Song, Mixer; Zoom, Piano roll; Loop, Metronome), a transport row and
a bar. A right-click in the piano roll deletes a note with no menu (MD-2).

- Quick icons: Play/Pause, Record, Add track, Split, Duplicate, Delete, Loop, Metronome, Piano roll, Mixer.
- **Track**: Add track (instrument picker), Rename track, Mute, Solo, Volume and pan, Delete track.
- **Clip**: Split at the playhead, Duplicate, Copy, Cut, Paste, Delete, Open in the piano roll.
- **Notes** (in the piano roll): Add, Delete, Quantise, Transpose, Velocity, Select all.
- **Song**: Tempo, Key, Length, Mixer.
- **Playback**: Play/Pause, To the start, Loop, Metronome.
- **View**: Piano roll, Mixer. Zoom is Ctrl+wheel, a pinch, Ctrl+= and Ctrl+- (S-M10; `src/components/studio/useTimeZoom.ts`).
- File adds: Export audio.

Decided (Brian, 2026-12-12): the transport (Play, the time) stays on the piece as a small strip; Play/Pause and the rest of
Playback are in the menu as well.

## Video

Before (all of it is in the right-click menu now): OpenCut's header, the Autora rail (Add to the video: media, text, stickers, effects; Playback; Edit clips: Split,
Cut left, Cut right, Duplicate, Copy, Paste, Extract audio, Mute, Show/hide, Select all, Delete; Timeline: Snapping,
Ripple, Bookmark, Zoom; History; Export) and OpenCut's own clip menus (MD-4).

- Quick icons: Play/Pause, Split, Cut left, Cut right, Delete, Duplicate, Add media, Add text, Undo, Export.
- **Transition** and **Light and colour** (picked clips only): how they come in and go out, and the picture's own values, set in the menu.
- **Add**: Media, Text, Stickers, Blur, Adjustment, Sound.
- **Clip**: Split, Cut left, Cut right, Duplicate, Copy, Paste, Extract audio, Mute, Show/hide, Properties, Delete.
- **Timeline**: Snapping, Ripple, Bookmark, Select all. Zoom is Ctrl+wheel, Ctrl+= and Ctrl+-, and two fingers (S-M10).
- **Playback**: Play/Pause, To the start, To the end.
- File adds: Export video.

Brian's answer (2026-12-13): the preview and the timeline are one piece. Built 0.9.474 (MD-4): the groups above, plus
Projects (New project, each other project, Delete project) for what the header's projects menu held.

Since 0.9.513 a picked title has **Text** at the top of All commands, opened by the Text icon: Typeface (the list Images has
too), Size, Colour, Bold, Italic, Align (`opencut-editor/src/autora/title.ts`). **Add** is Media, Sounds, Text, Stickers, Blur, Captions,
Project settings: Text and Blur put one on the video at once, the others open their panel. A file in the Media panel has **Media file** (Add to
the timeline, Remove from the project) in its own right-click. The row over the timeline is gone (CH-5): a picked keyframe has **Ease between
keyframes…** in Clip, a video of more than one scene has **Scenes**, and the zoom slider gave way to the wheel and the keys.

## Games

Built 0.9.505 (MD-5), as below: the icon row is Play (Stop and Restart while it plays), Add object, Objects or the picked
object's Abilities and Properties, Delete when something on the scene is picked, Save and Undo. A scene opens as the scene alone (0.9.513): its
lists and properties open from Build, 264 px wide, and the layout the person leaves is kept; Edit's Undo and Redo went to File, Zoom to
View, Export to File, and Advanced's Rules to Make it do things.

Before: GameRail (Play, Restart; Build: Add object, Objects, Properties, Layers, On the scene, Object groups; Abilities;
Scenes: Scenes, Scene settings, Scene variables; View: 2D/3D, Grid, Zoom; Edit: Undo, Redo, Delete; Game: Pictures &
sounds, Game settings; Share: Export web game; Advanced: rules) and GDevelop's own menus (MD-5).

- Quick icons: Play, Restart, Add object, Objects, Properties, Abilities, Scenes, Grid, Undo, Delete.
- **Build**: Add object, Objects, Properties, Layers, On the scene, Object groups.
- **Make it do things**: Abilities, Rules (the event sheet), Search the rules…
- **Scenes**: Scenes, Scene settings, Scene variables.
- **View**: 2D or 3D, Grid, Zoom.
- **Game**: Pictures & sounds, Game settings, Preferences (it and the search were in the File, View and Help of the
  settings drawer, which is gone: the rest of it is in File here, or was GDevelop's own pages and shop).
- **Feel** (0.9.557): a slider for each number of the game's Feel variable and for its objects' movement and physics; while it plays too.
- File adds: Export web game.
- While it plays the menu is only Stop, Restart, Full screen, Feel, Save; **Feel**, **Controls** (the keys it listens to), File and Autora. The bar
  that lay over a playing game is gone (S-W1).

## 3D

Built (MD-6, MD-8; the menu checked with Brian through the plan he approved, 2026-12-15). The window bar, TopBar, LeftPane,
the Rail with All tools and its cards, the view cube and the starting text are gone in Autora (`?piece=1`); the model floats
on the board with no edge. The frame describes its menu (`autora-3d/src/autora/piece.ts`: entries, settings as data, icons)
and `CadWindow.tsx` draws it with the shared `BoardMenu`; settings are drawn inside the menu by `MenuControls.tsx` and change
the model live (S-M3). A right-click, a finger held still, Shift+F10 or the menu key picks what is under the pointer first
(a shape, its face or an edge) and opens the menu there. Changes are recorded in `autora-3d/patches/piece.patch`.

- Quick icons, by what is picked (pins first; then Save and Undo): Try it first, once there is a model; nothing: Box, Draw, See through, Take apart, Library, Fit, Undo; one shape: Move,
  Size & position, Material, Repeat, Delete (Sculpt for a mesh, Hair when it has hair); several: Group, Join, Subtract,
  Move, Delete; a face: Push & pull; edges: Edges.
- **Add**: the stock shapes (on the picked top when one is), Draw a shape, Starter block (an empty model).
- **Edit**: Move, Duplicate, Group or Ungroup, Edit inside or Exit group, Repeat or Keep the copies, Make copies separate,
  Pick several (a phone: taps add to the pick, replacing the long press that did), Delete.
- **Combine**: Join, Subtract the last picked, Isolate or Show everything, Hide, Show hidden (N).
- Settings, in three groups so the menu stays short (Brian, 2026-12-18), each opening its controls beside the list, one
  setting under the other: **Shape** (Size & position, Properties, Made of, Push & pull, Edges, Sculpt), **Surface** (Material, Texture,
  Hair) and **Model** (**Parts**: what the parts pane held, objects and shapes by name, Edit inside, Save to library, the
  object's name; Try it: gravity, what is around it, held upright, slow motion, motors; Take apart: how far, into what; Strength: the load, which way, spread, what holds it; Joints; **Library**: Save the pick, Edit the object, Separate, the kept objects with Keep in every project and
  Remove; Light; Rig). An icon for one setting opens its group at that setting.
- While the model is being tried: Stop and Start over, then only View, Made of, Joints' settings, Try it's, Parts and Light. What
  would change the shapes is left out until it has stopped.
- While its strength is tested: Stop testing, then Strength's settings and answer, Made of, Parts, Light and View. The load itself is put
  and pulled on the canvas.
- While it is taken apart: Put back together, then Take apart's settings, Made of, Parts, Light and View.
- **View**: See through, Take apart, Fit everything, Corner, Front, Back, Left, Right, Top, Bottom (the view cube's).
- **Send to**: Games, falling, fixed in place or with no physics.
- **File**: Save, Undo, Redo, Rename, Link to…, Open a file…, Export STL, GLB, OBJ or the model as JSON, Clear the model,
  Maximise, Close.
- Not in it: Copy and Paste of shapes (the modeller has Duplicate only) and Take control (3D has no hand-over yet).

## Images (the photo editor)

Built 0.9.505 (MD-7): a windowless piece. A right-click on the picture (a long press on a phone, or the menu key) opens
the shared menu; the editor (`piece_frame` in `photo/overlay/autora.rs`) sends what can run now and `PhotoWindow.tsx`
groups it: icons Move, Select, Crop, Brush, Eraser, Text, Layers, Save (Undo and Redo once there is a step). A command that
has nothing to act on is left out. The draft below is what it was built from.

Since 0.9.513 its settings are in the menu too (S-M3, S-P7: they were in the editor's option bar and panels, which are
away): at the top of All commands the settings of the tool in hand under its name, and Text (typeface, style, size, colour,
align, spacing) with the Text tool in hand or a text layer picked. The groups (`src/lib/photoMenu.ts`) are Move and select,
Paint, Retouch, Text and shapes, Image, Filter, Layers, View and File, a few entries each and the rest in lists of their
own under them, in the words the rest of Autora uses. What acts on the editor's own panels is left out, and so is zooming
(the wheel and two fingers, S-M10). A held finger opens the menu; two fingers move and zoom the picture whatever the tool.

- Quick icons: Move, Crop, Quick selection, Brush, Eraser, Spot healing, Type, Eyedropper, Undo, Export.
- **Move and crop**: Move, Crop, Slice, Slice select.
- **Select**: Rectangle, Ellipse, Lasso, Polygon lasso, Magnetic lasso, Magic wand, Quick selection, Object selection.
- **Paint**: Brush, Pencil, Mixer brush, Eraser, Background eraser, Magic eraser, Gradient, Paint bucket.
- **Retouch**: Spot healing, Healing, Patch, Content-aware move, Red eye, Clone stamp, Pattern stamp, History brush, Blur,
  Sharpen, Smudge, Dodge, Burn, Sponge.
- **Type and shapes**: Type, Vertical type, Pen, Path selection, Direct selection, Rectangle, Ellipse, Triangle, Polygon,
  Line, Custom shape.
- **Adjust**: the editor's Image › Adjustments (levels, curves, hue/saturation, ...).
- **Layers**: the editor's Layer menu.
- **Look and measure**: Eyedropper, Ruler, Note, Count, Hand, Rotate view, Zoom.
- File adds: Export (PNG, JPEG, PSD).

## Apps (what Autora builds)

Today: an app bar (Back, Reload, the address, device size, saved versions, templates, the console) and a Use / Select /
Region row (MD-3).

- Quick icons: Reload, Back, Use, Select, Region, Device size, Versions, Console.
- **Page**: Back, Reload, Address.
- **What a tap does**: Use the app, Select an element (to ask about it), Pick a region.
- **View**: Device size (phone, tablet, desktop), Console.
- **Versions**: Saved versions, Go back to one, Start from a template.
- File: no Save (the code is saved as it is built); Download the project.

Built 0.9.476 (MD-3): Page (Back, Reload), Address (a field), What a tap does, View (device size, Console), Versions and
File (Take control, Rename, Maximise, Close). Download the project is not built: there is no route for it yet. The phone's
pinned view in the thread keeps the app's bar.

## Web (the browser)

Today: the browser toolbar (Back, Forward, Reload, the address, Bigger, Smaller, Back to fit, Tabs, the browser menu) and
a right-click that goes to the page (MD-3). The page keeps its own right-click: the menu opens from the handle and from a
long press on the address.

- Quick icons: Back, Forward, Reload, Tabs, Bigger, Smaller, Fit.
- **Page**: Back, Forward, Reload, Address, Take control.
- **Tabs**: the open tabs, New tab, Close tab.
- **View**: Bigger, Smaller, Back to fit.
- File: Download the page as PDF, Send to… (Documents as a PDF).

Built 0.9.476 (MD-3), as drafted, with a Browser group for what the toolbar's own menu held (Bookmarks, History,
Downloads, Developer tools, Extensions) and View adding Live copy / Picture mode. The question above was settled by the
agent's judgement, for Brian to overrule: a right-click on the page opens Autora's menu (S-M1: right-click on any piece
opens its menu), and a right-click with **Alt** held gives the page its own (a link's menu, copy). The same holds for Apps.
The browser's card in the chat keeps its toolbar; only the piece on the canvas lost it.
