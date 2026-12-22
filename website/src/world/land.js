import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { noiseGLSL, skyGLSL, skyUniforms } from './sky.js';
import { WATER } from './water.js';

/** The scenery repeats after this many meters; haze hides the seam. */
export const PERIOD = 3200;

export function random(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function noise2(seed) {
  const r = random(seed);
  const table = Float64Array.from({ length: 4096 }, r);
  const at = (x, y) => table[(x * 73 + y * 179) & 4095];
  return (x, y) => {
    const i = Math.floor(x), j = Math.floor(y);
    let u = x - i, v = y - j;
    u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
    return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
  };
}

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

export function paint(geometry, color, bottom) {
  const c = new THREE.Color(color), b = new THREE.Color(bottom ?? color), m = new THREE.Color();
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox;
  const position = geometry.attributes.position;
  const colors = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    m.lerpColors(b, c, (position.getY(i) - min.y) / Math.max(max.y - min.y, 1e-6)).toArray(colors, i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

export function merge(list) {
  return mergeGeometries(list.map((g) => {
    const flat = g.index ? g.toNonIndexed() : g;
    for (const name of Object.keys(flat.attributes)) {
      if (!['position', 'normal', 'uv', 'color'].includes(name)) flat.deleteAttribute(name);
    }
    if (!flat.attributes.uv) flat.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(flat.attributes.position.count * 2), 2));
    return flat;
  }));
}

/** Like `merge`, for shapes that are drawn thousands of times: triangles share their corners, so there is less to compute. */
function weld(list) {
  return mergeGeometries(list.map((g) => {
    if (!g.index) g.setIndex(Array.from({ length: g.attributes.position.count }, (_, i) => i));
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    return g;
  }));
}

/** Conifers built from drooping branch blades, so their outline is ragged like the real thing. `far` ones have fewer, wider blades. */
function pine(seed, far = false) {
  const r = random(seed), positions = [], colors = [], normals = [], index = [];
  const c = new THREE.Color(), dark = new THREE.Color('#0d1a12'), tip = new THREE.Color('#3b4f2a');
  const whorls = 13, step = far ? 2 : 1;
  for (let i = 0; i < whorls; i++) {
    const t = i / whorls, y = 0.1 + t * 0.92, reach = (0.27 * (1 - t) ** 0.85 + 0.018) * (0.8 + r() * 0.4);
    const count = 7 - Math.floor(t * 3);
    for (let j = 0; j < count; j++) {
      const a = (j / count) * Math.PI * 2 + i * 1.7 + r() * 0.5, l = reach * (0.7 + r() * 0.5) * (far ? 1.08 : 1), w = l * (far ? 0.6 : 0.42);
      if (i % step) continue;
      const [ca, sa] = [Math.cos(a), Math.sin(a)], k = positions.length / 3;
      positions.push(0, y + 0.05, 0, ca * l * 0.6 - sa * w, y - l * 0.3, sa * l * 0.6 + ca * w, ca * l, y - l * 0.32, sa * l, ca * l * 0.6 + sa * w, y - l * 0.3, sa * l * 0.6 - ca * w);
      for (const shade of [0.05, 0.55, 0.95, 0.55]) { c.lerpColors(dark, tip, shade); colors.push(c.r, c.g, c.b); normals.push(ca * 0.75, 0.66, sa * 0.75); }
      index.push(k, k + 1, k + 2, k, k + 2, k + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setIndex(index);
  return weld([g, paint(new THREE.CylinderGeometry(0.004, 0.018, 1, far ? 3 : 5, 1, far).translate(0, 0.48, 0), '#2a2019')]);
}

function broadleaf(seed, far = false) {
  const r = random(seed), parts = [paint(new THREE.CylinderGeometry(0.02, 0.04, 0.5, far ? 3 : 5, 1, far).translate(0, 0.2, 0), '#33271f')];
  const n = noise2(seed + 5);
  for (let i = 0; i < 6; i++) {
    const a = r() * 6.28, d = i ? 0.2 * Math.sqrt(r()) + 0.05 : 0, size = 0.16 + r() * 0.12;
    const round = new THREE.IcosahedronGeometry(size * (far ? 1.2 : 1.12), far ? 0 : 1);
    round.deleteAttribute('uv'); round.deleteAttribute('normal');
    const g = mergeVertices(round), p = g.attributes.position;
    for (let k = 0; k < p.count; k++) {
      const [x, y, z] = [p.getX(k), p.getY(k), p.getZ(k)];
      const f = 0.72 + n(x * 22 + i * 9 + 50, y * 22 + z * 17 + 50) * 0.6;
      p.setXYZ(k, x * f, y * f, z * f);
    }
    // No normals: the shader works out one per facet.
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(p.count * 3), 3));
    parts.push(paint(g.translate(Math.cos(a) * d, 0.5 + r() * 0.35, Math.sin(a) * d), i % 3 ? '#5a6130' : '#77642c', '#141c10'));
  }
  return weld(parts);
}

/** Islands: place along the line, distance from it, radius, height and what grows there. */
const islands = [
  { x: 120, z: -300, r: 130, h: 62, trees: 230, seed: 1, light: true },
  { x: 420, z: -170, r: 48, h: 20, trees: 70, seed: 2 },
  { x: 560, z: -520, r: 240, h: 120, trees: 420, seed: 3, houses: 16 },
  { x: 860, z: -120, r: 26, h: 10, trees: 22, seed: 4 },
  { x: 1040, z: -420, r: 150, h: 78, trees: 260, seed: 5 },
  { x: 1330, z: -230, r: 70, h: 34, trees: 120, seed: 6 },
  { x: 1600, z: -640, r: 280, h: 150, trees: 420, seed: 7, houses: 18 },
  { x: 1880, z: -150, r: 38, h: 17, trees: 45, seed: 8 },
  { x: 2140, z: -380, r: 160, h: 84, trees: 260, seed: 9 },
  { x: 2520, z: -200, r: 60, h: 27, trees: 95, seed: 10, light: true },
  { x: 2820, z: -560, r: 250, h: 128, trees: 420, seed: 11, houses: 14 },
  { x: 260, z: 330, r: 170, h: 90, trees: 260, seed: 12 },
  { x: 760, z: 210, r: 60, h: 26, trees: 90, seed: 13 },
  { x: 1180, z: 480, r: 260, h: 140, trees: 380, seed: 14, houses: 12 },
  { x: 1720, z: 260, r: 110, h: 52, trees: 170, seed: 15 },
  { x: 2300, z: 420, r: 220, h: 110, trees: 320, seed: 16 },
  { x: 2900, z: 240, r: 90, h: 40, trees: 130, seed: 17 },
];

function buildIsland({ r, h, trees: wood, seed, houses = 0, light }, shapes) {
  const n = noise2(seed * 31), rand = random(seed * 977);
  const rings = 40, spokes = 110;
  const height = (x, z) => {
    const d = Math.hypot(x, z) / r, a = Math.atan2(z, x);
    const edge = 1 + (n(Math.cos(a) * 2.2 + 9, Math.sin(a) * 2.2 + 9) - 0.5) * 0.75 + (n(Math.cos(a) * 6 + 40, Math.sin(a) * 6 + 40) - 0.5) * 0.25;
    const m = Math.max(0, 1 - d / edge);
    const crag = n(x * 0.045 + 100, z * 0.045 + 100) * 0.55 + n(x * 0.11 + 200, z * 0.11 + 200) * 0.25;
    const cliff = Math.min(1, m * 5.5);
    return -3 + cliff * (3.4 + h * 0.07) + h * m ** 1.35 * (0.45 + crag * 1.1);
  };
  const positions = [], colors = [], index = [];
  const c = new THREE.Color(), rock = new THREE.Color('#6f655d'), sand = new THREE.Color('#8f7f68'), grass = new THREE.Color('#59602f'), dark = new THREE.Color('#2c3a20');
  for (let i = 0; i <= rings; i++) {
    for (let j = 0; j < spokes; j++) {
      const d = (i / rings) ** 0.8 * r * 1.35, a = (j / spokes) * Math.PI * 2 + i * 0.04;
      const x = Math.cos(a) * d, z = Math.sin(a) * d, y = height(x, z);
      const slope = Math.hypot(height(x + 2, z) - y, height(x, z + 2) - y) / 2;
      positions.push(x, y, z);
      c.copy(grass).lerp(dark, n(x * 0.05, z * 0.05)).lerp(rock, Math.min(1, Math.max(0, slope * 1.6 - 0.75)));
      if (y < 2.6) c.lerp(sand, Math.min(1, (2.6 - y) * 0.5));
      if (y < 0.7) c.multiplyScalar(0.55);
      colors.push(c.r, c.g, c.b);
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < spokes; j++) {
      const a = i * spokes + j, b = i * spokes + ((j + 1) % spokes);
      index.push(a, b, a + spokes, b, b + spokes, a + spokes);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((positions.length / 3) * 2), 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const group = new THREE.Group();
  group.add(new THREE.Mesh(geometry, shapes.ground));

  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), s = new THREE.Vector3();
  const trees = [];
  const place = (shape, material, count, size, low, high, light) => {
    const mesh = new THREE.InstancedMesh(shape, material, count);
    let k = 0;
    for (let tries = 0; tries < count * 12 && k < count; tries++) {
      const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * r;
      const x = Math.cos(a) * d, z = Math.sin(a) * d, y = height(x, z);
      if (y < low || y > high || n(x * 0.03 + 50, z * 0.03 + 50) < 0.34) continue;
      const scale = size * (0.7 + rand() * 0.75);
      m.compose(p.set(x, y - 0.4, z), q.setFromAxisAngle(up, rand() * 6.28), s.set(scale, scale * (0.9 + rand() * 0.4), scale));
      mesh.setMatrixAt(k++, m);
    }
    mesh.count = k;
    mesh.computeBoundingSphere();
    group.add(mesh);
    if (!light) return;
    const far = new THREE.InstancedMesh(light, material, 0);
    far.count = k; far.instanceMatrix = mesh.instanceMatrix; far.boundingSphere = mesh.boundingSphere;
    group.add(far);
    trees.push([mesh, far]);
  };
  shapes.pines.forEach((shape, i) => place(shape, shapes.foliage, Math.round(wood * 0.75), 13, 2.6, h, shapes.farPines[i]));
  place(shapes.broadleaf, shapes.foliage, Math.round(wood * 0.6), 10, 2.4, h * 0.5, shapes.farBroadleaf);
  if (houses) place(shapes.house, shapes.houses, houses, 5.2, 2.4, 13);
  if (light) {
    const tower = new THREE.Mesh(shapes.lighthouse, shapes.houses);
    tower.position.set(r * 0.15, height(r * 0.15, 0) - 1, 0);
    tower.scale.setScalar(Math.max(0.7, r / 110));
    group.add(tower);
  }
  return { group, trees };
}

export class Land {
  group = new THREE.Group();
  items = [];

  /** `pause` is waited for between the islands, so that building them doesn't block the page. */
  async build(pause) {
    const shapes = {
      pines: [pine(4), pine(8)], broadleaf: broadleaf(6), farPines: [pine(4, true), pine(8, true)], farBroadleaf: broadleaf(6, true),
      ground: outdoorMaterial({
        surface: /* glsl */ `
          vec3 q = vec3(vP.x + uGround, vP.yz);
          float steep = smoothstep(.86, .6, n.y), d = fbm(q * vec3(.22, .55, .22));
          n = bump(n, q * vec3(.3, .75, .3), mix(.35, 1.5, steep));
          base *= .55 + d * .95;
          base = mix(base, base * vec3(.8, .75, .75) * (.5 + 1. * vnoise(q * vec3(.1, 2.6, .1))), steep * .8);
          ao = .55 + .45 * d; if (vP.y < -14.2) { gloss = .5; base *= .6; }`,
      }),
      foliage: outdoorMaterial({
        surface: 'base *= .7 + .75 * vSeed; base = mix(base, base * vec3(1.9, 1.15, .55), step(.8, vSeed) * .7); ao = .45 + .55 * smoothstep(.0, .9, vL.y); thin = .9;',
        vertexSurface: 'p.x += sin(uClock * 1.3 + position.y * 2.) * .008 * position.y;',
        side: THREE.DoubleSide,
      }),
      houses: outdoorMaterial({
        // Window glass is painted pure yellow and lights up towards the evening.
        surface: 'float w = step(.95, vC.r) * step(.9, vC.g) * step(vC.b, .01); base = mix(base, vec3(.03, .035, .04), w); gloss = w * .8; glow += vec3(3.2, 1.7, .62) * w * uNight * step(.3, fract(vSeed * 7.));',
      }),
      house: merge([
        paint(new THREE.BoxGeometry(1.2, 0.8, 0.9).translate(0, 0.4, 0), '#c9c2b8', '#8f877f'),
        paint(new THREE.CylinderGeometry(0.02, 0.86, 0.6, 4, 1).rotateY(Math.PI / 4).scale(1.05, 1, 0.8).translate(0, 1.1, 0), '#5e3128', '#3c211d'),
        ...[-0.32, 0.32].flatMap((x) => [0.46, -0.46].map((z) => paint(new THREE.BoxGeometry(0.24, 0.3, 0.02).translate(x, 0.45, z), '#ffff00'))),
      ]),
      lighthouse: merge([
        paint(new THREE.CylinderGeometry(1.5, 2.3, 15, 12).translate(0, 7.5, 0), '#e6e2da', '#b3ada5'),
        paint(new THREE.CylinderGeometry(1.78, 1.95, 2.6, 12).translate(0, 10.6, 0), '#8f2a22'),
        paint(new THREE.CylinderGeometry(2.05, 2.24, 2.4, 12).translate(0, 4.2, 0), '#8f2a22'),
        paint(new THREE.CylinderGeometry(2.1, 2.1, 0.4, 12).translate(0, 15.2, 0), '#2b2a2c'),
        paint(new THREE.CylinderGeometry(1, 1, 2, 10).translate(0, 16.4, 0), '#ffff00'),
        paint(new THREE.ConeGeometry(1.5, 1.4, 12).translate(0, 18, 0), '#5c1f1b'),
      ]),
    };
    for (const item of islands) {
      const { group, trees } = buildIsland(item, shapes);
      group.position.set(item.x, WATER, item.z);
      this.group.add(group);
      this.items.push({ group, trees, x: item.x, z: item.z, r: item.r });
      await pause();
    }
    this.#boats();
    this.mountains = this.#mountains();
    this.group.add(this.mountains);
  }

  #boats() {
    const sail = new THREE.Shape([[0, 0], [2.6, 0.4], [0.1, 7]].map(([x, y]) => new THREE.Vector2(x, y)));
    const jib = new THREE.Shape([[-0.2, 0.2], [-1.9, 0.3], [-0.1, 5.4]].map(([x, y]) => new THREE.Vector2(x, y)));
    const geometry = merge([
      paint(new THREE.ShapeGeometry(sail).translate(0, 1.2, 0), '#e8e4dc', '#cfc9be'),
      paint(new THREE.ShapeGeometry(jib).translate(0, 1.2, 0), '#d9d2c6', '#c4bbad'),
      paint(new THREE.CylinderGeometry(1, 0.55, 0.9, 10).scale(2.6, 1, 0.8).translate(0, 0.4, 0), '#dcd8d0', '#1f2c38'),
      paint(new THREE.CylinderGeometry(0.06, 0.08, 7.6, 5).translate(0, 4.6, 0), '#4a3b30'),
    ]);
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

  /** A far range as real relief, lit by the same sun. It turns slowly instead of passing by. */
  #mountains() {
    const group = new THREE.Group();
    const n = noise2(41);
    const ridged = (x, z) => {
      let f = 1, a = 0.5, s = 0, w = 1;
      for (let i = 0; i < 6; i++) {
        let v = 1 - Math.abs(n(x * f + i * 31 + 300, z * f + i * 17 + 300) * 2 - 1);
        v *= v * w; w = Math.min(1, v * 1.8); s += v * a; f *= 2.07; a *= 0.5;
      }
      return s;
    };
    const material = outdoorMaterial({
      surface: /* glsl */ `
        vec3 q = vL * .006; float d = fbm(q), fine = fbm(vL * vec3(.03, .05, .03));
        n = bump(n, vL * vec3(.012, .02, .012), .75);
        float rock = smoothstep(.82, .58, n.y);
        base = mix(vec3(.05, .06, .036), vec3(.105, .098, .092), clamp(rock + smoothstep(330., 620., vL.y + d * 260.), 0., 1.)) * (.55 + .8 * fine);
        float snow = smoothstep(700., 900., vL.y + (d - .5) * 420.) * smoothstep(.5, .66, n.y + (fine - .5) * .25);
        base = mix(base, vec3(.62, .65, .7), snow);
        dist *= .74;`,
    });
    const segments = 640, rows = 56;
    const positions = [], index = [];
    for (let j = 0; j <= rows; j++) {
      const radius = 3300 + (j / rows) ** 1.15 * 4200;
      for (let i = 0; i <= segments; i++) {
        const a = (i / segments) * Math.PI * 2, x = Math.cos(a) * radius, z = Math.sin(a) * radius;
        const mass = Math.max(0, n(Math.cos(a) * 1.9 + 60, Math.sin(a) * 1.9 + 60) * 1.7 - 0.38);
        const bell = Math.min(1, (j / rows) * 2.6) * Math.min(1, (1 - j / rows) * 5);
        const y = bell * (60 + mass * (260 + ridged(x * 0.00052, z * 0.00052) * 1750));
        positions.push(x, y - 24, z);
        if (i < segments && j < rows) { const p = j * (segments + 1) + i; index.push(p, p + 1, p + segments + 1, p + 1, p + segments + 2, p + segments + 1); }
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(positions.length).fill(0.2), 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((positions.length / 3) * 2), 2));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    material.side = THREE.DoubleSide;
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
