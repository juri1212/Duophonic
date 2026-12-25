import * as THREE from 'three';
import { pack } from '../shapes/pack.js';
import { merge, paint, random } from '../world/paint.js';
import { PERIOD, PIECE, SHADE, SUN, bend, ground, heading, middle, smooth, weave } from './course.js';

function floor(from) {
  const long = 160, wide = 56, positions = [], normals = [], across = [], index = [];
  for (let i = 0; i <= long; i++) {
    const s = from + (i / long) * PIECE;
    for (let j = 0; j <= wide; j++) {
      const u = (j / wide) * 2 - 1, q = u * 6 + u ** 3 * 56, e = 0.12;
      positions.push(s, ground(s, q), middle(s) + q);
      // Along the trail, the same distance to its middle is somewhere else to the right.
      const dq = (ground(s, q + e) - ground(s, q - e)) / (2 * e), ds = (ground(s + e, q) - ground(s - e, q)) / (2 * e) - dq * heading(s);
      const l = Math.hypot(ds, 1, dq);
      normals.push(-ds / l, 1 / l, -dq / l);
      across.push(q, Math.cos(Math.atan(heading(s))));
      if (i < long && j < wide) { const a = i * (wide + 1) + j; index.push(a, a + 1, a + wide + 1, a + 1, a + wide + 2, a + wide + 1); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(across, 2));
  g.setIndex(index);
  return g;
}

/** One meter high and one meter thick at the bottom, where it runs out into roots. */
function trunk() {
  const rows = 9, sides = 9, positions = [], normals = [], uv = [], index = [];
  for (let j = 0; j <= rows; j++) {
    const t = (j / rows) ** 2.2, flare = Math.exp(-t * 60);
    for (let i = 0; i <= sides; i++) {
      const a = (i / sides) * Math.PI * 2, r = 0.5 * (1 - t * 0.86) * (1 + flare * (0.55 + 0.4 * Math.sin(a * 4 + 1)));
      positions.push(Math.cos(a) * r, t, Math.sin(a) * r); normals.push(Math.cos(a), 0.02, Math.sin(a)); uv.push(i / sides, t);
      if (i < sides && j < rows) { const k = j * (sides + 1) + i; index.push(k, k + sides + 1, k + 1, k + 1, k + sides + 1, k + sides + 2); }
    }
  }
  return shape(positions, normals, uv, index);
}

function shape(positions, normals, uv, index) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  return g;
}

/** Hanging branches for a tree of one meter; the needles are a picture on each of them. `far` ones are fewer and wider. */
function crown(seed, far = false) {
  const r = random(seed), positions = [], normals = [], uv = [], index = [], whorls = far ? 13 : 21, bends = far ? 1 : 2;
  for (let w = 0; w < whorls; w++) {
    const t = w / (whorls - 1), y = 0.24 + t * 0.75, count = t > 0.9 ? 3 : far ? 4 : 5;
    for (let k = 0; k < count; k++) {
      // Low branches of a tree in the woods are short and sparse.
      if (t < 0.2 && r() < 0.5) continue;
      const a = (k / count) * Math.PI * 2 + w * 2.4 + r() * 0.7, long = (0.155 * (1 - t) ** 0.8 + 0.022) * (0.7 + r() * 0.5) * (t < 0.15 ? 0.7 : 1), half = long * (far ? 0.44 : 0.34);
      const c = Math.cos(a), s = Math.sin(a), droop = 0.25 + r() * 0.35, roll = (r() - 0.5) * 1.1, base = positions.length / 3;
      for (let i = 0; i <= bends; i++) {
        const u = i / bends, out = u * long, down = -droop * long * u * u + 0.12 * long * u;
        for (const side of [-1, 1]) {
          const across = side * half, dy = across * Math.sin(roll), flat = across * Math.cos(roll);
          positions.push(c * out - s * flat, y + down + dy, s * out + c * flat);
          normals.push(c * 0.5 + s * Math.sin(roll) * 0.5, 0.75, s * 0.5 - c * Math.sin(roll) * 0.5); uv.push(u, side * 0.5 + 0.5);
        }
        if (i < bends) { const p = base + i * 2; index.push(p, p + 1, p + 2, p + 1, p + 3, p + 2); }
      }
    }
  }
  return shape(positions, normals, uv, index);
}

/** Two or three crossed pictures of ferns, bent outwards. */
function fern() {
  const positions = [], normals = [], uv = [], index = [];
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI + 0.3, c = Math.cos(a), s = Math.sin(a), base = positions.length / 3;
    for (const [x, y] of [[-0.6, 0], [0.6, 0], [-0.6, 1], [0.6, 1]]) { positions.push(c * x + s * y * 0.12, y * 0.9 - 0.05, s * x - c * y * 0.12); normals.push(s * 0.3, 0.95, -c * 0.3); uv.push(x / 1.2 + 0.5, y); }
    index.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  }
  return shape(positions, normals, uv, index);
}

