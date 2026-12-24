/**
 * Builds what Autora Photo runs: PhotoCraft's editor (a Rust app that runs in the browser as WebAssembly) and its
 * headless command line, from the commit pinned in photo/PIN.json, into dist/photo/.
 *
 *   node scripts/build-photo.mjs [--no-cli | --only-cli] [--targets=x86_64-unknown-linux-musl,aarch64-unknown-linux-musl]
 *
 *   dist/photo/web/            the editor, a static site (served at /autora-photo by server/photodesk.ts)
 *   dist/photo/native/photocraft-cli[-x64|-arm64]   the command line the agent's photo_* tools run
 *   dist/photo/LICENSE-*, NOTICE
 *
 * photo/overlay/autora.rs is laid over the web app: it is how the window and the editor talk (postMessage; see the
 * file). Small patches to PhotoCraft's own web.rs, main.rs, widgets.rs and dialogs.rs hook it in; each is checked, so a pin that moves
 * them fails here, loudly, rather than building an editor with no wire.
 *
 * Nothing here is required to run Autora: without the build the photo tools say so. So a machine with no network or no
 * Rust still builds the rest.
 *
 * Without --targets the command line is built for this machine. With them it is cross-built for each Linux target,
 * static, one per CPU, through `cargo zigbuild` (as the Office engine is; see scripts/build-office.mjs).
 *
 * --only-cli skips the editor, so a Docker stage with Rust and Zig and no trunk can build just the command line.
 * --no-cli skips the command line, for a stage that builds only the editor.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pin = JSON.parse(fs.readFileSync(path.join(root, "photo/PIN.json"), "utf8"));
const out = path.join(root, "dist/photo");
const src = path.join(root, ".cache/photo/photocraft");

const args = process.argv.slice(2);
const onlyCli = args.includes("--only-cli");
const wantCli = !args.includes("--no-cli");
const wantWeb = !onlyCli;
const targets = (args.find((a) => a.startsWith("--targets="))?.slice(10) ?? "")
  .split(",").map((t) => t.trim()).filter((t) => /^[a-z0-9_-]+$/.test(t));

const log = (m) => console.log(`[photo] ${m}`);
function run(cmd, a, opts = {}) {
  const r = spawnSync(cmd, a, { stdio: "inherit", ...opts, env: { ...process.env, ...(opts.env ?? {}) } });
  if (r.status !== 0) throw new Error(`${cmd} ${a.join(" ")} failed (${r.status ?? r.signal})`);
}
const has = (cmd, a = ["--version"]) => spawnSync(cmd, a, { stdio: "ignore" }).status === 0;

/** The overlay is part of what was built: change it and it builds again. */
const recipe = createHash("sha1");
for (const f of ["autora.rs", "tools.rs"]) recipe.update(fs.readFileSync(path.join(root, "photo/overlay", f)));
const caret = fs.readFileSync(path.join(root, "src/frames/caret.js"), "utf8");
recipe.update(caret);
recipe.update(fs.readFileSync(fileURLToPath(import.meta.url)));
const marker = `${pin.sha}:${recipe.digest("hex").slice(0, 12)}${wantWeb ? ":web" : ""}${wantCli ? ":cli" : ""}:${targets.join("+")}`;
const stamp = path.join(out, "BUILT");
if (!onlyCli && fs.existsSync(stamp) && fs.readFileSync(stamp, "utf8").trim() === marker && fs.existsSync(path.join(out, "web/index.html"))) {
  log(`up to date (${pin.sha.slice(0, 8)})`);
  process.exit(0);
}

/** Replace `from` with `to` in a file, once; it must be there. */
function patch(file, from, to) {
  const text = fs.readFileSync(file, "utf8");
  if (text.includes(to)) return;
  if (!text.includes(from)) throw new Error(`${path.relative(src, file)} no longer has the text the Autora overlay hooks into:\n${from}`);
  fs.writeFileSync(file, text.replace(from, to));
}

