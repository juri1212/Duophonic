import { CABIN, SEATS } from '../cabin/sizes.js';
import { lead, ride } from '../race/line.js';
import { PERIOD } from '../world/sizes.js';
import { END, FLIP, SPEED, clamp, smooth } from './time.js';

const F = CABIN.floor;
const mix = (a, b, t) => (Array.isArray(a) ? a.map((v, i) => v + (b[i] - v) * t) : a + (b - a) * t);

/** Eased keyframes: every key is [time, value], values are numbers or arrays. */
export function track(keys, ease = true) {
  return (t) => {
    if (t <= keys[0][0]) return keys[0][1];
    for (let i = 1; i < keys.length; i++) {
      if (t < keys[i][0]) {
        const u = (t - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0]);
        return mix(keys[i - 1][1], keys[i][1], ease ? u * u * (3 - 2 * u) : u);
      }
    }
    return keys.at(-1)[1];
  };
}

/** A smooth path through points at given times, without stopping at them. */
function path(keys) {
  return (t) => {
    const n = keys.length;
    if (t <= keys[0][0]) return keys[0][1];
    if (t >= keys[n - 1][0]) return keys[n - 1][1];
    const i = keys.findIndex(([at]) => at > t) - 1;
    const [t1, p1] = keys[i], [t2, p2] = keys[i + 1];
    const [t0, p0] = keys[i - 1] ?? [t1 - (t2 - t1), p1], [t3, p3] = keys[i + 2] ?? [t2 + (t2 - t1), p2];
    const h = t2 - t1, u = (t - t1) / h;
    return p1.map((_, k) => {
      const m1 = i === 0 ? (p2[k] - p1[k]) / h : ((p2[k] - p0[k]) / (t2 - t0)), m2 = i + 2 >= n ? 0 : ((p3[k] - p1[k]) / (t3 - t1));
      const u2 = u * u, u3 = u2 * u;
      return (2 * u3 - 3 * u2 + 1) * p1[k] + (u3 - 2 * u2 + u) * h * m1 + (-2 * u3 + 3 * u2) * p2[k] + (u3 - u2) * h * m2;
    });
  };
}

// Where things are.
export const LAPTOP = [0.2, F + 0.727, SEATS.aisle + 0.015];
const SCREEN_AT = [LAPTOP[0] + 0.0315 + 0.0014, F + 0.727 + 0.0105 + 0.1018, LAPTOP[2]], FACING = [-0.9553, 0.2955, 0];
const screenEye = (d) => SCREEN_AT.map((v, i) => v + FACING[i] * d);

/** Where the rider is during the shots that go on where the one before ended, seen from the train. */
const RACE = 2400;
const rider = (t) => { const at = (t * SPEED + 24 + RACE) % PERIOD, ahead = lead(at), { y, z } = ride(at + ahead); return [ahead, y, z]; };

const outside = { cabin: false, train: true, open: false, mirror: 1, aperture: 0, ao: 0, focus: 60, env: 0 };
const inside = { cabin: true, train: false, open: true, mirror: 0, ao: 1, env: 0 };

