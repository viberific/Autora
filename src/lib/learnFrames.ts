import type { LessonTarget } from "./learn";
import { findTarget } from "./learnTarget";

/**
 * A lesson's control that is inside an editor's frame (docs/LEARN.md). An editor on Autora's own origin (3D, Games, Images) is
 * searched like the page. One that is closed off (Pages, Sheets, Slides, PDF, Video) is asked where its control is and says
 * when the person has used it (src/frames/learn.ts); until it answers there is nothing to ring.
 */
interface FrameSpot { left: number; top: number; width: number; height: number }
interface FrameFound { box: FrameSpot; frame: HTMLIFrameElement; el?: HTMLElement }

/** Where a box in the frame's own pixels is on the page: a piece on the canvas is drawn at the canvas's zoom. */
function onPage(frame: HTMLIFrameElement, r: FrameSpot): FrameSpot | null {
  const f = frame.getBoundingClientRect(), zoom = f.width / (frame.offsetWidth || 1);
  const left = f.left + (frame.clientLeft + r.left) * zoom, top = f.top + (frame.clientTop + r.top) * zoom;
  // Out of the frame's sight is not on screen.
  if (left + r.width * zoom <= f.left || top + r.height * zoom <= f.top || left >= f.right || top >= f.bottom) return null;
  return { left, top, width: r.width * zoom, height: r.height * zoom };
}

/** The editors on screen, the one being worked in first, then the largest. */
function frames(): HTMLIFrameElement[] {
  const size = (f: HTMLIFrameElement) => { const r = f.getBoundingClientRect(); return f === document.activeElement ? Infinity : r.width * r.height; };
  return [...document.querySelectorAll("iframe")].filter((f) => {
    const r = f.getBoundingClientRect();
    return EDITOR.test(f.getAttribute("src") ?? "") && r.width > 40 && r.height > 40 && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight && getComputedStyle(f).visibility !== "hidden";
  }).sort((a, b) => size(b) - size(a));
}
/** Autora's own editors: nothing else in a frame (a page the agent made, a widget) is looked into or asked. */
const EDITOR = /^\/(spectra-editor|office-app|opencut-editor|autora-3d|gdevelop-editor|autora-photo)\//;

export class FrameFinder {
  private id = 0;
  private answers = new Map<HTMLIFrameElement, FrameSpot>();
  private heard: (e: MessageEvent) => void;

  constructor(private target: LessonTarget, private onUsed: () => void) {
    this.id = Math.floor(Math.random() * 1e9);
    this.heard = (e) => {
      const m = e.data as { type?: unknown; id?: unknown; box?: FrameSpot | null } | null;
      if (!m || typeof m !== "object" || m.id !== this.id) return;
      const frame = frames().find((f) => f.contentWindow === e.source);
      if (!frame) return;
      if (m.type === "autora:learn-used") this.onUsed();
      if (m.type !== "autora:learn-at") return;
      const b = m.box;
      if (b && [b.left, b.top, b.width, b.height].every((n) => typeof n === "number" && Number.isFinite(n))) this.answers.set(frame, b);
      else this.answers.delete(frame);
    };
    window.addEventListener("message", this.heard);
  }

  /** The control now, in the first editor that has it. Asks the closed-off ones again: their answer is there at the next look. */
  look(): FrameFound | null {
    let found: FrameFound | null = null;
    for (const frame of frames()) {
      let doc: Document | null = null;
      try { doc = frame.contentDocument; } catch { doc = null; }
      if (doc) {
        if (found) continue;
        const el = findTarget(this.target, doc), box = el && onPage(frame, el.getBoundingClientRect());
        if (el && box) found = { box, frame, el };
      } else {
        frame.contentWindow?.postMessage({ type: "autora:learn-find", id: this.id, target: { label: this.target.label, text: this.target.text, selector: this.target.selector } }, "*");
        const answer = this.answers.get(frame), box = answer && onPage(frame, answer);
        if (!found && box) found = { box, frame };
      }
    }
    return found;
  }

  stop(): void { window.removeEventListener("message", this.heard); }
}
