import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { EditorState, StateEffect, StateField, type Extension, RangeSetBuilder } from "@codemirror/state";
import {
  Decoration, EditorView, drawSelection, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers, type DecorationSet,
} from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab, redo, undo } from "@codemirror/commands";
import { bracketMatching, HighlightStyle, indentOnInput, syntaxHighlighting } from "@codemirror/language";
import { highlightSelectionMatches, searchKeymap } from "@codemirror/search";
import { closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import { tags as t } from "@lezer/highlight";
import { css } from "@codemirror/lang-css";
import { html } from "@codemirror/lang-html";
import { javascript } from "@codemirror/lang-javascript";
import { json } from "@codemirror/lang-json";
import { python } from "@codemirror/lang-python";
import { yaml } from "@codemirror/lang-yaml";
import type { Lang } from "../../lib/code/model";

/** What the page can do to the code pane. */
export interface CodeEditorHandle {
  /** A different file: new text, its own undo history. */
  load(text: string): void;
  /** The same file changed elsewhere (the agent, another tab): new text, and undo still goes back past it. */
  replaceAll(text: string): void;
  /** Change exactly these characters, as an edit the person can undo. */
  replace(from: number, to: number, insert: string): void;
  /** Light a range (an English line's code) and, when asked, bring it into view. */
  mark(from: number, to: number, scroll: boolean): void;
  unmark(): void;
  /** Put the cursor on a range and show it. */
  select(from: number, to: number): void;
  text(): string;
  undo(): void;
  redo(): void;
}

function language(lang: Lang): Extension {
  switch (lang) {
    case "css": return css();
    case "html": return html();
    case "js": return javascript();
    case "jsx": return javascript({ jsx: true });
    case "ts": return javascript({ typescript: true });
    case "tsx": return javascript({ jsx: true, typescript: true });
    case "json": return json();
    case "python": case "gdscript": return python();
    case "yaml": return yaml();
    default: return [];
  }
}

/* Colours are the theme's tokens (--code-* in styles.css), so the code reads in the app's own palette. */
const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.controlKeyword, t.moduleKeyword, t.operatorKeyword, t.definitionKeyword], color: "var(--code-keyword)" },
  { tag: [t.string, t.special(t.string), t.regexp], color: "var(--code-string)" },
  { tag: [t.number, t.bool, t.null, t.atom, t.color, t.unit], color: "var(--code-number)" },
  { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], color: "var(--code-comment)", fontStyle: "italic" },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.definition(t.function(t.variableName))], color: "var(--code-call)" },
  { tag: [t.propertyName, t.attributeName], color: "var(--code-prop)" },
  { tag: [t.tagName, t.typeName, t.className, t.namespace], color: "var(--code-tag)" },
  { tag: [t.definition(t.variableName), t.variableName], color: "var(--text)" },
  { tag: [t.punctuation, t.bracket, t.operator, t.separator], color: "var(--text-2)" },
  { tag: t.heading, color: "var(--code-tag)", fontWeight: "600" },
  { tag: t.invalid, color: "var(--danger)" },
]);

const theme = EditorView.theme({
  "&": { height: "100%", fontSize: "var(--fs-sm)", backgroundColor: "transparent", color: "var(--text)" },
  // What is typed is what is shown: no ligatures turning ">=" into one glyph.
  ".cm-scroller": { fontFamily: "var(--mono)", lineHeight: "1.6", fontVariantLigatures: "none" },
  ".cm-content": { caretColor: "var(--accent-light)", padding: "10px 0" },
  ".cm-gutters": { backgroundColor: "transparent", color: "var(--text-3)", border: "none" },
  ".cm-activeLine": { backgroundColor: "rgba(var(--accent-rgb), 0.05)" },
  ".cm-activeLineGutter": { backgroundColor: "transparent", color: "var(--text-2)" },
  ".cm-cursor": { borderLeftColor: "var(--accent-light)" },
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection": { backgroundColor: "rgba(var(--accent-rgb), 0.28) !important" },
  ".cm-matchingBracket": { backgroundColor: "rgba(var(--accent-rgb), 0.2)", outline: "none" },
  ".cm-selectionMatch": { backgroundColor: "rgba(var(--accent2-rgb), 0.12)" },
  ".cm-cp-mark": { backgroundColor: "rgba(var(--accent-rgb), 0.12)", borderRadius: "var(--r-2xs)" },
  ".cm-cp-markline": { boxShadow: "inset 2px 0 0 var(--accent)" },
  ".cm-panels": { backgroundColor: "var(--s2)", color: "var(--text)" },
  ".cm-searchMatch": { backgroundColor: "rgba(var(--warn-rgb), 0.25)" },
}, { dark: true });

