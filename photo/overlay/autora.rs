//! Autora's side of the PhotoCraft window (copied into apps/photocraft-web/src/ by scripts/build-photo.mjs).
//!
//! PhotoCraft runs in a frame of Autora's page (components/PhotoWindow.tsx), and the two talk by postMessage only. All
//! of it is inert when the page is not framed, so the same build still works on its own.
//!
//! Page -> editor:
//!   { autoraPhoto: "load", name, bytes }   the working picture, as a .pcraft: it replaces what is open
//!   { autoraPhoto: "menu", x?, y? }        the piece's menu is opening (from its handle or the menu key, or at a place of the
//!                                          picture while one is open already): say what is in it
//!   { autoraPhoto: "look", light, ground }  Autora's own light or dark and its ground ("#rrggbb"), now and whenever they change: the
//!                                          ground round the picture and the editor's dialogs take them
//!   { autoraPhoto: "set", json }           a setting of the tool in hand changed in the menu (tools.rs `set`)
//!   { autoraPhoto: "run", id }             an entry of the piece's menu was picked: a tool ("t:Brush") or one of
//!                                          the editor's commands ("c:image.adjustments.levels")
//!   { autoraPhoto: "flush" }               send a change still waiting out its pause now; answered with "flushed"
//!
//! Editor -> page:
//!   { autoraPhoto: "ready" }               the editor is up and listening
//!   { autoraPhoto: "changed", name, bytes } the person changed the picture (a .pcraft, after a pause in their edits)
//!   { autoraPhoto: "file", name, bytes }   the person saved or exported a file (File > Save, Export): the page offers it
//!                                          as a download, since a frame cannot start one the way a page can
//!   { autoraPhoto: "tools", json }         the settings of the tool in hand again, once one of them is another (tools.rs `look`)
//!   { autoraPhoto: "menu", json }          what the piece's menu has now: json is { at, tool, picture, canUndo,
//!                                          canRedo, selection, items: [{ id, label, section, enabled }], tools }; `at` is where
//!                                          a right-click or a held finger was (CSS pixels of the frame), null when the page asked
//!
//! The picture that is synced is the active document, so what the agent works on is what the person is looking at.

use std::cell::RefCell;
use std::time::Duration;

use js_sys::{ArrayBuffer, Object, Reflect, Uint8Array};
use photocraft_doc::DocId;
use photocraft_engine::prefs::{CanvasColor, Theme};
use photocraft_io::ExportOptions;
use photocraft_ui_egui::{Inbox, PhotocraftApp};
use wasm_bindgen::prelude::*;
use wasm_bindgen::JsCast;

const NS: &str = "autoraPhoto";
/// The name the synced picture goes under; the page keeps one working file per chat.
const WORK_NAME: &str = "work.pcraft";
/// How long the picture must sit unchanged before it is sent: a brush stroke is many revisions, one send.
const QUIET_MS: f64 = 700.0;

struct Pending {
    name: String,
    bytes: Vec<u8>,
}

#[derive(Default)]
struct Bridge {
    /// Loads that arrived and are not yet opened.
    loads: Vec<Pending>,
    /// The document and revision last sent, or that the page loaded: nothing to send until it moves on.
    sent: Option<(DocId, u64)>,
    /// The revision seen on the previous frame, and when it first showed.
    seen: Option<((DocId, u64), f64)>,
    /// The page asked for what is still waiting out its pause (it is saving, or about to go).
    flush: bool,
}

thread_local! {
    static SYNC: RefCell<Bridge> = RefCell::new(Bridge::default());
}

/// Autora's colours, for what the editor draws: the ground round the picture and its dialogs.
#[derive(Clone, Copy)]
struct Look {
    light: bool,
    ground: egui::Color32,
}

thread_local! {
    /// The look, and whether the editor has yet to take it.
    static LOOK: std::cell::Cell<(Look, bool)> = const { std::cell::Cell::new((
        Look {
            light: false,
            ground: egui::Color32::BLACK,
        },
        false,
    )) };
}

