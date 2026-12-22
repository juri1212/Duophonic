// His look, on top of the two Rocketbox avatars he is made from: face, skin, haircut and shirt. Used by build-characters.mjs.
import { Ray } from 'three';
import { V, dice, followShape, inBox, near, slimArms, smooth } from './mesh.mjs';

const mix = (a, b, t) => a + (b - a) * t;
const luma = (data, i) => 0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2];

// ---- Skin, eyes and shirt

/** Fair skin with a little pink instead of the tan. Head and body share it, so that the neck has no seam. */
function fair(data, i) {
  const [r, , b] = [data[i], data[i + 1], data[i + 2]], amount = smooth(0.12, 0.26, (r - b) / Math.max(r, 1)) * smooth(60, 120, r);
  // The more orange a spot is, the more of it goes.
  const orange = smooth(0.34, 0.55, (r - b) / Math.max(r, 1));
  [0.94, 0.95 + 0.04 * orange, 1.02 + 0.14 * orange].forEach((k, c) => { data[i + c] = Math.min(255, data[i + c] * (1 + (k - 1) * amount)); });
}

/** A polygon as a soft mask over a picture: 1 inside, falling to 0 over `soft` pixels at its edge. */
function mask(points, w, h, soft) {
  const p = points.map(([x, y]) => [x * w, y * h]), [xs, ys] = [0, 1].map((k) => p.map((q) => q[k]));
  const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map(Math.round), wide = box[2] - box[0], m = new Float32Array(wide * (box[3] - box[1]));
  for (let y = box[1]; y < box[3]; y++) {
    for (let x = box[0]; x < box[2]; x++) {
      let inside = false, d = Infinity;
      for (let k = 0; k < p.length; k++) {
        const [ax, ay] = p[k], [bx, by] = p[(k + 1) % p.length];
        if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
        const t = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
        d = Math.min(d, Math.hypot(ax + (bx - ax) * t - x, ay + (by - ay) * t - y));
      }
      if (inside) m[(y - box[1]) * wide + x - box[0]] = smooth(0, soft, d);
    }
  }
  return { box, m };
}

/** Skin instead of what is inside a polygon: the tone flows in from its edge, `pores` is where the detail comes from. `open(x, y)`: parts of the edge whose tone doesn't count, like hair. */
function heal(data, w, h, points, soft, pores, open = () => false) {
  const { box: [left, top, right, bottom], m } = mask(points, w, h, soft), step = 6;
  const gw = Math.ceil((right - left) / step) + 4, gh = Math.ceil((bottom - top) / step) + 4;
  const blur = (x, y, c, r = step) => { let sum = 0, n = 0; for (let j = -r; j <= r; j += 3) for (let i = -r; i <= r; i += 3) { sum += data[((Math.round(y) + j) * w + Math.round(x) + i) * 3 + c]; n++; } return sum / n; };
  const tone = Array.from({ length: gw * gh }, () => null), fixed = new Uint8Array(gw * gh);
  const place = (k) => [left + (k % gw - 2) * step, top + (Math.floor(k / gw) - 2) * step];
  for (let k = 0; k < tone.length; k++) {
    const [x, y] = place(k), inside = x >= left && x < right && y >= top && y < bottom && m[(y - top) * (right - left) + x - left] > 0;
    if (!inside && !open(x / w, y / h)) { tone[k] = [0, 1, 2].map((c) => blur(x, y, c)); fixed[k] = 1; }
  }
  const known = tone.filter(Boolean), average = [0, 1, 2].map((c) => known.reduce((sum, t) => sum + t[c], 0) / known.length);
  for (let k = 0; k < tone.length; k++) tone[k] ??= [...average];
  for (let pass = 0; pass < 500; pass++) {
    for (let k = 0; k < tone.length; k++) {
      if (fixed[k]) continue;
      const around = [k % gw ? k - 1 : k + 1, k % gw < gw - 1 ? k + 1 : k - 1, k >= gw ? k - gw : k + gw, k < gw * (gh - 1) ? k + gw : k - gw];
      for (let c = 0; c < 3; c++) tone[k][c] = around.reduce((sum, a) => sum + tone[a][c], 0) / 4;
    }
  }
  const [px, py, pw, ph] = [pores[0] * w, pores[1] * h, pores[2] * w, pores[3] * h].map(Math.round), copy = Buffer.from(data);
  const fold = (x, size) => { const r = x % (size * 2); return r < size ? r : size * 2 - 1 - r; };
  const smoothed = (x, y, c) => { let sum = 0, n = 0; for (let j = -4; j <= 4; j += 2) for (let i = -4; i <= 4; i += 2) { sum += copy[((y + j) * w + x + i) * 3 + c]; n++; } return sum / n; };
  for (let y = top; y < bottom; y++) {
    for (let x = left; x < right; x++) {
      const amount = m[(y - top) * (right - left) + x - left];
      if (!amount) continue;
      const gx = (x - left) / step + 2, gy = (y - top) / step + 2, a = Math.floor(gx), b = Math.floor(gy), [u, v] = [gx - a, gy - b];
      const sx = px + fold(x - left, pw), sy = py + fold(y - top, ph), i = (y * w + x) * 3;
      for (let c = 0; c < 3; c++) {
        const at = (q, r) => tone[Math.min(gh - 1, r) * gw + Math.min(gw - 1, q)][c];
        const flat = mix(mix(at(a, b), at(a + 1, b), u), mix(at(a, b + 1), at(a + 1, b + 1), u), v);
        data[i + c] = mix(copy[i + c], Math.min(255, Math.max(0, flat + 0.7 * (copy[(sy * w + sx) * 3 + c] - smoothed(sx, sy, c)))), amount);
      }
    }
  }
}

