import { useEffect } from "react";

/** The pieces on the open chat's canvas, by name and kind, for an "@" in the message box (lib/useComposerMenus.ts). The
    canvas's own list of pieces keeps it: the dock on a desktop, the ... at the top right on a phone. */
type NamedPiece = { id: string; label: string; group: string };
let pieces: readonly NamedPiece[] = [];
export const namedPieces = () => pieces;

export function useNamedPieces(list: readonly NamedPiece[]) {
  useEffect(() => {
    pieces = list;
    return () => { if (pieces === list) pieces = []; };
  }, [list]);
}