/** Lay the overlay over a clean checkout of the web app. */
function overlay() {
  const web = path.join(src, "apps/photocraft-web");
  fs.copyFileSync(path.join(root, "photo/overlay/autora.rs"), path.join(web, "src/autora.rs"));
  // The editor focuses its canvas as it starts: not while the person is writing somewhere else (src/frames/caret.js).
  patch(path.join(web, "index.html"), "  <title>PhotoCraft</title>\n", `  <title>PhotoCraft</title>\n  <script>\n${caret}  </script>\n`);
  // The phone's editor (autora.rs) asks the editor's own commands, which take JSON.
  patch(path.join(web, "Cargo.toml"), "log = { workspace = true }\n", "log = { workspace = true }\nserde_json = { workspace = true }\n");
  patch(path.join(web, "src/main.rs"), "#[cfg(target_arch = \"wasm32\")]\nmod web;", "#[cfg(target_arch = \"wasm32\")]\nmod autora;\n#[cfg(target_arch = \"wasm32\")]\nmod web;");
  const webrs = path.join(web, "src/web.rs");
  // The wire is opened once the app is made.
  patch(webrs, "                    listen_pen(&pen_target, app.stylus.feed.clone());", "                    listen_pen(&pen_target, app.stylus.feed.clone());\n                    crate::autora::start(&cc.egui_ctx);");
  // What the page sent is opened before the app runs, and what the person did is sent after.
  patch(webrs, "        self.serve_fonts(ctx);\n        self.app.logic(ctx, frame);", "        self.serve_fonts(ctx);\n        crate::autora::pump(&mut self.app, &self.inbox);\n        self.app.logic(ctx, frame);\n        crate::autora::tick(&self.app, ctx);");
  // A saved file goes to the page, which offers it: a frame cannot start a download itself.
  patch(webrs, "fn download(path: &str, bytes: &[u8]) -> Result<(), String> {\n", "fn download(path: &str, bytes: &[u8]) -> Result<(), String> {\n    if crate::autora::framed() {\n        return crate::autora::file(path, bytes);\n    }\n");
  // The agent's hand (Visible work) is input of the editor's own: its moves, presses and keys join the frame's raw input.
  patch(webrs, "    fn ui(&mut self, ui: &mut egui::Ui, frame: &mut eframe::Frame) {\n        self.app.ui(ui, frame);\n    }\n}", "    fn ui(&mut self, ui: &mut egui::Ui, frame: &mut eframe::Frame) {\n        self.app.ui(ui, frame);\n    }\n\n    fn raw_input_hook(&mut self, _ctx: &egui::Context, raw_input: &mut egui::RawInput) {\n        crate::autora::raw_input(raw_input);\n    }\n}");
  // Where a dialog's OK is, for the hand to click, and what pressing it said, for the hand to report.
  const ui = path.join(src, "crates/ui-egui/src");
  patch(path.join(ui, "widgets.rs"), "                if r.clicked() {\n                    hit = Some(b.role);\n                }\n", "                if r.clicked() {\n                    hit = Some(b.role);\n                }\n                if b.role == ButtonRole::Default {\n                    let at = ui.ctx().layer_transform_to_global(ui.layer_id()).map_or(r.rect, |t| t.mul_rect(r.rect));\n                    ui.ctx().data_mut(|d| d.insert_temp(egui::Id::new(\"autora-dialog-ok\"), at));\n                }\n");
  patch(path.join(ui, "dialogs.rs"), "            Some(true) => {\n                let _ = confirm(app, d.id);\n            }", "            Some(true) => {\n                let said = confirm(app, d.id).err();\n                ctx.data_mut(|m| m.insert_temp(egui::Id::new(\"autora-dialog-result\"), said));\n            }");
  // A dialog wider or taller than the piece (every one of them, on a phone) is drawn smaller, whole (tools.rs, `dialog_fit`).
  patch(path.join(ui, "dialogs.rs"), "        let mut sizing = false;\n", "        let mut sizing = false;\n        let fit = crate::type_tool::autora::dialog_fit(ctx, id);\n        let window = crate::type_tool::autora::dialog_room(ctx, fit);\n");
  patch(path.join(ui, "dialogs.rs"), "egui::Modal::new(id).area(area)", "egui::Modal::new(id).area(area.constrain_to(window))");
  patch(path.join(ui, "dialogs.rs"), "        shown.push(if color_picker { modal.response.rect } else { modal.inner });\n", "        let to_window = crate::type_tool::autora::dialog_drawn(ctx, id, &modal.response, fit);\n        shown.push(to_window.mul_rect(if color_picker { modal.response.rect } else { modal.inner }));\n");
  patch(path.join(ui, "dialogs.rs"), "            let screen = ctx.content_rect();\n            // Keep the whole dialog", "            let screen = window;\n            // Keep the whole dialog");
  // "This type layer must be rasterized before proceeding", under the title PhotoCraft: in the menu's own words (Turn into pixels).
  const asks = path.join(ui, "rasterize_prompt.rs");
  patch(asks, 'f.insert("__label".into(), json!("PhotoCraft"));', 'f.insert("__label".into(), json!("Turn into pixels"));');
  for (const [from, to] of [
    ["This type layer must be rasterized before proceeding. Its text will no longer be editable. Rasterize the type?", "These words are still text. To paint on them they are turned into pixels, and can no longer be edited as text."],
    ["This shape layer must be rasterized before proceeding. It will no longer be editable as a shape. Rasterize the shape?", "This is still a shape. To paint on it, it is turned into pixels, and can no longer be edited as a shape."],
    ["This Smart Object must be rasterized before proceeding. Its contents will no longer be editable. Rasterize the Smart Object?", "This layer still holds its original. To paint on it, it is turned into pixels, and the original can no longer be edited on its own."],
    ["This fill layer must be rasterized before proceeding. Its fill content will no longer be editable. Rasterize the layer?", "This layer is a fill. To paint on it, it is turned into pixels, and its colour or pattern can no longer be changed."],
  ]) patch(asks, `"${from}"`, `"${to}"`);
  // The ground round the picture is Autora's (the overlay sets it as the editor's own preference) with the editor's panels away too, not black.
  patch(path.join(ui, "lib.rs"), "let backdrop = if chrome { prefs_ui::pasteboard_color(self).unwrap_or(t.canvas) } else { egui::Color32::BLACK };", "let backdrop = prefs_ui::pasteboard_color(self).unwrap_or(if chrome { t.canvas } else { egui::Color32::BLACK });");
  // The settings of the tool in hand, for the piece's menu (photo/overlay/tools.rs): the option bar they were in is away.
  fs.copyFileSync(path.join(root, "photo/overlay/tools.rs"), path.join(ui, "autora_tools.rs"));
  patch(path.join(ui, "type_tool.rs"), "use crate::state::TextEdit;\n", "use crate::state::TextEdit;\n\n#[path = \"autora_tools.rs\"]\npub mod autora;\n");
  // A press with the Text tool gives a caret, not the words "Lorem Ipsum" on the person's picture.
  patch(path.join(ui, "type_tool.rs"), 'pub const PLACEHOLDER: &str = "Lorem Ipsum";', 'pub const PLACEHOLDER: &str = "";');
  // Fingers that are not the tool's (photo/overlay/autora.rs, `fingers`): two move and zoom the picture, and nothing is painted.
  patch(path.join(ui, "canvas.rs"), "    let wheel = crate::wheel_nav::read(&ctx, app.session.prefs().general.zoom_with_scroll_wheel);\n", `    let wheel = if crate::type_tool::autora::aside() {
        if let Some(m) = ctx.input(|i| i.multi_touch()) {
            let nz = crate::zoom_levels::clamp(view.zoom * m.zoom_delta, view.doc_size);
            if nz != view.zoom {
                zoom_about(&mut view, &xf, m.center_pos, nz, false);
            }
            let d = xf.unmap_vec(m.translation_delta) / view.zoom;
            view.center[0] -= d.x;
            view.center[1] -= d.y;
        }
        None
    } else {
        crate::wheel_nav::read(&ctx, app.session.prefs().general.zoom_with_scroll_wheel)
    };
`);
  patch(path.join(ui, "canvas.rs"), "        let mut buttons = crate::paint_mouse::canvas_buttons(app, &response, tool);\n", `        let mut buttons = crate::paint_mouse::canvas_buttons(app, &response, tool);
        if crate::type_tool::autora::aside() {
            (buttons.started, buttons.dragged, buttons.stopped, buttons.clicked) = (false, false, false, false);
            (app.drag, app.press_stroke) = (None, false);
        }
        if let Some((kind, layer, tool, at)) = crate::type_tool::autora::question() {
            crate::rasterize_prompt::open(app, kind, layer, tool, at);
        }
`);
  // A finger's press is not painting yet: "This type layer must be rasterized" waits until it is (tools.rs, `ask_later`).
  patch(path.join(ui, "rasterize_prompt.rs"), "    if !app.ui.dialogs.iter().any(|d| owns(&d.fields)) {\n", "    if !app.ui.dialogs.iter().any(|d| owns(&d.fields)) && !crate::type_tool::autora::ask_later((kind, layer, tool, [x, y, f64::from(pressure)])) {\n");
  // No graphics card (a small server's browser draws WebGL in software): straight to the CPU renderer, with no "Switched to
  // CPU rendering" dialog and no GPU canvas on a software adapter, which is slower than the CPU compositor.
  patch(path.join(ui, "gpu_status.rs"), "    let Some(reason) = app.ui.gpu_fallback_notice.clone() else { return };\n", "    if app.ui.gpu_fallback_notice.take().is_some() {\n        return;\n    }\n    let Some(reason) = app.ui.gpu_fallback_notice.clone() else { return };\n");
  patch(webrs, "                        && !force_cpu\n", "                        && !force_cpu\n                        && rs.adapter.get_info().device_type != eframe::wgpu::DeviceType::Cpu\n");
}

