import * as THREE from 'three';
import { unpack } from '../shapes/pack.js';
import { outdoorMaterial } from './land.js';
import { SPAN } from './sizes.js';

const REACH = 34;

/** A long stone viaduct with catenary masts, repeated under the train. */
export class Track {
  /** The shapes are from viaduct.js. */
  constructor({ arch, mast }) {
    this.group = new THREE.Group();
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
    this.spans = new THREE.InstancedMesh(unpack(arch), stone, REACH * 2);
    const m = new THREE.Matrix4();
    for (let i = 0; i < REACH * 2; i++) this.spans.setMatrixAt(i, m.makeTranslation((i - REACH) * SPAN, 0, 0));
    this.spans.frustumCulled = false;

    // Masts stand on the passengers' side, so they flick past the window and through the sunlight.
    const steel = outdoorMaterial();
    this.masts = new THREE.InstancedMesh(unpack(mast), steel, REACH);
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