/// What the page says Autora looks like; a colour it does not say, or says some other way, stays as it was.
fn look_take(data: &JsValue) {
    let mut l = LOOK.get().0;
    let get = |name: &str| Reflect::get(data, &name.into()).ok();
    l.light = get("light").and_then(|v| v.as_bool()).unwrap_or(l.light);
    l.ground = get("ground").and_then(|v| v.as_string()).and_then(|v| egui::Color32::from_hex(&v).ok()).unwrap_or(l.ground);
    LOOK.set((l, true));
}

/// The editor's own theme and the ground round the picture, as preferences of its own (its dialogs and menus follow them).
fn look_give(app: &mut PhotocraftApp) {
    let (l, new) = LOOK.get();
    if !new {
        return;
    }
    LOOK.set((l, false));
    app.session.edit_prefs(|p| {
        p.interface.theme = if l.light { Theme::StudioLight } else { Theme::Studio };
        p.interface.canvas_color = CanvasColor::Custom;
        p.interface.canvas_custom_color = format!("#{:02x}{:02x}{:02x}", l.ground.r(), l.ground.g(), l.ground.b());
    });
}

fn window() -> Option<web_sys::Window> {
    web_sys::window()
}

/// The page that frames this one, or None when this page stands alone.
fn parent() -> Option<web_sys::Window> {
    let me = window()?;
    let up = me.parent().ok().flatten()?;
    let (a, b): (&JsValue, &JsValue) = (up.as_ref(), me.as_ref());
    if a == b { None } else { Some(up) }
}

/// Whether Autora's page is around this one.
pub fn framed() -> bool {
    parent().is_some()
}

fn send(kind: &str, name: Option<&str>, bytes: Option<&[u8]>) -> Result<(), String> {
    let js = |e: JsValue| format!("{e:?}");
    let up = parent().ok_or("not framed")?;
    let origin = window().ok_or("no window")?.location().origin().map_err(js)?;
    let msg = Object::new();
    Reflect::set(&msg, &NS.into(), &kind.into()).map_err(js)?;
    if let Some(name) = name {
        Reflect::set(&msg, &"name".into(), &name.into()).map_err(js)?;
    }
    if let Some(bytes) = bytes {
        Reflect::set(&msg, &"bytes".into(), &Uint8Array::from(bytes).buffer()).map_err(js)?;
    }
    up.post_message(&msg, &origin).map_err(js)
}

/// A file the person saved or exported, handed to the page.
pub fn file(path: &str, bytes: &[u8]) -> Result<(), String> {
    let name = std::path::Path::new(path).file_name().map_or_else(|| path.to_owned(), |n| n.to_string_lossy().to_string());
    send("file", Some(&name), Some(bytes))
}

/// One with words in it, as JSON.
fn send_json(kind: &str, json: &str) -> Result<(), String> {
    let js = |e: JsValue| format!("{e:?}");
    let up = parent().ok_or("not framed")?;
    let origin = window().ok_or("no window")?.location().origin().map_err(js)?;
    let msg = Object::new();
    Reflect::set(&msg, &NS.into(), &kind.into()).map_err(js)?;
    Reflect::set(&msg, &"json".into(), &json.into()).map_err(js)?;
    up.post_message(&msg, &origin).map_err(js)
}

