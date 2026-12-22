import * as THREE from 'three';
import { CABIN } from '../cabin/sizes.js';
import { outdoorMaterial } from './land.js';
import { merge, paint } from './paint.js';

const PITCH = 26, LENGTH = 25.4;
/** The end coach: where its nose ends, and how far back from there the body is as wide and high as the other coaches. */
const TIP = 13, NOSE = 8.6;
const f = (n) => n.toFixed(4);

/** A smooth curve through points [distance from the tip, value], blunt at the tip. */
function curve(points) {
  const x = points.map(([d]) => Math.sqrt(d)), y = points.map(([, v]) => v), n = x.length;
  // Second derivatives of a natural cubic spline, level at the coach end.
  const m = new Array(n).fill(0), c = new Array(n).fill(0);
  for (let i = 1; i < n; i++) {
    const h = x[i] - x[i - 1], last = i === n - 1, k = last ? 0 : x[i + 1] - x[i];
    const slope = (last ? 0 : (y[i + 1] - y[i]) / k) - (y[i] - y[i - 1]) / h;
    const p = 2 * (h + k) - h * c[i - 1];
    c[i] = k / p;
    m[i] = (6 * slope - h * m[i - 1]) / p;
  }
  for (let i = n - 2; i > 0; i--) m[i] -= c[i] * m[i + 1];
  return (d) => {
    const u = Math.sqrt(d);
    if (u >= x[n - 1]) return y[n - 1];
    const i = x.findLastIndex((v) => v <= u), h = x[i + 1] - x[i], q = (u - x[i]) / h, r = 1 - q;
    return r * y[i] + q * y[i + 1] + ((r ** 3 - r) * m[i] + (q ** 3 - q) * m[i + 1]) * h * h / 6;
  };
}

/**
 * The shape of the front, after the ICE 3neo: a blunt, wide nose, a short hood, a windshield at the slope of the roof.
 * Every cross-section is widest at the height `waist`; `upper` and `lower` say how boxy it is above and below.
 */
const front = {
  top: curve([[0, 1], [0.15, 1.5], [0.6, 1.88], [1.5, 2.25], [2.2, 2.67], [2.9, 3.09], [3.7, 3.46], [4.7, 3.72], [6, 3.87], [NOSE, 3.95]]),
  bottom: curve([[0, 1], [0.15, 0.69], [0.6, 0.5], [1.5, 0.41], [4, 0.35], [NOSE, 0.34]]),
  waist: curve([[0, 1], [1, 1.12], [2, 1.33], [3.5, 1.68], [5, 1.96], [6.8, 2.11], [NOSE, 2.145]]),
  upper: curve([[0, 2.3], [1, 2.4], [2.5, 2.6], [4, 3.2], [6, 4.1], [NOSE, 4.6]]),
  lower: curve([[0, 2.3], [0.5, 3], [2, 3.8], [NOSE, 4.6]]),
  half: (d) => 1.48 * (1 - Math.max(0, 1 - d / NOSE) ** 2.9) ** 0.37,
};

/** Outline of the body at a distance from the tip of the nose. */
function ring(d, count) {
  const top = front.top(d), bottom = front.bottom(d), waist = front.waist(d), half = front.half(d);
  const upper = front.upper(d), lower = front.lower(d), points = [];
  for (let i = 0; i <= count; i++) {
    const a = (i / count) * Math.PI * 2, c = Math.cos(a), k = Math.sin(a), n = k > 0 ? upper : lower;
    points.push([waist + (k > 0 ? top - waist : waist - bottom) * Math.sign(k) * Math.abs(k) ** (2 / n), half * Math.sign(c) * Math.abs(c) ** (2 / n)]);
  }
  return points;
}

