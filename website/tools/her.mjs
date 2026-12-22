// Her look, on top of the Rocketbox avatar she is made from: colors, face and haircut. Used by build-characters.mjs.
import * as THREE from 'three';

export const smooth = (a, b, x) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };

const inBox = (u, v, [left, top, right, bottom]) => u > left && u < right && v > top && v < bottom;

/** Dyes dark brown hair chestnut: the lighter a strand already is, the more it gains. */
function chestnut(data, i, amount) {
  const light = smooth(18, 85, 0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2]);
  [[1.55, 0.8], [1.4, 0.7], [1.2, 0.45]].forEach(([k, gain], c) => { data[i + c] = Math.min(255, data[i + c] * (1 + (k + gain * light - 1) * amount)); });
}

/** A little sun on the skin. Head and body share it, so that the neck has no seam. */
function tan(data, i) {
  const r = data[i], amount = smooth(0.1, 0.24, (r - data[i + 2]) / Math.max(r, 1)) * smooth(95, 135, r);
  [0.98, 0.93, 0.88].forEach((k, c) => { data[i + c] *= 1 + (k - 1) * amount; });
}

/** Her hair, brows and skin; the white of the eyes and the inside of the mouth stay as they are. */
export function retouchHead({ data, info: { width: w, height: h } }) {
  const copy = Buffer.from(data), luma = (i) => 0.3 * copy[i] + 0.59 * copy[i + 1] + 0.11 * copy[i + 2];
  const eye = [0.19, 0.855, 0.33, 1], mouth = [0, 0.58, 0.2, 1], features = [0.38, 0.225, 0.62, 0.45], brows = [0.385, 0.232, 0.612, 0.266];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = x / w, v = y / h, i = (y * w + x) * 3;
      const flesh = inBox(u, v, mouth) && (copy[i] - copy[i + 1]) / Math.max(copy[i], 1) > 0.42;
      // Hazel instead of grey, only the iris.
      const iris = 1 - smooth(0.0165, 0.0195, Math.hypot(u - 0.2634, v - 0.9327));
      if (iris) [1, 0.76, 0.52].forEach((k, c) => { data[i + c] *= 1 + (k - 1) * iris; });
      // The rim of the eyeball is bright red in the picture and would shine through at the lids.
      if (inBox(u, v, eye)) {
        const red = smooth(0.35, 0.6, (copy[i] - copy[i + 2]) / Math.max(copy[i], 1)) * smooth(0.03, 0.04, Math.hypot(u - 0.2634, v - 0.9327));
        [150, 118, 108].forEach((k, c) => { data[i + c] += (k - data[i + c]) * red; });
      }
      if (inBox(u, v, eye) || flesh || (u < 0.14 && v > 0.6)) continue;
      if (inBox(u, v, brows)) {
        // Fuller brows: every pixel takes the darkest of its neighbors above and below.
        let from = i;
        for (let k = -5; k <= 5; k++) { const j = i + k * w * 3; if (luma(j) < luma(from)) from = j; }
        const edge = smooth(0.385, 0.4, u) * (1 - smooth(0.6, 0.612, u)) * smooth(0.232, 0.238, v) * (1 - smooth(0.258, 0.266, v));
        for (let c = 0; c < 3; c++) data[i + c] = copy[i + c] + (copy[from + c] - copy[i + c]) * 0.5 * edge;
      } else if (!inBox(u, v, features)) {
        // Around the forehead and at the parting only hair is dyed; the down between it and the skin gets darker, or it would turn orange.
        const down = inBox(u, v, [0.32, 0.12, 0.655, 0.3]) || inBox(u, v, [0.69, 0, 0.77, 0.12]);
        chestnut(data, i, 1 - (down ? smooth(45, 70, luma(i)) : smooth(55, 95, luma(i))));
        if (down) for (let c = 0; c < 3; c++) data[i + c] *= 1 - 0.35 * smooth(50, 75, luma(i)) * (1 - smooth(95, 135, luma(i)));
      }
      tan(data, i);
    }
  }
}

/** Random numbers that are the same on every run. */
function dice(seed) {
  return () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
}