/// Listen for the page, and say the editor is up. Called once, when the app is made.
pub fn start(ctx: &egui::Context) {
    let (Some(me), true) = (window(), framed()) else { return };
    count_fingers(&me);
    let ctx = ctx.clone();
    let on_message = Closure::<dyn FnMut(JsValue)>::new(move |ev: JsValue| {
        let Some(me) = window() else { return };
        // Only the page that frames this one, and only from its own origin.
        let origin = Reflect::get(&ev, &"origin".into()).ok().and_then(|v| v.as_string());
        let same = me.location().origin().ok();
        let source = Reflect::get(&ev, &"source".into()).ok();
        let from_parent = match (me.parent().ok().flatten(), source) {
            (Some(p), Some(s)) => AsRef::<JsValue>::as_ref(&p) == &s,
            _ => false,
        };
        if !from_parent || origin.is_none() || origin != same {
            return;
        }
        let Ok(data) = Reflect::get(&ev, &"data".into()) else { return };
        if !data.is_object() {
            return;
        }
        let kind = Reflect::get(&data, &NS.into()).ok().and_then(|v| v.as_string());
        // The piece's menu: what it has, and an entry of it picked.
        if kind.as_deref() == Some("menu") {
            let n = |key: &str| Reflect::get(&data, &key.into()).ok().and_then(|v| v.as_f64()).map(|v| v as f32);
            RAIL.with(|p| {
                let mut p = p.borrow_mut();
                p.menu_wanted = true;
                p.menu_at = n("x").zip(n("y"));
            });
            ctx.request_repaint();
            return;
        }
        if kind.as_deref() == Some("set") {
            if let Some(change) = Reflect::get(&data, &"json".into()).ok().and_then(|v| v.as_string()).and_then(|s| serde_json::from_str(&s).ok()) {
                RAIL.with(|p| p.borrow_mut().sets.push(change));
                ctx.request_repaint();
            }
            return;
        }
        if kind.as_deref() == Some("flush") {
            SYNC.with(|s| s.borrow_mut().flush = true);
            ctx.request_repaint();
            return;
        }
        if kind.as_deref() == Some("look") {
            look_take(&data);
            ctx.request_repaint();
            return;
        }
        if kind.as_deref() == Some("run") {
            if let Some(id) = Reflect::get(&data, &"id".into()).ok().and_then(|v| v.as_string()) {
                if id.len() < 200 {
                    RAIL.with(|p| p.borrow_mut().runs.push(id));
                    ctx.request_repaint();
                }
            }
            return;
        }
        if kind.as_deref() != Some("load") {
            return;
        }
        let name = Reflect::get(&data, &"name".into()).ok().and_then(|v| v.as_string()).unwrap_or_else(|| WORK_NAME.into());
        let Ok(buffer) = Reflect::get(&data, &"bytes".into()).and_then(|b| b.dyn_into::<ArrayBuffer>()) else { return };
        let bytes = Uint8Array::new(&buffer).to_vec();
        SYNC.with(|s| s.borrow_mut().loads.push(Pending { name, bytes }));
        ctx.request_repaint();
    });
    me.add_event_listener_with_callback("message", on_message.as_ref().unchecked_ref()).ok();
    on_message.forget();
    send("ready", None, None).ok();
}

/// Every frame, before the app runs: open what the page sent, in place of what is open.
pub fn pump(app: &mut PhotocraftApp, inbox: &Inbox) {
    look_give(app);
    if framed() {
        rail_pump(app);
    }
    let loads = SYNC.with(|s| std::mem::take(&mut s.borrow_mut().loads));
    // Only the newest matters: a quick run of agent edits is one picture.
    let Some(load) = loads.into_iter().last() else { return };
    while !app.session.documents().is_empty() {
        app.session.close(0);
    }
    inbox.lock().unwrap_or_else(|e| e.into_inner()).push((load.name, load.bytes));
    SYNC.with(|s| {
        let mut s = s.borrow_mut();
        s.sent = None;
        s.seen = None;
    });
}

/// Every frame, after the app ran: when the person's picture has changed and then held still, send it.
pub fn tick(app: &PhotocraftApp, ctx: &egui::Context) {
    if !framed() {
        return;
    }
    piece_frame(app, ctx);
    report_pick(app);
    let flush = SYNC.with(|s| std::mem::take(&mut s.borrow_mut().flush));
    hand_over(app, ctx, flush);
    if flush {
        send("flushed", None, None).ok();
    }
}

