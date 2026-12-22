/** 100 beats per minute. A mast passes the window on every beat at 288 km/h. */
export const BEAT = 0.6, SPEED = 80;
const BAR = 4 * BEAT;
/** Lengths of the pieces of music: up to the switch, the loop that waits for it, and what follows. */
export const INTRO = 14 * BAR, HOLD = 2 * BAR, DROP = 8 * BAR;
/** The moment the switch flips, in film time. The loop before it does not count. */
export const FLIP = INTRO;
export const END = INTRO + DROP;
/** Up to here the film needs neither the coach nor the two of them. */
export const BOARDING = 11.9;

export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
