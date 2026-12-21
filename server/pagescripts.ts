/**
 * The scripts the browser runs inside a page, kept as text.
 *
 * Each is sent into the page whole (`addInitScript`, `evaluate`), so none of it
 * can use this module's imports: it is plain browser JavaScript in a template
 * string. The pointer the person watches, the finder that locates a numbered
 * element again, the scan that reads the page into an outline, and the init
 * script that makes the headless browser look like the person's own. The
 * driver that uses them is server/browser.ts; the launch that installs the
 * init scripts is server/chromium.ts.
 */

/**
 * The pointer, drawn into the page.
 *
 * A headless browser has no cursor, so a recording of one clicking is a
 * recording of a page changing for no visible reason. This paints one: the same
 * arrow and "Autora" tag the other windows' cursors wear (lib/pointer.ts, the editors' hands),
 * so the agent looks the same in every tool. It is driven by the real input, not
 * by a guess at it: the arrow follows each genuine mouse move, presses when the
 * button goes down and ripples at that moment, shows "typing" while keys are
 * really being struck and "scrolling" while the wheel really turns. It sits in a
 * shadow root so the page cannot restyle it and `pointer-events: none` so it
 * cannot intercept the click it is illustrating.
 *
 * Marked `data-autora` and skipped by the element scan below, so it never
 * appears in what the model reads -- a cursor that the agent could click on
 * would be a very funny bug to debug.
 */
