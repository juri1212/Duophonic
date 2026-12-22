import * as THREE from 'three';
import { noiseGLSL, noiseUniforms } from './sky.js';
import { random } from './paint.js';

/** The glowing whale from the game. One meter long at scale 1, its head towards +x. */
export class Whale {
  /** `shape` is from whale-shape.js. */
  constructor(shape, { plankton = 900 } = {}) {
    this.uniforms = { ...noiseUniforms, uClock: { value: 0 }, uGlow: { value: 1 }, uPulse: { value: 0 }, uAmbient: { value: new THREE.Color(0.02, 0.05, 0.08) }, uFade: { value: 1 } };
    const swim = /* glsl */ `
      uniform float uClock;
      vec3 swim(vec3 p, float fin) {
        float t = .5 - p.x;
        p.y += .055 * t * t * sin(5.2 * t - uClock * 1.7) + .006 * sin(-uClock * 1.7 + 1.);
        p.z += .012 * sin(3. * t - uClock * .6);
        float u = abs(fin);
        p.y += pow(u, 1.4) * .085 * sin(uClock * .85 - u * 1.3); p.x += pow(u, 1.5) * .03 * cos(uClock * .85);
        return p;
      }`;
    const material = new THREE.ShaderMaterial({
      vertexShader: /* glsl */ `
        attribute float fin; varying vec3 vL, vN, vV; varying float vFin; ${swim}
        void main() {
          vL = position; vFin = abs(fin);
          vec3 p = swim(position, fin);
          vec4 w = modelMatrix * vec4(p, 1.); vN = normalize(mat3(modelMatrix) * normal); vV = cameraPosition - w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vL, vN, vV; varying float vFin; uniform float uClock, uGlow, uPulse, uFade; uniform vec3 uAmbient;
        ${noiseGLSL}
        /** Light organs: random dots, some large, most tiny. */
        float dots(vec3 p, float scale, float share) {
          p *= scale; vec3 i = floor(p), f = fract(p) - .5; float s = 0.;
          float h = hash(i + 2.3); vec3 o = (vec3(hash(i + 1.1), hash(i + 4.7), hash(i + 8.9)) - .5) * .5;
          float r = mix(.1, .3, h * h);
          s = smoothstep(r, r * .25, length(f - o)) * step(1. - share, hash(i + 6.1));
          return s * (.5 + .5 * sin(uClock * 1.1 + h * 40.));
        }
        void main() {
          vec3 v = normalize(vV), n = normalize(vN);
          float dist = length(vV);
          float e = .004; vec3 q = vL * 46.; float h = fbm(q);
          n = normalize(n - (vec3(fbm(q + vec3(.3, 0., 0.)), fbm(q + vec3(0., .3, 0.)), fbm(q + vec3(0., 0., .3))) - h) * .55);
          if (dot(n, v) < 0.) n = normalize(n - v * dot(n, v) * 1.02);
          float belly = smoothstep(.01, -.05, vL.y + (h - .5) * .03) * (1. - smoothstep(.0, .25, vFin));
          vec3 skin = mix(vec3(.018, .034, .05), vec3(.13, .17, .19), belly * .8) * (.55 + h);
          float up = n.y * .5 + .5;
          vec3 c = skin * (uAmbient * (2. + 6. * up) + vec3(.02, .1, .13));

          float wave = pow(max(.5 + .5 * sin(vL.x * 16. + uClock * 2.4), 0.), 3.);
          float lit = .5 + .75 * wave + uPulse * 1.6;
          // Lines of light run along the throat grooves and the flank.
          float a = atan(vL.y + .01, abs(vL.z));
          float throat = smoothstep(.08, .16, vL.x) * smoothstep(.49, .4, vL.x) * smoothstep(-.12, -.4, a);
          float groove = pow(abs(sin(a * 23.)), 22.) * throat;
          float line = smoothstep(.0045, .0008, abs(vL.y - .012 + .02 * sin(vL.x * 9.) + (h - .5) * .008)) * smoothstep(.42, .3, abs(vL.x + .02)) * (1. - smoothstep(0., .1, vFin));
          float veins = pow(1. - abs(fbm(vL * vec3(20., 36., 36.) + 3.) * 2. - 1.), 18.) * (.25 + .75 * smoothstep(.05, .5, vFin));
          float tail = smoothstep(-.44, -.5, vL.x);
          float d = dots(vL, 95., .3) * .8 + dots(vL + 3., 52., .22) * 1.3 + dots(vL + 7., 190., .22) * .5;
          d *= .35 + smoothstep(.06, -.02, vL.y) * .5 + smoothstep(.3, 1., vFin) + tail;
          vec3 teal = vec3(.03, .95, .82), blue = vec3(.08, .4, 1.);
          vec3 tone = mix(teal, blue, smoothstep(.2, .8, vnoise(vL * 7. + uClock * .05)));
          vec3 g = tone * (d * 2.4 + groove * .9 + line * 1.4) * lit + tone * veins * .5 * (.4 + wave) + tone * tail * .02;
          float fr = pow(1. - clamp(dot(n, v), 0., 1.), 3.2) * (1. - .75 * tail);
          g += mix(teal, blue, .45) * fr * .42;
          float eye = length(vec2(vL.x - .322, vL.y + .026));
          if (abs(vL.z) > .02) { c = mix(c, vec3(.004), smoothstep(.0062, .0052, eye)); g = mix(g, vec3(0.), smoothstep(.0075, .006, eye)); g += vec3(.6, 1., .9) * smoothstep(.0016, .0004, length(vec2(vL.x - .324, vL.y + .0242))) * .8; }
          gl_FragColor = vec4((c + g * uGlow), uFade);
        }`,
      uniforms: this.uniforms, side: THREE.DoubleSide, transparent: false,
    });
    this.group = new THREE.Group();
    this.body = new THREE.Mesh(shape, material);
    this.body.frustumCulled = false;
    this.group.add(this.body);

    // A wake of glowing plankton.
    const r = random(77), positions = [], seeds = [];
    for (let i = 0; i < plankton; i++) {
      const x = 0.62 - r() * 2.1, spread = 0.07 + Math.max(0, 0.4 - x) * 0.13, a = r() * 6.28, d = Math.sqrt(r()) * spread * 1.6 + 0.03;
      positions.push(x, Math.sin(a) * d * 0.75, Math.cos(a) * d * 1.5); seeds.push(r());
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('seed', new THREE.Float32BufferAttribute(seeds, 1));
    this.pointScale = { value: 900 };
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({
      vertexShader: /* glsl */ `
        attribute float seed; uniform float uClock, uScale; varying float vA, vS;
        void main() {
          vec3 p = position; p.x = .62 - mod(.62 - p.x + uClock * (.05 + .05 * seed), 2.1);
          p.y += .03 * sin(uClock * .7 + seed * 50.); p.z += .03 * cos(uClock * .6 + seed * 70.);
          vec4 m = modelViewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * m;
          float size = length(modelMatrix[0].xyz) * (.002 + .006 * seed * seed);
          gl_PointSize = clamp(size * uScale / -m.z, 1.2, 60.);
          vS = seed; vA = smoothstep(.62, .3, p.x) * smoothstep(-1.48, -.6, p.x) * (.35 + .65 * sin(uClock * 2. + seed * 90.));
        }`,
      fragmentShader: 'varying float vA, vS; uniform float uGlow; void main() { float d = length(gl_PointCoord - .5) * 2.; float a = smoothstep(1., .0, d); gl_FragColor = vec4(mix(vec3(.05, 1., .85), vec3(.25, .55, 1.), vS) * a * a * max(vA, 0.) * uGlow * 1.5, 1.); }',
      uniforms: { uClock: this.uniforms.uClock, uGlow: this.uniforms.uGlow, uScale: this.pointScale }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    this.points.frustumCulled = false;
    this.group.add(this.points);
  }
}
