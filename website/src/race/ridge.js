import * as THREE from 'three';
import { pack } from '../shapes/pack.js';
import { noise2 } from '../world/scenery.js';
import { WATER } from '../world/sizes.js';
import { crest, ridges, smooth } from './line.js';

/** Rows of points across: close together on the trail, further apart on the rocks. `a` leads away from the train. */
const across = [-4.5, -4, -3.4, -2.8, -2.3, -1.9, -1.5, -1.2, -0.9, -0.6, -0.3, 0, 0.3, 0.6, 0.9, 1.2, 1.6, 2, 2.6, 3.3, 4.2, 5.2, 6.4, 7.8, 9.4, 11.2, 13.2, 15.4, 18];

/** A rocky ridge that rises from the water next to the line, just wide enough for a trail. */
export function ridge() {
  const n = noise2(77), bottom = WATER - 3;
  const height = (x, a, { from, to }) => {
    const ends = smooth(from - 1, from + 14, x + (n(a * 0.5 + 40, 3) - 0.5) * 7) * smooth(to + 6, to + 0.5, x - (n(a * 0.6 + 80, 9) - 0.5) * 3 * smooth(0.8, 2, Math.abs(a)));
    const crag = n(x * 0.09 + 10, a * 0.3 + 20) * 0.6 + n(x * 0.27 + 50, a * 0.7 + 90) * 0.4, side = Math.max(0, Math.abs(a) - 1.15);
    // Steep towards the train, a slope on the other side.
    const drop = a < 0 ? side ** 0.75 * 6.6 * (0.65 + crag * 0.7) : side * 1.05 * (0.55 + crag * 0.95);
    const bump = side > 0 ? (n(x * 0.5, a * 1.3 + 7) - 0.35) * Math.min(1.5, side * 0.9) : (n(x * 0.8, a * 2 + 60) - 0.5) * 0.07 + 0.09 * smooth(0.4, 1.1, Math.abs(a));
    return bottom + (Math.max(bottom, crest(x) - drop + bump) - bottom) * ends;
  };
  const color = new THREE.Color(), rock = new THREE.Color('#77706a'), dirt = new THREE.Color('#8a6a4c'), grass = new THREE.Color('#5b6132');
  return ridges.map((part) => {
    const { from, to, z } = part, away = Math.sign(z), rows = Math.ceil((to - from + 12) / 0.9), wide = across.length;
    const positions = [], colors = [], index = [];
    for (let i = 0; i <= rows; i++) {
      const x = from - 4 + i * 0.9;
      across.forEach((a, j) => {
        const y = height(x, a, part);
        positions.push(x, y, z + a * away);
        const trail = 1 - smooth(0.75, 1.35, Math.abs(a) + (n(x * 0.7, a * 2) - 0.5) * 0.7), green = smooth(0.35, 0.6, n(x * 0.12 + 7, a * 0.3 + 30)) * smooth(8, 1, Math.abs(crest(x) - y));
        color.copy(rock).lerp(grass, green * (a < 0 ? 0.6 : 0.9)).lerp(dirt, trail);
        if (y < WATER + 1) color.multiplyScalar(0.5);
        colors.push(color.r, color.g, color.b);
        if (i < rows && j < wide - 1) { const k = i * wide + j; index.push(...(away > 0 ? [k, k + 1, k + wide, k + 1, k + wide + 1, k + wide] : [k, k + wide, k + 1, k + 1, k + wide, k + wide + 1])); }
      });
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((positions.length / 3) * 2), 2));
    g.setIndex(index);
    g.computeVertexNormals();
    return pack(g);
  });
}