/// The person's picture, sent once it has changed and held still, or at once when the page asked.
fn hand_over(app: &PhotocraftApp, ctx: &egui::Context, at_once: bool) {
    let now = js_sys::Date::now();
    let Some(st) = app.session.active() else { return };
    let key = (st.doc.id, st.revision);
    let dirty = st.is_dirty();
    // Words begun and not written are left out, and are no reason to keep it again.
    let begun = tools::begun(app);
    if begun.is_some() && !at_once {
        ctx.request_repaint_after(Duration::from_millis(250));
        return;
    }
    let due = SYNC.with(|s| {
        let mut s = s.borrow_mut();
        // Clean means as opened (or as the page sent it): nothing the person did.
        if !dirty || s.sent == Some(key) {
            s.seen = None;
            return false;
        }
        match s.seen {
            _ if at_once => true,
            Some((seen, since)) if seen == key => now - since >= QUIET_MS,
            _ => {
                s.seen = Some((key, now));
                false
            }
        }
    });
    if !due {
        if dirty && SYNC.with(|s| s.borrow().sent != Some(key)) {
            ctx.request_repaint_after(Duration::from_millis(250));
        }
        return;
    }
    let without = begun.map(|id| {
        let mut doc = (*st.doc).clone();
        doc.remove(id);
        doc
    });
    match photocraft_io::export(without.as_ref().unwrap_or(&*st.doc), WORK_NAME, &ExportOptions::default()) {
        Ok(done) => {
            if send("changed", Some(WORK_NAME), Some(&done.bytes)).is_ok() {
                SYNC.with(|s| s.borrow_mut().sent = Some(key));
            }
        }
        Err(e) => log::error!("autora: could not keep the picture: {e}"),
    }
}

thread_local! {
    /// The layer last told to the page, so only a change is sent.
    static PICKED: RefCell<String> = RefCell::new(String::new());
}

/// The layer the person is on, said to the page when it changes: the agent's briefing carries it, so "this layer" means it.
fn report_pick(app: &PhotocraftApp) {
    let Some(st) = app.session.active() else { return };
    let said = st
        .active_layer
        .and_then(|id| st.doc.layer(id))
        .map(|l| format!("\"{}\" (of {} layers)", l.name, st.doc.layers.len()))
        .unwrap_or_default();
    let changed = PICKED.with(|p| {
        let mut p = p.borrow_mut();
        if *p == said { false } else { *p = said.clone(); true }
    });
    if changed {
        let _ = send_json("pick", &serde_json::json!({ "text": said }).to_string());
    }
}

// ---- the piece ---------------------------------------------------------------------------------------------------
//
// PhotoCraft is a Photoshop-sized editor: fifty-two tools, a hundred and fifty commands in nine menus, a dozen panels. In
// Autora's window (components/PhotoWindow.tsx) it is the picture alone (`screen_mode = "fullScreen"`, forced each frame): its menu
// bar, toolbox, options bar, status bar and panel dock are away, and every tool, panel and live command is in the page's right-click
// menu (docs/PANACEA-SPEC.md). Keyboard shortcuts are the editor's own and still work.
//
// What the menu asks for is done by the next frame's `pump` (which has the app), through the editor's own commands; `tick`, after the
// app ran, can only look at it, and says what the menu has now.

use photocraft_ui_egui::{menus, type_tool::autora as tools, Tool};

/// How long after the menu opened, or was last used, the tool's settings are told again as they change.
const TOOLS_MS: f64 = 60_000.0;

#[derive(Default)]
struct Rail {
    ctx: Option<egui::Context>,
    /// Every tool, panel and command, made once and kept (`catalogue`): asking the editor for its menus checks each of
    /// its ~800 commands, far too much to do every frame. Made again when the menu opens and after a command ran.
    catalogue: Option<std::rc::Rc<Catalogue>>,
    /// The page's menu is opening: say what is in it, at the next frame (which has the app).
    menu_wanted: bool,
    /// Where the right-click that opened it was, in CSS pixels of the frame.
    menu_at: Option<(f32, f32)>,
    /// Entries of the menu picked, by id, to do at the next frame.
    runs: Vec<String>,
    /// Settings changed in the menu, to do at the next frame; when the last one was and which run of changes it is part of.
    sets: Vec<serde_json::Value>,
    set_at: f64,
    set_run: u32,
    /// The tool's settings as last told to the page, and until when they are told again as they change (a menu is open).
    tools_told: String,
    tools_until: f64,
    /// A right-click opened the piece's menu: the editor's own menu it opened under the pointer is put away.
    quiet_native: bool,
    /// A gesture in which a right-click does something of its own (a transform box, the Pen's path, a polygon being
    /// drawn), as it stood before the app ran: then the right-click is the editor's, and the piece's menu stays shut.
    gesture: bool,
}

thread_local! {
    static RAIL: RefCell<Rail> = RefCell::new(Rail::default());
}

