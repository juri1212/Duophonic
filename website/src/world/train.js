import * as THREE from 'three';
import { CABIN } from '../cabin/cabin.js';
import { merge, outdoorMaterial, paint } from './land.js';

const PITCH = 26, LENGTH = 25.4, NOSE = 12.5;
const f = (n) => n.toFixed(4);

/** Outline of the body, from boxy with a rounded roof to the round tip of the nose. */
function ring(s, count) {
  const top = 1.0 + 2.95 * (1 - s ** 1.65) ** 0.6;
  const bottom = 0.34 + 0.22 * s ** 5;
  const half = 1.48 * Math.sqrt(1 - s ** 3 * 0.9);
  const n = 4.6 - 2.3 * s ** 0.8;
  const points = [];
  for (let i = 0; i <= count; i++) {
    const a = (i / count) * Math.PI * 2, c = Math.cos(a), k = Math.sin(a);
    points.push([(top + bottom) / 2 + ((top - bottom) / 2) * Math.sign(k) * Math.abs(k) ** (2 / n), half * Math.sign(c) * Math.abs(c) ** (2 / n)]);
  }
  return points;
}

function loft(stations, count = 72) {
  const positions = [], uv = [], index = [];
  stations.forEach(({ x, s, scale = 1 }, j) => {
    const points = ring(s, count);
    const cy = points.reduce((sum, p) => sum + p[0], 0) / points.length;
    points.forEach(([y, z], i) => {
      positions.push(x, cy + (y - cy) * scale, z * scale); uv.push(s, i / count);
      if (j < stations.length - 1 && i < count) { const a = j * (count + 1) + i; index.push(a, a + count + 1, a + 1, a + 1, a + count + 1, a + count + 2); }
    });
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(positions.length).fill(1), 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

const bodySurface = /* glsl */ `
  float s = vUv.x, y = vL.y, side = sign(vN.z);
  float flank = smoothstep(.45, .75, abs(n.z));
  float px = max(dist * .0012, .004);
  vec3 pearl = vec3(.5, .5, .49);
  base = pearl; gloss = .85; rough = 1.;

  // Two stripes that leave the tip of the nose as one.
  float fan = 1. - smoothstep(.35, 1., s);
  float mid = mix(1.04, 1.5, pow(fan, .7));
  float hw = mix(.04, .11, fan);
  float teal = smoothstep(px, -px, abs(y - mid - .1 * fan) - hw) * smoothstep(.1, .3, abs(n.z) + s);
  float coral = smoothstep(px, -px, abs(y - mid + .16 * fan) - hw * .32) * smoothstep(.1, .3, abs(n.z) + s);
  base = mix(base, vec3(.01, .24, .23), teal);
  base = mix(base, vec3(.62, .09, .03), coral);
  float skirt = smoothstep(px, -px, y - mix(.78, .62, s));
  base = mix(base, vec3(.045, .05, .055), skirt); gloss = mix(gloss, .25, skirt);

  // A dark glass band holds the windows; on the nose it becomes the windshield.
  float band = max(abs(y - ${f(CABIN.floor + CABIN.winY)}) - .56, abs(vL.x) - 10.1);
  float glass = smoothstep(px, -px, band) * flank * step(s, .001);
  float wind = smoothstep(.27, .285, s) * smoothstep(.565, .55, s) * smoothstep(.12, .2, n.y) * smoothstep(1.98, 2.06, y);
  float lampX = smoothstep(.83, .845, s) * smoothstep(.945, .93, s);
  float lampY = smoothstep(.05, .035, abs(y - mix(1.55, 1.33, smoothstep(.83, .945, s)))) * smoothstep(.2, .3, abs(vL.z));
  glass = max(glass, wind);
  base = mix(base, vec3(.006, .008, .01), glass); gloss = mix(gloss, 1., glass); rough = mix(rough, 0., glass);
  base = mix(base, vec3(.01), lampX * lampY);
  glow += uLamp * lampX * lampY;

  // Doors and panel joints.
  float dx = abs(abs(vL.x) - 11.35);
  float door = abs(max(dx - .48, abs(y - 2.15) - 1.12));
  float joint = min(door, abs(abs(vL.x) - 12.62));
  if (s < .001) base *= 1. - .75 * smoothstep(px * 1.2, 0., joint - .006) * flank;
  float dw = max(dx - .24, abs(y - 2.55) - .45);
  if (s < .001) { float g = smoothstep(px, -px, dw) * flank; base = mix(base, vec3(.01), g); glow += vec3(1.1, .78, .5) * g * .5 * uLit; }

  // Windows: an open hole for the coach we visit, a traced interior for all others.
  if (s < .001 && flank > .5) {
    float wx = mod(vL.x - ${f(CABIN.phase)} + ${f(CABIN.pitch / 2)}, ${f(CABIN.pitch)}) - ${f(CABIN.pitch / 2)};
    vec2 q = abs(vec2(wx, y - ${f(CABIN.floor + CABIN.winY)})) - vec2(${f(CABIN.winHalfW)}, ${f(CABIN.winHalfH)}) + ${f(CABIN.winR)};
    float w = length(max(q, 0.)) + min(max(q.x, q.y), 0.) - ${f(CABIN.winR)};
    if (abs(vL.x) < 10.1) {
      if (uOpen > .5) { if (w < 0.) discard; }
      else {
        float m = smoothstep(px, -px, w);
        vec3 rd = -v; vec3 ro = vec3(vL.x, y, 0.); rd.z = abs(rd.z);
        float tb = 2.72 / max(rd.z, .02);
        float tc = rd.y > 0. ? (${f(CABIN.floor + CABIN.ceiling)} - y) / rd.y : 1e3;
        float tf = rd.y < 0. ? (${f(CABIN.floor + 0.42)} - y) / rd.y : 1e3;
        vec3 inside = vec3(.5, .36, .24);
        float t = min(tb, min(tc, tf));
        vec3 hit = ro + rd * t;
        if (t == tc) inside = mix(vec3(.75, .56, .4), vec3(5., 3.6, 2.4), smoothstep(.09, .03, abs(abs(hit.z - 1.36) - .62)));
        else if (t == tf) inside = vec3(.02, .06, .065);
        else { vec2 h = vec2(mod(hit.x + .95, 1.9) - .95, hit.y - 2.45); if (max(abs(h.x) - .76, abs(h.y) - .4) < 0.) inside = skyColor(normalize(rd * vec3(1., 1., -side)), 3.) * .8; }
        for (int i = 0; i < 2; i++) {
          float ts = (.36 + float(i) * 1.95) / max(rd.z, .02); if (ts > t) continue;
          vec3 k = ro + rd * ts; float sx = mod(k.x + .3, .95) - .3;
          float seat = max(abs(sx - (k.y - 2.) * -.18) - .11, abs(k.y - 1.95) - .5);
          if (seat < 0.) { inside = k.y > 2.18 ? vec3(.3, .13, .05) : vec3(.02, .085, .09); break; }
        }
        glow += inside * m * uLit * (.8 + .4 * hash(vec3(floor(vL.x / 7.), vSeed, 3.)));
      }
    }
  }
  // Roof equipment and road dust.
  if (n.y > .6 && s < .001) base *= .5 + .12 * step(.5, fract(vL.x * .5));
  ao = .55 + .45 * smoothstep(.2, 1.6, y);`;

/** Seven coaches with a nose at each end. The middle one is the coach the film goes into. */
export class Train {
  constructor() {
    this.group = new THREE.Group();
    const uniforms = { uLamp: { value: new THREE.Color(16, 14, 11) }, uLit: { value: 1 } };
    const header = 'uniform vec3 uLamp; uniform float uLit, uOpen;';
    const paintJob = (open, lamp = uniforms.uLamp) => outdoorMaterial({ surface: bodySurface, header, uniforms: { ...uniforms, uLamp: lamp, uOpen: { value: open } } });
    const tail = { value: new THREE.Color(9, 0.25, 0.12) };
    const half = LENGTH / 2;
    const coach = loft([{ x: -half, s: 0 }, { x: -half + 0.1, s: 0 }, { x: 0, s: 0 }, { x: half - 0.1, s: 0 }, { x: half, s: 0 }]);
    const stations = [{ x: -half, s: 0 }, { x: half - NOSE - 0.02, s: 0 }];
    for (let i = 1; i <= 46; i++) { const s = (i / 46) ** 0.82; stations.push({ x: half - NOSE + s * NOSE, s }); }
    for (let i = 1; i <= 8; i++) { const a = (i / 8) * Math.PI / 2; stations.push({ x: half + Math.sin(a) * 0.3, s: 1, scale: Math.max(Math.cos(a), 0.001) }); }
    const head = loft(stations);
    this.openCoach = new THREE.Mesh(coach, paintJob(1));
    this.closed = paintJob(0);
    this.opened = this.openCoach.material;
    this.group.add(this.openCoach);
    for (const k of [-2, -1, 1, 2]) {
      const mesh = new THREE.Mesh(coach, this.closed);
      mesh.position.x = k * PITCH;
      this.group.add(mesh);
    }
    const front = new THREE.Mesh(head, this.closed), back = new THREE.Mesh(head, paintJob(0, tail));
    front.position.x = 3 * PITCH;
    back.position.x = -3 * PITCH; back.rotation.y = Math.PI;
    this.group.add(front, back);

    const dark = outdoorMaterial({ surface: 'gloss = .15;' });
    const parts = [];
    for (let k = -3; k <= 3; k++) {
      if (k < 3) parts.push(paint(new THREE.BoxGeometry(0.62, 3.2, 2.6).translate((k + 0.5) * PITCH, 2.2, 0), '#15171a'));
      for (const o of [-8.6, 8.6]) {
        parts.push(paint(new THREE.BoxGeometry(3.4, 0.5, 2.2).translate(k * PITCH + o, 0.5, 0), '#1a1c1f'));
        for (const w of [-1.25, 1.25]) for (const z of [-0.72, 0.72]) parts.push(paint(new THREE.CylinderGeometry(0.46, 0.46, 0.13, 20).rotateX(Math.PI / 2).translate(k * PITCH + o + w, 0.43, z), '#4a4d50'));
      }
      if (Math.abs(k) < 3) parts.push(paint(new THREE.BoxGeometry(5.5, 0.16, 1.7).translate(k * PITCH + 4, 4.0, 0), '#6f7274'), paint(new THREE.BoxGeometry(5.5, 0.16, 1.7).translate(k * PITCH - 5, 4.0, 0), '#6f7274'));
    }
    // Pantographs.
    for (const x of [-PITCH - 1, 2 * PITCH - 1]) {
      const rod = (ax, ay, bx, by, z) => {
        const l = Math.hypot(bx - ax, by - ay);
        return paint(new THREE.CylinderGeometry(0.03, 0.03, l, 6).rotateZ(Math.atan2(by - ay, bx - ax) - Math.PI / 2).translate(x + (ax + bx) / 2, (ay + by) / 2, z), '#33373b');
      };
      for (const z of [-0.4, 0.4]) parts.push(rod(0.9, 4.0, -0.5, 4.6, z * 0.6), rod(-0.5, 4.6, 0.35, 5.24, z * 0.3));
      parts.push(paint(new THREE.BoxGeometry(0.3, 0.05, 1.6).translate(x + 0.35, 5.27, 0), '#2a2d30'));
    }
    this.group.add(new THREE.Mesh(merge(parts), dark));
    this.#lettering();

    const glow = document.createElement('canvas');
    glow.width = glow.height = 128;
    const c = glow.getContext('2d'), g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.12, 'rgba(255,240,214,.5)'); g.addColorStop(0.4, 'rgba(255,214,160,.1)'); g.addColorStop(1, 'rgba(255,200,140,0)');
    c.fillStyle = g; c.fillRect(0, 0, 128, 128);
    const map = new THREE.CanvasTexture(glow);
    this.beams = [-0.62, 0.62].map((z) => {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, color: new THREE.Color(1.6, 1.4, 1.1) }));
      sprite.position.set(3 * PITCH + half - 0.7, 1.45, z);
      sprite.scale.setScalar(3.2);
      this.group.add(sprite);
      return sprite;
    });
  }

  #lettering() {
    const canvas = document.createElement('canvas');
    canvas.width = 2048; canvas.height = 256;
    const c = canvas.getContext('2d');
    c.fillStyle = '#10292b'; c.textBaseline = 'middle';
    c.font = '600 230px "Unbounded Variable", ui-sans-serif, sans-serif';
    c.textAlign = 'center'; c.fillText('duophonic', 1024, 122);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 16;
    const material = outdoorMaterial({ header: 'uniform sampler2D map;', surface: 'vec4 t = texture2D(map, vUv); if (t.a < .5) discard; base = t.rgb; gloss = .5;', uniforms: { map: { value: map } }, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    for (const k of [3]) for (const s of [-1, 1]) {
      const g = paint(new THREE.PlaneGeometry(k === 3 ? 4.6 : 3.4, k === 3 ? 0.575 : 0.425), '#ffffff');
      const mesh = new THREE.Mesh(g, material);
      mesh.position.set(k * PITCH + (k === 3 ? 2.75 : 0), k === 3 ? 2.42 : 3.28, s * (k === 3 ? 1.488 : 1.47));
      if (s < 0) mesh.rotation.y = Math.PI;
      this.group.add(mesh);
    }
  }

  /** Shows the real cabin through the middle coach's windows, or a traced stand-in from far away. */
  set open(value) { this.openCoach.material = value ? this.opened : this.closed; }
}