function rock(seed) {
  const n = weave(seed, 200), g = new THREE.IcosahedronGeometry(1, 3), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)], f = 0.62 + n(x * 1.6 + 20 + y, z * 1.6 + y * 2 + 20) * 0.5 + n(x * 4 + 50, y * 4 + z * 3 + 50) * 0.14;
    p.setXYZ(i, x * f * 1.15, Math.max(-0.4, y * f * 0.72), z * f);
  }
  g.computeVertexNormals();
  return g;
}

/** Stakes with tape between them, on the outside of the turns. */
function tape(from) {
  const parts = [], step = 5;
  const stake = (s) => { const side = -Math.sign(bend(s)) || 1, q = side * 3.3; return { side, x: s, y: ground(s, q), z: middle(s) + q }; };
  for (let s = from; s < from + PIECE; s += step) {
    const a = stake(s), b = stake(s + step);
    if (Math.abs(bend(s)) < 0.012) continue;
    parts.push(paint(new THREE.CylinderGeometry(0.022, 0.026, 1.25, 7).translate(a.x, a.y + 0.55, a.z), '#d8d2c4', '#6b6257'));
    if (b.side !== a.side || Math.abs(bend(s + step)) < 0.012) continue;
    const g = new THREE.PlaneGeometry(1, 0.075, 14, 1), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i) + 0.5, sag = 4 * u * (1 - u) * 0.14, twist = Math.sin(u * 9 + s) * 0.6;
      p.setXYZ(i, a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u + 1.02 - sag + p.getY(i) * Math.cos(twist), a.z + (b.z - a.z) * u + p.getY(i) * Math.sin(twist));
    }
    g.computeVertexNormals();
    const colors = [];
    for (let i = 0; i < p.count; i++) colors.push(1, 0, 1);
    // Magenta stands for the stripes of the tape, see game.js.
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    parts.push(g);
  }
  return merge(parts);
}

/** Where the sun gets through to the trail: gaps between the crowns, drawn out along its direction, and the shadows of the trunks. */
function shade(trees) {
  const { width, height, reach } = SHADE, light = new Float32Array(width * height), slant = SUN[2] / SUN[0];
  const gaps = weave(21, 36), leaves = weave(22, 240), fine = weave(23, 600);
  for (let i = 0; i < width; i++) {
    const s = ((i + 0.5) / width) * PERIOD, at = middle(s);
    for (let j = 0; j < height; j++) {
      // Along the light, the pattern is four times as long as across.
      const z = at + ((j + 0.5) / height * 2 - 1) * reach, across = z - s * slant, k = across + 400;
      const open = gaps(s * 0.999, k * 1.5) * 0.62 + leaves(s, k * 1.1) * 0.25 + fine(s, k) * 0.13;
      light[j * width + i] = smooth(0.42, 0.56, open);
    }
  }
  for (const { x, z, thick, high } of trees) {
    const long = Math.min(34, (high * 0.6 * SUN[0]) / SUN[1]);
    for (let i = Math.ceil(((x - long) / PERIOD) * width); i < (x / PERIOD) * width; i++) {
      const s = ((i + 0.5) / width) * PERIOD, far = x - s, half = thick * 0.5 * (1 - far / long * 0.4) + 0.03, soft = 0.06 + far * 0.012, q = z - far * slant - middle(s);
      const row = (v) => ((v / reach + 1) / 2) * height - 0.5;
      for (let j = Math.max(0, Math.ceil(row(q - half - soft))); j <= Math.min(height - 1, row(q + half + soft)); j++) {
        const d = Math.abs(((j + 0.5) / height * 2 - 1) * reach - q), k = j * width + (((i % width) + width) % width);
        light[k] *= smooth(half - soft, half + soft, d) * (1 - 0.1) + 0.1;
      }
    }
  }
  return Uint8Array.from(light, (v) => v * 255);
}