/** Shots in film time; `hop` moves the scenery so that every shot finds a good piece of it. */
const shots = [
  { // The water, the bridge, and something fast in the distance.
    at: 0, ...outside, hop: 0, fov: () => 36, tod: () => 0,
    eye: path([[0, [262, 6, -118]], [4.8, [236, 1, -104]]]), look: path([[0, [70, 9, 10]], [4.8, [84, 5, 4]]]),
  },
  { // It passes low over our heads.
    at: 4.8, ...outside, hop: 2400, tod: () => 0, fov: track([[4.8, 52], [7.2, 58], [9.6, 40]]), shake: (t) => Math.exp(-(((t - 7.5) / 0.7) ** 2)) * 0.09,
    eye: (t) => [282 - SPEED * (t - 4.8), -9.5, -27], look: (t) => { const x = 282 - SPEED * (t - 4.8); return [x + clamp(88 - x, -190, 60), 2.4 - smooth(8, 9.6, t) * 3, 0]; },
  },
  { // Nose to nose.
    at: 9.6, ...outside, hop: 480, tod: () => 0, fov: () => 44, shake: () => 0.012,
    eye: path([[9.6, [104, 1.6, -8.2]], [12, [98, 3.1, -6.6]]]), look: path([[9.6, [76, 2.6, 0]], [12, [70, 2.2, 0]]]),
  },
  { // Along the train, through the window and down the aisle.
    at: 12, ...outside, hop: 960, open: true, cabin: true, mirror: 1, ao: 1,
    tod: track([[12, 0], [21.6, 0.16]]), fov: track([[12, 46], [14.2, 58], [15.6, 50], [21.6, 40]]), shake: (t) => 0.01 * (1 - smooth(13, 14.2, t)) + 0.0025,
    inside: (t) => t > 14.22,
    eye: path([[12, [44, 8.2, 26]], [12.9, [20, 4.9, 13]], [13.65, [8.9, 2.98, 4.6]], [14.12, [7.36, 2.71, 1.5]], [14.55, [7.02, 2.7, 0.42]], [15.3, [6.35, 2.66, 0.06]], [18, [4.1, 2.6, 0.03]], [21.6, [1.62, 2.56, 0.08]]]),
    look: path([[12, [14, 3, 0]], [12.9, [7.6, 2.7, 0]], [13.65, [7.1, 2.66, 0]], [14.12, [6.6, 2.62, -0.6]], [14.55, [4.8, 2.56, -0.7]], [15.3, [1.5, 2.48, -0.3]], [18, [-0.4, 2.4, -0.5]], [21.6, [-0.4, 2.36, -0.74]]]),
    focus: track([[12, 30], [14.1, 5], [15.6, 6], [21.6, 2.2]]), aperture: track([[14, 0], [15.6, 0.0035], [18.5, 0.005], [21.6, 0.018]]),
  },
  { // Seats 41 and 42.
    at: 21.6, ...inside, hop: 1440, tod: track([[21.6, 0.18], [24, 0.24]]), fov: () => 34, shake: () => 0.0016,
    eye: path([[21.6, [1.3, 2.53, 0.16]], [24, [1.12, 2.5, 0.05]]]), look: () => [-0.35, 2.33, -0.78], focus: () => 1.62, aperture: () => 0.022,
  },
  { // Her world.
    at: 24, ...inside, hop: 1920, tod: () => 0.28, fov: () => 27, shake: () => 0.0014,
    eye: path([[24, [0.62, 2.42, -0.17]], [26.4, [0.55, 2.43, -0.24]]]), look: () => [-0.3, 2.395, SEATS.aisle], focus: () => 0.93, aperture: () => 0.02,
  },
  { // His.
    at: 26.4, ...inside, hop: 2400, tod: () => 0.34, fov: () => 28, shake: () => 0.0014,
    eye: path([[26.4, [0.72, 2.52, -0.48]], [28.8, [0.66, 2.52, -0.54]]]), look: () => [-0.3, 2.47, SEATS.window + 0.09], focus: () => 1.05, aperture: () => 0.02,
  },
  { // On her display.
    at: 28.8, ...inside, hop: 2880, screen: true, tod: () => 0.75, env: 1, shake: () => 0.0006,
    fov: track([[28.8, 34], [31.2, 30]]),
    eye: track([[28.8, [-0.36, 2.42, -0.14]], [31.4, screenEye(0.415)]]), look: track([[28.8, [0.15, 2.12, -0.5]], [31.4, SCREEN_AT]]),
    focus: track([[28.8, 0.62], [31.4, 0.415]]), aperture: track([[28.8, 0.016], [31, 0.004]]),
  },
  { // He hears it.
    at: FLIP, ...inside, hop: 480, tod: () => 1.35, env: 2, fov: track([[33.6, 28], [36, 25]]), shake: () => 0.0014,
    eye: path([[33.6, [0.7, 2.53, -0.6]], [36, [0.64, 2.53, -0.66]]]), look: () => [-0.3, 2.505, SEATS.window + 0.05], focus: () => 0.96, aperture: () => 0.02,
  },
  { // Both do, and see him race the train: number 41, whom she steered through the woods a moment ago.
    at: 36, ...inside, hop: RACE, tod: track([[36, 1.5], [38.6, 2]]), env: 2, fov: track([[36, 40], [40.8, 36]]), shake: () => 0.0016,
    eye: path([[36, [0.62, 2.58, 0.62]], [40.8, [0.44, 2.3, 0.44]]]), look: path([[36, [-0.32, 2.38, -0.9]], [40.8, [-0.22, 2.5, -1.2]]]), focus: () => 1.5, aperture: () => 0.0032,
  },
  { // He jumps over them, from behind the train to this side of it.
    at: 40.8, ...outside, env: 2, hop: RACE, open: true, cabin: true, tod: () => 2, fov: () => 44, shake: () => 0.004,
    eye: () => [12, 2.4, 14.5], look: (t) => { const [x, y, z] = rider(t); return [x * 0.6 + 2.5, 4.6 + (y - 2) * 0.38, z * 0.35]; },
  },
  { // And lands, seen as in her game.
    at: 44.4, ...outside, env: 2, hop: RACE, tod: () => 2, fov: track([[44.4, 48], [48, 52]]), shake: (t) => 0.006 + 0.05 * Math.exp(-(((t - 45.05) / 0.25) ** 2)),
    eye: (t) => { const [x, y, z] = rider(t), [, late] = rider(t - 0.14); return [x - 4.6, (y + late) / 2 + 2, z - 1.1]; }, look: (t) => { const [x, y, z] = rider(t), [, late] = rider(t - 0.14); return [x + 5, (y + late) / 2 + 0.75, z + 2.5]; },
  },
  { // And here the page begins.
    at: 48, ...inside, hop: 1920, tod: () => 1.8, env: 2, fov: track([[48, 34], [49.8, 34], [52.6, 37]]), shake: track([[49.8, 0.0014], [52.6, 0]]),
    eye: path([[48, [1.34, 2.5, 0.2]], [END, [1.16, 2.49, 0.02]]]), look: () => [-0.35, 2.36, -0.8], focus: track([[48, 1.7], [END, 1.52]]), aperture: () => 0.02,
  },
];

