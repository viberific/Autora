import { surfaceParams, type Canvas, type Surface } from "./canvas";
import { tableFrom, writtenCell, type Column, type Table } from "./surfaces";

/**
 * Writing in a table on the canvas: a cell, a heading, rows and columns, and a block pasted into it. Each gives a new table;
 * `retable` puts it on its surface. What a column holds (numbers, dates, words) is read again from what it now says, the
 * way an opened file's columns are, so a column of prices typed by hand sorts and charts as prices.
 */

const MOST_COLUMNS = 60;

/** An empty table to type in. */
export function blankTable(): Table {
  return { columns: ["Column 1", "Column 2", "Column 3"].map((name) => ({ name, type: "text" })), rows: Array.from({ length: 5 }, () => [null, null, null]) };
}

/** What a cell says while it is written in: the number with its sign and nothing rounded. */
export const cellText = (table: Table, row: number, col: number): string => writtenCell(table.rows[row]?.[col] ?? null, table.columns[col]?.unit);

/** A heading no other column has. */
function freshName(table: Table, want: string, except = -1): string {
  let name = want.trim().slice(0, 56) || `Column ${(except < 0 ? table.columns.length : except) + 1}`;
  while (table.columns.some((c, i) => i !== except && c.name === name)) name = `${name} 2`;
  return name;
}

/** Text written from a cell on, rightwards and down, growing the table when the block is bigger than what is left of it. */
export function writeCells(table: Table, row: number, col: number, grid: string[][]): Table {
  const wide = Math.min(MOST_COLUMNS, Math.max(table.columns.length, col + Math.max(...grid.map((r) => r.length))));
  const columns: Column[] = [...table.columns];
  while (columns.length < wide) columns.push({ name: freshName({ columns, rows: [] }, ""), type: "text" });
  const rows = table.rows.map((r) => [...r, ...Array<null>(wide - r.length).fill(null)]);
  while (rows.length < row + grid.length) rows.push(Array<null>(wide).fill(null));
  const width = Math.max(...grid.map((r) => r.length));
  for (let c = col; c < Math.min(wide, col + width); c += 1) {
    const texts = rows.map((r, i) => [grid[i - row]?.[c - col] ?? writtenCell(r[c] ?? null, columns[c]!.unit)]);
    const read = tableFrom([[columns[c]!.name], ...texts])!;
    columns[c] = { ...read.columns[0]!, name: columns[c]!.name };
    read.rows.forEach((r, i) => { rows[i]![c] = r[0] ?? null; });
  }
  return { columns, rows };
}

export function renameColumn(table: Table, col: number, name: string): Table {
  return { ...table, columns: table.columns.map((c, i) => (i === col ? { ...c, name: freshName(table, name, col) } : c)) };
}

export function addRow(table: Table, at = table.rows.length): Table {
  const rows = [...table.rows];
  rows.splice(at, 0, table.columns.map(() => null));
  return { ...table, rows };
}

export function addColumn(table: Table, at = table.columns.length): Table {
  if (table.columns.length >= MOST_COLUMNS) return table;
  const columns = [...table.columns];
  columns.splice(at, 0, { name: freshName(table, ""), type: "text" });
  return { columns, rows: table.rows.map((r) => [...r.slice(0, at), null, ...r.slice(at)]) };
}

export const removeRow = (table: Table, row: number): Table => ({ ...table, rows: table.rows.filter((_, i) => i !== row) });

/** The last column stays: a table with none is nothing. */
export function removeColumn(table: Table, col: number): Table {
  if (table.columns.length < 2) return table;
  return { columns: table.columns.filter((_, i) => i !== col), rows: table.rows.map((r) => r.filter((_, i) => i !== col)) };
}

/**
 * The table put on its surface. Its filters, sort and search stay as they were set; a range that held every number still
 * does, so a bigger one just typed is not hidden by it. A heading renamed is followed by the sort, the filter and every
 * chart or control on the canvas that reads the column.
 */
export function retable(canvas: Canvas, surface: Surface, next: Table): void {
  const before = surface.table;
  const whole = surfaceParams("data", before);
  const kept = Object.fromEntries(Object.entries(surface.params).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(whole[k])));
  const renamed = before && before.columns.length === next.columns.length
    ? before.columns.flatMap((c, i) => (c.name !== next.columns[i]!.name && !next.columns.some((n) => n.name === c.name) ? [[c.name, next.columns[i]!.name] as const] : [])) : [];
  for (const [old, name] of renamed) {
    if (`filter.${old}` in kept) { kept[`filter.${name}`] = kept[`filter.${old}`]!; delete kept[`filter.${old}`]; }
    if (kept.sort === old) kept.sort = name;
    for (const p of canvas.panels) {
      if (p.context !== surface.id && !JSON.stringify(p.tree).includes(surface.id)) continue;
      const follow = (v: unknown): unknown => (v === old ? name : v === `@${surface.id}.filter.${old}` ? `@${surface.id}.filter.${name}` : Array.isArray(v) ? v.map(follow)
        : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === "label" || k === "text" ? x : follow(x)])) : v);
      p.tree = follow(p.tree) as typeof p.tree;
    }
  }
  surface.table = next;
  surface.params = surfaceParams("data", next, kept);
}