/** Everything along one period of the trail. */
export function forest() {
  const r = random(314), trees = [], pieces = Array.from({ length: PERIOD / PIECE }, () => ({ trunk: [], crown: [], fern: [], rock: [] }));
  const m = new THREE.Matrix4(), turn = new THREE.Quaternion(), tilt = new THREE.Euler();
  const put = (list, x, y, z, w, h, lean = 0.03) => { m.compose(new THREE.Vector3(x, y, z), turn.setFromEuler(tilt.set((r() - 0.5) * lean, r() * 6.28, (r() - 0.5) * lean)), new THREE.Vector3(w, h, w)); list.push(...m.elements); };
  const piece = (s) => pieces[Math.floor(s / PIECE)];
  for (let tries = 0; tries < 6000 && trees.length < 460; tries++) {
    const s = r() * PERIOD, side = r() < 0.55 ? -1 : 1, q = side * (3.7 + r() ** 1.6 * 54), z = middle(s) + q;
    // To the right the woods are thinner, and open up in places.
    if (side > 0 && r() < 0.35 + 0.5 * smooth(-0.2, 0.9, Math.sin(s * 0.052 + 1))) continue;
    if (trees.some((t) => Math.hypot(t.x - s, t.z - z) < 2.2)) continue;
    const high = 15 + r() * 13, thick = high * (0.018 + r() * 0.013);
    trees.push({ x: s, z, high, thick });
    const { trunk: trunks, crown: crowns } = piece(s);
    put(trunks, s, ground(s, q) - 0.15, z, thick, high, 0.05);
    // The crown leans with its trunk.
    m.fromArray(trunks, trunks.length - 16).scale(new THREE.Vector3(high / thick, 1, high / thick));
    crowns.push(...m.elements);
  }
  for (let i = 0; i < 2600; i++) {
    const s = r() * PERIOD, q = (r() < 0.5 ? -1 : 1) * (1.75 + r() ** 1.7 * 15);
    const size = (0.35 + r() * 0.6) * (Math.abs(q) < 2.6 ? 0.55 : 1);
    put(piece(s).fern, s, ground(s, q), middle(s) + q, size * 1.25, size, 0.3);
  }
  for (let i = 0; i < 520; i++) {
    const small = i > 130, s = r() * PERIOD, q = (r() < 0.5 ? -1 : 1) * (small ? 0.55 + r() * 1.7 : 2.2 + r() ** 1.5 * 16), size = small ? 0.025 + r() ** 3 * 0.13 : 0.2 + r() ** 2 * 0.85;
    put(piece(s).rock, s, ground(s, q) - size * 0.12, middle(s) + q, size, size * (0.6 + r() * 0.5), 0.5);
  }
  return {
    pieces: pieces.map((lists, i) => ({ floor: pack(floor(i * PIECE)), tape: pack(tape(i * PIECE)), places: Object.fromEntries(Object.entries(lists).map(([name, list]) => [name, new Float32Array(list)])) })),
    shapes: Object.fromEntries(Object.entries({ trunk: trunk(), crown: crown(3), farCrown: crown(3, true), fern: fern(), rock: rock(7) }).map(([name, g]) => [name, pack(g)])),
    shade: shade(trees),
  };
}
