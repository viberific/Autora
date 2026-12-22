import { shortcut } from "../../lib/panacea/keys";
import type { Arrange } from "../../lib/panacea/several";
import { IconAlign, IconAlignTop, IconCopy, IconPlus, IconScissors, IconTidy, IconX } from "../Icons";
import { BoardMenu, type BoardMenuItem } from "./BoardMenu";

/**
 * The one menu several picked pieces share (S-C5a, CV-13). Copy, Cut and Duplicate are the canvas's own pieces' (S-S3), so they
 * are given only when every picked piece is one: an app's work is its file's, copied with Send to….
 */
export function SeveralMenu({ x, y, count, onCopy, onDuplicate, onArrange, onClosePieces, onClose }: {
  x: number;
  y: number;
  count: number;
  onCopy?: (cut: boolean) => void;
  onDuplicate?: () => void;
  onArrange: (how: Arrange) => void;
  /** Closes the pieces, asking once for all of them. */
  onClosePieces: () => void;
  /** Puts the menu away. */
  onClose: () => void;
}) {
  const items: BoardMenuItem[] = [
    ...(onCopy ? [
      { label: "Copy", icon: <IconCopy size={15} />, act: () => onCopy(false), keys: shortcut("copy") },
      { label: "Cut", icon: <IconScissors size={15} />, act: () => onCopy(true), keys: shortcut("cut") },
    ] : []),
    ...(onDuplicate ? [{ label: "Duplicate", icon: <IconPlus size={15} />, act: onDuplicate }] : []),
    { label: "Tidy", icon: <IconTidy size={15} />, act: () => onArrange("tidy") },
    { label: "Align", icon: <IconAlign size={15} />, items: [
      { label: "Left edges", icon: <IconAlign size={15} />, act: () => onArrange("left") },
      { label: "Top edges", icon: <IconAlignTop size={15} />, act: () => onArrange("top") },
    ] },
    { label: `Close ${count} pieces`, icon: <IconX size={15} />, act: onClosePieces },
  ];
  return <BoardMenu x={x} y={y} items={items} label={`${count} pieces`} onClose={onClose} />;
}
