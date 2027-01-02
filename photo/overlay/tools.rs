//! Autora's own: the settings of the tool in hand, for the piece's menu (docs/PANACEA-SPEC.md, S-M3).
//!
//! PhotoCraft has them in its option bar and its Character panel, which are away when it is a piece of Panacea. So the page is told
//! what they are (`look`) and says which one the person changed (`set`); what each tool shows, and in which words, is the page's
//! (src/lib/photoTools.ts). Built into crates/ui-egui as `type_tool::autora`, since the words' settings are that module's own.

use std::cell::Cell;

use serde_json::{Value, json};

use super::*;
use crate::state::Tool;

thread_local! {
    /// The fingers on the glass are not the tool's (photo/overlay/autora.rs, `fingers`): the menu opened under one that rested, or
    /// two are moving and zooming the picture. The canvas leaves the tool alone until they are lifted.
    static ASIDE: Cell<bool> = const { Cell::new(false) };
}
pub fn aside() -> bool {
    ASIDE.get()
}
pub fn set_aside(on: bool) {
    ASIDE.set(on);
}

/// The "Rasterize?" question a finger's press on a text, shape or fill layer asks, kept until the finger has said what it is:
/// painting (it strayed, or was lifted), and it is asked; the menu or a zoom (`aside`), and it is not.
type Question = (crate::rasterize_prompt::Kind, photocraft_doc::LayerId, Tool, [f64; 3]);
thread_local! {
    static RESTS: Cell<bool> = const { Cell::new(false) };
    static QUESTION: Cell<Option<Question>> = const { Cell::new(None) };
}
/// A finger is where it came down, and may yet be a hold or the first of two.
pub fn set_rests(on: bool) {
    RESTS.set(on);
}
/// Whether the question waits for the finger.
pub fn ask_later(q: Question) -> bool {
    if RESTS.get() {
        QUESTION.set(Some(q));
    }
    RESTS.get()
}
/// The question to ask now, if there is one and the finger turned out to paint.
pub fn question() -> Option<Question> {
    if RESTS.get() {
        return None;
    }
    QUESTION.take().filter(|_| !aside())
}

/// How much smaller a dialog is drawn so that the whole of it is in the window: PhotoCraft's are laid out for a desktop, and on a
/// phone their Cancel was past the edge. By its size a frame ago; the first is an invisible one that only measures it.
pub fn dialog_fit(ctx: &egui::Context, id: egui::Id) -> f32 {
    let screen = ctx.content_rect().size();
    ctx.data(|d| d.get_temp::<egui::Vec2>(id.with("autora-size"))).map_or(1.0, |s| (screen.x / (s.x + 16.0)).min(screen.y / (s.y + 16.0)).clamp(0.3, 1.0))
}
/// The room it is laid out in: the window as large as it is to something drawn that much smaller.
pub fn dialog_room(ctx: &egui::Context, fit: f32) -> egui::Rect {
    let screen = ctx.content_rect();
    egui::Rect::from_min_size(screen.min, screen.size() / fit)
}
/// Draw it so. Answers how a place in it becomes a place in the window.
pub fn dialog_drawn(ctx: &egui::Context, id: egui::Id, dialog: &egui::Response, fit: f32) -> egui::emath::TSTransform {
    ctx.data_mut(|d| d.insert_temp(id.with("autora-size"), dialog.rect.size()));
    let to_window = egui::emath::TSTransform::new(ctx.content_rect().min.to_vec2() * (1.0 - fit), fit);
    ctx.set_transform_layer(dialog.layer_id, to_window);
    to_window
}

fn typing(tool: Tool) -> bool {
    matches!(tool, Tool::Type | Tool::VerticalType)
}

