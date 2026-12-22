import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CABIN, SEATS } from './sizes.js';

const F = CABIN.floor;
const box = (w, h, d, r = 0.01, s = 3) => new RoundedBoxGeometry(w, h, d, s, Math.min(r, w / 2.01, h / 2.01, d / 2.01));

function roundedPath(Type, w, h, r) {
  const p = new Type();
  p.moveTo(-w + r, -h); p.lineTo(w - r, -h); p.quadraticCurveTo(w, -h, w, -h + r); p.lineTo(w, h - r);
  p.quadraticCurveTo(w, h, w - r, h); p.lineTo(-w + r, h); p.quadraticCurveTo(-w, h, -w, h - r); p.lineTo(-w, -h + r);
  p.quadraticCurveTo(-w, -h, -w + r, -h);
  return p;
}

const clean = (g) => {
  const flat = g.index ? g.toNonIndexed() : g;
  for (const name of Object.keys(flat.attributes)) if (!['position', 'normal', 'uv'].includes(name)) flat.deleteAttribute(name);
  return flat;
};
export const join = (list) => mergeGeometries(list.map(clean));

/** World-scale texture coordinates by the dominant axis of the normal. */
function mapped(geometry, scale = 1) {
  const { position: p, normal: n } = geometry.attributes;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const [ax, ay, az] = [Math.abs(n.getX(i)), Math.abs(n.getY(i)), Math.abs(n.getZ(i))];
    const [u, v] = ay > ax && ay > az ? [p.getZ(i), p.getX(i)] : ax > az ? [p.getZ(i), p.getY(i)] : [p.getX(i), p.getY(i)];
    uv[i * 2] = u * scale; uv[i * 2 + 1] = v * scale;
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geometry;
}

/** Bends a box into a cushion: side bolsters towards `side`, a soft crown and quilted seams. */
function cushion(w, h, d, { bolster = 0.03, seams = 0, curve = 0, detail = 3 }) {
  const g = new RoundedBoxGeometry(w, h, d, detail, Math.min(w, h, d) * 0.42);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const u = (z / d) * 2, v = (y / h) * 2, front = Math.max(0, x / (w / 2));
    let push = bolster * Math.abs(u) ** 3 * front + curve * Math.cos(v * 1.4) * (x > 0 ? 1 : 0.6);
    if (seams) push -= 0.007 * front * Math.max(0, 1 - Math.abs((((v * 0.5 + 0.5) * seams) % 1) - 0.5) * 6);
    p.setX(i, x + push);
  }
  g.computeVertexNormals();
  return g;
}

/** One seat facing +x, its base at the origin on the floor. */
function seatParts() {
  const tilt = 0.2;
  const back = (g, up, out = 0) => g.rotateZ(tilt).translate(-0.2 - Math.sin(tilt) * up + out, 0.42 + Math.cos(tilt) * up, 0);
  const fabric = [
    cushion(0.13, 0.62, 0.45, { bolster: 0.045, seams: 5, curve: 0.012, detail: 5 }),
  ].map((g) => back(g, 0.34));
  const bottom = cushion(0.15, 0.5, 0.45, { bolster: 0.03, seams: 3 }).rotateZ(Math.PI / 2).translate(0.02, 0.39, 0);
  fabric.push(bottom);
  const headrest = back(cushion(0.11, 0.25, 0.36, { bolster: 0.055 }), 0.755, 0.012);
  const shell = [
    back(box(0.045, 0.94, 0.48, 0.02, 2), 0.42, -0.085),
    box(0.44, 0.1, 0.44, 0.03, 1).translate(0.01, 0.28, 0),
    box(0.3, 0.26, 0.1, 0.03, 1).translate(-0.02, 0.13, 0),
  ];
  const arms = [-0.238, 0.238].flatMap((z) => [box(0.34, 0.035, 0.045, 0.016, 2).translate(0.0, 0.62, z), box(0.035, 0.24, 0.03, 0.012, 1).translate(-0.14, 0.5, z)]);
  return { fabric: mapped(join(fabric), 7), leather: mapped(join([headrest, ...arms.filter((_, i) => i % 2 === 0)]), 22), shell: join([...shell, ...arms.filter((_, i) => i % 2)]) };
}

