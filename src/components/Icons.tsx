/**
 * Inline SVG icons.
 *
 * Kept inline rather than as an icon package: this needs about fifty glyphs,
 * and a dependency would ship several thousand. They share one grid (24px
 * viewBox, 1.75 stroke, round caps) so they sit together without looking
 * collected from different sets -- which is also the rule for adding one:
 * take the glyph from a stroke set on that same 24px grid and round-join
 * family (Lucide is the closest match; IconMask below came from it) instead
 * of inventing the geometry, so nothing lands beside the others looking odd.
 */
type Props = { className?: string; size?: number };

const base = (size: number) => ({
  width: size,
  height: size,
  // The size in Settings -> Appearance scales every icon: a CSS length beats
  // the width/height attributes, so this needs nothing at the call sites.
  style: {
    width: `calc(${size}px * var(--is, 1))`,
    height: `calc(${size}px * var(--is, 1))`,
  },
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.75,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
});

/** Every glyph carries the shared .ic class: styles.css gives that one class
 * the etched-into-stone treatment, so the whole set stays consistent and a
 * call site keeps passing its own class beside it. The filled vendor marks
 * ask for the solid variant, which tunes the emboss for a filled shape. */
const ic = (c?: string, extra?: string) => ["ic", extra, c].filter(Boolean).join(" ");

export const IconTerminal = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="m5 8 3.5 3.5L5 15" />
    <path d="M12.5 15.5H19" />
  </svg>
);

export const IconGlobe = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M3.5 12h17M12 3.5a15 15 0 0 1 0 17a15 15 0 0 1 0-17" />
  </svg>
);

export const IconImage = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
    <circle cx="8.75" cy="9.75" r="1.5" />
    <path d="m4 17 4.5-4.5a1.8 1.8 0 0 1 2.5 0L15 16.5m-1.5-1.5 1.75-1.75a1.8 1.8 0 0 1 2.5 0L20 15" />
  </svg>
);

export const IconFile = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M13.5 3.5H7a1.5 1.5 0 0 0-1.5 1.5v14A1.5 1.5 0 0 0 7 20.5h10a1.5 1.5 0 0 0 1.5-1.5V8.5z" />
    <path d="M13.5 3.5v5h5" />
  </svg>
);

export const IconUser = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <circle cx="12" cy="8" r="3.75" />
    <path d="M5 20a7 7 0 0 1 14 0" />
  </svg>
);

/** The brand mark, as a glyph: the same triangle the logo is, on the icon grid.
 *
 * One vertex up on a radius of 8.5 puts it at the weight of the ring and the
 * globe beside it; the round line joins round the corners for free. */
export const IconMark = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M12 3.5 19.36 16.25 4.64 16.25Z" />
  </svg>
);

export const IconCheck = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="m5 12.5 4.5 4.5L19 7" />
  </svg>
);

export const IconX = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />
  </svg>
);

export const IconAlert = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M12 4.5 2.8 20h18.4z" />
    <path d="M12 10v4M12 17.2v.1" />
  </svg>
);

export const IconShield = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M12 3.2 5 6v6c0 4.3 2.9 7.4 7 8.8 4.1-1.4 7-4.5 7-8.8V6z" />
  </svg>
);

export const IconArrow = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);

export const IconStop = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <rect x="6.5" y="6.5" width="11" height="11" rx="2" />
  </svg>
);

export const IconPlay = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M8 5.5v13l11-6.5z" />
  </svg>
);

/** A film frame with a play mark: Autora Video. */
export const IconVideo = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <rect x="3.5" y="5.5" width="17" height="13" rx="2.5" />
    <path d="M10.5 9.5v5l4-2.5z" />
  </svg>
);

/** A minus. */
export const IconMinus = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M6.5 12h11" />
  </svg>
);

export const IconPlus = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M12 5.5v13M5.5 12h13" />
  </svg>
);

/**
 * The incognito glyph is taken from Lucide (`hat-glasses`, ISC), not drawn here.
 * The in-house mask had a brim 18.4 wide over a body only 12 tall, so at the
 * 12-15px this is actually used at it read as a squashed bar. Lucide shares this
 * file s grid and finish (24px viewBox, round caps and joins) and tags this one
 * "incognito / private browsing", so it sits with the rest of the set.
 */
export const IconMask = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M14 18a2 2 0 0 0-4 0" />
    <path d="m19 11-2.11-6.657a2 2 0 0 0-2.752-1.148l-1.276.61A2 2 0 0 1 12 4H8.5a2 2 0 0 0-1.925 1.456L5 11" />
    <path d="M2 11h20" />
    <circle cx="17" cy="18" r="3" />
    <circle cx="7" cy="18" r="3" />
  </svg>
);

export const IconChevron = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="m9 5.5 6.5 6.5L9 18.5" />
  </svg>
);

export const IconClock = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7v5.2l3.2 2" />
  </svg>
);

export const IconMessage = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M20 4.5H4A1.5 1.5 0 0 0 2.5 6v9A1.5 1.5 0 0 0 4 16.5h2V20l4-3.5h10a1.5 1.5 0 0 0 1.5-1.5V6A1.5 1.5 0 0 0 20 4.5z" />
  </svg>
);