/// The tools of the editor in groups, in the order a person reaches for them (the menu's sections).
const TOOL_GROUPS: [(&str, &[Tool]); 6] = [
    ("Move and crop", &[Tool::Move, Tool::Crop, Tool::Slice, Tool::SliceSelect]),
    ("Selection tools", &[Tool::RectMarquee, Tool::EllipseMarquee, Tool::Lasso, Tool::PolygonLasso, Tool::MagneticLasso, Tool::MagicWand, Tool::QuickSelection, Tool::ObjectSelection]),
    ("Paint", &[Tool::Brush, Tool::Pencil, Tool::MixerBrush, Tool::Eraser, Tool::BackgroundEraser, Tool::MagicEraser, Tool::Gradient, Tool::PaintBucket]),
    ("Retouch", &[Tool::SpotHealing, Tool::Healing, Tool::Patch, Tool::ContentAwareMove, Tool::RedEye, Tool::CloneStamp, Tool::PatternStamp, Tool::HistoryBrush, Tool::Blur, Tool::Sharpen, Tool::Smudge, Tool::Dodge, Tool::Burn, Tool::Sponge]),
    ("Type and shapes", &[Tool::Type, Tool::VerticalType, Tool::Pen, Tool::PathSelection, Tool::DirectSelection, Tool::Rectangle, Tool::EllipseShape, Tool::Triangle, Tool::Polygon, Tool::Line, Tool::CustomShape]),
    ("Look and measure", &[Tool::Eyedropper, Tool::Ruler, Tool::Note, Tool::Count, Tool::Hand, Tool::RotateView, Tool::Zoom]),
];

/// An entry of the menu, whatever it is: what it is called and what it does.
#[derive(Clone)]
struct Item {
    id: String,
    label: String,
    act: Act,
}

#[derive(Clone)]
enum Act {
    Tool(Tool),
    Command(String),
}

fn tool_item(t: Tool) -> Item {
    Item { id: format!("t:{t:?}"), label: t.label().trim_end_matches(" Tool").to_string(), act: Act::Tool(t) }
}

fn command_item(id: &str, label: &str) -> Item {
    Item { id: format!("c:{id}"), label: label.trim_end_matches('…').to_string(), act: Act::Command(id.to_string()) }
}

/// Before the app runs: do what the menu asked for, and keep the editor's own chrome away.
fn rail_pump(app: &mut PhotocraftApp) {
    let (ctx, runs, quiet) = RAIL.with(|p| {
        let mut p = p.borrow_mut();
        (p.ctx.clone(), std::mem::take(&mut p.runs), std::mem::take(&mut p.quiet_native))
    });
    // The piece's menu opened on a right-click: the editor's own menu under the pointer (a tool's actions, the brush picker,
    // the layers there) is not a second menu beside it.
    if quiet {
        app.ui.canvas_tool_menu = None;
        app.ui.brush_picker = None;
        app.ui.layer_menu = None;
    }
    // What the piece's menu picked.
    for id in runs {
        let act = catalogue(app).find(&id).map(|i| i.act).or_else(|| id.strip_prefix("c:").map(|c| Act::Command(c.to_string())));
        match (act, ctx.as_ref()) {
            (Some(Act::Tool(t)), _) => app.ui.tool = t,
            (Some(Act::Command(c)), Some(ctx)) => {
                RAIL.with(|p| p.borrow_mut().catalogue = None);
                drop(menus::invoke(app, ctx, &c, serde_json::json!({})));
            }
            _ => {}
        }
    }
    let sets = RAIL.with(|p| std::mem::take(&mut p.borrow_mut().sets));
    if let (Some(ctx), false) = (ctx.as_ref(), sets.is_empty()) {
        let now = js_sys::Date::now();
        let run = RAIL.with(|p| {
            let mut p = p.borrow_mut();
            if now - p.set_at > 900.0 {
                p.set_run += 1;
            }
            p.set_at = now;
            p.tools_until = now + TOOLS_MS;
            p.set_run
        });
        for change in &sets {
            // One slider being dragged is one step to undo: the same setting, with no pause.
            let which: Vec<&str> = change.as_object().into_iter().flatten().flat_map(|(k, v)| std::iter::once(k.as_str()).chain(v.as_object().into_iter().flatten().map(|(k, _)| k.as_str()))).collect();
            tools::set(app, ctx, change, &format!("menu-{run}-{}", which.join("-")), per_css_px(ctx));
        }
    }
    tools::settle(app);
    let gesture = app.ui.transform.is_some() || app.ui.pen.is_some() || !app.ui.polygon.is_empty();
    RAIL.with(|p| p.borrow_mut().gesture = gesture);
    // The picture alone: everything else is in the menu.
    app.ui.view.screen_mode = "fullScreen".into();
}

