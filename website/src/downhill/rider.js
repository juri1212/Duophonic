import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { pack } from '../shapes/pack.js';
import { paint, random } from '../world/paint.js';
import { WHEEL, elbow, hand, hip, legs, shoulder, sided } from './pose.js';

// A rider in full gear on a downhill bike, looking towards +x. The tires touch the ground at y = 0, the right is at +z.
// Clothes and helmet are fields of distances, which melt together where they meet, turned into triangles once.

const V = (x, y, z) => new THREE.Vector3(x, y, z);

/** Limbs: from, to, both radii, and how much both ends go along when the rider bends arms and legs. */
const limb = (a, b, ra, rb, ga = 1, gb = ga, flat = 1) => ({ a, b, ra, rb, ga, gb, flat });

const parts = {
  jersey: {
    step: 0.018, melt: 0.05, folds: 0.011,
    limbs: [
      limb([-0.31, 1.04, 0], [-0.1, 1.22, 0], 0.135, 0.15, 1, 1, 0.78), limb([-0.1, 1.22, 0], [0.1, 1.36, 0], 0.15, 0.135, 1, 1, 0.7),
      limb([-0.02, 1.33, -0.12], [-0.02, 1.33, 0.12], 0.095, 0.095), limb([0.1, 1.4, 0], [0.16, 1.45, 0], 0.075, 0.065),
      ...[-1, 1].flatMap((s) => [limb(sided(shoulder, s), sided(elbow, s), 0.086, 0.066, 1, 0.6), limb(sided(elbow, s), [0.375, 1.095, 0.365 * s], 0.064, 0.041, 0.6, 0.06)]),
    ],
  },
  pants: {
    step: 0.018, melt: 0.045, folds: 0.009,
    limbs: [
      limb([-0.35, 1.0, -0.07], [-0.35, 1.0, 0.07], 0.128, 0.128), limb([-0.3, 1.05, 0], [-0.26, 1.08, 0], 0.13, 0.12, 1, 1, 0.8),
      ...[-1, 1].flatMap((s) => { const { ankle, knee } = legs[s]; return [limb(sided(hip, s), knee, 0.112, 0.076, 1, 0.5), limb(knee, [ankle[0] - 0.01, ankle[1] + 0.02, ankle[2]], 0.077, 0.052, 0.5, 0.02), limb([knee[0] - 0.11, knee[1] - 0.14, knee[2]], [knee[0] - 0.12, knee[1] - 0.2, knee[2] * 0.95], 0.062, 0.058, 0.4, 0.3)]; }),
    ],
  },
  black: {
    step: 0.0125, melt: 0.014, folds: 0,
    limbs: [-1, 1].flatMap((s) => {
      const { ankle, toe } = legs[s], heel = [ankle[0] - 0.075, 0.385, ankle[2]];
      const fingers = [0, 1, 2, 3].map((k) => limb([0.375 + k * 0.004, 1.1, (0.31 + k * 0.024) * s], [0.45, 1.07 + (k % 2) * 0.004, (0.31 + k * 0.024) * s], 0.0135, 0.0125, 0));
      return [
        limb(heel, toe, 0.04, 0.036, 0), limb([ankle[0], 0.42, ankle[2]], [toe[0] - 0.05, 0.395, toe[2]], 0.046, 0.036, 0), limb(ankle, [ankle[0] - 0.02, 0.4, ankle[2]], 0.05, 0.046, 0),
        limb([0.355, 1.105, 0.36 * s], [0.4, 1.1, 0.345 * s], 0.036, 0.034, 0.04, 0), ...fingers,
      ];
    }),
  },
};

const clamp = (x) => Math.min(1, Math.max(0, x));