export const CURSOR_SCRIPT = `
(() => {
  // Init scripts run in every frame; one pointer, drawn over the whole page,
  // is the one that belongs to the top frame.
  if (window.__autoraCursor || window.top !== window) return;
  const mount = () => {
    if (!document.body || document.getElementById("__autora_cursor")) return;
    const host = document.createElement("div");
    host.id = "__autora_cursor";
    host.setAttribute("data-autora", "cursor");
    host.setAttribute("aria-hidden", "true");
    host.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:2147483647";
    const root = host.attachShadow({ mode: "closed" });
    root.innerHTML =
      '<style>' +
      '.cur{position:fixed;left:0;top:0;will-change:transform;transition:transform .07s linear}' +
      /* It pops into being where it starts work (out of a blur, a little past full size) and, once it has been idle a
         moment or the person has the page, swells a touch and dissolves: never a cut. */
      '.pop{position:relative;transform-origin:1px 1px;opacity:0}' +
      '.cur.on .pop{animation:pin .4s cubic-bezier(.34,1.56,.64,1) both}' +
      '.cur.out .pop{animation:pout .4s cubic-bezier(.32,.72,0,1) both}' +
      '@keyframes pin{0%{opacity:0;transform:scale(.25);filter:blur(4px)}55%{opacity:1;filter:none}100%{opacity:1;transform:none;filter:none}}' +
      '@keyframes pout{0%{opacity:1;transform:none}35%{opacity:1;transform:scale(1.18)}100%{opacity:0;transform:scale(.2);filter:blur(5px)}}' +
      '.pop>svg{display:block;transform-origin:1px 1px;transition:transform .09s ease-out;' +
      'filter:drop-shadow(0 1px 2px rgba(0,0,0,.35))}' +
      '.pop>svg path{fill:var(--a,#52728e)}' +
      '.cur.down .pop>svg{transform:scale(.82)}' +
      '.tag{position:absolute;left:14px;top:14px;display:inline-flex;align-items:center;gap:4px;padding:1px 8px 1px 6px;' +
      'border-radius:999px;background:var(--a,#52728e);color:#fff;font:600 10.5px/15px Inter,system-ui,sans-serif;' +
      'white-space:nowrap;transition:background .15s}' +
      '.tag .g{width:10px;height:10px;flex:none;fill:currentColor}.tag i{font-style:normal}' +
      '.cur.typing .tag{background:color-mix(in srgb,var(--a,#52728e) 78%,black)}' +
      '.cur.typing .tag::after{content:"";display:inline-block;width:0;height:10px;margin-left:4px;vertical-align:-1px;' +
      'border-right:2px solid #fff;animation:blink .7s steps(1) infinite}' +
      '@keyframes blink{50%{opacity:0}}' +
      '.thought{position:absolute;left:14px;top:-24px;padding:2px 9px;border-radius:999px;background:rgba(21,24,36,.94);' +
      'color:#edeff5;border:1px solid rgba(var(--ar,82,114,142),.5);font:550 11px/15px Inter,system-ui,sans-serif;white-space:nowrap;' +
      'opacity:0;transform:translateY(3px);transition:opacity .15s,transform .15s;box-shadow:0 4px 14px -4px rgba(0,0,0,.5)}' +
      '.thought.on{opacity:1;transform:none}.thought.low{top:34px}.thought.flip{left:auto;right:6px}' +
      '.ring{position:fixed;width:28px;height:28px;margin:-14px 0 0 -14px;border-radius:50%;' +
      'border:2px solid var(--a,#52728e);opacity:0}' +
      '@keyframes tap{from{transform:scale(.4);opacity:1}to{transform:scale(1.8);opacity:0}}' +
      '.ring.go{animation:tap .42s ease-out forwards}' +
      // The person's own tap: a quiet neutral ring, never the agent's colour.
      '.ring.you{border-color:rgba(255,255,255,.9);box-shadow:0 0 0 1px rgba(0,0,0,.35)}' +
      '.mark{position:fixed;box-sizing:border-box;border:2px solid rgba(82,114,142,.95);border-radius:4px;' +
      'background:rgba(82,114,142,.14);box-shadow:0 0 0 4px rgba(82,114,142,.28);' +
      'animation:markin .22s ease-out,markout .4s ease-in 1.2s forwards}' +
      '.mark span{position:absolute;left:-2px;top:-22px;padding:0 7px;border-radius:9px;background:#52728e;color:#fff;' +
      'font:600 11px/17px system-ui,sans-serif;white-space:nowrap}' +
      '.mark.low span{top:auto;bottom:-22px}' +
      '@keyframes markin{from{opacity:0;transform:scale(1.04)}to{opacity:1;transform:scale(1)}}' +
      '@keyframes markout{to{opacity:0}}' +
      '</style>' +
      '<div class="ring"></div>' +
      '<div class="cur"><span class="pop"><svg width="16" height="20" viewBox="0 0 16 20">' +
      '<path d="M1 1 L1 15 L5 11.5 L8 18 L10.5 17 L7.5 10.5 L13 10.5 Z" fill="#52728e" stroke="#fff" ' +
      'stroke-width="1.2" stroke-linejoin="round"/></svg><span class="tag"><svg class="g" viewBox="0 0 10 10"><polygon points="5,0 10,10 0,10"/></svg><b>Autora</b><i></i></span></span><span class="thought"></span></div>';
    const cur = root.querySelector(".cur");
    const tag = root.querySelector(".tag i");
    const nameEl = root.querySelector(".tag b");
    const glyph = root.querySelector(".tag polygon");
    const ring = root.querySelector(".ring");
    const thought = root.querySelector(".thought");
    let thinkTimer = null;
    let atX = 0;
    let atY = 0;
    document.body.appendChild(host);
    let ringAt = 0;
    let doing = null;
    /* Whose hand is on the page. "agent": the input is Autora's, and its pointer shows it. "you": the person is using
       the page (the server says so before it passes on their tap, key or scroll), so their input is never drawn as
       Autora's pointer; it lapses on its own a moment after their last input. "off": the agent is working at speed
       with nothing shown, until it is told "agent" again. */
    let hand = "agent";
    let handUntil = 0;
    const agents = () => hand === "agent" || (hand === "you" && Date.now() > handUntil);
    let idle = null;
    const show = () => {
      cur.classList.remove("out");
      cur.classList.add("on");
      clearTimeout(idle);
      idle = setTimeout(hide, 2600);
    };
    const hide = () => {
      clearTimeout(idle);
      if (!cur.classList.contains("on")) return;
      cur.classList.remove("on");
      cur.classList.add("out");
      thought.classList.remove("on");
    };
    window.__autoraHand = (h) => {
      hand = h === "you" || h === "off" ? h : "agent";
      handUntil = hand === "you" ? Date.now() + 2500 : 0;
      if (hand !== "agent") hide();
    };
    const say = (cls, text, ms) => {
      tag.textContent = text;
      cur.classList.toggle("typing", cls === "typing");
      clearTimeout(doing);
      doing = setTimeout(() => { tag.textContent = ""; cur.classList.remove("typing"); }, ms);
    };
    const ripple = (x, y, you) => {
      // A press and the tap that announces it are one click: once.
      if (Date.now() - ringAt < 220) return;
      ringAt = Date.now();
      ring.style.left = x + "px";
      ring.style.top = y + "px";
      ring.classList.remove("go");
      ring.classList.toggle("you", !!you);
      void ring.offsetWidth;
      ring.classList.add("go");
    };
    /* A few words about what it is doing, beside the pointer, for a moment: said by the server from the action it is
       about to take, so it is only ever what the pointer is really doing. */
    window.__autoraThought = (text) => {
      if (!agents()) return;
      thought.textContent = String(text || "");
      thought.classList.toggle("low", atY < 40);
      thought.classList.toggle("flip", atX > innerWidth - 230);
      thought.classList.add("on");
      clearTimeout(thinkTimer);
      thinkTimer = setTimeout(() => thought.classList.remove("on"), 2600);
    };
    /* Whose pointer it is: the agent of the Organization working here, or Autora (src/lib/cursorWho.ts): its name, colour
       and the shape of its mark. Said by the server before it moves the pointer. */
    window.__autoraWho = (name, color, rgb, sides) => {
      nameEl.textContent = String(name || "Autora");
      host.style.setProperty("--a", color || "#52728e");
      host.style.setProperty("--ar", rgb || "82,114,142");
      const n = Math.max(3, Math.min(12, Number(sides) || 3));
      glyph.setAttribute("points", Array.from({ length: n }, (_, i) => {
        const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
        return (5 + 5 * Math.cos(a)).toFixed(2) + "," + (5 + 5 * Math.sin(a)).toFixed(2);
      }).join(" "));
    };
    window.__autoraCursor = (x, y, tap) => {
      if (!agents()) {
        // The person's tap shows as theirs: a neutral ring where they touched, and no Autora pointer.
        if (tap && hand === "you") ripple(x, y, true);
        return;
      }
      atX = x; atY = y;
      cur.style.transform = "translate(" + x + "px," + y + "px)";
      show();
      if (tap) ripple(x, y);
    };
    // An outline round something that just changed, named, gone after a moment.
    window.__autoraMark = (x, y, w, h, label) => {
      const box = document.createElement("div");
      box.className = "mark" + (y < 26 ? " low" : "");
      box.style.left = x + "px";
      box.style.top = y + "px";
      box.style.width = w + "px";
      box.style.height = h + "px";
      const chip = document.createElement("span");
      chip.textContent = String(label || "");
      box.appendChild(chip);
      root.appendChild(box);
      setTimeout(() => box.remove(), 1700);
    };
    /* Follow the real input. The agent moves the mouse, presses, types and
       scrolls with genuine input events, so the cursor shows each of them as
       it happens rather than a summary of them afterwards. */
    const opt = { capture: true, passive: true };
    window.addEventListener("mousemove", (e) => {
      if (e.isTrusted) window.__autoraCursor(e.clientX, e.clientY, false);
    }, opt);
    window.addEventListener("mousedown", (e) => {
      if (!e.isTrusted) return;
      if (!agents()) { if (hand === "you") ripple(e.clientX, e.clientY, true); return; }
      window.__autoraCursor(e.clientX, e.clientY, false);
      cur.classList.add("down");
      ripple(e.clientX, e.clientY);
    }, opt);
    window.addEventListener("mouseup", (e) => {
      if (e.isTrusted) cur.classList.remove("down");
    }, opt);
    window.addEventListener("keydown", (e) => {
      if (e.isTrusted && !e.metaKey && !e.ctrlKey && agents()) { show(); say("typing", "", 900); }
    }, opt);
    window.addEventListener("wheel", (e) => {
      if (e.isTrusted && agents()) { show(); say("scroll", " · scrolling", 700); }
    }, opt);
  };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mount);
  } else {
    mount();
  }
  window.__autoraCursorMount = mount;
})();
`;