/// How many of the editor's points are one CSS pixel of the frame. Usually 1 (or the device's ratio); inside some
/// phone browsers the canvas is drawn at half the page's resolution and a point is two CSS pixels: sizes are asked for in CSS
/// pixels, so a finger's reach is the same either way.
fn per_css_px(ctx: &egui::Context) -> f32 {
    let inner = window().and_then(|w| w.inner_width().ok()).and_then(|v| v.as_f64()).unwrap_or(0.0) as f32;
    if inner > 1.0 { ctx.content_rect().width() / inner } else { 1.0 }
}

/// One entry of the menu, and where it is listed.
struct Entry {
    item: Item,
    /// Which of `Catalogue::sections` it is listed under.
    section: usize,
    /// Whether a command could run when the list was made (tools and panels are asked each frame: that is cheap).
    enabled: bool,
}

/// Every tool, panel and live command the editor has, by section, in the order the menu shows them.
struct Catalogue {
    entries: Vec<Entry>,
    sections: Vec<String>,
}

impl Catalogue {
    fn find(&self, id: &str) -> Option<Item> {
        self.entries.iter().find(|e| e.item.id == id).map(|e| e.item.clone())
    }
}

fn build_catalogue(app: &PhotocraftApp) -> Catalogue {
    let mut all: Vec<(Item, String, bool)> = Vec::new();
    for (group, tools) in TOOL_GROUPS {
        for t in tools {
            all.push((tool_item(*t), group.to_string(), true));
        }
    }
    for m in menus::menu_items(app) {
        // The panels of the Window menu are the dock's, which is away: the tool's settings and the layers are in the page's menu.
        if m.label == "---" || m.id == "---" || m.path.first().is_some_and(|p| p == "Window") || !menus::is_live(&m.id) || m.id.starts_with("ui.") {
            continue;
        }
        let section = if m.path.is_empty() { "Other".to_string() } else { m.path.join(" › ") };
        all.push((command_item(&m.id, &m.label), section, m.enabled));
    }
    let mut sections: Vec<String> = Vec::new();
    let entries = all
        .into_iter()
        .map(|(item, section, enabled)| {
            let at = sections.iter().position(|s| *s == section).unwrap_or_else(|| {
                sections.push(section.clone());
                sections.len() - 1
            });
            Entry { item, section: at, enabled }
        })
        .collect();
    Catalogue { entries, sections }
}

/// The catalogue as last made, or made now when there is none.
fn catalogue(app: &PhotocraftApp) -> std::rc::Rc<Catalogue> {
    if let Some(c) = RAIL.with(|p| p.borrow().catalogue.clone()) {
        return c;
    }
    let c = std::rc::Rc::new(build_catalogue(app));
    RAIL.with(|p| p.borrow_mut().catalogue = Some(c.clone()));
    c
}