function body({ limbs, melt, folds }) {
  const all = limbs.map(({ a, b, ...rest }) => { const d = b.map((v, i) => v - a[i]); return { a, d, l: d[0] ** 2 + d[1] ** 2 + d[2] ** 2, ...rest }; });
  let give = 0;
  const field = (x, y, z) => {
    let sum = 0, weight = 0, along = 0;
    for (const { a, d, l, ra, rb, ga, gb, flat } of all) {
      const px = x - a[0], py = y - a[1], pz = (z - a[2]) * flat, t = clamp((px * d[0] + py * d[1] + pz * d[2]) / l);
      const dist = Math.sqrt((px - d[0] * t) ** 2 + (py - d[1] * t) ** 2 + (pz - d[2] * t) ** 2) - ra - (rb - ra) * t;
      const w = Math.exp(-dist / melt * 2.2);
      sum += w; along += w * (ga + (gb - ga) * t); weight += w;
    }
    give = along / weight;
    let v = -Math.log(sum) * melt / 2.2;
    // Loose cloth hangs in soft folds, more of them where it is pushed together.
    if (folds) v -= folds * (Math.sin(x * 31 + y * 47 + Math.sin(z * 24) * 1.7) * 0.5 + Math.sin(x * 58 - y * 39 + z * 44 + Math.sin(y * 21) * 2) * 0.32 + Math.sin(x * 17 + z * 29 - y * 13) * 0.45);
    return v;
  };
  return { field, give: (x, y, z) => { field(x, y, z); return clamp(give); } };
}

/** A full-face helmet; `inside` cuts out the opening in front. */
const HEAD = [0.235, 1.515, 0];
function helmet(x, y, z) {
  // Its own axes: the head is raised against the back.
  const px = x - HEAD[0], py = y - HEAD[1], c = Math.cos(0.12), s = Math.sin(0.12), u = px * c + py * s, v = py * c - px * s;
  const ball = (cx, cy, rx, ry, rz) => { const k = Math.hypot((u - cx) / rx, (v - cy) / ry, z / rz); return (k - 1) * Math.min(rx, ry, rz); };
  const both = (a, b, k) => { const h = clamp(0.5 + (b - a) / (2 * k)); return b + (a - b) * h - k * h * (1 - h); };
  let d = both(ball(-0.012, 0.022, 0.148, 0.125, 0.118), ball(-0.015, -0.045, 0.125, 0.095, 0.108), 0.04);
  // Chin bar.
  const reach = Math.hypot(Math.max(0, u - 0.02) / 1.18, z), chin = Math.hypot(reach - 0.108, (v + 0.088) / 1.25) - 0.026;
  d = both(d, u > -0.02 ? chin : 9, 0.03);
  const opening = Math.max(-(u - 0.055), Math.abs(v + 0.012) - 0.052, Math.abs(z) - 0.096);
  d = Math.max(d, -opening + 0.004);
  // Ribs and vents over the top and the back.
  const rib = Math.abs(Math.abs(z) - 0.048) - 0.011;
  if (v > 0.03 && rib < 0.004) d += 0.013 * (1 - clamp((rib + 0.004) / 0.008)) * clamp((v - 0.03) * 30) * (Math.sin(u * 46 + 1) > -0.35 ? 1 : 0);
  return Math.max(d, -(v + 0.135));
}

