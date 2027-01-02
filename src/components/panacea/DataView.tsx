import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Value } from "../../lib/panacea/atoms";
import type { Surface } from "../../lib/panacea/canvas";
import { filteredRows, splitDelimited } from "../../lib/panacea/surfaces";
import { addRow, cellText, renameColumn, writeCells } from "../../lib/panacea/tableEdit";
import { DataTable } from "./Chart";
import { usePanacea } from "./context";

/** A cell of a table: its row in the table itself (-1 for the heading), and its column. */
interface Spot { row: number; col: number }

/** The cell the person last pressed in each table, which its right-click menu acts on (SurfaceMenu.tsx). */
const pressed = new Map<string, Spot>();
export const pressedIn = (surface: string): Spot | null => pressed.get(surface) ?? null;

/** Each table on the board that can be told to start writing in a cell. */
const writers = new Map<string, (at: Spot) => void>();
export const writeIn = (surface: string, at: Spot): void => {
  // After the step that made the row or column has been drawn.
  requestAnimationFrame(() => requestAnimationFrame(() => writers.get(surface)?.(at)));
};

/**
 * A data surface: the table itself, as its filters leave it, written in where it stands. A press on a cell of the piece in
 * use writes in it; Enter goes down, Tab across, and past the last one there is a new row. A heading sorts by its column and
 * is renamed from the menu. Rows pasted into a cell fill the table from there.
 */
export function DataView({ surface }: { surface: Surface }) {
  const api = usePanacea();
  const [at, setAt] = useState<Spot | null>(null);
  const inUse = useRef(false);
  const table = surface.table;
  const rows = useMemo(() => (table ? filteredRows(table, surface.params as Record<string, Value>) : []), [table, surface.params]);
  useEffect(() => {
    writers.set(surface.id, setAt);
    return () => { writers.delete(surface.id); pressed.delete(surface.id); };
  }, [surface.id]);
  const spotOf = useCallback((el: EventTarget | null): Spot | null => {
    const td = el instanceof Element ? el.closest("td, th") : null;
    if (!td || !table) return null;
    const row = td.tagName === "TH" ? -1 : table.rows.indexOf(rows[Number(td.parentElement!.dataset.row)]!);
    return { row, col: Number((td as HTMLElement).dataset.col) };
  }, [table, rows]);
  if (!table) return <div className="pa-chart-empty">This table's rows are gone.</div>;

  /* A header sorts by its column, as a table's header does anywhere: largest first, then smallest first, then as it came. */
  const sort = (column: string) => {
    const on = surface.params.sort === column;
    const down = surface.params.descending !== false;
    if (!on) api.setParams(surface.id, { sort: column, descending: true }, `Sorted by ${column}`);
    else if (down) api.setParams(surface.id, { descending: false }, `Sorted by ${column}, smallest first`);
    else api.setParams(surface.id, { sort: "", descending: true }, "Rows in their own order");
  };

  /** What was written is kept, and the writing goes on in the next cell (or ends, `to` null). */
  const keep = (spot: Spot, grid: string[][], to: Spot | null) => {
    const one = grid.length === 1 && grid[0]!.length === 1 ? grid[0]![0]! : null;
    let next = table;
    if (spot.row < 0) { if (one !== null && one.trim() && one !== table.columns[spot.col]!.name) next = renameColumn(table, spot.col, one); }
    else if (one === null || one.trim() !== cellText(table, spot.row, spot.col)) next = writeCells(table, spot.row, spot.col, grid);
    if (to && to.row >= next.rows.length) next = addRow(next);
    if (next !== table) api.writeTable(surface.id, next, spot.row < 0 ? "Renamed a column" : one === null ? "Pasted rows" : "Wrote in a cell");
    setAt(to);
  };
  /** The next cell, by what is on screen: down or across the rows as they are filtered and sorted now. */
  const beyond = (spot: Spot, dRow: number, dCol: number): Spot | null => {
    let col = spot.col + dCol;
    let shown = (spot.row < 0 ? -1 : rows.indexOf(table.rows[spot.row]!)) + dRow;
    if (col >= table.columns.length) { col = 0; shown += 1; }
    if (col < 0) { col = table.columns.length - 1; shown -= 1; }
    if (shown < -1) return null;
    if (shown < 0) return { row: -1, col };
    return shown < rows.length ? { row: table.rows.indexOf(rows[shown]!), col } : { row: table.rows.length, col };
  };
  const field = (spot: Spot): ReactNode => (
    <CellField key={`${spot.row}:${spot.col}`} text={spot.row < 0 ? table.columns[spot.col]!.name : cellText(table, spot.row, spot.col)}
      label={spot.row < 0 ? "Column heading" : `${table.columns[spot.col]!.name}, row ${spot.row + 1}`}
      onKeep={(text, move) => keep(spot, [[text]], move ? beyond(spot, move[0], move[1]) : null)}
      onPaste={(text) => { const grid = splitDelimited(text); if (spot.row >= 0 && (grid.length > 1 || (grid[0]?.length ?? 0) > 1)) { keep(spot, grid, null); return true; } return false; }}
      onDrop={() => setAt(null)} />
  );

  return (
    <div className="pa-data" onPointerDownCapture={(e) => {
      inUse.current = api.canvas.focus === surface.id;
      const spot = spotOf(e.target);
      if (spot) pressed.set(surface.id, spot); else pressed.delete(surface.id);
    }} onClick={(e) => {
      const spot = spotOf(e.target);
      // The first press picks the piece; on the piece in use it writes.
      if (spot && spot.row >= 0 && inUse.current && !(e.target as HTMLElement).closest("input")) setAt(spot);
    }}>
      <DataTable table={table} params={surface.params as Record<string, Value>} limit={200} onSort={sort}
        writing={at && at.row < table.rows.length && at.col < table.columns.length ? { row: at.row < 0 ? -1 : rows.indexOf(table.rows[at.row]!), col: at.col, field: field(at) } : null} />
    </div>
  );
}

/** One cell being written in. Leaving it keeps what it says; Escape leaves it as it was. */
function CellField({ text, label, onKeep, onPaste, onDrop }: {
  text: string; label: string;
  onKeep: (text: string, move: [number, number] | null) => void;
  onPaste: (text: string) => boolean;
  onDrop: () => void;
}) {
  const [value, setValue] = useState(text);
  const done = useRef(false);
  const end = (act: () => void) => { if (!done.current) { done.current = true; act(); } };
  return (
    <input className="pa-cell" autoFocus value={value} aria-label={label} onFocus={(e) => e.target.select()}
      onChange={(e) => setValue(e.target.value)}
      onPaste={(e) => { const t = e.clipboardData.getData("text/plain"); e.stopPropagation(); if (/[\t\n]/.test(t.trim())) end(() => { if (onPaste(t)) e.preventDefault(); else done.current = false; }); }}
      onBlur={() => end(() => onKeep(value, null))}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Escape") { e.preventDefault(); end(onDrop); }
        else if (e.key === "Enter" || e.key === "Tab") {
          e.preventDefault();
          const back = e.shiftKey ? -1 : 1;
          end(() => onKeep(value, e.key === "Enter" ? [back, 0] : [0, back]));
        }
      }} />
  );
}
