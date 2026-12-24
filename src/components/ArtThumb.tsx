import { useEffect, useRef, useState } from "react";
import { IconFile, IconImage, IconSlides } from "./Icons";
import { readJson } from "../lib/poll";

/** A file of the workspace, as the artifacts API describes it. */
export type Artifact = {
  id: string;
  origin: "agent" | "user";
  name: string;
  mime: string;
  size: number;
  ts: number;
  session?: string;
  /** The folder it was moved to by hand; absent, it is in its chat's. */
  folder?: string;
  note?: string;
};

const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const PPTX = "application/vnd.openxmlformats-officedocument.presentationml.presentation";
const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** A word for what the file is: its own extension where it says something. */
function kindOf(a: Artifact): string {
  const ext = a.name.includes(".") ? a.name.split(".").pop()!.toUpperCase() : "";
  if (ext && ext.length <= 5) return ext;
  return a.mime.split("/")[1]?.toUpperCase().slice(0, 5) || "FILE";
}

/** What sort of thing it is, for the colour of its tile. */
function toneOf(a: Artifact): string {
  if (a.mime === "application/pdf") return "pdf";
  if (a.mime.startsWith("image/")) return "image";
  if (a.mime === DOCX || a.mime === "application/msword" || a.mime.startsWith("text/")) return "doc";
  if (a.mime === XLSX || a.mime.includes("spreadsheet") || a.mime === "text/csv") return "sheet";
  if (a.mime === PPTX || a.mime.includes("presentation")) return "slide";
  if (/zip|tar|gzip|7z/.test(a.mime)) return "zip";
  return "file";
}

/** Files the card shows a picture of: their own first page, their pixels, or a frame of them. */
const canPicture = (a: Artifact) =>
  a.mime.startsWith("image/") || a.mime === "application/pdf" || a.mime.startsWith("video/");

/** Whether a card has been in view, or nearly: nothing is asked of the server for one that has not. */
function useSeen<T extends Element>() {
  const box = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!box.current || seen) return;
    const look = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) setSeen(true); }, { rootMargin: "200px" });
    look.observe(box.current);
    return () => look.disconnect();
  }, [seen]);
  return { box, seen };
}

/** A frame of a video, by the browser itself: only the start of the file is fetched. */
function ClipFrame({ a, onFail }: { a: Artifact; onFail: () => void }) {
  const { box, seen } = useSeen<HTMLVideoElement>();
  // Half a second in: the first picture of a clip is often black.
  return <video ref={box} className="art-shot" src={seen ? `/api/artifacts/${a.id}#t=0.5` : undefined} preload="metadata" muted playsInline tabIndex={-1} aria-hidden="true" onError={onFail} />;
}

/** Files whose first lines can be read out: the ones with no picture of
    their own, so the card can show what is inside them instead. */
const canReadText = (a: Artifact) =>
  a.mime === DOCX || a.mime === PPTX || a.mime === XLSX || a.mime.startsWith("text/")
  || /^(application\/(json|xml|x-yaml|javascript))/.test(a.mime);

const iconFor = (tone: string, size = 22) =>
  tone === "image" ? <IconImage size={size} /> : tone === "slide" ? <IconSlides size={size} /> : <IconFile size={size} />;

/** How many lines of a document the card shows. */
const PAPER_LINES = 5;
const PAPER_CHARS = 46;

/**
 * The picture on an artifact's card. A picture or a PDF gets its own first
 * page, drawn by the server and kept; a video shows a frame of itself; a
 * document gets its first lines as text on a page, a sheet its first cells; anything else gets a tile that names its kind and colours it, so
 * a wall of files can be read at a glance instead of five identical PDFs.
 *
 * Nothing here waits for the page: a card that has no picture yet is simply
 * the tile, which the drawing replaces when it arrives, and one that can never
 * be drawn stays that way without asking again.
 */
export function ArtThumb({ a, badge }: { a: Artifact; badge?: boolean }) {
  const [picture, setPicture] = useState(() => canPicture(a));
  const [inside, setInside] = useState<{ lines: string[]; rows?: string[][] } | null>(null);
  const { box, seen } = useSeen<HTMLSpanElement>();
  const tone = toneOf(a);

  // A card showing a different file reuses this component: start it clean.
  useEffect(() => {
    setPicture(canPicture(a));
    setInside(null);
  }, [a]);

  useEffect(() => {
    if (picture || !seen || !canReadText(a)) return;
    let live = true;
    readJson<{ lines: string[]; rows?: string[][] }>(`/api/artifacts/${a.id}/preview`)
      .then((d) => { if (live && (d.lines.length || d.rows?.length)) setInside(d); }, () => undefined);
    return () => { live = false; };
  }, [a, picture, seen]);

  if (picture) {
    return (
      <>
        {a.mime.startsWith("video/") ? <ClipFrame a={a} onFail={() => setPicture(false)} /> : (
          <img
            className="art-shot"
            src={`/api/artifacts/${a.id}/thumb`}
            alt=""
            loading="lazy"
            decoding="async"
            onError={() => setPicture(false)}
          />
        )}
        {/* A white page of a white PDF tells you nothing: the corner says what the file is. The tile says it itself. */}
        {badge && <span className="art-badge">{kindOf(a)}</span>}
      </>
    );
  }

  if (inside?.rows?.length) {
    return (
      <span className={`art-cells is-${tone}`} aria-hidden="true">
        <span className="art-paper-tag">{kindOf(a)}</span>
        {inside.rows.map((row, r) => <span key={r}>{row.map((cell, c) => <i key={c}>{cell}</i>)}</span>)}
      </span>
    );
  }

  if (inside) {
    return (
      <span className={`art-paper is-${tone}`}>
        <span className="art-paper-tag">{kindOf(a)}</span>
        <span className="art-paper-text">
          {inside.lines.slice(0, PAPER_LINES).map((line, i) => (
            <i key={i}>{line.length > PAPER_CHARS ? `${line.slice(0, PAPER_CHARS - 1)}…` : line}</i>
          ))}
        </span>
      </span>
    );
  }

  return (
    <span ref={box} className={`art-tile is-${tone}`} aria-hidden="true">
      {iconFor(tone)}
      <b>{kindOf(a)}</b>
    </span>
  );
}