/// After the app ran: every tool is in the page's menu (the shared
/// right-click menu every piece of Panacea has, docs/PANACEA-SPEC.md). Here only the right-click on
/// the picture that opens the menu, told to the page with what the menu has now.
fn piece_frame(app: &PhotocraftApp, ctx: &egui::Context) {
    RAIL.with(|p| {
        p.borrow_mut().ctx.get_or_insert_with(|| ctx.clone());
    });
    // A finger that rests sends nothing, so the frame its hold is due in is asked for: here, since what is asked before a frame
    // begins (`fingers`) is dropped as it does.
    if let Some((_, since)) = FINGERS.with(|f| f.borrow().from) {
        let left = HOLD_MS - (js_sys::Date::now() - since);
        // Also when it fell due since this frame's input was read: the next one sees it.
        if left > -250.0 {
            ctx.request_repaint_after(Duration::from_millis(left.max(0.0) as u64 + 10));
        }
    }
    let k = per_css_px(ctx);
    let gesture = RAIL.with(|p| p.borrow().gesture);

    // A right-click on the picture opens the piece's menu there; one that is part of a gesture (a transform
    // box's modes, the Pen's path, a polygon's last point), stays the editor's.
    let (right, at) = ctx.input(|i| (i.pointer.secondary_clicked(), i.pointer.interact_pos()));
    if right && !gesture {
        if let Some(pos) = at {
            RAIL.with(|p| {
                let mut p = p.borrow_mut();
                p.menu_wanted = true;
                p.menu_at = Some((pos.x / k, pos.y / k));
                p.quiet_native = true;
            });
            ctx.request_repaint();
        }
    }
    // What the menu has now, when it is opening.
    let (wanted, menu_at) = RAIL.with(|p| {
        let mut p = p.borrow_mut();
        let w = std::mem::take(&mut p.menu_wanted);
        (w, p.menu_at.take())
    });
    if wanted {
        let all = std::rc::Rc::new(build_catalogue(app));
        RAIL.with(|p| p.borrow_mut().catalogue = Some(all.clone()));
        let tool = app.ui.tool;
        let (can_undo, can_redo) = app.session.active().map_or((false, false), |s| (s.history.can_undo(), s.history.can_redo()));
        let items: Vec<serde_json::Value> = all
            .entries
            .iter()
            .map(|e| {
                let enabled = match &e.item.act {
                    Act::Command(id) if id == "edit.undo" => can_undo,
                    Act::Command(id) if id == "edit.redo" => can_redo,
                    Act::Command(_) => e.enabled,
                    _ => true,
                };
                serde_json::json!({ "id": e.item.id, "label": e.item.label, "section": all.sections.get(e.section).cloned().unwrap_or_default(), "enabled": enabled })
            })
            .collect();
        let json = serde_json::json!({
            "at": menu_at.map(|(x, y)| serde_json::json!({ "x": x, "y": y })),
            "tool": tool_item(tool).id,
            "picture": app.session.active().is_some(),
            "canUndo": can_undo,
            "canRedo": can_redo,
            "selection": app.session.active().is_some_and(|s| s.doc.selection.is_some()),
            "items": items,
            "tools": tools::look(app),
        });
        drop(send_json("menu", &json.to_string()));
        RAIL.with(|p| {
            let mut p = p.borrow_mut();
            p.tools_told = json["tools"].to_string();
            p.tools_until = js_sys::Date::now() + TOOLS_MS;
        });
    } else if RAIL.with(|p| p.borrow().tools_until > js_sys::Date::now()) {
        // A typeface arriving, a slider's change, the words picked: the open menu shows it.
        let now = tools::look(app).to_string();
        if RAIL.with(|p| p.borrow().tools_told != now) {
            drop(send_json("tools", &now));
            RAIL.with(|p| p.borrow_mut().tools_told = now);
        }
    }
}

/// The fingers, before the editor reads the frame's raw input (eframe's raw input hook, patched in by build-photo.mjs).
pub fn raw_input(raw: &mut egui::RawInput) {
    fingers(raw);
}

// ---- fingers -----------------------------------------------------------------------------------------------------
// One finger is the tool's, as a mouse is. Resting where it came down, it is a right-click: the piece's menu opens there, as in
// every other window. Joined by a second, the two move and zoom the picture, whatever the tool in hand. From either until the
// last finger is lifted nothing is the tool's, and what it had begun (a brush's first dab) is put away.

/// How long a finger rests, and how far it may stray in CSS pixels: as in Documents (office/shim/touch.js).
const HOLD_MS: f64 = 450.0;
const SLOP: f32 = 10.0;

#[derive(Default)]
struct Fingers {
    /// How many there are, as the browser counts them.
    down: u32,
    /// One has just come down, as a pointer: the editor is run at once for that, before it is told it is a finger.
    landing: bool,
    /// Where one came down and when, while it has not strayed; and where it is.
    from: Option<(egui::Pos2, f64)>,
    at: egui::Pos2,
    /// They have all been lifted since: the next one is the tool's again.
    over: bool,
}
thread_local! {
    static FINGERS: RefCell<Fingers> = RefCell::default();
}

