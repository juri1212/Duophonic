import * as THREE from 'three';
import { DROP, PERIOD, PIECE, SHADE, SPEED, SUN, heading, middle, ride } from '../downhill/course.js';
import { WHEEL, outline } from '../downhill/pose.js';
import { unpack } from '../shapes/pack.js';
import { noiseGLSL, noiseUniforms } from '../world/sky.js';

const W = 1176, H = 760;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** The app's mark: one plug whose cable splits towards two jacks. */
export function drawMark(c, x, y, size, color) {
  c.save(); c.translate(x, y); c.scale(size / 100, size / 100);
  c.strokeStyle = c.fillStyle = color; c.lineWidth = 7; c.lineCap = 'round'; c.lineJoin = 'round';
  c.beginPath(); c.roundRect(45, 2, 10, 20, 5); c.fill();
  c.beginPath(); c.roundRect(37, 20, 26, 22, 7); c.fill();
  c.beginPath(); c.moveTo(50, 42); c.bezierCurveTo(50, 58, 22, 50, 22, 70); c.moveTo(50, 42); c.bezierCurveTo(50, 58, 78, 50, 78, 70); c.stroke();
  for (const cx of [22, 78]) { c.beginPath(); c.roundRect(cx - 9, 70, 18, 26, 8); c.stroke(); }
  c.restore();
}

const vec = (list) => `vec3(${list.map((v) => v.toFixed(5)).join(', ')})`;
/** Light of a late afternoon in the woods: a low sun ahead, sky from above, and air that glows towards the sun. */
const lightGLSL = /* glsl */ `
  const vec3 SUN = ${vec(SUN)}, SUNLIGHT = vec3(5.2, 3.35, 1.75);
  vec3 airColor(vec3 d) {
    float a = max(dot(d, SUN), 0.);
    return mix(vec3(.2, .27, .3), vec3(.62, .5, .33), smoothstep(.1, 1., a)) + vec3(1.25, .75, .32) * pow(a, 9.) * .6 + vec3(1.6, 1.05, .5) * pow(a, 60.) * .5;
  }
  vec3 through(vec3 c, vec3 d, float dist) { return mix(airColor(d), c, exp(-dist * .0105 - dist * dist * .00006)); }
`;

/** A material for the woods. `surface` may change what is declared before it. */
function lit({ surface = '', vertex = '', header = '', attributes = '', uniforms = {}, ...rest }, shared) {
  return new THREE.ShaderMaterial({
    vertexShader: /* glsl */ `
      ${attributes}
      varying vec3 vP, vN, vL, vC, vI; varying vec2 vUv; uniform float uClock, uCrouch, uShift;
      void main() {
        vUv = uv; vL = position; vI = normal;
        #ifdef USE_COLOR
          vC = color;
        #else
          vC = vec3(1.);
        #endif
        vec4 p = vec4(position, 1.); vec3 n = normal;
        ${vertex}
        #ifdef USE_INSTANCING
          vI = instanceMatrix[3].xyz; mat3 m = mat3(instanceMatrix); p = instanceMatrix * p; n = m * (n / vec3(dot(m[0], m[0]), dot(m[1], m[1]), dot(m[2], m[2])));
        #endif
        vec4 w = modelMatrix * p; vP = w.xyz; vN = mat3(modelMatrix) * n; gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vP, vN, vL, vC, vI; varying vec2 vUv; uniform float uClock; uniform sampler2D tShade; uniform vec4 uFloor;
      ${noiseGLSL}
      ${lightGLSL}
      /** Less detail than fbm, for what is small in the picture. */
      float rough(vec3 p) { return .54 * vnoise(p) + .29 * vnoise(p * 2.03 + 7.1) + .17 * vnoise(p * 4.1 + 21.); }
      float middle(float s) { s *= ${(Math.PI * 2 / PERIOD).toFixed(8)}; return 6.5 * sin(s) + 4.6 * sin(3. * s + 1.) + 1.7 * sin(5. * s + 2.2); }
      /** Sun or shade at a point, from where its light would reach the ground. */
      float sunAt(vec3 p) {
        float ground = uFloor.x + (p.x - uFloor.y) * uFloor.z;
        vec3 g = p - SUN * max(p.y - ground, 0.) / SUN.y; g.x = min(g.x, p.x);
        return texture2D(tShade, vec2(g.x / ${PERIOD.toFixed(1)}, clamp((g.z - middle(g.x)) / ${(SHADE.reach * 2).toFixed(1)} + .5, 0.02, .98))).r;
      }
      ${uniforms.map ? 'uniform sampler2D map;' : ''}
      ${header}
      void main() {
        vec3 toEye = cameraPosition - vP; float dist = length(toEye); vec3 v = toEye / dist, n = normalize(vN);
        if (dot(n, v) < 0. && !gl_FrontFacing) n = -n;
        vec3 base = vC; float sun = 1., ao = 1., thin = 0., gloss = 0., tight = 60., metal = 0., alpha = 1.;
        ${surface}
        float facing = max(dot(n, SUN), 0.);
        vec3 sky = mix(vec3(.15, .12, .085), vec3(.36, .43, .47), n.y * .5 + .5) + airColor(n) * .12;
        vec3 c = base * (1. - metal) * (sky * ao + SUNLIGHT * (facing * (1. - thin * .5) + thin * (.25 + 1.1 * pow(max(dot(-v, SUN), 0.), 3.))) * sun);
        vec3 r = reflect(-v, n); float fresnel = .04 + .96 * pow(1. - clamp(dot(n, v), 0., 1.), 5.);
        vec3 tint = mix(vec3(fresnel), base, metal);
        c += gloss * tint * (airColor(r) * smoothstep(-.35, .4, r.y) * ao + SUNLIGHT * pow(max(dot(r, SUN), 0.), tight) * sun * (.25 + tight * .02));
        gl_FragColor = vec4(through(c, -v, dist), alpha);
      }`,
    uniforms: { ...shared, ...uniforms }, ...rest,
  });
}

