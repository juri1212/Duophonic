import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { pack } from '../shapes/pack.js';
import { merge, paint, random } from './paint.js';
import { viaduct } from './viaduct.js';

export function noise2(seed) {
  const r = random(seed);
  const table = Float64Array.from({ length: 4096 }, r);
  const at = (x, y) => table[(x * 73 + y * 179) & 4095];
  return (x, y) => {
    const i = Math.floor(x), j = Math.floor(y);
    let u = x - i, v = y - j;
    u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
    return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
  };
}

/** Like `merge`, for shapes that are drawn thousands of times: triangles share their corners, so there is less to compute. */
function weld(list) {
  return mergeGeometries(list.map((g) => {
    if (!g.index) g.setIndex(Array.from({ length: g.attributes.position.count }, (_, i) => i));
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    return g;
  }));
}

/** Conifers built from drooping branch blades, so their outline is ragged like the real thing. `far` ones have fewer, wider blades. */
function pine(seed, far = false) {
  const r = random(seed), positions = [], colors = [], normals = [], index = [];
  const c = new THREE.Color(), dark = new THREE.Color('#0d1a12'), tip = new THREE.Color('#3b4f2a');
  const whorls = 13, step = far ? 2 : 1;
  for (let i = 0; i < whorls; i++) {
    const t = i / whorls, y = 0.1 + t * 0.92, reach = (0.27 * (1 - t) ** 0.85 + 0.018) * (0.8 + r() * 0.4);
    const count = 7 - Math.floor(t * 3);
    for (let j = 0; j < count; j++) {
      const a = (j / count) * Math.PI * 2 + i * 1.7 + r() * 0.5, l = reach * (0.7 + r() * 0.5) * (far ? 1.08 : 1), w = l * (far ? 0.6 : 0.42);
      if (i % step) continue;
      const [ca, sa] = [Math.cos(a), Math.sin(a)], k = positions.length / 3;
      positions.push(0, y + 0.05, 0, ca * l * 0.6 - sa * w, y - l * 0.3, sa * l * 0.6 + ca * w, ca * l, y - l * 0.32, sa * l, ca * l * 0.6 + sa * w, y - l * 0.3, sa * l * 0.6 - ca * w);
      for (const shade of [0.05, 0.55, 0.95, 0.55]) { c.lerpColors(dark, tip, shade); colors.push(c.r, c.g, c.b); normals.push(ca * 0.75, 0.66, sa * 0.75); }
      index.push(k, k + 1, k + 2, k, k + 2, k + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setIndex(index);
  return weld([g, paint(new THREE.CylinderGeometry(0.004, 0.018, 1, far ? 3 : 5, 1, far).translate(0, 0.48, 0), '#2a2019')]);
}

function broadleaf(seed, far = false) {
  const r = random(seed), parts = [paint(new THREE.CylinderGeometry(0.02, 0.04, 0.5, far ? 3 : 5, 1, far).translate(0, 0.2, 0), '#33271f')];
  const n = noise2(seed + 5);
  for (let i = 0; i < 6; i++) {
    const a = r() * 6.28, d = i ? 0.2 * Math.sqrt(r()) + 0.05 : 0, size = 0.16 + r() * 0.12;
    const round = new THREE.IcosahedronGeometry(size * (far ? 1.2 : 1.12), far ? 0 : 1);
    round.deleteAttribute('uv'); round.deleteAttribute('normal');
    const g = mergeVertices(round), p = g.attributes.position;
    for (let k = 0; k < p.count; k++) {
      const [x, y, z] = [p.getX(k), p.getY(k), p.getZ(k)];
      const f = 0.72 + n(x * 22 + i * 9 + 50, y * 22 + z * 17 + 50) * 0.6;
      p.setXYZ(k, x * f, y * f, z * f);
    }
    // No normals: the shader works out one per facet.
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(p.count * 3), 3));
    parts.push(paint(g.translate(Math.cos(a) * d, 0.5 + r() * 0.35, Math.sin(a) * d), i % 3 ? '#5a6130' : '#77642c', '#141c10'));
  }
  return weld(parts);
}

/** Islands: place along the line, distance from it, radius, height and what grows there. */
const islands = [
  { x: 120, z: -300, r: 130, h: 62, trees: 230, seed: 1, light: true },
  { x: 420, z: -170, r: 48, h: 20, trees: 70, seed: 2 },
  { x: 560, z: -520, r: 240, h: 120, trees: 420, seed: 3, houses: 16 },
  { x: 860, z: -120, r: 26, h: 10, trees: 22, seed: 4 },
  { x: 1040, z: -420, r: 150, h: 78, trees: 260, seed: 5 },
  { x: 1330, z: -230, r: 70, h: 34, trees: 120, seed: 6 },
  { x: 1600, z: -640, r: 280, h: 150, trees: 420, seed: 7, houses: 18 },
  { x: 1880, z: -150, r: 38, h: 17, trees: 45, seed: 8 },
  { x: 2140, z: -380, r: 160, h: 84, trees: 260, seed: 9 },
  { x: 2520, z: -200, r: 60, h: 27, trees: 95, seed: 10, light: true },
  { x: 2820, z: -560, r: 250, h: 128, trees: 420, seed: 11, houses: 14 },
  { x: 260, z: 330, r: 170, h: 90, trees: 260, seed: 12 },
  { x: 760, z: 210, r: 60, h: 26, trees: 90, seed: 13 },
  { x: 1180, z: 480, r: 260, h: 140, trees: 380, seed: 14, houses: 12 },
  { x: 1720, z: 260, r: 110, h: 52, trees: 170, seed: 15 },
  { x: 2300, z: 420, r: 220, h: 110, trees: 320, seed: 16 },
  { x: 2900, z: 240, r: 90, h: 40, trees: 130, seed: 17 },
];

/** The ground, and for every kind of thing on it where each one stands. */
function buildIsland({ x: at, z: away, r, h, trees: wood, seed, houses = 0, light }, shapes) {
  const n = noise2(seed * 31), rand = random(seed * 977);
  const rings = 40, spokes = 110;
  const height = (x, z) => {
    const d = Math.hypot(x, z) / r, a = Math.atan2(z, x);
    const edge = 1 + (n(Math.cos(a) * 2.2 + 9, Math.sin(a) * 2.2 + 9) - 0.5) * 0.75 + (n(Math.cos(a) * 6 + 40, Math.sin(a) * 6 + 40) - 0.5) * 0.25;
    const m = Math.max(0, 1 - d / edge);
    const crag = n(x * 0.045 + 100, z * 0.045 + 100) * 0.55 + n(x * 0.11 + 200, z * 0.11 + 200) * 0.25;
    const cliff = Math.min(1, m * 5.5);
    return -3 + cliff * (3.4 + h * 0.07) + h * m ** 1.35 * (0.45 + crag * 1.1);
  };
  const positions = [], colors = [], index = [];
  const c = new THREE.Color(), rock = new THREE.Color('#6f655d'), sand = new THREE.Color('#8f7f68'), grass = new THREE.Color('#59602f'), dark = new THREE.Color('#2c3a20');
  for (let i = 0; i <= rings; i++) {
    for (let j = 0; j < spokes; j++) {
      const d = (i / rings) ** 0.8 * r * 1.35, a = (j / spokes) * Math.PI * 2 + i * 0.04;
      const x = Math.cos(a) * d, z = Math.sin(a) * d, y = height(x, z);
      const slope = Math.hypot(height(x + 2, z) - y, height(x, z + 2) - y) / 2;
      positions.push(x, y, z);
      c.copy(grass).lerp(dark, n(x * 0.05, z * 0.05)).lerp(rock, Math.min(1, Math.max(0, slope * 1.6 - 0.75)));
      if (y < 2.6) c.lerp(sand, Math.min(1, (2.6 - y) * 0.5));
      if (y < 0.7) c.multiplyScalar(0.55);
      colors.push(c.r, c.g, c.b);
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < spokes; j++) {
      const a = i * spokes + j, b = i * spokes + ((j + 1) % spokes);
      index.push(a, b, a + spokes, b, b + spokes, a + spokes);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((positions.length / 3) * 2), 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();

  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), s = new THREE.Vector3();
  const things = [];
  const place = (shape, count, size, low, high) => {
    const mesh = new THREE.InstancedMesh(shapes[shape], undefined, count);
    let k = 0;
    for (let tries = 0; tries < count * 12 && k < count; tries++) {
      const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * r;
      const x = Math.cos(a) * d, z = Math.sin(a) * d, y = height(x, z);
      if (y < low || y > high || n(x * 0.03 + 50, z * 0.03 + 50) < 0.34) continue;
      const scale = size * (0.7 + rand() * 0.75);
      m.compose(p.set(x, y - 0.4, z), q.setFromAxisAngle(up, rand() * 6.28), s.set(scale, scale * (0.9 + rand() * 0.4), scale));
      mesh.setMatrixAt(k++, m);
    }
    mesh.count = k;
    mesh.computeBoundingSphere();
    const { center, radius } = mesh.boundingSphere;
    things.push({ shape, places: mesh.instanceMatrix.array, count: k, sphere: [...center.toArray(), radius] });
  };
  for (const shape of ['pineA', 'pineB']) place(shape, Math.round(wood * 0.75), 13, 2.6, h);
  place('broadleaf', Math.round(wood * 0.6), 10, 2.4, h * 0.5);
  if (houses) place('house', houses, 5.2, 2.4, 13);
  const tower = light && { y: height(r * 0.15, 0) - 1, x: r * 0.15, scale: Math.max(0.7, r / 110) };
  return { x: at, z: away, r, ground: pack(geometry), things, tower };
}

/** A far range as real relief. */
function mountains() {
  const n = noise2(41);
  const ridged = (x, z) => {
    let f = 1, a = 0.5, s = 0, w = 1;
    for (let i = 0; i < 6; i++) {
      let v = 1 - Math.abs(n(x * f + i * 31 + 300, z * f + i * 17 + 300) * 2 - 1);
      v *= v * w; w = Math.min(1, v * 1.8); s += v * a; f *= 2.07; a *= 0.5;
    }
    return s;
  };
  const segments = 640, rows = 56;
  const positions = [], index = [];
  for (let j = 0; j <= rows; j++) {
    const radius = 3300 + (j / rows) ** 1.15 * 4200;
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI * 2, x = Math.cos(a) * radius, z = Math.sin(a) * radius;
      const mass = Math.max(0, n(Math.cos(a) * 1.9 + 60, Math.sin(a) * 1.9 + 60) * 1.7 - 0.38);
      const bell = Math.min(1, (j / rows) * 2.6) * Math.min(1, (1 - j / rows) * 5);
      const y = bell * (60 + mass * (260 + ridged(x * 0.00052, z * 0.00052) * 1750));
      positions.push(x, y - 24, z);
      if (i < segments && j < rows) { const p = j * (segments + 1) + i; index.push(p, p + 1, p + segments + 1, p + 1, p + segments + 2, p + segments + 1); }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(positions.length).fill(0.2), 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((positions.length / 3) * 2), 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

function boat() {
  const sail = new THREE.Shape([[0, 0], [2.6, 0.4], [0.1, 7]].map(([x, y]) => new THREE.Vector2(x, y)));
  const jib = new THREE.Shape([[-0.2, 0.2], [-1.9, 0.3], [-0.1, 5.4]].map(([x, y]) => new THREE.Vector2(x, y)));
  return merge([
    paint(new THREE.ShapeGeometry(sail).translate(0, 1.2, 0), '#e8e4dc', '#cfc9be'),
    paint(new THREE.ShapeGeometry(jib).translate(0, 1.2, 0), '#d9d2c6', '#c4bbad'),
    paint(new THREE.CylinderGeometry(1, 0.55, 0.9, 10).scale(2.6, 1, 0.8).translate(0, 0.4, 0), '#dcd8d0', '#1f2c38'),
    paint(new THREE.CylinderGeometry(0.06, 0.08, 7.6, 5).translate(0, 4.6, 0), '#4a3b30'),
  ]);
}

/** Everything outdoors that takes long to work out. */
export function scenery() {
  const shapes = {
    pineA: pine(4), pineB: pine(8), broadleaf: broadleaf(6), farPineA: pine(4, true), farPineB: pine(8, true), farBroadleaf: broadleaf(6, true),
    // Window glass is painted pure yellow, see land.js.
    house: merge([
      paint(new THREE.BoxGeometry(1.2, 0.8, 0.9).translate(0, 0.4, 0), '#c9c2b8', '#8f877f'),
      paint(new THREE.CylinderGeometry(0.02, 0.86, 0.6, 4, 1).rotateY(Math.PI / 4).scale(1.05, 1, 0.8).translate(0, 1.1, 0), '#5e3128', '#3c211d'),
      ...[-0.32, 0.32].flatMap((x) => [0.46, -0.46].map((z) => paint(new THREE.BoxGeometry(0.24, 0.3, 0.02).translate(x, 0.45, z), '#ffff00'))),
    ]),
    lighthouse: merge([
      paint(new THREE.CylinderGeometry(1.5, 2.3, 15, 12).translate(0, 7.5, 0), '#e6e2da', '#b3ada5'),
      paint(new THREE.CylinderGeometry(1.78, 1.95, 2.6, 12).translate(0, 10.6, 0), '#8f2a22'),
      paint(new THREE.CylinderGeometry(2.05, 2.24, 2.4, 12).translate(0, 4.2, 0), '#8f2a22'),
      paint(new THREE.CylinderGeometry(2.1, 2.1, 0.4, 12).translate(0, 15.2, 0), '#2b2a2c'),
      paint(new THREE.CylinderGeometry(1, 1, 2, 10).translate(0, 16.4, 0), '#ffff00'),
      paint(new THREE.ConeGeometry(1.5, 1.4, 12).translate(0, 18, 0), '#5c1f1b'),
    ]),
  };
  return {
    islands: islands.map((island) => buildIsland(island, shapes)),
    shapes: Object.fromEntries(Object.entries({ ...shapes, boat: boat(), mountains: mountains(), ...viaduct() }).map(([name, geometry]) => [name, pack(geometry)])),
  };
}
