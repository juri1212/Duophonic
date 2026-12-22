import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { carpet, leather, weave, wood } from './textures.js';

/** Inside measurements in meters. The floor lies 1.25 m above the rails; windows sit at `phase` plus multiples of `pitch`. */
export const CABIN = {
  floor: 1.25, half: 11.6, wall: 1.36, ceiling: 2.3,
  pitch: 1.9, phase: -0.1, winHalfW: 0.78, winY: 1.2, winHalfH: 0.41, winR: 0.12,
};
/** Where the two of them sit. */
export const SEATS = { x: -0.35, window: -1.04, aisle: -0.55, table: 0.32 };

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
const join = (list) => mergeGeometries(list.map(clean));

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

function displayTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024; canvas.height = 192;
  const c = canvas.getContext('2d');
  c.fillStyle = '#05090c'; c.fillRect(0, 0, 1024, 192);
  c.fillStyle = '#ffc98a'; c.font = '600 76px ui-sans-serif, system-ui, sans-serif'; c.textBaseline = 'middle';
  c.fillText('Coach 2', 48, 100);
  c.textAlign = 'right'; c.fillText('288 km/h', 976, 100);
  c.fillStyle = '#5fe0d6'; c.fillRect(48, 160, 928, 6);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export class Cabin {
  group = new THREE.Group();

  /** `pause` is waited for between the parts, so that building them doesn't block the page. */
  async build(pause) {
    const maps = [];
    for (const make of [weave, leather, carpet, wood]) { maps.push(make()); await pause(); }
    const [w, l, c, o] = maps;
    const M = (options) => new THREE.MeshStandardMaterial({ envMapIntensity: 1, ...options });
    this.materials = {
      fabric: M({ color: '#1d5a63', roughness: 0.92, map: w.map, normalMap: w.normalMap, normalScale: new THREE.Vector2(0.7, 0.7) }),
      leather: M({ color: '#a4622f', roughness: 0.48, map: l.map, normalMap: l.normalMap, normalScale: new THREE.Vector2(0.2, 0.2) }),
      shell: M({ color: '#23262b', roughness: 0.42, metalness: 0.1 }),
      wall: M({ color: '#d9cfc2', roughness: 0.62 }),
      lower: M({ color: '#3a4247', roughness: 0.75 }),
      ceiling: M({ color: '#ece6dc', roughness: 0.7 }),
      wood: M({ color: '#ffffff', roughness: 0.38, map: o.map, normalMap: o.normalMap, normalScale: new THREE.Vector2(0.3, 0.3) }),
      metal: M({ color: '#b9bcc0', roughness: 0.28, metalness: 0.95 }),
      carpet: M({ color: '#39424a', roughness: 1, map: c.map, normalMap: c.normalMap }),
      strip: new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.35, 1.5) }),
      glass: M({ color: '#0a1114', roughness: 0.04, transparent: true, opacity: 0.1, envMapIntensity: 0.9, depthWrite: false }),
      smoked: M({ color: '#8fa6aa', roughness: 0.1, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide }),
      display: new THREE.MeshBasicMaterial({ map: displayTexture(), color: new THREE.Color(1.5, 1.5, 1.5) }),
    };
    this.#hull();
    await pause();
    this.#seats();
    await pause();
    this.#details();
    await pause();
  }

  #add(geometry, material, { cast = true, receive = true } = {}) {
    const mesh = new THREE.Mesh(geometry, this.materials[material]);
    mesh.castShadow = cast; mesh.receiveShadow = receive;
    this.group.add(mesh);
    return mesh;
  }

  #hull() {
    const { half, wall, ceiling, pitch, phase, winHalfW, winHalfH, winY, winR } = CABIN;
    const windows = [];
    for (let k = -7; k <= 7; k++) {
      const x = phase + k * pitch;
      if (Math.abs(x) + winHalfW < half - 0.3) windows.push(x);
    }
    this.windows = windows;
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
    this.#add(join(walls), 'wall');
    this.#add(mapped(join(sills), 0.9), 'wood');
    this.#add(join(lowers), 'lower');
    this.#add(join(frames), 'metal');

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
    this.materials.ceiling.side = THREE.DoubleSide;
    this.#add(vault, 'ceiling');
    this.#add(join([-1, 1].map((s) => box(half * 2, 0.012, 0.035, 0.005).translate(0, F + ceiling - 0.045, s * 0.62))), 'strip', { cast: false, receive: false });
    this.#add(join([-1, 1].map((s) => box(half * 2, 0.03, 0.09, 0.01).translate(0, F + ceiling - 0.025, s * 0.62))), 'shell', { cast: false });

    // Luggage racks: smoked glass on metal rails, lit from below at the wall.
    this.#add(join([-1, 1].flatMap((s) => [
      box(half * 2, 0.025, 0.03, 0.01).translate(0, F + 1.76, s * 0.94),
      ...windows.map((x) => box(0.03, 0.03, 0.42, 0.01).translate(x + CABIN.pitch / 2, F + 1.745, s * 1.15)),
    ])), 'metal');
    this.#add(join([-1, 1].map((s) => box(half * 2, 0.012, 0.4, 0.004).translate(0, F + 1.765, s * 1.15))), 'smoked', { cast: false });
    this.#add(join([-1, 1].map((s) => box(half * 2, 0.01, 0.018, 0.004).translate(0, F + 1.735, s * 1.325))), 'strip', { cast: false, receive: false });

    this.#add(mapped(box(half * 2, 0.06, wall * 2, 0.005).translate(0, F - 0.03, 0), 1.6), 'carpet');
    this.#add(join([-1, 1].map((s) => box(half * 2, 0.008, 0.02, 0.002).translate(0, F + 0.003, s * 0.285))), 'metal', { cast: false });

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
    this.#add(join(ends), 'wall');
    this.#add(join(glass), 'smoked', { cast: false });
    this.#add(join(shows), 'display', { cast: false, receive: false });

    // The next coach, as far as anyone can see it through the doors.
    const canvas = document.createElement('canvas');
    canvas.width = 128; canvas.height = 256;
    const d = canvas.getContext('2d'), g = d.createLinearGradient(0, 0, 0, 256);
    for (const [at, color] of [[0, '#f0d3ab'], [0.1, '#8d7157'], [0.45, '#4a3c32'], [0.8, '#1d2022'], [1, '#0f1214']]) g.addColorStop(at, color);
    d.fillStyle = g; d.fillRect(0, 0, 128, 256);
    d.fillStyle = '#ffe6c4'; d.fillRect(38, 14, 6, 40); d.fillRect(84, 14, 6, 40);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    const beyond = new THREE.Mesh(join([-1, 1].map((s) => new THREE.PlaneGeometry(2.6, 2.3).rotateY(-s * Math.PI / 2).translate(s * (half + 0.7), F + 1.15, 0))), new THREE.MeshBasicMaterial({ map }));
    this.group.add(beyond);

    // Window panes only catch reflections.
    this.panes = this.#add(join([-1, 1].flatMap((s) => windows.map((x) => new THREE.ShapeGeometry(roundedPath(THREE.Shape, winHalfW, winHalfH, winR), 6)
      .rotateY(s > 0 ? Math.PI : 0).translate(x, F + winY, s * (wall + 0.045))))), 'glass', { cast: false, receive: false });
    this.panes.renderOrder = 5;
  }

  /** Draws only the rows that a shot of the two of them can see. */
  set close(value) { for (const mesh of this.seats) mesh.count = value ? this.rows.near : this.rows.all; }

  #seats() {
    const parts = seatParts();
    const m = new THREE.Matrix4(), list = [];
    const back = SEATS.x, front = 1.42;
    const rows = [];
    for (let x = back; x > -CABIN.half + 0.6; x -= 0.95) rows.push([x, 0]);
    rows.push([front, Math.PI]);
    for (let x = front + 0.86; x < CABIN.half - 0.6; x += 0.95) rows.push([x, 0]);
    for (const [x, turn] of rows) {
      for (const z of [SEATS.window, SEATS.aisle, -SEATS.aisle, -SEATS.window]) {
        list.push(m.makeRotationY(turn).setPosition(x, F, z).clone());
      }
    }
    // The bay in front of the camera first, so that close shots can leave out the rest.
    const far = (m) => { const x = m.elements[12]; return x > front + 0.1 ? 100 + x : -x; };
    list.sort((a, b) => far(a) - far(b));
    this.rows = { all: list.length, near: list.filter((m) => far(m) < 7).length };
    this.seats = [];
    for (const [part, geometry] of Object.entries(parts)) {
      const mesh = new THREE.InstancedMesh(geometry, this.materials[part], list.length);
      list.forEach((matrix, i) => mesh.setMatrixAt(i, matrix));
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      this.seats.push(mesh);
      this.group.add(mesh);
    }
  }

  #details() {
    const x = SEATS.table, top = F + 0.72;
    const tables = [], legs = [], trims = [];
    for (const s of [-1, 1]) {
      const shape = roundedPath(THREE.Shape, 0.36, 0.5, 0.07);
      tables.push(new THREE.ExtrudeGeometry(shape, { depth: 0.018, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 3, curveSegments: 10 })
        .rotateX(-Math.PI / 2).translate(x, top - 0.024, s * 0.84));
      legs.push(box(0.05, 0.7, 0.18, 0.02).translate(x, F + 0.35, s * 1.2));
      trims.push(box(0.5, 0.03, 0.6, 0.01).translate(x, top - 0.045, s * 0.95));
    }
    this.#add(mapped(join(tables), 1.1), 'wood');
    this.#add(join([...legs, ...trims]), 'shell');

    // Things other people brought along.
    const cup = (cx, cz) => {
      const body = new THREE.CylinderGeometry(0.036, 0.027, 0.1, 24).translate(cx, top + 0.05, cz);
      return body;
    };
    const paper = new THREE.MeshStandardMaterial({ color: '#f1e8da', roughness: 0.8 });
    const props = new THREE.Mesh(join([cup(0.3, -1.22), cup(0.86, 0.72)]), paper);
    const lid = new THREE.Mesh(join([[0.3, -1.22], [0.86, 0.72]].map(([cx, cz]) => new THREE.CylinderGeometry(0.036, 0.039, 0.014, 24).translate(cx, top + 0.105, cz))), new THREE.MeshStandardMaterial({ color: '#2b2422', roughness: 0.5 }));
    const sleeve = new THREE.Mesh(join([[0.3, -1.22], [0.86, 0.72]].map(([cx, cz]) => new THREE.CylinderGeometry(0.0352, 0.0315, 0.045, 24, 1, true).translate(cx, top + 0.05, cz))), new THREE.MeshStandardMaterial({ color: '#c0713f', roughness: 0.9 }));
    const cloth = (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.95, normalMap: this.materials.fabric.normalMap });
    const bag = new THREE.Mesh(mapped(join([
      cushion(0.2, 0.46, 0.32, { bolster: 0.0 }).translate(0, 0.23, 0), cushion(0.1, 0.24, 0.26, { bolster: 0 }).translate(0.11, 0.14, 0),
      new THREE.TorusGeometry(0.045, 0.008, 8, 20, Math.PI).rotateY(Math.PI / 2).translate(-0.02, 0.45, 0),
    ]), 8), cloth('#8a4a36'));
    bag.position.set(2.72, F + 0.47, 0.98); bag.rotation.z = 0.16;
    const cases = [
      [5.1, 0.7, '#2e6f74'], [-3.2, 0.62, '#b9553d'], [3.4, 0.55, '#c9b28f'], [7.7, 0.66, '#3b4a63'],
    ].map(([cx, length, color], i) => {
      const mesh = new THREE.Mesh(box(length, 0.24, 0.36, 0.05, 5).translate(cx, F + 1.895, (i % 2 ? 1 : -1) * 1.13), new THREE.MeshStandardMaterial({ color, roughness: 0.45 }));
      return mesh;
    });
    const book = new THREE.Mesh(box(0.13, 0.022, 0.19, 0.003).rotateY(0.3).translate(0.66, top + 0.012, 1.03), new THREE.MeshStandardMaterial({ color: '#d9674a', roughness: 0.7 }));
    for (const mesh of [props, lid, sleeve, bag, book, ...cases]) { mesh.castShadow = mesh.receiveShadow = true; this.group.add(mesh); }
  }
}

/** A small stand-in for the coach that lights it: warm strips above, the sky's color through the windows. */
export function cabinEnvironment(renderer, { sky, strips, base, window }) {
  const scene = new THREE.Scene();
  const room = new THREE.Mesh(new THREE.BoxGeometry(12, 2.6, 2.8), new THREE.MeshBasicMaterial({ side: THREE.BackSide, color: base }));
  scene.add(room);
  const glow = (w, h, d, x, y, z, color) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color }));
    mesh.position.set(x, y, z);
    scene.add(mesh);
  };
  for (const z of [-0.62, 0.62]) glow(12, 0.03, 0.14, 0, 1.2, z, strips);
  for (let i = -2; i <= 2; i++) {
    glow(1.55, 0.82, 0.02, i * 1.9 - 0.35, 0.05, -1.37, window);
    glow(1.55, 0.82, 0.02, i * 1.9 - 0.35, 0.05, 1.37, sky);
  }
  glow(12, 0.02, 2.6, 0, -1.28, 0, base.clone().multiplyScalar(0.45));
  const pmrem = new THREE.PMREMGenerator(renderer);
  const target = pmrem.fromScene(scene, 0.03, 0.01, 30);
  pmrem.dispose();
  scene.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); });
  return target.texture;
}
