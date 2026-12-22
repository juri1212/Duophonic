import * as THREE from 'three';
import { noiseGLSL, noiseUniforms } from './sky.js';
import { random } from './land.js';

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

function whaleGeometry() {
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

let shared;

/** The glowing whale from the game. One meter long at scale 1, its head towards +x. */
export class Whale {
  constructor({ plankton = 900 } = {}) {
    shared ??= whaleGeometry();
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
    this.body = new THREE.Mesh(shared, material);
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