/** Surface nets: one corner per cell that the surface crosses. */
function skin(field, [x0, y0, z0], [x1, y1, z1], step) {
  const nx = Math.ceil((x1 - x0) / step), ny = Math.ceil((y1 - y0) / step), nz = Math.ceil((z1 - z0) / step), X = nx + 1, Y = ny + 1;
  const values = new Float32Array(X * Y * (nz + 1)), at = (i, j, k) => i + X * (j + Y * k);
  // Only blocks near the surface are worked out; elsewhere it is enough to know which side they are on.
  const block = 5, near = step * block * 1.25 + 0.012;
  for (let K = 0; K <= nz; K += block) for (let J = 0; J <= ny; J += block) for (let I = 0; I <= nx; I += block) {
    const half = (block - 1) / 2, far = field(x0 + (I + half) * step, y0 + (J + half) * step, z0 + (K + half) * step), skip = Math.abs(far) > near;
    for (let k = K; k <= Math.min(nz, K + block - 1); k++) for (let j = J; j <= Math.min(ny, J + block - 1); j++) for (let i = I; i <= Math.min(nx, I + block - 1); i++) values[at(i, j, k)] = skip ? far : field(x0 + i * step, y0 + j * step, z0 + k * step);
  }
  const v = new Float32Array(8), corners = new Int32Array(values.length).fill(-1), positions = [], normals = [], index = [];
  const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const first = at(i, j, k);
    let below = 0;
    for (let c = 0; c < 8; c++) { v[c] = values[first + (c & 1) + X * (((c >> 1) & 1) + Y * (c >> 2))]; if (v[c] < 0) below++; }
    if (below === 0 || below === 8) continue;
    let x = 0, y = 0, z = 0, n = 0;
    for (const [a, b] of edges) {
      if (v[a] < 0 === v[b] < 0) continue;
      const t = v[a] / (v[a] - v[b]);
      x += (a & 1) + ((b & 1) - (a & 1)) * t; y += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t; z += (a >> 2) + ((b >> 2) - (a >> 2)) * t; n++;
    }
    if (!n) continue;
    corners[at(i, j, k)] = positions.length / 3;
    const p = [x0 + (i + x / n) * step, y0 + (j + y / n) * step, z0 + (k + z / n) * step], e = step * 0.35;
    const here = field(...p), g = [field(p[0] + e, p[1], p[2]) - here, field(p[0], p[1] + e, p[2]) - here, field(p[0], p[1], p[2] + e) - here], l = Math.hypot(...g) || 1;
    positions.push(...p); normals.push(g[0] / l, g[1] / l, g[2] / l);
  }
  for (let k = 1; k < nz; k++) for (let j = 1; j < ny; j++) for (let i = 1; i < nx; i++) {
    const inner = values[at(i, j, k)] < 0;
    for (const [other, a, b] of [[at(i + 1, j, k), [0, 1, 0], [0, 0, 1]], [at(i, j + 1, k), [0, 0, 1], [1, 0, 0]], [at(i, j, k + 1), [1, 0, 0], [0, 1, 0]]]) {
      if (values[other] < 0 === inner) continue;
      const cell = (p, q) => corners[at(i - a[0] * p - b[0] * q, j - a[1] * p - b[1] * q, k - a[2] * p - b[2] * q)];
      const [c0, c1, c2, c3] = [cell(0, 0), cell(1, 0), cell(1, 1), cell(0, 1)];
      index.push(...(inner ? [c0, c1, c2, c0, c2, c3] : [c0, c2, c1, c0, c3, c2]));
    }
  }
  return { positions, normals, index };
}

function mesh({ positions, normals, index }, give, color) {
  const g = new THREE.BufferGeometry(), n = positions.length / 3, colors = [], gives = [];
  for (let i = 0; i < n; i++) { const p = positions.slice(i * 3, i * 3 + 3); colors.push(...color(...p)); gives.push(give(...p)); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setAttribute('give', new THREE.Float32BufferAttribute(gives, 1));
  g.setIndex(index);
  return g;
}

function gear() {
  const made = {};
  for (const [name, part] of Object.entries(parts)) {
    const { field, give } = body(part), low = [9, 9, 9], high = [-9, -9, -9];
    for (const { a, b, ra, rb, flat } of part.limbs) for (let i = 0; i < 3; i++) { const r = Math.max(ra, rb) / (i === 2 ? flat : 1) + 0.045; low[i] = Math.min(low[i], a[i] - r, b[i] - r); high[i] = Math.max(high[i], a[i] + r, b[i] + r); }
    made[name] = mesh(skin(field, low, high, part.step), give, () => [1, 1, 1]);
  }
  made.helmet = mesh(skin(helmet, [0.05, 1.33, -0.16], [0.42, 1.69, 0.16], 0.0095), () => 1, () => [1, 1, 1]);
  // The peak, and the strap of the goggles around the back.
  const peak = new THREE.PlaneGeometry(0.17, 0.2, 8, 10).rotateX(-Math.PI / 2), p = peak.attributes.position;
  for (let i = 0; i < p.count; i++) { const u = p.getX(i) / 0.17 + 0.5, z = p.getZ(i) * (1 - 0.25 * u); p.setXYZ(i, 0.285 + u * 0.165, 1.628 + u * 0.03 - 0.03 * (z / 0.1) ** 2 - 0.02 * u * u, z); }
  peak.computeVertexNormals();
  made.peak = mesh({ positions: [...p.array], normals: [...peak.attributes.normal.array], index: [...peak.index.array] }, () => 1, () => [1, 1, 1]);
  return made;
}

/** A tube through some points. */
function tube(points, radius, color, { shine = 0.6, metal = 0, sides = 10, smooth = false } = {}) {
  const at = points.map((p) => V(...p));
  const list = smooth ? [new THREE.TubeGeometry(new THREE.CatmullRomCurve3(at), 24, radius, sides)] : at.slice(1).map((b, i) => {
    const a = at[i], d = b.clone().sub(a), [r0, r1] = Array.isArray(radius) ? radius : [radius, radius];
    return new THREE.CylinderGeometry(r1, r0, d.length(), sides).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.clone().normalize())).translate(...a.clone().add(b).multiplyScalar(0.5).toArray());
  });
  return finish(list, color, shine, metal);
}
/** How shiny a part is and whether it is metal go into its texture coordinates. */
function finish(list, color, shine = 0.6, metal = 0) {
  return mergeGeometries(list.map((g) => {
    const flat = g.index ? g.toNonIndexed() : g;
    paint(flat, color);
    const { count } = flat.attributes.position;
    flat.setAttribute('uv', new THREE.Float32BufferAttribute(Array.from({ length: count * 2 }, (_, i) => (i % 2 ? metal : shine)), 2));
    return flat;
  }));
}
const box = (w, h, d, x, y, z, turn = 0) => new THREE.BoxGeometry(w, h, d).rotateZ(turn).translate(x, y, z);