/**
 * Find the thing the agent means on the page: a selector if it looks like one,
 * otherwise the best match for some words among what can be clicked or typed
 * into (its text, label, placeholder, title). Scrolls it into view and says
 * where it is, or says what there is to choose from.
 */
export const FIND_SCRIPT = (target: string) => `
(() => {
  const target = ${JSON.stringify(target)};
  const norm = (s) => String(s || "").replace(/\\s+/g, " ").trim().toLowerCase();
  const visible = (el) => {
    if (!el || el.closest("[data-autora]")) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    const cs = getComputedStyle(el);
    return cs.display !== "none" && cs.visibility !== "hidden" && Number(cs.opacity) !== 0;
  };
  const label = (el) => String(el.getAttribute("aria-label") || el.innerText || el.value || el.placeholder || el.title || el.alt || el.name || el.id || "").replace(/\\s+/g, " ").trim().slice(0, 80);
  let list = [];
  if (/^[#.\\[]|[>~+]|^[a-z][a-z0-9-]*[.#\\[:]/i.test(target)) {
    try { list = [...document.querySelectorAll(target)].filter(visible); } catch (e) { list = []; }
  }
  if (!list.length) {
    const want = norm(target);
    const CLICK = new Set(["A", "BUTTON", "INPUT", "SELECT", "TEXTAREA", "SUMMARY", "LABEL"]);
    const scored = [];
    for (const el of document.querySelectorAll("a,button,input,select,textarea,summary,label,[role=button],[role=link],[role=tab],[role=menuitem],[onclick],h1,h2,h3,h4,li,p,span,div,img")) {
      if (!visible(el)) continue;
      const texts = [el.getAttribute("aria-label"), el.innerText, el.value, el.placeholder, el.title, el.alt, el.name, el.id].map(norm).filter(Boolean);
      let score = 0;
      for (const t of texts) {
        if (t === want) score = Math.max(score, 3);
        else if (t.startsWith(want)) score = Math.max(score, 2);
        else if (t.includes(want)) score = Math.max(score, 1);
      }
      if (!score) continue;
      const clickable = CLICK.has(el.tagName) || el.getAttribute("role") || el.onclick;
      // The tightest match wins: a button over the section that contains it.
      score += (clickable ? 0.5 : 0) - Math.min(0.4, norm(el.innerText).length / 800);
      scored.push({ el, score });
    }
    scored.sort((a, b) => b.score - a.score);
    list = scored.map((s) => s.el);
  }
  if (!list.length) {
    const options = [...document.querySelectorAll("a,button,input,select,textarea,[role=button],[role=link]")]
      .filter(visible).map(label).filter(Boolean).slice(0, 14);
    return { ok: false, error: "Nothing on the page matches " + JSON.stringify(target) + ".", options };
  }
  const el = list[0];
  el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
  const r = el.getBoundingClientRect();
  return { ok: true, x: r.left, y: r.top, w: r.width, h: r.height, tag: el.tagName.toLowerCase(), label: label(el), count: list.length };
})()
`;

/**
 * Everything on the page you could act on, numbered, and described well
 * enough to act on correctly.
 *
 * The accessibility layer rather than the DOM, for the reason the README
 * gives: the DOM is wrapper soup, a button is six nested divs, and the a11y
 * role and name are what a person perceiving this page without looking at it
 * would be given. Elements are collected in document order so the numbers are
 * stable across a read that changed nothing, and each carries the centre of
 * its box, which is where a click goes.
 *
 * A name alone was not enough to fill a form with. A box labelled "Name" is a
 * first name, a last name or both, and the page says which -- in its
 * autocomplete hint, its input type, the section it sits in, the text beside
 * it -- so all of that is carried too: what the field is for, what kind of
 * value it takes, whether it is required, and what the page said was wrong
 * with it. Dropdowns list their choices. Open shadow roots and same-origin
 * frames are walked, because a modern site's sign-in form is as likely to be
 * inside one as not, and a div that is only clickable because of its cursor
 * is still something to click.
 */
/**
 * What is drawn over a point of an element, as page script.
 *
 * The outline lists everything that is visible, and a cookie bar or a
 * newsletter pop-up is visible on top of things that are still listed as if
 * they could be clicked -- so a click on one landed on the pop-up, did
 * nothing the agent could see, and the agent tried again. This is the hit
 * test a mouse would get: what is topmost at the element's centre, through
 * open shadow roots and frames, and whether that is the element, part of it,
 * or something holding it. It defines `coverOf(el, x, y)`, which is null for
 * an element that can be clicked and otherwise says what is in the way.
 */
