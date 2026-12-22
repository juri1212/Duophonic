import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { join } from './interior.js';

/** Over-ear headphones, centered between the ears. */
export function headphoneShapes(width = 0.074) {
  const cups = [], cushions = [], steel = [], liners = [];
  const cup = (s) => {
    const g = new RoundedBoxGeometry(0.03, 0.09, 0.07, 10, 0.0149);
    // Round the corners in the side view and dome the outer face.
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      let [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
      const u = y / 0.045, v = z / 0.035;
      const n = Math.max(1, (Math.abs(u) ** 3.4 + Math.abs(v) ** 3.4) ** (1 / 3.4));
      y /= n; z /= n;
      if (x * s > 0) x += s * 0.005 * (1 - Math.min(1, u * u * 0.5 + v * v * 0.5));
      p.setXYZ(i, x, y, z);
    }
    g.computeVertexNormals();
    return g;
  };
  for (const s of [-1, 1]) {
    const x = s * (width + 0.015);
    cups.push(cup(s).rotateZ(s * 0.05).translate(x, 0, 0));
    const pad = new THREE.TorusGeometry(0.027, 0.0125, 14, 40).scale(0.98, 1.28, 1.15).rotateY(Math.PI / 2).translate(s * (width - 0.007), 0, 0);
    cushions.push(pad);
    liners.push(new THREE.CircleGeometry(0.027, 28).scale(1, 1.28, 1).rotateY(s * Math.PI / 2).translate(s * (width + 0.0005), 0, 0));
    steel.push(new THREE.CylinderGeometry(0.0029, 0.0029, 0.04, 14).rotateZ(s * 0.1).translate(x - s * 0.001, 0.058, 0));
  }
  steel.push(new THREE.CylinderGeometry(0.005, 0.005, 0.007, 20).translate(-(width + 0.014), 0.047, 0.018));

  // The frame follows an arch from cup to cup; the canopy hangs just under it.
  const arch = (r, h, from = 0.03) => {
    const points = [];
    for (let i = 0; i <= 40; i++) {
      const a = from + (Math.PI - from * 2) * (i / 40);
      const c = Math.cos(a), k = Math.sin(a);
      points.push(new THREE.Vector3(Math.sign(c) * Math.abs(c) ** 0.72 * r, 0.074 + k ** 0.8 * h, 0));
    }
    return new THREE.CatmullRomCurve3(points);
  };
  const height = 0.069;
  for (const z of [-0.017, 0.017]) steel.push(new THREE.TubeGeometry(arch(width + 0.014, height), 60, 0.0029, 10).translate(0, 0, z));
  for (const s of [-1, 1]) steel.push(new THREE.CylinderGeometry(0.0029, 0.0029, 0.034, 10).rotateX(Math.PI / 2).translate(s * (width + 0.014), 0.0765, 0));
  const curve = arch(width + 0.011, height - 0.004, 0.12), mesh = [], uv = [], index = [];
  const across = 8, along = 48;
  for (let i = 0; i <= along; i++) {
    const p = curve.getPoint(i / along);
    for (let j = 0; j <= across; j++) {
      const v = (j / across) * 2 - 1;
      mesh.push(p.x * (1 - 0.02 * (1 - v * v)), p.y - 0.005 * (1 - v * v), v * 0.0165);
      uv.push((i / along) * 40, j / across * 6);
      if (i < along && j < across) { const a = i * (across + 1) + j; index.push(a, a + 1, a + across + 1, a + 1, a + across + 2, a + across + 1); }
    }
  }
  const sheet = new THREE.BufferGeometry();
  sheet.setAttribute('position', new THREE.Float32BufferAttribute(mesh, 3));
  sheet.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  sheet.setIndex(index); sheet.computeVertexNormals();

  return { cups: join(cups), steel: join(steel), pads: join(cushions), liners: join(liners), canopy: sheet };
}