/** Points in the head's picture are from a 1932 pixel view of it. */
const px = (...points) => points.map(([x, y]) => [x / 1932, y / 1932]);
/** From the ear up to where the fringe starts: no sideburns, his temples are cut short. */
const TEMPLE = px([540, 650], [552, 585], [572, 515], [600, 452], [634, 395], [668, 345], [710, 322], [752, 330], [750, 430], [722, 540], [690, 660], [672, 810], [566, 815], [548, 730]);
const FOREHEAD = px([690, 330], [740, 300], [860, 262], [965, 240], [1070, 262], [1192, 300], [1242, 330], [1190, 430], [1080, 440], [965, 430], [850, 440], [742, 430]);
/** Where the cord around the neck starts, across the picture. */
const CORD = [[0, 1120], [250, 1145], [385, 1185], [600, 1240], [800, 1268], [965, 1262], [1155, 1272], [1400, 1228], [1555, 1178], [1700, 1150], [1932, 1110]].map(([x, y]) => [x / 1932, y / 1932]);
const PORES = [0.365, 0.31, 0.075, 0.085];

const mirrored = (points) => points.map(([x, y]) => [1 - x, y]);

export function retouchHead({ data, info: { width: w, height: h } }) {
  // Without the cord, and skin down to the edge of the neck.
  for (let x = 0; x < w; x++) {
    const k = Math.min(CORD.length - 2, CORD.findLastIndex(([at]) => at <= x / w)), [[a, p], [b, q]] = [CORD[k], CORD[k + 1]];
    const y0 = Math.round(mix(p, q, (x / w - a) / (b - a)) * h);
    if (x / w < 0.13 || x / w > 0.82) continue;
    for (let y = y0; y < y0 + 190 && y < h; y++) {
      const from = ((y0 - 1 - Math.round((y - y0) * 0.35)) * w + x) * 3;
      if (x / w > 0.17 || y / h < 0.66) for (let c = 0; c < 3; c++) data[(y * w + x) * 3 + c] = data[from + c];
    }
  }
  const hair = (u, v) => { const i = (Math.min(h - 1, Math.max(0, Math.round(v * h))) * w + Math.min(w - 1, Math.round(u * w))) * 3; return luma(data, i) < 118 || v < 0.27; };
  heal(data, w, h, TEMPLE, 46, PORES, hair);
  heal(data, w, h, mirrored(TEMPLE), 46, [1 - PORES[0] - PORES[2], PORES[1], PORES[2], PORES[3]], hair);
  // A clear chin and forehead; two moles.
  heal(data, w, h, px([868, 862], [905, 842], [1025, 842], [1062, 862], [1056, 925], [1010, 948], [920, 948], [874, 925]), 34, PORES);
  for (const [x, y] of [[1163, 772], [1222, 912]]) heal(data, w, h, px([x - 14, y - 14], [x + 14, y - 14], [x + 14, y + 14], [x - 14, y + 14]), 6, PORES);

  const eye = [0.19, 0.855, 0.36, 1], mouth = [0, 0.58, 0.2, 1], copy = Buffer.from(data);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = x / w, v = y / h, i = (y * w + x) * 3;
      if (inBox(u, v, eye)) {
        // Brown instead of grey, only the iris.
        const r = Math.hypot(u - 0.2629, v - 0.9327), iris = 1 - smooth(0.0165, 0.0195, r);
        [0.78, 0.53, 0.37].forEach((k, c) => { data[i + c] *= 1 + (k - 1) * iris; });
        // The rim of the eyeball is bright red in the picture and would shine through at the lids.
        const red = smooth(0.35, 0.6, (copy[i] - copy[i + 2]) / Math.max(copy[i], 1)) * smooth(0.03, 0.04, r);
        [150, 118, 108].forEach((k, c) => { data[i + c] += (k - data[i + c]) * red; });
        continue;
      }
      if (inBox(u, v, mouth) && v > 0.6 && !(u > 0.13 && v < 0.645)) {
        // Teeth as white as they are in good light.
        const tooth = smooth(80, 130, copy[i + 1]) * (1 - smooth(0.3, 0.42, (copy[i] - copy[i + 1]) / Math.max(copy[i], 1)));
        [1.16, 1.2, 1.26].forEach((k, c) => { data[i + c] = Math.min(245, data[i + c] * (1 + (k - 1) * tooth)); });
        continue;
      }
      // Darker, fuller brows.
      const brow = Math.max(...[u, 1 - u].map((s) => smooth(0.382, 0.4, s) * (1 - smooth(0.468, 0.48, s)))) * smooth(0.232, 0.24, v) * (1 - smooth(0.258, 0.268, v));
      if (brow) {
        let from = i;
        for (let k = -5; k <= 5; k++) { const j = i + k * w * 3; if (luma(copy, j) < luma(copy, from)) from = j; }
        for (let c = 0; c < 3; c++) data[i + c] = mix(copy[i + c], copy[from + c], 0.16 * brow) * (1 - 0.2 * brow * (1 - smooth(70, 130, luma(copy, from))));
      }
      fair(data, i);
      // Lips closer to the color of the skin.
      const lip = inBox(u, v, [0.44, 0.385, 0.56, 0.43]) ? smooth(0.32, 0.42, (copy[i] - copy[i + 1]) / Math.max(copy[i], 1)) * smooth(0.44, 0.455, u) * smooth(0.56, 0.545, u) : 0;
      [0.93, 1.04, 0.98].forEach((k, c) => { data[i + c] *= 1 + (k - 1) * lip; });
    }
  }
}

