import { base, ic, type IconProps } from "./Icons";

/**
 * The pictures only a window's own menu uses. Apart from Icons.tsx, which every visit downloads: these come with the window that needs them
 * (tests/bundlebudget.test.ts). On a phone an icon in a menu stands without its name (docs/PANACEA-SPEC.md, S-F2b), so each is a picture of
 * the thing itself. Lucide's (move, ruler, puzzle, dumbbell and so on, by those names), except
 * the gears and the solid shapes, which are drawn here the same way.
 */
export const IconWeight = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={ic(className)}><circle cx="12" cy="5" r="3" /><path d="M6.5 8a2 2 0 0 0-1.905 1.46L2.1 18.5A2 2 0 0 0 4 21h16a2 2 0 0 0 1.925-2.54L19.4 9.5A2 2 0 0 0 17.48 8Z" /></svg>
);
export const IconMove = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={ic(className)}><path d="M12 2v20" /><path d="m15 19-3 3-3-3" /><path d="m19 9 3 3-3 3" /><path d="M2 12h20" /><path d="m5 9-3 3 3 3" /><path d="m9 5 3-3 3 3" /></svg>
);
export const IconRuler = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={ic(className)}><path d="M21.3 15.3a2.4 2.4 0 0 1 0 3.4l-2.6 2.6a2.4 2.4 0 0 1-3.4 0L2.7 8.7a2.41 2.41 0 0 1 0-3.4l2.6-2.6a2.41 2.41 0 0 1 3.4 0Z" /><path d="m14.5 12.5 2-2" /><path d="m11.5 9.5 2-2" /><path d="m8.5 6.5 2-2" /><path d="m17.5 15.5 2-2" /></svg>
);
export const IconScanEye = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={ic(className)}><path d="M3 7V5a2 2 0 0 1 2-2h2" /><path d="M17 3h2a2 2 0 0 1 2 2v2" /><path d="M21 17v2a2 2 0 0 1-2 2h-2" /><path d="M7 21H5a2 2 0 0 1-2-2v-2" /><circle cx="12" cy="12" r="1" /><path d="M18.944 12.33a1 1 0 0 0 0-.66 7.5 7.5 0 0 0-13.888 0 1 1 0 0 0 0 .66 7.5 7.5 0 0 0 13.888 0" /></svg>
);
export const IconPuzzle = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={ic(className)}><path d="M15.39 4.39a1 1 0 0 0 1.68-.474 2.5 2.5 0 1 1 3.014 3.015 1 1 0 0 0-.474 1.68l1.683 1.682a2.414 2.414 0 0 1 0 3.414L19.61 15.39a1 1 0 0 1-1.68-.474 2.5 2.5 0 1 0-3.014 3.015 1 1 0 0 1 .474 1.68l-1.683 1.682a2.414 2.414 0 0 1-3.414 0L8.61 19.61a1 1 0 0 0-1.68.474 2.5 2.5 0 1 1-3.014-3.015 1 1 0 0 0 .474-1.68l-1.683-1.682a2.414 2.414 0 0 1 0-3.414L4.39 8.61a1 1 0 0 1 1.68.474 2.5 2.5 0 1 0 3.014-3.015 1 1 0 0 1-.474-1.68l1.683-1.682a2.414 2.414 0 0 1 3.414 0z" /></svg>
);
export const IconDumbbell = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={ic(className)}><path d="M17.596 12.768a2 2 0 1 0 2.829-2.829l-1.768-1.767a2 2 0 0 0 2.828-2.829l-2.828-2.828a2 2 0 0 0-2.829 2.828l-1.767-1.768a2 2 0 1 0-2.829 2.829z" /><path d="m2.5 21.5 1.4-1.4" /><path d="m20.1 3.9 1.4-1.4" /><path d="M5.343 21.485a2 2 0 1 0 2.829-2.828l1.767 1.768a2 2 0 1 0 2.829-2.829l-6.364-6.364a2 2 0 1 0-2.829 2.829l1.768 1.767a2 2 0 0 0-2.828 2.829z" /><path d="m9.6 14.4 4.8-4.8" /></svg>
);
export const IconThermometer = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={ic(className)}><path d="M14 4v10.54a4 4 0 1 1-4 0V4a2 2 0 0 1 4 0Z" /></svg>
);
export const IconSlice = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={ic(className)}><path d="M11 16.586V19a1 1 0 0 1-1 1H2L18.37 3.63a1 1 0 1 1 3 3l-9.663 9.663a1 1 0 0 1-1.414 0L8 14" /></svg>
);
export const IconDraft = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={ic(className)}><path d="M13 7 8.7 2.7a2.41 2.41 0 0 0-3.4 0L2.7 5.3a2.41 2.41 0 0 0 0 3.4L7 13" /><path d="m8 6 2-2" /><path d="m18 16 2-2" /><path d="m17 11 4.3 4.3c.94.94.94 2.46 0 3.4l-2.6 2.6c-.94.94-2.46.94-3.4 0L11 17" /><path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z" /><path d="m15 5 4 4" /></svg>
);
export const IconUnite = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={ic(className)}><path d="M4 16a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v3a1 1 0 0 0 1 1h3a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2v-3a1 1 0 0 0-1-1z" /></svg>
);
export const IconSubtract = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={ic(className)}><path d="M10 22a2 2 0 0 1-2-2" /><path d="M16 22h-2" /><path d="M16 4a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h3a1 1 0 0 0 1-1v-5a2 2 0 0 1 2-2h5a1 1 0 0 0 1-1z" /><path d="M20 8a2 2 0 0 1 2 2" /><path d="M22 14v2" /><path d="M22 20a2 2 0 0 1-2 2" /></svg>
);
export const IconGroup = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={ic(className)}><path d="M3 7V5c0-1.1.9-2 2-2h2" /><path d="M17 3h2c1.1 0 2 .9 2 2v2" /><path d="M21 17v2c0 1.1-.9 2-2 2h-2" /><path d="M7 21H5c-1.1 0-2-.9-2-2v-2" /><rect width="7" height="5" x="7" y="7" rx="1" /><rect width="7" height="5" x="10" y="12" rx="1" /></svg>
);
export const IconBoxes = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={ic(className)}><path d="M2.97 12.92A2 2 0 0 0 2 14.63v3.24a2 2 0 0 0 .97 1.71l3 1.8a2 2 0 0 0 2.06 0L12 19v-5.5l-5-3-4.03 2.42Z" /><path d="m7 16.5-4.74-2.85" /><path d="m7 16.5 5-3" /><path d="M7 16.5v5.17" /><path d="M12 13.5V19l3.97 2.38a2 2 0 0 0 2.06 0l3-1.8a2 2 0 0 0 .97-1.71v-3.24a2 2 0 0 0-.97-1.71L17 10.5l-5 3Z" /><path d="m17 16.5-5-3" /><path d="m17 16.5 4.74-2.85" /><path d="M17 16.5v5.17" /><path d="M7.97 4.42A2 2 0 0 0 7 6.13v4.37l5 3 5-3V6.13a2 2 0 0 0-.97-1.71l-3-1.8a2 2 0 0 0-2.06 0l-3 1.8Z" /><path d="M12 8 7.26 5.15" /><path d="m12 8 4.74-2.85" /><path d="M12 13.5V8" /></svg>
);
export const IconCheckList = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={ic(className)}><rect width="8" height="4" x="8" y="2" rx="1" ry="1" /><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" /><path d="m9 14 2 2 4-4" /></svg>
);
export const IconRoller = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={ic(className)}><rect width="16" height="6" x="2" y="2" rx="2" /><path d="M10 16v-2a2 2 0 0 1 2-2h8a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" /><rect width="4" height="6" x="8" y="16" rx="1" /></svg>
);
export const IconAtom = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={ic(className)}><circle cx="12" cy="12" r="1" /><path d="M20.2 20.2c2.04-2.03.02-7.36-4.5-11.9-4.54-4.52-9.87-6.54-11.9-4.5-2.04 2.03-.02 7.36 4.5 11.9 4.54 4.52 9.87 6.54 11.9 4.5Z" /><path d="M15.7 15.7c4.52-4.54 6.54-9.87 4.5-11.9-2.03-2.04-7.36-.02-11.9 4.5-4.52 4.54-6.54 9.87-4.5 11.9 2.03 2.04 7.36.02 11.9-4.5Z" /></svg>
);
export const IconGears = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={ic(className)}><path d="M13.9 12.8 L15.8 13.1 L15.8 14.9 L13.9 15.2 L13.3 16.6 L14.5 18.2 L13.2 19.5 L11.6 18.3 L10.2 18.9 L9.9 20.8 L8.1 20.8 L7.8 18.9 L6.4 18.3 L4.8 19.5 L3.5 18.2 L4.7 16.6 L4.1 15.2 L2.2 14.9 L2.2 13.1 L4.1 12.8 L4.7 11.4 L3.5 9.8 L4.8 8.5 L6.4 9.7 L7.8 9.1 L8.1 7.2 L9.9 7.2 L10.2 9.1 L11.6 9.7 L13.2 8.5 L14.5 9.8 L13.3 11.4Z" /><circle cx="9" cy="14" r="1.6" /><path d="M20.7 5.0 L22.2 5.1 L22.2 6.5 L20.7 6.6 L20.1 7.5 L20.8 8.9 L19.6 9.7 L18.7 8.3 L17.7 8.3 L16.8 9.7 L15.6 8.9 L16.3 7.5 L15.7 6.6 L14.2 6.5 L14.2 5.1 L15.7 5.0 L16.3 4.1 L15.6 2.7 L16.8 1.9 L17.7 3.3 L18.7 3.3 L19.6 1.9 L20.8 2.7 L20.1 4.1Z" /></svg>
);
export const IconZoomIn = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={ic(className)}><circle cx="11" cy="11" r="8" /><line x1="21" x2="16.65" y1="21" y2="16.65" /><line x1="11" x2="11" y1="8" y2="14" /><line x1="8" x2="14" y1="11" y2="11" /></svg>
);
export const IconCircuit = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={ic(className)}><rect width="18" height="18" x="3" y="3" rx="2" /><path d="M11 9h4a2 2 0 0 0 2-2V3" /><circle cx="9" cy="9" r="2" /><path d="M7 21v-4a2 2 0 0 1 2-2h4" /><circle cx="15" cy="15" r="2" /></svg>
);
export const IconBone = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={ic(className)}><path d="M17 10c.7-.7 1.69 0 2.5 0a2.5 2.5 0 1 0 0-5 .5.5 0 0 1-.5-.5 2.5 2.5 0 1 0-5 0c0 .81.7 1.8 0 2.5l-7 7c-.7.7-1.69 0-2.5 0a2.5 2.5 0 0 0 0 5c.28 0 .5.22.5.5a2.5 2.5 0 1 0 5 0c0-.81-.7-1.8 0-2.5Z" /></svg>
);
export const IconGlasses = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={ic(className)}><circle cx="6" cy="15" r="4" /><circle cx="18" cy="15" r="4" /><path d="M14 15a2 2 0 0 0-2-2 2 2 0 0 0-2 2" /><path d="M2.5 13 5 7c.7-1.3 1.4-2 3-2" /><path d="M21.5 13 19 7c-.7-1.3-1.5-2-3-2" /></svg>
);
export const IconPiano = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={ic(className)}><path d="M18.5 8c-1.4 0-2.6-.8-3.2-2A6.87 6.87 0 0 0 2 9v11a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-8.5C22 9.6 20.4 8 18.5 8" /><path d="M2 14h20" /><path d="M6 14v4" /><path d="M10 14v4" /><path d="M14 14v4" /><path d="M18 14v4" /></svg>
);
export const IconHouse = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={ic(className)}><path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8" /><path d="M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>
);
export const IconWand = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={ic(className)}><path d="M15 4V2" /><path d="M15 16v-2" /><path d="M8 9h2" /><path d="M20 9h2" /><path d="M17.8 11.8 19 13" /><path d="M15 9h.01" /><path d="M17.8 6.2 19 5" /><path d="m3 21 9-9" /><path d="M12.2 6.2 11 5" /></svg>
);
export const IconSolidBall = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={ic(className)}><circle cx="12" cy="12" r="9" /><path d="M3 12c0 2 4 3.5 9 3.5s9-1.5 9-3.5" /></svg>
);
export const IconSolidCylinder = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={ic(className)}><ellipse cx="12" cy="5" rx="7" ry="2.5" /><path d="M5 5v14c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5V5" /></svg>
);
export const IconSolidWedge = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={ic(className)}><path d="M3 19 17 6v10.5L3 19Z" /><path d="m17 6 4 3v10.5L17 16.5" /><path d="M3 19h0l5 2.5 13-2" /></svg>
);
export const IconSolidRounded = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={ic(className)}><rect width="18" height="18" x="3" y="3" rx="5" /></svg>
);
export const IconSolidTriangle = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={ic(className)}><path d="M12 3.5 21.5 20h-19Z" /></svg>
);
export const IconSolidStar = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={ic(className)}><path d="m12 2.5 2.9 6.1 6.6.9-4.8 4.6 1.2 6.6L12 17.5l-5.9 3.2 1.2-6.6L2.5 9.5l6.6-.9Z" /></svg>
);
export const IconSolidPentagon = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={ic(className)}><path d="M12.0 2.5 L21.0 9.1 L17.6 19.7 L6.4 19.7 L3.0 9.1Z" /></svg>
);
export const IconSolidHexagon = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={ic(className)}><path d="M12.0 2.5 L20.2 7.2 L20.2 16.8 L12.0 21.5 L3.8 16.8 L3.8 7.2Z" /></svg>
);
export const IconSolidOctagon = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={ic(className)}><path d="M20.8 15.6 L15.6 20.8 L8.4 20.8 L3.2 15.6 L3.2 8.4 L8.4 3.2 L15.6 3.2 L20.8 8.4Z" /></svg>
);
/** A corner made round, and the sharp one it was. */
export const IconRoundCorner = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={ic(className)}><path d="M3 5h7a9 9 0 0 1 9 9v7" /><path d="M15 5h.01M19 5h.01M19 9h.01" /></svg>
);
export const IconShatter = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={ic(className)}><path d="M4 4h7l-2 5 3 3-3 3 2 5H4z" /><path d="M15 4h5v16h-5l-2-5 3-3-3-3z" /></svg>
);
export const IconEyeClosed = ({ size = 16, className }: IconProps) => (
  <svg {...base(size)} className={ic(className)}><path d="m15 18-.722-3.25" /><path d="M2 8a10.645 10.645 0 0 0 20 0" /><path d="m20 15-1.726-2.05" /><path d="m4 15 1.726-2.05" /><path d="m9 18 .722-3.25" /></svg>
);