try {
  if (!has("git")) throw new Error("git is not installed");
  fs.mkdirSync(src, { recursive: true });
  const head = spawnSync("git", ["-C", src, "rev-parse", "HEAD"], { encoding: "utf8" });
  if (head.status !== 0 || head.stdout.trim() !== pin.sha) {
    log(`fetching ${pin.repo} @ ${pin.sha.slice(0, 8)}`);
    if (!fs.existsSync(path.join(src, ".git"))) run("git", ["init", "-q", src]);
    spawnSync("git", ["-C", src, "remote", "remove", "origin"], { stdio: "ignore" });
    run("git", ["-C", src, "remote", "add", "origin", pin.repo]);
    run("git", ["-C", src, "fetch", "-q", "--depth", "1", "origin", pin.sha], { env: { GIT_LFS_SKIP_SMUDGE: "1" } });
    run("git", ["-C", src, "checkout", "-q", "-f", "FETCH_HEAD"], { env: { GIT_LFS_SKIP_SMUDGE: "1" } });
  }
  // A clean tree each time, so the patches apply to PhotoCraft's own files and not to a patched copy.
  run("git", ["-C", src, "checkout", "-q", "-f", "--", "apps", "crates/ui-egui"]);
  for (const f of ["apps/photocraft-web/src/autora.rs", "crates/ui-egui/src/autora_tools.rs"]) fs.rmSync(path.join(src, f), { force: true });

  fs.mkdirSync(out, { recursive: true });
  if (wantWeb) {
    if (!has("cargo")) throw new Error("cargo (Rust) is not installed");
    if (!has("trunk")) throw new Error(`trunk is not installed (cargo install trunk --locked --version ${pin.trunk})`);
    run("rustup", ["target", "add", "wasm32-unknown-unknown"]);
    overlay();
    log("building the editor (WebAssembly; the first build takes a while)");
    fs.rmSync(path.join(out, "web"), { recursive: true, force: true });
    run("trunk", ["build", "--release", "--dist", path.join(out, "web")], { cwd: path.join(src, "apps/photocraft-web") });
    if (!fs.existsSync(path.join(out, "web/index.html"))) throw new Error("trunk made no index.html");
    for (const f of ["LICENSE-APACHE", "LICENSE-MIT", "NOTICE"]) fs.copyFileSync(path.join(src, f), path.join(out, f));
  }
} catch (err) {
  console.warn(`[photo] the editor was not built: ${err.message}`);
  process.exit(process.env.AUTORA_PHOTO_REQUIRED === "1" ? 1 : 0);
}