/** Walls, ceiling, racks, floor and doors. */
function hull() {
  const { half, wall, ceiling, pitch, phase, winHalfW, winHalfH, winY, winR } = CABIN;
  const windows = [];
  for (let k = -7; k <= 7; k++) {
    const x = phase + k * pitch;
    if (Math.abs(x) + winHalfW < half - 0.3) windows.push(x);
  }
  const walls = [], sills = [], frames = [], lowers = [];
  for (const side of [-1, 1]) {
    const shape = new THREE.Shape([[-half, 0.62], [half, 0.62], [half, ceiling - 0.32], [-half, ceiling - 0.32]].map(([x, y]) => new THREE.Vector2(x, y)));
    for (const x of windows) {
      const hole = roundedPath(THREE.Path, winHalfW, winHalfH, winR);
      shape.holes.push(new THREE.Path(hole.getPoints(8).map((p) => new THREE.Vector2(p.x + x, p.y + winY))));
    }
    const g = new THREE.ExtrudeGeometry(shape, { depth: 0.066, bevelEnabled: true, bevelThickness: 0.018, bevelSize: 0.018, bevelSegments: 3, curveSegments: 6 });
    g.translate(0, F, side < 0 ? -wall - 0.066 : wall);
    walls.push(g);
    // A wooden ledge and a dark lower panel under the windows.
    sills.push(box(half * 2, 0.035, 0.07, 0.012).translate(0, F + 0.66, side * (wall - 0.03)));
    lowers.push(box(half * 2, 0.68, 0.06, 0.01).translate(0, F + 0.32, side * (wall - 0.0)));
    frames.push(box(half * 2, 0.012, 0.012, 0.004).translate(0, F + 0.655, side * (wall - 0.07)));
  }

  // Ceiling: a shallow vault with coves for the light strips.
  const profile = [];
  const steps = 28;
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * 2 - 1;
    const z = a * (wall + 0.06);
    profile.push([z, F + ceiling - 0.36 * Math.abs(a) ** 3.2]);
  }
  const positions = [], uv = [], index = [];
  profile.forEach(([z, y], i) => {
    positions.push(-half, y, z, half, y, z); uv.push(0, i / steps, 1, i / steps);
    if (i < steps) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  });
  const vault = new THREE.BufferGeometry();
  vault.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  vault.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  vault.setIndex(index); vault.computeVertexNormals();
  const strips = [-1, 1].map((s) => box(half * 2, 0.012, 0.035, 0.005).translate(0, F + ceiling - 0.045, s * 0.62));
  const coves = [-1, 1].map((s) => box(half * 2, 0.03, 0.09, 0.01).translate(0, F + ceiling - 0.025, s * 0.62));

  // Luggage racks: smoked glass on metal rails, lit from below at the wall.
  const racks = [-1, 1].flatMap((s) => [
    box(half * 2, 0.025, 0.03, 0.01).translate(0, F + 1.76, s * 0.94),
    ...windows.map((x) => box(0.03, 0.03, 0.42, 0.01).translate(x + CABIN.pitch / 2, F + 1.745, s * 1.15)),
  ]);
  const shelves = [-1, 1].map((s) => box(half * 2, 0.012, 0.4, 0.004).translate(0, F + 1.765, s * 1.15));
  const glows = [-1, 1].map((s) => box(half * 2, 0.01, 0.018, 0.004).translate(0, F + 1.735, s * 1.325));

  const carpet = mapped(box(half * 2, 0.06, wall * 2, 0.005).translate(0, F - 0.03, 0), 1.6);
  const rails = [-1, 1].map((s) => box(half * 2, 0.008, 0.02, 0.002).translate(0, F + 0.003, s * 0.285));

  // Ends of the coach, with glass doors and a display above.
  const ends = [], glass = [], shows = [];
  for (const s of [-1, 1]) {
    const x = s * half;
    for (const z of [-1, 1]) ends.push(box(0.08, ceiling, 0.92, 0.01).translate(x, F + ceiling / 2, z * 0.9));
    ends.push(box(0.08, 0.36, 0.9, 0.01).translate(x, F + ceiling - 0.17, 0));
    glass.push(box(0.02, 1.94, 0.9, 0.005).translate(x, F + 0.97, 0));
    const show = new THREE.PlaneGeometry(0.72, 0.135).rotateY(-s * Math.PI / 2).translate(x - s * 0.045, F + 2.03, 0);
    shows.push(show);
  }
  const beyond = [-1, 1].map((s) => new THREE.PlaneGeometry(2.6, 2.3).rotateY(-s * Math.PI / 2).translate(s * (half + 0.7), F + 1.15, 0));
  const panes = [-1, 1].flatMap((s) => windows.map((x) => new THREE.ShapeGeometry(roundedPath(THREE.Shape, winHalfW, winHalfH, winR), 6)
    .rotateY(s > 0 ? Math.PI : 0).translate(x, F + winY, s * (wall + 0.045))));
  return {
    walls: join(walls), sills: mapped(join(sills), 0.9), lowers: join(lowers), frames: join(frames), vault, strips: join(strips), coves: join(coves),
    racks: join(racks), shelves: join(shelves), glows: join(glows), carpet, rails: join(rails), ends: join(ends), doors: join(glass), shows: join(shows), beyond: join(beyond), panes: join(panes),
  };
}

