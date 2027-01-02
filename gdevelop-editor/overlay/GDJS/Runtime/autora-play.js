/*
 * The person's hands on a running game: put into the page every game runs in (GDJS/Runtime/index.html, patches.mjs), so into the one
 * Autora plays and the one it exports. It needs nothing from whoever made the game.
 *
 *   - It hears which keys the game asks about, as it asks (every rule, behaviour and script goes through the input manager). On a
 *     touch screen those keys become buttons over the game: a game made for a keyboard can be played with two thumbs. A game that
 *     reads fingers by itself has its own controls and is given none. A button says what the game calls it: a global structure
 *     variable "Controls", with a text for each key ({ Space: "Ollie" }); without one, the key's own name.
 *   - It tells the editor around it (previews only, by postMessage; BrowserPreviewWindow.js passes it on):
 *       {autoraPlay: {menu: {x, y}}}   a right-click, the menu key or Shift+F10: the piece's menu (S-M1). Not when the game uses it
 *       {autoraPlay: {stop: true}}     Escape, when the game does nothing with Escape
 *       {autoraPlay: {near}}           the pointer came to the top of the game, where Stop is, or left it
 *       {autoraPlay: {keys: [...]}}    what the game listens to, for the menu and for the agent's game_play
 *   - It takes a changed setting into the game as it runs: {autoraPlay: 'feel', name, value} for a number of the "Feel" variable,
 *     {autoraPlay: 'set', object, behavior, call, value} for a behaviour's.
 */