/** Pictures with see-through parts keep their color up to the edge, and their edge stays sharp from every distance. */
const cutout = 'vec4 t = texture2D(map, vUv); vec2 px = fwidth(vUv) * 400.; float cut = mix(.5, .16, clamp(log2(max(px.x, px.y)) / 3.5, 0., 1.)); base = pow(t.rgb / max(t.a, .02), vec3(2.2)); alpha = clamp((t.a - cut) / max(fwidth(t.a), .001) + .5, 0., 1.); if (alpha < .02) discard;';

function picture(width, height, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  draw(canvas.getContext('2d'), width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.premultiplyAlpha = true; texture.anisotropy = 4;
  return texture;
}

/** A branch of a fir, from its trunk on the left to its tip. */
function branch(c, w, h) {
  let seed = 5; const r = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
  const twig = (x, y, angle, long, level) => {
    const n = Math.round(long / (level ? 3.4 : 5)), dx = Math.cos(angle), dy = Math.sin(angle);
    c.strokeStyle = '#4a3826'; c.lineWidth = level ? 1.6 : 4; c.beginPath(); c.moveTo(x, y); c.lineTo(x + dx * long, y + dy * long); c.stroke();
    for (let i = 0; i < n; i++) {
      const u = i / n, px = x + dx * long * u, py = y + dy * long * u;
      if (level) {
        for (const s of [-1, 1]) {
          const a = angle + s * (0.6 + r() * 0.55), l = (8 + r() * 6) * (1 - u * 0.4), g = 70 + r() * 60;
          c.strokeStyle = `rgb(${g * 0.68},${g},${g * 0.5})`; c.lineWidth = 1.9; c.beginPath(); c.moveTo(px, py); c.lineTo(px + Math.cos(a) * l, py + Math.sin(a) * l); c.stroke();
        }
      } else if (i % 6 === 0 && u > 0.05) for (const s of [-1, 1]) twig(px, py, angle + s * (0.72 + r() * 0.25), h * 0.5 * Math.min(1, u * 5 + 0.3) * (1 - u) ** 0.65 + 10, 1);
    }
    if (!level) twig(x + dx * long * 0.8, y + dy * long * 0.8, angle, long * 0.2, 1);
  };
  twig(0, h / 2, 0, w * 0.95, 0);
}

/** Ferns and grass, growing from the middle of the lower edge. */
function ferns(c, w, h) {
  let seed = 11; const r = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 22; i++) {
    const x = w * (0.22 + r() * 0.56), lean = (x / w - 0.5) * 1.4 + (r() - 0.5) * 0.5, l = h * (0.2 + r() * 0.3), g = 90 + r() * 70;
    c.strokeStyle = `rgb(${g * 0.82},${g},${g * 0.4})`; c.lineWidth = 2.2; c.beginPath(); c.moveTo(x, h); c.quadraticCurveTo(x + lean * l * 0.3, h - l * 0.7, x + lean * l, h - l); c.stroke();
  }
  for (let k = 0; k < 7; k++) {
    const lean = (k / 6 - 0.5) * 2.3 + (r() - 0.5) * 0.2, l = h * (0.78 + r() * 0.2) * (1 - Math.abs(lean) * 0.22), g = 88 + r() * 60;
    c.strokeStyle = c.fillStyle = `rgb(${g * 0.7},${g},${g * 0.36})`;
    let px = w / 2, py = h;
    for (let i = 1; i <= 26; i++) {
      const u = i / 26, x = w / 2 + lean * l * (0.35 * u + 0.3 * u * u), y = h - l * (u * 1.25 - 0.42 * u * u * (0.7 + Math.abs(lean) * 0.6)), a = Math.atan2(y - py, x - px), size = h * 0.15 * Math.sin(Math.PI * (0.12 + u * 0.88)) + 2;
      c.lineWidth = 2; c.beginPath(); c.moveTo(px, py); c.lineTo(x, y); c.stroke();
      if (u > 0.12) for (const s of [-1, 1]) { c.save(); c.translate(x, y); c.rotate(a + s * 1.2); c.beginPath(); c.ellipse(size / 2, 0, size / 2, 2.2, 0, 0, 7); c.fill(); c.restore(); }
      px = x; py = y;
    }
  }
}

