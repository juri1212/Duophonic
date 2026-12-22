import * as THREE from 'three';
import { unpack } from '../shapes/pack.js';
import { WATER } from './sizes.js';
import { noiseGLSL, skyGLSL, skyUniforms } from './sky.js';

/** The scenery repeats after this many meters; haze hides the seam. */
export const PERIOD = 3200;

/** Everything outdoors: vertex colors under the sun and the sky, fading into the air. */
export const outdoorUniforms = {
  ...skyUniforms, uNight: { value: 0 }, uGlowPos: { value: new THREE.Vector4(0, 0, 0, 0) }, uGround: { value: 0 }, uPlain: { value: 0 },
};

export function outdoorMaterial({ surface = '', header = '', vertexSurface = '', uniforms = {}, ...rest } = {}) {
  return new THREE.ShaderMaterial({
    vertexShader: /* glsl */ `
      attribute vec3 color; varying vec3 vP, vN, vC, vL; varying vec2 vUv; varying float vSeed;
      uniform float uClock;
      void main() {
        vC = color; vUv = uv; vL = position; vSeed = 0.;
        vec4 p = vec4(position, 1.); vec3 n = normal;
        ${vertexSurface}
        #ifdef USE_INSTANCING
          vSeed = fract(instanceMatrix[3][0] * .37 + instanceMatrix[3][2] * .73);
          p = instanceMatrix * p; n = mat3(instanceMatrix) * n;
        #endif
        vec4 w = modelMatrix * p; vP = w.xyz; vN = mat3(modelMatrix) * n;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vP, vN, vC, vL; varying vec2 vUv; varying float vSeed;
      uniform float uNight, uGround, uPlain; uniform vec4 uGlowPos;
      ${noiseGLSL}
      ${skyGLSL}
      ${header}
      /** Tilts a normal by a noise height field in world space. The reflection on the water is too choppy to show that. */
      vec3 bump(vec3 n, vec3 p, float k) {
        if (uPlain > .5) return n;
        float e = .35; float h = fbm(p);
        vec3 g = vec3(fbm(p + vec3(e, 0, 0)) - h, fbm(p + vec3(0, e, 0)) - h, fbm(p + vec3(0, 0, e)) - h) / e;
        return normalize(n - (g - n * dot(g, n)) * k);
      }
      void main() {
        // Geometry without normals is meant to look faceted.
        vec3 n = dot(vN, vN) < 1e-6 ? normalize(cross(dFdx(vP), dFdy(vP))) : normalize(vN) * (gl_FrontFacing ? 1. : -1.);
        vec3 toEye = cameraPosition - vP; float dist = length(toEye); vec3 v = toEye / dist;
        vec3 base = vC; vec3 glow = vec3(0.); float gloss = 0., rough = 2., thin = 0., alpha = 1., ao = 1.;
        ${surface}
        float ndl = dot(n, uSunDir);
        vec3 sky = skyColor(normalize(vec3(n.x, abs(n.y) * .7 + .3, n.z)), 7.) * (.55 + .45 * n.y);
        vec3 col = base * (sky * ao + uSunCol * max(ndl, 0.));
        // Leaves let some of the low sun through.
        col += base * uSunCol * vec3(1., .9, .4) * thin * pow(max(dot(-v, uSunDir), 0.), 3.) * .8;
        if (gloss > 0.) {
          vec3 r = reflect(-v, n); r.y = r.y < 0. ? -r.y * .4 : r.y;
          float fr = .045 + .955 * pow(1. - clamp(dot(n, v), 0., 1.), 5.);
          col = mix(col, skyColor(normalize(r), rough), fr * gloss);
          col += uSunCol * pow(max(dot(reflect(-v, n), uSunDir), 0.), 420.) * 9. * gloss;
        }
        vec3 wd = uGlowPos.xyz - vP; float wr = length(wd);
        col += (base * .8 + .02) * vec3(.08, 1., .92) * uGlowPos.w * clamp(dot(n, wd / wr) * .7 + .3, 0., 1.) * exp(-wr * .04);
        float haze = 1. - exp(-dist * dist * 9e-8 - dist * 2.6e-4 * exp(-max(vP.y + 15., 0.) * .006));
        col = mix(col, hazeColor(-v), haze);
        gl_FragColor = vec4(col + glow, alpha);
      }`,
    uniforms: { ...outdoorUniforms, ...uniforms },
    ...rest,
  });
}

/** Trees and what they look like from far away. */
const FAR = { pineA: 'farPineA', pineB: 'farPineB', broadleaf: 'farBroadleaf' };

export class Land {
  group = new THREE.Group();
  items = [];