/** The relief of what is gone goes too: sideburns, wisps on the forehead, the cord. */
export function retouchHeadRelief({ data, info: { width: w, height: h } }) {
  const flat = (x, y, amount) => { const i = (y * w + x) * 3; [128, 128, 255].forEach((k, c) => { data[i + c] = mix(data[i + c], k, amount); }); };
  for (const area of [TEMPLE, mirrored(TEMPLE), FOREHEAD]) {
    const { box: [left, top, right, bottom], m } = mask(area, w, h, 30);
    for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) flat(x, y, 0.92 * m[(y - top) * (right - left) + x - left]);
  }
  for (let y = Math.round(0.575 * h); y < 0.74 * h; y++) for (let x = Math.round(0.13 * w); x < 0.86 * w; x++) flat(x, y, smooth(0.575, 0.6, y / h));
}

/** The same for the neckline of the shirt below, which is skin now. */
export function retouchBodyRelief({ data, info: { width: w, height: h } }) {
  for (let y = Math.round(0.876 * h); y < h; y++) for (let x = Math.round(0.43 * w); x < 0.57 * w; x++) [128, 128, 255].forEach((k, c) => { data[(y * w + x) * 3 + c] = k; });
}

/** Dyes his light blue shirt pale pink, and shows skin at the neck instead of the shirt below it. */
export function retouchBody({ data, info: { width: w, height: h } }) {
  const copy = Buffer.from(data);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 3, u = x / w, v = y / h, [r, g, b] = [copy[i], copy[i + 1], copy[i + 2]];
      if (inBox(u, v, [0.43, 0.875, 0.57, 1])) {
        const from = (Math.round((0.755 + (v - 0.875) * 0.55) * h) * w + Math.round((0.1 + (u - 0.43) * 0.6) * w)) * 3;
        const chest = smooth(0.875, 0.88, v) * smooth(0.43, 0.434, u) * (1 - smooth(0.566, 0.57, u)) * (1 - smooth(22, 34, b - r));
        for (let c = 0; c < 3; c++) data[i + c] = mix(copy[i + c], copy[from + c] * [1.05, 1.11, 1.12][c], chest);
        if (chest) { fair(data, i); continue; }
      }
      const blue = smooth(6, 26, b - r) * smooth(48, 90, b), shade = (r + g + b) / 3 / 168;
      if (blue) [228, 189, 198].forEach((k, c) => { data[i + c] = mix(data[i + c], Math.min(255, k * shade ** 0.8), blue); });
      else fair(data, i);
    }
  }
}

// ---- Face

/**
 * Where points of the face go, in centimeters; he looks towards +z and his left is +x. Measured against a photo.
 * Between them the face follows smoothly. Points off the middle count for both sides.
 */
const FACE = [
  // Inner brows low and close to the eyes, straight.
  [[1.6, 169.8, 12.2], [-0.05, -0.22, 0.12]], [[3.8, 170.55, 11.7], [0, -0.3, 0.12]], [[5.7, 169.8, 9.95], [0, -0.05, 0]],
  // The eyes stay where the bones turn them.
  [[1.82, 168.3, 11.1], [0, 0, 0]], [[4.67, 168.55, 10.64], [0, 0, 0]], [[3.2, 169.2, 11.5], [0, -0.03, 0]], [[3.2, 167.9, 11.3], [0, 0.03, 0]], [[3.2, 166.8, 11.2], [0, 0.12, 0.05]],
  // A shorter, straight nose.
  [[0, 168.6, 12.3], [0, 0, 0.12]], [[0, 166.8, 13.4], [0, 0.2, 0.12]], [[0, 165.1, 14.6], [0, 0.46, -0.12]], [[1.82, 163.75, 12.3], [-0.2, 0.55, -0.05]], [[0, 163.3, 12.84], [0, 0.56, -0.1]],
  // Mouth.
  [[0, 161.6, 12.9], [0, 0.52, 0]], [[0, 159.6, 12.5], [0, 0.56, -0.16]], [[2.93, 160.66, 11.23], [0.12, 0.48, 0]],
  // A strong chin, further from the mouth, and a lean jaw.
  [[0, 158.79, 12], [0, 0.42, 0.12]], [[0, 157.1, 12.03], [0, 0.14, 0.5]], [[0, 155.9, 11.43], [0, 0.12, 0.5]], [[2.2, 156.6, 11], [-0.22, 0.08, 0.35]],
  [[6.9, 161.3, 3.83], [-0.42, 0, 0]], [[5.6, 158.6, 7], [-0.55, 0.1, 0.12]], [[5.6, 163.6, 8.6], [-0.3, 0.2, 0]], [[6.6, 166.5, 6.6], [-0.1, 0.05, 0]],
  // Ears a little larger, further back.
  [[8.2, 168.95, 0.46], [0.22, 0.3, -0.45]], [[7.05, 162.9, 2.12], [0, 0, -0.2]], [[7.46, 165.95, 2.8], [0, 0, -0.2]], [[8, 167, -1], [0.3, 0.1, -0.5]],
  // The rest of the head holds still.
  [[0, 173, 12], [0, 0, 0]], [[4.5, 173, 10.5], [0, 0, 0]], [[6.5, 175, 6.9], [0, 0, 0]], [[0, 181.4, 2], [0, 0, 0]], [[6.5, 178, 0], [0, 0, 0]], [[0, 172, -10], [0, 0, 0]], [[6, 168, -7], [0, 0, 0]], [[0, 160, -8], [0, 0, 0]],
  [[5.5, 157, 0], [-0.15, 0, 0]], [[0, 154, 6], [0, 0, 0]], [[5, 152, 2], [0, 0, 0]], [[0, 149, 5], [0, 0, 0]], [[0, 151, -7], [0, 0, 0]], [[7, 149, 0], [0, 0, 0]],
];

