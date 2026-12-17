import { useEffect, useMemo, useRef, useState } from "react";
import type { CodeEntry } from "../../lib/code/api";
import { IconChevron, IconFile, IconFolder, IconPlus } from "../Icons";

/** A name being typed in the tree: a new file, or a new name for one. */
type Naming = { kind: "new"; dir: string } | { kind: "rename"; path: string };

/**
 * The project's files. Folders open and close; a file that is not text (a picture, a font) is listed but not opened.
 * Right-click a file to rename or delete it; the plus makes a new one.
 */
export function FileTree({ files, open, onOpen, onCreate, onRename, onDelete }: {
  files: CodeEntry[];
  open: string | null;
  onOpen: (path: string) => void;
  onCreate: (path: string) => void;
  onRename: (from: string, to: string) => void;
  onDelete: (path: string) => void;
}) {
  const [shut, setShut] = useState<Set<string>>(() => new Set());
  const [naming, setNaming] = useState<Naming | null>(null);
  const [menu, setMenu] = useState<{ path: string; x: number; y: number } | null>(null);

  /* A folder is shut from the start when it is deep or big, so the first look is the project's shape, not a wall of files. */
  const firstShut = useRef(false);
  useEffect(() => {
    if (firstShut.current || !files.length) return;
    firstShut.current = true;
    const big = files.filter((f) => f.dir && files.filter((g) => g.path.startsWith(`${f.path}/`)).length > 12).map((f) => f.path);
    if (big.length) setShut(new Set(big));
  }, [files]);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", close);
    return () => { window.removeEventListener("pointerdown", close); window.removeEventListener("keydown", close); };
  }, [menu]);

  const visible = useMemo(() => files.filter((f) => {
    const parts = f.path.split("/");
    for (let i = 1; i < parts.length; i++) if (shut.has(parts.slice(0, i).join("/"))) return false;
    return true;
  }), [files, shut]);

  const toggle = (p: string) => setShut((s) => { const n = new Set(s); if (n.has(p)) n.delete(p); else n.add(p); return n; });

  return (
    <nav className="cp-tree" aria-label="Files">
      <div className="cp-pane-bar">
        <span className="cp-pane-name">Files</span>
        <button type="button" className="btn icon ghost" title="New file" aria-label="New file" onClick={() => setNaming({ kind: "new", dir: "" })}>
          <IconPlus size={13} />
        </button>
      </div>
      <div className="cp-tree-list" role="tree">
        {naming?.kind === "new" && <NameField start={naming.dir ? `${naming.dir}/` : ""} depth={0} onDone={(name) => { setNaming(null); if (name) onCreate(name); }} />}
        {visible.map((f) => {
          const depth = f.path.split("/").length - 1;
          const name = f.path.split("/").pop() ?? f.path;
          if (naming?.kind === "rename" && naming.path === f.path) {
            return <NameField key={f.path} start={f.path} depth={depth} onDone={(to) => { setNaming(null); if (to && to !== f.path) onRename(f.path, to); }} />;
          }
          return (
            <button
              key={f.path}
              type="button"
              role="treeitem"
              aria-selected={open === f.path}
              aria-expanded={f.dir ? !shut.has(f.path) : undefined}
              className={`cp-tree-row${f.dir ? " is-dir" : ""}${open === f.path ? " is-open" : ""}${!f.dir && !f.text ? " is-binary" : ""}`}
              style={{ "--depth": depth } as React.CSSProperties}
              title={f.path}
              onClick={() => (f.dir ? toggle(f.path) : f.text ? onOpen(f.path) : undefined)}
              onContextMenu={(e) => { e.preventDefault(); setMenu({ path: f.path, x: e.clientX, y: e.clientY }); }}
            >
              {f.dir ? <IconChevron size={11} className={`cp-tree-chev${shut.has(f.path) ? "" : " is-open"}`} /> : <span className="cp-tree-chev" />}
              {f.dir ? <IconFolder size={13} /> : <IconFile size={13} />}
              <span className="cp-tree-name">{name}</span>
            </button>
          );
        })}
      </div>
      {menu && (
        <div className="cp-menu" role="menu" style={{ left: menu.x, top: menu.y }} onPointerDown={(e) => e.stopPropagation()}>
          <button type="button" role="menuitem" onClick={() => { setNaming({ kind: "rename", path: menu.path }); setMenu(null); }}>Rename</button>
          <button type="button" role="menuitem" onClick={() => { const dir = files.find((f) => f.path === menu.path)?.dir ? menu.path : menu.path.split("/").slice(0, -1).join("/"); setNaming({ kind: "new", dir }); setMenu(null); }}>New file here</button>
          <button type="button" role="menuitem" className="is-danger" onClick={() => { onDelete(menu.path); setMenu(null); }}>Delete</button>
        </div>
      )}
    </nav>
  );
}

function NameField({ start, depth, onDone }: { start: string; depth: number; onDone: (name: string | null) => void }) {
  const [v, setV] = useState(start);
  const done = useRef(false);
  const finish = (name: string | null) => { if (done.current) return; done.current = true; onDone(name?.trim() || null); };
  return (
    <div className="cp-tree-row is-naming" style={{ "--depth": depth } as React.CSSProperties}>
      <input
        className="cp-tree-input"
        autoFocus
        value={v}
        placeholder="name.html"
        aria-label="File name"
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter") finish(v); if (e.key === "Escape") finish(null); }}
        onBlur={() => finish(v === start ? null : v)}
      />
    </div>
  );
}
