/** Stint icon set: 24-unit grid, 1.75 stroke, round caps. Shapes are data so templates need no innerHTML. */

export type IconShape =
  | { readonly t: 'p'; readonly d: string; readonly fill?: boolean }
  | {
      readonly t: 'c';
      readonly cx: number;
      readonly cy: number;
      readonly r: number;
      readonly fill?: boolean;
    }
  | {
      readonly t: 'r';
      readonly x: number;
      readonly y: number;
      readonly w: number;
      readonly h: number;
      readonly rx: number;
      readonly fill?: boolean;
    };

const p = (d: string, fill = false): IconShape => ({ t: 'p', d, fill });
const c = (cx: number, cy: number, r: number, fill = false): IconShape => ({
  t: 'c',
  cx,
  cy,
  r,
  fill,
});
const r = (x: number, y: number, w: number, h: number, rx: number, fill = false): IconShape => ({
  t: 'r',
  x,
  y,
  w,
  h,
  rx,
  fill,
});

export const ICONS = {
  day: [p('M4 6h10M4 12h16M4 18h12')],
  week: [p('M6 20v-8M12 20V5M18 20v-5')],
  folder: [p('M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z')],
  download: [p('M12 4v11M7 11l5 5 5-5M5 20h14')],
  play: [p('M8 5.5v13l11-6.5z', true)],
  stop: [r(6, 6, 12, 12, 2, true)],
  plus: [p('M12 5v14M5 12h14')],
  trash: [p('M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6')],
  pencil: [p('M4 20l1-4L16 5l3 3L8 19z')],
  check: [p('M5 12.5l4.5 4.5L19 7.5')],
  x: [p('M6 6l12 12M18 6L6 18')],
  cl: [p('M15 5l-7 7 7 7')],
  cr: [p('M9 5l7 7-7 7')],
  cd: [p('M5 9l7 7 7-7')],
  sun: [
    c(12, 12, 4),
    p('M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4'),
  ],
  moon: [p('M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z')],
  auto: [c(12, 12, 8), p('M12 4v16'), p('M12 4a8 8 0 0 1 0 16z', true)],
  wifi: [p('M4 9.5a12 12 0 0 1 16 0M7 13a8 8 0 0 1 10 0M10 16.4a4 4 0 0 1 4 0M12 19.5h.01')],
  off: [p('M4 9.5a12 12 0 0 1 16 0M7 13a8 8 0 0 1 10 0M12 19.5h.01M4 4l16 16')],
  logout: [p('M10 5H5v14h5M15 8l4 4-4 4M19 12H9')],
  clock: [c(12, 12, 8.5), p('M12 7.5V12l3 2')],
  eraser: [p('M5 15l8-9 6 6-6 8H8zM9 20h11')],
  brush: [p('M4 20c3 0 4-1.5 4-3 0-2 2-2 2-2l9-9-3-3-9 9s0 2-2 2-2 4-1 6z')],
  alert: [p('M12 4l9 16H3zM12 10v4M12 17h.01')],
  copy: [r(9, 9, 11, 11, 2), p('M5 15V6a2 2 0 0 1 2-2h8')],
  help: [c(12, 12, 9), p('M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 1-1 1.7M12 17h.01')],
  eye: [p('M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z'), c(12, 12, 3)],
  eyeoff: [p('M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM4 4l16 16'), c(12, 12, 3)],
  archive: [p('M4 7h16v3H4zM6 10v9h12v-9M10 14h4')],
  kbd: [r(2.5, 6, 19, 12, 2), p('M6.5 10h.01M10 10h.01M14 10h.01M17.5 10h.01M7 14h10')],
  target: [c(12, 12, 8.5), c(12, 12, 4.5), c(12, 12, 1, true)],
} satisfies Record<string, readonly IconShape[]>;

export type IconName = keyof typeof ICONS;
