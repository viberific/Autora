/* THE SCORE AND THE SOUND, every frame. The words are text objects on the HUD layer; the sounds are made here, so there are no files to lose. */
const S = runtimeScene.skate;
const dt = Math.min(runtimeScene.getTimeManager().getElapsedTime() / 1000, 0.05);
const game = runtimeScene.getGame(), W = game.getGameResolutionWidth(), H = game.getGameResolutionHeight();
const text = (name, words, x, y, align = 0) => {
  const o = runtimeScene.getObjects(name)[0];
  if (!o) return;
  if (o.getString() !== words) o.setString(words);
  o.setX(x - o.getWidth() * align); o.setY(y);
};
const top = 22;
if (S.best === undefined) { try { S.best = Number(localStorage.getItem("skate-best")) || 0; } catch { S.best = 0; } }
S.shown = (S.shown || 0) + (S.score - (S.shown || 0)) * (1 - Math.exp(-dt * 10));
if (Math.abs(S.score - S.shown) < 1) S.shown = S.score;
text("Score", Math.round(S.shown).toLocaleString("en"), 28, top);
const s = Math.ceil(S.left);
text("Time", `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`, W - 28, top, 1);
text("Letters", "SKATE".split("").map((l) => (S.letters.includes(l) ? l : "·")).join(" "), 28, top + 50);
const now = S.tricks.length ? `${S.tricks.slice(-4).join(" + ")}\n${Math.round(S.points).toLocaleString("en")} × ${S.tricks.length}` : "";
S.saidFor = Math.max(0, S.saidFor - dt);
if (S.left <= 0 && S.state !== "air" && !S.done) { S.done = true; S.newBest = S.score > S.best; if (S.newBest) { S.best = S.score; try { localStorage.setItem("skate-best", String(S.best)); } catch { /* a game played in a box keeps nothing */ } } }
text("Combo", S.done ? "" : now || (S.saidFor > 0 ? S.said : ""), W / 2, H * 0.8, 0.5);
text("Final", S.done ? `${S.newBest ? "New best" : "Time"}\n${S.score.toLocaleString("en")}${S.newBest ? "" : `\nBest ${S.best.toLocaleString("en")}`}` : "", W / 2, H * 0.24, 0.5);

// Sound starts with the first key or touch: a browser lets no page make any before.
const pressed = game.getInputManager().anyKeyPressed() || game.getInputManager().anyMouseButtonPressed();
if (!game.skateSound && pressed) {
  try {
    const ac = new AudioContext(), out = ac.createGain();
    out.gain.value = 0.5; out.connect(ac.destination);
    const noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate), d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const hiss = (type, hz, q) => { const n = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(); n.buffer = noise; n.loop = true; f.type = type; f.frequency.value = hz; f.Q.value = q; g.gain.value = 0; n.connect(f); f.connect(g); g.connect(out); n.start(); return { f, g }; };
    const hit = (hz, long, loud, type = "bandpass") => { const n = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(); n.buffer = noise; f.type = type; f.frequency.value = hz; f.Q.value = 1.2; g.gain.setValueAtTime(loud, ac.currentTime); g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + long); n.connect(f); f.connect(g); g.connect(out); n.start(0, Math.random() * 0.5, long); };
    const tone = (hz, at) => { const o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = hz; g.gain.setValueAtTime(0.0001, ac.currentTime + at); g.gain.exponentialRampToValueAtTime(0.25, ac.currentTime + at + 0.01); g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + at + 0.35); o.connect(g); g.connect(out); o.start(ac.currentTime + at); o.stop(ac.currentTime + at + 0.4); };
    game.skateSound = { ac, roll: hiss("lowpass", 300, 0.5), scrape: hiss("bandpass", 2600, 3), hit, tone };
  } catch { game.skateSound = { off: true }; }
}
const A = game.skateSound;
if (A && !A.off) {
  const t = A.ac.currentTime;
  A.roll.g.gain.setTargetAtTime(S.state === "ground" ? Math.min(0.5, Math.abs(S.speed) / 2200) : 0, t, 0.04);
  A.roll.f.frequency.setTargetAtTime(160 + Math.abs(S.speed) * 0.5, t, 0.1);
  A.scrape.g.gain.setTargetAtTime(S.state === "grind" ? 0.28 : 0, t, 0.02);
  for (const e of S.events) {
    if (e === "pop") { A.hit(1500, 0.07, 1); A.hit(240, 0.12, 0.9, "lowpass"); }
    if (e === "land") { A.hit(700, 0.09, 0.9); A.hit(150, 0.18, 1, "lowpass"); }
    if (e === "grind") A.hit(3200, 0.12, 0.8);
    if (e === "slam") { A.hit(180, 0.4, 1, "lowpass"); A.hit(900, 0.25, 0.5); }
    if (e === "letter") { A.tone(660, 0); A.tone(990, 0.09); }
  }
}
