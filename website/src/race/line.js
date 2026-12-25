// Where the rider from her game races the train, as plain math shared by the worker that builds the ridge and the page.
// `x` counts the meters of the landscape along the line, as in scenery.js; the rails are at height 0 and at z = 0.

export const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Both ridges: from, to, and where their crest is. The first is on the passengers' side, the second across the line. */
export const ridges = [{ from: 1890, to: 2334, z: -9 }, { from: 2424, to: 2502, z: -9 }, { from: 2822, to: 3125, z: 9 }];
/** Two jumps: over a gap in the ridge, and over the train. `rise` is how far the arc is above the straight way. */
const jumps = [{ from: 2334, to: 2430, rise: 1.7, run: 34, kick: 0.75 }, { from: 2502, to: 2830, rise: 6.3, run: 46, kick: 1.5 }];

/** Height of the trail on the crest. */
export function crest(x) {
  let y = 1.05 + 0.42 * Math.sin(x * 0.037) + 0.2 * Math.sin(x * 0.071 + 1);
  for (const { from, run, kick } of jumps) if (x <= from + 4) y += kick * Math.max(0, 1 - Math.max(0, from - x) / run) ** 2;
  return y;
}

/** The way over the ground and through the air. */
function way(x) {
  const jump = jumps.find(({ from, to }) => x > from && x < to);
  if (!jump) return { y: crest(x), z: x < 2600 ? -9 : 9, u: 0 };
  const { from, to, rise } = jump, u = (x - from) / (to - from), a = crest(from), b = crest(to);
  return { y: a + (b - a) * u + 4 * rise * u * (1 - u), z: from > 2400 ? -9 + 18 * smooth(0.1, 0.9, u) : -9, u, big: from > 2400 };
}

/** The rider at a place: position, how it is turned, how much it flies (0 to 1) and how hard the ground presses. */
export function ride(x) {
  const e = 1.5, at = way(x), a = way(x - e), b = way(x + e), slope = (b.y - a.y) / (2 * e), flying = at.u ? smooth(0, 0.05, at.u) * smooth(1, 0.95, at.u) : 0;
  // In the air, more than the slope of the arc: up at the lip, down for the landing. Over the train, the bike is thrown sideways.
  const whip = at.big ? smooth(0.06, 0.42, at.u) * smooth(0.94, 0.6, at.u) : 0;
  const since = Math.min(...jumps.map(({ to }) => (x >= to ? x - to : 1e3))), before = Math.min(...jumps.map(({ from }) => (x <= from ? from - x : 1e3)));
  return {
    y: at.y, z: at.z, flying, whip, since,
    pitch: Math.atan(slope) * (1 + flying * 2.2), turn: -Math.atan((b.z - a.z) / (2 * e)) + whip * 0.42, lean: whip * 0.5 + 0.05 * Math.sin(x * 0.021),
    press: 0.13 * Math.exp(-(((since - 9) / 11) ** 2)) + 0.1 * Math.exp(-(((before - 16) / 14) ** 2)),
  };
}

/** How far the rider is ahead of the middle coach while the train is at a place. He comes up from behind, stays level for a while and overtakes. */
const places = [[2060, -22], [2200, -10], [2270, -5.6], [2350, -3], [2420, -1.9], [2485, -0.8], [2560, 3], [2800, 11], [3060, 17]];
export function lead(x) {
  const i = places.findIndex(([at]) => at > x);
  if (i === 0) return places[0][1] - (places[0][0] - x) * 0.1;
  if (i < 0) return places.at(-1)[1];
  // Smooth through all of them, without stopping.
  const slope = (k) => { const a = places[Math.max(0, k - 1)], b = places[Math.min(places.length - 1, k + 1)]; return (b[1] - a[1]) / (b[0] - a[0]); };
  const [x0, y0] = places[i - 1], [x1, y1] = places[i], h = x1 - x0, u = (x - x0) / h, v = 1 - u;
  return y0 * (1 + 2 * u) * v * v + y1 * (3 - 2 * u) * u * u + h * (slope(i - 1) * u * v * v - slope(i) * u * u * v);
}
/** While the train is between these, there is something to see of him. */
export const span = [1750, 3200];