export const IconSun = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2.5v2.2M12 19.3v2.2M4.2 4.2l1.6 1.6M18.2 18.2l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.2 19.8l1.6-1.6M18.2 5.8l1.6-1.6" />
  </svg>
);

export const IconMoon = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5a8.5 8.5 0 1 0 10.7 10.7Z" />
  </svg>
);

export const IconMonitor = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <rect x="2.5" y="3.5" width="19" height="13" rx="1.5" />
    <path d="M8.5 20.5h7M12 16.5v4" />
  </svg>
);

/** Auto mode: the letter A ringed by two arrows turning round it. */
export const IconAuto = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M4.47 6.72A9.2 9.2 0 0 1 19.53 6.72" />
    <path d="m17.53 5.79 2-.93-.19-2.19" />
    <path d="M19.53 17.28A9.2 9.2 0 0 1 4.47 17.28" />
    <path d="m6.47 18.21-2-.93.19 2.19" />
    <path d="M8.8 16.4 12 7.4l3.2 9" />
    <path d="M9.8 13.6h4.4" />
  </svg>
);

export const IconArrowDown = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M12 5v14" />
    <path d="m6 13 6 6 6-6" />
  </svg>
);

export const IconBrain = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <circle cx="7" cy="8" r="3" />
    <circle cx="17" cy="8" r="3" />
    <circle cx="12" cy="16.5" r="3" />
    <path d="M9.6 9.9 10.9 14M14.4 9.9 13.1 14M10 8h4" />
  </svg>
);

/** A skill: a page of instructions with a spark on it -- a way of doing something, kept to be used again. */
export const IconSkill = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M6 3.5h8l4 4V20a.5.5 0 0 1-.5.5h-11A.5.5 0 0 1 6 20z" />
    <path d="M14 3.5V7.5h4" />
    <path d="m12.6 10-2.6 4h3l-1.2 3.6" />
  </svg>
);

export const IconRepeat = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M4 9a5 5 0 0 1 5-5h9" />
    <path d="m15 1.5 3 2.5-3 2.5" />
    <path d="M20 15a5 5 0 0 1-5 5H6" />
    <path d="m9 17.5-3 2.5 3 2.5" />
  </svg>
);

/** A wrench: what the thread wears while it is doing something. The mark is
    the agent's signature, not a progress spinner, so the busy line gets a
    glyph of its own and the only mark in a conversation is the one beside the
    words. */
export const IconWrench = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M15.4 3.3a4.7 4.7 0 0 0-4.1 7.9l-.6.6-5.9 5.9a1.95 1.95 0 0 0 2.8 2.8l5.9-5.9.6-.6a4.7 4.7 0 0 0 5.9-6.7l-2.6 2.6-2.6-.6-.6-2.6z" />
  </svg>
);

export const IconGear = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <circle cx="12" cy="12" r="3.2" />
    <path d="M12 2.8v2.4M12 18.8v2.4M4.5 4.5l1.7 1.7M17.8 17.8l1.7 1.7M2.8 12h2.4M18.8 12h2.4M4.5 19.5l1.7-1.7M17.8 6.2l1.7-1.7" />
  </svg>
);

export const IconTrash = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M4 7h16" />
    <path d="M9 7V5h6v2" />
    <path d="M6.5 7 7.5 20h9L17.5 7" />
    <path d="M10.5 11v5M13.5 11v5" />
  </svg>
);

/** A paperclip: attach a file from this device. */
export const IconPaperclip = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M20 11.5 12.6 19a4.6 4.6 0 0 1-6.5-6.5l7.6-7.6a3.1 3.1 0 0 1 4.4 4.4l-7.6 7.6a1.6 1.6 0 0 1-2.2-2.2l6.9-6.9" />
  </svg>
);

/** A camera: take a photo here and attach it. */
export const IconCamera = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M3.5 8.5A1.5 1.5 0 0 1 5 7h2.2l1.2-2h7.2l1.2 2H19a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5z" />
    <circle cx="12" cy="13" r="3.4" />
  </svg>
);

export const IconMic = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <rect x="9" y="2.75" width="6" height="11" rx="3" />
    <path d="M5.5 11a6.5 6.5 0 0 0 13 0" />
    <path d="M12 17.5v3.75" />
  </svg>
);

export const IconSpeaker = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)} aria-hidden="true">
    <path d="M11 5 6 9H2v6h4l5 4V5Z" />
    <path d="M15.5 8.5a5 5 0 0 1 0 7" />
    <path d="M19 4.9a10 10 0 0 1 0 14.2" />
  </svg>
);

/** A thumb, for the two buttons under a finished reply. */
export const IconThumbUp = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)} aria-hidden="true">
    <path d="M7 21V10l4.2-7a2 2 0 0 1 3.6 1.3V9h4.1a2 2 0 0 1 2 2.4l-1.5 7A2 2 0 0 1 17.4 20H7Z" />
    <path d="M7 10H4a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h3" />
  </svg>
);