/** The body through cross-sections [x, distance from the tip]; `head` tells the paint that this is an end coach. */
function loft(stations, head = 0, count = 96) {
  const positions = [], uv = [], index = [], row = count + 1;
  stations.forEach(([x, d], j) => {
    ring(d, count).forEach(([y, z], i) => {
      positions.push(x, y, z); uv.push(head, i / count);
      if (j < stations.length - 1 && i < count) { const a = j * row + i; index.push(a, a + row, a + 1, a + 1, a + row, a + row + 1); }
    });
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(positions.length).fill(1), 3));
  g.setIndex(index);
  g.computeVertexNormals();
  // Each ring starts and ends at the same point, and the last one is a single point: no seams there.
  const { normal } = g.attributes, n = new THREE.Vector3(), o = new THREE.Vector3();
  stations.forEach(([, d], j) => {
    if (d === 0) { for (let i = 0; i < row; i++) normal.setXYZ(j * row + i, 1, 0, 0); return; }
    n.fromBufferAttribute(normal, j * row).add(o.fromBufferAttribute(normal, j * row + count)).normalize();
    for (const i of [0, count]) normal.setXYZ(j * row + i, n.x, n.y, n.z);
  });
  return g;
}

const bodyHeader = /* glsl */ `
  uniform vec3 uLamp; uniform float uLit, uOpen, uTop; uniform sampler2D uName;
  /** How much of a pixel lies inside an outline, or on a line of a given half width. */
  float fill(float v) { return clamp(.5 - v / max(fwidth(v), 1e-5), 0., 1.); }
  float line(float v, float w) { float p = max(fwidth(v), 1e-5); return clamp(.5 + (w - abs(v)) / p, 0., 1.) * min(1., w * 2. / p + .25); }
  /** Rounded box, sheared sideways by k. */
  float box(vec2 p, vec2 b, float k, float r) { p.x -= p.y * k; vec2 q = abs(p) - b + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }
  float oval(vec2 p, vec2 b, float n) { p = abs(p) / b; return (pow(pow(p.x, n) + pow(p.y, n), 1. / n) - 1.) * min(b.x, b.y); }
  /** The long window behind the cab: distance from the tip and height. It tapers towards the front. */
  float lounge(vec2 p) {
    float a = max(p.y - 3. + max(0., 5.2 - p.x) * .07, dot(p - vec2(4.15, 2.92), vec2(-.42, .907)));
    float b = max(1.89 + max(0., 6. - p.x) * .085 - p.y, dot(p - vec2(3.42, 2.3), vec2(-.985, -.17)));
    return max(max(a, b), p.x - 7.75);
  }
`;

