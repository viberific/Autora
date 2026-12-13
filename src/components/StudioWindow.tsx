import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { useWindowFull } from "../lib/fullscreen";
import { onStudioCommand } from "../lib/studio";
import { bounce, Transport } from "../lib/studio/engine";
import {
  addNotes, bassNotes, chordNotes, clamp, contentEnd, copyClip, drumNotes, fitBars, findClip, instrumentOf, isDrumTrack, MAX_BARS,
  MAX_BPM, MIN_BPM, newClip, newTrack, NOTE_NAMES, parseProgression, SCALE_NAMES, tidy,
  INSTRUMENTS, MAX_TRACKS, type Chord, type Clip, type InstrumentId, type Project, type ScaleName,
} from "../lib/studio/model";
import { Arrangement, headWidth, type Pick } from "./studio/Arrangement";
import { Mixer } from "./studio/Mixer";
import { GRIDS, PianoRoll, type NotesApi } from "./studio/PianoRoll";
import { BoardMenu, type BoardMenuIcon, type BoardMenuItem } from "./panacea/BoardMenu";
import { onPieceAction, pieceAction, setPieceStatus } from "../lib/pieceBus";
import { shortcut } from "../lib/panacea/keys";
import { useSong } from "./studio/useSong";
import { SaveButton, keptAs } from "./SaveButton";
import { LoadButton } from "./LoadButton";
import {
  IconCopy, IconDownload, IconEdit, IconFolder, IconMaximize, IconMetronome, IconMinimize, IconMinus, IconMusic, IconPause, IconPlay, IconPlus, IconRepeat,
  IconRotateCcw, IconRotateCw, IconSave, IconScissors, IconSearch, IconSkipBack, IconSliders, IconTable, IconTrash, IconX,
} from "./Icons";

/** Pixels per beat in the arrangement, from the zoom buttons. */
const ZOOMS = [10, 14, 20, 28, 40, 56, 80];

const timeText = (project: Project, beat: number): string => {
  const bar = Math.floor(beat / project.beatsPerBar + 1e-9);
  const within = beat - bar * project.beatsPerBar;
  const seconds = (beat * 60) / project.bpm;
  const m = Math.floor(seconds / 60);
  return `${bar + 1}.${Math.floor(within) + 1}.${Math.floor((within % 1) * 4) + 1}  ·  ${m}:${(seconds % 60).toFixed(1).padStart(4, "0")}`;
};

/**
 * Autora Music: the music window, beside the conversation.
 *
 * A song is tracks of clips of notes. The arrangement lays clips out; the editor under it is a piano roll (or a drum
 * grid); the mixer sets levels. The sound is made here, in the browser, with Web Audio (lib/studio/engine.ts). The song
 * lives on the server (server/studio.ts), where the agent's studio_* tools work on it too: what the person changes is
 * saved there, and what the agent changes is loaded here, with the clips it touched lit for a moment and the old song
 * one Ctrl+Z away.
 */
/** The clip Ctrl+C or Ctrl+X took (S-S1, PC-12): kept while the app is open, so it pastes into another song too. */
let copiedClip: Clip | null = null;

