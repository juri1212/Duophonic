import * as THREE from 'three';
import { merge, paint } from './paint.js';
import { SPAN, WATER } from './sizes.js';

/** One arch of the viaduct, and one catenary mast. */
export function viaduct() {
  const bottom = WATER - 5, top = -1.1;
  const arch = new THREE.Shape();
  arch.moveTo(-SPAN / 2, bottom); arch.lineTo(-SPAN / 2, top); arch.lineTo(SPAN / 2, top); arch.lineTo(SPAN / 2, bottom);
  arch.lineTo(SPAN / 2 - 2, bottom); arch.lineTo(SPAN / 2 - 2, WATER + 3.6);
  arch.absarc(0, WATER + 3.6, SPAN / 2 - 2, 0, Math.PI, false);
  arch.lineTo(-SPAN / 2 + 2, bottom);
  const wall = new THREE.ExtrudeGeometry(arch, { depth: 6.4, bevelEnabled: false, curveSegments: 20 }).translate(0, 0, -3.2);
  const parts = [
    paint(wall, '#7f7b76', '#524e4a'),
    paint(new THREE.BoxGeometry(SPAN, 0.55, 7.6).translate(0, top + 0.25, 0), '#8f8b85', '#6b6762'),
    paint(new THREE.BoxGeometry(SPAN, 0.5, 5).translate(0, -0.45, 0), '#4d4741'),
    ...[-3.65, 3.65].map((z) => paint(new THREE.BoxGeometry(SPAN, 0.9, 0.28).translate(0, -0.3, z), '#928e88', '#75716b')),
    ...[-0.72, 0.72].map((z) => paint(new THREE.BoxGeometry(SPAN, 0.16, 0.09).translate(0, -0.1, z), '#8a8f94', '#4a3a30')),
    ...[-12, 12].map((x) => paint(new THREE.CylinderGeometry(1.5, 2.6, 5.4, 4).rotateY(Math.PI / 4).scale(0.9, 1, 1.9).translate(x, WATER + 0.6, 0), '#7a7168', '#3c3731')),
  ];
  const mast = merge([
    paint(new THREE.CylinderGeometry(0.1, 0.15, 7.2, 6).translate(0, 2.9, -3.2), '#83888a', '#565a5c'),
    paint(new THREE.BoxGeometry(0.09, 0.09, 3.4).translate(0, 5.9, -1.6), '#7d8284'),
    paint(new THREE.BoxGeometry(0.06, 0.06, 3.5).rotateX(-0.26).translate(0, 6.3, -1.6), '#7d8284'),
  ]);
  return { arch: merge(parts), mast };
}