const titleShot = {
  ...outside, hop: 608, fov: () => 38, tod: () => 0,
  eye: (t) => [118 + Math.sin(t * 0.09) * 5, 6 + Math.sin(t * 0.13) * 1.2, 28 + Math.sin(t * 0.07) * 3], look: () => [60, 2.4, 0],
};

/** Holds still behind the page: only the world outside, the light and the display move. */
const heroShot = {
  ...inside, hop: 1920, tod: () => 1.8, env: 2, fov: () => 37,
  eye: () => [1.16, 2.49, 0.02], look: () => [-0.35, 2.36, -0.8], focus: () => 1.52, aperture: () => 0.02,
};

// What the two of them do. Turning to the left is positive; the window is to the left.
const key = (fallback) => (list) => track([[0, fallback], ...list]);
const acting = {
  her: {
    yaw: key(0)([[21.6, 0], [24, 0], [27, 0], [27.5, 0.75], [28.8, 0.8], [33.6, 0.5], [36, 0.62], [37.4, 0.62], [38.4, 1.02], [40.8, 1.08], [47.9, 0.55], [48, 0.5], [49.6, 0.5], [51, 0.06], [END, 0.04]]),
    pitch: key(0.2)([[24, 0.18], [25.2, 0.1], [27, 0.14], [27.5, 0], [33.6, 0], [37.4, 0], [38.4, -0.1], [40.8, -0.12], [48, 0], [49.6, 0], [51, 0.16], [END, 0.17]]),
    smile: key(0.25)([[23, 0.35], [24.4, 0.35], [25.2, 0.95], [28.8, 0.9], [33.6, 0.9], [38.4, 0.7], [40.8, 0.85], [48, 1], [51, 0.95], [END, 0.95]]),
    brow: key(0)([[24.4, 0], [25, 0.75], [26, 0.35], [27, 0.3], [28.8, 0.5], [37.4, 0.3], [38.6, 0.85], [40.8, 0.7], [48, 0.4], [END, 0.3]]),
    jaw: key(0)([[24.5, 0], [25, 0.2], [26.2, 0.08], [28.8, 0.12], [37.6, 0.1], [38.6, 0.28], [40.8, 0.2], [48, 0.16], [50, 0.1]]),
    lean: key(0)([[24.4, 0], [25.4, 0.05], [27, 0.04], [36, 0], [38.4, 0.03], [48, 0]]),
  },
  him: {
    yaw: key(0.55)([[21.6, 0.5], [24, 0.55], [26.4, 0.62], [27.7, 0.6], [28.3, -0.62], [28.8, -0.66], [33.6, -0.3], [34.4, -0.12], [36, -0.45], [37.4, -0.5], [38.2, 0.72], [40.8, 0.8], [47.9, -0.5], [48, -0.45], [49.8, -0.45], [51.2, -0.2], [END, -0.22]]),
    pitch: key(0.05)([[26.4, 0.04], [28.3, 0], [33.6, 0.1], [34.4, -0.03], [37.4, 0], [38.2, -0.08], [48, 0], [49.8, 0], [51.2, 0.16], [END, 0.17]]),
    smile: key(0)([[26.4, 0], [28.1, 0], [28.8, 0.3], [33.6, 0.1], [34, 0.15], [34.7, 0.9], [36, 1], [37.8, 0.7], [40.8, 0.8], [48, 1], [END, 0.95]]),
    brow: key(0)([[26.4, 0], [28.1, 0], [28.6, 0.5], [33.62, 0.1], [33.95, 0.95], [35, 0.5], [36, 0.4], [37.8, 0.5], [38.5, 0.9], [40.8, 0.7], [48, 0.55], [END, 0.5]]),
    jaw: key(0)([[33.65, 0], [34, 0.24], [35, 0.12], [36, 0.14], [38.4, 0.3], [40.8, 0.2], [48, 0.12], [50, 0.09]]),
    lean: key(0)([[33.6, 0], [36, 0.03], [48, 0.07], [END, 0.08]]),
  },
};