/* The lit range: the code an English line came from, kept in place as the text around it changes. */
const setMark = StateEffect.define<{ from: number; to: number } | null>();
const markField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(set, tr) {
    let next = set.map(tr.changes);
    for (const e of tr.effects) {
      if (!e.is(setMark)) continue;
      if (!e.value) { next = Decoration.none; continue; }
      const doc = tr.state.doc;
      const from = Math.max(0, Math.min(e.value.from, doc.length)), to = Math.max(from, Math.min(e.value.to, doc.length));
      const b = new RangeSetBuilder<Decoration>();
      const first = doc.lineAt(from).number, last = doc.lineAt(to).number;
      for (let n = first; n <= last && n - first < 400; n++) {
        const line = doc.line(n);
        b.add(line.from, line.from, Decoration.line({ class: "cm-cp-markline" }));
        const a = Math.max(from, line.from), z = Math.min(to, line.to);
        if (z > a) b.add(a, z, Decoration.mark({ class: "cm-cp-mark" }));
      }
      next = b.finish();
    }
    return next;
  },
  provide: (f) => EditorView.decorations.from(f),
});

/**
 * The code pane: CodeMirror, in the app's colours. It knows nothing of English; the page tells it what to light and
 * what to change, and hears every change and where the cursor is.
 */
export const CodeEditor = forwardRef<CodeEditorHandle, {
  lang: Lang;
  /** Every change to the text, the person's or the page's. */
  onChange: (text: string) => void;
  /** Where the cursor is, when the person moves it. */
  onCursor: (pos: number) => void;
  readOnly?: boolean;
}>(function CodeEditor({ lang, onChange, onCursor, readOnly = false }, ref) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const cb = useRef({ onChange, onCursor });
  cb.current = { onChange, onCursor };

  const extensions = (l: Lang, ro: boolean): Extension[] => [
    lineNumbers(), highlightActiveLineGutter(), history(), drawSelection(), indentOnInput(), bracketMatching(), closeBrackets(),
    highlightActiveLine(), highlightSelectionMatches(), syntaxHighlighting(highlight), theme, markField, language(l),
    EditorView.lineWrapping, EditorState.readOnly.of(ro),
    keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...searchKeymap, ...historyKeymap, indentWithTab]),
    EditorView.updateListener.of((u) => {
      if (u.docChanged) cb.current.onChange(u.state.doc.toString());
      // The person moving or typing, not the page writing a value or a reload: those keep the English where it is.
      const theirs = u.transactions.some((tr) => tr.isUserEvent("select") || tr.isUserEvent("delete")
        || (tr.isUserEvent("input") && !tr.isUserEvent("input.english") && !tr.isUserEvent("input.elsewhere")));
      if (u.selectionSet && theirs) {
        cb.current.onCursor(u.state.selection.main.head);
      }
    }),
  ];

  useEffect(() => {
    if (!host.current) return;
    const v = new EditorView({ parent: host.current, state: EditorState.create({ doc: "", extensions: extensions("text", readOnly) }) });
    view.current = v;
    return () => { v.destroy(); view.current = null; };
    // The view is made once; the language and the lock are swapped in by load().
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const langRef = useRef(lang);
  const roRef = useRef(readOnly);
  langRef.current = lang;
  roRef.current = readOnly;

  useImperativeHandle(ref, () => ({
    load(text) {
      view.current?.setState(EditorState.create({ doc: text, extensions: extensions(langRef.current, roRef.current) }));
    },
    replaceAll(text) {
      const v = view.current;
      if (!v || v.state.doc.toString() === text) return;
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: text }, userEvent: "input.elsewhere" });
    },
    replace(from, to, insert) {
      const v = view.current;
      if (!v) return;
      v.dispatch({ changes: { from, to, insert }, userEvent: "input.english" });
    },
    mark(from, to, scroll) {
      const v = view.current;
      if (!v) return;
      v.dispatch({ effects: [setMark.of({ from, to }), ...(scroll ? [EditorView.scrollIntoView(Math.min(from, v.state.doc.length), { y: "center" })] : [])] });
    },
    unmark() { view.current?.dispatch({ effects: setMark.of(null) }); },
    select(from, to) {
      const v = view.current;
      if (!v) return;
      const len = v.state.doc.length;
      v.dispatch({ selection: { anchor: Math.min(from, len), head: Math.min(to, len) }, effects: EditorView.scrollIntoView(Math.min(from, len), { y: "center" }) });
      v.focus();
    },
    text: () => view.current?.state.doc.toString() ?? "",
    undo() { if (view.current) undo(view.current); },
    redo() { if (view.current) redo(view.current); },
  }), []);

  return <div className="cp-code-host" ref={host} />;
});
