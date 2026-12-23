/**
 * Where each of the picture editor's tools and commands goes in Images' menu, and what it is called there (docs/MEDIA-MENUS.md,
 * Images; docs/PANACEA-SPEC.md S-M2, S-P7). The editor files some 500 of them under a photo program's menus; here each group
 * has a few things at hand and the rest in lists of its own, all of them within two steps.
 */
export interface PhotoEntry { id: string; label: string; section: string; enabled: boolean }
export interface PhotoRow { id: string; label: string; heading?: string }
interface PhotoSub { label: string; rows: PhotoRow[] }
interface PhotoGroup { label: GroupName; rows: PhotoRow[]; subs: PhotoSub[] }

export const PHOTO_GROUPS = ["Move and select", "Paint", "Retouch", "Text and shapes", "Image", "Filter", "Layers", "View"] as const;
export type GroupName = (typeof PHOTO_GROUPS)[number];

/** Commands that act on what this piece does not have (the editor's own panels and bars), or that are Autora's: its preferences,
    its files. Zooming in and out is the wheel and two fingers, not an entry (S-M10). */
const LEFT_OUT = /^c:(type\.(panels|fontPreviewSize|languageOptions)\.|view\.screenMode\.|layer\.smartObjects\.revealInFinder$|view\.(zoomIn|zoomOut|twoHundredPercent|printSize)$|plugin\.)/;

interface Place { group: GroupName; heading?: string; sub?: string }
function placeOf(id: string, section: string): Place | null {
  const [top, under] = section.split(" › ");
  if (id.startsWith("t:")) {
    if (top === "Move and crop") return { group: "Move and select", heading: "Move and crop" };
    if (top === "Selection tools") return { group: "Move and select", heading: "Select with" };
    if (top === "Look and measure") return { group: "View", heading: "Look and measure" };
    if (top === "Type and shapes") return { group: "Text and shapes", heading: /Type$/.test(id) ? "Text" : /Pen$|Selection$/.test(id) ? "Paths" : "Shapes" };
    return top === "Paint" || top === "Retouch" ? { group: top } : null;
  }
  if (id === "s:layers") return { group: "Layers" };
  if (!id.startsWith("c:") || LEFT_OUT.test(id)) return null;
  const cmd = id.slice(2);
  switch (top) {
    case "Select":
      if (cmd === "select.deselect") return { group: "Move and select", heading: "Select with" };
      return { group: "Move and select", sub: "The selection", ...(under ? { heading: "Its edge" } : {}) };
    case "Edit":
      if (/transform/i.test(cmd) || /Warp|contentAwareScale/.test(cmd)) return { group: "Move and select", sub: "Turn and reshape" };
      if (/^edit\.(fill|stroke|contentAwareFill|deleteAndFillSelection|defineBrushPreset|definePattern)/.test(cmd)) return { group: "Paint", heading: "Fill and outline" };
      if (/^edit\.(cut|copy|copyMerged|paste|clear)$/.test(cmd) || under === "Paste Special") return { group: "Move and select", sub: "Cut, copy and paste" };
      if (/^edit\.(autoAlignLayers|autoBlendLayers)$/.test(cmd)) return { group: "Layers", sub: "Line up" };
      if (/^edit\.(checkSpelling|findAndReplaceText)$/.test(cmd)) return { group: "Text and shapes", sub: "More for text" };
      if (/^edit\.(assignProfile|convertToProfile)$/.test(cmd)) return { group: "Image", sub: "Colour mode" };
      if (cmd === "edit.defineCustomShape") return { group: "Text and shapes", sub: "Combine shapes" };
      return null;
    case "Image":
      if (under === "Adjustments") return { group: "Image", sub: "Adjust" };
      if (under === "Mode") return { group: "Image", sub: "Colour mode" };
      if (under === "Image Rotation") return { group: "Image", sub: "Turn and flip" };
      if (under || /applyDataSet|calculations|applyImage|trap/.test(cmd)) return { group: "Image", sub: "Measure and data" };
      return { group: "Image" };
    case "Type": return { group: "Text and shapes", sub: "More for text", ...(under ? { heading: said("", under) } : {}) };
    case "File":
      if (/^file\.automate\.(cropAndStraightenPhotos|fitImage|photomerge|mergeToHdrPro)$/.test(cmd)) return { group: "Image", sub: "Straighten and join" };
      if (cmd === "file.automate.conditionalModeChange") return { group: "Image", sub: "Colour mode" };
      if (cmd === "file.fileInfo") return { group: "Image", sub: "Measure and data" };
      return /^file\.scripts\.(deleteAll|flattenAll)/.test(cmd) ? { group: "Layers", sub: "Tidy up" } : null;
    case "Other":
      if (cmd === "type.editText") return { group: "Text and shapes", heading: "Text" };
      return cmd === "edit.freeTransformCopy" ? { group: "Move and select", sub: "Turn and reshape" } : null;
    case "Filter": return under && !/^(Other|Plug-ins)/.test(under) ? { group: "Filter", sub: said("", under) } : { group: "Filter", ...(under ? { sub: "Other" } : {}) };
    case "Layer":
      switch (under) {
        case undefined: case "Delete": return { group: "Layers" };
        case "New": return { group: "Layers", sub: "New" };
        case "New Fill Layer": return { group: "Layers", sub: "New fill layer" };
        case "New Adjustment Layer": return { group: "Layers", sub: "New adjustment layer" };
        case "Layer Style": return { group: "Layers", sub: "Style" };
        case "Layer Mask": case "Vector Mask": return { group: "Layers", sub: "Mask", heading: under === "Layer Mask" ? "Layer mask" : "Vector mask" };
        case "Arrange": return { group: "Layers", sub: "Order" };
        case "Align": case "Distribute": return { group: "Layers", sub: "Line up", heading: under };
        case "Combine Shapes": return { group: "Text and shapes", sub: "Combine shapes" };
        case "Smart Objects": return { group: "Layers", sub: "Smart object", ...(section.split(" › ")[2] ? { heading: "Stack" } : {}) };
        case "Smart Filter": return { group: "Layers", sub: "Smart filter" };
        case "Rasterize": return { group: "Layers", sub: "Turn into pixels" };
        case "Video Layers": return { group: "Layers", sub: "Video layer" };
        case "Matting": return { group: "Layers", sub: "Clean the edge" };
        default: return { group: "Layers", sub: under };
      }
    case "View":
      if (under === "Show") return { group: "View", sub: "Show" };
      if (under === "Snap To") return { group: "View", sub: "Snap to" };
      if (under === "Pixel Aspect Ratio" || cmd === "view.pixelAspectRatioCorrection") return { group: "View", sub: "Pixel shape" };
      if (under === "Proof Setup" || /proofColors|gamutWarning|thirtyTwoBit/.test(cmd)) return { group: "View", sub: "Print colours" };
      if (/Guide|Slice|ruler|snap/i.test(cmd)) return { group: "View", sub: "Rulers and guides" };
      return { group: "View" };
    default: return null;
  }
}