/// The layer of words that have only been begun: a press with the Text tool, and nothing written yet. The editor drops it when the
/// writing ends so; until then it is not part of the picture that is kept.
pub fn begun(app: &PhotocraftApp) -> Option<LayerId> {
    let ed = app.ui.text_edit.as_ref().filter(|e| e.created)?;
    let id = LayerId(ed.layer);
    current_text(app, id).is_some_and(|t| t.trim().is_empty()).then_some(id)
}

/// The words' look: the picked words', the picked type layer's, or, with the Type tool in hand, what the next words will have.
fn words(app: &PhotocraftApp) -> Value {
    let o = &app.ui.tool_options;
    let at = styles_at(app);
    if at.is_none() && !typing(app.ui.tool) {
        return Value::Null;
    }
    let (font, style, size, colour, align, line, spacing, under, caps) = match &at {
        Some((c, p)) => {
            let rgb = c.color.to_rgb();
            let k = shown_scale(app);
            let style = selected_style(c);
            (
                c.font_family.clone(),
                if style.is_empty() { "Regular".to_string() } else { style },
                c.size_pt * k,
                hex([rgb[0], rgb[1], rgb[2], 1.0]),
                serde_json::to_value(p.align).unwrap_or_default().as_str().unwrap_or("left").to_lowercase(),
                c.leading_pt.map_or(p.auto_leading, |l| l / c.size_pt.max(0.01)),
                c.tracking,
                c.underline,
                c.caps == photocraft_doc::text::Caps::AllCaps,
            )
        }
        None => (o.type_font.clone(), o.type_style.clone(), o.type_size, hex(app.session.tools.foreground), o.type_align.clone(), 1.2, 0.0, false, false),
    };
    json!({
        "styles": styles(&font), "font": font, "fontStyle": style, "size": size, "color": colour, "align": align,
        "line": line, "tracking": spacing, "underline": under, "allCaps": caps, "placed": at.is_some(),
    })
}

/// How many pixels across a preset's small picture is: shown at 28, sharp on a screen with two to one.
const THUMB: u32 = 56;

thread_local! {
    /// The small pictures made so far: the menu asks what there is many times a second while it is open.
    static THUMBS: std::cell::RefCell<std::collections::HashMap<String, Option<String>>> = std::cell::RefCell::default();
}

fn thumb(key: String, make: impl FnOnce() -> Option<Vec<u8>>) -> Option<String> {
    use base64::Engine as _;
    if let Some(had) = THUMBS.with(|t| t.borrow().get(&key).cloned()) {
        return had;
    }
    let made = make().map(|png| format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(png)));
    THUMBS.with(|t| t.borrow_mut().insert(key, made.clone()));
    made
}

/// A shape, filled with a grey that shows on light and on dark.
fn shape_thumb(p: &photocraft_engine::presets::shapes::ShapePreset) -> Option<String> {
    let bounds = p.path.control_bounds();
    thumb(format!("shape {} {bounds:?} {}", p.name, p.path.subpaths.len()), || {
        let idx: Vec<u8> = photocraft_engine::presets::shapes::thumbnail(&p.path, THUMB).iter().map(|c| u8::from(*c >= 0.5)).collect();
        photocraft_codecs::encode_png_indexed(THUMB, THUMB, &idx, &[[0, 0, 0], [128, 132, 144]], Some(0)).ok()
    })
}

/// A pattern, repeated as it will be when it is painted.
fn pattern_thumb(p: &photocraft_doc::Pattern) -> Option<String> {
    thumb(format!("pattern {}", p.id), || {
        let (w, h) = (p.width.max(1), p.height.max(1));
        // A small one at its own size, over and over; a big one made to fit.
        let step = (w.max(h) as f32 / THUMB as f32).max(1.0);
        let mut colours: Vec<[u8; 3]> = Vec::new();
        let mut idx = Vec::with_capacity((THUMB * THUMB) as usize);
        for y in 0..THUMB {
            for x in 0..THUMB {
                let at = ((x as f32 * step) as u32 % w, (y as f32 * step) as u32 % h);
                let c = photocraft_raster::to_rgba(&p.surface.format(), &p.surface.pixel(at.0 as i32, at.1 as i32));
                // Over white, six steps of each colour: at most 216 in all.
                let c = [0, 1, 2].map(|i| ((c[i] * c[3] + 1.0 - c[3]).clamp(0.0, 1.0) * 5.0).round() as u8 * 51);
                let i = colours.iter().position(|k| *k == c).unwrap_or_else(|| {
                    colours.push(c);
                    colours.len() - 1
                });
                idx.push(i as u8);
            }
        }
        photocraft_codecs::encode_png_indexed(THUMB, THUMB, &idx, &colours, None).ok()
    })
}

