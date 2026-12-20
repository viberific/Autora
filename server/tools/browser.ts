/**
 * The live browser's tools (browser_*): open, read, click, fill, upload, scroll, press, sign-in import, back, devtools, tabs, screenshot, eval, captcha and hand-off.
 * Part of TOOL_HANDLERS in server/tools.ts, which spreads this list into the one map runTool looks up.
 */
import { errorMessage } from "../../src/lib/errors";
import { deleteArtifact, formatSize, getArtifact, readArtifact, saveArtifact } from "../artifacts";
import type { LiveBrowser, PageRead, UploadFile } from "../browser";
import { parseCookieExport, sitesOf } from "../cookies";
import { fillPlaceholders, hasPlaceholder } from "../credentials";
import { addEntries } from "../notebooks";
import { describeCaptchas } from "../pagedescribe";
import { textParts } from "../pages";
import { recordSignIn } from "../signins";
import { captchaWatch, keyName, notebookFor, pictureFor, refusalNote, slug, type ToolContext, type ToolHandler, type ToolOutcome } from "../tools";

/**
 * The page, as the model reads it: what is on screen to act on, and the
 * page's main content one part at a time. Only browser_read asks for a part
 * past the first; every action answers with the first, which is what a
 * page that has just changed is most likely to have changed.
 */
function describePage(page: PageRead, part = 1): string {
  const parts = textParts(page.text);
  const k = Math.min(Math.max(1, Math.floor(part) || 1), parts.length);
  const head = parts.length === 1
    ? "Text:"
    : k < parts.length
      ? `Text (part ${k} of ${parts.length}; browser_read with part ${k + 1} for the next):`
      : `Text (part ${k} of ${parts.length}, the last):`;
  return [
    `Page: ${page.title || "(untitled)"}`,
    `URL: ${page.url}`,
    "",
    "Interactive elements:",
    page.outline || "(nothing interactive on screen)",
    ...(page.captchas.length ? ["", describeCaptchas(page.captchas)] : []),
    ...(page.challenge ? ["", challengeNote(page.challenge)] : []),
    ...(page.blocked ? ["", refusalNote(page.blocked)] : []),
    "",
    head,
    parts[k - 1] || "(no text)",
  ].join("\n");
}

/**
 * What the model is told when Cloudflare is deciding about this browser.
 *
 * The page is a holding screen with nothing on it, which reads as a broken
 * page: it is not, and it is not the thing to send the person to either --
 * the check passes on its own for a browser it trusts, and it trusts this one
 * more often than it used to.
 */
function challengeNote(title: string): string {
  return (
    `CLOUDFLARE CHECK: the page is "${title}" -- Cloudflare is deciding about this ` +
    "browser and does not want anything clicked. Give it half a minute: passing on its own is what it " +
    "does when it is going to pass, and there is nothing on the page to act on until it does. If it " +
    "is still there after that, hand the browser to the person with browser_handoff -- a person passing " +
    "it once also earns this profile the site's clearance cookie, which then lasts hours."
  );
}

/** What an action did, above the page it left: one line per field filled. */
function withNotes(page: PageRead, lead: string): string {
  const notes = page.notes?.length ? `\n${page.notes.map((n) => `- ${n}`).join("\n")}` : "";
  return `${lead}${notes}\n\n${describePage(page)}`;
}