/** When the sound reaches him: 0 before the switch, 1 after. */
export const shared = (t) => smooth(FLIP, FLIP + 0.25, t);

/** Everything that depends on film time. `clock` runs on through loops and drives idle motion; `weight` compares how demanding a shot is. */
export function compose(mode, t, clock) {
  const shot = mode === 'title' ? titleShot : mode === 'hero' ? heroShot : shots.findLast((s) => t >= s.at) ?? shots[0];
  const s = mode === 'film' ? t : clock;
  const get = (name, fallback) => (typeof shot[name] === 'function' ? shot[name](s) : shot[name] ?? fallback);
  const act = mode === 'title' ? 0 : mode === 'hero' ? END : t;
  const indoors = get('inside', shot.train === false);
  const state = {
    eye: get('eye'), look: get('look'), fov: get('fov'), focus: get('focus', 10), aperture: get('aperture', 0), ao: shot.ao,
    tod: get('tod'), env: shot.env, shake: get('shake', 0), hop: shot.hop, inside: indoors, cabin: shot.cabin, train: shot.train && !indoors, open: shot.open,
    mirror: indoors ? 0 : shot.mirror, screen: !!shot.screen, weight: shot.screen ? 2 : indoors ? 1.5 : 1, wide: !!shot.train && !shot.open, cut: shot.at ?? mode,
    travel: clock * SPEED + 24 + shot.hop,
    // From here on, the rider from her game is out there. On the page he comes by
    // whenever the train passes his ridge; his lamp would become a large bright disc in the blur there.
    race: mode === 'hero' ? { shift: -5, dazzle: 0.05 } : mode === 'film' && t >= 36 ? { shift: 0, dazzle: 1 } : null, shared: mode === 'title' ? 0 : shared(act),
    // The switch sends a wave of light through the coach.
    flash: mode === 'film' && t >= FLIP ? Math.exp(-(t - FLIP) * 1.7) : 0,
  };
  state.act = Object.fromEntries(Object.entries(acting).map(([who, a]) => [who, Object.fromEntries(Object.entries(a).map(([name, f]) => [name, f(act)]))]));
  return state;
}