/// What the tool in hand can be given to choose from, by name: the editor's own presets. A gradient comes with its colours, a shape and a
/// pattern with a small picture, to be drawn beside the name.
fn presets(app: &PhotocraftApp) -> Value {
    let s = &app.session;
    let named = |n: &str| json!({ "name": n });
    let ramp = |g: &photocraft_engine::presets::gradients::GradientPreset| {
        let stops = g.resolve(s.tools.foreground, s.tools.background);
        (0..=8).map(|i| hex(photocraft_algo::paint::sample_stops(&stops, i as f32 / 8.0))).collect::<Vec<_>>()
    };
    match app.ui.tool {
        Tool::Gradient => json!({
            "kind": "gradient", "now": s.presets.gradient.name,
            "groups": s.presets.gradients.iter().map(|g| json!({ "name": g.name, "items": g.items.iter().map(|p| json!({ "name": p.name, "colours": ramp(p) })).collect::<Vec<_>>() })).collect::<Vec<_>>(),
        }),
        Tool::CustomShape => json!({
            "kind": "shape", "now": app.ui.presets_ui.shape(),
            "groups": photocraft_engine::presets::shapes::all_groups(s).iter().map(|g| json!({ "name": g.name, "items": g.items.iter().map(|p| json!({ "name": p.name, "thumb": shape_thumb(p) })).collect::<Vec<_>>() })).collect::<Vec<_>>(),
        }),
        Tool::PatternStamp | Tool::PaintBucket => json!({
            "kind": "pattern", "now": photocraft_engine::presets::patterns::current(s).or(s.patterns.items.first()).map(|p| p.display_name().to_string()),
            "groups": [{ "name": "", "items": s.patterns.items.iter().map(|p| json!({ "name": p.display_name(), "thumb": pattern_thumb(p) })).collect::<Vec<_>>() }],
        }),
        t if t.is_brushlike() => json!({
            "kind": "brush", "now": Value::Null,
            "groups": [{ "name": "", "items": s.tools.presets.iter().map(|p| named(&p.name)).collect::<Vec<_>>() }],
        }),
        _ => Value::Null,
    }
}

/// The layers, as they lie: the top one first, what is in a group under it. Each with its number, its name, whether it shows, and whether
/// it is picked; and how the one that is worked on mixes with what is under it.
fn layers(app: &PhotocraftApp) -> Value {
    fn walk(list: &[photocraft_doc::Layer], depth: u32, picked: &dyn Fn(LayerId) -> bool, out: &mut Vec<Value>) {
        for l in list.iter().rev() {
            out.push(json!({ "id": l.id.0, "name": l.name, "depth": depth, "shown": l.visible, "on": picked(l.id) }));
            walk(l.children().unwrap_or_default(), depth + 1, picked, out);
        }
    }
    let Some(st) = app.session.active() else { return Value::Null };
    let mut items = Vec::new();
    walk(&st.doc.layers, 0, &|id| st.active_layer == Some(id) || st.selected_layers.contains(&id), &mut items);
    let now = st.active_layer.and_then(|id| st.doc.layer(id));
    json!({
        "items": items,
        "now": now.map(|l| json!({ "id": l.id.0, "name": l.name, "opacity": l.opacity, "blend": l.blend.label(), "locked": l.locks.all })),
        "blends": photocraft_color::BlendMode::LAYER_MODES.iter().map(|m| m.label()).collect::<Vec<_>>(),
    })
}