/** A screenshot to keep or to see more than the window of. */
async function keepScreenshot(
  live: LiveBrowser,
  ctx: ToolContext,
  opts: { fullPage: boolean; ref?: number; selector: string; area: any; saveAs: string; notebook: string; note: string },
): Promise<ToolOutcome> {
  const area = opts.area
    ? { x: Number(opts.area.x) || 0, y: Number(opts.area.y) || 0, w: Number(opts.area.width) || 0, h: Number(opts.area.height) || 0 }
    : null;
  if (area && (area.w < 2 || area.h < 2)) return { ok: false, summary: "An area needs a width and height of at least 2 pixels." };
  let png: Buffer | null;
  try {
    png = area ? await live.cropShot(area) : await live.screenshot({ fullPage: opts.fullPage, ref: opts.ref, selector: opts.selector || undefined });
  } catch (err) {
    const why = String(errorMessage(err)).split("\n")[0];
    return {
      ok: false,
      summary: opts.ref !== undefined
        ? `Could not take a picture of element [${opts.ref}]: ${why}.`
        : opts.selector
        ? `Could not take a picture of "${opts.selector}": ${why}. Check the selector matches something visible (browser_eval can test it).`
        : `Could not take the screenshot: ${why}`,
    };
  }
  if (!png) return { ok: false, summary: "No page is open to take a picture of." };
  const status = live.status();
  const what = opts.ref !== undefined ? `element [${opts.ref}]` : opts.selector ? `"${opts.selector}"` : area ? "that area" : opts.fullPage ? "the whole page" : "the window";
  const blob = ctx.putBlob(png, "image/png");

  let kept = "";
  let caption = `Screenshot of ${what}`;
  if (opts.saveAs || opts.notebook) {
    /* An unnamed one is stamped with the time: the agent's saves of one name
       replace each other, and a second picture of the same page filed as
       evidence would otherwise take the place of the first. */
    const stamp = new Date().toISOString().slice(0, 19).replace(/[-:]/g, "").replace("T", "-");
    const base = (opts.saveAs || `screenshot-${slug(status.title || status.url || "page")}-${stamp}`).replace(/\.png$/i, "");
    const art = saveArtifact({
      origin: "agent", name: `${base}.png`, data: png, mime: "image/png", session: ctx.session,
      note: opts.note || (status.url ? `Screenshot of ${status.url}` : undefined),
    });
    kept = ` Saved as artifact ${art.id} (${art.name}, ${formatSize(art.size)}).`;
    caption = `Saved as ${art.name}`;
    if (opts.notebook) {
      const { book, made } = notebookFor(opts.notebook);
      addEntries(book.id, [{
        artifact: art.id,
        text: opts.note || (status.url ? `Screenshot of ${status.url}, taken ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC.` : undefined),
      }], "agent");
      kept += made ? ` Filed in a new notebook ${book.id}, "${book.title}".` : ` Filed in "${book.title}" (${book.id}).`;
    }
  }
  ctx.showImage(blob, caption, caption);

  // Vendors refuse a picture past about 8000 pixels a side, which a long page passes.
  const tall = png.byteLength >= 24 && (png.readUInt32BE(16) > 7800 || png.readUInt32BE(20) > 7800);
  const picture = tall ? null : pictureFor(png, "image/png");
  return {
    ok: true,
    summary: `A picture of ${what}${status.url ? ` on ${status.url}` : ""} is in the conversation${picture ? " and in this result" : ""}.${kept}` +
      (picture ? "" : " It is too large to hand back to you as a picture; take the window or an element to see it."),
    preview: kept ? caption : status.url ?? "screenshot",
    ...(picture ? { images: [picture] } : {}),
  };
}