export const IconThumbDown = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)} aria-hidden="true">
    <path d="M17 3v11l-4.2 7a2 2 0 0 1-3.6-1.3V15H5.1a2 2 0 0 1-2-2.4l1.5-7A2 2 0 0 1 6.6 4H17Z" />
    <path d="M17 14h3a1 1 0 0 0 1-1V4a1 1 0 0 0-1-1h-3" />
  </svg>
);

/** A face for the reaction button: a circle, two eyes and a smile, on the same 24px grid as the rest (Lucide's smile). */
export const IconSmile = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)} aria-hidden="true">
    <circle cx="12" cy="12" r="9.25" />
    <path d="M8.4 14.2a4.2 4.2 0 0 0 7.2 0" />
    <path d="M9 9.6h.01" />
    <path d="M15 9.6h.01" />
  </svg>
);

/** The same speaker with its sound taken out: what the button turns into
    while it is reading, so a press that means "stop" says so. */
export const IconSpeakerOff = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)} aria-hidden="true">
    <path d="M11 5 6 9H2v6h4l5 4V5Z" />
    <path d="m16 9 6 6" />
    <path d="m22 9-6 6" />
  </svg>
);

/** Money, for the billing card: a coin rather than a dollar sign, because the
    page is also read where the bill is not in dollars. */
export const IconCoin = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <circle cx="12" cy="12" r="8.4" />
    <path d="M14.4 9.3a3 3 0 0 0-2.4-1.1c-1.4 0-2.4.8-2.4 1.9 0 2.5 4.8 1.3 4.8 3.8 0 1.1-1 1.9-2.4 1.9a3 3 0 0 1-2.4-1.1" />
    <path d="M12 6.6v1.6M12 15.8v1.6" />
  </svg>
);

export const IconKey = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="m21 2-2 2m-1.5 1.5L14 9l-1.5-1.5-3 3L8 9l-1.5 1.5" />
    <circle cx="7.5" cy="15.5" r="4.5" />
  </svg>
);

export const IconLock = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <rect x="5" y="11" width="14" height="10" rx="2" />
    <path d="M8 11V7a4 4 0 0 1 8 0v4" />
  </svg>
);

export const IconEye = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);

export const IconEyeOff = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" />
    <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />
    <path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61" />
    <line x1="2" x2="22" y1="2" y2="22" />
  </svg>
);

export const IconCopy = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <rect width="13" height="13" x="8" y="8" rx="2" ry="2" />
    <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
  </svg>
);

export const IconCopyPlus = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M15 12v6M12 15h6" />
    <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
    <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
  </svg>
);

export const IconHeadphones = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3" />
  </svg>
);

export const IconLink = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
    <path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
  </svg>
);

export const IconPin = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M9 4h6l-1 6 3.5 3.5V15h-11v-1.5L10 10z" />
    <path d="M12 15v5" />
  </svg>
);

export const IconSearch = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <circle cx="11" cy="11" r="7" />
    <path d="m21 21-4.3-4.3" />
  </svg>
);

export const IconBot = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <rect x="3" y="11" width="18" height="10" rx="2" />
    <circle cx="12" cy="5" r="2" />
    <path d="M12 7v4" />
    <line x1="8" y1="16" x2="8.01" y2="16" strokeWidth={2} />
    <line x1="16" y1="16" x2="16.01" y2="16" strokeWidth={2} />
  </svg>
);

export const IconMousePointer = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="m3 3 7.07 16.97 2.51-7.39 7.39-2.51L3 3z" />
    <path d="m13 13 6 6" />
  </svg>
);

export const IconArrowLeft = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="m12 19-7-7 7-7" />
    <path d="M19 12H5" />
  </svg>
);

export const IconTable = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <path d="M3 10h18M3 15h18M9 4v16" />
  </svg>
);

export const IconSlides = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <rect x="3" y="4" width="18" height="12" rx="2" />
    <path d="M12 16v4M8 20h8M7 9h6M7 12h10" />
  </svg>
);

export const IconStar = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    {/* The star's ink spans y 3 to 19.9, so its middle is a little above the box's: shifted down to sit in the middle of a button. */}
    <path transform="translate(0 .55)" d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" />
  </svg>
);

export const IconArrowRight = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="m12 5 7 7-7 7" />
    <path d="M5 12h14" />
  </svg>
);

export const IconRotateCcw = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
    <path d="M3 3v5h5" />
  </svg>
);


export const IconMaximize = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M14.5 4.5h5v5M9.5 19.5h-5v-5M19.5 4.5l-6 6M4.5 19.5l6-6" />
  </svg>
);

export const IconTidy = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <rect x="4" y="4" width="7" height="7" rx="1.2" /><rect x="13" y="4" width="7" height="7" rx="1.2" /><rect x="4" y="13" width="7" height="7" rx="1.2" /><rect x="13" y="13" width="7" height="7" rx="1.2" />
  </svg>
);

/** Lucide's "fullscreen": the work, in a frame round all of it. */
export const IconFrame = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2" />
    <rect width="10" height="8" x="7" y="8" rx="1" />
  </svg>
);

