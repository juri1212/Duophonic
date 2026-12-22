import * as THREE from 'three';
import { random } from '../world/land.js';

/** Tileable surface detail, generated at load instead of downloaded. */
function heightTexture(size, height, { strength = 2, repeat = 1, tone } = {}) {
  const h = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) h[y * size + x] = height(x, y, size);
  const normal = new Uint8Array(size * size * 4), color = tone && new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const row = y * size, above = ((y + size - 1) % size) * size, below = ((y + 1) % size) * size;
    for (let x = 0; x < size; x++) {
      const nx = (h[row + ((x + size - 1) % size)] - h[row + ((x + 1) % size)]) * strength, ny = (h[above + x] - h[below + x]) * strength;
      const l = Math.sqrt(nx * nx + ny * ny + 1), i = (row + x) * 4;
      normal[i] = (nx / l * 0.5 + 0.5) * 255; normal[i + 1] = (ny / l * 0.5 + 0.5) * 255; normal[i + 2] = (1 / l * 0.5 + 0.5) * 255; normal[i + 3] = 255;
      if (tone) { const [r, g, b] = tone(h[row + x], x, y); color[i] = r; color[i + 1] = g; color[i + 2] = b; color[i + 3] = 255; }
    }
  }
  const make = (data, srgb) => {
    const t = new THREE.DataTexture(data, size, size);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.setScalar(repeat);
    t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true; t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };
  return { normalMap: make(normal, false), map: tone ? make(color, true) : null };
}

const grey = (v) => { const c = Math.round(Math.min(Math.max(v, 0), 1) * 255); return [c, c, c]; };

export function weave() {
  const r = random(3), fleck = Float32Array.from({ length: 128 * 128 }, () => r());
  return heightTexture(256, (x, y) => {
    const u = (x / 8) * Math.PI, v = (y / 8) * Math.PI;
    const over = (Math.floor(x / 8) + Math.floor(y / 8)) % 2 === 0;
    return (over ? Math.abs(Math.sin(u)) * 0.8 + 0.2 : Math.abs(Math.sin(v)) * 0.7) + fleck[(y >> 1) * 128 + (x >> 1)] * 0.35;
  }, { strength: 0.8, tone: (h) => grey(0.62 + h * 0.3) });
}

export function leather() {
  const r = random(9), cells = Array.from({ length: 256 }, () => []);
  // Sorted into 16 by 16 cells, so that every pixel only looks at the points around it.
  for (let i = 0; i < 420; i++) { const p = [r() * 256, r() * 256]; cells[(p[1] >> 4) * 16 + (p[0] >> 4)].push(p); }
  const around = cells.map((_, i) => {
    const list = [];
    for (let v = -3; v <= 3; v++) for (let u = -3; u <= 3; u++) {
      const cx = (i % 16) + u, cy = (i >> 4) + v;
      for (const [x, y] of cells[((cy + 16) % 16) * 16 + ((cx + 16) % 16)]) list.push(x + Math.floor(cx / 16) * 256, y + Math.floor(cy / 16) * 256);
    }
    return list;
  });
  return heightTexture(256, (x, y) => {
    const list = around[(y >> 4) * 16 + (x >> 4)];
    let a = 1e9, b = 1e9;
    for (let i = 0; i < list.length; i += 2) {
      const dx = x - list[i], dy = y - list[i + 1], d = dx * dx + dy * dy;
      if (d < a) { b = a; a = d; } else if (d < b) b = d;
    }
    return Math.min((Math.sqrt(b) - Math.sqrt(a)) / 5, 1);
  }, { strength: 0.9, tone: (h) => grey(0.8 + h * 0.18) });
}

export function carpet() {
  const r = random(21), n = Float32Array.from({ length: 256 * 256 }, () => r());
  return heightTexture(256, (x, y) => n[y * 256 + x], { strength: 1.4, tone: (h, x, y) => grey(0.55 + h * 0.35 + (Math.floor(x / 32) % 2 ? 0.06 : 0) + (Math.floor((x + y) / 128) % 2 ? 0.02 : 0)) });
}

export function wood() {
  const r = random(33), phase = Array.from({ length: 6 }, () => r() * 6.28);
  const tau = Math.PI * 2;
  return heightTexture(512, (x, y, s) => {
    const u = x / s, v = y / s;
    const warp = Math.sin(v * tau + phase[0]) * 0.2 + Math.sin(v * tau * 2 + phase[1]) * 0.07 + Math.sin(v * tau * 3 + u * tau + phase[2]) * 0.07;
    const ring = Math.sin((u * 7 + warp) * tau + phase[3]) * 0.5 + 0.5;
    const pore = Math.sin(u * 97 * tau + Math.sin(v * tau * 2) * 3 + phase[4]) * 0.5 + 0.5;
    return ring * 0.65 + pore * 0.25 + Math.abs(Math.sin(u * 211 * tau + v * tau * 5)) * 0.1;
  }, { strength: 0.25, tone: (h) => [108 + h * 30, 68 + h * 21, 45 + h * 14] });
}
