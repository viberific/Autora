/*
 * What is in the right-click menu of Documents, Sheets and Slides, and in which group (docs/PANACEA-SPEC.md, section 5: S-K1, S-K2,
 * S-K3). Data only: ribbon.js reads what the editor offers now and presses its commands, rail.js draws the menu.
 *
 * Every command GenOffice has is in a group here, by subject and not by the ribbon tab it happens to be on, under plain words
 * (S-P7, "nothing lost"). An entry shows only while the editor offers it, so a group about a table is there when a table is picked
 * and gone when it is not (S-M6). A command this file does not know lands in a last group, More; tests/ui-office-menu-map.test.ts
 * opens the real editors and fails while anything is in it.
 */
(() => {
  "use strict";
  const T = { toggle: 1 };   // on or off, and the menu stays open
  const INK = { toggle: 1, ink: 1 }; // a pen: its colour is on its icon
  const L = { list: 1 };     // a drop-down of the editor's: its choices open beside the entry (S-M3)
  /* The switches that put the menu away all the same: they change what is seen (a pane, a view, a slide's move) or what the pointer
     does next (a pen, the format painter), which the person then turns to. A change to the look of the words keeps it, for the next. */
  const SHUTS = /^(view|draw|review|formulas|data|slide show|transitions|animations):|painter|pane$|format background$|^(notes|formatpane)$/;
  /* A group's `tab`: it is there while the editor shows that tab, and only then. `hush`: it is not there while the editor shows that one (or one of those):
     the editor still offers its text commands with a picture picked, and none of them does anything to it. A sheet has no tab for a picture
     or a shape: rail.js answers "on a picture", "on a shape", and "on a thing" for any of the three. */
  /* `first`: the quick icons of what is picked, by its tab, in the place of the ones for words and cells (S-M2a: what cannot be used now
     is passed over); Save, Undo and Redo keep the end of the row (S-M2b). */
  const MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || "");
  /* `key`: the keys the editor itself hears, where the button does not say them. "Control+" is that key on a Mac too, "Ctrl+" is Cmd there.
     `with`: offered only while that other command is, for a button the editor never greys. `needs`: the same for what the open sheet has
     (`__autoraSheet`: a pivot table, a filter in use, a formula in the cell). `is`: what of those says it is on, for a switch whose button does not. `picks`: it is done to every row (or column) picked, and
     its name says how many. */
  /** A command of the ribbon, by its tab and its name there, as ribbon.js reads them. */
  const r = (at, label, icon, o) => ({ id: `r:${at}`, at, label, icon, ...o });
  /** The same under a short id of its own, which pins and habits are kept by. `here`: what the editor's own menu calls it, used in its
      place when that menu has it for the spot (a new slide between two others, not after the one that is open). */
  const k = (id, at, label, icon, o) => ({ id, at, label, icon, ...o });
  /** A number on the ribbon that is typed or stepped: an indent, a height. */
  const n = (at, label, icon, o) => ({ id: `n:${at}`, at, field: 1, label, icon, ...o });
  /** An entry only the editor's own right-click menu has, by its words there ("arrange>bring to front"). */
  const c = (own, label, icon, o) => ({ id: `c:${own}`, own, label, icon, ...o });
  /** One of the editor's buttons that is not on the ribbon (the title row's Undo, the status bar's Word count), by its name. */
  const b = (id, name, label, icon, o) => ({ id, name, label, icon, ...o });
  /** An entry of the slide list's menu, for the slide pointed at there, or else for the one that is open. */
  const s = (id, thumb, label, icon, o) => ({ id, thumb, label, icon, ...o });
  /** A group inside a group. */
  const sub = (name, icon, items) => ({ name, icon, items });
  /** Colours on the ribbon, as swatches; choices on it, as chips. */
  const swatches = (id, tab, label, icon, none) => ({ id, swatches: tab, none, label, icon });
  const chips = (id, label, icon, ats) => ({ id, chips: ats, label, icon });

  const undo = b("undo", "undo", "Undo", "undo-2", { keep: 1, says: "back", key: "Ctrl+Z" });
  const redo = b("redo", "redo", "Redo", "redo-2", { keep: 1, says: "forward", key: "Ctrl+Y" });
  const file = (...own) => ({ name: "File", icon: "folder", items: ["@save", "@load", "@new", "@close", undo, redo, "@versions", "@rename", "@duplicate", "@linkto", "@linkpart", "@max", "@pages", "@download", "@pdf", ...own] });
  const autora = { name: "Autora", icon: "sparkles", items: ["ask", "@writes", "@control"] };
  const DRAW = (widths, end) => [
    r("draw:pen", "Pen", "pen", INK), r("draw:pen#2", "Second pen", "pen", INK), r("draw:pen#3", "Third pen", "pen", INK),
    r("draw:highlighter", "Highlighter", "highlighter", INK), r("draw:highlighter#2", "Second highlighter", "highlighter", INK), r("draw:eraser", "Eraser", "eraser", T),
    swatches("inkcolour", "draw", "Ink colour", "palette"), chips("inkwidth", "Line width", "minus", widths.map((w) => [`draw:${w}`, w])),
    r("draw:select", "Stop drawing", "mouse-pointer-2"), end,
  ];
  const WIDTHS = ["1 px", "2 px", "3.5 px", "5 px"];

  /* ------------------------------------------------------------------------------------------------ Documents (S-K1) */
  const docs = {
    shuts: SHUTS,
    defaults: ["bold", "italic", "underline", "bullets", "numbering", "r:home:heading 1", "centre", "@save", "undo", "redo"],
    // A phone's bar (S-F2b): by the ribbon tab of what is picked, else for words picked, else for a place in the page.
    bar: {
      "picture format": ["r:picture format:crop the picture", "r:picture format:replace picture", "r:picture format:wrap text", "r:picture format:align left", "r:picture format:center", "r:picture format:align right", "r:picture format:remove background"],
      "table layout": ["r:table layout:below", "r:table layout:right", "r:table layout:delete", "r:table layout:merge cells", "bold", "color", "centre"],
      words: ["bold", "italic", "underline", "color", "highlight", "link", "comment"],
      place: ["paste", "picture", "table", "bullets", "numbering", "r:home:heading 1", "centre"],
    },
    first: { "picture format": ["r:picture format:crop the picture", "r:picture format:replace picture", "r:picture format:remove background", "r:picture format:wrap text", "r:picture format:align left", "r:picture format:center", "r:picture format:align right"] },
    // Its own lists that hold something the ribbon does not: these are opened to be read.
    lists: ["c:arrange", "c:change list level", "c:show heading levels"],
    groups: [
      { name: "Table", icon: "table", tab: "table layout", items: [
        r("table layout:above", "Insert row above", "between-horizontal-end"), r("table layout:below", "Insert row below", "between-horizontal-start"),
        r("table layout:left", "Insert column left", "between-vertical-end"), r("table layout:right", "Insert column right", "between-vertical-start"),
        r("table layout:cells…", "Insert cells…", "grid-2x2-plus"), r("table layout:delete", "Delete", "trash-2", L), r("table layout:select", "Select", "text-select", L),
        r("table layout:merge cells", "Merge cells", "table-cells-merge"), r("table layout:split cells", "Split cells…", "table-cells-split"), r("table layout:split table", "Split table here", "table-rows-split"),
        sub("Style", "swatch-book", [
          r("table design:plain grid", "Plain grid", "grid-3x3"), r("table design:blue header", "Blue header", "table"), r("table design:blue banded", "Blue, banded", "table"),
          r("table design:gray banded", "Grey, banded", "table"), r("table design:green header", "Green header", "table"), r("table design:remove table style", "No style", "x"),
          r("table design:header row", "Header row", "panel-top", T), r("table design:total row", "Total row", "panel-bottom", T), r("table design:banded rows", "Banded rows", "rows-3", T),
          r("table design:first column", "First column", "panel-left", T), r("table design:last column", "Last column", "panel-right", T), r("table design:banded columns", "Banded columns", "columns-3", T),
        ]),
        sub("Borders & shading", "square-dashed", [
          r("table design:shading", "Shading", "paint-bucket"), r("table design:borders ▾", "Borders", "grid-3x3", L), r("table design:border styles", "Border style", "minus"),
          r("table design:line weight", "Line weight", "stretch-horizontal", L), r("table design:pen color", "Line colour", "pen"),
        ]),
        sub("Size", "ruler", [
          n("table layout:row height", "Row height", "unfold-vertical"), n("table layout:column width", "Column width", "unfold-horizontal"), r("table layout:autofit", "Fit to", "scaling", L),
          r("table layout:distribute rows", "Make rows even", "rows-3"), r("table layout:distribute columns", "Make columns even", "columns-3"),
        ]),
        sub("Cell alignment", "layout-grid", [
          r("table layout:align top left", "Top left", "align-left", T), r("table layout:align top center", "Top centre", "align-center", T), r("table layout:align top right", "Top right", "align-right", T),
          r("table layout:align center left", "Middle left", "align-left", T), r("table layout:align center", "Middle", "align-center", T), r("table layout:align center right", "Middle right", "align-right", T),
          r("table layout:align bottom left", "Bottom left", "align-left", T), r("table layout:align bottom center", "Bottom centre", "align-center", T), r("table layout:align bottom right", "Bottom right", "align-right", T),
          r("table layout:text direction", "Text direction", "rotate-cw", L), r("table layout:cell margins", "Cell margins…", "scan"),
        ]),
        r("table layout:repeat header rows", "Repeat the header on each page", "panel-top", T), r("table layout:view gridlines", "Show gridlines", "grid-3x3", T), r("table layout:table properties", "Table properties…", "table-properties"),
      ] },
      { name: "Picture", icon: "image", tab: "picture format", items: [
        r("picture format:crop the picture", "Crop…", "crop"), r("picture format:replace picture", "Replace…", "image-up"), r("picture format:remove background", "Remove background…", "scissors"),
        r("picture format:wrap text", "Text wrapping", "wrap-text", L),
        r("picture format:align left", "Align left", "align-left", T), r("picture format:center", "Centre", "align-center", T), r("picture format:align right", "Align right", "align-right", T),
        sub("Order", "layers", [
          c("arrange>bring to front", "Bring to front", "bring-to-front"), c("arrange>bring forward", "Bring forward", "arrow-up"), c("arrange>send backward", "Send backward", "arrow-down"), c("arrange>send to back", "Send to back", "send-to-back"),
        ]),
        sub("Rotate & flip", "rotate-cw", [
          r("picture format:rotate right 90°", "Rotate right", "rotate-cw"), r("picture format:rotate left 90°", "Rotate left", "rotate-ccw"), r("picture format:flip horizontal", "Flip across", "flip-horizontal-2"), r("picture format:flip vertical", "Flip upside down", "flip-vertical-2"),
        ]),
        sub("Size", "scaling", [
          n("picture format:height", "Height", "unfold-vertical"), n("picture format:width", "Width", "unfold-horizontal"), n("picture format:lock aspect ratio", "Keep its proportions", "lock"), r("picture format:reset size", "Original size", "undo-2"),
        ]),
        c("view image", "View it large", "eye"), c("save image as…", "Save the picture…", "image-down"),
      ] },
      { name: "Shape", icon: "shapes", tab: "shape format", items: [
        r("shape format:shape fill", "Fill", "paint-bucket"), r("shape format:shape outline", "Outline", "square", { says: "border line" }),
      ] },
      { name: "Header & footer", icon: "panel-top", tab: "header & footer", items: [
        r("header & footer:page number", "Page number", "hash", L), r("header & footer:insert the current date o…", "Date or time", "calendar", L),
        r("header & footer:go to footer", "Go to the footer", "panel-bottom"), r("header & footer:go to header", "Go to the header", "panel-top"),
        r("header & footer:different first page", "Different first page", "file", T), r("header & footer:different odd & even pages", "Different odd and even pages", "copy", T), r("header & footer:link to previous", "Same as the section before", "link", T),
        n("header & footer:header from top", "Header from the top", "unfold-vertical"), n("header & footer:footer from bottom", "Footer from the bottom", "unfold-vertical"),
        r("header & footer:edit header", "Header", "panel-top", L), r("header & footer:edit footer", "Footer", "panel-bottom", L),
        r("header & footer:close header and footer", "Back to the page", "x"),
      ] },
      { name: "Link", icon: "link", items: [
        c("open hyperlink", "Open the link", "external-link"), c("edit hyperlink…", "Edit the link…", "pencil"), c("copy hyperlink", "Copy the link", "copy"), c("remove hyperlink", "Remove the link", "unlink"),
      ] },
      { name: "Field", icon: "text-cursor-input", items: [
        c("update field", "Update it", "refresh-cw", { key: "F9" }), c("edit field…", "Edit it…", "pencil"), c("toggle field codes", "Show its code", "code"),
      ] },
      // A heading in the list of headings, and a style in the list of styles: what their own menus had (Page, View and Styles open the lists).
      { name: "Heading", icon: "heading", items: [
        c("promote", "One level up", "arrow-left"), c("demote", "One level down", "arrow-right"), c("new heading before", "New heading above", "between-horizontal-end"), c("new heading after", "New heading below", "between-horizontal-start"),
        c("select heading and content", "Select it and what is under it", "text-select"), c("delete", "Delete it and what is under it", "trash-2"),
        c("expand all", "Unfold all", "unfold-vertical"), c("collapse all", "Fold all", "fold-vertical"), { id: "c:show heading levels", own: "show heading levels>*", label: "Show levels up to", icon: "list-tree", list: 1 },
      ] },
      { name: "Style", icon: "swatch-book", items: [c("modify…", "Change the style…", "pencil"), c("update to match selection", "Make it look like the picked words", "refresh-cw"), c("new style…", "New style…", "plus")] },
      { name: "Text", icon: "type", hush: "picture format", items: [
        k("bold", "home:bold", "Bold", "bold", { ...T, says: "b strong" }), k("italic", "home:italic", "Italic", "italic", { ...T, says: "i ital emph" }), k("underline", "home:underline", "Underline", "underline", { ...T, says: "u" }), k("strike", "home:strikethrough", "Strikethrough", "strikethrough", { ...T, says: "strikeout s" }),
        k("fontfamily", "home:font ▾", "Font", "type", { value: 1, says: "typeface" }), k("fontsize", "home:font size ▾", "Font size", "a-large-small", { value: 1, says: "text size" }),
        k("larger", "home:increase font size", "Bigger text", "a-arrow-up", { says: "larger increase", key: "Ctrl+]" }), k("smaller", "home:decrease font size", "Smaller text", "a-arrow-down", { says: "decrease", key: "Ctrl+[" }),
        k("color", "home:font color", "Text colour", "baseline", { value: 1, says: "color fontcolor" }), k("highlight", "home:text highlight color", "Highlight", "highlighter", { value: 1, says: "hl mark" }),
        r("home:superscript", "Superscript", "superscript", { ...T, key: "Ctrl+." }), r("home:subscript", "Subscript", "subscript", { ...T, key: "Ctrl+," }), r("home:change case", "Change case", "case-sensitive", { ...L, says: "uppercase lowercase capitals" }),
        k("clearfmt", "home:clear all formatting", "Clear formatting", "remove-formatting", { says: "plain cf", key: "Control+Space" }), k("painter", "home:format painter", "Copy the formatting", "paintbrush", { ...T, says: "format painter" }),
        c("font…", "Font settings…", "settings-2", { key: "Ctrl+D" }),
      ] },
      { name: "Paragraph", icon: "pilcrow", hush: "picture format", items: [
        k("left", "home:align left", "Align left", "align-left", { ...T, says: "alignleft l" }), k("centre", "home:center", "Centre", "align-center", { ...T, says: "center aligncenter c" }), k("right", "home:align right", "Align right", "align-right", { ...T, says: "alignright r" }), k("justify", "home:justify", "Justify", "align-justify", { ...T, says: "alignjustify j" }),
        k("bullets", "home:bullets", "Bullets", "list", { ...T, says: "bul ul unordered list" }), k("numbering", "home:numbering", "Numbering", "list-ordered", { ...T, says: "numbers ol ordered list" }),
        k("indent", "home:increase indent", "Indent", "indent-increase", { key: "Control+M" }), k("outdent", "home:decrease indent", "Outdent", "indent-decrease", { says: "unindent", key: "Control+Shift+M" }),
        k("spacing", "home:line spacing", "Line spacing", "list-chevrons-up-down", { value: 1, says: "line height" }),
        sub("Lists", "list-tree", [
          r("home:bullets ▾", "Bullet style", "list"), r("home:numbering ▾", "Number style", "list-ordered"), r("home:multilevel list", "Outline list", "list-tree"),
          c("restart at 1", "Start again at 1", "list-restart"), c("continue numbering", "Carry on the numbers", "list-end"), c("set numbering value…", "Start at…", "hash"), c("adjust list indents…", "List indents…", "indent-increase"),
          { id: "c:change list level", own: "change list level>*", label: "Level", icon: "list-tree", list: 1 },
        ]),
        sub("Spacing", "move-vertical", [
          n("layout:indent left", "Indent on the left", "indent-increase"), n("layout:indent right", "Indent on the right", "indent-decrease"), n("layout:space before", "Space before, in points", "arrow-up"), n("layout:space after", "Space after, in points", "arrow-down"),
          { id: "spacingmore", at: "home:line spacing", list: 1, label: "Lines and paragraphs", icon: "list-chevrons-up-down" },
        ]),
        r("home:paragraph shading", "Shading", "paint-bucket"), r("home:paragraph borders", "Borders", "square-dashed", L), r("home:show/hide formatting ma…", "Formatting marks", "pilcrow", { ...T, key: "Ctrl+Shift+8" }),
        c("paragraph…", "Paragraph settings…", "settings-2", { key: "Ctrl+Alt+M" }),
      ] },
      { name: "Styles", icon: "heading", styles: 1, hush: "picture format", items: [r("home:styles pane", "All styles", "panel-right", T)] },
      { name: "Find & replace", icon: "search", items: [
        k("find", "home:find", "Find", "search", { says: "f", key: "Ctrl+F" }), k("replace", "home:find and replace text", "Replace", "replace", { says: "h", key: "Ctrl+H" }), b("goto", "go to", "Go to a page…", "locate", { exact: 1 }),
      ] },
      { name: "Insert", icon: "plus", items: [
        k("table", "insert:table", "Table", "table", { says: "tbl grid" }), k("picture", "insert:picture", "Picture", "image", { says: "img photo" }), k("link", "insert:hyperlink", "Link", "link", { says: "url href" }),
        k("pagebreak", "insert:page break", "Page break", "separator-horizontal"), k("header", "insert:edit header", "Header", "panel-top", L), k("footer", "insert:edit footer", "Footer", "panel-bottom", L), r("insert:page number", "Page number", "hash", L),
        k("contents", "references:table of contents", "Table of contents", "table-of-contents", { says: "toc" }),
        r("insert:chart", "Chart…", "chart-column", { says: "graph" }), r("insert:shape", "Shape", "shapes"), r("insert:text box", "Text box", "square-pen", L), r("insert:equation", "Equation", "square-function", { says: "maths formula" }), r("insert:symbol", "Symbol", "omega", { says: "special character" }),
        sub("More", "plus", [
          r("insert:cover page", "Cover page", "book-open"), r("insert:blank page", "Blank page", "file"), r("insert:wordart", "WordArt", "sparkles"), r("insert:drop cap", "Drop cap", "a-large-small", L),
          r("insert:field", "Date, page or file name", "text-cursor-input", { ...L, says: "field" }), r("insert:bookmark", "Bookmark…", "bookmark"),
        ]),
        sub("References", "quote", [
          r("references:update table", "Update the contents", "refresh-cw"), r("references:insert footnote", "Footnote…", "superscript", { key: "Ctrl+Alt+F" }), r("references:insert endnote", "Endnote…", "superscript"),
          r("references:insert citation", "Citation", "quote", L), r("references:bibliography", "Bibliography", "library"), r("references:caption", "Caption…", "captions"),
          r("insert:cross-reference", "Cross-reference…", "link-2"), r("references:index", "Index", "book-marked", L),
        ]),
        sub("Draw", "pen", DRAW(WIDTHS, r("draw:clear all", "Remove all drawing", "trash-2"))),
      ] },
      // Not zoom (S-M10): Ctrl+wheel, a pinch, Ctrl+= and Ctrl+- do it, as everywhere else.
      { name: "Page", icon: "file", items: [
        k("pagesize", "layout:size", "Page size", "scaling", { ...L, says: "paper a4 letter" }), k("margins", "layout:margins", "Margins", "scan", L), k("orientation", "layout:orientation", "Orientation", "rectangle-vertical", { ...L, says: "portrait landscape" }), k("columns", "layout:columns", "Columns", "columns-2", L),
        r("layout:breaks", "Breaks", "separator-horizontal", { ...L, says: "section" }), r("design:page color", "Page colour", "paint-bucket"), r("design:watermark", "Watermark", "droplets", L), r("design:border around the page", "Page border", "square", L),
        sub("Theme", "swatch-book", [r("design:themes", "Theme", "swatch-book", L), r("design:colors", "Theme colours", "palette", L), r("design:change theme fonts", "Theme fonts", "type", L)]),
        sub("View", "eye", [
          k("printlayout", "view:print layout", "Pages", "file", { ...T, says: "print layout" }), k("weblayout", "view:web layout", "Web layout", "globe", T), k("outline", "view:outline view", "Outline", "list-tree", T), k("readmode", "view:read mode", "Reading view", "book-open", { says: "read mode" }), r("view:page preview", "Page preview", "file-search"),
          k("ruler", "view:show/hide the ruler", "Ruler", "ruler", T), r("view:show/hide page gridlines", "Gridlines", "grid-3x3", T), r("view:navigation pane", "Headings", "panel-left", { ...T, says: "navigation" }), r("view:split", "Split the page", "rows-2", T), "@darkpages",
        ]),
      ] },
      { name: "Review", icon: "spell-check", items: [
        k("comment", "review:comment on the selection", "Comment", "message-square", { says: "note annotate", key: "Ctrl+Alt+A" }), k("track", "review:track changes", "Track changes", "file-diff", { ...T, key: "Ctrl+Shift+E" }), r("review:accept changes", "Accept the change", "check"), r("review:reject changes", "Reject the change", "x"),
        r("review:previous#2", "Previous change", "arrow-up"), r("review:go to the next change", "Next change", "arrow-down"), r("review:markup", "Show changes as", "eye", L),
        k("spelling", "review:spelling", "Spelling", "spell-check", T), b("words", "word count", "Word count", "hash", { key: "Ctrl+Shift+G" }),
        sub("Comments", "message-square", [r("review:show comments", "Show comments", "panel-right", T), r("review:previous", "Previous comment", "arrow-up"), r("review:go to the next comment", "Next comment", "arrow-down"), r("review:delete", "Delete the comment", "trash-2")]),
        r("review:compare", "Compare with a file…", "git-compare"), r("review:protect document", "Protect…", "lock"),
      ] },
      { name: "Edit", icon: "scissors", items: [
        k("cut", "home:cut", "Cut", "scissors", { says: "x", key: "Ctrl+X" }), k("copy", "home:copy", "Copy", "copy", { says: "c", key: "Ctrl+C" }), k("paste", "home:paste", "Paste", "clipboard-paste", { says: "v", key: "Ctrl+V" }),
        c("paste as plain text", "Paste as plain text", "clipboard-type"), r("home:paste ▾", "Paste as", "clipboard-paste", L), k("selectall", "home:select all", "Select all", "text-select", { says: "all a", key: "Ctrl+A" }),
      ] },
      file({ id: "print", menu: "print", label: "Print…", icon: "printer", key: "Ctrl+P" }),
      autora,
    ],
    /* Known and left out: zoom (S-M10), the editor's own tabs of open files (a piece is one document), the last border used (Borders has
       it), Zotero (it needs the Zotero app on the computer the editor runs on), its Dark Mode (Autora's Dark pages is kept, and is for PDFs
       too), and what has its entry above under another tab. */
    leave: [/^r:view:(dark mode|zoom|zoom out|zoom in|zoom to 100%|page width|one page|new tab|switch to another tab)$/, /^r:references:(zotero .*|refresh)$/, /^r:insert:comment on the selection$/, /^r:layout:(position|wrap text)$/,
      /^r:table design:(bottom|top|left|right|no|all|outside|inside)\b.*borders?$/, /^r:shape format:(bold|italic|underline|font color|align left|center|align right|justify)$/, /^r:home:(font color|text highlight color) ▾$/,
      /^c:(cut|copy|paste|hyperlink…|new comment|insert|select|merge cells|split cells…|split table|distribute|cell alignment|text direction|autofit|table properties…?|wrap text|arrange|change list level|synonyms|translate)$/],
  };

  /* ------------------------------------------------------------------------------------------------ Sheets (S-K2) */
  const kinds = [["column", "Column", "chart-column"], ["bar", "Bar", "chart-bar"], ["line", "Line", "chart-line"], ["area", "Area", "chart-area"], ["pie", "Pie", "chart-pie"], ["doughnut", "Doughnut", "donut"]];
  const sheets = {
    shuts: SHUTS,
    defaults: ["bold", "italic", "underline", "fill", "autosum", "sort", "insrow", "@save", "undo", "redo"],
    bar: {
      "chart design": ["r:chart design:select data", "r:chart design:chart element", "r:chart design:change colors", "r:chart design:quick layout", "r:chart design:switch row/column", "r:chart design:delete chart", "r:chart design:format pane"],
      "on a picture": ["thing:delete"], "on a shape": ["thing:type", "thing:delete"],
      place: ["autosum", "bold", "fill", "insrow", "sort", "borders", "percent"],
    },
    first: {
      "chart design": ["r:chart design:select data", "r:chart design:switch row/column", "r:chart design:chart element", "r:chart design:quick layout", "r:chart design:change colors", "r:chart design:format pane", "r:chart design:delete chart"],
      "on a picture": ["thing:delete"], "on a shape": ["thing:type", "thing:delete"],
    },
    lists: [],
    groups: [
      { name: "Chart", icon: "chart-column", tab: "chart design", items: [
        r("chart design:select data", "Choose its cells…", "table-properties"), r("chart design:switch row/column", "Swap rows and columns", "arrow-right-left"), r("chart design:chart element", "Title, labels and axes", "plus", L), r("chart design:quick layout", "Layout", "layout-template", L), r("chart design:change colors", "Colours", "palette", L),
        sub("Kind of chart", "chart-pie", [...kinds.map(([id, label, icon]) => r(`chart design:${id}`, label, icon, T)), r("chart design:stacked", "Side by side or stacked", "chart-column-stacked", L)]),
        r("chart design:format pane", "All its settings", "panel-right", T), r("chart design:delete chart", "Delete the chart", "trash-2"),
      ] },
      { name: "Picture", icon: "image", tab: "on a picture", items: ["thing:delete"] },
      { name: "Shape", icon: "shapes", tab: "on a shape", items: ["thing:type", "thing:delete"] },
      { name: "Text", icon: "type", hush: "on a thing", items: [
        k("bold", "home:bold", "Bold", "bold", { ...T, says: "b strong", key: "Ctrl+B" }), k("italic", "home:italic", "Italic", "italic", { ...T, says: "i ital emph", key: "Ctrl+I" }), k("underline", "home:underline", "Underline", "underline", { ...T, says: "u", key: "Ctrl+U" }), r("home:double underline", "Double underline", "underline", T), k("strike", "home:strikethrough", "Strikethrough", "strikethrough", { ...T, says: "strikeout s", key: "Ctrl+5" }),
        k("fontfamily", "home:font family ▾", "Font", "type", { value: 1, says: "typeface" }), k("fontsize", "home:font size ▾", "Font size", "a-large-small", { value: 1, says: "text size" }), k("larger", "home:increase font size", "Bigger text", "a-arrow-up", { says: "larger increase" }), k("smaller", "home:decrease font size", "Smaller text", "a-arrow-down", { says: "decrease" }),
        k("color", "home:font color", "Text colour", "baseline", { value: 1, says: "color fontcolor" }), k("painter", "home:format painter", "Copy the formatting", "paintbrush", { ...T, says: "format painter" }),
      ] },
      { name: "Cell", icon: "paint-bucket", hush: "on a thing", items: [
        k("fill", "home:fill color", "Cell colour", "paint-bucket", { value: 1, says: "fill fillcolour fillcolor background shade" }), k("borders", "home:borders", "Borders", "grid-3x3", { ...L, says: "border lines" }), r("home:border color", "Border colour", "pen"),
        k("left", "home:align left", "Align left", "align-left", { ...T, says: "alignleft l" }), k("centre", "home:align center", "Centre", "align-center", { ...T, says: "center aligncenter c" }), k("right", "home:align right", "Align right", "align-right", { ...T, says: "alignright r" }),
        r("home:top align", "Align to the top", "align-vertical-justify-start", T), r("home:middle align", "Align to the middle", "align-vertical-justify-center", T), r("home:bottom align", "Align to the bottom", "align-vertical-justify-end", T),
        k("wrap", "home:wrap text", "Wrap text", "wrap-text", T), k("merge", "home:merge cells", "Merge cells", "table-cells-merge", { ...L, says: "join unmerge" }), r("home:orientation", "Text direction", "rotate-cw", { ...L, says: "rotate angle vertical" }),
        k("styles", "home:cell styles", "Cell styles", "swatch-book", L), k("fmtcells", "home:format cells", "Format cells…", "settings-2", { key: "Ctrl+1" }),
      ] },
      { name: "Numbers", icon: "hash", hush: "on a thing", items: [
        r("home:number format", "Number format", "hash", { ...L, says: "date time text accounting fraction" }), k("currency", "home:currency", "Currency", "dollar-sign", { ...T, says: "money dollar" }), k("percent", "home:percent", "Percent", "percent", { ...T, says: "percentage" }), k("thousands", "home:thousands", "Thousands separator", "hash", T),
        k("moredec", "home:increase decimal", "More decimals", "decimals-arrow-right"), k("lessdec", "home:decrease decimal", "Fewer decimals", "decimals-arrow-left"),
      ] },
      { name: "Rows & columns", icon: "rows-3", hush: "on a thing", items: [
        k("insrow", "home:row", "Insert row", "between-horizontal-end", { picks: "row", says: "addrow" }), k("inscol", "home:column", "Insert column", "between-vertical-end", { picks: "column", says: "addcolumn col" }), k("delrow", "home:delete row", "Delete row", "trash-2", { picks: "row", says: "removerow" }), k("delcol", "home:delete column", "Delete column", "trash-2", { picks: "column", says: "removecolumn" }),
        "rows:hide", "rows:show", "cols:hide", "cols:show",
        r("home:format", "Height and width", "ruler", { ...L, says: "autofit" }), r("view:freeze panes", "Freeze", "snowflake", { ...L, says: "panes" }),
        r("home:cells…", "Insert cells…", "grid-2x2-plus"), r("home:delete cells…", "Delete cells…", "trash-2"), r("data:group", "Group", "group", L), r("data:ungroup", "Ungroup", "ungroup", L),
      ] },
      // The sheets of the workbook: first when the right-click was on a sheet's tab, which has nothing else to it.
      { name: "Sheet", icon: "file-spreadsheet", at: "[data-u-comp='slide-tab-bar'], [data-u-comp='slide-tab-item']", items: ["sheet:rename", "sheet:new", "sheet:copy", "sheet:left", "sheet:right", "sheet:hide", "sheet:show", "sheet:delete"] },
      { name: "Data", icon: "funnel", hush: "on a thing", items: [
        k("sort", "home:sort & filter", "Sort & filter", "arrow-down-a-z", { ...L, says: "order" }), k("cond", "home:conditional formatting", "Conditional formatting", "palette"), k("astable", "home:format as table", "Format as a table", "table", L), r("data:data validation", "Rules for a cell…", "list-checks", { says: "validation dropdown" }),
        r("home:fill", "Fill down or across", "arrow-down-to-line", L), r("data:flash fill", "Fill by example", "zap", { says: "flash fill", key: "Ctrl+E" }), r("data:text to columns", "Split text into columns", "split", L), r("data:remove duplicates", "Remove duplicates…", "copy-x"), r("home:clear", "Clear", "eraser", L),
        sub("Filter", "funnel", [r("data:filter", "Filter", "funnel", { ...T, is: "filter" }), r("data:advanced", "Filter by conditions…", "list-filter"), r("data:reapply", "Filter again", "refresh-cw", { needs: "filtered" }), r("data:clear", "Clear the filter", "funnel-x", { needs: "filtered" })]),
        sub("Summaries", "sigma", [
          r("data:subtotal", "Subtotals…", "sigma"), r("data:pivottable", "Pivot table…", "table-2"), r("insert:edit pivottable", "Edit the pivot table…", "pencil", { needs: "pivot" }), r("data:refresh", "Refresh the pivot table", "refresh-cw", { needs: "pivotsHere" }), r("data:refresh all", "Refresh every pivot table", "refresh-cw", { needs: "pivots" }), r("insert:slicer", "Slicer…", "list-filter", { needs: "pivot" }), r("insert:timeline", "Timeline…", "calendar", { needs: "pivot" }),
          r("data:consolidate", "Consolidate…", "combine"), r("data:what-if analysis", "What if", "target", { ...L, says: "goal seek" }),
        ]),
        sub("Bring in", "file-input", [r("data:from text/csv", "From a text or CSV file…", "file-input", { says: "import" }), r("data:merge workbooks", "Merge workbooks…", "combine")]),
      ] },
      { name: "Formula", icon: "sigma", hush: "on a thing", items: [
        k("autosum", "home:autosum", "AutoSum", "sigma", { ...L, says: "sum total average count max min" }), k("fn", "formulas:function", "Insert a function…", "square-function", { says: "fn formula", key: "Shift+F3" }),
        sub("Functions", "square-function", [
          r("formulas:recently used", "Used lately…", "history"), r("formulas:financial", "Financial…", "landmark"), r("formulas:logical", "Logical…", "git-branch"), r("formulas:text", "Text…", "type"), r("formulas:date & time", "Date and time…", "calendar"),
          r("formulas:lookup & reference", "Lookup…", "search"), r("formulas:math & trig", "Maths…", "radical"), r("formulas:more functions", "All functions…", "ellipsis"),
        ]),
        sub("Names", "tag", [r("formulas:define name", "Name these cells…", "tag"), r("formulas:name manager", "All names…", "tags", { key: "Ctrl+F3" }), r("formulas:use in formula", "Use a name", "corner-down-right", L), r("formulas:create from selection", "Name from the headings", "list-plus", L)]),
        sub("Check", "search-check", [
          r("formulas:cells it reads", "Cells it reads", "arrow-left", { needs: "formula", says: "precedents", key: "Ctrl+[" }), r("formulas:cells reading it", "Cells reading it", "arrow-right", { says: "dependents", key: "Ctrl+]" }), r("formulas:clear all traces", "Clear the arrows", "x"), r("formulas:show formulas", "Show formulas", "eye", { ...T, key: "Ctrl+`" }), r("formulas:error checking", "Find errors", "triangle-alert"), r("formulas:watch window", "Watch cells", "binoculars", T),
        ]),
        r("formulas:calculation options", "Calculate", "calculator", { ...L, says: "automatic manual" }), r("formulas:calculate now", "Calculate now", "refresh-cw", { key: "F9" }), r("formulas:calculate sheet", "Calculate this sheet", "refresh-cw", { key: "Shift+F9" }),
      ] },
      { name: "Find & replace", icon: "search", items: [r("home:find & select", "Find", "search", { says: "f" }), k("replace", "home:replace", "Replace", "replace", { says: "h" }), k("goto", "home:go to", "Go to a cell…", "locate")] },
      { name: "Insert", icon: "plus", items: [
        r("insert:pictures", "Picture", "image", { says: "image img photo" }), r("insert:shapes", "Shape", "shapes"), r("insert:icons", "Icon…", "smile"), r("insert:text box", "Text box", "square-pen"), r("insert:link", "Link…", "link", { says: "url href", key: "Ctrl+K" }), r("insert:checkbox", "Checkbox", "square-check"),
        sub("Chart", "chart-column", [
          r("insert:recommended charts", "Suggested charts…", "sparkles", { says: "graph" }), ...kinds.map(([id, label, icon]) => r(`insert:${id} chart`, label, icon)), r("insert:scatter chart", "Scatter", "chart-scatter"), r("insert:radar chart", "Radar", "radar"), r("insert:combo", "Combined", "chart-no-axes-combined"), r("insert:pivotchart", "Pivot chart", "chart-column-stacked", L),
        ]),
        r("insert:sparklines", "Sparkline", "chart-spline", L), r("insert:equation", "Equation…", "square-function", { says: "maths" }), r("insert:symbol", "Symbol…", "omega", { says: "special character" }),
      ] },
      { name: "Page", icon: "file", items: [
        r("page layout:size", "Page size", "scaling", { ...L, says: "paper a4 letter" }), r("page layout:margins", "Margins", "scan", L), r("page layout:orientation", "Orientation", "rectangle-vertical", { ...L, says: "portrait landscape" }), r("page layout:print area", "Print area", "square-dashed", L), r("page layout:breaks", "Page breaks", "separator-horizontal", L), r("page layout:print titles", "Repeat on each page", "panel-top", { ...L, says: "print titles" }),
        r("page layout:width", "Fit the width to", "unfold-horizontal", L), r("page layout:height", "Fit the height to", "unfold-vertical", L), r("page layout:print gridlines", "Print the gridlines", "grid-3x3", T), r("page layout:print", "Print the row and column names", "table-properties", { ...T, says: "headings" }), r("insert:header & footer", "Header and footer…", "panel-top"),
        sub("Theme", "swatch-book", [r("page layout:themes", "Theme", "swatch-book", L), r("page layout:colors", "Theme colours", "palette", L), r("page layout:fonts", "Theme fonts", "type", L)]),
        sub("View", "eye", [
          r("view:normal", "Normal", "file-spreadsheet", T), r("view:page break preview", "Page breaks", "separator-horizontal", T), r("view:gridlines", "Gridlines", "grid-3x3", T), r("view:headings", "Row and column headings", "panel-top", T), r("view:highlight active row & …", "Highlight the row and column", "highlighter", T),
        ]),
      ] },
      { name: "Review", icon: "message-square", items: [
        k("comment", "review:new comment", "Comment", "message-square", { says: "note annotate" }), r("review:show comments", "Show comments", "panel-right", T), r("review:previous", "Previous comment", "arrow-up"), r("review:jump to the next comment", "Next comment", "arrow-down"), r("review:delete", "Delete the comment", "trash-2"), r("review:notes", "Note", "sticky-note", { key: "Shift+F2" }),
        r("review:protect sheet", "Protect the sheet", "lock", T), r("review:protect workbook", "Protect the workbook", "book-lock", T), r("review:allow edit ranges", "Cells others may edit…", "user-lock"), r("review:workbook statistics", "About this workbook", "info"),
      ] },
      { name: "Edit", icon: "scissors", items: [
        k("cut", "home:cut", "Cut", "scissors", { says: "x", key: "Ctrl+X" }), k("copy", "home:copy", "Copy", "copy", { says: "c", key: "Ctrl+C" }), k("paste", "home:paste", "Paste", "clipboard-paste", { says: "v", key: "Ctrl+V" }), r("home:paste special", "Paste only", "clipboard-type", { ...L, says: "paste special values" }),
      ] },
      // A sheet is a piece with no bar (answer 9): Rename and Close are here.
      file({ id: "print", menu: "print", label: "Print…", icon: "printer", key: "Ctrl+P" }, { id: "csv", menu: "export-csv", label: "Download this sheet as .csv", icon: "download", says: "export comma separated" }),
      { ...autora, items: ["ask", "@control"] },
    ],
    /* Known and left out: zoom (S-M10), the formula bar's switch (it shows by itself while a cell is edited, S-K2), and what has its
       entry above under another tab. */
    leave: [/^r:view:(zoom|100%|zoom to selection|formula bar)$/, /^r:page layout:(gridlines|headings)$/, /^r:insert:(pivottable|table|new comment|screenshot)$/, /^r:formulas:autosum$/, /^r:data:sort$/, /^r:home:(font|fill) color ▾$/],
  };

  /* ------------------------------------------------------------------------------------------------ Slides (S-K3) */
  const formatpane = k("formatpane", "home:format pane", "All its settings", "panel-right", { ...T, says: "format pane" });
  const slides = {
    /* A deck's text tools are off with nothing picked, and an entry that cannot be used takes no slot: the ones after the first ten fill
       those slots then, so the row is still ten real commands. */
    shuts: SHUTS,
    defaults: ["bold", "italic", "underline", "color", "newslide", "layoutpick", "present", "@save", "undo", "redo", "section", "notes", "formatpane", "@pdf", "@download", "@versions"],
    bar: {
      "table design": ["c:insert row below", "c:insert column to the right", "c:delete row", "bold", "color", "italic", "underline"],
      "picture tools": ["r:picture tools:crop the picture", "r:picture tools:replace picture", "r:picture tools:remove background", "r:picture tools:transparency", "r:picture tools:outline", "c:save as picture…", "formatpane"],
      "shape tools": ["bold", "color", "r:shape tools:fill", "r:shape tools:outline", "r:shape tools:change shape", "italic", "underline"],
      "chart design": ["r:chart design:edit chart data", "r:chart design:change chart type", "r:chart design:add chart element", "r:chart design:change colors", "r:chart design:switch row/column", "formatpane"],
      place: ["newslide", "layoutpick", "present", "picture", "shape", "table", "notes"],
    },
    first: {
      "table design": ["bold", "italic", "underline", "color", "c:insert row below", "c:insert column to the right", "c:delete row"],
      "picture tools": ["r:picture tools:crop the picture", "r:picture tools:replace picture", "r:picture tools:remove background", "r:picture tools:transparency", "r:picture tools:outline", "c:save as picture…", "formatpane"],
      "shape tools": ["bold", "italic", "underline", "color", "r:shape tools:fill", "r:shape tools:outline", "r:shape tools:change shape"],
      "chart design": ["r:chart design:edit chart data", "r:chart design:change chart type", "r:chart design:add chart element", "r:chart design:change colors", "r:chart design:switch row/column", "formatpane"],
    },
    lists: ["c:group", "c:bring to front", "c:send to back"],
    groups: [
      { name: "Table", icon: "table", tab: "table design", items: [
        c("insert row above", "Insert row above", "between-horizontal-end"), c("insert row below", "Insert row below", "between-horizontal-start"), c("insert column to the left", "Insert column left", "between-vertical-end"), c("insert column to the right", "Insert column right", "between-vertical-start"),
        c("delete row", "Delete row", "trash-2"), c("delete column", "Delete column", "trash-2"), c("merge right", "Merge with the cell to the right", "table-cells-merge"), c("merge down", "Merge with the cell below", "table-cells-merge"), c("split cell", "Split the cell", "table-cells-split"),
        c("align text top", "Text at the top", "align-vertical-justify-start"), c("center text vertically", "Text in the middle", "align-vertical-justify-center"), c("align text bottom", "Text at the bottom", "align-vertical-justify-end"),
        sub("Style", "swatch-book", [
          r("table design:light grid", "Light grid", "grid-3x3"), r("table design:banded blue", "Blue, banded", "table"), r("table design:banded gray", "Grey, banded", "table"), r("table design:dark blue header", "Dark blue header", "table"), r("table design:orange header", "Orange header", "table"), r("table design:no style", "No style", "x"),
          r("table design:header row", "Header row", "panel-top", T), r("table design:banded rows", "Banded rows", "rows-3", T), r("table design:right-to-left table", "Right to left", "arrow-left", T),
        ]),
        sub("Borders & shading", "square-dashed", [
          swatches("tableshade", "table design", "Shading", "paint-bucket", "table design:no shading"), r("table design:all borders#2", "All borders", "grid-3x3"), r("table design:clear borders", "No borders", "square-dashed"), r("table design:border weight", "Line weight", "stretch-horizontal", L),
        ]),
        formatpane,
      ] },
      { name: "Picture", icon: "image", tab: "picture tools", items: [
        r("picture tools:crop the picture", "Crop…", "crop"), r("picture tools:replace picture", "Replace…", "image-up"), r("picture tools:remove background", "Remove background…", "scissors"), r("picture tools:transparency", "See-through", "droplets", { ...L, says: "transparency opacity" }), r("picture tools:outline", "Outline", "square", { says: "border line" }),
        c("save as picture…", "Save the picture…", "image-down"), formatpane,
      ] },
      { name: "Shape", icon: "shapes", tab: "shape tools", items: [
        c("edit text", "Type in it", "square-pen", { says: "edit text" }), r("shape tools:fill", "Fill", "paint-bucket"), r("shape tools:outline", "Outline", "square", { says: "border line" }), r("shape tools:preset shape styles", "Ready-made looks", "swatch-book"), r("shape tools:change shape", "Change the shape", "shapes"),
        c("edit points", "Move its points", "spline"), c("set as default shape", "New shapes look like this", "check"), c("save as picture…", "Save as a picture…", "image-down"), formatpane,
      ] },
      { name: "Chart", icon: "chart-column", tab: "chart design", items: [
        r("chart design:edit chart data", "Edit its numbers…", "table-properties", { says: "data" }), r("chart design:change chart type", "Kind of chart…", "chart-pie", { says: "type" }), r("chart design:add chart element", "Title, labels and axes", "plus"), r("chart design:change colors", "Colours", "palette"), r("chart design:switch row/column", "Swap rows and columns", "arrow-right-left"),
        sub("Look", "swatch-book", [
          ["classic", "Classic"], ["grid", "Grid"], ["data labels", "Data labels"], ["labels + grid", "Labels and grid"], ["minimal", "Minimal"], ["minimal labels", "Minimal with labels"], ["wide bars", "Wide bars"], ["thin bars", "Thin bars"], ["legend on top", "Legend on top"], ["legend on right", "Legend on the right"],
        ].map(([at, label]) => r(`chart design:${at}`, label, "chart-column", T))),
        formatpane,
      ] },
      { name: "Section", icon: "folder", items: [
        c("rename section", "Rename the section", "pencil"), c("move section up", "Move it up", "arrow-up"), c("move section down", "Move it down", "arrow-down"), c("remove section", "Remove the section, keep its slides", "x"), c("remove section & slides", "Delete the section and its slides", "trash-2"), c("remove all sections", "Remove all sections", "x"),
        c("collapse all", "Fold all sections", "fold-vertical"), c("expand all", "Unfold all sections", "unfold-vertical"),
      ] },
      { name: "Slide", icon: "layout-template", items: [
        k("newslide", "home:new blank slide", "New slide", "square-plus", { here: ["new slide"], says: "add", key: MAC ? "Ctrl+Shift+N" : "Ctrl+M" }), s("dupslide", "duplicate slide", "Duplicate slide", "copy-plus"), s("delslide", "delete slide", "Delete slide", "trash-2"),
        k("layoutpick", "home:layout", "Layout", "layout-template"), r("home:new slide with layout ▾", "New slide with a layout", "square-plus"), s("s:reset", "reset slide", "Reset the layout", "rotate-ccw"),
        r("design:format background", "Background", "paint-bucket", T), s("s:background", "change background picture", "Background picture…", "image"), r("slide show:hide the current slide", "Skip it in the show", "eye-off", { ...T, here: ["hide slide", "unhide slide"], says: "hide slide" }), k("section", "home:add section", "Start a section here", "folder-plus", { here: ["add section"] }), b("notes", ["hide notes", "show notes"], "Notes", "sticky-note", { ...T, says: "speaker notes" }),
        s("s:cut", "cut slide", "Cut the slide", "scissors"), s("s:copy", "copy slide", "Copy the slide", "copy"), s("s:paste", "paste slide", "Paste a slide", "clipboard-paste"), s("s:pastekeep", "paste slide (keep", "Paste a slide with its own look", "clipboard-paste"), s("s:pastepic", "paste as picture", "Paste a slide as a picture", "image"),
        sub("Theme", "swatch-book", ["Office", "Ember", "Indigo", "Forest", "Cream", "Rose", "Graphite", "Midnight"].map((t) => r(`design:apply theme "${t.toLowerCase()}"`, t, "swatch-book"))),
        r("design:change slide size", "Slide size", "ratio", { ...L, says: "widescreen 16:9 4:3" }), r("view:slide master", "Edit the master", "layers", { says: "slide master" }),
      ] },
      { name: "Text", icon: "type", hush: ["picture tools", "chart design"], items: [
        k("bold", "home:bold", "Bold", "bold", { ...T, says: "b strong", key: "Ctrl+B" }), k("italic", "home:italic", "Italic", "italic", { ...T, says: "i ital emph", key: "Ctrl+I" }), k("underline", "home:underline", "Underline", "underline", { ...T, says: "u", key: "Ctrl+U" }), k("strike", "home:strikethrough", "Strikethrough", "strikethrough", { ...T, says: "strikeout s" }),
        k("fontfamily", "home:font ▾", "Font", "type", { value: 1, says: "typeface" }), k("fontsize", "home:font size ▾", "Font size", "a-large-small", { value: 1, says: "text size" }), k("larger", "home:increase font size", "Bigger text", "a-arrow-up", { says: "larger increase" }), k("smaller", "home:decrease font size", "Smaller text", "a-arrow-down", { says: "decrease" }), k("color", "home:font color", "Text colour", "baseline", { value: 1, says: "color fontcolor" }),
        r("home:superscript", "Superscript", "superscript", T), r("home:subscript", "Subscript", "subscript", T), c("bullets", "Bullets", "list", { says: "bul ul unordered list" }), c("numbering", "Numbering", "list-ordered", { says: "numbers ol ordered list" }), k("para", "home:paragraph", "Lists, alignment and spacing", "align-left", { with: "home:bold", says: "paragraph bullets numbering line height" }),
        k("clearfmt", "home:clear all formatting", "Clear formatting", "remove-formatting", { says: "plain cf" }), k("painter", "home:format painter", "Copy the formatting", "paintbrush", { ...T, says: "format painter" }), c("select all", "Select all the text", "text-select"),
      ] },
      { name: "Insert", icon: "plus", items: [
        k("picture", "insert:pictures", "Picture", "image", { says: "image img photo" }), k("shape", "insert:shape", "Shape", "shapes"), k("table", "insert:table", "Table", "table", { says: "tbl grid" }), k("chart", "insert:chart", "Chart", "chart-column", { ...L, says: "graph" }), r("insert:text box", "Text box", "square-pen"), r("insert:link", "Link…", "link", { says: "url href" }),
        r("insert:built-in icon", "Icon", "smile"), r("insert:smartart", "Diagram", "git-branch", { ...L, says: "smartart process cycle organisation" }), r("insert:wordart", "WordArt", "sparkles"), r("insert:equation", "Equation…", "square-function", { says: "maths formula" }),
        sub("Media", "film", [r("insert:local video", "Video…", "video"), r("insert:local audio", "Sound…", "volume-2", { says: "audio" }), r("insert:3d model", "3D model…", "box")]),
        sub("On every slide", "panel-bottom", [r("insert:header & footer", "Header and footer…", "panel-bottom"), r("insert:date & time text box", "Date and time", "calendar"), r("insert:slide number text box", "Slide number", "hash")]),
        r("insert:zoom", "Button to other slides", "link-2", { ...L, says: "zoom navigation" }),
        sub("Draw", "pen", DRAW(WIDTHS, r("draw:erase all", "Remove all drawing", "trash-2"))),
      ] },
      { name: "Arrange", icon: "layers", items: [
        c("bring to front>bring to front", "Bring to front", "bring-to-front"), c("bring to front>bring forward", "Bring forward", "arrow-up"), c("send to back>send backward", "Send backward", "arrow-down"), c("send to back>send to back", "Send to back", "send-to-back"),
        k("arrange", "home:align", "Align", "align-center-vertical", { ...L, says: "distribute" }), c("group>group", "Group", "group", { key: "Ctrl+G" }), c("group>ungroup", "Ungroup", "ungroup", { key: "Ctrl+Shift+G" }), c("group>regroup", "Group again", "group"),
        c("rotate right 90°", "Rotate right", "rotate-cw"), c("rotate left 90°", "Rotate left", "rotate-ccw"), c("flip horizontal", "Flip across", "flip-horizontal-2"), c("flip vertical", "Flip upside down", "flip-vertical-2"),
        c("size and position…", "Size and position…", "scaling"),
      ] },
      { name: "Motion", icon: "wand-sparkles", items: [
        sub("Transition", "arrow-right-left", [...["None", "Morph", "Fade", "Push", "Wipe", "Split", "Circle", "Cover", "Uncover", "Dissolve", "Zoom", "Random"].map((t) => r(`transitions:${t.toLowerCase()}`, t, t === "None" ? "x" : "arrow-right-left", { ...T, says: "transition" })), r("transitions:apply to all", "Use it on every slide", "layers")]),
        sub("Come in", "log-in", ["Appear", "Fade", "Fly In", "Wipe", "Wipe Down", "Split", "Bounce", "Flip", "Zoom"].map((t) => r(`animations:entrance ${t.toLowerCase()}`, t, "log-in", { ...T, says: "entrance animation" }))),
        sub("Stand out", "zap", ["Pulse", "Spin", "Grow/Shrink", "Teeter"].map((t) => r(`animations:emphasis ${t.toLowerCase()}`, t, "zap", { ...T, says: "emphasis animation" }))),
        sub("Go out", "log-out", ["Disappear", "Fade Out", "Fly Out", "Wipe Out", "Shrink & Turn", "Zoom Out"].map((t) => r(`animations:exit ${t.toLowerCase()}`, t, "log-out", { ...T, says: "exit animation" }))),
        sub("Move along", "route", ["Line (Right)", "Line (Down)", "Diagonal", "Circle", "Zigzag"].map((t) => r(`animations:motion path ${t.toLowerCase()}`, t, "route", { ...T, says: "motion path animation" }))),
        sub("Video and sound", "film", ["Play", "Pause", "Stop"].map((t) => r(`animations:media ${t.toLowerCase()}`, t, "film", { ...T, says: "media" }))),
        r("animations:none", "No animation", "x"), r("animations:add animation", "Add another", "plus"), r("animations:trigger", "Starts", "mouse-pointer-click", { ...L, says: "trigger click" }), n("animations:duration", "Seconds it takes", "timer"), n("animations:delay", "Seconds before it starts", "timer"),
        r("animations:by paragraph", "One paragraph at a time", "list", { ...T, with: "animations:entrance appear" }), r("animations:preview", "Play them here", "play", { says: "preview" }), r("animations:animation pane", "All animations", "panel-right", T),
      ] },
      { name: "Present", icon: "presentation", items: [
        k("present", "home:from current slide", "Present from here", "play", { says: "show slideshow" }), r("slide show:from beginning", "Present from the start", "monitor-play", { says: "show slideshow" }), r("slide show:presenter view", "With notes and a timer", "notebook-pen", { says: "presenter view" }), r("slide show:custom slide show", "Only some slides…", "list-checks", { says: "custom show" }), r("slide show:rehearse timings", "Rehearse the timing", "timer"),
      ] },
      { name: "Review", icon: "message-square", items: [
        k("comment", "review:new comment", "Comment", "message-square", { says: "note annotate" }), r("review:comments pane", "Show comments", "panel-right", T), k("find", "home:find/replace", "Find and replace", "search", { key: "Ctrl+F", says: "f replace" }),
        sub("View", "eye", [
          r("view:normal view", "Slides", "presentation", { ...T, says: "normal" }), r("view:slide sorter", "All slides at once", "layout-grid", { ...T, says: "sorter" }), r("view:outline view", "Outline", "list-tree", T), r("view:reading view", "Reading view", "book-open"), r("view:thumbnail pane", "List of slides", "panel-left", T),
          r("view:show or hide the ruler", "Ruler", "ruler", T), r("view:show or hide gridlines", "Gridlines", "grid-3x3", T), r("view:show or hide guides", "Guides", "move", T),
        ]),
      ] },
      { name: "Edit", icon: "scissors", items: [
        k("cut", "home:cut", "Cut", "scissors", { says: "x", key: "Ctrl+X" }), k("copy", "home:copy", "Copy", "copy", { says: "c", key: "Ctrl+C" }), k("paste", "home:paste", "Paste", "clipboard-paste", { says: "v", key: "Ctrl+V" }), c("delete", "Delete", "trash-2", { says: "remove" }),
      ] },
      // As a sheet's: a deck is a piece with no bar (answer 10), so Rename and Close are here (S-W3).
      file({ id: "print", file: "print", label: "Print…", icon: "printer", key: "Ctrl+P" }, { id: "images", file: "export as images", label: "Export as images…", icon: "images" }),
      autora,
    ],
    /* Known and left out: zoom (S-M10), two commands the editor says it does not have yet, Notes by its other button, the table looks
       that are borders again (Borders & shading has them), and what has its entry above under another tab or another name. */
    leave: [/^r:view:(zoom in|zoom out|100%|fit to window|notes)$/, /^r:slide show:(set up slide show|record|from current slide)$/, /^r:home:from current slide ▾$/, /^r:insert:(new blank slide|new slide with layout ▾|comment|screen recording)$/, /^r:table design:(no borders|all borders)$/,
      /^r:picture tools:(rotate (right|left) 90°|flip (horizontal|vertical))$/,
      /^c:(cut|copy|paste|bold|italic|underline|hyperlink…|new comment|format .*|change shape…|replace picture|crop picture|remove background|group|bring to front|send to back|layout|new slide|reset slide|ruler|gridlines|guides|cell shading|align (left|center|right|top|middle|bottom)|distribute (horizontally|vertically)|(cut|copy|paste|new|duplicate|delete|hide|unhide) slide.*|paste as picture|add section.*|change background picture…|slide show)$/],
  };

  /* More of what people type for a thing, by its name in the menu: the same in the three. `says` beside an entry is what only that one goes
     by; "image" for Picture and the like, which every piece's menu knows, are in src/frames/words.ts. */
  const ALSO = {
    "Change case": "letters", "Numbering": "numbered", "Strikethrough": "cross out", "Line spacing": "double single space", "Columns": "two three", "Page colour": "background",
    "Spelling": "spell check grammar proofread", "All styles": "new create change modify", "Date, page or file name": "time today", "Protect…": "read only", "Clear": "contents",
    "Sort & filter": "atoz ztoa ascending descending alphabetical custom several columns", "Split text into columns": "comma separate", "Rules for a cell…": "drop down list allowed", "Conditional formatting": "colourscale scale bars heatmap",
    "Name these cells…": "named range define", "Fill down or across": "series", "Insert a function…": "vlookup xlookup lookup countif sumif", "Show what feeds it": "trace",
    "Shape": "line arrow circle rectangle square star", "Slide number": "page", "All animations": "animate", "Export as images…": "png jpg", "Edit the master": "template", "Skip it in the show": "hidden",
  };
  /* And by what the editor itself calls it, which is what Word, Excel and PowerPoint do ("Name manager" is All names…): the words of its id. */
  const calledThere = (it) => (/[:>]/.test(it.at || it.id) ? (it.at || it.id).split(/[:>]/).at(-1).replace(/[▾…"*]|#\d+$/g, " ").replace(/\s+/g, " ").trim() : "");
  const more = (items) => { for (const it of items) {
    if (it.items) { more(it.items); continue; }
    if (typeof it !== "object") continue;
    if (ALSO[it.label]) it.says = `${it.says || ""} ${ALSO[it.label]}`.trim();
    it.was = calledThere(it);
  } };
  for (const app of [docs, sheets, slides]) more(app.groups);

  /* The choices of an editor's own list, in the menu's spelling. (Sentence case they are given in the editor itself: office/patches/0020.)
     Not a list of names: what the person called their cells or a source. */
  const NAMES = /^(fontfamily|r:formulas:use in formula|r:references:insert citation)$/;
  const SPELL = [[/\b(C|c)olor/g, "$1olour"], [/\b(C|c)enter\b/g, "$1entre"], [/\b(G|g)ray/g, "$1rey"], [/\bcounterclockwise\b/g, "anticlockwise"]];
  const say = (id, label) => (NAMES.test(id) ? label : SPELL.reduce((now, [from, to]) => now.replace(from, to), label));

  window.__autoraMenuMap = { docs, sheets, slides };
  window.__autoraMenuSay = say;
})();