/** The smoothest field through given moves at given points: a thin-plate spline. */
function warp(pairs) {
  const points = pairs.flatMap(([[x, y, z], [a, b, c]]) => (x ? [[[x, y, z], [a, b, c]], [[-x, y, z], [-a, b, c]]] : [[[x, y, z], [a, b, c]]]));
  const n = points.length, size = n + 4, rows = [];
  const base = ([x, y, z]) => [1, x / 10, (y - 165) / 10, z / 10], gap = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) / 10;
  for (let i = 0; i < n; i++) rows.push([...points.map(([q]) => gap(points[i][0], q) + (0)), ...base(points[i][0]), ...points[i][1]]);
  for (let k = 0; k < 4; k++) rows.push([...points.map(([q]) => base(q)[k]), 0, 0, 0, 0, 0, 0, 0]);
  for (let c = 0; c < size; c++) {
    let best = c;
    for (let r = c; r < size; r++) if (Math.abs(rows[r][c]) > Math.abs(rows[best][c])) best = r;
    [rows[c], rows[best]] = [rows[best], rows[c]];
    for (let r = 0; r < size; r++) {
      if (r === c) continue;
      const f = rows[r][c] / rows[c][c];
      if (f) for (let k = c; k < size + 3; k++) rows[r][k] -= f * rows[c][k];
    }
  }
  const solved = rows.map((row, r) => [0, 1, 2].map((k) => row[size + k] / row[r]));
  return (p) => {
    const at = p.toArray(), terms = [...points.map(([q]) => gap(at, q)), ...base(at)], out = [0, 0, 0];
    terms.forEach((t, i) => { for (let k = 0; k < 3; k++) out[k] += t * solved[i][k]; });
    return V(...out);
  };
}

/** What his smile adds to the avatar's; `low` is 1 on everything that hangs on the jaw. The way it goes: the corners go out, up and back, the lips lie flat on the teeth and clear the upper ones, cheeks lift. */
function grin(p, side, low) {
  const s = p.x * side, out = V(0, 0, 0);
  if (p.z < 4 || p.y < 154 || p.y > 169) return out;
  const half = smooth(-1.4, 1.4, s), corner = near(p, [side * 3.05, 161.2, 11], [1.45, 1.3, 2.8]);
  out.x += side * 0.42 * corner; out.y += 0.62 * corner; out.z -= 0.55 * corner;
  // Lips stretch along with their corners.
  const lips = Math.exp(-(((p.y - 161.1) / 1.6) ** 4)) * smooth(8.5, 11, p.z) * half * (1 - corner);
  out.x += side * 0.2 * smooth(0, 2.6, s) * lips; out.z -= 0.18 * lips;
  const upper = (1 - low) * smooth(160.4, 161, p.y) * smooth(163.7, 162.3, p.y) * Math.exp(-((s / 3) ** 4)) * smooth(8.5, 11, p.z) * half, lower = low * smooth(158.7, 159.8, p.y) * Math.exp(-((s / 2.8) ** 4)) * smooth(8.5, 11, p.z) * half;
  out.y += 0.56 * upper; out.z -= 0.16 * upper;
  out.y += ((161.1 - p.y) * 0.26 + 0.5 - 0.04 * smooth(0.4, 2.8, s)) * lower; out.z -= 0.24 * lower;
  // The fold runs from beside the nose to outside the mouth, and the cheek swells above it.
  const along = Math.min(1, Math.max(0, ((s - 2.3) * 1.7 + (164.2 - p.y) * 2.9) / (1.7 ** 2 + 2.9 ** 2))), off = Math.hypot(s - 2.3 - 1.7 * along, p.y - 164.2 + 2.9 * along);
  out.z -= 0.26 * Math.exp(-((off / 0.42) ** 2)) * Math.sin(Math.PI * (0.12 + 0.8 * along)) * smooth(8, 10, p.z);
  const cheek = near(p, [side * 4.45, 164.5, 10], [1.55, 1.5, 2.6]);
  out.y += 0.36 * cheek; out.z += 0.46 * cheek; out.x += side * 0.2 * cheek;
  return out;
}

/** Splits every triangle in four, bulged along the normals, so that outlines are round. The facial shapes are split along with it. */
function refine({ rest, normals, uv, joints, weight, morphs }, corners, ids, bulge) {
  const sums = new Map(), at = (i) => V(0, 0, 0).fromArray(rest, i * 3), keys = Object.keys(morphs);
  for (let k = 0; k < corners.length; k += 3) {
    const [a, b, c] = [0, 1, 2].map((j) => at(corners[k + j])), n = b.clone().sub(a).cross(c.clone().sub(a));
    for (let j = 0; j < 3; j++) { const id = ids[corners[k + j]]; sums.set(id, (sums.get(id) ?? V(0, 0, 0)).add(n)); }
  }
  sums.forEach((n) => n.normalize());
  const out = { rest: [], normals: [], uv: [], joints: [], weight: [], morphs: Object.fromEntries(keys.map((key) => [key, []])) };
  const corner = (i) => ({ q: at(i), out: V(0, 0, 0).fromArray(normals, i * 3), uv: [uv[i * 2], uv[i * 2 + 1]], mix: [0, 1, 2, 3].map((k) => [joints[i * 4 + k], weight[i * 4 + k]]), n: sums.get(ids[i]), moves: keys.map((key) => [0, 1, 2].map((k) => morphs[key][i * 3 + k])) });
  const between = (a, b) => {
    const m = a.q.clone().lerp(b.q, 0.5), add = [a, b].reduce((sum, { q, n }) => sum.addScaledVector(n, -m.clone().sub(q).dot(n) / 2), V(0, 0, 0)), bones = new Map();
    for (const [j, x] of [...a.mix, ...b.mix]) if (x) bones.set(j, (bones.get(j) ?? 0) + x / 2);
    return { q: m.addScaledVector(add, bulge), out: a.out.clone().add(b.out).normalize(), uv: a.uv.map((x, k) => (x + b.uv[k]) / 2), mix: [...bones].sort((x, y) => y[1] - x[1]).slice(0, 4), moves: a.moves.map((x, k) => x.map((d, c) => (d + b.moves[k][c]) / 2)) };
  };
  const push = ({ q, out: n, uv: t, mix: bones, moves }) => {
    out.rest.push(q.x, q.y, q.z); out.normals.push(n.x, n.y, n.z); out.uv.push(...t);
    for (let k = 0; k < 4; k++) { out.joints.push(bones[k]?.[0] ?? 0); out.weight.push(bones[k]?.[1] ?? 0); }
    moves.forEach((d, k) => out.morphs[keys[k]].push(...d));
  };
  for (let k = 0; k < corners.length; k += 3) {
    const [a, b, c] = [0, 1, 2].map((j) => corner(corners[k + j])), [ab, bc, ca] = [between(a, b), between(b, c), between(c, a)];
    [a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca].forEach(push);
  }
  return out;
}