/** Tables, and things other people brought along. */
function details() {
  const x = SEATS.table, top = F + 0.72;
  const tables = [], legs = [], trims = [];
  for (const s of [-1, 1]) {
    const shape = roundedPath(THREE.Shape, 0.36, 0.5, 0.07);
    tables.push(new THREE.ExtrudeGeometry(shape, { depth: 0.018, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 3, curveSegments: 10 })
      .rotateX(-Math.PI / 2).translate(x, top - 0.024, s * 0.84));
    legs.push(box(0.05, 0.7, 0.18, 0.02).translate(x, F + 0.35, s * 1.2));
    trims.push(box(0.5, 0.03, 0.6, 0.01).translate(x, top - 0.045, s * 0.95));
  }
  const cups = [[0.3, -1.22], [0.86, 0.72]];
  return {
    tables: mapped(join(tables), 1.1), stands: join([...legs, ...trims]),
    cups: join(cups.map(([cx, cz]) => new THREE.CylinderGeometry(0.036, 0.027, 0.1, 24).translate(cx, top + 0.05, cz))),
    lids: join(cups.map(([cx, cz]) => new THREE.CylinderGeometry(0.036, 0.039, 0.014, 24).translate(cx, top + 0.105, cz))),
    sleeves: join(cups.map(([cx, cz]) => new THREE.CylinderGeometry(0.0352, 0.0315, 0.045, 24, 1, true).translate(cx, top + 0.05, cz))),
    bag: mapped(join([
      cushion(0.2, 0.46, 0.32, { bolster: 0.0 }).translate(0, 0.23, 0), cushion(0.1, 0.24, 0.26, { bolster: 0 }).translate(0.11, 0.14, 0),
      new THREE.TorusGeometry(0.045, 0.008, 8, 20, Math.PI).rotateY(Math.PI / 2).translate(-0.02, 0.45, 0),
    ]), 8),
    ...Object.fromEntries([[5.1, 0.7], [-3.2, 0.62], [3.4, 0.55], [7.7, 0.66]].map(([cx, length], i) => [`case${i}`, box(length, 0.24, 0.36, 0.05, 5).translate(cx, F + 1.895, (i % 2 ? 1 : -1) * 1.13)])),
    book: box(0.13, 0.022, 0.19, 0.003).rotateY(0.3).translate(0.66, top + 0.012, 1.03),
  };
}

/** Everything the coach consists of, by name. */
export const interior = () => ({ ...hull(), ...seatParts(), ...details() });