export const IconMinimize = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M19.5 9.5h-5v-5M4.5 14.5h5v5M14.5 9.5l6-6M9.5 14.5l-6 6" />
  </svg>
);

export const IconArrowUp = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M12 19V5M6 11l6-6 6 6" />
  </svg>
);

export const IconSliders = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M4.5 7h9M17.5 7h2M4.5 17h3M11.5 17h8" />
    <circle cx="15.5" cy="7" r="2" />
    <circle cx="9.5" cy="17" r="2" />
  </svg>
);

export const IconList = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M9 6.5h10.5M9 12h10.5M9 17.5h10.5" />
    <circle cx="5" cy="6.5" r="0.9" fill="currentColor" />
    <circle cx="5" cy="12" r="0.9" fill="currentColor" />
    <circle cx="5" cy="17.5" r="0.9" fill="currentColor" />
  </svg>
);

export const IconChart = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M4 20h16" />
    <path d="M7 16.5v-5M12 16.5v-9M17 16.5v-3" />
  </svg>
);

export const IconZap = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M13 3.5 5.5 13.5h6l-1 7 7.5-10h-6z" />
  </svg>
);

export const IconScissors = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <circle cx="6" cy="6" r="3" />
    <circle cx="6" cy="18" r="3" />
    <path d="M20 4 8.12 15.88M14.47 14.48 20 20M8.12 8.12 12 12" />
  </svg>
);

/** Lucide's arrow-left-to-line and arrow-right-to-line: everything before, or after, this moment goes. */
export const IconCutLeft = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M3 19V5m10 1-6 6 6 6M7 12h14" />
  </svg>
);
export const IconCutRight = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M17 12H3m8 6 6-6-6-6m10-1v14" />
  </svg>
);

/** Lucide's chart-gantt: a timeline. */
export const IconTimeline = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M3 3v16a2 2 0 0 0 2 2h16M10 6h8M8 11h7M12 16h6" />
  </svg>
);

/** Lucide's shapes: things to draw. */
export const IconShapes = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M8.3 10a.7.7 0 0 1-.626-1.079L11.4 3a.7.7 0 0 1 1.198-.043L16.3 8.9a.7.7 0 0 1-.572 1.1Z" />
    <rect x="3" y="14" width="7" height="7" rx="1" /><circle cx="17.5" cy="17.5" r="3.5" />
  </svg>
);

/** Lucide's type: words, a title. */
export const IconTitle = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M12 4v16M4 7V5a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v2M9 20h6" />
  </svg>
);

export const IconGrid = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
    <rect x="13.5" y="3.5" width="7" height="7" rx="1.5" />
    <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
    <rect x="13.5" y="13.5" width="7" height="7" rx="1.5" />
  </svg>
);

export const IconMetronome = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M8 21h8l-1.6-15h-4.8z" />
    <path d="m12 16 4-9" />
    <path d="M9.4 11.5h5.2" />
  </svg>
);

export const IconPlug = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M9 3.5v4M15 3.5v4" />
    <path d="M6.5 7.5h11v3a5.5 5.5 0 0 1-11 0z" />
    <path d="M12 16v4.5" />
  </svg>
);

export const IconServer = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <rect x="4" y="4" width="16" height="7" rx="1.5" />
    <rect x="4" y="13" width="16" height="7" rx="1.5" />
    <path d="M7.5 7.5h.01M7.5 16.5h.01" />
  </svg>
);

export const IconPalette = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M12 3.5a8.5 8.5 0 0 0 0 17c1.2 0 1.8-.8 1.8-1.7 0-1.2-1-1.6-1-2.6 0-1 .8-1.7 1.8-1.7h2.1a3.8 3.8 0 0 0 3.8-3.8C20.5 7 16.7 3.5 12 3.5z" />
    <circle cx="7.8" cy="11" r="1" fill="currentColor" />
    <circle cx="10.5" cy="7.3" r="1" fill="currentColor" />
    <circle cx="15" cy="7.5" r="1" fill="currentColor" />
  </svg>
);

export const IconMenu = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M4 7h16M4 12h16M4 17h16" />
  </svg>
);

export const IconDownload = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M12 4v11M7 10.5l5 5 5-5M5 19.5h14" />
  </svg>
);

export const IconSave = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6" />
  </svg>
);

export const IconEdit = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M14.5 5.5l4 4L9 19H5v-4z" />
  </svg>
);

export const IconFolder = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M3.5 7A1.5 1.5 0 0 1 5 5.5h4l2 2.25h8A1.5 1.5 0 0 1 20.5 9.25V17A1.5 1.5 0 0 1 19 18.5H5A1.5 1.5 0 0 1 3.5 17z" />
  </svg>
);

export const IconUpload = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M12 15.5V4.5M7 9l5-5 5 5M5 19.5h14" />
  </svg>
);

export const IconNotebook = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M2 6h4M2 10h4M2 14h4M2 18h4" />
    <rect x="4" y="2" width="16" height="20" rx="2" />
    <path d="M16 2v20" />
  </svg>
);