// ---- Hair

/** Pictures of locks side by side in the hair's picture: dense ones, loose ones, and single hairs. */
const CELLS = Array.from({ length: 12 }, (_, k) => [(k % 6) / 6, Math.floor(k / 6) / 2, (k % 6 + 1) / 6, (Math.floor(k / 6) + 1) / 2]);
const DENSE = [0, 1, 2, 3, 4, 5, 6], LOOSE = [7, 8, 9], SINGLE = [10, 11];

/** Single hairs need less of a picture than they need sharp edges. */
export const hairPicture = { size: 1280, webp: { quality: 70, alphaQuality: 70 } };

/** Draws the locks, hair by hair from the lowest to the topmost. */
export function retouchStrands({ data, info: { width: w, height: h } }) {
  for (let i = 0; i < w * h; i++) data.set([76, 57, 43, 0], i * 4);
  const random = dice(23);
  for (const [n, [left, top, right, bottom]] of CELLS.entries()) {
    const single = SINGLE.includes(n), loose = LOOSE.includes(n), margin = 0.012 * w, x0 = left * w + margin, y0 = top * h + 6, wide = (right - left) * w - margin * 2, long = (bottom - top) * h - 12;
    const bundles = Array.from({ length: single ? 5 : loose ? 4 : 5 }, (_, k, all = single ? 5 : loose ? 4 : 5) => ({ at: (k + 0.25 + random() * 0.5) / all, tone: 0.86 + random() * 0.28, end: 0.82 + random() * 0.18, wave: random() * 6.3, swing: 0.03 + random() * 0.035, turns: 1.2 + random() * 1.3 }));
    const count = single ? 14 : loose ? 150 : 480;
    for (let hair = 0; hair < count; hair++) {
      const order = hair / count, a = single ? 0.05 + 0.9 * random() : 0.5 + 0.47 * (random() + random() + random() - 1.5) / 1.1, bundle = bundles.reduce((m, q) => (Math.abs(q.at - a) < Math.abs(m.at - a) ? q : m));
      const rim = Math.min(a, 1 - a) * 2, stray = single || random() < 0.07;
      const from = single ? random() * 0.3 : random() * 0.04, to = Math.min(1, bundle.end * (0.62 + 0.38 * Math.sqrt(random())) * (0.86 + 0.14 * Math.min(1, rim * 4)));
      const tone = bundle.tone * mix(0.66, 1.08, order) * (0.88 + random() * 0.24), gold = random() < 0.06 ? 1.18 : 1;
      const gather = (loose ? 0.62 : 0.5) * (stray ? 0.1 : 1), bend = random() * 6.3, sway = (random() - 0.5) * (stray ? 0.22 : 0.05), drift = (random() - 0.5) * (stray ? 0.3 : 0.1), thick = (single ? 0.8 : 0.5 + random() * 0.45) * (w / 2048);
      for (let y = Math.floor(from * long); y < to * long; y++) {
        const t = y / long, pull = gather * smooth(0.25, 1, t);
        const x = x0 + wide * Math.min(0.99, Math.max(0.01, a + (bundle.at - a) * pull + drift * (t - from) + sway * Math.sin(t * 7 + bend) + bundle.swing * Math.sin(t * bundle.turns * 6.3 + bundle.wave) * smooth(0, 0.3, t)));
        const shine = 1 + 0.12 * Math.sin(t * 11 + bundle.wave + a * 4), light = smooth(0.05, 0.95, t);
        const color = [[78, 110], [61, 87], [48, 68]].map(([c, d], k) => mix(c, d, light) * tone * shine * [gold, gold ** 0.9, gold ** 0.7][k]);
        const r = thick * Math.min(1, (to - t) * 9 + 0.2);
        for (let q = Math.floor(x - r - 0.5); q <= x + r + 0.5; q++) {
          const cover = Math.min(1, Math.max(0, r + 0.5 - Math.abs(q - x))), i = ((Math.floor(y0) + y) * w + q) * 4;
          if (!cover || q < x0 || q >= x0 + wide) continue;
          for (let k = 0; k < 3; k++) data[i + k] += (Math.min(255, color[k]) - data[i + k]) * cover;
          data[i + 3] = Math.max(data[i + 3], 255 * cover);
        }
      }
    }
  }
}

/** The middle of his head; from there, every direction meets the scalp once. */
const MIDDLE = V(0, 168.5, 0), CROWN = V(0.12, 1, -0.62).normalize();