const FRAME = '#e2531f', DARK = '#15171a', STEEL = '#b9bec4';
function frame() {
  const list = [], add = (...args) => list.push(tube(...args));
  const low = [-0.09, 0.355, 0], neckLow = [0.405, 0.83, 0], neck = [0.375, 0.945, 0], rear = [WHEEL.rear, WHEEL.radius], front = [WHEEL.front, WHEEL.radius];
  // Front triangle, swing arm and links.
  add([low, neckLow], [0.036, 0.034], FRAME, { shine: 1 }); add([[-0.2, 0.7, 0], neck], [0.022, 0.027], FRAME, { shine: 1 }); add([low, [-0.235, 0.735, 0]], [0.026, 0.02], FRAME, { shine: 1 });
  add([neckLow, neck], 0.034, FRAME, { shine: 1, sides: 14 });
  for (const s of [-1, 1]) {
    add([[-0.1, 0.4, 0.035 * s], [...rear, 0.075 * s]], [0.017, 0.013], FRAME, { shine: 1 }); add([[-0.17, 0.655, 0.04 * s], [...rear, 0.075 * s]], [0.013, 0.011], FRAME, { shine: 1 });
    add([[-0.17, 0.655, 0.03 * s], [-0.03, 0.6, 0.025 * s]], 0.012, DARK);
    // Fork: slim gold tubes above, thick black ones below.
    add([[0.425, 0.985, 0.066 * s], [0.585, 0.665, 0.066 * s]], 0.0185, '#a8843c', { shine: 1, metal: 1 }); add([[0.572, 0.69, 0.066 * s], [front[0] - 0.012, front[1] + 0.02, 0.066 * s]], [0.025, 0.02], DARK, { shine: 0.8 });
    add([[...front, 0.066 * s], [...front, 0.02 * s]], 0.014, DARK);
    // Handlebar with grips, levers and hoses.
    add([[0.42, 1.02, 0], [0.42, 1.022, 0.06 * s], [0.4, 1.07, 0.16 * s], [0.415, 1.077, 0.29 * s]], 0.0145, DARK, { shine: 0.8 }); add([[0.415, 1.077, 0.28 * s], [0.405, 1.08, 0.405 * s]], 0.0168, '#1b1c1e', { shine: 0.1 });
    add([[0.435, 1.07, 0.245 * s], [0.485, 1.055, 0.27 * s], [0.49, 1.045, 0.345 * s]], 0.0055, STEEL, { metal: 1 }); add([[0.44, 1.068, 0.235 * s], [0.52, 1.03, 0.14 * s], [0.5, 0.93, 0.05 * s], [0.47, 0.85, 0.045 * s]], 0.0028, DARK, { smooth: true, sides: 5 });
    // Cranks and pedals.
    const { toe } = legs[s], x = s < 0 ? 0.08 : -0.26;
    add([[-0.09, 0.355, 0.055 * s], [x, 0.342, 0.075 * s]], [0.014, 0.012], DARK, { shine: 0.8 });
    list.push(finish([box(0.105, 0.014, 0.1, x, 0.338, toe[2])], '#2a2c30', 0.7, 1));
  }
  // Clamps of the fork and the stem, a number plate, spring, chain ring, saddle and its post.
  list.push(finish([box(0.055, 0.02, 0.17, 0.418, 0.99, 0, -0.45), box(0.06, 0.026, 0.17, 0.5, 0.835, 0, -0.45), box(0.07, 0.035, 0.05, 0.415, 1.008, 0)], DARK, 0.8));
  list.push(finish([box(0.004, 0.16, 0.19, 0.525, 0.985, 0, 0.3)], '#e9e6df', 0.4));
  add([[-0.12, 0.45, 0], [0.12, 0.62, 0]], 0.013, STEEL, { metal: 1 });
  add(Array.from({ length: 61 }, (_, i) => { const u = i / 60, a = u * Math.PI * 16, c = Math.cos(a) * 0.031; return [-0.09 + u * 0.17 - c * 0.58, 0.471 + u * 0.121 + c * 0.81, Math.sin(a) * 0.031]; }), 0.0052, '#d9cfc0', { smooth: false, sides: 5, shine: 0.8 });
  list.push(finish([new THREE.CylinderGeometry(0.07, 0.07, 0.006, 28).rotateX(Math.PI / 2).translate(-0.09, 0.355, 0.05)], '#3a3d42', 0.8, 1));
  add([[-0.235, 0.735, 0], [-0.265, 0.815, 0]], 0.015, DARK, { shine: 0.8 });
  const saddle = new THREE.SphereGeometry(1, 20, 12), p = saddle.attributes.position;
  for (let i = 0; i < p.count; i++) { const u = p.getX(i) * 0.5 + 0.5; p.setXYZ(i, -0.4 + u * 0.27, 0.842 + p.getY(i) * 0.018 + 0.022 * (1 - u) ** 2, p.getZ(i) * (0.068 - 0.048 * Math.min(1, u * 1.25))); }
  saddle.computeVertexNormals();
  list.push(finish([saddle], DARK, 0.5));
  // Chain, brakes at both wheels.
  for (const y of [0.42, 0.295]) add([[-0.09, y, 0.05], [rear[0], rear[1] + (y > 0.355 ? 0.032 : -0.03), 0.05]], 0.004, '#4b4e52', { metal: 1, sides: 5 });
  list.push(finish([box(0.05, 0.075, 0.03, rear[0] + 0.07, rear[1] + 0.07, -0.055), box(0.045, 0.08, 0.03, front[0] - 0.09, front[1] + 0.06, -0.05)], DARK, 0.7));
  return mergeGeometries(list);
}