export function StudioWindow({ sessionId, phone }: { sessionId: string; phone: boolean }) {
  const song = useSong(sessionId);
  /** Save (and Ctrl+S): the song written now, and kept in Artifacts. */
  const saveRef = useRef<HTMLSpanElement>(null);
  const { saveNow } = song;
  const keep = useCallback(async () => {
    await saveNow();
    return keptAs(await fetch(`/api/studio/${encodeURIComponent(sessionId)}/keep`, { method: "POST" }));
  }, [saveNow, sessionId]);
  const { project } = song;
  const [pick, setPick] = useState<Pick>({ trackId: null, clipId: null });
  const [zoom, setZoom] = useState(3);
  const [dock, setDock] = useState<"editor" | "mixer" | "closed">("editor");
  /** The piece's menu (docs/PANACEA-SPEC.md, S-M1, MD-2): where it opens, in the board's own pixels, and the point it is about. */
  const [menu, setMenu] = useState<{ x: number; y: number; at?: { x: number; y: number } } | null>(null);
  /** The note editor's tools, read by the menu's Notes group. */
  const notesApi = useRef<NotesApi | null>(null);
  /** Open a file… from the menu: the picker, with no button of its own on a desktop. */
  const [loadNonce, setLoadNonce] = useState(0);
  /** On a desktop Music is a piece with no bar (S-W1): its name is on the board's handle and everything else in its menu. A
      phone keeps its window bar until the phone pass, as the other apps do. */
  const windowless = !phone;
  const [playing, setPlaying] = useState(false);
  const [metro, setMetro] = useState(false);
  const [rendering, setRendering] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [full, setFull] = useWindowFull();
  const root = useRef<HTMLDivElement>(null);
  const clock = useRef<HTMLSpanElement>(null);
  const transport = useRef<Transport | null>(null);
  const base = `/api/studio/${encodeURIComponent(sessionId)}`;
  const bw = ZOOMS[zoom]!;
  const head = headWidth(phone);

  if (!transport.current) transport.current = new Transport(() => song.live.current, { onEnd: () => setPlaying(false) });
  const tp = transport.current;

  // What is picked, if it is still there.
  const hit = useMemo(() => (pick.clipId ? findClip(project, pick.clipId) : null), [project, pick.clipId]);
  const track = hit?.track ?? project.tracks.find((t) => t.id === pick.trackId) ?? null;
  const clip = hit?.clip ?? null;

  // The mixer follows the song.
  useEffect(() => { tp.mix(); }, [project, tp]);
  useEffect(() => { tp.metronome = metro; }, [metro, tp]);
  useEffect(() => () => tp.dispose(), [tp]);

  // The playhead and the meter are painted straight onto the page, 60 times a second, without re-rendering anything.
  useEffect(() => {
    let frame = 0;
    const scratch = new Float32Array(1024);
    let lvl = 0;
    const paint = () => {
      const el = root.current;
      if (el) {
        const beat = tp.position();
        el.style.setProperty("--ph", String(beat));
        lvl = Math.max(tp.level(scratch), lvl * 0.88);
        el.style.setProperty("--lvl", lvl.toFixed(3));
        if (clock.current) clock.current.textContent = timeText(song.live.current, beat);
        if (tp.playing) {
          const sc = el.querySelector<HTMLElement>(".st-arr-scroll");
          const x = head + beat * bw;
          if (sc && (x > sc.scrollLeft + sc.clientWidth - 24 || x < sc.scrollLeft + head)) sc.scrollLeft = Math.max(0, x - head - 40);
        }
      }
      frame = requestAnimationFrame(paint);
    };
    frame = requestAnimationFrame(paint);
    return () => cancelAnimationFrame(frame);
  }, [tp, bw, head, song.live]);

  const play = useCallback(async () => {
    if (tp.playing) {
      tp.stop();
      setPlaying(false);
      return;
    }
    const ok = await tp.play();
    setPlaying(ok);
    if (!ok) setProblem("Your browser is holding the sound back. Tap play again.");
  }, [tp]);

  const stop = useCallback(() => {
    tp.stop(true);
    setPlaying(false);
  }, [tp]);

  const seek = useCallback((beat: number) => tp.seek(tidy(Math.max(0, beat))), [tp]);

  // What the agent asks of this window: the things only a browser can do.
  useEffect(() => {
    const off = onStudioCommand((cmd) => {
      void (async () => {
        const claim = (await fetch(`${base}/claim?id=${encodeURIComponent(cmd.id)}`, { method: "POST" }).then((r) => r.json()).catch(() => null)) as { won?: boolean } | null;
        if (!claim?.won) return;
        const reply = (ok: boolean, value: unknown) =>
          fetch(`${base}/reply`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: cmd.id, ok, value }) }).catch(() => undefined);
        try {
          if (cmd.name === "play") {
            const ok = await tp.play(typeof cmd.args.beat === "number" ? cmd.args.beat : undefined);
            setPlaying(ok);
            await reply(true, { playing: ok, blocked: !ok });
          } else if (cmd.name === "stop") {
            tp.stop();
            setPlaying(false);
            await reply(true, { playing: false });
          } else if (cmd.name === "seek") {
            tp.seek(typeof cmd.args.beat === "number" ? cmd.args.beat : 0);
            await reply(true, {});
          } else if (cmd.name === "export") {
            const wav = await bounce(song.live.current);
            const name = typeof cmd.args.name === "string" ? cmd.args.name : "song";
            const res = await fetch(`${base}/deliver?name=${encodeURIComponent(name)}`, { method: "POST", headers: { "Content-Type": "audio/wav" }, body: wav });
            const body = await res.json().catch(() => null);
            if (!res.ok) throw new Error(body?.error ?? `Autora answered ${res.status}`);
            await reply(true, body);
          } else await reply(false, { message: `The window does not know ${cmd.name}.` });
        } catch (err) {
          await reply(false, { message: err instanceof Error ? err.message : String(err) });
        }
      })();
    });
    // Only now can a command be taken: say so.
    void fetch(`${base}/ready`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ready: true }) }).catch(() => undefined);
    return () => {
      off();
      void fetch(`${base}/ready`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ready: false }), keepalive: true }).catch(() => undefined);
    };
  }, [base, tp, song.live, song.saveNow]);

  // Tell the server which clip is open, so "this clip" means something to the agent.
  useEffect(() => {
    const t = setTimeout(() => {
      void fetch(`${base}/focus`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ trackId: pick.trackId, clipId: pick.clipId }) }).catch(() => undefined);
    }, 250);
    return () => clearTimeout(t);
  }, [base, pick.trackId, pick.clipId]);

  // A clip the agent removed stops being picked.
  useEffect(() => {
    if (pick.clipId && !hit) setPick((p) => ({ trackId: p.trackId, clipId: null }));
  }, [hit, pick.clipId]);

  const sendPrompt = useCallback((text: string) => {
    void fetch(`/api/sessions/${encodeURIComponent(sessionId)}/message`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    }).then((r) => { if (!r.ok) setProblem("That did not reach Autora. Try again."); }).catch(() => setProblem("That did not reach Autora. Try again."));
  }, [sessionId]);

  const preview = useCallback((trackId: string, pitch: number, vel?: number) => { void tp.preview(trackId, pitch, vel); }, [tp]);

  /** A first part, with something in it, so there is something to hear straight away. */
  const starter = useCallback((kind: "drums" | "chords" | "bass" | "melody") => {
    const p = song.live.current;
    const minor = ["minor", "dorian", "phrygian", "harmonic minor", "minor pentatonic", "blues"].includes(p.key.scale);
    const parsed = parseProgression(minor ? "i VI III VII" : "I V vi IV", p.key);
    const chords: Chord[] = Array.isArray(parsed) ? parsed : [];
    const instrument: InstrumentId = kind === "drums" ? "kit" : kind === "bass" ? "bass" : kind === "melody" ? "lead" : "keys";
    const t = newTrack(p, instrument, kind === "drums" ? "Drums" : kind === "chords" ? "Chords" : kind === "bass" ? "Bass" : "Melody");
    const c = newClip(0, 4 * p.beatsPerBar, kind === "melody" ? "Melody" : kind === "drums" ? "Beat" : kind === "chords" ? "Chords" : "Bass line");
    if (kind === "drums") addNotes(c, drumNotes({ style: "rock", bars: 4, beatsPerBar: p.beatsPerBar, seed: 3 }));
    if (kind === "chords") addNotes(c, chordNotes(chords, { style: "block", octave: 3, beatsEach: p.beatsPerBar }));
    if (kind === "bass") addNotes(c, bassNotes(chords, { style: "eighths", octave: 2, beatsEach: p.beatsPerBar }));
    t.clips.push(c);
    song.edit((d) => { d.tracks.push(t); });
    setPick({ trackId: t.id, clipId: c.id });
    setDock("editor");
  }, [song]);

  const addTrack = (instrument: InstrumentId) => {
    const t = newTrack(song.live.current, instrument);
    song.edit((p) => { if (p.tracks.length < MAX_TRACKS) p.tracks.push(t); });
    setPick({ trackId: t.id, clipId: null });
    setMenu(null);
  };

  const removeClip = () => {
    if (!clip || !track) return;
    song.edit((d) => { const t = d.tracks.find((x) => x.id === track.id); if (t) t.clips = t.clips.filter((c) => c.id !== clip.id); });
    setPick({ trackId: track.id, clipId: null });
  };

  const onKey = (e: ReactKeyboardEvent) => {
    const target = e.target as HTMLElement;
    if (target.closest(".scrim")) return;
    const mod = e.metaKey || e.ctrlKey;
    // Ctrl+S saves wherever the focus is, the song's name field included, as it does everywhere else.
    if (mod && e.key.toLowerCase() === "s") { e.preventDefault(); if (windowless) saveSong(); else saveRef.current?.querySelector<HTMLButtonElement>(".win-save:not(.win-load)")?.click(); return; }
    // The menu key, or Shift+F10, opens the piece's menu at its top-left corner (S-Y1).
    if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) { e.preventDefault(); openMenuAtCorner(); return; }
    const typing = target.closest("input, textarea, select") !== null && !(target instanceof HTMLInputElement && target.type === "range");
    if (typing) return;
    if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); if (e.shiftKey) song.redo(); else song.undo(); }
    else if (mod && e.key.toLowerCase() === "y") { e.preventDefault(); song.redo(); }
    // On a focused button Space already means "press it".
    else if (e.key === " " && !target.closest("button")) { e.preventDefault(); void play(); }
    else if (e.key === "Home") { e.preventDefault(); stop(); }
    else if ((e.key === "Delete" || e.key === "Backspace") && clip && track && !target.closest(".st-roll")) {
      e.preventDefault();
      removeClip();
    } else if (mod && e.key.toLowerCase() === "d" && clip && track) {
      e.preventDefault();
      duplicate();
    } else if (mod && (e.key.toLowerCase() === "c" || e.key.toLowerCase() === "x") && clip && track && !target.closest(".st-roll")) {
      // Copy and Cut take the picked clip (S-S1); notes in the piano roll keep its own keys.
      e.preventDefault();
      copiedClip = structuredClone(clip);
      if (e.key.toLowerCase() === "x") removeClip();
    } else if (mod && e.key.toLowerCase() === "v" && copiedClip && track && !target.closest(".st-roll")) {
      e.preventDefault();
      paste();
    }
  };

  /** Paste: the copied clip into the picked track, at the playhead (to the quarter beat), and picked there. */
  const paste = () => {
    if (!copiedClip || !track) return;
    const at = Math.max(0, Math.round(tp.position() * 4) / 4);
    const copy = copyClip(copiedClip, at);
    song.edit((d) => { d.tracks.find((t) => t.id === track.id)?.clips.push(copy); });
    setPick({ trackId: track.id, clipId: copy.id });
  };

  const duplicate = () => {
    if (!clip || !track) return;
    const copy = copyClip(clip, clip.start + clip.length);
    song.edit((d) => { d.tracks.find((t) => t.id === track.id)?.clips.push(copy); });
    setPick({ trackId: track.id, clipId: copy.id });
  };

  const split = () => {
    if (!clip || !track) return;
    let at = Math.round(tp.position() * 4) / 4;
    if (at <= clip.start + 0.0001 || at >= clip.start + clip.length - 0.0001) at = clip.start + clip.length / 2;
    const inside = at - clip.start;
    const right = newClip(at, clip.length - inside, `${clip.name} b`);
    song.edit((d) => {
      const t = d.tracks.find((x) => x.id === track.id);
      const c = t?.clips.find((x) => x.id === clip.id);
      if (!t || !c) return;
      for (const n of c.notes) {
        if (n.start >= inside) right.notes.push({ ...n, id: `${n.id}b`, start: tidy(n.start - inside) });
        else if (n.start + n.length > inside) n.length = tidy(inside - n.start);
      }
      c.notes = c.notes.filter((n) => n.start < inside);
      c.length = tidy(inside);
      t.clips.push(right);
    });
  };

  const exportWav = async () => {
    setRendering(true);
    setProblem(null);
    try {
      const wav = await bounce(song.live.current);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(wav);
      a.download = `${project.name.replace(/[\\/:*?"<>|]+/g, "-") || "song"}.wav`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    } catch (err) {
      setProblem(`The song could not be exported: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setRendering(false);
    }
  };

  const empty = contentEnd(project) === 0;
  // With nothing to edit the dock stays out of the way of the buttons that start a song.
  const shownDock = project.tracks.length === 0 ? "closed" : dock;
  const note = song.notice ?? problem;
  const ended = Math.ceil(contentEnd(project) / project.beatsPerBar);
  const hasClip = !!(clip && track);
  const full_ = project.tracks.length >= MAX_TRACKS;
  const hasTracks = project.tracks.length > 0;

  /** Save (Ctrl+S, File's Save) with no bar: the handle says "Saving…" or "Not saved" (S-W5). */
  const keepRef = useRef(keep); keepRef.current = keep;
  const saveSong = useCallback(() => {
    setPieceStatus("studio", { saving: true });
    void keepRef.current().then(
      () => { setPieceStatus("studio", { saving: false, unsaved: false }); setProblem(null); },
      (err: unknown) => { setPieceStatus("studio", { saving: false, unsaved: true }); setProblem(`Not saved: ${err instanceof Error ? err.message : String(err)}`); },
    );
  }, []);

  /** Where a point on the screen is on the board the menu is drawn on (or on this window, when it is not on a board). */
  const menuHost = () => root.current?.closest<HTMLElement>(".pa-board") ?? root.current;
  const openMenuAt = (clientX: number, clientY: number) => {
    const host = menuHost();
    if (!host) return;
    const r = host.getBoundingClientRect();
    const k = host === root.current && host.offsetWidth ? r.width / host.offsetWidth : 1;
    const x = (clientX - r.left) / k, y = (clientY - r.top) / k;
    setMenu({ x, y, at: { x, y } });
  };
  const openMenuAtCorner = () => {
    const r = root.current?.getBoundingClientRect();
    if (r) openMenuAt(r.left + 16, r.top + 16);
  };
  const openMenuRef = useRef(openMenuAtCorner); openMenuRef.current = openMenuAtCorner;
  const onMenu = (e: ReactMouseEvent) => {
    const target = e.target as HTMLElement;
    // A field being typed in keeps the browser's own menu (copy, paste).
    if (target.closest("input:not([type=range]), textarea, select")) return;
    e.preventDefault();
    openMenuAt(e.clientX, e.clientY);
  };
  /* A finger held still opens the same menu where it is (S-X7, S-F2). */
  const holdTimer = useRef<{ x: number; y: number; t: number } | null>(null);
  const holdDown = (e: ReactPointerEvent) => {
    if (e.pointerType !== "touch") return;
    const { clientX: x, clientY: y } = e;
    if (holdTimer.current) window.clearTimeout(holdTimer.current.t);
    holdTimer.current = { x, y, t: window.setTimeout(() => { holdTimer.current = null; navigator.vibrate?.(10); openMenuAt(x, y); }, 500) };
  };
  const holdMove = (e: ReactPointerEvent) => {
    const h = holdTimer.current;
    if (h && Math.hypot(e.clientX - h.x, e.clientY - h.y) > 10) { window.clearTimeout(h.t); holdTimer.current = null; }
  };
  const holdEnd = () => { if (holdTimer.current) { window.clearTimeout(holdTimer.current.t); holdTimer.current = null; } };
  useEffect(() => holdEnd, []);

  /* The board's handle and menu ask; Music does what is its own (Board does Maximise, Close, Rename and Link to). */
  const renameTo = useRef((name: string) => song.edit((d) => { d.name = name.slice(0, 80); }, "name"));
  renameTo.current = (name: string) => song.edit((d) => { d.name = name.slice(0, 80); }, "name");
  useEffect(() => onPieceAction("studio", (action, arg) => {
    switch (action) {
      case "menu": openMenuRef.current(); return true;
      case "rename-to": if (typeof arg === "string" && arg.trim()) renameTo.current(arg.trim()); return true;
      case "save": saveSong(); return true;
      case "load": setLoadNonce((n) => n + 1); return true;
      default: return false;
    }
  }), [saveSong]);
  // The handle shows the song's name, and "Saving…" or "Not saved" from the song's own saving.
  useEffect(() => { if (windowless) setPieceStatus("studio", { name: project.name }); }, [windowless, project.name]);
  useEffect(() => { if (windowless && song.save === "error") setPieceStatus("studio", { unsaved: true }); }, [windowless, song.save]);

  const muteSolo = (key: "mute" | "solo") => track && song.edit((d) => { const t = d.tracks.find((x) => x.id === track.id); if (t) t[key] = !t[key]; });
  const removeTrack = () => {
    if (!track) return;
    song.edit((d) => { d.tracks = d.tracks.filter((t) => t.id !== track.id); });
    setPick({ trackId: null, clipId: null });
  };

  /** The menu, built as it opens from what is picked now (S-M6: what does not apply is left out, not greyed). */
  const buildMenu = (): { icons: BoardMenuIcon[]; items: BoardMenuItem[] } => {
    const close = () => setMenu(null);
    const run = (fn: () => void) => () => { fn(); close(); };
    const icons: BoardMenuIcon[] = [
      { label: playing ? "Pause" : "Play", icon: playing ? <IconPause size={16} /> : <IconPlay size={16} />, act: () => void play(), why: "Always here" },
    ];
    if (hasClip) {
      icons.push({ label: "Split", icon: <IconScissors size={16} />, act: split, why: "For the picked clip" });
      icons.push({ label: "Duplicate", icon: <IconCopy size={16} />, act: duplicate, why: "For the picked clip" });
      icons.push({ label: "Delete clip", icon: <IconTrash size={16} />, act: removeClip, why: "For the picked clip" });
    } else if (hasTracks) {
      icons.push({ label: "Loop", icon: <IconRepeat size={16} />, on: project.loop, act: () => song.edit((d) => { d.loop = !d.loop; }), why: "For the song" });
      icons.push({ label: "Metronome", icon: <IconMetronome size={16} />, on: metro, act: () => setMetro(!metro), why: "For the song" });
    }
    if (hasTracks) icons.push({ label: "Mixer", icon: <IconSliders size={16} />, on: dock === "mixer", act: () => setDock(dock === "mixer" ? "editor" : "mixer"), why: "For the song" });

    const api = notesApi.current;
    const notesOn = hasClip && shownDock === "editor" && api;
    const items: BoardMenuItem[] = [
      { label: "Add track", icon: <IconPlus size={15} />, controls: () => (
        <div className="st-menu-chips">
          {INSTRUMENTS.map((i) => <button key={i.id} type="button" className="st-add-chip" disabled={full_} title={i.about} onClick={() => addTrack(i.id)}>{i.name}</button>)}
        </div>
      ) },
      ...(track ? [{ label: "Track", icon: <IconMusic size={15} />, items: [
        { label: track.mute ? "Unmute" : "Mute", act: run(() => muteSolo("mute")) },
        { label: track.solo ? "Stop solo" : "Solo", act: run(() => muteSolo("solo")) },
        { label: "Delete track", icon: <IconTrash size={15} />, act: run(removeTrack) },
      ] }] : []),
      ...(hasClip ? [{ label: "Clip", icon: <IconScissors size={15} />, items: [
        { label: "Split at the playhead", icon: <IconScissors size={15} />, act: run(split) },
        { label: "Duplicate", icon: <IconCopy size={15} />, act: run(duplicate), keys: "Ctrl+D" },
        { label: "Copy", act: run(() => { if (clip) copiedClip = structuredClone(clip); }), keys: "Ctrl+C" },
        { label: "Cut", act: run(() => { if (clip) { copiedClip = structuredClone(clip); removeClip(); } }), keys: "Ctrl+X" },
        { label: "Delete", icon: <IconTrash size={15} />, act: run(removeClip), keys: shortcut("remove") },
        ...(shownDock !== "editor" ? [{ label: "Open in the piano roll", icon: <IconTable size={15} />, act: run(() => setDock("editor")) }] : []),
      ] }] : []),
      ...(copiedClip && track ? [{ label: "Paste", icon: <IconCopy size={15} />, act: run(paste), keys: shortcut("paste") }] : []),
      ...(notesOn ? [{ label: "Notes", icon: <IconTable size={15} />, items: [
        ...(api.tidy ? [{ label: "Tidy timing", act: run(api.tidy) }] : []),
        { label: "Humanize", act: run(api.humanize) },
        ...(api.transpose ? [
          { label: "Up a semitone", act: run(() => api.transpose!(1)) }, { label: "Down a semitone", act: run(() => api.transpose!(-1)) },
          { label: "Up an octave", act: run(() => api.transpose!(12)) }, { label: "Down an octave", act: run(() => api.transpose!(-12)) },
        ] : []),
        ...(api.repeat && api.picked ? [{ label: "Repeat the picked notes", icon: <IconCopy size={15} />, act: run(api.repeat) }] : []),
        ...(api.selectAll && api.total ? [{ label: "Select all", act: run(api.selectAll), keys: "Ctrl+A" }] : []),
        ...(api.remove && api.picked ? [{ label: "Delete the picked notes", icon: <IconTrash size={15} />, act: run(api.remove), keys: shortcut("remove") }] : []),
        ...(api.total ? [{ label: "Clear every note", act: run(api.clear) }] : []),
      ] }, { label: api.drums ? "Steps" : api.force !== undefined ? "Grid and force" : "Grid", icon: <IconSliders size={15} />, controls: () => (
        <div className="st-menu-controls">
          <label className="st-field">{api.drums ? "Steps" : "Snap"}
            <select defaultValue={api.snap} onChange={(e) => api.setSnap(Number(e.target.value))}>
              {GRIDS.map(([name, v]) => <option key={name} value={v}>{name}</option>)}
            </select>
          </label>
          {api.force !== undefined && api.setForce && (
            <label className="st-field">Force
              <input type="range" min={5} max={100} defaultValue={api.force} aria-label="Force of the picked notes" onChange={(e) => api.setForce!(Number(e.target.value))} />
            </label>
          )}
        </div>
      ) }] : []),
      { label: "Song", icon: <IconMusic size={15} />, controls: () => songControls },
      { label: "Playback", icon: <IconPlay size={15} />, items: [
        { label: playing ? "Pause" : "Play", icon: playing ? <IconPause size={15} /> : <IconPlay size={15} />, act: run(() => void play()), keys: "Space" },
        { label: "To the start", icon: <IconSkipBack size={15} />, act: run(stop), keys: "Home" },
        ...(hasTracks ? [
          { label: project.loop ? "Loop: on" : "Loop", icon: <IconRepeat size={15} />, act: run(() => song.edit((d) => { d.loop = !d.loop; })) },
          { label: metro ? "Metronome: on" : "Metronome", icon: <IconMetronome size={15} />, act: run(() => setMetro(!metro)) },
        ] : []),
      ] },
      ...(hasTracks ? [{ label: "View", icon: <IconSearch size={15} />, items: [
        ...(zoom < ZOOMS.length - 1 ? [{ label: "Zoom in", icon: <IconPlus size={15} />, act: () => setZoom(Math.min(ZOOMS.length - 1, zoom + 1)) }] : []),
        ...(zoom > 0 ? [{ label: "Zoom out", icon: <IconMinus size={15} />, act: () => setZoom(Math.max(0, zoom - 1)) }] : []),
        { label: shownDock === "editor" ? "Hide the piano roll" : "Piano roll", icon: <IconTable size={15} />, act: run(() => setDock(dock === "editor" ? "closed" : "editor")) },
        { label: dock === "mixer" ? "Hide the mixer" : "Mixer", icon: <IconSliders size={15} />, act: run(() => setDock(dock === "mixer" ? "editor" : "mixer")) },
      ] }] : []),
      { label: "File", icon: <IconFolder size={15} />, items: [
        { label: "Save", icon: <IconSave size={15} />, act: run(() => { if (windowless) saveSong(); else saveRef.current?.querySelector<HTMLButtonElement>(".win-save:not(.win-load)")?.click(); }), keys: shortcut("save") },
        ...(song.canUndo ? [{ label: "Undo", icon: <IconRotateCcw size={15} />, act: run(song.undo), keys: shortcut("undo") }] : []),
        ...(song.canRedo ? [{ label: "Redo", icon: <IconRotateCw size={15} />, act: run(song.redo), keys: shortcut("redo") }] : []),
        ...(windowless ? [{ label: "Rename", icon: <IconEdit size={15} />, act: run(() => pieceAction("studio", "rename")), keys: shortcut("rename") }] : []),
        { label: "Open a file…", icon: <IconFolder size={15} />, act: run(() => setLoadNonce((n) => n + 1)) },
        ...(!empty ? [{ label: rendering ? "Exporting…" : "Export audio (.wav)", icon: <IconDownload size={15} />, act: run(() => void exportWav()) }] : []),
        windowless
          ? { label: "Maximise", icon: <IconMaximize size={15} />, act: run(() => pieceAction("studio", "max")) }
          : { label: full ? "Back to the conversation" : "Full screen", icon: full ? <IconMinimize size={15} /> : <IconMaximize size={15} />, act: run(() => setFull(!full)) },
        ...(windowless ? [{ label: "Close", icon: <IconX size={15} />, act: run(() => pieceAction("studio", "close")) }] : []),
      ] },
    ];
    return { icons, items };
  };

  const songControls = (
            <div className="st-song">
              <label className="st-field"><span className="st-label">Tempo</span>
                <span className="st-stepper">
                  <button onClick={() => song.edit((d) => { d.bpm = clamp(d.bpm - 1, MIN_BPM, MAX_BPM); }, "bpm")} aria-label="Slower"><IconMinus size={11} /></button>
                  <input type="number" min={MIN_BPM} max={MAX_BPM} value={Math.round(project.bpm)} aria-label="Tempo in beats per minute"
                    onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v) && v > 0) song.edit((d) => { d.bpm = clamp(v, MIN_BPM, MAX_BPM); }, "bpm"); }} />
                  <button onClick={() => song.edit((d) => { d.bpm = clamp(d.bpm + 1, MIN_BPM, MAX_BPM); }, "bpm")} aria-label="Faster"><IconPlus size={11} /></button>
                </span>
                <span className="st-unit">bpm</span>
              </label>
              <label className="st-field"><span className="st-label">Key</span>
                <span className="st-keypick">
                  <select value={project.key.root} aria-label="Key note" onChange={(e) => song.edit((d) => { d.key.root = Number(e.target.value); })}>
                    {NOTE_NAMES.map((n, i) => <option key={n} value={i}>{n}</option>)}
                  </select>
                  <select value={project.key.scale} aria-label="Scale" onChange={(e) => song.edit((d) => { d.key.scale = e.target.value as ScaleName; })}>
                    {SCALE_NAMES.map((sc) => <option key={sc} value={sc}>{sc}</option>)}
                  </select>
                </span>
              </label>
              <label className="st-field"><span className="st-label">Bars</span>
                <span className="st-stepper">
                  <button disabled={project.bars <= Math.max(1, ended)} onClick={() => song.edit((d) => { d.bars = Math.max(Math.max(1, ended), d.bars - 1); })} aria-label="Fewer bars"><IconMinus size={11} /></button>
                  <input type="number" min={1} max={MAX_BARS} value={project.bars} aria-label="Bars"
                    onChange={(e) => { const v = Math.round(Number(e.target.value)); if (Number.isFinite(v)) song.edit((d) => { d.bars = clamp(v, Math.max(1, Math.ceil(contentEnd(d) / d.beatsPerBar)), MAX_BARS); fitBars(d); }, "bars"); }} />
                  <button disabled={project.bars >= MAX_BARS} onClick={() => song.edit((d) => { d.bars = Math.min(MAX_BARS, d.bars + 1); })} aria-label="More bars"><IconPlus size={11} /></button>
                </span>
                <span className="st-unit">bars</span>
              </label>
            </div>
  );

  return (
    <div
      ref={root}
      className={`pdf-window st-window ${phone ? "is-phone" : "is-desk"}${phone && full ? " is-full" : ""}${windowless ? " is-windowless" : ""}`}
      tabIndex={0}
      onKeyDown={onKey}
      onContextMenu={onMenu}
      onPointerDownCapture={holdDown}
      onPointerMoveCapture={holdMove}
      onPointerUpCapture={holdEnd}
      onPointerCancelCapture={holdEnd}
      aria-label="Panacea · Music"
    >
      {windowless && <LoadButton app="studio" session={sessionId} buttonHidden openNonce={loadNonce} />}
      {!windowless && <div className="pdf-bar">
        <span className="pdf-bar-ico" aria-hidden="true"><IconMusic size={14} /></span>
        <span className="pdf-bar-app">Music</span>
        <input
          className="st-song-name"
          value={project.name}
          size={Math.max(4, project.name.length + 1)}
          maxLength={80}
          aria-label="Song name"
          onChange={(e) => song.edit((d) => { d.name = e.target.value; }, "name")}
        />
        {/* Saving is silent when it works: only a save in progress or one that failed is said. */}
        <span className={`pdf-bar-note st-save is-${song.save}`}>{song.save === "saving" ? "Saving…" : song.save === "error" ? "Not saved" : ""}</span>
        <div className="spacer" />
        <span ref={saveRef} className="st-save-btn">
          <LoadButton app="studio" session={sessionId} phone={phone} openNonce={loadNonce} />
          <SaveButton onSave={keep} phone={phone} />
        </span>
        <button className="st-tool st-export" onClick={() => void exportWav()} disabled={rendering || empty} title="Save the song as a WAV file" aria-label="Export as WAV"><IconDownload size={13} /><span className="st-export-text">{rendering ? "Rendering…" : "Export"}</span></button>
        {phone && (
          <button className="btn icon ghost pdf-full-btn" onClick={() => setFull(!full)} title={full ? "Back to the conversation" : "Full screen"} aria-label={full ? "Back to the conversation" : "Full screen"} aria-pressed={full}>
            {full ? <IconMinimize size={14} /> : <IconMaximize size={14} />}
          </button>
        )}
      </div>}

      {/* The transport stays on the piece as a small strip (Brian, 2026-12-12): Play, back to the start and the time. */}
      <div className="st-transport">
        <div className="st-trow">
          <button className="st-play" onClick={() => void play()} aria-label={playing ? "Pause" : "Play"} title={playing ? "Pause (Space)" : "Play (Space)"}>
            {playing ? <IconPause size={18} /> : <IconPlay size={18} />}
          </button>
          <button className="st-icon" onClick={stop} aria-label="Back to the start" title="Back to the start (Home)"><IconSkipBack size={15} /></button>
          <span className="st-clock" ref={clock} aria-label="Position">1.1.1  ·  0:00.0</span>
          <div className="spacer" />
          <div className="st-meter-h" aria-hidden="true"><i /></div>
        </div>
      </div>

      {note && (
        <div className="pdf-problem" role="status">
          {note}
          <button className="st-x" onClick={() => { setProblem(null); song.dismiss(); }} aria-label="Dismiss"><IconX size={11} /></button>
        </div>
      )}

      <Arrangement
        project={project}
        bw={bw}
        head={head}
        edit={song.edit}
        pick={pick}
        onPick={setPick}
        flash={song.flash}
        onSeek={seek}
        hold={song.hold}
        sendPrompt={sendPrompt}
        starter={starter}
      />

      <div className={`st-dock is-${shownDock}${shownDock === "editor" && !clip ? " is-idle" : ""}`}>
        {clip && track && shownDock === "editor" && (
          <div className="st-dock-bar">
            <b className="st-dock-title">{isDrumTrack(track) ? "Drums" : "Piano roll"}</b>
            <input className="st-clip-name-input" value={clip.name} maxLength={40} aria-label="Clip name"
              onChange={(e) => song.edit((d) => { const c = findClip(d, clip.id); if (c) c.clip.name = e.target.value; }, `cn-${clip.id}`)} />
            <span className="st-hint">{(clip.length / project.beatsPerBar).toFixed(clip.length % project.beatsPerBar ? 2 : 0)} bars · {clip.notes.length} notes · {instrumentOf(track.instrument).name}</span>
          </div>
        )}
        {shownDock === "editor" && (
          <div className="st-dock-body">
            {/* No standing instructions here (S-P4): with no clip picked the editor is simply empty. */}
            {clip && track && <PianoRoll project={project} track={track} clip={clip} bw={Math.max(24, Math.min(80, bw * 2))} edit={song.edit} hold={song.hold} preview={preview} api={notesApi} onMenu={onMenu} />}
          </div>
        )}
        {shownDock === "mixer" && (
          <div className="st-dock-body"><Mixer project={project} edit={song.edit} sendPrompt={sendPrompt} /></div>
        )}
      </div>

      {menu && (() => {
        const { icons, items } = buildMenu();
        const host = menuHost();
        const m = <BoardMenu x={menu.x} y={menu.y} at={menu.at} label={project.name || "Music"} icons={icons} items={items} pins="music"
          onClose={() => { setMenu(null); root.current?.focus({ preventScroll: true }); }}
          ask={(text) => { setMenu(null); sendPrompt(`${text}\n\n(About the song "${project.name}" in Music${clip ? `, the clip "${clip.name}"` : ""}.)`); }} />;
        return host && host !== root.current ? createPortal(m, host) : m;
      })()}
    </div>
  );
}