export const COVER_FN = `
  const coverUp = (n) => {
    if (!n) return null;
    if (n.nodeType === 9) { try { return n.defaultView && n.defaultView.frameElement; } catch (e) { return null; } }
    return n.parentNode || n.host || null;
  };
  const coverInside = (n, anc) => {
    for (let p = n, i = 0; p && i < 300; p = coverUp(p), i++) if (p === anc) return true;
    return false;
  };
  const coverOf = (el, cx, cy) => {
    const doc = el.ownerDocument;
    const view = doc.defaultView;
    try { if (view.getComputedStyle(el).pointerEvents === "none") return null; } catch (e) {}
    let top = null;
    try { top = doc.elementFromPoint(cx, cy); } catch (e) { return null; }
    for (let i = 0; top && top.shadowRoot && i < 8; i++) {
      const inner = top.shadowRoot.elementFromPoint(cx, cy);
      if (!inner || inner === top) break;
      top = inner;
    }
    if (!top) return null;
    if (coverInside(top, el) || coverInside(el, top)) return null;
    const words = (s) => String(s || "").replace(/\\s+/g, " ").trim();
    let block = top.closest ? top.closest("dialog,[role=dialog],[role=alertdialog],[aria-modal=true]") : null;
    if (!block) {
      block = top;
      for (let p = top, i = 0; p && p.nodeType === 1 && p !== doc.body && i < 14; p = p.parentElement, i++) {
        const pos = view.getComputedStyle(p).position;
        if (pos === "fixed" || pos === "sticky") block = p;
      }
    }
    const said = words(block.getAttribute && block.getAttribute("aria-label")) ||
      words(block.innerText !== undefined ? block.innerText : block.textContent);
    return { block, label: (said.length > 70 ? said.slice(0, 69) + "\\u2026" : said) || String(block.tagName || "something").toLowerCase() };
  };
`;