/** Around z, at the origin. */
function wheel() {
  const r = WHEEL.radius, list = [finish([new THREE.TorusGeometry(r - 0.036, 0.029, 12, 56)], '#141414', 0.12), finish([new THREE.TorusGeometry(r - 0.066, 0.0125, 8, 56).scale(1, 1, 1.25)], '#1d1f22', 0.9)];
  const knobs = [], random01 = random(3);
  for (let i = 0; i < 66; i++) {
    const a = (i / 66) * Math.PI * 2, row = i % 2 ? [[-0.0095, 0], [0.0095, 0]] : [[0, 0], [-0.0245, 0.6], [0.0245, -0.6]];
    for (const [z, tip] of row) knobs.push(new THREE.BoxGeometry(0.014, 0.0085, tip ? 0.012 : 0.013).rotateX(tip * 1.1).translate(0, r - 0.0045 - Math.abs(tip) * 0.0155, z).rotateZ(a + random01() * 0.01));
  }
  list.push(finish(knobs, '#1a1917', 0.1));
  for (let i = 0; i < 32; i++) { const a = (i / 32) * Math.PI * 2, b = a + (i % 4 < 2 ? 0.55 : -0.55), z = i % 2 ? 0.028 : -0.028; list.push(tube([[Math.cos(b) * 0.024, Math.sin(b) * 0.024, z], [Math.cos(a) * (r - 0.07), Math.sin(a) * (r - 0.07), z * 0.1]], 0.0012, '#8c9095', { sides: 3, metal: 1 })); }
  list.push(finish([new THREE.CylinderGeometry(0.024, 0.024, 0.075, 16).rotateX(Math.PI / 2)], DARK, 0.8), finish([new THREE.RingGeometry(0.052, 0.1, 36, 1).translate(0, 0, -0.036), new THREE.RingGeometry(0.052, 0.1, 36, 1).rotateY(Math.PI).translate(0, 0, -0.0365)], STEEL, 0.9, 1));
  return mergeGeometries(list);
}

export const rider = () => Object.fromEntries(Object.entries({ ...gear(), frame: frame(), wheel: wheel() }).map(([name, g]) => [name, pack(g)]));