fn count_fingers(me: &web_sys::Window) {
    for name in ["touchstart", "touchend", "touchcancel"] {
        let count = Closure::<dyn FnMut(JsValue)>::new(|ev: JsValue| {
            let n = Reflect::get(&ev, &"touches".into()).ok().and_then(|t| Reflect::get(&t, &"length".into()).ok()).and_then(|v| v.as_f64());
            FINGERS.with(|f| {
                let mut f = f.borrow_mut();
                f.down = n.unwrap_or(0.0) as u32;
                f.landing &= f.down > 0;
            });
        });
        let _ = me.add_event_listener_with_callback_and_bool(name, count.as_ref().unchecked_ref(), true);
        count.forget();
    }
    let lands = Closure::<dyn FnMut(JsValue)>::new(|ev: JsValue| {
        if Reflect::get(&ev, &"pointerType".into()).ok().and_then(|t| t.as_string()).as_deref() == Some("touch") {
            FINGERS.with(|f| f.borrow_mut().landing = true);
        }
    });
    let _ = me.add_event_listener_with_callback_and_bool("pointerdown", lands.as_ref().unchecked_ref(), true);
    lands.forget();
}

fn fingers(raw: &mut egui::RawInput) {
    use egui::{Event, PointerButton, TouchPhase};
    let Some(ctx) = RAIL.with(|p| p.borrow().ctx.clone()) else { return };
    let k = per_css_px(&ctx);
    let now = js_sys::Date::now();
    let mut aside = tools::aside();
    let mut let_go = false;
    let held = FINGERS.with(|f| {
        let mut f = f.borrow_mut();
        if f.over {
            f.over = false;
            aside = false;
        }
        for e in &raw.events {
            let Event::Touch { phase, pos, .. } = e else { continue };
            f.landing = false;
            match phase {
                TouchPhase::Start => (f.from, f.at) = ((f.down <= 1).then_some((*pos, now)), *pos),
                TouchPhase::Move if f.from.is_some_and(|(p, _)| p.distance(*pos) > SLOP * k) => f.from = None,
                TouchPhase::Move => f.at = *pos,
                TouchPhase::End | TouchPhase::Cancel => f.from = None,
            }
        }
        if f.down > 1 && !aside {
            (aside, let_go, f.from) = (true, true, None);
        }
        let gesture = RAIL.with(|p| p.borrow().gesture);
        let mut held = None;
        if let Some((pos, since)) = f.from {
            // Over the picture, not over a dialog or the layers, whose own controls it may be on.
            let picture = ctx.layer_id_at(pos).is_none_or(|l| l.order == egui::Order::Background);
            if aside || gesture || !picture {
            } else if now - since >= HOLD_MS {
                (aside, let_go, f.from) = (true, true, None);
                held = Some(pos);
            }
        }
        tools::set_rests(f.landing || f.from.is_some());
        f.over = aside && f.down == 0;
        if f.over {
            ctx.request_repaint();
        }
        held
    });
    tools::set_aside(aside);
    if let Some(pos) = held {
        RAIL.with(|p| {
            let mut p = p.borrow_mut();
            p.menu_wanted = true;
            p.menu_at = Some((pos.x / k, pos.y / k));
        });
        if let Some(nav) = window().and_then(|w| Reflect::get(&w, &"navigator".into()).ok()) {
            if let Some(vibrate) = Reflect::get(&nav, &"vibrate".into()).ok().and_then(|v| v.dyn_into::<js_sys::Function>().ok()) {
                let _ = vibrate.call1(&nav, &10.into());
            }
        }
    }
    if aside {
        raw.events.retain(|e| !matches!(e, Event::PointerMoved(_) | Event::PointerButton { button: PointerButton::Primary, .. }));
        if let_go {
            // The editor is not left thinking the finger still presses; the canvas takes nothing from it (tools.rs, `aside`).
            let pos = FINGERS.with(|f| f.borrow().at);
            raw.events.push(Event::PointerButton { pos, button: PointerButton::Primary, pressed: false, modifiers: egui::Modifiers::NONE });
        }
    }
}