/// Everything the menu's settings are drawn from.
pub fn look(app: &PhotocraftApp) -> Value {
    let b = &app.session.tools.brush;
    json!({
        "tool": format!("t:{:?}", app.ui.tool),
        "options": app.ui.tool_options,
        "brush": {
            "size": b.size, "hardness": b.hardness, "opacity": b.opacity, "flow": b.flow, "smoothing": { "amount": b.smoothing.amount }, "mode": b.mode,
            "pressureSize": b.pressure_size, "pressureOpacity": b.pressure_opacity,
            "mixer": { "wet": b.mixer.wet, "load": b.mixer.load, "mix": b.mixer.mix, "flow": b.mixer.flow },
        },
        "colour": hex(app.session.tools.foreground),
        "join": app.ui.selection_mode,
        "cropping": app.ui.crop_rect.is_some(),
        "shaping": app.ui.transform.is_some(),
        "writing": app.ui.text_edit.is_some(),
        "source": app.ui.clone_source.is_some(),
        "words": words(app),
        "presets": presets(app),
        "layers": layers(app),
    })
}

/// The tool in hand gets its own brush back (the editor keeps one per tool), as its option bar would have seen to.
pub fn settle(app: &mut PhotocraftApp) {
    crate::paint_mouse::sync_tool_brush(app);
}

fn rgb(v: &Value) -> Option<[f32; 4]> {
    let s = v.as_str()?.strip_prefix('#').filter(|s| s.len() == 6)?;
    let n = u32::from_str_radix(s, 16).ok()?;
    let part = |at: u32| ((n >> at) & 255) as f32 / 255.0;
    Some([part(16), part(8), part(0), 1.0])
}

/// One of them, changed in the menu. `step`: changes that carry the same one are one step to undo (a slider being dragged).
/// `k`: how many of the editor's points one of the page's pixels is.
pub fn set(app: &mut PhotocraftApp, ctx: &egui::Context, change: &Value, step: &str, k: f32) {
    if let Some(patch) = change.get("options").and_then(Value::as_object) {
        let before = app.ui.tool_options.clone();
        let mut all = serde_json::to_value(&before).unwrap_or_default();
        for (k, v) in patch {
            if let Some(slot) = all.get_mut(k) {
                *slot = v.clone();
            }
        }
        // A value of the wrong kind changes nothing.
        if let Ok(next) = serde_json::from_value(all) {
            app.ui.tool_options = next;
            crate::gradient_ui::options_changed(app, &before);
        }
    }
    if let Some(patch) = change.get("brush") {
        let _ = app.run("tools.setBrush", json!({ "brush": patch, "coalesce": step }));
    }
    if let Some(n) = change.get("join").and_then(Value::as_u64) {
        app.ui.selection_mode = n.min(3) as u8;
    }
    if let Some(c) = change.get("colour").and_then(rgb) {
        app.session.tools.foreground = c;
    }
    if let Some(name) = change.get("preset").and_then(Value::as_str) {
        let _ = match app.ui.tool {
            Tool::Gradient => app.run("gradient.presets.select", json!({ "gradient": name, "preset": name })),
            Tool::PatternStamp | Tool::PaintBucket => app.run("pattern.presets.select", json!({ "pattern": name })),
            Tool::CustomShape => {
                app.ui.presets_ui.custom_shape = name.to_string();
                Ok(Value::Null)
            }
            _ => app.run("tools.setBrush", json!({ "preset": name })),
        };
    }
    if let Some(w) = change.get("words").and_then(Value::as_object) {
        set_words(app, ctx, w, step);
    }
    if let Some(l) = change.get("layer").and_then(Value::as_object) {
        // The editor's own commands, each one step to undo; a slider being dragged is one.
        let _ = match l.get("do").and_then(Value::as_str) {
            Some("pick") => app.run("layer.select", json!({ "layer": l.get("id"), "mode": if l.get("more") == Some(&Value::Bool(true)) { "toggle" } else { "replace" } })),
            Some("new") => app.run("layer.new.layer", json!({})),
            Some("delete") => app.run("layer.delete", json!({})),
            Some("up") => app.run("layer.arrange.bringForward", json!({})),
            Some("down") => app.run("layer.arrange.sendBackward", json!({})),
            _ => {
                let mut p = l.clone();
                p.insert("coalesce".into(), json!(step));
                app.run("layer.setProps", Value::Object(p))
            }
        };
    }
    match change.get("do").and_then(Value::as_str) {
        Some("crop") => crate::canvas::commit_crop(app),
        Some("uncrop") => {
            app.ui.crop_rect = None;
            app.ui.crop_angle = 0.0;
        }
        Some("shape") => crate::transform_tool::commit(app),
        Some("unshape") => crate::transform_tool::cancel(app),
        Some("write") => commit(app),
        // Clone and Heal copy from the place the menu was opened at: Alt+click for a hand with no keyboard.
        Some("source") => {
            let at = |i: usize| change.get("at").and_then(|a| a.get(i)).and_then(Value::as_f64).map(|v| v as f32 * k);
            if let (Some(x), Some(y), Some(xf)) = (at(0), at(1), ViewXform::active(app)) {
                let [x, y] = xf.to_doc(Pos2::new(x, y));
                crate::retouch_ui::set_source(app, x, y);
            }
        }
        _ => {}
    }
}

