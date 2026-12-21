import * as THREE from 'three';
import { merge, outdoorMaterial, paint } from './land.js';
import { WATER } from './water.js';

const SPAN = 24, REACH = 34;

/** A long stone viaduct with catenary masts, repeated under the train. */
export class Track {
  constructor() {
    this.group = new THREE.Group();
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
    const stone = outdoorMaterial({
      surface: /* glsl */ `
        vec2 b = abs(n.z) > .5 ? vec2(vL.x, vP.y) : vec2(vL.z, vP.y);
        float near = 1. - smoothstep(40., 170., dist);
        vec2 cell = vec2(b.x / 1.5 + step(.5, fract(b.y / 1.5)) * .5, b.y / .75);
        vec2 f = abs(fract(cell) - .5);
        vec3 q = vec3(vP.x + uGround, vP.yz);
        if (abs(n.y) < .7 && vL.y < -1.2) {
          base *= mix(1., .7 + .5 * hash(vec3(floor(cell), 1.)), near);
          base *= mix(1., .5, near * smoothstep(.45, .49, max(f.x + .012, f.y)));
        }
        base *= .6 + .75 * fbm(q * vec3(.5, .18, .5));
        base = mix(base, vec3(.035, .045, .025), smoothstep(-12.6, -14.6, vP.y) * .85);
        n = bump(n, q * 1.7, .3 * near);
        ao = smoothstep(-5., -1.5, -abs(vP.z)) * .0 + .75;`,
    });
    this.spans = new THREE.InstancedMesh(merge(parts), stone, REACH * 2);
    const m = new THREE.Matrix4();
    for (let i = 0; i < REACH * 2; i++) this.spans.setMatrixAt(i, m.makeTranslation((i - REACH) * SPAN, 0, 0));
    this.spans.frustumCulled = false;

    // Masts stand on the passengers' side, so they flick past the window and through the sunlight.
    const steel = outdoorMaterial();
    const mast = merge([
      paint(new THREE.CylinderGeometry(0.1, 0.15, 7.2, 6).translate(0, 2.9, -3.2), '#83888a', '#565a5c'),
      paint(new THREE.BoxGeometry(0.09, 0.09, 3.4).translate(0, 5.9, -1.6), '#7d8284'),
      paint(new THREE.BoxGeometry(0.06, 0.06, 3.5).rotateX(-0.26).translate(0, 6.3, -1.6), '#7d8284'),
    ]);
    this.masts = new THREE.InstancedMesh(mast, steel, REACH);
    for (let i = 0; i < REACH; i++) this.masts.setMatrixAt(i, m.makeTranslation((i - REACH / 2) * 48, 0, 0));
    this.masts.frustumCulled = false;
    const points = [];
    for (let i = -REACH / 2; i < REACH / 2; i++) {
      for (let j = 0; j < 8; j++) {
        const at = (u) => [i * 48 + u * 48, 6.3 - 4 * u * (1 - u) * 0.75, 0];
        points.push(...at(j / 8), ...at((j + 1) / 8));
      }
      points.push(i * 48, 5.3, 0, i * 48 + 48, 5.3, 0);
    }
    this.wires = new THREE.LineSegments(
      new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(points, 3)),
      new THREE.LineBasicMaterial({ color: '#15161a', transparent: true, opacity: 0.6 }),
    );
    this.wires.frustumCulled = false;
    this.group.add(this.spans, this.masts, this.wires);
  }

  update(travel) {
    this.spans.position.x = -(travel % SPAN);
    const x = 24 - (travel % 48);
    this.masts.position.x = x;
    this.wires.position.x = x;
  }
}
