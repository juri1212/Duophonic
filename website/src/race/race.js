import * as THREE from 'three';
import { Rider, roughGLSL, vertexShader } from '../film/rider.js';
import { unpack } from '../shapes/pack.js';
import { outdoorMaterial } from '../world/land.js';
import { PERIOD } from '../world/sizes.js';
import { noiseGLSL, skyGLSL, skyUniforms } from '../world/sky.js';
import { SPEED } from '../film/time.js';
import { lead, ride, span } from './line.js';

/** Where the lamp sits on the bike. */
const LAMP = new THREE.Vector3(0.52, 1.1, 0);

/** What lights the night next to the train: its windows, and the lamp on the bike. */
const lightGLSL = /* glsl */ `
uniform vec3 uLamp, uAim;
vec3 windows(vec3 p, vec3 n, float wrap) {
  vec3 to = vec3(0., clamp(p.y, 1.9, 3.1) - p.y, sign(p.z) * 1.45 - p.z); float l = length(to); to /= max(l, .01);
  // One window after the other.
  float row = .8 + .2 * sin(p.x * 3.3);
  return vec3(1., .66, .38) * max(dot(n, to) * (1. - wrap) + wrap, 0.) * row * 10. / (2. + l * l * .3) * smoothstep(93., 88., abs(p.x)) * uGain;
}
vec3 beam(vec3 p, vec3 n) {
  vec3 d = p - uLamp; float l = length(d); d /= max(l, .01); float c = dot(d, uAim);
  return vec3(1., .95, .86) * (smoothstep(.86, .985, c) + .06 * smoothstep(.2, .9, c)) * (.12 + .88 * max(dot(n, -d), 0.)) * 34. / (3. + l * l * .55) * uGain;
}
`;

/** The rider's own materials, under the northern lights instead of the sun in the woods. */
function lit({ surface = '', vertex = '', attributes = '', uniforms = {}, ...rest }, shared) {
  return new THREE.ShaderMaterial({
    vertexShader: vertexShader(attributes, vertex),
    fragmentShader: /* glsl */ `
      varying vec3 vP, vN, vL, vC, vI; varying vec2 vUv;
      ${noiseGLSL}
      ${skyGLSL}
      ${roughGLSL}
      ${lightGLSL}
      ${uniforms.map ? 'uniform sampler2D map;' : ''}
      float sunAt(vec3 p) { return 1.; }
      void main() {
        vec3 toEye = cameraPosition - vP; float dist = length(toEye); vec3 v = toEye / dist, n = normalize(vN);
        if (dot(n, v) < 0. && !gl_FrontFacing) n = -n;
        vec3 base = vC; float sun = 1., ao = 1., thin = 0., gloss = 0., tight = 60., metal = 0., alpha = 1.;
        ${surface}
        vec3 north = vec3(.05, .62, .47) * uAurora * uGain, air = skyColor(normalize(vec3(n.x, abs(n.y) * .7 + .3, n.z)), 7.);
        vec3 c = base * (1. - metal) * (air * 1.6 * ao * (.5 + .5 * n.y) + north * ao * (.16 + .5 * max(n.y, 0.)) + windows(vP, n, .12) * ao + vec3(.05, .046, .04) * uGain * max(n.x * .6 - n.y * .5, 0.));
        vec3 r = reflect(-v, n); float rim = pow(1. - clamp(dot(n, v), 0., 1.), 4.);
        vec3 tint = mix(vec3(.04 + .96 * rim), base, metal);
        c += gloss * tint * (skyColor(normalize(vec3(r.x, abs(r.y), r.z)), 3.) + north * smoothstep(.05, .8, r.y) + windows(vP, r, 0.) * pow(max(dot(r, vec3(0., 0., -sign(vP.z))), 0.), 3.) * .8);
        // The sky is behind him, so his outline catches it.
        c += north * rim * ao * (.35 + .65 * max(n.y, 0.)) * .55;
        gl_FragColor = vec4(mix(c, hazeColor(-v), 1. - exp(-dist * 1.2e-3)), alpha);
      }`,
    uniforms: { ...shared, ...uniforms }, ...rest,
  });
}

/** The rider from her game out in the real night: he races the train along a ridge and jumps over it. */
export class Race {
  group = new THREE.Group();
  uniforms = { ...skyUniforms, uCrouch: { value: 0 }, uShift: { value: 0 }, uLamp: { value: new THREE.Vector3() }, uAim: { value: new THREE.Vector3(1, 0, 0) }, uDazzle: { value: 1 } };

