import { useEffect, useRef, useState } from "react";
import { IconFile, IconImage, IconSlides } from "./Icons";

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

/** A frame of a video, by the browser itself: only the start of the file is fetched, and only once the card is in view. */
function ClipFrame({ a, onFail }: { a: Artifact; onFail: () => void }) {
  const box = useRef<HTMLVideoElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!box.current || seen) return;
    const look = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) setSeen(true); }, { rootMargin: "200px" });
    look.observe(box.current);
    return () => look.disconnect();
  }, [seen]);
  // Half a second in: the first picture of a clip is often black.
  return <video ref={box} className="art-shot" src={seen ? `/api/artifacts/${a.id}#t=0.5` : undefined} preload="metadata" muted playsInline tabIndex={-1} aria-hidden="true" onError={onFail} />;
}

/** Files whose first lines can be read out: the ones with no picture of
    their own, so the card can show what is inside them instead. */
const canReadText = (a: Artifact) =>
  a.mime === DOCX || a.mime === PPTX || a.mime.startsWith("text/")
  || /^(application\/(json|xml|x-yaml|javascript))/.test(a.mime);

const iconFor = (tone: string, size = 22) =>
  tone === "image" ? <IconImage size={size} /> : tone === "slide" ? <IconSlides size={size} /> : <IconFile size={size} />;

/** How many lines of a document the card shows. */
const PAPER_LINES = 5;
const PAPER_CHARS = 46;

/**
 * The picture on an artifact's card. A picture or a PDF gets its own first
 * page, drawn by the server and kept; a video shows a frame of itself; a
 * document gets its first lines as text on a page; anything else gets a tile that names its kind and colours it, so
 * a wall of files can be read at a glance instead of five identical PDFs.
 *
 * Nothing here waits for the page: a card that has no picture yet is simply
 * the tile, which the drawing replaces when it arrives, and one that can never
 * be drawn stays that way without asking again.
 */
export function ArtThumb({ a, badge }: { a: Artifact; badge?: boolean }) {
  const [picture, setPicture] = useState(() => canPicture(a));
  const [lines, setLines] = useState<string[] | null>(null);
  const [asked, setAsked] = useState(false);
  const tone = toneOf(a);

  // A card showing a different file reuses this component: start it clean.
  useEffect(() => {
    setPicture(canPicture(a));
    setLines(null);
    setAsked(false);
  }, [a]);

  useEffect(() => {
    if (picture || asked || !canReadText(a)) return;
    let live = true;
    setAsked(true);
    fetch(`/api/artifacts/${a.id}/preview`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { lines?: string[] } | null) => { if (live && d?.lines?.length) setLines(d.lines); })
      .catch(() => undefined);
    return () => { live = false; };
  }, [a, picture, asked]);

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

  if (lines?.length) {
    return (
      <span className={`art-paper is-${tone}`}>
        <span className="art-paper-tag">{kindOf(a)}</span>
        <span className="art-paper-text">
          {lines.slice(0, PAPER_LINES).map((line, i) => (
            <i key={i}>{line.length > PAPER_CHARS ? `${line.slice(0, PAPER_CHARS - 1)}…` : line}</i>
          ))}
        </span>
      </span>
    );
  }

  return (
    <span className={`art-tile is-${tone}`} aria-hidden="true">
      {iconFor(tone)}
      <b>{kindOf(a)}</b>
    </span>
  );
}