/** What she is playing: "Loamline", a downhill run through the woods, drawn into the notebook's display. */
export class Game {
  #path = ride(); #clock = -1;

  /** `made` comes from shapes/make.js. */
  constructor(made) {
    this.target = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 4, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 8 });
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(50, W / H, 0.1, 400);
    const shade = new THREE.DataTexture(made.shade, SHADE.width, SHADE.height, THREE.RedFormat);
    shade.wrapS = THREE.RepeatWrapping; shade.magFilter = THREE.LinearFilter; shade.minFilter = THREE.LinearMipmapLinearFilter; shade.generateMipmaps = true; shade.anisotropy = 8; shade.needsUpdate = true;
    // `uFloor`: height of the trail below the rider, where that is, and how steep it goes on.
    this.uniforms = { ...noiseUniforms, uClock: { value: 0 }, tShade: { value: shade }, uFloor: { value: new THREE.Vector4() }, uInverse: { value: new THREE.Matrix4() }, uCrouch: { value: 0 }, uShift: { value: 0 } };
    this.#sky();
    this.#woods(made);
    this.#rider(made.rider);
    this.#dust();
    this.#display();
  }

  #sky() {
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(300, 32, 24), new THREE.ShaderMaterial({
      vertexShader: 'varying vec3 vD; void main() { vD = position; vec4 p = projectionMatrix * viewMatrix * vec4(cameraPosition + position, 1.); gl_Position = p.xyww; }',
      fragmentShader: /* glsl */ `
        varying vec3 vD;
        ${noiseGLSL}
        ${lightGLSL}
        void main() {
          vec3 d = normalize(vD); float a = max(dot(d, SUN), 0.), h = max(d.y, 0.);
          vec3 c = mix(airColor(d) * 1.15, vec3(.2, .34, .5), smoothstep(.0, .55, h) * .85);
          float cloud = smoothstep(.45, .8, fbm(vec3(d.xz / (h + .16) * 1.3, 2.)));
          c = mix(c, vec3(.75, .62, .5) + vec3(1.3, .8, .4) * pow(a, 6.), cloud * .5 * smoothstep(.02, .2, h));
          c += vec3(14., 9.5, 5.) * smoothstep(.9988, .9995, a);
          // Ranges on the other side of the valley, one behind the other.
          float turn = atan(d.z, d.x);
          for (int i = 3; i >= 0; i--) {
            float k = float(i), top = .012 + k * .034 + (fbm(vec3(turn * (3.4 + k * 1.3) + k * 11., k * 3., .5)) - .5) * (.13 + k * .05);
            vec3 slope = mix(vec3(.045, .065, .05), airColor(d), .5 + k * .125);
            c = mix(c, slope, smoothstep(top + .0025, top - .0025, d.y));
          }
          gl_FragColor = vec4(c, 1.);
        }`,
      uniforms: noiseUniforms, side: THREE.BackSide, depthWrite: false,
    }));
    this.sky.frustumCulled = false;
    this.sky.renderOrder = 2;
    this.scene.add(this.sky);
  }

  #woods({ pieces, shapes }) {
    const { uniforms } = this;
    // The shadow of the rider: how close the light passes to some limbs, and the two wheels.
    const limbs = outline.map(([a, b, r]) => `s = min(s, limb(o, d, ${vec(a)}, ${vec(b)}, ${r.toFixed(3)}));`).join('\n');
    const ground = lit({
      attributes: 'varying float vQ;', vertex: 'vQ = uv.x * uv.y;',
      header: /* glsl */ `
        varying float vQ; uniform mat4 uInverse;
        /** Noise that meets itself where the trail starts over. */
        float grain(vec3 p, float k) { float a = rough(p * k), w = smoothstep(${(PERIOD - 5).toFixed(1)}, ${PERIOD.toFixed(1)}, p.x); return w > 0. ? mix(a, rough((p - vec3(${PERIOD.toFixed(1)}, 0., 0.)) * k), w) : a; }
        float limb(vec3 o, vec3 d, vec3 a, vec3 b, float r) {
          vec3 u = b - a, w = a - o; float uu = dot(u, u), ud = dot(u, d), wu = dot(w, u), wd = dot(w, d);
          float t = clamp((ud * wd - wu) / max(uu - ud * ud, 1e-5), 0., 1.); vec3 q = w + u * t; float l = max(dot(q, d), 0.);
          return smoothstep(r * .72, r * 1.12 + l * .02, length(q - d * l));
        }
        float wheel(vec3 o, vec3 d, float x) {
          float l = -o.z / d.z; vec2 p = o.xy + d.xy * l - vec2(x, ${WHEEL.radius}); float k = abs(length(p) - ${(WHEEL.radius - 0.035).toFixed(3)});
          return smoothstep(.022, .05, k) * step(0., l) + 1. - step(0., l);
        }
        float riderShade(vec3 p) {
          vec3 o = (uInverse * vec4(p, 1.)).xyz, d = normalize(mat3(uInverse) * SUN); float s = 1.;
          if (dot(o.xz, o.xz) > 30.) return 1.;
          ${limbs}
          s = min(s, min(wheel(o, d, ${WHEEL.rear}), wheel(o, d, ${WHEEL.front})));
          return s;
        }`,
      surface: /* glsl */ `
        float side = abs(vQ), wide = grain(vL, .55), mid = grain(vL.zxy * vec3(1., 1., 1.), 3.1), fine = dist < 26. ? grain(vL, 13.) : .5;
        float trail = 1. - smoothstep(1.15, 1.75, side + (mid - .5) * 1.1);
        // Darker and smoother where the wheels run.
        float worn = trail * (1. - smoothstep(.15, .75, side + (wide - .5) * .5));
        vec3 dirt = mix(vec3(.2, .125, .072), vec3(.33, .225, .14), mid) * (.62 + .75 * fine); dirt = mix(dirt, vec3(.16, .098, .058) * (.7 + .6 * fine), worn * .55);
        vec3 litter = mix(vec3(.115, .07, .036), vec3(.22, .13, .055), fine) * (.55 + .8 * mid), moss = vec3(.085, .125, .028) * (.5 + 1.1 * fine);
        base = mix(mix(litter, moss, smoothstep(.42, .62, wide)), dirt, trail);
        // Stones and crumbs, larger ones far apart.
        float h = fine * .5 + mid * .9, e = .02;
        vec3 px = dFdx(vP), py = dFdy(vP); float hx = dFdx(h), hy = dFdy(h);
        vec3 g = cross(py, n) * hx + cross(n, px) * hy; float det = dot(px, cross(py, n));
        n = normalize(abs(det) * n - sign(det) * g * mix(.16, .085, worn) * exp(-dist * .045));
        ao = .5 + .5 * mid; ao *= mix(.75, 1., trail);
        float q = vUv.x / ${(SHADE.reach * 2).toFixed(1)} + .5;
        sun = mix(texture2D(tShade, vec2(vL.x / ${PERIOD.toFixed(1)}, clamp(q, .01, .99))).r, smoothstep(.5, .62, wide), smoothstep(.42, .5, abs(q - .5)));
        sun *= riderShade(vP);
        ao *= .55 + .45 * smoothstep(.0, .55, length((uInverse * vec4(vP, 1.)).xz * vec2(.75, 1.6)));
        gloss = worn * .5; tight = 18.;`,
    }, uniforms);
    const bark = lit({ surface: /* glsl */ `
      float ridges = rough(vec3(vUv.x * 17., vUv.y * 34., vI.x)), fine = rough(vec3(vUv.x * 40., vUv.y * 160., vI.z));
      base = mix(vec3(.055, .038, .027), vec3(.21, .15, .105), ridges * fine * 2.3); base = mix(base, vec3(.09, .115, .035), smoothstep(.06, .0, vUv.y) * smoothstep(.4, .6, fine) * .8);
      ao = .35 + .9 * ridges; n = normalize(n + (vec3(ridges, fine, 1. - ridges) - .5) * .9); sun = smoothstep(.36, .56, vnoise(vec3(vP.xz * .16, vP.y * .13 + vI.x)));` }, uniforms);
    const needles = lit({ surface: `${cutout}
      base *= .55 + .7 * fract(vI.x * 3.7); base = mix(base, base * vec3(1.7, 1.15, .5), step(.75, fract(vI.z * 5.3)) * .7);
      sun = smoothstep(.3, .6, vnoise(vP * vec3(.2, .3, .2) + 9.)); ao = .4 + .6 * vUv.x; thin = .6;`,
    vertex: 'p.y += sin(uClock * 1.4 + position.x * 30. + instanceMatrix[3].x) * .0012 * uv.x;', uniforms: { map: { value: picture(512, 320, branch) } }, side: THREE.DoubleSide, alphaToCoverage: true }, uniforms);
    const green = lit({ surface: `${cutout}
      base *= vec3(.62, .55, .6) * (.55 + .7 * fract(vI.x * 7.3)); base = mix(base, base * vec3(1.9, .85, .4), step(.75, fract(vI.z * 3.1)) * .8);
      sun = sunAt(vP); ao = .12 + .88 * vUv.y; thin = .5;`,
    vertex: 'p.x += sin(uClock * 2.1 + instanceMatrix[3].z * 3.) * .03 * uv.y;', uniforms: { map: { value: picture(384, 320, ferns) } }, side: THREE.DoubleSide, alphaToCoverage: true }, uniforms);
    const stone = lit({ surface: /* glsl */ `
      float a = rough(vL * 3. + vI), b = rough(vL * 11. + vI); base = mix(vec3(.1, .092, .085), vec3(.33, .3, .27), a * b * 2.6); base = mix(base, vec3(.08, .11, .028), smoothstep(.35, .8, n.y) * smoothstep(.42, .58, a) * .85);
      n = normalize(n + (vec3(a, b, 1. - a) - .5) * .7); sun = sunAt(vP); ao = .4 + .6 * smoothstep(-.3, .5, vL.y);` }, uniforms);
    const tape = lit({ surface: /* glsl */ `
      if (vC.r - vC.g > .5 && vC.b > .5) { base = mix(vec3(.62, .05, .03), vec3(.78), step(.5, fract((vP.x + vP.y * 1.4) * 2.6))); thin = .55; } sun = sunAt(vP);`, side: THREE.DoubleSide, vertexColors: true }, uniforms);
    const shape = Object.fromEntries(Object.entries(shapes).map(([name, data]) => [name, unpack(data)]));
    const materials = { trunk: bark, crown: needles, fern: green, rock: stone };
    // Every piece is there twice: the one that is near, or the same a period further down.
    this.pieces = pieces.flatMap(({ floor, tape: strips, places }, i) => {
      const parts = [new THREE.Mesh(unpack(floor), ground), new THREE.Mesh(unpack(strips), tape)];
      const things = Object.entries(places).map(([name, list]) => { const attribute = new THREE.InstancedBufferAttribute(list, 16); return () => { const mesh = new THREE.InstancedMesh(shape[name], materials[name], 0); mesh.count = list.length / 16; mesh.instanceMatrix = attribute; mesh.name = name; return mesh; }; });
      things.push(() => { const mesh = things[Object.keys(places).indexOf('crown')](); mesh.geometry = shape.farCrown; mesh.name = 'farCrown'; return mesh; });
      return [0, 1].map((lap) => {
        const group = new THREE.Group();
        group.add(...parts.map((mesh) => mesh.clone()), ...things.map((make) => make()));
        for (const mesh of group.children) mesh.frustumCulled = false;
        group.position.set(lap * PERIOD, -lap * DROP, 0);
        this.scene.add(group);
        return { group, from: i * PIECE + lap * PERIOD, small: group.children.filter(({ name }) => name === 'fern' || name === 'rock'), crown: group.children.find(({ name }) => name === 'crown'), far: group.children.find(({ name }) => name === 'farCrown') };
      });
    });
  }

  #rider(shapes) {
    const { uniforms } = this, bend = 'p.y -= uCrouch * give; p.x -= uCrouch * give * .45; p.z += uShift * give;', attributes = 'attribute float give;';
    const number = picture(256, 256, (c) => {
      c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#fff';
      c.font = '800 150px "Unbounded Variable", sans-serif'; c.fillText('41', 128, 150);
      c.font = '700 34px "Unbounded Variable", sans-serif'; c.fillText('LOAMLINE', 128, 44);
    });
    const cloth = 'float weave = rough(vL * 9.), dust = rough(vL * 23. + 4.); ao = .45 + .55 * smoothstep(-.7, .5, n.y + (weave - .5) * .8); n = normalize(n + (vec3(rough(vL * 14.), weave, rough(vL.zxy * 14.)) - .5) * .5); sun = sunAt(vP);';
    const made = {
      jersey: lit({ attributes, vertex: bend, vertexColors: true, uniforms: { map: { value: number } }, surface: /* glsl */ `${cloth}
        float out_ = abs(vL.z), along = dot(vL - vec3(-.31, 1.04, 0.), vec3(.79, .61, 0.)); base = vec3(.02, .23, .225);
        base = mix(base, vec3(.72, .2, .06), smoothstep(.0, .008, out_ - .245 - (along - .4) * .1)); base = mix(base, vec3(.72, .7, .66), smoothstep(.012, .006, abs(out_ - .262 - (along - .4) * .1)));
        vec2 at = vec2(vL.z / .25 + .5, (along - .13) / .3); if (n.x < .75 && at.x > 0. && at.x < 1. && at.y > 0. && at.y < 1. && vN.y > -.2) base = mix(base, vec3(.72, .7, .66), texture2D(map, at).a);
        base *= .75 + .4 * dust; thin = .12;` }, uniforms),
      pants: lit({ attributes, vertex: bend, vertexColors: true, surface: `${cloth} base = mix(vec3(.034, .037, .042), vec3(.2, .13, .08), smoothstep(.75, .42, vL.y) * dust * 1.1); base = mix(base, vec3(.02, .16, .155), smoothstep(.93, .96, abs(vI.z)) * step(.5, vL.y));` }, uniforms),
      black: lit({ attributes, vertex: bend, vertexColors: true, surface: 'float dust = rough(vL * 25.); base = mix(vec3(.025), vec3(.2, .13, .08), step(vL.y, .6) * dust * .9); sun = sunAt(vP); ao = .5 + .5 * n.y * .5 + .25; gloss = .4; tight = 14.;' }, uniforms),
      helmet: lit({ attributes, vertex: bend, vertexColors: true, surface: /* glsl */ `
        vec3 k = vL - vec3(.235, 1.515, 0.); float up = k.y * .993 - k.x * .12; base = vec3(.7, .69, .66); base = mix(base, vec3(.75, .2, .055), smoothstep(.024, .022, abs(k.z))); base = mix(base, vec3(.02, .22, .215), smoothstep(-.035, -.037, up + k.x * .25));
        float strap = smoothstep(.018, .0165, abs(up + .008)); base = mix(base, vec3(.02), strap); gloss = 1. - strap; tight = 220.; sun = sunAt(vP); ao = .5 + .5 * smoothstep(-.8, .4, n.y);` }, uniforms),
      peak: lit({ attributes, vertex: bend, vertexColors: true, side: THREE.DoubleSide, surface: 'base = mix(vec3(.02, .22, .215), vec3(.75, .2, .055), smoothstep(.024, .022, abs(vL.z))); gloss = .8; tight = 120.; sun = sunAt(vP);' }, uniforms),
    };
    const bike = lit({ vertexColors: true, surface: 'float mud = rough(vL * 18.); gloss = vUv.x; metal = vUv.y; tight = 30. + 200. * vUv.x * vUv.x; base = mix(base, vec3(.2, .13, .08), smoothstep(.5, .72, mud) * smoothstep(.85, .3, vL.y) * .75); gloss *= 1. - smoothstep(.5, .72, mud) * .8; sun = sunAt(vP); ao = .6 + .4 * n.y;', side: THREE.DoubleSide }, uniforms);
    const tire = lit({ vertexColors: true, surface: 'gloss = vUv.x; metal = vUv.y; float mud = rough(vL * 30.); base = mix(base, vec3(.22, .145, .09), smoothstep(.3, .36, length(vL.xy)) * smoothstep(.35, .6, mud) * .7); sun = sunAt(vP); ao = .75;', side: THREE.DoubleSide }, uniforms);
    this.rider = new THREE.Group();
    this.rider.rotation.order = 'YZX';
    this.sprung = new THREE.Group();
    this.sprung.add(new THREE.Mesh(unpack(shapes.frame), bike), ...Object.entries(made).map(([name, material]) => new THREE.Mesh(unpack(shapes[name]), material)));
    const wheel = unpack(shapes.wheel);
    this.wheels = [WHEEL.rear, WHEEL.front].map((x) => { const mesh = new THREE.Mesh(wheel, tire); mesh.position.set(x, WHEEL.radius, 0); return mesh; });
    this.rider.add(this.sprung, ...this.wheels);
    this.rider.traverse((o) => { o.frustumCulled = false; o.renderOrder = -1; });
    this.scene.add(this.rider);
  }

  /** Dust from the rear wheel, and what floats in the sun between the trees. */
  #dust() {
    const count = 110, motes = 260;
    this.puffs = new THREE.BufferGeometry();
    this.puffs.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    this.puffs.setAttribute('look', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    this.pixels = { value: 1000 };
    const puffs = new THREE.Points(this.puffs, new THREE.ShaderMaterial({
      vertexShader: 'attribute vec3 look; varying vec3 vK; varying vec3 vP; uniform float uPixels; void main() { vK = look; vec4 w = modelMatrix * vec4(position, 1.); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; gl_PointSize = look.x * uPixels / gl_Position.w; }',
      fragmentShader: /* glsl */ `
        varying vec3 vK, vP;
        ${noiseGLSL}
        ${lightGLSL}
        void main() {
          vec2 p = gl_PointCoord - .5; float r = length(p) * 2., n = fbm(vec3(p * 3.4 + vK.z * 40., vK.z * 9.));
          float a = smoothstep(1., .1, r + (n - .5) * 1.1) * vK.y; vec3 v = normalize(vP - cameraPosition);
          gl_FragColor = vec4(vec3(.36, .26, .17) * (vec3(.75, .78, .8) + SUNLIGHT * (.16 + .5 * pow(max(dot(v, SUN), 0.), 4.)) * (.5 + n)), a);
        }`,
      uniforms: { ...noiseUniforms, uPixels: this.pixels }, transparent: true, depthWrite: false,
    }));
    const spots = new THREE.BufferGeometry();
    spots.setAttribute('position', new THREE.BufferAttribute(Float32Array.from({ length: motes * 3 }, (_, i) => (Math.sin(i * 127.1 + 3) * 43758.5453) % 1), 3));
    const floating = new THREE.Points(spots, new THREE.ShaderMaterial({
      vertexShader: 'varying float vA; uniform float uPixels, uClock; void main() { vec3 c = cameraPosition, p = c + (fract(position + vec3(uClock * .05, uClock * .021, uClock * .03) - c / vec3(22., 9., 22.)) - .5) * vec3(22., 9., 22.); vec4 m = viewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * m; gl_PointSize = clamp(.022 * uPixels / -m.z, 1., 9.); vA = smoothstep(.8, 3., -m.z) * smoothstep(11., 6., -m.z) * (.4 + .6 * sin(uClock * 2. + position.x * 80.)); }',
      fragmentShader: 'varying float vA; void main() { gl_FragColor = vec4(vec3(1.5, 1., .5) * smoothstep(1., 0., length(gl_PointCoord - .5) * 2.) * max(vA, 0.) * .7, 1.); }',
      uniforms: { uPixels: this.pixels, uClock: this.uniforms.uClock }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    for (const points of [puffs, floating]) { points.frustumCulled = false; points.renderOrder = 3; this.scene.add(points); }
  }

  #display() {
    const layer = (width, height, x, y) => {
      const canvas = document.createElement('canvas');
      canvas.width = width * 1.5; canvas.height = height * 1.5;
      const context = canvas.getContext('2d'), texture = new THREE.CanvasTexture(canvas);
      context.scale(1.5, 1.5);
      texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 4;
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry((width / W) * 2, (height / H) * 2), new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthTest: false, depthWrite: false }));
      mesh.position.set(((x + width / 2) / W) * 2 - 1, 1 - ((y + height / 2) / H) * 2, 0);
      this.hud.add(mesh);
      return { context, texture, width, height };
    };
    this.hud = new THREE.Scene();
    this.flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.fixed = layer(W, H, 0, 0);
    // What changes all the time is in a small picture of its own.
    this.meter = layer(260, 110, W - 290, H - 128);
    this.open = false;
    this.draw(false);
  }

  /** The display is at most about as wide as the picture, so it needs no more detail than that. */
  resize(width) {
    const w = Math.min(W, Math.max(480, Math.round(width * 1.2 / 8) * 8)), h = Math.round(w * H / W);
    this.target.setSize(w, h);
    this.pixels.value = h / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) / 2;
  }

  /** Menu bar and the name of the run; `open` highlights the app's icon while its panel is showing. */
  draw(open) {
    this.open = open;
    const { context: c, texture } = this.fixed;
    c.clearRect(0, 0, W, H);
    const font = (weight, size) => { c.font = `${weight} ${size}px "Figtree Variable", ui-sans-serif, system-ui, sans-serif`; };
    c.fillStyle = 'rgba(12,14,12,.74)'; c.fillRect(0, 0, W, 30);
    c.fillStyle = 'rgba(248,246,240,.95)'; c.textBaseline = 'middle';
    font(700, 14.5); c.fillText('Loamline', 20, 16);
    let x = 40 + c.measureText('Loamline').width; font(500, 14.5);
    for (const item of ['Game', 'View', 'Window', 'Help']) { c.fillText(item, x, 16); x += c.measureText(item).width + 20; }
    c.textAlign = 'right'; c.fillText('Fri 19:42', W - 18, 16); c.textAlign = 'left';
    if (open) { c.fillStyle = 'rgba(255,255,255,.26)'; c.beginPath(); c.roundRect(W - 178, 3, 34, 24, 6); c.fill(); }
    drawMark(c, W - 170, 6, 18, 'rgba(248,246,240,.96)');
    c.strokeStyle = 'rgba(248,246,240,.9)'; c.lineWidth = 1.4; c.beginPath(); c.roundRect(W - 130, 10, 24, 12, 3.5); c.stroke();
    c.fillStyle = 'rgba(248,246,240,.9)'; c.beginPath(); c.roundRect(W - 128, 12, 16, 8, 2); c.fill();

    c.shadowColor = 'rgba(20,10,0,.75)'; c.shadowBlur = 12;
    c.fillStyle = '#fffaf0'; font(650, 15); c.letterSpacing = '3px'; c.fillText('STAGE 3', 40, H - 78);
    font(700, 30); c.letterSpacing = '0px'; c.fillText('Black Larch', 40, H - 48);
    c.shadowBlur = 0;
    texture.needsUpdate = true;
  }

  /** Speed, time of the run and how much of it is left. */
  #measure(clock, speed) {
    const { context: c, texture, width, height } = this.meter, time = 41.3 + clock, right = width - 10;
    c.clearRect(0, 0, width, height);
    c.shadowColor = 'rgba(20,10,0,.75)'; c.shadowBlur = 10; c.textBaseline = 'alphabetic'; c.textAlign = 'right'; c.fillStyle = '#fffaf0';
    c.font = '500 17px "Figtree Variable", ui-sans-serif, system-ui, sans-serif'; c.fillText('km/h', right, 50);
    c.font = '700 48px "Figtree Variable", ui-sans-serif, system-ui, sans-serif'; c.fillText(Math.round(speed), right - 46, 50);
    c.font = '600 19px "Figtree Variable", ui-sans-serif, system-ui, sans-serif'; c.fillText(`${Math.floor(time / 60)}:${(time % 60).toFixed(1).padStart(4, '0')}`, right, 80);
    c.shadowBlur = 0;
    const done = Math.min(1, time / 230);
    c.fillStyle = 'rgba(255,250,240,.35)'; c.beginPath(); c.roundRect(right - 200, 92, 200, 5, 2.5); c.fill();
    c.fillStyle = '#ff7a3d'; c.beginPath(); c.roundRect(right - 200, 92, Math.max(5, 200 * done), 5, 2.5); c.fill();
    texture.needsUpdate = true;
  }

  render(renderer, clock) {
    const { uniforms, rider, camera } = this;
    // The start of a lap is behind the camera when it begins again.
    const s = 14 + ((clock * SPEED) % PERIOD), at = this.#path(s), level = (x) => -(DROP / PERIOD) * x, seat = (x) => this.#path(x).height + level(x);
    uniforms.uClock.value = clock;
    const flying = Math.min(1, at.air * 1.6);
    rider.position.set(s, at.height + level(s), middle(s));
    rider.rotation.set(at.lean * (1 - flying * 0.5) + Math.sin(clock * 1.7) * 0.02, -Math.atan(heading(s)), at.pitch + flying * 0.05);
    rider.updateMatrixWorld(true);
    uniforms.uInverse.value.copy(rider.matrixWorld).invert();
    uniforms.uFloor.value.set(rider.position.y - at.air, s, level(1), 0);
    // Rough ground shakes the wheels more than the rider, who takes the rest with arms and legs.
    const rattle = (1 - flying) * (Math.sin(clock * 47) * 0.5 + Math.sin(clock * 71 + 1) * 0.3 + Math.sin(clock * 29) * 0.4);
    this.sprung.position.y = rattle * 0.006 - Math.max(0, at.press) * 0.16 + flying * 0.02;
    uniforms.uCrouch.value = THREE.MathUtils.clamp(0.035 + at.press * 0.85 - flying * 0.02, -0.03, 0.16) + rattle * 0.004;
    uniforms.uShift.value = -at.lean * 0.13;
    this.wheels.forEach((wheel, i) => { wheel.rotation.z = -(s / WHEEL.radius) - i; wheel.position.y = WHEEL.radius + rattle * 0.004 * (i ? 1 : -1); });

    for (const { group, from, small, crown, far } of this.pieces) {
      group.visible = from + PIECE > s - 5 && from < s + 150;
      for (const mesh of small) mesh.visible = from < s + 60;
      far.visible = from > s + 45; crown.visible = !far.visible;
      // From near to far, so that little is drawn over.
      for (const mesh of group.children) mesh.renderOrder = from / PIECE / 10;
    }

    // The camera follows a few meters behind and takes the bumps out of the trail.
    const back = s - 3.9, mean = (x, reach) => { let sum = 0; for (let i = -4; i <= 4; i++) sum += seat(x + (i / 4) * reach); return sum / 9; };
    camera.position.set(back, mean(back + 0.4, 2.6) + 1.95, middle(back) * 0.75 + middle(s) * 0.25 + 0.42);
    camera.lookAt(s + 5, mean(s + 3, 4) + 0.55, middle(s + 5) * 0.55 + middle(s) * 0.45);
    camera.rotateZ(-at.lean * 0.16 + rattle * 0.0012);
    camera.updateMatrixWorld();

    this.#blow(clock, s);
    if (Math.floor(clock * 12) !== this.#clock) { this.#clock = Math.floor(clock * 12); this.#measure(clock, SPEED * 3.6 * (1.02 - at.pitch * 0.45 - Math.abs(at.lean) * 0.12)); }
    const auto = renderer.autoClear;
    renderer.setRenderTarget(this.target);
    renderer.autoClear = true;
    renderer.render(this.scene, camera);
    renderer.autoClear = false;
    renderer.render(this.hud, this.flat);
    renderer.autoClear = auto;
    renderer.setRenderTarget(null);
  }

  /** Every puff starts where the rear wheel was at that moment. */
  #blow(clock, s) {
    const { position, look } = this.puffs.attributes, count = position.count, life = 1.25, some = (k) => { const v = Math.sin(k * 91.7) * 43758.5453; return v - Math.floor(v); };
    for (let i = 0; i < count; i++) {
      const turn = clock / life + i / count, k = i + Math.floor(turn) * 131, age = (turn % 1) * life, x = s + WHEEL.rear - 0.15 - age * SPEED, from = this.#path(x), a = some(k), b = some(k + 0.37), c = some(k + 0.71);
      const reach = 1 - Math.exp(-age * 2.6);
      position.setXYZ(i, x + reach * (0.9 + a), from.height - (DROP / PERIOD) * x + 0.06 + reach * (0.12 + b * 0.55), middle(x) + (c - 0.5) * 0.25 + reach * (c - 0.5) * 1.5 - from.lean * reach * 0.9);
      look.setXYZ(i, 0.12 + reach * (0.55 + a * 0.6), (from.air > 0.04 ? 0 : 0.2 + Math.abs(from.lean) * 0.55 + Math.max(0, from.press) * 2) * Math.min(1, age * 14) * (1 - age / life) ** 1.5 * (0.4 + b * 0.6), a);
    }
    position.needsUpdate = look.needsUpdate = true;
  }
}