if (wantCli) {
  const crate = path.join(src, "apps/photocraft-cli/Cargo.toml");
  const names = { "x86_64-unknown-linux-musl": "x64", "aarch64-unknown-linux-musl": "arm64" };
  fs.mkdirSync(path.join(out, "native"), { recursive: true });
  try {
    if (!has("cargo")) throw new Error("cargo (Rust) is not installed");
    if (targets.length === 0) {
      log("building the command line for this machine");
      run("cargo", ["build", "--release", "--manifest-path", crate]);
      fs.copyFileSync(path.join(src, "target/release/photocraft-cli"), path.join(out, "native/photocraft-cli"));
    } else {
      for (const t of targets) {
        log(`building the command line for ${t}`);
        if (!has("rustup")) throw new Error("rustup is not installed (needed to add the cross target)");
        if (!has("cargo", ["zigbuild", "--help"])) throw new Error("cargo-zigbuild is not installed (cargo install cargo-zigbuild, and Zig)");
        run("rustup", ["target", "add", t]);
        run("cargo", ["zigbuild", "--release", "--target", t, "--manifest-path", crate]);
        fs.copyFileSync(path.join(src, "target", t, "release/photocraft-cli"), path.join(out, `native/photocraft-cli-${names[t] ?? t}`));
      }
    }
    for (const f of ["LICENSE-APACHE", "LICENSE-MIT", "NOTICE"]) fs.copyFileSync(path.join(src, f), path.join(out, f));
  } catch (err) {
    console.warn(`[photo] the command line was not built, so the agent cannot edit photos: ${err.message}`);
    if (process.env.AUTORA_PHOTO_REQUIRED === "1") process.exit(1);
  }
}

if (!onlyCli) fs.writeFileSync(stamp, `${marker}\n`);
log(`done: ${out}`);