/** How far the head reaches in every direction from its middle, ears left out. */
function skull(triangles) {
  const step = 5, columns = 360 / step, rows = 180 / step + 1, far = new Float32Array(columns * rows), ray = new Ray(MIDDLE, V(0, 0, 0)), hit = V(0, 0, 0);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      const up = (r * step - 90) * Math.PI / 180, turn = c * step * Math.PI / 180;
      ray.direction.set(Math.sin(turn) * Math.cos(up), Math.sin(up), Math.cos(turn) * Math.cos(up));
      for (const [p, q, s] of triangles) if (ray.intersectTriangle(p, q, s, false, hit)) far[r * columns + c] = Math.max(far[r * columns + c], hit.distanceTo(MIDDLE));
    }
  }
  // Where the ears were, and once more over everything so that hair lies on a soft shape.
  const fill = (soft) => {
    const was = far.slice();
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < columns; c++) {
        let sum = 0, n = 0;
        for (const [i, j, k] of [[0, 0, soft ? 2 : 0], [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1]]) {
          const x = was[Math.min(rows - 1, Math.max(0, r + i)) * columns + (c + j + columns) % columns];
          if (x && k) { sum += x * k; n += k; }
        }
        if (n && (soft || !was[r * columns + c])) far[r * columns + c] = sum / n;
      }
    }
  };
  for (let k = 0; k < 12; k++) fill(false);
  fill(true);
  return (u) => {
    const r = (Math.asin(Math.min(1, Math.max(-1, u.y))) * 180 / Math.PI + 90) / step, c = ((Math.atan2(u.x, u.z) * 180 / Math.PI + 360) % 360) / step;
    const a = Math.min(rows - 2, Math.floor(r)), b = Math.floor(c) % columns, at = (i, j) => far[i * columns + j % columns];
    return mix(mix(at(a, b), at(a, b + 1), c - Math.floor(c)), mix(at(a + 1, b), at(a + 1, b + 1), c - Math.floor(c)), r - a);
  };
}

/** Which way hair lies at a direction from the middle: away from the crown, forward on top, back above the ears. */
function lie(u) {
  const f = u.clone().multiplyScalar(u.dot(CROWN)).sub(CROWN).normalize();
  const side = smooth(0.55, 0.85, Math.abs(u.x)) * (1 - smooth(0.45, 0.7, u.y)), front = smooth(0.1, 0.6, u.z) * smooth(0.25, 0.6, u.y);
  f.z -= 0.75 * side * smooth(-0.6, 0.1, u.z); f.x += 0.28 * front;
  return f.addScaledVector(u, -f.dot(u)).normalize();
}

/**
 * The haircut: a mop of curls that falls forward over the forehead, short above the ears, long at the neck.
 * Every lock follows the scalp, stands off it and winds around its own path.
 */
function haircut(roots, reach, headBone, chestBone) {
  const random = dice(5), out = { rest: [], normals: [], uv: [], joints: [], weight: [], color: [], strand: [] };
  const push = ({ q, n, uv, tone, bones, along }) => {
    out.rest.push(q.x, q.y, q.z); out.normals.push(n.x, n.y, n.z); out.uv.push(...uv); out.color.push(...tone); out.strand.push(along.x, along.y, along.z, 0);
    for (let k = 0; k < 4; k++) { out.joints.push(bones[k]?.[0] ?? 0); out.weight.push(bones[k]?.[1] ?? 0); }
  };
  const layers = [
    { count: 170, base: 0.12, puff: 0.3, long: 0.8, wide: [2.6, 3.4], curl: 0.16, cells: DENSE, tone: 0.55 },
    { count: 210, base: 0.3, puff: 0.66, long: 0.95, wide: [1.7, 2.5], curl: 0.42, cells: DENSE, tone: 0.8 },
    { count: 300, base: 0.42, puff: 0.92, long: 1, wide: [1, 1.7], curl: 0.74, cells: [...DENSE.slice(4), ...LOOSE, ...LOOSE], tone: 1 },
    { count: 80, base: 0.36, puff: 0.8, long: 1, wide: [1.2, 1.9], curl: 0.6, cells: [...DENSE.slice(3), ...LOOSE], tone: 0.9, fringe: true },
    { count: 120, base: 0.46, puff: 1.02, long: 1.06, wide: [1.6, 2.6], curl: 0.75, cells: SINGLE, tone: 1.05 },
  ];
  for (const { count, base, puff, long, wide, curl, cells, tone, fringe } of layers) {
    for (const root of spread(fringe ? roots.filter((p) => p.z > 6 && p.y > 175) : roots, count, random)) {
      const u = root.clone().sub(MIDDLE).normalize(), top = smooth(0.35, 0.75, u.y), front = smooth(-0.1, 0.45, u.z) * top, side = smooth(0.6, 0.85, Math.abs(u.x)) * (1 - top), nape = smooth(-0.05, -0.45, u.y) * smooth(0, -0.4, u.z), back = smooth(0, -0.5, u.z) * (1 - top);
      if ((root.y < 172 && Math.abs(u.x) > 0.6 && u.z > -0.3) || (root.y < 161 && root.z > -4)) continue;
      const length = long * (0.82 + random() * 0.36) * (8.6 * top + (1 - top) * (4 * side + (1 - side) * mix(6.2, 5.4, nape)));
      const rise = puff * (0.75 + random() * 0.5) * (1 * top + 1.45 * front + (1 - top) * (0.5 * side + (1 - side) * 1.25));
      // It ends above the brows, above the ears and at the collar.
      const face = smooth(0.35, 0.75, u.z), above = smooth(0.4, 0.75, Math.abs(u.x)) * smooth(-0.5, -0.15, u.z);
      const low = mix(mix(156.2, 172.2, above), mix(173.2, 169.9, smooth(-0.7, 0, u.x)), face) + random() ** 1.5 * mix(2.6, 3.6, face);
      const step = 0.43, path = [], sway = random() * 1.2 - 0.6;
      const hook = (random() < 0.5 ? -1 : 1) * (0.6 + random()) * curl * mix(1.5, 2.3, front);
      const turn = 2.4 * Math.sin(u.x * 5 + 1) + 2.1 * Math.sin(u.z * 6 + u.y * 4) + random() * 2.2, wave = mix(4.8, 5.8, top) + random() * 2.4, swing = curl * (0.4 + random() * 0.8) * mix(0.6, 1, Math.max(top, nape, back));
      for (let s = 0; s <= length; s += step) {
        const far = reach(u), t = s / length;
        const height = base + rise * smooth(0, 0.42, t) * (1 - 0.22 * smooth(0.7, 1, t)) + nape * 0.9 * smooth(0.4, 1, t);
        const f = lie(u), b = f.clone().cross(u).normalize(), wind = turn + s / wave * Math.PI * 2 * (0.8 + 0.45 * t * t), r = swing * smooth(0.08, 0.8, t) * (1.2 + 0.5 * front * smooth(0.6, 1, t));
        const coil = b.clone().multiplyScalar(Math.cos(wind) * r).addScaledVector(u, (Math.sin(wind) + 0.35) * r).addScaledVector(b, hook * smooth(0.42, 1, t) ** 1.6).addScaledVector(u, Math.abs(hook) * 0.5 * smooth(0.6, 1, t) ** 2);
        const p = MIDDLE.clone().addScaledVector(u, far + height).add(coil);
        path.push({ p, u: u.clone(), b, height: height + coil.dot(u), coil });
        if (p.y < low && s > step * 4) break;
        u.addScaledVector(f, step / (far + height)).addScaledVector(b, sway * 0.02).normalize();
      }
      const last = path.length - 1;
      if (last < 4) continue;
      const cell = CELLS[cells[Math.floor(random() * cells.length)]], mirror = random() < 0.5, width = mix(...wide, random()) * mix(0.75, 1, Math.max(top, back)), roll = (random() - 0.5) * 0.9;
      const tint = 0.88 + random() * 0.24, warm = (random() - 0.5) * 0.08;
      const rows = path.map(({ p, u: up, b, height, coil }, k) => {
        const t = k / last, along = path[Math.min(k + 1, last)].p.clone().sub(path[Math.max(k - 1, 0)].p).normalize();
        const across = along.clone().cross(up).normalize().applyAxisAngle(along, roll).multiplyScalar(-1);
        const lean = up.clone().multiplyScalar(0.8).addScaledVector(coil, 0.75 / Math.max(0.3, swing)), wideHere = width * smooth(-0.35, 0.3, t) * (1 - 0.45 * smooth(0.45, 1, t));
        // Deep hair gets less light than the curls on top of it.
        const light = tone * tint * mix(0.5, 1, smooth(0.1, 1.9, height)) * mix(0.72, 1.08, smooth(0, 0.7, t));
        const turns = smooth(150, 157, p.y);
        return [-0.5, 0.5].map((c) => ({
          q: p.clone().addScaledVector(across, c * wideHere), n: lean.clone().addScaledVector(across, c * 0.9).normalize(),
          uv: [mix(cell[0] + 0.012, cell[2] - 0.012, (mirror ? -c : c) + 0.5), 1 - mix(cell[1] + 0.004, cell[3] - 0.004, t)],
          tone: [light * (1 + warm), light, light * (1 - warm), 1], bones: [[headBone, turns], [chestBone, 1 - turns]], along,
        }));
      });
      for (let k = 0; k < last; k++) { const [[a, b], [c, d]] = [rows[k], rows[k + 1]]; [a, b, c, b, d, c].forEach(push); }
    }
  }
  return out;
}