/** The loose strands of her hair, and new ones in an empty part of the same picture; the lashes stay black. */
export function retouchStrands({ data, info: { width: w, height: h } }) {
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = x / w, v = y / h, i = (y * w + x) * 4;
      if (!inBox(u, v, [0.67, 0.62, 0.852, 0.96])) chestnut(data, i, 1);
      // Lashes at the lower lid are finer.
      else if (inBox(u, v, [0.67, 0.848, 0.735, 0.98]) || inBox(u, v, [0.8, 0.6, 0.87, 0.735])) data[i + 3] *= 0.62;
    }
  }
  const random = dice(11);
  for (const [n, [left, top, right, bottom]] of [...LOCKS, WISPS].entries()) {
    const wisps = n === LOCKS.length, x0 = left * w, y0 = top * h, wide = (right - left) * w, long = (bottom - top) * h;
    for (let y = Math.floor(y0); y < y0 + long; y++) for (let x = Math.floor(x0); x < x0 + wide; x++) data.set([102, 65, 41, 0], (y * w + x) * 4);
    const bundles = Array.from({ length: 6 }, (_, k) => ({ at: (k + 0.3 + random() * 0.4) / 6, tone: 0.91 + random() * 0.18, end: 0.84 + random() * 0.16 }));
    const count = wisps ? 60 : 900;
    for (let hair = 0; hair < count; hair++) {
      // Wisps get sparse towards the face; locks are dense and only their edges are loose.
      const a = wisps ? 0.04 + 0.9 * random() ** 1.9 : 0.05 + 0.9 * random(), bundle = bundles.reduce((m, q) => (Math.abs(q.at - a) < Math.abs(m.at - a) ? q : m));
      const rim = Math.min(a, 1 - a) * 2, from = wisps ? random() * 0.5 : 0, to = wisps ? Math.min(0.98, from + 0.25 + random() * 0.5) : Math.min(1, bundle.end * (0.8 + 0.2 * random()) * (0.86 + 0.14 * Math.min(1, rim * 3)));
      const tone = bundle.tone * (0.86 + random() * 0.26) * (random() < 0.06 ? 1.15 : 1), bend = random() * 6, sway = (random() - 0.5) * (wisps ? 0.1 : 0.16), drift = (random() - 0.5) * (wisps ? 0.5 : 0.22), thick = wisps ? 0.55 : 0.6 + random() * 0.5;
      for (let y = Math.max(0, Math.floor(from * long)); y < Math.min(to, 1) * long; y++) {
        const t = y / long, gather = 0.5 * smooth(0.55, 1, t);
        const x = x0 + wide * Math.min(0.985, Math.max(0.015, a + drift * (t - from) + (wisps ? 0 : (bundle.at - a) * gather) + sway * Math.sin(t * 4 + bend)));
        // Light gathers in soft waves along each bundle.
        const shine = 1 + 0.16 * Math.sin(t * 9 + bundle.at * 14 + a * 3);
        const color = [78, 48, 30].map((c, k) => (c + ([140, 91, 57][k] - c) * smooth(0.1, 0.95, t) * (wisps ? 0.3 : 1)) * tone * shine);
        const r = thick * Math.min(1, (to - t) * 14 + 0.25, wisps ? (t - from) * 14 + 0.2 : 1);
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

/** Removes the print from her tee and dyes the grey cotton black. */
export function retouchTee({ data, info: { width: w, height: h } }) {
  const copy = Buffer.from(data);
  for (let y = Math.round(0.44 * h); y < 0.65 * h; y++) {
    for (let x = Math.round(0.41 * w); x < 0.59 * w; x++) {
      const u = x / w, v = y / h;
      const m = smooth(0.42, 0.44, u) * (1 - smooth(0.565, 0.585, u)) * smooth(0.455, 0.475, v) * (1 - smooth(0.615, 0.635, v));
      const from = ((y + Math.round(0.118 * h)) * w + x) * 3, to = (y * w + x) * 3;
      for (let c = 0; c < 3; c++) data[to + c] = copy[to + c] * (1 - m) + copy[from + c] * m;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 3;
      if (!inBox(x / w, y / h, [0.334, 0, 0.666, 0.757])) { tan(data, i); continue; }
      const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
      const grey = 1 - smooth(14, 34, Math.max(r, g, b) - Math.min(r, g, b));
      [0.235, 0.24, 0.265].forEach((k, c) => { data[i + c] *= 1 + (k - 1) * grey; });
    }
  }
}

/** Parts of the picture with loose hair: the sweep over the forehead and two short strands, which go, and the new hair: two locks and thin single hairs. */
const GONE = [[0.43, 0.35, 0.57, 0.73], [0.2, 0.085, 0.6, 0.235], [0, 0.35, 0.12, 0.535]], LOCKS = [[0.692, 0.02, 0.747, 0.6], [0.75, 0.02, 0.805, 0.6]], WISPS = [0.808, 0.08, 0.838, 0.58];
const STRANDS = 16, STEPS = 22;

const V = (x, y, z) => new THREE.Vector3(x, y, z);
/** 1 at a point, fading out over the distances `s`. */
const near = (p, [x, y, z], s) => Math.exp(-(((p.x - x) / s[0]) ** 2) - ((p.y - y) / s[1]) ** 2 - ((p.z - z) / s[2]) ** 2);

/** Where a point of the face goes, in centimeters; she looks towards +z and her left is +x. */
function sculpt(p) {
  const side = Math.sign(p.x), front = smooth(-1, 3, p.z), out = V(0, 0, 0);
  // Fuller lips, around the line where they meet.
  const lips = Math.exp(-(((p.y - 155.08) / 1.35) ** 4) - (p.x / 2.2) ** 4) * smooth(3.6, 4.8, p.z);
  out.y += (p.y - 155.08) * 0.24 * lips;
  out.z += 0.2 * lips * Math.min(1, Math.abs(p.y - 155.08) / 0.4);
  // A shorter, finer nose.
  const tip = near(p, [0, 157.9, 7.4], [1.5, 1.3, 1.9]);
  out.z -= 0.42 * tip; out.y += 0.16 * tip; out.x -= p.x * 0.1 * tip;
  out.x -= p.x * 0.08 * near(p, [0, 160, 6], [1.3, 1.8, 1.5]);
  // Softer cheeks above a narrower, slightly shorter jaw.
  const cheek = near(p, [side * 4.3, 157.6, 3.9], [1.9, 1.9, 2.4]);
  out.z += 0.22 * cheek; out.x += side * 0.12 * cheek;
  const jaw = (1 - smooth(151, 156.5, p.y)) * smooth(147.5, 151, p.y) * front;
  out.x -= p.x * 0.055 * jaw; out.y += 0.22 * jaw;
  // Eyes a little more open under lower, straighter brows.
  const eye = near(p, [side * 3.2, 161.1, 4], [2.1, 1, 2]);
  out.y += (p.y - 161.1) * 0.12 * eye; out.x += (p.x - side * 3.2) * 0.03 * eye;
  out.y -= 0.2 * near(p, [side * 3.4, 163.3, 4.8], [2, 0.75, 2]);
  return out;
}

/** A curve through points, as positions at equal steps. */
const curve = (points, steps) => new THREE.CatmullRomCurve3(points).getSpacedPoints(steps);

/** Her new face, the forehead free of hair, and lengths that fall over both shoulders. */
export function style({ rest, normals, uv, joints, weight, groups, ids, materials, bones, places }) {
  const at = (i) => V(0, 0, 0).fromArray(rest, i * 3), inUV = (i, box) => inBox(uv[i * 2], 1 - uv[i * 2 + 1], box);
  const corners = (part) => groups.filter((g) => materials[g.materialIndex] === part).flatMap((g) => Array.from({ length: g.count }, (_, i) => g.start + i));
  const head = corners('head'), strands = corners('opacity'), body = corners('body');

  // The face moves with everything welded to it, the lashes too; the eyeballs and the inside of the mouth stay.
  const inner = (i) => inUV(i, [0.19, 0.855, 0.33, 1]) || inUV(i, [0, 0.58, 0.2, 1]);
  const outer = new Set(head.filter((i) => !inner(i)).map((i) => ids[i]));
  for (const i of [...head.filter((i) => outer.has(ids[i])), ...strands]) { const p = at(i); p.add(sculpt(p)).toArray(rest, i * 3); }

  // Slimmer arms, sleeves and watch included: everything that follows an arm moves towards its bones.
  const bone = (name) => bones.indexOf(`Bip01_${name}`), line = new THREE.Line3();
  for (const side of ['L', 'R']) {
    const [shoulder, elbow, wrist] = ['UpperArm', 'Forearm', 'Hand'].map((n) => places[bone(`${side}_${n}`)]);
    const arm = new Set(bones.flatMap((name, k) => (new RegExp(`^Bip01_${side}_(UpperArm|Forearm|UpArmTwist|ForeTwist|ForearmTwist)`).test(name) ? [k] : [])));
    for (const i of body) {
      let follows = 0;
      for (let k = 0; k < 4; k++) if (arm.has(joints[i * 4 + k])) follows += weight[i * 4 + k];
      if (!follows) continue;
      const p = at(i), [a, b] = [line.set(shoulder, elbow).closestPointToPoint(p, true, V(0, 0, 0)), line.set(elbow, wrist).closestPointToPoint(p, true, V(0, 0, 0))];
      p.lerp(a.distanceTo(p) < b.distanceTo(p) ? a : b, 0.1 * follows).toArray(rest, i * 3);
    }
  }

  // Without the sweep across her forehead and the frizz at her neck.
  const kept = groups.flatMap(({ start, count, materialIndex }) => Array.from({ length: count / 3 }, (_, k) => ({ start: start + k * 3, count: 3, materialIndex })))
    .filter((g) => materials[g.materialIndex] !== 'opacity' || !GONE.some((box) => [0, 1, 2].every((k) => inUV(g.start + k, box))));

  // What the new strands lie on: her shoulders and chest, seen from the front.
  const hit = V(0, 0, 0), ray = new THREE.Ray(V(0, 0, 100), V(0, 0, -1));
  const triangles = [...body, ...head].filter((i, k) => k % 3 === 0 && (k < body.length || inUV(i, [0.07, 0.5, 0.95, 0.82])))
    .map((i) => [at(i), at(i + 1), at(i + 2)]).filter(([a]) => a.y > 110 && a.y < 156);
  const under = (x, y) => {
    ray.origin.set(x, y, 100);
    let top = null;
    for (const [a, b, c] of triangles) if (ray.intersectTriangle(a, b, c, false, hit)) top = Math.max(top ?? -Infinity, hit.z);
    return top;
  };
  // The same as a soft shape, without folds: what lies on it in layers stays in layers.
  const grid = new Map(), cell = (x, y) => `${x},${y}`;
  for (let y = 115; y <= 153; y++) for (let x = -15; x <= 15; x++) { const top = under(x + 0.01, y + 0.01); if (top !== null) grid.set(cell(x, y), top); }
  const relief = (x, y) => {
    let sum = 0, total = 0;
    for (let j = Math.floor(y) - 3; j <= y + 4; j++) {
      for (let i = Math.floor(x) - 3; i <= x + 4; i++) {
        const z = grid.get(cell(i, j)), share = Math.exp(-((i - x) ** 2 + (j - y) ** 2) / 3.4);
        if (z !== undefined) { sum += z * share; total += share; }
      }
    }
    return total > 0.5 ? sum / total : null;
  };
  const added = { rest: [], normals: [], uv: [], joints: [], weight: [] }, headBone = bones.indexOf('Bip01_Head'), chestBone = bones.indexOf('Bip01_Spine2');
  const random = dice(7);
  const push = ({ q, out, uv: [u, v], mix }) => {
    added.rest.push(...q.toArray()); added.normals.push(...out.toArray()); added.uv.push(u, v);
    for (let k = 0; k < 4; k++) { added.joints.push(mix[k]?.[0] ?? 0); added.weight.push(mix[k]?.[1] ?? 0); }
  };
  /** Rows of three points to triangles, seen from outside whichever side of her head they are on. */
  const weave = (rows) => {
    for (let r = 0; r + 1 < rows.length; r++) {
      for (let c = 0; c < 2; c++) {
        const [a, b, d, e] = [rows[r][c], rows[r][c + 1], rows[r + 1][c], rows[r + 1][c + 1]];
        const outside = b.q.clone().sub(a.q).cross(d.q.clone().sub(a.q)).dot(a.out) > 0;
        (outside ? [a, b, d, b, e, d] : [a, d, b, b, d, e]).forEach(push);
      }
    }
  };
  for (const side of [-1, 1]) {
    for (let n = 0; n < STRANDS; n++) {
      // From under the ear cup down over the shoulder: 0 is the hindmost strand, 1 the one next to her face.
      const f = (n + random() * 0.8) / STRANDS, end = 127.5 + random() * 8, bend = random() * 6;
      const path = curve([
        V(side * 8.2, 160, -5.2 + 3.2 * f), V(side * 8.5, 155.5, -4.9 + 3.4 * f), V(side * (8.7 - f * 0.6), 150.5, -4.8 + 5.4 * f),
        V(side * (9.8 - f * 2.2), 144.5, -2 + 3.6 * f), V(side * (10.2 - f * 4.2), 137.5, 2.4), V(side * (10 - f * 4.6 + random()), end, 5),
      ], STEPS).map((p, r) => p.add(V(Math.sin(r * 0.55 + bend) * 0.28 * (r / STEPS), 0, 0)));
      // It comes to rest on her chest gradually, on top of the strands before it.
      // Further away over the shoulder, which it slides across when she turns.
      const layer = 0.7 + f * 2, chest = path.map((p) => { const z = p.y < 150 ? relief(p.x, p.y) : null; return z === null ? null : z + 1.1 * Math.exp(-(((p.y - 145) / 5) ** 2)); });
      path.forEach((p, r) => { if (chest[r] !== null) p.z = Math.max(p.z + (chest[r] + layer - p.z) * smooth(145, 138, p.y), chest[r] + layer); });
      for (let pass = 0; pass < 4; pass++) {
        const z = path.map((p) => p.z);
        for (let r = 1; r < STEPS; r++) path[r].z = Math.max((z[r - 1] + 2 * z[r] + z[r + 1]) / 4, chest[r] === null ? -Infinity : chest[r] + layer);
      }
      // Each one is turned a little differently, so that they never show their edges all at once.
      const width = 2.9 + random() * 1.3, roll = ((n * 0.618) % 1 - 0.5) * 1.5, card = LOCKS[n % LOCKS.length], mirror = random() < 0.5;
      const rows = path.map((p, r) => {
        const t = r / STEPS, along = path[Math.min(r + 1, STEPS)].clone().sub(path[Math.max(r - 1, 0)]).normalize();
        // It faces away from the neck at the top and to the front on the chest.
        const out = V(p.x, 0, p.z + 5).normalize().lerp(V(side * 0.25, 0.1, 1), smooth(150, 138, p.y)).normalize();
        const across = along.clone().cross(out).normalize().applyAxisAngle(along, roll * smooth(136, 146, p.y) * smooth(158, 152, p.y));
        return [-0.5, 0, 0.5].map((c) => {
          const q = p.clone().addScaledVector(across, c * width * smooth(-0.12, 0.25, t) * (1 - 0.12 * t)).addScaledVector(out, f * (0.5 + 1.2 * smooth(157, 151, p.y)) + (c ? 0 : 0.06)), bed = q.y < 150 ? relief(q.x, q.y) : null;
          if (bed !== null) q.z += (bed + layer + (c ? 0 : 0.06) - q.z) * smooth(146, 139, q.y);
          const [left, top, right, bottom] = card;
          // The top turns with her head, the rest stays on her chest.
          const turns = smooth(136, 159, q.y), mix = [[headBone, turns], [chestBone, 1 - turns]];
          return { q, out: out.clone().addScaledVector(across, c * 0.4).normalize(), uv: [left + (right - left) * (mirror ? 0.5 - c : 0.5 + c), 1 - (top + (bottom - top) * t)], mix };
        });
      });
      weave(rows);
    }
  }

  // Single hairs along the edge of the hair on her forehead, from the parting to the temple.
  const isFace = (i) => inUV(i, [0.3, 0.125, 0.68, 0.6]), front = head.filter((i, k) => k % 3 === 0 && !inner(i) && rest[i * 3 + 1] > 150 && rest[i * 3 + 2] > -6).map((i) => [at(i), at(i + 1), at(i + 2), [0, 1, 2].every((k) => isFace(i + k))]);
  const seen = (x, y) => {
    ray.origin.set(x, y, 100);
    let top = null;
    for (const [a, b, c, face] of front) if (ray.intersectTriangle(a, b, c, false, hit) && (!top || hit.z > top.z)) top = { z: hit.z, face };
    return top;
  };
  const edge = [];
  for (let angle = 62; angle <= 172; angle += 5) {
    const dir = V(Math.cos(angle * Math.PI / 180), Math.sin(angle * Math.PI / 180), 0);
    for (let r = 5; r < 12; r += 0.1) {
      const top = seen(dir.x * r, 160 + dir.y * r);
      if (top && !top.face) { edge.push({ dir, r, z: top.z }); break; }
    }
  }
  for (let pass = 0; pass < 3; pass++) {
    const [r, z] = ['r', 'z'].map((key) => edge.map((e) => e[key]));
    for (let k = 1; k + 1 < edge.length; k++) Object.assign(edge[k], { r: (r[k - 1] + 2 * r[k] + r[k + 1]) / 4, z: (z[k - 1] + 2 * z[k] + z[k + 1]) / 4 });
  }
  for (let n = 0; n < 5; n++) {
    const from = Math.floor(n * edge.length * 0.13), part = edge.slice(from, from + Math.ceil(edge.length * 0.5));
    if (part.length < 3) continue;
    weave(part.map(({ dir, r, z }, k) => [-1.1, -0.2, 0.55].map((c) => {
      const x = dir.x * (r - c), y = 160 + dir.y * (r - c), top = seen(x, y);
      const q = V(x, y, Math.max(top ? top.z : z, c < 0.3 ? z - 0.4 : -99) + 0.1 + n * 0.03), t = k / (part.length - 1);
      return { q, out: V(dir.x * 0.5, dir.y * 0.4, 1).normalize(), uv: [WISPS[0] + (WISPS[2] - WISPS[0]) * (c + 1.1) / 1.65, 1 - (WISPS[1] + (WISPS[3] - WISPS[1]) * t)], mix: [[headBone, 1]] };
    })));
  }

  const strandsEnd = added.rest.length / 3;

  // Four triangles for each one of her body, bulged along the normals, so that arms, sleeves and neckline are round.
  const sums = new Map();
  for (let k = 0; k < body.length; k += 3) {
    const [a, b, c] = [at(body[k]), at(body[k] + 1), at(body[k] + 2)], n = b.clone().sub(a).cross(c.clone().sub(a));
    for (let j = 0; j < 3; j++) { const id = ids[body[k] + j]; sums.set(id, (sums.get(id) ?? V(0, 0, 0)).add(n)); }
  }
  sums.forEach((n) => n.normalize());
  const corner = (i) => ({ q: at(i), out: V(0, 0, 0).fromArray(normals, i * 3), uv: [uv[i * 2], uv[i * 2 + 1]], mix: [0, 1, 2, 3].map((k) => [joints[i * 4 + k], weight[i * 4 + k]]), n: sums.get(ids[i]) });
  const between = (a, b) => {
    const m = a.q.clone().lerp(b.q, 0.5), bulge = [a, b].reduce((sum, { q, n }) => sum.addScaledVector(n, -m.clone().sub(q).dot(n) / 2), V(0, 0, 0)), mix = new Map();
    for (const [j, x] of [...a.mix, ...b.mix]) if (x) mix.set(j, (mix.get(j) ?? 0) + x / 2);
    return { q: m.addScaledVector(bulge, 0.75), out: a.out.clone().add(b.out).normalize(), uv: a.uv.map((x, k) => (x + b.uv[k]) / 2), mix: [...mix].sort((x, y) => y[1] - x[1]).slice(0, 4) };
  };
  for (let k = 0; k < body.length; k += 3) {
    const [a, b, c] = [0, 1, 2].map((j) => corner(body[k] + j)), [ab, bc, ca] = [between(a, b), between(b, c), between(c, a)];
    [a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca].forEach(push);
  }

  const join = (a, b) => { const all = new a.constructor(a.length + b.length); all.set(a); all.set(b, a.length); return all; };
  return {
    rest: join(rest, added.rest), normals: join(normals, added.normals), uv: join(uv, added.uv), joints: join(joints, added.joints), weight: join(weight, added.weight),
    groups: [...kept.filter((g) => materials[g.materialIndex] !== 'body'), { start: rest.length / 3, count: strandsEnd, materialIndex: materials.indexOf('opacity') },
      { start: rest.length / 3 + strandsEnd, count: added.rest.length / 3 - strandsEnd, materialIndex: materials.indexOf('body') }],
  };
}