export const IconOrg = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <rect x="9" y="2" width="6" height="5" rx="1" />
    <rect x="2" y="17" width="6" height="5" rx="1" />
    <rect x="16" y="17" width="6" height="5" rx="1" />
    <path d="M12 7v5M5 17v-5h14v5" />
  </svg>
);

export const IconThreads = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h1v3l3-3" />
    <path d="M10 10a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2h-1v3l-3-3h-3a2 2 0 0 1-2-2z" />
  </svg>
);

export const IconCode = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="m16 18 6-6-6-6M8 6l-6 6 6 6" />
  </svg>
);

export const IconSparkle = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M12 3.5l1.9 5.1a2 2 0 0 0 1.2 1.2l5.1 1.9-5.1 1.9a2 2 0 0 0-1.2 1.2L12 20.5l-1.9-5.1a2 2 0 0 0-1.2-1.2L3.8 12.3l5.1-1.9a2 2 0 0 0 1.2-1.2z" />
  </svg>
);

/** A cube (Lucide's "box"): Autora 3D. */
export const IconCube = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
    <path d="m3.3 7 8.7 5 8.7-5" />
    <path d="M12 22V12" />
  </svg>
);

/** A phone handset (Lucide's "smartphone"): the phone window. */
export const IconPhone = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <rect width="14" height="20" x="5" y="2" rx="2" ry="2" />
    <path d="M12 18h.01" />
  </svg>
);
/** A game controller (Lucide's "gamepad-2"): Autora Games. */
export const IconGame = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <line x1="6" x2="10" y1="11" y2="11" />
    <line x1="8" x2="8" y1="9" y2="13" />
    <line x1="15" x2="15.01" y1="12" y2="12" />
    <line x1="18" x2="18.01" y1="10" y2="10" />
    <path d="M17.32 5H6.68a4 4 0 0 0-3.978 3.59c-.006.052-.01.101-.017.152C2.604 9.416 2 14.456 2 16a3 3 0 0 0 3 3c1 0 1.5-.5 2-1l1.414-1.414A2 2 0 0 1 9.828 16h4.344a2 2 0 0 1 1.414.586L17 18c.5.5 1 1 2 1a3 3 0 0 0 3-3c0-1.545-.604-6.584-.685-7.258-.007-.05-.011-.1-.017-.151A4 4 0 0 0 17.32 5z" />
  </svg>
);

export const IconMusic = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M9 18V5l11-2v13" />
    <circle cx="6.5" cy="18" r="2.5" />
    <circle cx="17.5" cy="16" r="2.5" />
  </svg>
);

export const IconMoreH = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <circle cx="5.5" cy="12" r="1.2" />
    <circle cx="12" cy="12" r="1.2" />
    <circle cx="18.5" cy="12" r="1.2" />
  </svg>
);

export const IconPause = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M8 5v14M16 5v14" />
  </svg>
);

export const IconSkipBack = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M6 5v14" />
    <path d="M19 5.5v13L9 12z" />
  </svg>
);

export const IconRotateCw = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
    <path d="M21 3v5h-5" />
  </svg>
);

export const IconHand = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M18 11V6a2 2 0 0 0-4 0M14 10V4a2 2 0 0 0-4 0v2M10 10.5V6a2 2 0 0 0-4 0v8M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-6-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15" />
  </svg>
);

/* --------------------------------------------------------------- vendors -- */

/**
 * The two vendors a job can be handed to, drawn on the same 24px grid as
 * everything else but filled rather than stroked: they are marks, not icons,
 * and at 13-16px a stroke set reads as a smudge. Each is the vendor's own
 * figure -- Claude's slanted burst, Gemini's four-point star -- drawn here
 * rather than shipped as artwork, so nothing is copied into the bundle.
 */
const MarkClaude = ({ size = 14, className }: Props) => (
  <svg {...base(size)} className={ic(className, "ic-solid")} fill="currentColor" stroke="none" aria-hidden="true">
    <path d="M12 2.6 13.15 9.1 18.4 5.6 15.1 10.9 21.4 12 15.1 13.1 18.4 18.4 13.15 14.9 12 21.4 10.85 14.9 5.6 18.4 8.9 13.1 2.6 12 8.9 10.9 5.6 5.6 10.85 9.1Z" />
  </svg>
);

const MarkGemini = ({ size = 14, className }: Props) => (
  <svg {...base(size)} className={ic(className, "ic-solid")} fill="currentColor" stroke="none" aria-hidden="true">
    <path d="M12 2.2c.72 5.2 4.6 9.08 9.8 9.8-5.2.72-9.08 4.6-9.8 9.8-.72-5.2-4.6-9.08-9.8-9.8 5.2-.72 9.08-4.6 9.8-9.8Z" />
  </svg>
);

/** By vendor id, so a cell never has to know which mark is which. */
export function VendorMark({ vendor, size = 14, className }: Props & { vendor: string }) {
  return vendor === "gemini" ? <MarkGemini size={size} className={className} /> : <MarkClaude size={size} className={className} />;
}