export const SCAN_SCRIPT = `
(() => {
  ${COVER_FN}
  const SELECTOR = [
    "a[href]", "button", "input", "select", "textarea", "summary", "label",
    "[role=button]", "[role=link]", "[role=checkbox]", "[role=radio]",
    "[role=tab]", "[role=menuitem]", "[role=menuitemcheckbox]", "[role=menuitemradio]",
    "[role=switch]", "[role=option]", "[role=combobox]", "[role=textbox]",
    "[role=searchbox]", "[role=slider]", "[role=spinbutton]", "[role=treeitem]",
    "[contenteditable=true]", "[contenteditable='']", "[tabindex]:not([tabindex='-1'])",
  ].join(",");
  const FIELD_TAGS = { INPUT: 1, SELECT: 1, TEXTAREA: 1 };
  const clean = (s) => String(s || "").replace(/\\s+/g, " ").trim();
  const short = (s, n) => { s = clean(s); return s.length > n ? s.slice(0, n - 1) + "\\u2026" : s; };
  const textOf = (el) => clean(el.innerText !== undefined ? el.innerText : el.textContent);

  /* What an autocomplete token or a field's own name says it is for. The
     single most useful thing to know about a box labelled "Name". */
  const PURPOSES = {
    "given-name": "first name", "family-name": "last name", "additional-name": "middle name",
    "name": "full name", "nickname": "nickname", "honorific-prefix": "title (Mr, Ms...)",
    "email": "email", "tel": "phone", "tel-national": "phone", "tel-country-code": "phone country code",
    "street-address": "street address", "address-line1": "address line 1",
    "address-line2": "address line 2 (apt, suite)", "address-line3": "address line 3",
    "address-level2": "city", "address-level1": "state / province", "postal-code": "ZIP / postal code",
    "country": "country", "country-name": "country", "organization": "company",
    "organization-title": "job title", "bday": "date of birth", "bday-day": "birth day",
    "bday-month": "birth month", "bday-year": "birth year", "sex": "gender",
    "username": "username", "current-password": "current password",
    "new-password": "new password (being set)", "one-time-code": "one-time code",
    "cc-name": "name on card", "cc-number": "card number", "cc-exp": "card expiry",
    "cc-exp-month": "card expiry month", "cc-exp-year": "card expiry year",
    "cc-csc": "card security code", "url": "website",
  };
  const GUESSES = [
    [/first.?name|fname|given|forename/i, "first name"],
    [/last.?name|lname|surname|family.?name/i, "last name"],
    [/middle.?name|mname/i, "middle name"],
    [/full.?name/i, "full name"],
    [/e.?mail/i, "email"],
    [/phone|mobile|\\btel\\b|cell/i, "phone"],
    [/zip|postal|postcode/i, "ZIP / postal code"],
    [/\\bcity\\b|town|locality/i, "city"],
    [/\\bstate\\b|province|region|county/i, "state / province"],
    [/country/i, "country"],
    [/address.?(line)?.?2|apt|suite|unit/i, "address line 2 (apt, suite)"],
    [/address|street/i, "street address"],
    [/birth|\\bdob\\b|bday/i, "date of birth"],
    [/user.?name|login.?id/i, "username"],
    [/company|organi[sz]ation|employer/i, "company"],
    [/otp|one.?time|verification.?code|2fa|mfa/i, "one-time code"],
  ];
  const purposeOf = (el) => {
    const auto = (el.getAttribute("autocomplete") || "").toLowerCase().split(/\\s+/)
      .filter((t) => t && t !== "on" && t !== "off" && !t.startsWith("section-"));
    const scope = auto.find((t) => t === "shipping" || t === "billing");
    const token = auto.find((t) => PURPOSES[t]);
    if (token) return (scope ? scope + " " : "") + PURPOSES[token];
    const hint = (el.getAttribute("name") || "") + " " + (el.id || "");
    for (const [re, what] of GUESSES) if (re.test(hint)) return what;
    return "";
  };

  const rootOf = (el) => el.getRootNode ? el.getRootNode() : el.ownerDocument;
  const byIds = (el, ids) => {
    const root = rootOf(el);
    return clean(String(ids || "").split(/\\s+/).map((id) => {
      const n = (root.getElementById ? root.getElementById(id) : null) || el.ownerDocument.getElementById(id);
      return n ? textOf(n) : "";
    }).join(" "));
  };

  /* Text just before the element: the "First name" in
     <div><span>First name</span><input></div>, which is how a great many
     forms are labelled and which no attribute records. */
  const nearbyText = (el) => {
    let node = el;
    for (let depth = 0; depth < 3 && node; depth++) {
      let sib = node.previousElementSibling;
      for (let hops = 0; sib && hops < 3; hops++) {
        // Another field before this one: whatever is before that is its label.
        if (isField(sib) || sib.querySelector("input,select,textarea")) return "";
        if (!sib.matches(SELECTOR) || sib.tagName === "LABEL") {
          const t = textOf(sib);
          if (t && t.length <= 80) return t;
          if (t) return "";
        }
        sib = sib.previousElementSibling;
      }
      node = node.parentElement;
      if (node && node.querySelectorAll("input,select,textarea").length > 1) break;
    }
    return "";
  };

  /* A tile that is only a picture -- the squares of a picture CAPTCHA, the
     cells of a picker -- has no text of its own to name it, so the outline
     dropped it and there was no way to click it. Its name is in the picture:
     the alt, or failing that the file, which for a CAPTCHA grid is the whole
     answer (carrot.webp, stop-sign, the letter drawn on it). One image only,
     so a whole card of pictures is not mistaken for one tile. */
  const imageLabel = (el) => {
    let pics = [];
    try {
      pics = /^(IMG|IMAGE)$/.test(el.tagName || "") ? [el] : Array.from(el.querySelectorAll("img,svg image"));
    } catch (err) { return ""; }
    if (pics.length !== 1) return "";
    const pic = pics[0];
    const alt = clean(pic.getAttribute("alt") || pic.getAttribute("aria-label"));
    if (alt) return alt;
    const title = clean(pic.getAttribute("title"));
    if (title) return title;
    const src = pic.getAttribute("src") || pic.getAttribute("xlink:href") || pic.getAttribute("href") || "";
    const file = String(src).split(/[?#]/)[0].split("/").pop() || "";
    if (!file) return "";
    try {
      return clean(decodeURIComponent(file.replace(/[.][a-z0-9]{2,5}$/i, "")).replace(/[-_+]+/g, " "));
    } catch (err) { return clean(file.replace(/[.][a-z0-9]{2,5}$/i, "")); }
  };

  const isField = (el) => !!FIELD_TAGS[el.tagName];
  const named = (el) => {
    const label = el.getAttribute("aria-label");
    if (label && clean(label)) return clean(label);
    const by = el.getAttribute("aria-labelledby");
    if (by) { const t = byIds(el, by); if (t) return t; }
    if (el.labels && el.labels.length) {
      const t = clean(Array.from(el.labels).map(textOf).join(" "));
      if (t) return t;
    }
    const wrapping = el.closest("label");
    if (wrapping && textOf(wrapping)) return textOf(wrapping);
    if (isField(el) || el.isContentEditable) {
      const t = el.getAttribute("title") || nearbyText(el) || el.getAttribute("placeholder");
      if (t) return clean(t);
      const raw = el.getAttribute("name") || el.id || "";
      return clean(raw.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_\\-\\[\\].]+/g, " "));
    }
    const img = el.querySelector && el.querySelector("img[alt]");
    return clean(textOf(el) || el.getAttribute("alt") || el.getAttribute("title")
      || (img && img.getAttribute("alt")) || el.value || "");
  };

  const roleOf = (el) => {
    const explicit = el.getAttribute("role");
    if (explicit) return explicit.split(/\\s+/)[0];
    const tag = el.tagName.toLowerCase();
    if (tag === "a") return "link";
    if (tag === "button" || tag === "summary") return "button";
    if (tag === "select") return el.multiple ? "listbox" : "combobox";
    if (tag === "textarea") return "textbox";
    if (tag === "label") return "label";
    if (el.isContentEditable) return "textbox";
    if (tag !== "input") return "clickable";
    const type = (el.getAttribute("type") || "text").toLowerCase();
    if (type === "checkbox" || type === "radio" || type === "range" || type === "file") return type === "range" ? "slider" : type;
    if (type === "submit" || type === "button" || type === "reset" || type === "image") return "button";
    if (type === "password") return "password";
    return "textbox";
  };

  /* The section a field belongs to: its fieldset's legend, a labelled group,
     or the nearest heading above it. "Name" under "Billing address" and
     "Name" under "Cardholder" are different fields. */
  // A legend names its own fieldset only, which closest() handles; in the
  // walk back it would name the neighbouring one.
  const HEADING = "h1,h2,h3,h4,h5,h6,[role=heading]";
  const sectionOf = (el) => {
    const set = el.closest("fieldset");
    if (set) { const legend = set.querySelector("legend"); if (legend && textOf(legend)) return short(textOf(legend), 60); }
    const group = el.closest("[role=group],[role=radiogroup]");
    if (group) {
      const t = group.getAttribute("aria-label") || byIds(group, group.getAttribute("aria-labelledby"));
      if (t) return short(t, 60);
    }
    let node = el;
    for (let steps = 0; node && steps < 60; steps++) {
      let prev = node.previousElementSibling;
      while (prev && steps < 60) {
        steps++;
        if (prev.matches(HEADING)) return short(textOf(prev), 60);
        const inner = prev.querySelectorAll(HEADING);
        if (inner.length) return short(textOf(inner[inner.length - 1]), 60);
        prev = prev.previousElementSibling;
      }
      node = node.parentElement;
      if (!node || node.tagName === "BODY" || node.tagName === "FORM" || node.tagName === "MAIN") break;
    }
    return "";
  };

  const dialogOf = (el) => {
    const d = el.closest("dialog[open],[role=dialog],[role=alertdialog],[aria-modal=true]");
    if (!d) return null;
    return d;
  };
  const dialogName = (d) => short(d.getAttribute("aria-label")
    || byIds(d, d.getAttribute("aria-labelledby"))
    || (d.querySelector(HEADING) ? textOf(d.querySelector(HEADING)) : "") || "dialog", 60);

  const visible = (el, box) => {
    if (box.width < 2 || box.height < 2) return false;
    const style = el.ownerDocument.defaultView.getComputedStyle(el);
    return !(style.visibility === "hidden" || style.display === "none" || style.opacity === "0");
  };

  /* Every candidate, in document order, through open shadow roots and into
     frames on this origin, with the offset of the frame each is in. */
  const found = [];
  const walk = (root, dx, dy, depth) => {
    for (const el of root.querySelectorAll("*")) {
      if (el.closest("[data-autora]")) continue;
      found.push([el, dx, dy]);
      if (el.shadowRoot && depth < 8) walk(el.shadowRoot, dx, dy, depth + 1);
      if ((el.tagName === "IFRAME" || el.tagName === "FRAME") && depth < 4) {
        let doc = null;
        try { doc = el.contentDocument; } catch (e) {}
        if (doc && doc.documentElement) {
          const r = el.getBoundingClientRect();
          walk(doc, dx + r.left + el.clientLeft, dy + r.top + el.clientTop, depth + 1);
        }
      }
    }
  };
  walk(document, 0, 0, 0);

  /* A modal makes the rest of the page inert: listing what is behind it
     only invites clicks that land on nothing. */
  let modal = null;
  for (const d of document.querySelectorAll("dialog,[aria-modal=true]")) {
    const isModal = d.tagName === "DIALOG" ? d.matches(":modal") : true;
    if (!isModal) continue;
    const b = d.getBoundingClientRect();
    if (visible(d, b)) { modal = d; break; }
  }

  const refs = [];
  const elements = [];
  const blockers = [];
  const taken = new Set();
  const within = (el) => { for (let p = el.parentElement; p; p = p.parentElement) if (taken.has(p)) return p; return null; };
  for (const [el, dx, dy] of found) {
    if (modal && el.ownerDocument === document && !modal.contains(el)) continue;
    let target = el;
    let matched = el.matches(SELECTOR);
    // A label is only worth listing when it stands in for a control that
    // has been hidden to be restyled -- the usual custom checkbox.
    if (matched && el.tagName === "LABEL") {
      const control = el.control;
      if (!control || !/^(checkbox|radio)$/i.test(control.type || "")) continue;
      const cbox = control.getBoundingClientRect();
      if (visible(control, cbox)) continue;
      target = control;
    }
    /* A div that is only clickable because a script says so still looks
       clickable to a person: a pointer cursor, a little text, and not inside
       something already listed. */
    if (!matched) {
      if (!el.parentElement || el.children.length > 6) continue;
      const style = el.ownerDocument.defaultView.getComputedStyle(el);
      if (style.cursor !== "pointer") continue;
      const parentStyle = el.ownerDocument.defaultView.getComputedStyle(el.parentElement);
      if (parentStyle.cursor === "pointer") continue;
      const t = textOf(el) || imageLabel(el);
      if (!t || t.length > 80) continue;
      if (within(el)) continue;
      matched = true;
    }
    const box = el.getBoundingClientRect();
    if (!visible(el, box)) continue;
    // A span with tabindex inside a link is the link.
    const outer = within(el);
    if (outer && outer.tagName === "A" && !isField(el)) continue;
    const role = roleOf(target);
    const name = short(named(target) || named(el) || imageLabel(el), 120);
    const field = isField(target) || role === "textbox" || role === "combobox" || role === "searchbox";
    if (!name && !field && role !== "password") continue;
    const ref = refs.length;
    const x = box.left + dx, y = box.top + dy;
    const inView = y + box.height > -40 && y < innerHeight + 40 && x + box.width > 0 && x < innerWidth;
    const type = target.tagName === "INPUT" ? (target.getAttribute("type") || "text").toLowerCase() : null;
    const info = {
      ref, role, name,
      value: null, x: Math.round(x + box.width / 2), y: Math.round(y + box.height / 2),
      w: Math.round(box.width), h: Math.round(box.height),
      href: el.tagName === "A" ? (el.getAttribute("href") || null) : null,
      checked: null, disabled: !!(target.disabled || target.getAttribute("aria-disabled") === "true"),
      inView,
    };
    if (target.tagName === "SELECT") {
      const opts = Array.from(target.options).map((o) => clean(o.text || o.value));
      const chosen = Array.from(target.selectedOptions || []).map((o) => clean(o.text || o.value));
      info.value = chosen.join(", ") || null;
      info.options = opts.filter(Boolean).slice(0, 15);
      info.optionCount = opts.filter(Boolean).length;
    } else if (typeof target.value === "string" && type !== "password" && role !== "button" && role !== "checkbox" && role !== "radio") {
      info.value = target.value.slice(0, 80) || null;
    } else if (target.isContentEditable || role === "textbox" || role === "combobox" || role === "searchbox") {
      info.value = short(textOf(target), 80) || null;
      if (info.value === name) info.value = null;
    }
    if (typeof target.checked === "boolean" && (type === "checkbox" || type === "radio")) info.checked = target.checked;
    else if (target.hasAttribute("aria-checked")) info.checked = target.getAttribute("aria-checked") === "true";
    else if (role === "switch" || role === "menuitemcheckbox") info.checked = target.getAttribute("aria-pressed") === "true";
    if (field || role === "checkbox" || role === "radio" || role === "password" || role === "switch") {
      if (type && !/^(text|checkbox|radio|submit|button|hidden|password)$/.test(type)) info.type = type;
      const purpose = purposeOf(target);
      if (purpose && purpose.toLowerCase() !== name.toLowerCase()) info.purpose = purpose;
      const ph = target.getAttribute("placeholder");
      if (ph && clean(ph) !== name && clean(ph) !== info.value) info.placeholder = short(ph, 60);
      if (target.required || target.getAttribute("aria-required") === "true") info.required = true;
      const max = Number(target.getAttribute("maxlength"));
      if (max > 0 && max <= 12) info.maxLength = max;
      if (type === "number" || type === "date" || type === "range") {
        const lo = target.getAttribute("min"), hi = target.getAttribute("max");
        if (lo || hi) info.range = (lo || "") + ".." + (hi || "");
      }
      const hint = byIds(target, target.getAttribute("aria-describedby"));
      const invalid = target.getAttribute("aria-invalid") === "true"
        || (target.validity && !target.validity.valid && (target.value || "") !== "");
      if (invalid) {
        info.invalid = short(byIds(target, target.getAttribute("aria-errormessage")) || hint
          || target.validationMessage || "the page marks this as invalid", 120);
      } else if (hint && hint !== name) {
        info.hint = short(hint, 100);
      }
      if (role === "radio" || role === "checkbox" || field) {
        const section = sectionOf(target);
        if (section && section !== name) info.section = section;
      }
    }
    const expanded = el.getAttribute("aria-expanded");
    if (expanded === "true" || expanded === "false") info.expanded = expanded === "true";
    if (el.getAttribute("aria-selected") === "true" && role !== "option") info.selected = true;
    if (role === "option" && el.getAttribute("aria-selected") === "true") info.selected = true;
    if (el.getAttribute("aria-current") && el.getAttribute("aria-current") !== "false") info.current = true;
    const dialog = dialogOf(el);
    if (dialog) info.dialog = dialogName(dialog);
    if (inView) {
      const hit = coverOf(el, box.left + box.width / 2, box.top + box.height / 2);
      if (hit) { info.covered = hit.label; blockers.push([info, hit.block]); }
    }
    refs.push(info);
    // The label, for a restyled checkbox: it is what is on screen to click.
    elements.push(el);
    taken.add(el);
  }
  window.__autoraRefs = elements;

  /* What would dismiss the thing in the way: its own listed controls. */
  for (const [info, block] of blockers) {
    const controls = [];
    for (let i = 0; i < elements.length && controls.length < 3; i++) {
      if (refs[i].covered || refs[i].disabled || !block.contains(elements[i])) continue;
      controls.push(i);
    }
    if (controls.length) info.coverRefs = controls;
  }

  /* An open dialog sits on top of the page: whatever it asks comes first,
     and clicks behind it tend to land on it instead. */
  let dialog = null;
  for (const d of document.querySelectorAll("dialog[open],[role=dialog],[role=alertdialog],[aria-modal=true]")) {
    const b = d.getBoundingClientRect();
    if (visible(d, b) && b.width > 100 && b.height > 60) { dialog = dialogName(d); break; }
  }

  /* Where the reader is on the page -- or in the pane that does the
     scrolling, on the many apps whose page itself never moves. */
  const scroller = (() => {
    const doc = document.scrollingElement || document.documentElement;
    if (doc.scrollHeight > innerHeight + 20) return doc;
    let best = null, area = 0;
    for (const el of document.querySelectorAll("body *")) {
      if (el.scrollHeight <= el.clientHeight + 20 || el.clientHeight < 150) continue;
      const oy = getComputedStyle(el).overflowY;
      if (oy !== "auto" && oy !== "scroll") continue;
      const b = el.getBoundingClientRect();
      const a = b.width * b.height;
      if (a > area) { area = a; best = el; }
    }
    return best || doc;
  })();
  const scroll = {
    y: Math.round(scroller.scrollTop),
    max: Math.max(0, Math.round(scroller.scrollHeight - scroller.clientHeight)),
    view: Math.round(scroller === (document.scrollingElement || document.documentElement) ? innerHeight : scroller.clientHeight),
    pane: scroller !== (document.scrollingElement || document.documentElement),
  };

  /* The main content rather than the whole body: a site's menus, header and
     footer are the same on every page and are most of the text on many. A
     <main> or <article> that holds a fair share of the page is taken as it
     is; otherwise the body with its navigation, header, footer and asides
     cut out -- unless that leaves almost nothing, when the body it is. */
  const body = document.body ? (document.body.innerText || "") : "";
  const MENU_WORDS = /(^|[\\s_-])(nav|navbar|navigation|menu|sidebar|breadcrumbs?|toc|lang|languages|footer|cookie|cookies|skip)([\\s_-]|$)/i;
  const menuish = (el, outside) =>
    el.tagName === "NAV" || el.tagName === "ASIDE" || el.tagName === "FOOTER" ||
    (outside && el.tagName === "HEADER") ||
    /^(navigation|banner|contentinfo|complementary|search)$/i.test(el.getAttribute("role") || "") ||
    MENU_WORDS.test((el.getAttribute("class") || "") + " " + (el.id || ""));
  /* The root's text with its menus, language lists, tables of contents and
     the like taken out -- each once, as its outermost element. */
  const withoutMenus = (root, outside) => {
    let text = root.innerText || "";
    const cut = new Set();
    for (const el of root.querySelectorAll("*")) {
      if (!menuish(el, outside)) continue;
      let up = el.parentElement, nested = false;
      while (up && up !== root) { if (cut.has(up)) { nested = true; break; } up = up.parentElement; }
      if (nested) continue;
      cut.add(el);
      const chunk = (el.innerText || "").trim();
      if (chunk) text = text.replace(chunk, "");
    }
    return text.trim().length >= 200 ? text : (root.innerText || "");
  };
  const mainText = (() => {
    if (!document.body) return "";
    const main = document.querySelector("main, [role=main]") || document.querySelector("article");
    const own = main ? (main.innerText || "") : "";
    if (main && own.trim().length >= Math.min(400, body.length * 0.3)) return withoutMenus(main, false);
    return withoutMenus(document.body, true);
  })();
  return {
    url: location.href,
    title: document.title,
    refs,
    dialog,
    scroll,
    text: mainText.replace(/[ \\t]+/g, " ").replace(/\\n{3,}/g, "\\n\\n").trim().slice(0, 150000),
  };
})();
`;