export const browserHandlers: [string[], ToolHandler][] = [
  // -------------------------------------------------------- browser --
  [["browser_open"], async (_spec, args, ctx) => {
    const url = String(args.url ?? "").trim();
    if (!url) return { ok: false, summary: "No address was given." };
    const page = await ctx.browser().goto(url);
    ctx.browserChanged();
    return {
      ok: true,
      summary: describePage(page),
      preview: `${page.title || page.url} · ${page.refs.length} elements`,
    };
  }],
  [["browser_read"], async (_spec, args, ctx) => {
    const page = await ctx.browser().snapshot();
    ctx.browserChanged();
    const part = Number(args.part ?? 1);
    /* A third identical read used to be served as the same page again, and
       looked like progress while the agent went round. It is replaced by
       what to do instead -- the note names the way out rather than the
       problem, which the loop-check already says into the same wind. */
    const again = ctx.browser().lookNote(page, part);
    return {
      ok: true,
      summary: again ? `${again}\n\n(The page, unchanged, for reference:)\n${describePage(page, part)}` : describePage(page, part),
      preview: again ? `unchanged → ${page.url}` : part > 1 ? `${page.url} · part ${part}` : page.url,
    };
  }],
  [["browser_click"], async (_spec, args, ctx) => {
    const ref = Number(args.ref);
    if (!Number.isFinite(ref)) {
      return { ok: false, summary: "That is not an element number." };
    }
    const page = await ctx.browser().click(ref);
    ctx.browserChanged();
    const held = page.notes?.some((n) => n.startsWith("NOT CLICKED")) ?? false;
    return {
      ok: true,
      summary: withNotes(page, held ? "Held back." : `Clicked [${ref}].`),
      preview: held ? `held back [${ref}]: covered` : `clicked [${ref}] → ${page.url}`,
    };
  }],
  [["browser_fill"], async (_spec, args, ctx) => {
    const values = (Array.isArray(args.values) ? args.values : [])
      .map((v: any) => ({ ref: Number(v?.ref), text: String(v?.text ?? "") }))
      .filter((v: any) => Number.isFinite(v.ref));
    if (values.length === 0) {
      return { ok: false, summary: "No fields were given to fill." };
    }
    if (values.some((v: { text: string }) => hasPlaceholder(v.text))) {
      const at = ctx.browser().status().url ?? "";
      try {
        for (const v of values) v.text = fillPlaceholders(v.text, at);
      } catch (err) {
        return { ok: false, summary: `Nothing was filled. ${errorMessage(err)}` };
      }
    }
    const page = await ctx.browser().fill(values, Boolean(args.submit));
    ctx.browserChanged();
    return {
      ok: true,
      summary: withNotes(
        page,
        `Filled ${values.length} field${values.length === 1 ? "" : "s"}${args.submit ? " and submitted" : ""}:`,
      ),
      preview: page.url,
    };
  }],
  [["browser_upload"], async (_spec, args, ctx) => {
    const ref = Number(args.ref);
    if (!Number.isFinite(ref)) return { ok: false, summary: "Give the upload field's element number as ref." };
    const ids = (Array.isArray(args.ids) ? args.ids : [args.ids])
      .map((id: unknown) => String(id ?? "").trim())
      .filter(Boolean)
      .slice(0, 10);
    if (ids.length === 0) return { ok: false, summary: "No artifact ids were given. Use artifact_list to find the file." };
    const files: UploadFile[] = [];
    for (const id of ids) {
      const meta = getArtifact(id);
      const data = meta ? readArtifact(id) : null;
      if (!meta || !data) {
        return { ok: false, summary: `There is no artifact "${id}". Use artifact_list to find the file.` };
      }
      files.push({ name: meta.name, mimeType: meta.mime, buffer: data });
    }
    const page = await ctx.browser().upload(ref, files);
    ctx.browserChanged();
    return {
      ok: true,
      summary: withNotes(page, `Attached ${files.map((f) => f.name).join(", ")}:`),
      preview: `attached ${files.map((f) => f.name).join(", ")} → [${ref}]`,
    };
  }],
  [["browser_scroll"], async (_spec, args, ctx) => {
    const to = args.to === "top" || args.to === "bottom" ? args.to : undefined;
    const text = typeof args.text === "string" && args.text.trim() ? args.text.trim() : undefined;
    const ref = Number.isFinite(Number(args.ref)) && args.ref !== null && args.ref !== undefined
      ? Number(args.ref) : null;
    const dy = Number(args.dy);
    const screens = Number(args.screens);
    const page = await ctx.browser().scroll({
      to, text, ref,
      ...(Number.isFinite(screens) && screens !== 0
        ? { screens }
        : Number.isFinite(dy) && dy !== 0
          ? { dy }
          : to || text || ref !== null ? {} : { screens: 1 }),
    });
    ctx.browserChanged();
    return {
      ok: true,
      summary: page.notes?.length ? withNotes(page, "Scrolled.") : describePage(page),
      preview: page.url,
    };
  }],
  [["browser_press"], async (_spec, args, ctx) => {
    const keys = (Array.isArray(args.keys) ? args.keys : [args.keys])
      .map((k: unknown) => keyName(String(k ?? "")))
      .filter(Boolean)
      .slice(0, 20);
    if (keys.length === 0) return { ok: false, summary: "No keys were given." };
    const ref = Number.isFinite(Number(args.ref)) && args.ref !== null && args.ref !== undefined
      ? Number(args.ref) : null;
    const page = await ctx.browser().press(keys, ref);
    ctx.browserChanged();
    return {
      ok: true,
      summary: `Pressed ${keys.join(", ")}.\n\n${describePage(page)}`,
      preview: `pressed ${keys.join(" ")}`,
    };
  }],
  [["browser_signin_import"], async (_spec, args, ctx) => {
    const id = String(args.id ?? "").trim();
    const meta = getArtifact(id);
    const data = meta ? readArtifact(id) : null;
    if (!meta || !data) {
      return { ok: false, summary: `There is no uploaded file "${id}". Use artifact_list to find the cookie file.` };
    }
    let parsed;
    try {
      parsed = parseCookieExport(data.toString("utf8"));
    } catch (err) {
      return { ok: false, summary: `${meta.name}: ${err instanceof Error ? err.message : String(err)}` };
    }
    if (parsed.cookies.length === 0) {
      return {
        ok: false,
        summary: `${meta.name} has no usable cookies in it${
              parsed.expired ? ` (${parsed.expired} had already expired -- the sign-in needs exporting again)` : ""}.`,
      };
    }
    const { added, refused } = await ctx.browser().importCookies(parsed.cookies);
    const sites = sitesOf(parsed.cookies);
    if (added > 0) for (const site of sites) recordSignIn(site, "import");
    const kept = Boolean(args.keep_file);
    if (!kept && added > 0) deleteArtifact(id);
    const extra = [
      refused ? `${refused} were refused by the browser` : "",
      parsed.expired ? `${parsed.expired} had expired` : "",
      parsed.skipped ? `${parsed.skipped} were unreadable` : "",
    ].filter(Boolean).join("; ");
    return {
      ok: added > 0,
      summary:
        `Imported ${added} cookie${added === 1 ? "" : "s"} for ${sites.slice(0, 12).join(", ")}` +
        `${sites.length > 12 ? ` and ${sites.length - 12} more sites` : ""}${extra ? ` (${extra})` : ""}. ` +
        `${!kept && added > 0 ? "The uploaded file has been deleted. " : ""}` +
        "Open the site to check it shows the person signed in; if it still asks " +
        "for a sign-in, the export was from a signed-out browser or for a different address.",
      preview: `signed in: ${sites.slice(0, 4).join(", ")}${sites.length > 4 ? "…" : ""}`,
    };
  }],
  [["browser_back"], async (_spec, _args, ctx) => {
    const page = await ctx.browser().back();
    ctx.browserChanged();
    return { ok: true, summary: describePage(page), preview: page.url };
  }],
  [["browser_devtools"], async (_spec, args, ctx) => {
    const rows = ctx.browser().devtools({
      kind: args.panel === "network" ? "request" : "console",
      errorsOnly: !!args.errors_only,
      limit: Math.min(Math.max(Number(args.limit) || 40, 1), 200),
    });
    if (!rows.length) return { ok: true, summary: `Nothing in the ${args.panel === "network" ? "network" : "console"} log${args.errors_only ? " that is an error" : ""}.` };
    const line = (e: (typeof rows)[number]) => e.kind === "console"
      ? `[${e.level}] ${e.text}`
      : `${e.method} ${e.failed ? `FAILED (${e.failed})` : e.status} ${e.level} ${e.ms ?? 0}ms${e.bytes ? ` ${e.bytes}B` : ""} ${e.text}`;
    return { ok: true, summary: rows.map(line).join("\n") };
  }],
  [["browser_tabs"], async (_spec, args, ctx) => {
    const live = ctx.browser();
    const action = String(args.action ?? "list");
    const show = (tabs: Array<{ id: number; url: string; title: string; active: boolean }>) =>
      tabs.length
        ? tabs.map((t) => `${t.active ? "*" : " "} [${t.id}] ${t.title || "(untitled)"} -- ${t.url}`).join("\n")
        : "No tabs are open.";
    if (action === "new") {
      const out = await live.newTab(typeof args.url === "string" ? args.url : undefined);
      ctx.browserChanged();
      if ("text" in out) return { ok: true, summary: `${describePage(out)}\n\n${show(live.tabList())}`, preview: out.url };
      return { ok: true, summary: `Opened a blank tab.\n${show(out.tabs)}` };
    }
    if (action === "switch" || action === "close") {
      const id = Number(args.id);
      if (!Number.isInteger(id)) return { ok: false, summary: `${action} needs the tab's id (see action 'list').` };
      try {
        const out = action === "switch" ? await live.switchTab(id) : await live.closeTab(id);
        ctx.browserChanged();
        return { ok: true, summary: show(out.tabs) };
      } catch (err) {
        return { ok: false, summary: `${errorMessage(err)}\n${show(live.tabList())}` };
      }
    }
    return { ok: true, summary: show(live.tabList()) };
  }],
  [["browser_screenshot"], async (_spec, args, ctx) => {
    const live = ctx.browser();
    const selector = String(args.selector ?? "").trim();
    const ref = Number.isInteger(Number(args.ref)) && args.ref !== null && args.ref !== "" ? Number(args.ref) : undefined;
    const area = args.area && typeof args.area === "object" ? args.area : null;
    const saveAs = String(args.save_as ?? "").trim();
    const filedIn = String(args.notebook ?? "").trim();
    if (ref !== undefined || selector || area || args.full_page === true || saveAs || filedIn) {
      return await keepScreenshot(live, ctx, {
        fullPage: args.full_page === true, ref, selector, area, saveAs, notebook: filedIn,
        note: String(args.note ?? "").trim(),
      });
    }
    const png = await live.capture();
    const status = live.status();
    /* Not logged into the chat: the browser's card is the live page, and a picture of the page kept there was
       a step back in time for the person to scroll through. The picture is the model's, in the result.
       Four pictures of a page that has not moved a pixel is the same loop as four reads of it: the model is told
       what to do instead of handed it again. */
    const unmoved = live.shotNote(png);
    if (unmoved) {
      return { ok: true, summary: unmoved, preview: status.url ?? "screenshot" };
    }
    /* The picture goes to the model as well, in the result. It used to
       say here that she could not see it, which left "what does the page
       look like" answerable only from the text -- and a screenshot asked
       for because a page is stuck, or because something looks wrong, is
       exactly the question the text cannot answer. */
    const picture = pictureFor(png, "image/png");
    return {
      ok: true,
      summary:
        "A picture of the page as it is now is in this result; the person sees the " +
        "same page live on the browser's card. This is the only way to " +
        "see the page rather than read it: use it when the person asks what " +
        "something looks like, when a page seems to be stuck, or when a click " +
        "did nothing and the text gives no reason." +
        (picture ? "" : " It is too large to hand back as a picture; the person sees it on the live card."),
      preview: status.url ?? "screenshot",
      ...(picture ? { images: [picture] } : {}),
    };
  }],
  [["browser_eval"], async (_spec, args, ctx) => {
    const script = String(args.script ?? "").trim();
    if (!script) {
      return {
        ok: false,
        summary:
          "No script was given. `script` is the JavaScript to run in the page, " +
          "either an expression or statements with a return.",
      };
    }
    const { page, value, hits, elapsed } = await ctx.browser().runScript(script);
    ctx.browserChanged();
    const clicked = hits.length
      ? `\nIt clicked: ${hits.map((h: { label?: string }) => h.label || "an element").join(", ")}.`
      : "";
    return {
      ok: true,
      summary: `${value}${clicked}\n\n${describePage(page)}`,
      preview: `eval${hits.length ? ` (clicked ${hits.map((h: { label?: string }) => h.label || "an element").join(", ")})` : ""} → ${page.url}`,
      ...(elapsed > 4000 ? { notes: [`The script took ${(elapsed / 1000).toFixed(1)}s.`] } : {}),
    };
  }],
  [["browser_captcha"], async (_spec, _args, ctx) => {
    const { outcome, kind, page, detail, backend } = await ctx.browser().solveCaptcha();
    ctx.browserChanged();
    const said: Record<typeof outcome, string> = {
      none: "There is no checkbox CAPTCHA on this page.",
      solved: `The ${kind ?? "CAPTCHA"} check passed.` +
        (backend ? ` The picture challenge was answered by the ${backend} backend.` : ""),
      pending:
        `Clicked the ${kind ?? "CAPTCHA"} checkbox, but it has not confirmed yet. ` +
        "Re-read the page in a moment; if it is still unticked, try browser_captcha once more.",
      challenge:
        `The ${kind ?? "CAPTCHA"} checkbox escalated to a picture challenge and the solver did not get it. ` +
        "Hand the browser to the person with browser_handoff to solve it.",
    };
    return {
      ok: outcome === "solved" || outcome === "none",
      summary:
        `${said[outcome]}` +
        (detail ? `\n\nWhat the solver did: ${detail}` : "") +
        `\n\n${describePage(page)}`,
      preview: `captcha: ${outcome}`,
    };
  }],
  [["browser_handoff"], async (_spec, args, ctx) => {
    const reason = String(args.reason ?? "Your help is needed in the browser.");
    const live = ctx.browser();
    live.setControl("human", reason);
    ctx.browserChanged();
    const watch = await captchaWatch(live, reason);
    const answer = await ctx.ask({
      kind: "browser",
      title: reason,
      detail: watch
        ? "Solve it in the page below. Autora carries on by itself as soon as it passes."
        : "Tap and type in the page below. Nothing you type there is saved to the chat.",
      options: [],
      multi: false,
      allowText: false,
      watch,
    });
    live.setControl("agent", null);
    ctx.browserChanged();
    if (answer.cancelled) {
      return {
        ok: false,
        summary:
          answer.who === "user"
            ? "The person said they cannot do this. Tell them what you were " +
              "trying to reach, and ask how they would like to proceed."
            : "Nobody took over the browser. Stop here and say what is needed.",
        preview: "handoff: not done",
      };
    }
    const page = await live.snapshot();
    /* What the person did in the page is most often a sign-in, and it is
       kept: noted here so no later conversation asks for it again. */
    if (answer.who !== "auto" && !watch && /sign|log ?in|auth|2fa|mfa|verif|code|password|account|sso|oauth/i.test(reason)) {
      recordSignIn(page.url, "handoff");
    }
    if (answer.who === "auto") {
      return {
        ok: true,
        summary:
          "The CAPTCHA passed while the person had the browser -- detected on the page, " +
          "not reported by them. Carry straight on with the task; do not ask whether " +
          "they finished it.\n\n" + describePage(page),
        preview: "handoff: captcha passed",
      };
    }
    return {
      ok: true,
      summary:
        "The person says they are done in the browser" +
        (answer.text ? ` and added: ${answer.text}` : "") +
        ".\n\n" + describePage(page),
      preview: "handoff: done",
    };
  }],
];
