import { pieceAction, pieceStatusOf, type PieceAction } from "../../lib/pieceBus";
import { shortcut } from "../../lib/panacea/keys";
import { FILE_WORDS } from "../../lib/panacea/fileOrder";
import type { PieceKey } from "../../lib/workspace";
import type { BoardMenuEntry, BoardMenuIcon, BoardMenuItem } from "./BoardMenu";
import { IconCopy, IconEdit, IconFolder, IconHand, IconLink, IconMaximize, IconMinimize, IconRotateCcw, IconRotateCw, IconSave, IconX, IconClock, IconSparkle } from "../Icons";

type Act = () => void;
/** A step back or forward: `off` while there is none (it stays, greyed, S-W3); `label` names the step ("Undo Crop"). */
type Step = { act: Act; off?: boolean; label?: string };

/**
 * The File group of a piece the page draws a menu for (docs/PANACEA-SPEC.md, S-W3; lib/panacea/fileOrder.ts): one order and
 * one set of words for every kind, so Save, Open a file… and Close are always first and Close is never buried. A kind gives
 * what it can do; what it cannot is left out, except Save, Undo and Redo, which are always there and greyed when they cannot
 * run. Rename, Link to…, Maximise and Close are the board's and need nothing from the kind.
 */
export function fileGroup(p: {
  /** A hosted piece's key: the board then does Close, Rename, Link to… and Maximise. A canvas piece (photo, table, board) has
      none and gives those itself. */
  key?: PieceKey;
  /** Kept as a file: Save and Open a file… (the handle has them too, S-W2). */
  save?: { act: Act; off?: boolean };
  open?: Act;
  /** A new, empty piece of this kind ("New song"). */
  newWork?: { label: string; act: Act };
  /** Undo and Redo, on this piece's own history. Absent on a kind with none (Phone, Apps, Web). */
  undo?: Step;
  redo?: Step;
  history?: Act;
  /** A copy of the file. Ctrl+D is the canvas's own pieces' only: in a hosted one it copies what is picked there. */
  duplicate?: Act;
  /** Block ③'s own extras ("Clear", a phone's "Page view"). */
  piece?: BoardMenuEntry[];
  /** Block ④: Download, Export…, Print. */
  out?: BoardMenuEntry[];
  /** The board does Rename, Link to…, Maximise and Close for a hosted piece; the canvas's own pieces give their own. */
  rename?: Act;
  close?: Act;
  max?: { act: Act; maxed: boolean };
  /** Link to…: given by the canvas's own pieces; a hosted piece's comes from the board (its status says when). */
  link?: Act;
  /** How an entry runs: the window's own wrapper (one that closes the menu and gives the keys back to its frame). */
  wrap?: (act: Act) => Act;
}): BoardMenuItem {
  const w = p.wrap ?? ((a: Act) => a);
  const s = p.key ? pieceStatusOf(p.key) : {};
  const board = (action: PieceAction) => () => { if (p.key) pieceAction(p.key, action); };
  const maxed = p.max ? p.max.maxed : !!s.maxed;
  const blocks: BoardMenuEntry[][] = [
    [
      ...(p.save ? [{ label: FILE_WORDS.save, icon: <IconSave size={15} />, act: w(p.save.act), keys: shortcut("save"), off: p.save.off }] : []),
      ...(p.open ? [{ label: FILE_WORDS.load, icon: <IconFolder size={15} />, act: w(p.open) }] : []),
      ...(p.newWork ? [{ label: p.newWork.label, icon: <IconFolder size={15} />, act: w(p.newWork.act) }] : []),
      { label: FILE_WORDS.close, icon: <IconX size={15} />, act: w(p.close ?? board("close")) },
    ],
    [
      ...(p.undo ? [{ label: p.undo.label ?? FILE_WORDS.undo, icon: <IconRotateCcw size={15} />, act: w(p.undo.act), keys: shortcut("undo"), off: p.undo.off }] : []),
      ...(p.redo ? [{ label: p.redo.label ?? FILE_WORDS.redo, icon: <IconRotateCw size={15} />, act: w(p.redo.act), keys: shortcut("redo"), off: p.redo.off }] : []),
      ...(p.history ? [{ label: FILE_WORDS.versions, icon: <IconClock size={15} />, act: w(p.history) }] : []),
    ],
    [
      { label: FILE_WORDS.rename, icon: <IconEdit size={15} />, act: w(p.rename ?? board("rename")), keys: shortcut("rename") },
      ...(p.duplicate ? [{ label: FILE_WORDS.duplicate, icon: <IconCopy size={15} />, act: w(p.duplicate), ...(p.key ? {} : { keys: shortcut("duplicate") }) }] : []),
      ...(p.link || s.links ? [{ label: FILE_WORDS.linkto, icon: <IconLink size={15} />, act: w(p.link ?? board("linkto")) }] : []),
      { label: maxed ? FILE_WORDS.restore : FILE_WORDS.max, icon: maxed ? <IconMinimize size={15} /> : <IconMaximize size={15} />, act: w(p.max?.act ?? board("max")) },
      ...(p.piece ?? []),
    ],
    (p.out ?? []).map((e) => ({ ...e, act: w(e.act) })),
  ];
  // Each block after the first starts with a thin line (S-W3's four blocks).
  const items = blocks.filter((b) => b.length).flatMap((b, i) => b.map((e, j) => (i > 0 && j === 0 ? { ...e, sep: true } : e)));
  return { label: "File", icon: <IconFolder size={15} />, items };
}

/**
 * The Autora group's own entries (S-W6): who writes, as a switch (S-G1), and Take control / Hand back. Ask Autora about this
 * is put first by the menu itself. Null when the piece has neither.
 */
export function autoraGroup(p: { writes?: { person: boolean; set: (person: boolean) => void }; control?: { mine: boolean; act: Act }; extra?: BoardMenuEntry[]; wrap?: (act: Act) => Act }): BoardMenuItem | null {
  const w = p.wrap ?? ((a: Act) => a);
  const items: BoardMenuEntry[] = [
    ...(p.writes ? [{ label: "You write", icon: <IconEdit size={15} />, on: p.writes.person, act: w(() => p.writes!.set(!p.writes!.person)) }] : []),
    ...(p.control ? [{ label: p.control.mine ? "Hand back" : "Take control", icon: <IconHand size={15} />, on: p.control.mine, act: w(p.control.act) }] : []),
    ...(p.extra ?? []).map((e) => ({ ...e, act: w(e.act) })),
  ];
  return items.length ? { label: "Autora", icon: <IconSparkle size={15} />, items } : null;
}

/**
 * The last three of every kind's ten default icons (S-M2b): Save, Undo and Redo, as the Documents and PDF menus end theirs.
 * Save only for work kept as a file; Undo and Redo only while there is a step (a default that cannot be used is passed over).
 */
export function lastIcons(p: { why: string; save?: Act; undo?: Step; redo?: Step }): BoardMenuIcon[] {
  return [
    ...(p.save ? [{ label: FILE_WORDS.save, icon: <IconSave size={16} />, act: p.save, keys: shortcut("save"), why: p.why }] : []),
    ...(p.undo && !p.undo.off ? [{ label: FILE_WORDS.undo, icon: <IconRotateCcw size={16} />, act: p.undo.act, keys: shortcut("undo"), why: p.why }] : []),
    ...(p.redo && !p.redo.off ? [{ label: FILE_WORDS.redo, icon: <IconRotateCw size={16} />, act: p.redo.act, keys: shortcut("redo"), why: p.why }] : []),
  ];
}
