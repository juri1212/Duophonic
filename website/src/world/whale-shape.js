import * as THREE from 'three';

// Half width, back and belly along the body, from the snout (0) to the tail stock (1); a humpback's proportions.
const profile = [
  [0, 0.004, 0.004, -0.008], [0.02, 0.022, 0.014, -0.03], [0.06, 0.044, 0.024, -0.058], [0.12, 0.062, 0.036, -0.083], [0.2, 0.078, 0.054, -0.1],
  [0.3, 0.086, 0.069, -0.104], [0.42, 0.08, 0.07, -0.09], [0.54, 0.064, 0.061, -0.066], [0.66, 0.045, 0.049, -0.045], [0.78, 0.027, 0.037, -0.031],
  [0.88, 0.015, 0.029, -0.023], [0.95, 0.01, 0.021, -0.017], [1, 0.007, 0.01, -0.008],
];
const curve = new THREE.CatmullRomCurve3(profile.map(([t, w]) => new THREE.Vector3(t, w, 0)));
const curveY = new THREE.CatmullRomCurve3(profile.map(([t, , a, b]) => new THREE.Vector3(t, a, b)));

function grid(rows, columns, point) {
  const positions = [], fin = [], index = [];
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= columns; i++) {
      const [x, y, z, f = 0] = point(j / rows, i / columns);
      positions.push(x, y, z); fin.push(f);
      if (j < rows && i < columns) { const a = j * (columns + 1) + i; index.push(a, a + 1, a + columns + 1, a + 1, a + columns + 2, a + columns + 1); }
    }
  }
  return { positions, fin, index };
}

const foil = (v) => Math.sin(Math.PI * v ** 0.62);

/** The whale's body, one meter long, its head towards +x. */
export function whaleShape() {
  const parts = [];
  parts.push(grid(110, 56, (j, i) => {
    const p = curve.getPoint(j), q = curveY.getPoint(j);
    const a = i * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    const n = 0.86;
    let y = s > 0 ? q.y * s ** n : q.z * (-s) ** n;
    // Dorsal hump.
    if (s > 0) y += 0.026 * Math.exp(-(((p.x - 0.672) / (p.x > 0.672 ? 0.014 : 0.04)) ** 2)) * s ** 9 + 0.007 * Math.exp(-(((p.x - 0.63) / 0.06) ** 2)) * s ** 3;
    return [0.5 - p.x, y, p.y * Math.sign(c) * Math.abs(c) ** n];
  }));
  for (const s of [-1, 1]) {
    // Long pectoral fins with a knobby leading edge.
    parts.push(grid(44, 20, (u, k) => {
      const top = k < 0.5, v = top ? k * 2 : 2 - k * 2;
      const chord = 0.062 * (1 - u ** 2.4) ** 0.5 * (0.78 + 0.35 * Math.sin(Math.PI * Math.min(1, u * 1.15 + 0.12)));
      const lead = 0.262 - 0.03 * u - 0.075 * u * u + 0.004 * Math.max(0, Math.sin(u * 42)) * (1 - v);
      const thick = foil(v) * 0.013 * (1 - u * 0.85) * (top ? 1 : -0.8);
      const reach = 0.055 + u * 0.245;
      return [lead - v * chord, -0.052 - u * 0.075 + thick, s * reach, u * s];
    }));
    // Flukes.
    parts.push(grid(36, 20, (u, k) => {
      const top = k < 0.5, v = top ? k * 2 : 2 - k * 2;
      const lead = -0.452 - 0.012 * u - 0.072 * u ** 1.7;
      const trail = -0.527 + 0.018 * Math.exp(-u * 16) - 0.02 * Math.sin(u * Math.PI) - 0.0095 * u + 0.0025 * Math.sin(u * 60) * (1 - u);
      const thick = foil(v) * 0.0105 * (1 - u * 0.9) * (top ? 1 : -1);
      return [lead + (trail - lead) * v * (1 - Math.max(0, u - 0.97) * 10), 0.002 + 0.012 * u * u + thick, s * (u * 0.172), 0];
    }));
  }
  const positions = [], fin = [], index = [];
  for (const part of parts) {
    const base = positions.length / 3;
    positions.push(...part.positions); fin.push(...part.fin); index.push(...part.index.map((i) => i + base));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('fin', new THREE.Float32BufferAttribute(fin, 1));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}