const bodySurface = /* glsl */ `
  float y = vL.y, side = sign(vN.z), z = abs(vL.z);
  bool head = vUv.x > .5;
  // Distance from the tip of the nose; far away on the coaches without one.
  float d = head ? ${f(TIP)} - vL.x : 99.;
  float flank = smoothstep(.45, .75, abs(n.z));
  float px = max(dist * .0012, .004);
  base = vec3(.43, .435, .43); gloss = .85; rough = 1.;

  // Two stripes along the train. They make room for the name, then dip and meet around the nose.
  float dip = smoothstep(.2, 6.2, d);
  float mid = mix(.96, 1.5, dip);
  float room = head ? max(3.95 - d, d - 8.) : 1.;
  float stripe = fill(max(abs(y - mid - .1 * dip) - mix(.075, .11, dip), -room));
  float accent = fill(max(abs(y - mid + mix(.13, .16, dip)) - mix(.022, .035, dip), -room));
  base = mix(base, vec3(.01, .24, .23), stripe);
  base = mix(base, vec3(.62, .09, .03), accent);
  vec2 at = vec2(sign(vL.z) * (5.98 - d) / 3.7 + .5, (y - 1.5) / .4625 + .5);
  float name = texture2D(uName, clamp(at, 0., 1.)).a * (head ? flank : 0.);
  base = mix(base, vec3(.035, .075, .08), name);
  float skirt = fill(y - mix(.5, .78, smoothstep(1.6, 5.5, d)));
  base = mix(base, vec3(.045, .05, .055), skirt); gloss = mix(gloss, .25, skirt);

  // A dark glass band holds the windows.
  float band = max(abs(y - ${f(CABIN.floor + CABIN.winY)}) - .56, max(-vL.x - 10.1, vL.x - (head ? 2.85 : 10.1)));
  float glass = fill(band) * flank;

  if (d < 8.) {
    // Everything on the front is laid out as seen from ahead: p is across and up.
    vec2 p = vec2(z, y);
    float ahead = step(d, 6.);
    // Panel joints: the hatch over the coupler, and the front section behind the lamps.
    float hatch = box(p - vec2(0., 1.12), vec2(.93 - .3 * smoothstep(1.25, 1.9, y) - .05 * smoothstep(1., .5, y), .74), 0., .3);
    float seam = max(line(hatch, .013 * mix(.25, 1., abs(n.x))) * ahead, line(d - 1.75 - .62 * smoothstep(.3, 2.6, y), .009) * step(y, 2.62) * step(.5, z));
    // The windshield sits in a silver collar that runs out into a point on both sides.
    float shield = oval(p - vec2(0., 2.97), vec2(.93, .67), 2.25);
    float collar = max(oval(p - vec2(0., 2.93), vec2(1.13, .82), 2.1), y - 3.12 + .28 * smoothstep(.8, 1.2, z));
    float metal = fill(collar) * ahead;
    base = mix(base, vec3(.15, .155, .16), metal); gloss = mix(gloss, .9, metal);
    // Air intakes above the lamps.
    vec2 v = p - vec2(.99, 2.42); v.y += v.x * .35;
    float vent = max(box(v, vec2(.15, .13), .25, .03), abs(fract(v.y / .062) - .5) * .062 - .017);
    base = mix(base, vec3(.006), fill(vent) * ahead); gloss = mix(gloss, .1, fill(vent) * ahead);
    base = mix(base, vec3(.012), seam); gloss *= 1. - seam;
    // The coupler's slot.
    float slot = fill(box(p - vec2(0., .68), vec2(.035, .075), 0., .02)) * ahead;
    base = mix(base, vec3(.006), slot); gloss *= 1. - slot;

    float pane = fill(shield) * ahead;
    glass = max(glass, max(pane, fill(lounge(vec2(d, y))) * step(.3, abs(n.z))));
    base = mix(base, vec3(.006, .008, .01), glass); gloss = mix(gloss, 1., glass); rough = mix(rough, 0., glass);
    // Behind the glass: the edge is printed black, the cab a little lighter down to the desk.
    float view = fill(max(shield + .07, y - 3.27)) * pane;
    base = mix(base, mix(vec3(.012, .014, .015), vec3(.045, .055, .058), smoothstep(2.5, 3.2, y)), view);
    glow += vec3(.05, .035, .022) * uLit * view * smoothstep(2.45, 3.2, y);
    // The wiper rests across the glass.
    vec2 w = vec2(vL.z + .12, y - 2.4), l = vec2(.62, .5);
    float wiper = fill(length(w - l * clamp(dot(w, l) / dot(l, l), 0., 1.)) - .013) * pane;
    base = mix(base, vec3(.008), wiper); gloss = mix(gloss, .15, wiper); rough = mix(rough, 3., wiper);
    // The frame of the driver's side window.
    float quarter = max(lounge(vec2(d, y)) + .055, d - 4.3);
    base = mix(base, vec3(.12), line(quarter, .008) * step(.3, abs(n.z)));

    // Lamps: a slanted housing under clear glass, with a lens above and a light strip below.
    vec2 h = p - vec2(.83, 2.0); h.x -= h.y * .42;
    float house = box(h, vec2(.135, .2), 0., .035), inside = fill(house + .014) * ahead;
    base = mix(base, vec3(.02), fill(house) * ahead);
    base = mix(base, vec3(.16, .165, .17), inside); gloss = mix(gloss, 1., fill(house) * ahead); rough = mix(rough, 0., inside);
    float lens = length(h - vec2(.02, .075));
    base = mix(base, vec3(.02), fill(lens - .085) * ahead);
    float light = max(fill(lens - .058), fill(box(h - vec2(-.005, -.105), vec2(.095, .045), 0., .02))) * ahead;
    glow += uLamp * mix(.3, 1., uNight) * (light + .025 * inside);
    // The third light of the signal, behind the top of the windshield.
    glow += uLamp * mix(.3, 1., uNight) * uTop * .6 * fill(box(p - vec2(0., 3.44), vec2(.13, .045), 0., .015)) * pane;
  } else {
    base = mix(base, vec3(.006, .008, .01), glass); gloss = mix(gloss, 1., glass); rough = mix(rough, 0., glass);
  }

  // Doors and panel joints.
  float dx = abs(head && vL.x > 0. ? vL.x - 4. : abs(vL.x) - 11.35);
  float door = abs(max(dx - .48, abs(y - 2.15) - 1.12));
  float joint = min(door, head && vL.x > 0. ? 1. : abs(abs(vL.x) - 12.62));
  base *= 1. - .75 * smoothstep(px * 1.2, 0., joint - .006) * flank;
  float leaf = fill(max(dx - .24, abs(y - 2.55) - .45)) * flank;
  base = mix(base, vec3(.01), leaf); glow += vec3(1.1, .78, .5) * leaf * .5 * uLit;

  // Windows: an open hole for the coach we visit, a traced interior for all others.
  if (d > 4.4 && flank > .5) {
    float wx = mod(vL.x - ${f(CABIN.phase)} + ${f(CABIN.pitch / 2)}, ${f(CABIN.pitch)}) - ${f(CABIN.pitch / 2)};
    vec2 q = abs(vec2(wx, y - ${f(CABIN.floor + CABIN.winY)})) - vec2(${f(CABIN.winHalfW)}, ${f(CABIN.winHalfH)}) + ${f(CABIN.winR)};
    float w = length(max(q, 0.)) + min(max(q.x, q.y), 0.) - ${f(CABIN.winR)};
    bool cab = d < 8.;
    if (cab) w = max(lounge(vec2(d, y)) + .07, 4.5 - d);
    if (cab || (abs(vL.x) < 10.1 && (!head || vL.x < 2.85))) {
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
  if (n.y > .6 && d > ${f(NOSE)}) base *= .5 + .12 * step(.5, fract(vL.x * .5));
  ao = .55 + .45 * smoothstep(.2, 1.6, y);`;