/** A number of points from many, spread evenly: each new one is the furthest from the others out of a few. */
function spread(points, count, random) {
  const picked = [];
  while (picked.length < count) {
    let best = null;
    for (let k = 0; k < 14; k++) {
      const p = points[Math.floor(random() * points.length)], d = Math.min(...picked.map((q) => q.distanceToSquared(p)), 1e9);
      if (!best || d > best.d) best = { p, d };
    }
    picked.push(best.p);
  }
  return picked;
}

/** Where hair grows, in the head's picture: the whole scalp down to the hairline, the ears and the nape. */
const SCALP = [px([20, 1010], [20, 60], [480, 5], [760, 20], [935, 205], [860, 262], [730, 290], [655, 335], [610, 420], [560, 500], [530, 570], [450, 565], [395, 640], [385, 780], [310, 880], [200, 960], [130, 1030])];
SCALP.push(mirrored(SCALP[0]));
const within = (u, v, points) => {
  let inside = false;
  for (let k = 0; k < points.length; k++) { const [ax, ay] = points[k], [bx, by] = points[(k + 1) % points.length]; if ((ay > v) !== (by > v) && u < ((bx - ax) * (v - ay)) / (by - ay) + ax) inside = !inside; }
  return inside;
};

/** Which corners hang together: the same number for all corners of a piece of the mesh. */
function pieces(corners, ids) {
  const parent = new Map(), root = (x) => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
  for (const i of corners) if (!parent.has(ids[i])) parent.set(ids[i], ids[i]);
  for (let k = 0; k < corners.length; k += 3) for (const j of [1, 2]) parent.set(root(ids[corners[k + j]]), root(ids[corners[k]]));
  return (i) => root(ids[i]);
}