/** Lucide's lightbulb: a step the model got wrong that the router noted, to learn from. */
export const IconBulb = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5" />
    <path d="M9 18h6" />
    <path d="M10 22h4" />
  </svg>
);

/* The menus' own glyphs (Lucide's crop, funnel, arrow-down-up, blend, layers, brush, eraser, square-dashed, align-start-vertical,
   align-start-horizontal, refresh-cw, app-window and info): one drawing for one meaning, so Crop is not a pair of scissors. */
export const IconCrop = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}><path d="M6 2v14a2 2 0 0 0 2 2h14" /><path d="M18 22V8a2 2 0 0 0-2-2H2" /></svg>
);

export const IconFilter = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}><path d="M10 20a1 1 0 0 0 .553.895l2 1A1 1 0 0 0 14 21v-7a2 2 0 0 1 .517-1.341L21.74 4.67A1 1 0 0 0 21 3H3a1 1 0 0 0-.742 1.67l7.225 7.989A2 2 0 0 1 10 14z" /></svg>
);

export const IconSort = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}><path d="m3 16 4 4 4-4" /><path d="M7 20V4" /><path d="m21 8-4-4-4 4" /><path d="M17 4v16" /></svg>
);

export const IconLooks = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}><circle cx="9" cy="9" r="7" /><circle cx="15" cy="15" r="7" /></svg>
);

/** A film's scenes. */
export const IconScenes = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M20.2 6 3 11l-.9-2.4c-.3-1.1.3-2.2 1.3-2.5l13.5-4c1.1-.3 2.2.3 2.5 1.3Z" /><path d="m6.2 5.3 3.1 3.9" /><path d="m12.4 3.4 3.1 4" />
    <path d="M3 11h18v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
  </svg>
);

export const IconLayers = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z" />
    <path d="M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12" />
    <path d="M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17" />
  </svg>
);

export const IconBrush = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="m11 10 3 3" /><path d="M6.5 21A3.5 3.5 0 1 0 3 17.5a2.62 2.62 0 0 1-.708 1.792A1 1 0 0 0 3 21z" />
    <path d="M9.969 17.031 21.378 5.624a1 1 0 0 0-3.002-3.002L6.967 14.031" />
  </svg>
);

export const IconEraser = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M21 21H8a2 2 0 0 1-1.42-.587l-3.994-3.999a2 2 0 0 1 0-2.828l10-10a2 2 0 0 1 2.829 0l5.999 6a2 2 0 0 1 0 2.828L12.834 21" /><path d="m5.082 11.09 8.828 8.828" />
  </svg>
);

export const IconSelect = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M5 3a2 2 0 0 0-2 2M19 3a2 2 0 0 1 2 2M21 19a2 2 0 0 1-2 2M5 21a2 2 0 0 1-2-2M9 3h1M9 21h1M14 3h1M14 21h1M3 9v1M21 9v1M3 14v1M21 14v1" />
  </svg>
);

export const IconAlign = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}><rect width="9" height="6" x="6" y="14" rx="2" /><rect width="16" height="6" x="6" y="4" rx="2" /><path d="M2 2v20" /></svg>
);

export const IconReload = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}>
    <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" /><path d="M21 3v5h-5" /><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" /><path d="M8 16H3v5" />
  </svg>
);

export const IconApp = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}><rect x="2" y="4" width="20" height="16" rx="2" /><path d="M10 4v4" /><path d="M2 8h20" /><path d="M6 4v4" /></svg>
);

export const IconAlignTop = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}><rect width="6" height="16" x="4" y="6" rx="2" /><rect width="6" height="9" x="14" y="6" rx="2" /><path d="M22 2H2" /></svg>
);

export const IconInfo = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}><circle cx="12" cy="12" r="10" /><path d="M12 16v-4" /><path d="M12 8h.01" /></svg>
);

/* The menus' own (docs/PANACEA-SPEC.md, S-F2b): on a phone an icon there stands without its name, so each is a picture of the thing itself.
   All Lucide's: move, ruler, puzzle, dumbbell and so on, by those names. */