/** The name on the end coaches, in the gap of the stripes. */
function lettering() {
  const canvas = document.createElement('canvas');
  canvas.width = 2048; canvas.height = 256;
  const c = canvas.getContext('2d');
  c.textBaseline = 'middle'; c.textAlign = 'center';
  c.font = '600 230px "Unbounded Variable", ui-sans-serif, sans-serif';
  c.fillText('duophonic', 1024, 122);
  const map = new THREE.CanvasTexture(canvas);
  map.anisotropy = 16;
  return map;
}

/** Seven coaches with a nose at each end. The middle one is the coach the film goes into. */
export class Train {
  constructor() {
    this.group = new THREE.Group();
    const uniforms = { uLamp: { value: new THREE.Color(16, 14, 11) }, uLit: { value: 1 }, uTop: { value: 1 }, uName: { value: lettering() } };
    const paintJob = (open, special = {}) => outdoorMaterial({ surface: bodySurface, header: bodyHeader, uniforms: { ...uniforms, uOpen: { value: open }, ...special } });
    const tail = { uLamp: { value: new THREE.Color(9, 0.25, 0.12) }, uTop: { value: 0 } };
    const half = LENGTH / 2;
    const coach = loft([-half, -half + 0.1, 0, half - 0.1, half].map((x) => [x, NOSE]));
    const stations = [[-half, NOSE], [0, NOSE]];
    for (let i = 72; i >= 0; i--) { const d = NOSE * (i / 72) ** 1.8; stations.push([TIP - d, d]); }
    const head = loft(stations, 1);
    this.openCoach = new THREE.Mesh(coach, paintJob(1));
    this.closed = paintJob(0);
    this.opened = this.openCoach.material;
    this.group.add(this.openCoach);
    for (const k of [-2, -1, 1, 2]) {
      const mesh = new THREE.Mesh(coach, this.closed);
      mesh.position.x = k * PITCH;
      this.group.add(mesh);
    }
    const lead = new THREE.Mesh(head, this.closed), back = new THREE.Mesh(head, paintJob(0, tail));
    lead.position.x = 3 * PITCH;
    back.position.x = -3 * PITCH; back.rotation.y = Math.PI;
    this.group.add(lead, back);

    const dark = outdoorMaterial({ surface: 'gloss = .15;', side: THREE.DoubleSide });
    const parts = [];
    for (let k = -3; k <= 3; k++) {
      if (k < 3) parts.push(paint(new THREE.BoxGeometry(0.62, 3.2, 2.6).translate((k + 0.5) * PITCH, 2.2, 0), '#15171a'));
      for (const o of [-8.6, 8.6]) {
        parts.push(paint(new THREE.BoxGeometry(3.4, 0.5, 2.2).translate(k * PITCH + o, 0.5, 0), '#1a1c1f'));
        for (const w of [-1.25, 1.25]) for (const z of [-0.72, 0.72]) parts.push(paint(new THREE.CylinderGeometry(0.46, 0.46, 0.13, 20).rotateX(Math.PI / 2).translate(k * PITCH + o + w, 0.43, z), '#4a4d50'));
      }
      if (Math.abs(k) < 3) parts.push(paint(new THREE.BoxGeometry(5.5, 0.16, 1.7).translate(k * PITCH + 4, 4.0, 0), '#6f7274'), paint(new THREE.BoxGeometry(5.5, 0.16, 1.7).translate(k * PITCH - 5, 4.0, 0), '#6f7274'));
    }
    // The plough under each nose, as wide as the body above it.
    const levels = [[0.56, 0.96], [0.42, 0.94], [0.3, 0.88], [0.2, 0.76]], steps = 40;
    for (const turn of [0, Math.PI]) {
      const positions = [], index = [];
      levels.forEach(([y, k], j) => {
        for (let i = 0; i <= steps; i++) {
          const a = (i / steps) * 2 - 1, d = 0.3 + 2.1 * a * a;
          positions.push(TIP - d - (1 - k) * 1.2, y, Math.sign(a) * front.half(d - 0.3) * k);
          if (j && i < steps) { const o = j * (steps + 1) + i, u = o - steps - 1; index.push(u, o, u + 1, u + 1, o, o + 1); }
        }
      });
      const plough = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(positions, 3)).setIndex(index);
      plough.computeVertexNormals();
      parts.push(paint(plough.translate(3 * PITCH, 0, 0).rotateY(turn), '#4a4e51', '#1d1f21'));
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

    const glow = document.createElement('canvas');
    glow.width = glow.height = 128;
    const c = glow.getContext('2d'), g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    for (let i = 0; i <= 16; i++) { const u = i / 16; g.addColorStop(u, `rgba(255,${240 - 40 * u | 0},${220 - 80 * u | 0},${(0.55 * Math.exp(-u * 9) + 0.12 * Math.exp(-u * 3)) * (1 - u) ** 2})`); }
    c.fillStyle = g; c.fillRect(0, 0, 128, 128);
    const map = new THREE.CanvasTexture(glow);
    this.beams = [-0.86, 0.86].map((z) => {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, color: new THREE.Color(1.6, 1.4, 1.1) }));
      sprite.userData.lamp = new THREE.Vector3(3 * PITCH + TIP - 1.45, 2, z);
      this.group.add(sprite);
      return sprite;
    });
  }

  /** The glare of the lamps, for whoever is in front of them. It floats towards the camera so that the nose doesn't cut it. */
  dazzle(eye, strength) {
    const ray = new THREE.Vector3();
    for (const beam of this.beams) {
      const { lamp } = beam.userData, away = ray.copy(eye).sub(lamp).length(), near = Math.min(1.2, away * 0.4);
      ray.divideScalar(away);
      beam.position.copy(lamp).addScaledVector(ray, near);
      beam.scale.setScalar(2 * (1 - near / away));
      beam.material.opacity = strength * THREE.MathUtils.smoothstep(ray.x + ray.z * Math.sign(lamp.z) * 0.45, 0.1, 0.9);
      beam.visible = beam.material.opacity > 0.01;
    }
  }

  /** Shows the real cabin through the middle coach's windows, or a traced stand-in from far away. */
  set open(value) { this.openCoach.material = value ? this.opened : this.closed; }
}