(function () {
  var NAMED = { Left: '◀', Right: '▶', Up: '▲', Down: '▼', Return: 'Enter', LShift: 'Shift', LControl: 'Ctrl', LAlt: 'Alt' };
  var ARROWS = ['Left', 'Right', 'Up', 'Down'];
  var WASD = { a: 'Left', d: 'Right', w: 'Up', s: 'Down' };

  window.autoraPlay = function (game) {
    if (game.isInGameEdition()) return;
    var input = gdjs.evtTools.input;
    var nameOf = {};
    for (var n in input.keysNameToCode) nameOf[input.keysNameToCode[n]] = n;
    // What the scene that is running has asked about so far.
    var asked = {}, fingers = false, pointed = false, rightButton = false, anyKey = false, scene = null, dirty = false;
    var preview = game.isPreview() && window.parent !== window;
    var tell = function (what) { if (preview) window.parent.postMessage({ autoraPlay: what }, '*'); };

    var manager = gdjs.InputManager.prototype;
    var hear = function (method, heard) {
      var own = manager[method];
      if (!own) return;
      manager[method] = function (a) { heard(a); return own.apply(this, arguments); };
    };
    var key = function (code) { if (nameOf[code] && !asked[code]) { asked[code] = true; dirty = true; } };
    ['isKeyPressed', 'wasKeyJustPressed', 'wasKeyReleased'].forEach(function (m) { hear(m, key); });
    ['anyKeyPressed', 'anyKeyReleased'].forEach(function (m) { hear(m, function () { anyKey = true; }); });
    ['getStartedTouchIdentifiers', 'getAllTouchIdentifiers', 'popStartedTouch', 'getTouchX'].forEach(function (m) {
      hear(m, function () { if (!fingers) { fingers = true; dirty = true; } });
    });
    // By the game's rules, not the input manager: the engine asks that itself about every button pressed.
    ['isMouseButtonPressed', 'isMouseButtonReleased'].forEach(function (m) {
      var own = input[m];
      if (own) input[m] = function (_, button) { if (button === 'Right') rightButton = true; return own.apply(this, arguments); };
    });
    // A condition about a pointer on an object: the game has buttons of its own.
    var onObject = input.cursorOnObject;
    if (onObject) input.cursorOnObject = function () { if (!pointed) { pointed = true; dirty = true; } return onObject.apply(this, arguments); };

    var keys = function () {
      var has = Object.keys(asked).map(function (c) { return nameOf[c]; });
      return has.filter(function (k) {
        if (/^Numpad/.test(k) && k.length > 7) return has.indexOf(k.slice(6)) < 0;
        // The same key on the other side.
        if (/^R(Shift|Control|Alt|System)$/.test(k)) return has.indexOf('L' + k.slice(1)) < 0;
        return true;
      });
    };
    var said = function (k) {
      var v = game.getVariables();
      var labels = v.has('Controls') ? v.get('Controls') : null;
      var own = labels && labels.hasChild(k) ? labels.getChild(k).getAsString() : '';
      return own.slice(0, 14) || NAMED[k] || (k.length === 1 ? k.toUpperCase() : k.replace(/^Num(?=\d$)/, ''));
    };

    var pad = null;
    var held = {};
    var send = function (k, down) {
      var code = input.keysNameToCode[k], m = game.getInputManager();
      held[k] = (held[k] || 0) + (down ? 1 : -1);
      if (down && held[k] === 1) m.onKeyPressed(code % 1000, Math.floor(code / 1000));
      if (!down && held[k] <= 0) { delete held[k]; m.onKeyReleased(code % 1000, Math.floor(code / 1000)); }
    };
    var letGo = function () {
      for (var k in held) { held[k] = 1; send(k, false); }
      if (pad) pad.querySelectorAll('.is-down').forEach(function (b) { b.classList.remove('is-down'); });
    };

    var touch = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    var draw = function () {
      var list = keys();
      var arrows = ARROWS.filter(function (k) { return list.indexOf(k) >= 0; });
      var byLetter = {};
      if (!arrows.length && list.indexOf('a') >= 0 && list.indexOf('d') >= 0) for (var w in WASD) if (list.indexOf(w) >= 0) byLetter[WASD[w]] = w;
      var move = arrows.length ? arrows : Object.keys(byLetter);
      var rest = list.filter(function (k) {
        // The letters that do what the arrows do are the same four buttons; leaving is the piece's own.
        if (move.indexOf(k) >= 0 || k === 'Escape' || /^F\d/.test(k)) return false;
        return !(move.length > 1 && WASD[k] && list.indexOf('a') >= 0 && list.indexOf('d') >= 0);
      });
      var v = game.getVariables();
      var named = v.has('Controls') ? v.get('Controls') : null;
      // The ones the game has a name for come first, and there is room for six. The first is under the thumb;
      // what would end the run by a slip of it is furthest away.
      var place = function (k) { return /restart|again|retry|pause|menu|quit|exit/i.test(said(k)) ? 2 : named && named.hasChild(k) ? 0 : 1; };
      rest.sort(function (a, b) { return place(a) - place(b); });
      rest = rest.slice(0, 6);
      letGo();
      if (pad) { pad.remove(); pad = null; }
      if (!touch || fingers || pointed || !(move.length || rest.length)) return;
      pad = document.createElement('div');
      pad.className = 'autora-pad';
      var side = function (name, all, label) {
        var box = document.createElement('div');
        box.className = 'autora-pad-' + name;
        all.forEach(function (k) {
          var b = document.createElement('div');
          b.setAttribute('role', 'button');
          b.className = 'key-' + k.toLowerCase();
          b.dataset.key = byLetter[k] || k;
          b.textContent = label(k);
          b.setAttribute('aria-label', said(b.dataset.key) === NAMED[k] ? k : said(b.dataset.key));
          box.appendChild(b);
        });
        pad.appendChild(box);
      };
      side('move', move, function (k) { return NAMED[k]; });
      side('do', rest, said);
      /* A finger is followed: it slides from one button to the next as a thumb does, and lets go wherever it lifts. */
      var on = {};
      var at = function (id, x, y) {
        var el = x === null ? null : document.elementFromPoint(x, y);
        var b = el && el.dataset && el.dataset.key ? el : null;
        if (on[id] === b) return;
        if (on[id]) { on[id].classList.remove('is-down'); send(on[id].dataset.key, false); }
        on[id] = b;
        if (b) { b.classList.add('is-down'); send(b.dataset.key, true); }
      };
      var each = function (e, lifted) {
        e.preventDefault();
        for (var i = 0; i < e.changedTouches.length; i++) {
          var t = e.changedTouches[i];
          at(t.identifier, lifted ? null : t.clientX, t.clientY);
        }
      };
      pad.addEventListener('touchstart', function (e) { each(e, false); }, { passive: false });
      pad.addEventListener('touchmove', function (e) { each(e, false); }, { passive: false });
      pad.addEventListener('touchend', function (e) { each(e, true); }, { passive: false });
      pad.addEventListener('touchcancel', function (e) { each(e, true); }, { passive: false });
      document.body.appendChild(pad);
    };

    // The keys are heard as the game runs, a few at a time: the buttons are drawn once it has been still for a moment.
    setInterval(function () {
      var now = game.getSceneStack().getCurrentScene();
      if (now !== scene) {
        if (scene) { asked = {}; fingers = pointed = anyKey = false; dirty = true; }
        scene = now;
        return;
      }
      if (!dirty) return;
      dirty = false;
      draw();
      tell({ keys: keys().map(function (k) { return { key: k, says: said(k) }; }), fingers: fingers || pointed });
    }, 250);

    window.addEventListener('touchstart', function (e) {
      if (!touch) { touch = true; draw(); }
      // "Press any key" is a tap here.
      if (anyKey && !(pad && pad.contains(e.target))) { send('Space', true); setTimeout(function () { if (held.Space) send('Space', false); }, 90); }
    }, { capture: true, passive: true });
    window.addEventListener('blur', function () { letGo(); game.getInputManager().releaseAllPressedKeys(); });

    var byFinger = false;
    window.addEventListener('pointerdown', function (e) { byFinger = e.pointerType === 'touch'; }, true);
    window.addEventListener('contextmenu', function (e) {
      e.preventDefault();
      // A finger held on a game is playing it.
      if (!byFinger && !rightButton) tell({ menu: { x: e.clientX, y: e.clientY } });
    }, true);
    window.addEventListener('keydown', function (e) {
      if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
        e.preventDefault();
        tell({ menu: { x: innerWidth / 3, y: innerHeight / 3 } });
      } else if (e.key === 'Escape' && !asked[27] && !document.pointerLockElement) tell({ stop: true });
    }, true);
    var near = false;
    window.addEventListener('mousemove', function (e) {
      if (near !== e.clientY < 72) { near = !near; tell({ near: near }); }
    }, true);
    document.documentElement.addEventListener('mouseleave', function () { if (near) { near = false; tell({ near: false }); } });

    window.addEventListener('message', function (e) {
      if (!preview || e.source !== window.parent || !e.data || typeof e.data.value !== 'number') return;
      var d = e.data, now = game.getSceneStack().getCurrentScene();
      if (d.autoraPlay === 'feel' && typeof d.name === 'string') {
        [game.getVariables(), now && now.getVariables()].forEach(function (v) {
          if (v && v.has('Feel') && v.get('Feel').hasChild(d.name)) v.get('Feel').getChild(d.name).setNumber(d.value);
        });
      } else if (d.autoraPlay === 'set' && now && /^set[A-Z]\w*$/.test(d.call)) {
        now.getObjects(d.object).forEach(function (o) {
          var b = o.getBehavior(d.behavior);
          if (b && typeof b[d.call] === 'function') b[d.call](d.value);
        });
      }
    });
    // For the agent's own look at the game (server/gameplay.ts).
    window.autoraPlayKeys = function () { return { keys: (anyKey ? [{ key: 'any key' }] : []).concat(keys().map(function (k) { return { key: k, says: said(k) }; })), fingers: fingers || pointed }; };
  };
})();
