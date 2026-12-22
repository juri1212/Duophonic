import * as THREE from 'three';
import { unpack } from '../shapes/pack.js';
import { CABIN, SEATS } from './sizes.js';

const F = CABIN.floor;

/** The color and the relief of a surface, from what textures.js worked out. */
function surface({ size, color, normal }) {
  const make = (data, srgb) => {
    const t = new THREE.DataTexture(data, size, size);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true; t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };
  return { normalMap: make(normal, false), map: make(color, true) };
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

  /** Puts up what interior.js and textures.js worked out. */
  constructor(shapes, surfaces) {
    this.shapes = shapes;
    const [w, l, c, o] = ['weave', 'leather', 'carpet', 'wood'].map((name) => surface(surfaces[name]));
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
    this.#seats();
    this.#details();
  }

  /** `material` is one of the coach's own, by name, or any other. */
  #add(shape, material, { cast = true, receive = true } = {}) {
    const mesh = new THREE.Mesh(unpack(this.shapes[shape]), this.materials[material] ?? material);
    mesh.castShadow = cast; mesh.receiveShadow = receive;
    this.group.add(mesh);
    return mesh;
  }

  #hull() {
    const light = { cast: false, receive: false }, thin = { cast: false };
    this.#add('walls', 'wall');
    this.#add('sills', 'wood');
    this.#add('lowers', 'lower');
    this.#add('frames', 'metal');
    this.materials.ceiling.side = THREE.DoubleSide;
    this.#add('vault', 'ceiling');
    this.#add('strips', 'strip', light);
    this.#add('coves', 'shell', thin);
    this.#add('racks', 'metal');
    this.#add('shelves', 'smoked', thin);
    this.#add('glows', 'strip', light);
    this.#add('carpet', 'carpet');
    this.#add('rails', 'metal', thin);
    this.#add('ends', 'wall');
    this.#add('doors', 'smoked', thin);
    this.#add('shows', 'display', light);

    // The next coach, as far as anyone can see it through the doors.
    const canvas = document.createElement('canvas');
    canvas.width = 128; canvas.height = 256;
    const d = canvas.getContext('2d'), g = d.createLinearGradient(0, 0, 0, 256);
    for (const [at, color] of [[0, '#f0d3ab'], [0.1, '#8d7157'], [0.45, '#4a3c32'], [0.8, '#1d2022'], [1, '#0f1214']]) g.addColorStop(at, color);
    d.fillStyle = g; d.fillRect(0, 0, 128, 256);
    d.fillStyle = '#ffe6c4'; d.fillRect(38, 14, 6, 40); d.fillRect(84, 14, 6, 40);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    this.#add('beyond', new THREE.MeshBasicMaterial({ map }), light);

    // Window panes only catch reflections.
    this.panes = this.#add('panes', 'glass', light);
    this.panes.renderOrder = 5;
  }

  /** Draws only the rows that a shot of the two of them can see. */
  set close(value) { for (const mesh of this.seats) mesh.count = value ? this.rows.near : this.rows.all; }

  #seats() {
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
    for (const part of ['fabric', 'leather', 'shell']) {
      const mesh = new THREE.InstancedMesh(unpack(this.shapes[part]), this.materials[part], list.length);
      list.forEach((matrix, i) => mesh.setMatrixAt(i, matrix));
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      this.seats.push(mesh);
      this.group.add(mesh);
    }
  }

  #details() {
    const plain = (color, roughness) => new THREE.MeshStandardMaterial({ color, roughness });
    this.#add('tables', 'wood');
    this.#add('stands', 'shell');
    this.#add('cups', plain('#f1e8da', 0.8));
    this.#add('lids', plain('#2b2422', 0.5));
    this.#add('sleeves', plain('#c0713f', 0.9));
    const bag = this.#add('bag', new THREE.MeshStandardMaterial({ color: '#8a4a36', roughness: 0.95, normalMap: this.materials.fabric.normalMap }));
    bag.position.set(2.72, F + 0.47, 0.98); bag.rotation.z = 0.16;
    this.#add('book', plain('#d9674a', 0.7));
    ['#2e6f74', '#b9553d', '#c9b28f', '#3b4a63'].forEach((color, i) => this.#add(`case${i}`, plain(color, 0.45)));
  }
}

/**
 * Small stand-ins for the coach that light it: warm strips above, the sky's color through the windows. One for each of the
 * `looks`, made with the same shaders. `pause` is waited for in between.
 */
export async function cabinEnvironments(renderer, looks, pause) {
  const scene = new THREE.Scene(), paints = Object.fromEntries(['base', 'floor', 'strips', 'window', 'sky'].map((name) => [name, new THREE.MeshBasicMaterial()]));
  paints.base.side = THREE.BackSide;
  scene.add(new THREE.Mesh(new THREE.BoxGeometry(12, 2.6, 2.8), paints.base));
  const glow = (w, h, d, x, y, z, paint) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), paints[paint]);
    mesh.position.set(x, y, z);
    scene.add(mesh);
  };
  for (const z of [-0.62, 0.62]) glow(12, 0.03, 0.14, 0, 1.2, z, 'strips');
  for (let i = -2; i <= 2; i++) {
    glow(1.55, 0.82, 0.02, i * 1.9 - 0.35, 0.05, -1.37, 'window');
    glow(1.55, 0.82, 0.02, i * 1.9 - 0.35, 0.05, 1.37, 'sky');
  }
  glow(12, 0.02, 2.6, 0, -1.28, 0, 'floor');
  const pmrem = new THREE.PMREMGenerator(renderer), environments = [];
  for (const look of looks) {
    for (const name of ['base', 'strips', 'window', 'sky']) paints[name].color.copy(look[name]);
    paints.floor.color.copy(look.base).multiplyScalar(0.45);
    environments.push(pmrem.fromScene(scene, 0.03, 0.01, 30).texture);
    await pause();
  }
  pmrem.dispose();
  scene.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
  return environments;
}