export function style({ rest, normals, uv, joints, weight, groups, morphs, welded, materials, bones, places }) {
  const { ids } = welded, before = rest.slice();
  const at = (i) => V(0, 0, 0).fromArray(rest, i * 3), inUV = (i, box) => inBox(uv[i * 2], 1 - uv[i * 2 + 1], box);
  const corners = (part) => groups.filter((g) => materials[g.materialIndex] === part).flatMap((g) => Array.from({ length: g.count }, (_, i) => g.start + i));
  const head = corners('head'), body = corners('body');

  // The face with everything that hangs together with it, down to the back of the mouth. Teeth and tongue are pieces of their own and
  // move along as a whole; the eyeballs stay at their bones.
  const piece = pieces(head, ids), face = piece(head.reduce((m, i) => (rest[i * 3 + 2] > rest[m * 3 + 2] ? i : m)));
  const eyeball = (i) => piece(i) !== face && inUV(i, [0.19, 0.84, 0.36, 1]), inside = (i) => piece(i) !== face && !eyeball(i);
  const move = warp(FACE), bite = move(V(0, 160.6, 11.5));
  for (const i of head) { if (eyeball(i)) continue; const p = at(i); if (inside(i)) { p.x *= 1.1; p.add(bite); p.y -= 0.16; p.z += 0.1; } else p.add(move(p)); p.toArray(rest, i * 3); }

  for (const i of head) {
    if (eyeball(i) || inside(i)) continue;
    const p = at(i);
    for (const [key, side] of [['smileL', 1], ['smileR', -1]]) { const d = grin(p, side, smooth(-0.25, -0.9, morphs.jaw[i * 3 + 1])); [d.x, d.y, d.z].forEach((x, k) => { morphs[key][i * 3 + k] += x; }); }
  }

  // A slim build.
  slimArms({ rest, joints, weight, bones, places }, body, 0.1);
  for (const i of body) {
    const p = at(i), torso = smooth(24, 17, Math.abs(p.x)) * smooth(88, 100, p.y) * smooth(150, 143, p.y);
    p.x *= 1 - 0.07 * torso; p.z *= 1 - 0.08 * torso * smooth(135, 120, p.y); p.toArray(rest, i * 3);
  }

  // The front of the neck reaches up under the skin of the head, which ends lower on its own avatar.
  for (const i of body) {
    if (!inUV(i, [0.43, 0.88, 0.57, 0.927])) continue;
    const p = at(i), amount = smooth(152.5, 149.5, p.y);
    if (rest[i * 3 + 1] < 149.6) { p.y += 2.4 * amount; p.z -= 1.5 * amount * smooth(6, 3, Math.abs(p.x)); p.toArray(rest, i * 3); }
  }

  // Its lower edge lies on the chest instead of standing off it.
  const gap = [[0, 0.1], [0.84, 0.4], [1.8, 0.38], [3, 0.32], [3.5, 0.2], [4.6, 0]];
  for (const i of head) {
    const p = at(i), x = Math.abs(p.x), k = gap.findIndex(([to]) => x < to), [[a, p0], [b, p1]] = k > 0 ? [gap[k - 1], gap[k]] : [[0, 0], [1, 0]];
    if (piece(i) !== face || p.z < 1 || k < 1) continue;
    p.addScaledVector(V(p.x * 0.11, 0.38, 0.9).normalize(), -mix(p0, p1, (x - a) / (b - a)) * smooth(151.6, 149.5, p.y)).toArray(rest, i * 3);
  }

  followShape(normals, before, rest, welded);
  // Both pieces of skin catch the light the same way where they meet.
  const front = (i, amount) => { const p = at(i); V(0, 0, 0).fromArray(normals, i * 3).lerp(V(p.x * 0.11, 0.38, 0.9).normalize(), amount).normalize().toArray(normals, i * 3); };
  for (const i of head) if (piece(i) === face && rest[i * 3 + 2] > 1) front(i, smooth(153.5, 150.5, rest[i * 3 + 1]) * smooth(1, 3.5, rest[i * 3 + 2]));
  for (const i of body) if (inUV(i, [0.43, 0.885, 0.57, 1])) front(i, smooth(139, 145, rest[i * 3 + 1]) * smooth(1, 3.5, rest[i * 3 + 2]));

  const triangles = head.filter((_, k) => k % 3 === 0).filter((i) => !eyeball(i) && !inside(i) && !inUV(i, [0.205, 0.29, 0.285, 0.425]) && !inUV(i, [0.715, 0.29, 0.795, 0.425])).map((i) => [i, at(i), at(i + 1), at(i + 2)]);
  const random = dice(3), roots = [], areas = [];
  let area = 0;
  for (const [, a, b, c] of triangles) { area += b.clone().sub(a).cross(c.clone().sub(a)).length(); areas.push(area); }
  while (roots.length < 5000) {
    const pick = random() * area, [i, a, b, c] = triangles[areas.findIndex((x) => x > pick)];
    let [s, t] = [random(), random()];
    if (s + t > 1) [s, t] = [1 - s, 1 - t];
    const [u, v] = [0, 1].map((k) => uv[i * 2 + k] * (1 - s - t) + uv[(i + 1) * 2 + k] * s + uv[(i + 2) * 2 + k] * t);
    if (SCALP.some((area) => within(u, 1 - v, area))) roots.push(V(0, 0, 0).addScaledVector(a, 1 - s - t).addScaledVector(b, s).addScaledVector(c, t));
  }
  const hair = haircut(roots, skull(triangles.map(([, ...corners]) => corners)), bones.indexOf('Bip01_Head'), bones.indexOf('Bip01_Spine2'));
  const figure = { rest, normals, uv, joints, weight, morphs };
  const parts = [[refine(figure, body, ids, 0.75), 'body'], [refine(figure, head, ids, 0.6), 'head'], [hair, 'opacity']];
  let start = 0;
  const glue = (get) => Float32Array.from(parts.flatMap(([part]) => Array.from(get(part))));
  return {
    ...Object.fromEntries(['rest', 'normals', 'uv', 'joints', 'weight'].map((key) => [key, glue((part) => part[key])])),
    morphs: Object.fromEntries(Object.keys(morphs).map((key) => [key, glue((part) => part.morphs?.[key] ?? new Float32Array(part.rest.length))])),
    strand: glue((part) => part.strand ?? new Float32Array(part.rest.length / 3 * 4)),
    color: glue((part) => part.color ?? new Float32Array(part.rest.length / 3 * 4).fill(1)),
    groups: parts.map(([part, name]) => { const count = part.rest.length / 3; start += count; return { start: start - count, count, materialIndex: materials.indexOf(name) }; }),
  };
}