  /** `parts` come from ridge.js and `bodies` are the rider's geometries. */
  constructor(parts, bodies) {
    const { uniforms } = this, own = { uLamp: uniforms.uLamp, uAim: uniforms.uAim, uFeet: this.feet = { value: new THREE.Vector4() } };
    const ground = outdoorMaterial({
      header: `${lightGLSL} uniform vec4 uFeet;`, uniforms: own,
      surface: /* glsl */ `
        // Drawn out along the line, as a camera next to it sees them at this speed.
        vec3 q = vec3((vP.x + uGround) * .3, vP.yz);
        float steep = smoothstep(.88, .6, n.y), d = fbm(q * vec3(.7, .8, .8)), fine = dist < 60. ? vnoise(q * vec3(3., 6., 6.)) : .5;
        n = bump(n, q * vec3(.8, 1.1, 1.1), mix(.4, 1.5, steep));
        // Stones and ruts become streaks.
        float streaks = dist < 40. ? mix(1., .45 + .7 * vnoise(q * vec3(1.5, 15., 15.)) + .4 * vnoise(q * vec3(2.6, 38., 38.) + 5.), exp(-dist * .05)) : 1.;
        base *= .55 * (.4 + d * 1.1) * (.65 + .7 * fine) * streaks; ao = .45 + .55 * d;
        if (vP.y < -14.2) { gloss = .5; base *= .6; }
        // His own shadow on the light that comes from above.
        ao *= 1. - uFeet.w * exp(-dot((vP.xz - uFeet.xz) * vec2(1.1, 2.6), (vP.xz - uFeet.xz) * vec2(1.1, 2.6)));
        glow = base * (windows(vP, n, .1) + beam(vP, n));`,
    });
    this.land = new THREE.Group();
    this.land.add(...parts.map((shape) => new THREE.Mesh(unpack(shape), ground)));
    this.rider = new Rider(bodies, (options) => lit(options, uniforms), uniforms);
    this.#glow();
    this.#dust();
    this.group.add(this.land, this.rider.group, this.puffs);
    this.group.traverse((o) => { o.renderOrder = o.material?.transparent ? 4 : 1; });
    this.rider.group.traverse((o) => { o.frustumCulled = false; });
  }