export const STEALTH_SCRIPT = `
(() => {
  /* The functions this script replaces are marked, so that a page asking any
     of them what they are gets the answer a built-in gives: "[native code]".
     An overridden navigator property that still prints its own source is a
     louder tell than the property was. */
  const natives = new WeakMap();
  const mark = (fn, name) => {
    try { natives.set(fn, "function " + (name || "") + "() { [native code] }"); } catch {}
    return fn;
  };
  const define = (obj, prop, get) => {
    try { Object.defineProperty(obj, prop, { get, configurable: true }); } catch {}
  };

  /* -- the flag, and the globals a driven Chrome still has ---------------- */
  define(navigator, "webdriver", () => undefined);
  try {
    const c = window.chrome || (window.chrome = {});
    if (!c.runtime) {
      c.runtime = {
        id: undefined,
        connect: () => undefined,
        sendMessage: () => undefined,
        OnInstalledReason: { CHROME_UPDATE: "chrome_update", INSTALL: "install", SHARED_MODULE_UPDATE: "shared_module_update", UPDATE: "update" },
        PlatformArch: { ARM: "arm", ARM64: "arm64", MIPS: "mips", MIPS64: "mips64", X86_32: "x86-32", X86_64: "x86-64" },
        PlatformOs: { ANDROID: "android", CROS: "cros", LINUX: "linux", MAC: "mac", OPENBSD: "openbsd", WIN: "win" }
      };
    }
    if (!c.app) {
      c.app = {
        isInstalled: false,
        InstallState: { DISABLED: "disabled", INSTALLED: "installed", NOT_INSTALLED: "not_installed" },
        RunningState: { CANNOT_RUN: "cannot_run", READY_TO_RUN: "ready_to_run", RUNNING: "running" }
      };
    }
    if (!c.csi) c.csi = () => ({ onloadT: Date.now(), startE: Date.now(), pageT: 120, tran: 15 });
    if (!c.loadTimes) {
      const now = () => Date.now() / 1000;
      c.loadTimes = () => ({
        commitLoadTime: now(), connectionInfo: "h2", finishDocumentLoadTime: 0, finishLoadTime: 0,
        firstPaintTime: 0, firstPaintAfterLoadTime: 0, npnNegotiatedProtocol: "h2", navigationType: "Other",
        requestTime: now(), startLoadTime: now(), wasAlternateProtocolAvailable: false,
        wasFetchedViaSpdy: true, wasNpnNegotiated: true
      });
    }
  } catch {}

  /* -- the graphics card --------------------------------------------------
     This machine has no GPU, so WebGL is Chrome's software renderer and says
     so by name: "SwiftShader" in the unmasked renderer is one of the surest
     signs that nobody is sitting in front of the machine. Reported instead as
     the integrated Intel chip a Linux desktop of this age would have, which
     is the same story the platform and the user agent are telling. */
  const VENDOR = "Google Inc. (Intel)";
  const RENDERER = "ANGLE (Intel, Mesa Intel(R) UHD Graphics 630 (CFL GT2), OpenGL 4.6 (Core Profile) Mesa 23.1.4)";
  for (const name of ["WebGLRenderingContext", "WebGL2RenderingContext"]) {
    const proto = window[name] && window[name].prototype;
    if (!proto || !proto.getParameter) continue;
    const original = proto.getParameter;
    proto.getParameter = mark(function getParameter(parameter) {
      try {
        const info = this.getExtension && this.getExtension("WEBGL_debug_renderer_info");
        if (info) {
          if (parameter === info.UNMASKED_VENDOR_WEBGL) return VENDOR;
          if (parameter === info.UNMASKED_RENDERER_WEBGL) return RENDERER;
        }
      } catch {}
      return original.call(this, parameter);
    }, "getParameter");
  }

  /* -- a window with a browser around it ---------------------------------
     A headless browser draws no tabs and no address bar, so its window is
     exactly as tall as the page inside it -- a page can measure that, and the
     difference is around eighty pixels on a desktop. */
  define(window, "outerHeight", () => window.innerHeight + 87);
  define(window, "outerWidth", () => window.innerWidth + 16);

  /* -- what the page is allowed to ask ------------------------------------
     Chrome answers "prompt" for notifications until it is asked once; the
     driven one answers "default", which is not a state the API has. */
  try {
    const query = navigator.permissions && navigator.permissions.query;
    if (query) {
      navigator.permissions.query = mark(function query(parameters) {
        if (parameters && parameters.name === "notifications") {
          const known = typeof Notification !== "undefined" && Notification.permission !== "default";
          return Promise.resolve({
            name: "notifications",
            state: known ? Notification.permission : "prompt",
            onchange: null,
            addEventListener: () => undefined,
            removeEventListener: () => undefined,
            dispatchEvent: () => false
          });
        }
        return query.call(navigator.permissions, parameters);
      }, "query");
    }
  } catch {}

  /* -- the network ---------------------------------------------------------
     Every desktop Chrome has this; a browser without it is not a desktop
     Chrome. */
  try {
    if (!navigator.connection) {
      define(navigator, "connection", () => ({
        downlink: 10, downlinkMax: Infinity, effectiveType: "4g", rtt: 50, saveData: false,
        type: "wifi", onchange: null,
        addEventListener: () => undefined, removeEventListener: () => undefined
      }));
    }
  } catch {}

  /* -- and the last word on all of the above ------------------------------- */
  try {
    const original = Function.prototype.toString;
    const patched = function toString() {
      const fake = natives.get(this);
      return fake || original.call(this);
    };
    natives.set(patched, "function toString() { [native code] }");
    Function.prototype.toString = patched;
  } catch {}
})();
`;