fn set_words(app: &mut PhotocraftApp, ctx: &egui::Context, w: &serde_json::Map<String, Value>, step: &str) {
    let mut p = json!({ "coalesce": step });
    if let Some(font) = w.get("font").and_then(Value::as_str) {
        photocraft_text::served::request(font);
        let have = styles(font);
        let was = app.ui.tool_options.type_style.clone();
        let style = if have.contains(&was) { was } else { have.iter().find(|s| *s == "Regular").or(have.first()).cloned().unwrap_or_else(|| "Regular".into()) };
        app.ui.tool_options.type_font = font.to_string();
        app.ui.tool_options.type_style = style.clone();
        p["font"] = json!(font);
        p["fontStyle"] = json!(style);
    }
    if let Some(style) = w.get("fontStyle").and_then(Value::as_str) {
        app.ui.tool_options.type_style = style.to_string();
        p["fontStyle"] = json!(style);
    }
    if let Some(size) = w.get("size").and_then(Value::as_f64).filter(|v| (1.0..=1296.0).contains(v)) {
        app.ui.tool_options.type_size = size as f32;
        p["size"] = json!(size / f64::from(shown_scale(app)));
    }
    if let Some(c) = w.get("color").and_then(rgb) {
        if target(app).is_none() {
            app.session.tools.foreground = c;
        }
        p["color"] = json!(hex(c));
    }
    if let Some(align) = w.get("align").and_then(Value::as_str) {
        app.ui.tool_options.type_align = align.to_string();
        p["align"] = json!(align);
    }
    if let Some(line) = w.get("line").and_then(Value::as_f64) {
        let size = styles_at(app).map_or(app.ui.tool_options.type_size, |(c, _)| c.size_pt);
        p["leading"] = json!(f64::from(size) * line.clamp(0.5, 4.0));
    }
    if let Some(v) = w.get("tracking").and_then(Value::as_f64) {
        p["tracking"] = json!(v);
    }
    if let Some(on) = w.get("underline").and_then(Value::as_bool) {
        p["underline"] = json!(on);
    }
    if let Some(on) = w.get("allCaps").and_then(Value::as_bool) {
        p["caps"] = json!(if on { "allCaps" } else { "normal" });
    }
    apply(app, ctx, p);
}
