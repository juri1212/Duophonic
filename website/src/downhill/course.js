// The trail as plain math, shared by the worker that builds it and the page that rides it. +x leads down the trail,
// +z is to the right. It repeats every `PERIOD` meters, each time `DROP` meters lower.
import { random } from '../world/paint.js';

export const PERIOD = 240, DROP = 40, SPEED = 12.5;
const TURN = (Math.PI * 2) / PERIOD;
export const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Direction towards the sun: low, ahead and to the left. */
export const SUN = [0.83, 0.4, -0.39].map((v, _, all) => v / Math.hypot(...all));

/** Smooth noise that repeats along the trail; `cells` of it fit into one period. */
export function weave(seed, cells) {
  const r = random(seed), table = Float32Array.from({ length: 8192 }, r), scale = cells / PERIOD;
  const at = (i, j) => table[(i * 157 + j * 311 + 819200) & 8191];
  return (x, z) => {
    const p = x * scale, q = z * scale, whole = Math.floor(p), j = Math.floor(q), i = ((whole % cells) + cells) % cells, next = i + 1 === cells ? 0 : i + 1;
    let u = p - whole, v = q - j;
    u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
    return (at(i, j) * (1 - u) + at(next, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(next, j + 1) * u) * v;
  };
}

/** The trail comes in pieces of this many meters, so that only those in view are drawn. */
export const PIECE = 60;
/** Size of the picture of sun and shade on the ground, and how many meters to each side of the trail it covers. */
export const SHADE = { width: 2048, height: 256, reach: 15 };

/** How far right the middle of the trail is, how it changes and how it bends. */
const bends = [[6.5, 1, 0], [4.6, 3, 1], [1.7, 5, 2.2]];
export const middle = (s) => bends.reduce((sum, [size, n, at]) => sum + size * Math.sin(n * TURN * s + at), 0);
export const heading = (s) => bends.reduce((sum, [size, n, at]) => sum + size * n * TURN * Math.cos(n * TURN * s + at), 0);
export const bend = (s) => bends.reduce((sum, [size, n, at]) => sum - size * (n * TURN) ** 2 * Math.sin(n * TURN * s + at), 0);

/** Tables to jump from: where the lip is, its height and the way to the landing. */
const jumps = [[52, 1.25, 6.5], [128, 0.95, 5], [205, 1.4, 7.5]];
/** Height along the middle of the trail, without the steady drop. */
export function profile(s) {
  s = ((s % PERIOD) + PERIOD) % PERIOD;
  let y = 0.16 * Math.sin(12 * TURN * s) + 0.1 * Math.sin(31 * TURN * s + 1);
  for (const [lip, height, gap] of jumps) {
    if (s < lip) y += height * Math.max(0, 1 - (lip - s) / 5.5) ** 1.7;
    else y += height * (1 - smooth(lip + gap - 1, lip + gap + 7, s));
  }
  return y;
}

const lumps = weave(5, 60), rough = weave(9, 300), roots = weave(12, 480);
/** What is the same for all of the ground at one point of the trail. Its neighbors ask for the same few points again and again. */
const known = new Map();
function line(s) {
  let at = known.get(s);
  if (!at) {
    if (known.size > 2000) known.clear();
    const turn = bend(s);
    known.set(s, at = { cos: Math.cos(Math.atan(heading(s))), center: middle(s), bed: profile(s), out: -Math.sign(turn), bank: Math.min(1, Math.abs(turn) * 24) * 0.95 });
  }
  return at;
}

/** Height of the ground, `q` meters to the right of the middle. */
export function ground(s, q) {
  const { cos, center, bed, out, bank } = line(s), across = q * cos, side = Math.abs(across), z = center + q;
  const wild = smooth(1.1, 3.4, side);
  let y = bed * (1 - smooth(1.6, 3.2, side)) - (DROP / PERIOD) * s;
  // Worn in the middle, with a bank on the outside of the turns.
  y -= 0.09 * (1 - smooth(0.2, 1.3, side));
  const outside = out * across;
  y += bank * smooth(0.5, 2.3, outside) * (1 - smooth(2.5, 4.6, outside));
  // The slope comes down from the left and goes on to the right.
  y -= Math.sign(across) * Math.max(0, side - 1.8) * (across < 0 ? 0.42 : 0.3) * smooth(1.8, 7, side);
  y += wild * ((lumps(s, z) - 0.5) * Math.min(3.2, 0.5 + side * 0.09) + (rough(s, z) - 0.5) * 0.4) + (roots(s, z) - 0.5) * (0.045 + wild * 0.12);
  return y;
}

/** The ride: height, pitch, lean and how far the rider is off the ground, for every quarter of a meter. */
export function ride() {
  const step = 0.25, n = PERIOD / step, track = (s) => profile(s) - 0.09;
  const y = new Float32Array(n), air = new Float32Array(n);
  let h = track(0), v = 0;
  // Twice around, so that the end meets the start.
  for (let i = 0; i < n * 2; i++) {
    const s = i * step, dt = step / SPEED, floor = track(s + step);
    v -= 9.8 * dt; h += v * dt;
    if (h <= floor) { v = (floor - track(s)) / dt; h = floor; }
    y[(i + 1) % n] = h; air[(i + 1) % n] = h - floor;
  }
  const at = (list, i) => list[((i % n) + n) % n];
  const soft = (list, reach) => list.map((_, i) => { let sum = 0; for (let k = -reach; k <= reach; k++) sum += at(list, i + k); return sum / (reach * 2 + 1); });
  const height = soft(y, 1);
  const pitch = soft(height.map((_, i) => Math.atan((at(height, i + 2) - at(height, i - 2)) / (4 * step) - DROP / PERIOD)), 3);
  const lean = soft(height.map((_, i) => Math.atan((bend(i * step) * SPEED ** 2) / 9.8) * 0.85), 8);
  // Pressed down after a landing and before a lip, stretched in the air.
  const press = soft(height.map((_, i) => (at(height, i + 2) + at(height, i - 2) - 2 * at(height, i)) / (2 * step) ** 2), 3);
  const tables = { height, pitch, lean, air: soft(air, 2), press };
  return (s) => {
    const p = (((s % PERIOD) + PERIOD) % PERIOD) / step, i = Math.floor(p), u = p - i;
    return Object.fromEntries(Object.entries(tables).map(([name, list]) => [name, at(list, i) * (1 - u) + at(list, i + 1) * u]));
  };
}