  /** The lamp and its beam in the damp air. */
  #glow() {
    const { uniforms } = this, reach = 11, wide = 1.7;
    const cone = new THREE.ConeGeometry(wide, reach, 40, 12, true).rotateZ(Math.PI / 2).translate(reach / 2, 0, 0);
    const options = { uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
    this.cone = new THREE.Mesh(cone, new THREE.ShaderMaterial({
      vertexShader: 'varying vec3 vL, vP, vN; void main() { vL = position; vN = mat3(modelMatrix) * normal; vec4 w = modelMatrix * vec4(position, 1.); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: /* glsl */ `
        varying vec3 vL, vP, vN; uniform float uGain, uClock;
        ${noiseGLSL}
        void main() {
          // Only products: with pow and exp here, some graphics returned pixels that weren't numbers.
          float u = clamp(vL.x / ${reach.toFixed(1)}, 0., 1.), k = clamp(abs(dot(vN, normalize(cameraPosition - vP))), 0., 1.), rest = 1. - u;
          float mist = .5 + vnoise(vec3(vP.x * .35 + uClock * 26., vP.yz * 1.3));
          gl_FragColor = vec4(vec3(1., .95, .86) * (k * k * k * mist * .07 * rest * rest * rest * rest * rest * min(u * 30., 1.) * uGain), 1.);
        }`,
      side: THREE.DoubleSide, ...options,
    }));
    const spot = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3));
    this.pixels = { value: 1000 };
    this.flare = new THREE.Points(spot, new THREE.ShaderMaterial({
      vertexShader: 'uniform float uPixels; uniform vec3 uAim; varying float vK; void main() { vec4 w = modelMatrix * vec4(position, 1.); vec3 e = cameraPosition - w.xyz; float l = length(e); vK = .06 + .94 * smoothstep(.1, .95, dot(e / l, uAim)); w.xyz += e / l * min(.35, l * .2); gl_Position = projectionMatrix * viewMatrix * w; gl_PointSize = (.5 + 1.6 * vK) * uPixels / gl_Position.w; }',
      fragmentShader: 'varying float vK; uniform float uGain, uDazzle; void main() { float r = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(vec3(1., .94, .84) * (exp(-r * r * 220.) * 16. * uDazzle + exp(-r * 9.) * 1.1 * uDazzle + .12 * exp(-r * 3.)) * smoothstep(1., .6, r) * vK * uGain, 1.); }',
      ...options, uniforms: { ...uniforms, uPixels: this.pixels },
    }));
    this.cone.position.copy(LAMP); this.flare.position.copy(LAMP);
    this.cone.rotation.z = -0.07;
    this.rider.sprung.add(this.cone, this.flare);
  }

  #dust() {
    const count = 90, geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    geometry.setAttribute('look', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    this.puffs = new THREE.Points(geometry, new THREE.ShaderMaterial({
      vertexShader: 'attribute vec3 look; varying vec3 vK, vP; uniform float uPixels; void main() { vK = look; vec4 w = modelMatrix * vec4(position, 1.); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; gl_PointSize = min(look.x * uPixels / gl_Position.w, 400.); }',
      fragmentShader: /* glsl */ `
        varying vec3 vK, vP;
        ${noiseGLSL}
        ${skyGLSL}
        ${lightGLSL}
        void main() {
          vec2 p = gl_PointCoord - .5; float r = length(p) * 2., n = fbm(vec3(p * 3.4 + vK.z * 40., vK.z * 9.));
          float a = smoothstep(1., .1, r + (n - .5) * 1.1) * vK.y;
          gl_FragColor = vec4(vec3(.42, .33, .25) * (windows(vP, vec3(0., 0., -sign(vP.z)), .4) * .7 + vec3(.03, .09, .08) * uAurora * uGain) * (.5 + n), a);
        }`,
      uniforms: { ...this.uniforms, uPixels: this.pixels }, transparent: true, depthWrite: false,
    }));
    this.puffs.frustumCulled = false;
  }

  /**
   * `travel` is how far the train has come; `shift` moves the rider along it, for whoever looks out in another direction, and
   * `dazzle` is how bright his lamp looks. `pixels` is the size of one meter that is one meter away.
   */
  update(travel, clock, { shift, dazzle }, pixels) {
    const place = ((travel % PERIOD) + PERIOD) % PERIOD;
    this.group.visible = place > span[0] && place < span[1];
    if (!this.group.visible) return;
    const { rider, uniforms, feet } = this, x = place + lead(place) + shift, at = ride(x), body = rider.group;
    this.pixels.value = pixels;
    uniforms.uDazzle.value = dazzle;
    this.land.position.x = -place;
    const idle = Math.sin(clock * 1.7) * 0.02;
    body.position.set(x - place, at.y, at.z);
    body.rotation.set(at.lean + idle, at.turn, at.pitch);
    // The wheels turn as fast as they would in the game, or they would seem to stand still.
    rider.move({ clock, flying: at.flying, press: at.press, lean: at.lean, way: clock * 12.5 });
    body.updateMatrixWorld(true);
    this.flare.getWorldPosition(uniforms.uLamp.value);
    uniforms.uAim.value.set(1, 0, 0).transformDirection(this.cone.matrixWorld);
    feet.value.set(x - place, at.y, at.z, 0.75 * (1 - at.flying));
    this.#blow(clock, x, place);
  }

  /** Every puff stays where the rear wheel left it, a little further back each time. */
  #blow(clock, x, place) {
    const { position, look } = this.puffs.geometry.attributes, count = position.count, life = 0.42, some = (k) => { const v = Math.sin(k * 91.7) * 43758.5453; return v - Math.floor(v); };
    for (let i = 0; i < count; i++) {
      const turn = clock / life + i / count, k = i + Math.floor(turn) * 131, age = (turn % 1) * life, from = x - 0.7 - age * SPEED * 0.5, at = ride(from), a = some(k), b = some(k + 0.37), c = some(k + 0.71), out = 1 - Math.exp(-age * 9);
      position.setXYZ(i, from - place, at.y + 0.08 + out * (0.15 + b * 0.7), at.z + (c - 0.5) * (0.2 + out * 1.5));
      look.setXYZ(i, 0.2 + out * (0.7 + a * 0.9), at.flying > 0.02 ? 0 : (0.1 + 0.5 * Math.exp(-at.since / 45)) * Math.min(1, age * 40) * (1 - age / life) ** 1.4 * (0.4 + b * 0.6), a);
    }
    position.needsUpdate = look.needsUpdate = true;
  }
}