  /** Puts up what scenery.js worked out. */
  constructor({ islands, shapes }) {
    const ground = outdoorMaterial({
      surface: /* glsl */ `
        vec3 q = vec3(vP.x + uGround, vP.yz);
        float steep = smoothstep(.86, .6, n.y), d = fbm(q * vec3(.22, .55, .22));
        n = bump(n, q * vec3(.3, .75, .3), mix(.35, 1.5, steep));
        base *= .55 + d * .95;
        base = mix(base, base * vec3(.8, .75, .75) * (.5 + 1. * vnoise(q * vec3(.1, 2.6, .1))), steep * .8);
        ao = .55 + .45 * d; if (vP.y < -14.2) { gloss = .5; base *= .6; }`,
    });
    const foliage = outdoorMaterial({
      surface: 'base *= .7 + .75 * vSeed; base = mix(base, base * vec3(1.9, 1.15, .55), step(.8, vSeed) * .7); ao = .45 + .55 * smoothstep(.0, .9, vL.y); thin = .9;',
      vertexSurface: 'p.x += sin(uClock * 1.3 + position.y * 2.) * .008 * position.y;',
      side: THREE.DoubleSide,
    });
    const houses = outdoorMaterial({
      // Window glass is painted pure yellow and lights up towards the evening.
      surface: 'float w = step(.95, vC.r) * step(.9, vC.g) * step(vC.b, .01); base = mix(base, vec3(.03, .035, .04), w); gloss = w * .8; glow += vec3(3.2, 1.7, .62) * w * uNight * step(.3, fract(vSeed * 7.));',
    });
    const shape = Object.fromEntries(Object.entries(shapes).map(([name, data]) => [name, unpack(data)]));
    for (const island of islands) {
      const group = new THREE.Group(), trees = [];
      group.add(new THREE.Mesh(unpack(island.ground), ground));
      for (const { shape: name, places, count, sphere: [x, y, z, radius] } of island.things) {
        const far = FAR[name], material = far ? foliage : houses;
        const mesh = new THREE.InstancedMesh(shape[name], material, 0);
        mesh.count = count;
        mesh.instanceMatrix = new THREE.InstancedBufferAttribute(places, 16);
        mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(x, y, z), radius);
        group.add(mesh);
        if (!far) continue;
        const light = new THREE.InstancedMesh(shape[far], material, 0);
        light.count = count; light.instanceMatrix = mesh.instanceMatrix; light.boundingSphere = mesh.boundingSphere;
        group.add(light);
        trees.push([mesh, light]);
      }
      if (island.tower) {
        const { x, y, scale } = island.tower, tower = new THREE.Mesh(shape.lighthouse, houses);
        tower.position.set(x, y, 0);
        tower.scale.setScalar(scale);
        group.add(tower);
      }
      group.position.set(island.x, WATER, island.z);
      this.group.add(group);
      this.items.push({ group, trees, x: island.x, z: island.z, r: island.r });
    }
    this.#boats(shape.boat);
    this.mountains = this.#mountains(shape.mountains);
    this.group.add(this.mountains);
  }

  #boats(geometry) {
    const material = outdoorMaterial({ side: THREE.DoubleSide });
    for (const [x, z, s, a] of [[260, -130, 1.3, 0.3], [700, -240, 1.6, -0.4], [980, -190, 1.2, 0.2], [1480, -150, 1.4, 0.5], [2020, -260, 1.5, -0.2], [2680, -130, 1.3, 0.1], [520, 120, 1.3, 0.4], [1500, 150, 1.4, -0.3]]) {
      const boat = new THREE.Mesh(geometry, material);
      boat.position.set(x, WATER, z);
      boat.scale.setScalar(s);
      boat.rotation.y = a;
      this.group.add(boat);
      this.items.push({ group: boat, x, r: 10, boat: a });
    }
  }

  /** The far range is lit by the same sun. It turns slowly instead of passing by. */
  #mountains(geometry) {
    const group = new THREE.Group();
    const material = outdoorMaterial({
      surface: /* glsl */ `
        vec3 q = vL * .006; float d = fbm(q), fine = fbm(vL * vec3(.03, .05, .03));
        n = bump(n, vL * vec3(.012, .02, .012), .75);
        float rock = smoothstep(.82, .58, n.y);
        base = mix(vec3(.05, .06, .036), vec3(.105, .098, .092), clamp(rock + smoothstep(330., 620., vL.y + d * 260.), 0., 1.)) * (.55 + .8 * fine);
        float snow = smoothstep(700., 900., vL.y + (d - .5) * 420.) * smoothstep(.5, .66, n.y + (fine - .5) * .25);
        base = mix(base, vec3(.62, .65, .7), snow);
        dist *= .74;`,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    group.add(mesh);
    return group;
  }

  update(travel, clock) {
    for (const item of this.items) {
      const x = item.x - travel;
      item.group.position.x = (((x + PERIOD / 2) % PERIOD) + PERIOD) % PERIOD - PERIOD / 2;
      if (item.boat !== undefined) item.group.rotation.z = Math.sin(clock * 0.9 + item.x) * 0.05;
    }
    this.mountains.rotation.y = -travel * 0.00004;
  }

  /** Draws the trees of islands further away than `reach` with fewer triangles. */
  simplify(eye, reach) {
    for (const { group, trees, z, r } of this.items) {
      if (!trees) continue;
      const far = Math.hypot(group.position.x - eye.x, z - eye.z) - r > reach;
      for (const [near, light] of trees) { near.visible = !far; light.visible = far; }
    }
  }
}