/** The lists under a group, the ones reached for first at the top; the editor's own order for the rest (Filter's kinds). */
const ORDER = ["New", "New fill layer", "New adjustment layer", "Style", "Mask", "Order", "Line up", "Smart object", "Smart filter", "Turn into pixels", "Clean the edge",
  "Video layer", "Tidy up", "The selection", "Turn and reshape", "Cut, copy and paste", "Adjust", "Turn and flip", "Colour mode", "Straighten and join",
  "Measure and data", "Rulers and guides", "Show", "Snap to", "Print colours", "Pixel shape"];
const rank = (label: string) => { const i = ORDER.indexOf(label); return i < 0 ? ORDER.length : i; };

const SAID: Record<string, string> = {
  "t:Type": "Text", "t:VerticalType": "Text, downwards", "t:RectMarquee": "Rectangle", "t:EllipseMarquee": "Ellipse", "t:QuickSelection": "Quick selection",
  "t:ObjectSelection": "Object", "c:view.fitOnScreen": "Fit the picture", "c:view.actualPixels": "Actual size", "c:layer.delete": "Delete layer",
  "c:select.all": "Select everything", "c:select.allLayers": "Every layer", "c:select.subject": "The subject", "c:select.sky": "The sky",
  "c:select.colorRange": "By colour", "c:select.focusArea": "What is sharp", "c:select.editInQuickMaskMode": "Paint the selection", "c:edit.transform.again": "The same again",
  "c:image.crop": "Crop to the selection", "c:layer.quickExportAsPng": "This layer as a PNG", "c:layer.exportAs": "This layer as a file",
  "c:file.fileInfo": "About this picture", "c:file.automate.photomerge": "Join into a panorama", "c:file.automate.mergeToHdrPro": "Merge exposures (HDR)",
  "c:file.automate.cropAndStraightenPhotos": "Crop and straighten a scan", "c:file.automate.fitImage": "Fit within a size", "c:edit.freeTransformCopy": "Reshape a copy",
  "c:type.editText": "Edit the words", "c:layer.create": "New layer", "c:type.create": "New text layer", "c:shape.create": "New shape layer",
};
/** The editor's name for a thing, in the way the rest of Autora writes: one capital, and colour. */
export function said(id: string, label: string): string {
  return SAID[id] ?? label.replace(/(?<=[^A-Za-z])[A-Z](?=[a-z])/g, (c) => c.toLowerCase()).replace(/\bcolor/g, "colour").replace(/\bColor/g, "Colour").replace(/\b([Cc])enter/g, "$1entre").replace(/ — /g, ", ").replace(/\bgrayscale/gi, (g) => (g[0] === "G" ? "Greyscale" : "greyscale")).replace(/…$|\.\.\.$/, "");
}

/** The menu's groups, from everything the editor has now: only what can be used (S-M6). */
export function photoGroups(items: PhotoEntry[], sheet: string | null): PhotoGroup[] {
  const groups = new Map<GroupName, { rows: PhotoRow[]; subs: Map<string, PhotoRow[]> }>(PHOTO_GROUPS.map((g) => [g, { rows: [], subs: new Map<string, PhotoRow[]>() }]));
  for (const it of items) {
    const place = it.enabled ? placeOf(it.id, it.section) : null;
    if (!place) continue;
    const g = groups.get(place.group)!;
    const list = place.sub ? g.subs.get(place.sub) ?? [] : g.rows;
    const label = it.id === "s:layers" ? (sheet === it.id ? "Hide the layers" : "Show the layers") : said(it.id, it.label);
    // One entry per name: the editor files a few commands under two menus.
    if (!list.some((r) => r.label === label && r.heading === place.heading)) list.push({ id: it.id, label, ...(place.heading ? { heading: place.heading } : {}) });
    if (place.sub) g.subs.set(place.sub, list);
  }
  const together = (rows: PhotoRow[]) => {
    const order = [...new Set(rows.map((r) => r.heading ?? ""))];
    return [...rows].sort((a, b) => order.indexOf(a.heading ?? "") - order.indexOf(b.heading ?? ""));
  };
  return PHOTO_GROUPS.flatMap((label) => {
    const g = groups.get(label)!;
    return g.rows.length || g.subs.size ? [{ label, rows: together(g.rows), subs: [...g.subs].map(([name, rows]) => ({ label: name, rows: together(rows) })).sort((a, b) => rank(a.label) - rank(b.label)) }] : [];
  });
}
