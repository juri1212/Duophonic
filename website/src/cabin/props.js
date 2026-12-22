import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { unpack } from '../shapes/pack.js';

const box = (w, h, d, r, s = 4) => new RoundedBoxGeometry(w, h, d, s, Math.min(r, w / 2.01, h / 2.01, d / 2.01));
const clean = (g) => {
  const flat = g.index ? g.toNonIndexed() : g;
  for (const name of Object.keys(flat.attributes)) if (!['position', 'normal', 'uv'].includes(name)) flat.deleteAttribute(name);
  return flat;
};
const join = (list) => mergeGeometries(list.map(clean));
const standard = (options) => new THREE.MeshStandardMaterial(options);

const shadowed = (geometry, material) => {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
};

/** Over-ear headphones with aluminum cups and a knit canopy, centered between the ears. The shapes are from headphones.js. */
export function headphones(shapes) {
  const group = new THREE.Group(), add = (shape, options) => group.add(shadowed(unpack(shapes[shape]), standard(options)));
  add('cups', { color: '#e8623d', roughness: 0.46, metalness: 0.45 });
  add('steel', { color: '#a9adb0', roughness: 0.3, metalness: 1 });
  add('pads', { color: '#6e2c1e', roughness: 0.95 });
  add('liners', { color: '#3a2a26', roughness: 1, side: THREE.DoubleSide });
  add('canopy', { color: '#c98468', roughness: 0.9, side: THREE.DoubleSide });
  return group;
}

/** A pair of white in-ear buds with short stems. */
export function earbuds({ x, y, z }) {
  const group = new THREE.Group();
  const white = [], dark = [];
  for (const s of [-1, 1]) {
    const bud = join([
      new THREE.SphereGeometry(0.0082, 20, 16).scale(0.95, 1.05, 1.1),
      new THREE.CapsuleGeometry(0.0033, 0.019, 6, 14).rotateX(-0.2).translate(s * 0.0035, -0.0125, 0.0045),
    ]).rotateZ(s * 0.12);
    white.push(bud.translate(s * x, y, z));
    dark.push(new THREE.CapsuleGeometry(0.0013, 0.005, 4, 8).rotateX(-0.2).translate(s * (x + 0.0072), y - 0.004, z + 0.002));
  }
  group.add(shadowed(join(white), standard({ color: '#f6f7f8', roughness: 0.22 })), shadowed(join(dark), standard({ color: '#22262a', roughness: 0.4 })));
  return group;
}

function keyboardTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 2048; canvas.height = 860;
  const c = canvas.getContext('2d');
  c.fillStyle = '#101214'; c.fillRect(0, 0, 2048, 860);
  const rows = [
    ['esc', ...Array.from({ length: 12 }, (_, i) => `F${i + 1}`), ''],
    [...'`1234567890-=', 'delete'], ['tab', ...'QWERTYUIOP[]\\'], ['caps', ..."ASDFGHJKL;'", 'return'],
    ['shift', ...'ZXCVBNM,./', 'shift'], ['fn', 'control', 'option', 'command', ' ', 'command', 'option', '<', '^', '>'],
  ];
  const widths = [null, [...Array(13).fill(1), 1.5], [1.5, ...Array(13).fill(1)], [1.75, ...Array(11).fill(1), 1.75], [2.25, ...Array(10).fill(1), 2.25], [1, 1, 1, 1.25, 5, 1.25, 1, 1, 1, 1]];
  rows.forEach((row, r) => {
    const w = widths[r] ?? [1.5, ...Array(12).fill(1), 1];
    const total = w.reduce((a, b) => a + b, 0), y = 18 + r * 139;
    let x = 14;
    row.forEach((label, i) => {
      const kw = (w[i] / total) * 2020;
      c.fillStyle = '#1b1e21';
      c.beginPath(); c.roundRect(x + 5, y, kw - 10, 122, 16); c.fill();
      c.fillStyle = 'rgba(235,245,248,.86)';
      c.font = `${label.length > 1 ? 26 : 44}px ui-sans-serif, system-ui, sans-serif`;
      c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(label, x + kw / 2, y + 62);
      x += kw;
    });
  });
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

export const SCREEN = { w: 0.294, h: 0.19 };

/** A slim notebook; the hinge is at the origin and the keyboard extends towards -x, facing its user. */
export function laptop(screenTexture) {
  const group = new THREE.Group();
  const shell = standard({ color: '#8f959c', roughness: 0.34, metalness: 0.92 });
  const dark = standard({ color: '#0a0b0d', roughness: 0.25 });
  const base = shadowed(box(0.214, 0.0105, 0.306, 0.0052, 5).translate(-0.107, 0.0062, 0), shell);
  const keys = shadowed(new THREE.PlaneGeometry(0.272, 0.113).rotateX(-Math.PI / 2).rotateY(-Math.PI / 2).translate(-0.072, 0.01172, 0),
    standard({ map: keyboardTexture(), roughness: 0.6, emissive: '#ffffff', emissiveIntensity: 0.25 }));
  keys.material.emissiveMap = keys.material.map;
  const pad = shadowed(new THREE.PlaneGeometry(0.13, 0.076).rotateX(-Math.PI / 2).rotateY(-Math.PI / 2).translate(-0.172, 0.01173, 0), standard({ color: '#7f858c', roughness: 0.22, metalness: 0.8 }));
  const lid = new THREE.Group();
  lid.add(shadowed(box(0.0046, 0.21, 0.306, 0.0022, 4).translate(0.0023, 0.105, 0), shell));
  lid.add(shadowed(new THREE.PlaneGeometry(0.3, 0.2035).rotateY(-Math.PI / 2).translate(-0.0002, 0.1055, 0), dark));
  const material = new THREE.MeshBasicMaterial({ map: screenTexture, color: new THREE.Color(1.25, 1.25, 1.25) });
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(SCREEN.w, SCREEN.h).rotateY(-Math.PI / 2).translate(-0.0006, 0.1065, 0), material);
  lid.add(screen);
  lid.position.set(0, 0.0105, 0);
  lid.rotation.z = -0.3;
  group.add(base, keys, pad, lid);
  // Two stripes on the lid: one line that splits in two, like the app's icon.
  const sticker = new THREE.Mesh(new THREE.PlaneGeometry(0.046, 0.046).rotateY(Math.PI / 2).translate(0.0049, 0.108, 0), stickerMaterial());
  lid.add(sticker);
  return { group, lid, screen, material };
}

function stickerMaterial() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const c = canvas.getContext('2d');
  c.fillStyle = '#1c7f7a'; c.beginPath(); c.roundRect(4, 4, 248, 248, 60); c.fill();
  c.strokeStyle = c.fillStyle = '#cfe3e1'; c.lineWidth = 13; c.lineJoin = 'round';
  c.beginPath(); c.moveTo(118, 60); c.quadraticCurveTo(128, 34, 138, 60); c.lineTo(138, 92); c.lineTo(118, 92); c.fill();
  c.beginPath(); c.roundRect(103, 90, 50, 44, 14); c.fill();
  c.beginPath(); c.moveTo(128, 134); c.lineTo(128, 142); c.bezierCurveTo(118, 156, 82, 150, 81, 178); c.moveTo(128, 142); c.bezierCurveTo(138, 156, 174, 150, 175, 178); c.stroke();
  c.lineWidth = 15;
  for (const x of [81, 175]) { c.beginPath(); c.roundRect(x - 13, 178, 26, 36, 13); c.stroke(); }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  return standard({ map, transparent: true, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2 });
}