export const IconWeight = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}><circle cx="12" cy="5" r="3" /><path d="M6.5 8a2 2 0 0 0-1.905 1.46L2.1 18.5A2 2 0 0 0 4 21h16a2 2 0 0 0 1.925-2.54L19.4 9.5A2 2 0 0 0 17.48 8Z" /></svg>
);
export const IconMove = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}><path d="M12 2v20" /><path d="m15 19-3 3-3-3" /><path d="m19 9 3 3-3 3" /><path d="M2 12h20" /><path d="m5 9-3 3 3 3" /><path d="m9 5 3-3 3 3" /></svg>
);
export const IconRuler = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}><path d="M21.3 15.3a2.4 2.4 0 0 1 0 3.4l-2.6 2.6a2.4 2.4 0 0 1-3.4 0L2.7 8.7a2.41 2.41 0 0 1 0-3.4l2.6-2.6a2.41 2.41 0 0 1 3.4 0Z" /><path d="m14.5 12.5 2-2" /><path d="m11.5 9.5 2-2" /><path d="m8.5 6.5 2-2" /><path d="m17.5 15.5 2-2" /></svg>
);
export const IconScanEye = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}><path d="M3 7V5a2 2 0 0 1 2-2h2" /><path d="M17 3h2a2 2 0 0 1 2 2v2" /><path d="M21 17v2a2 2 0 0 1-2 2h-2" /><path d="M7 21H5a2 2 0 0 1-2-2v-2" /><circle cx="12" cy="12" r="1" /><path d="M18.944 12.33a1 1 0 0 0 0-.66 7.5 7.5 0 0 0-13.888 0 1 1 0 0 0 0 .66 7.5 7.5 0 0 0 13.888 0" /></svg>
);
export const IconPuzzle = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}><path d="M15.39 4.39a1 1 0 0 0 1.68-.474 2.5 2.5 0 1 1 3.014 3.015 1 1 0 0 0-.474 1.68l1.683 1.682a2.414 2.414 0 0 1 0 3.414L19.61 15.39a1 1 0 0 1-1.68-.474 2.5 2.5 0 1 0-3.014 3.015 1 1 0 0 1 .474 1.68l-1.683 1.682a2.414 2.414 0 0 1-3.414 0L8.61 19.61a1 1 0 0 0-1.68.474 2.5 2.5 0 1 1-3.014-3.015 1 1 0 0 0 .474-1.68l-1.683-1.682a2.414 2.414 0 0 1 0-3.414L4.39 8.61a1 1 0 0 1 1.68.474 2.5 2.5 0 1 0 3.014-3.015 1 1 0 0 1-.474-1.68l1.683-1.682a2.414 2.414 0 0 1 3.414 0z" /></svg>
);
export const IconDumbbell = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}><path d="M17.596 12.768a2 2 0 1 0 2.829-2.829l-1.768-1.767a2 2 0 0 0 2.828-2.829l-2.828-2.828a2 2 0 0 0-2.829 2.828l-1.767-1.768a2 2 0 1 0-2.829 2.829z" /><path d="m2.5 21.5 1.4-1.4" /><path d="m20.1 3.9 1.4-1.4" /><path d="M5.343 21.485a2 2 0 1 0 2.829-2.828l1.767 1.768a2 2 0 1 0 2.829-2.829l-6.364-6.364a2 2 0 1 0-2.829 2.829l1.768 1.767a2 2 0 0 0-2.828 2.829z" /><path d="m9.6 14.4 4.8-4.8" /></svg>
);
export const IconThermometer = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}><path d="M14 4v10.54a4 4 0 1 1-4 0V4a2 2 0 0 1 4 0Z" /></svg>
);
export const IconSlice = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}><path d="M11 16.586V19a1 1 0 0 1-1 1H2L18.37 3.63a1 1 0 1 1 3 3l-9.663 9.663a1 1 0 0 1-1.414 0L8 14" /></svg>
);
export const IconDraft = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}><path d="M13 7 8.7 2.7a2.41 2.41 0 0 0-3.4 0L2.7 5.3a2.41 2.41 0 0 0 0 3.4L7 13" /><path d="m8 6 2-2" /><path d="m18 16 2-2" /><path d="m17 11 4.3 4.3c.94.94.94 2.46 0 3.4l-2.6 2.6c-.94.94-2.46.94-3.4 0L11 17" /><path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z" /><path d="m15 5 4 4" /></svg>
);
export const IconUnite = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}><path d="M4 16a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v3a1 1 0 0 0 1 1h3a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2v-3a1 1 0 0 0-1-1z" /></svg>
);
export const IconSubtract = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}><path d="M10 22a2 2 0 0 1-2-2" /><path d="M16 22h-2" /><path d="M16 4a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h3a1 1 0 0 0 1-1v-5a2 2 0 0 1 2-2h5a1 1 0 0 0 1-1z" /><path d="M20 8a2 2 0 0 1 2 2" /><path d="M22 14v2" /><path d="M22 20a2 2 0 0 1-2 2" /></svg>
);
export const IconGroup = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}><path d="M3 7V5c0-1.1.9-2 2-2h2" /><path d="M17 3h2c1.1 0 2 .9 2 2v2" /><path d="M21 17v2c0 1.1-.9 2-2 2h-2" /><path d="M7 21H5c-1.1 0-2-.9-2-2v-2" /><rect width="7" height="5" x="7" y="7" rx="1" /><rect width="7" height="5" x="10" y="12" rx="1" /></svg>
);
export const IconBoxes = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}><path d="M2.97 12.92A2 2 0 0 0 2 14.63v3.24a2 2 0 0 0 .97 1.71l3 1.8a2 2 0 0 0 2.06 0L12 19v-5.5l-5-3-4.03 2.42Z" /><path d="m7 16.5-4.74-2.85" /><path d="m7 16.5 5-3" /><path d="M7 16.5v5.17" /><path d="M12 13.5V19l3.97 2.38a2 2 0 0 0 2.06 0l3-1.8a2 2 0 0 0 .97-1.71v-3.24a2 2 0 0 0-.97-1.71L17 10.5l-5 3Z" /><path d="m17 16.5-5-3" /><path d="m17 16.5 4.74-2.85" /><path d="M17 16.5v5.17" /><path d="M7.97 4.42A2 2 0 0 0 7 6.13v4.37l5 3 5-3V6.13a2 2 0 0 0-.97-1.71l-3-1.8a2 2 0 0 0-2.06 0l-3 1.8Z" /><path d="M12 8 7.26 5.15" /><path d="m12 8 4.74-2.85" /><path d="M12 13.5V8" /></svg>
);
export const IconSend = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}><path d="M14.536 21.686a.5.5 0 0 0 .937-.024l6.5-19a.496.496 0 0 0-.635-.635l-19 6.5a.5.5 0 0 0-.024.937l7.93 3.18a2 2 0 0 1 1.112 1.11z" /><path d="m21.854 2.147-10.94 10.939" /></svg>
);
export const IconCheckList = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}><rect width="8" height="4" x="8" y="2" rx="1" ry="1" /><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" /><path d="m9 14 2 2 4-4" /></svg>
);
export const IconRoller = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}><rect width="16" height="6" x="2" y="2" rx="2" /><path d="M10 16v-2a2 2 0 0 1 2-2h8a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" /><rect width="4" height="6" x="8" y="16" rx="1" /></svg>
);
export const IconAtom = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}><circle cx="12" cy="12" r="1" /><path d="M20.2 20.2c2.04-2.03.02-7.36-4.5-11.9-4.54-4.52-9.87-6.54-11.9-4.5-2.04 2.03-.02 7.36 4.5 11.9 4.54 4.52 9.87 6.54 11.9 4.5Z" /><path d="M15.7 15.7c4.52-4.54 6.54-9.87 4.5-11.9-2.03-2.04-7.36-.02-11.9 4.5-4.52 4.54-6.54 9.87-4.5 11.9 2.03 2.04 7.36.02 11.9-4.5Z" /></svg>
);
export const IconPower = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}><path d="M12 2v10" /><path d="M18.4 6.6a9 9 0 1 1-12.77.04" /></svg>
);
export const IconZoomIn = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}><circle cx="11" cy="11" r="8" /><line x1="21" x2="16.65" y1="21" y2="16.65" /><line x1="11" x2="11" y1="8" y2="14" /><line x1="8" x2="14" y1="11" y2="11" /></svg>
);
export const IconPinOff = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}><path d="M12 17v5" /><path d="M15 9.34V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H7.89" /><path d="m2 2 20 20" /><path d="M9 9v1.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h11" /></svg>
);
export const IconCircuit = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}><rect width="18" height="18" x="3" y="3" rx="2" /><path d="M11 9h4a2 2 0 0 0 2-2V3" /><circle cx="9" cy="9" r="2" /><path d="M7 21v-4a2 2 0 0 1 2-2h4" /><circle cx="15" cy="15" r="2" /></svg>
);
export const IconBone = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}><path d="M17 10c.7-.7 1.69 0 2.5 0a2.5 2.5 0 1 0 0-5 .5.5 0 0 1-.5-.5 2.5 2.5 0 1 0-5 0c0 .81.7 1.8 0 2.5l-7 7c-.7.7-1.69 0-2.5 0a2.5 2.5 0 0 0 0 5c.28 0 .5.22.5.5a2.5 2.5 0 1 0 5 0c0-.81-.7-1.8 0-2.5Z" /></svg>
);
export const IconGlasses = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}><circle cx="6" cy="15" r="4" /><circle cx="18" cy="15" r="4" /><path d="M14 15a2 2 0 0 0-2-2 2 2 0 0 0-2 2" /><path d="M2.5 13 5 7c.7-1.3 1.4-2 3-2" /><path d="M21.5 13 19 7c-.7-1.3-1.5-2-3-2" /></svg>
);
export const IconPiano = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}><path d="M18.5 8c-1.4 0-2.6-.8-3.2-2A6.87 6.87 0 0 0 2 9v11a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-8.5C22 9.6 20.4 8 18.5 8" /><path d="M2 14h20" /><path d="M6 14v4" /><path d="M10 14v4" /><path d="M14 14v4" /><path d="M18 14v4" /></svg>
);
export const IconHouse = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}><path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8" /><path d="M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>
);
export const IconWand = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}><path d="M15 4V2" /><path d="M15 16v-2" /><path d="M8 9h2" /><path d="M20 9h2" /><path d="M17.8 11.8 19 13" /><path d="M15 9h.01" /><path d="M17.8 6.2 19 5" /><path d="m3 21 9-9" /><path d="M12.2 6.2 11 5" /></svg>
);
export const IconPaste = ({ size = 16, className }: Props) => (
  <svg {...base(size)} className={ic(className)}><path d="M11 14h10" /><path d="M16 4h2a2 2 0 0 1 2 2v1.344" /><path d="m17 18 4-4-4-4" /><path d="M8 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 1.793-1.113" /><rect x="8" y="2" width="8" height="4" rx="1" /></svg>
);
