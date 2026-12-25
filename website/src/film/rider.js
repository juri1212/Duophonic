import * as THREE from 'three';
import { WHEEL } from '../downhill/pose.js';

/** For everything whose surface is described like the rider's. */
export const vertexShader = (attributes = '', vertex = '') => /* glsl */ `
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
  }`;

export const roughGLSL = /* glsl */ `
/** Less detail than fbm, for what is small in the picture. */
float rough(vec3 p) { return .54 * vnoise(p) + .29 * vnoise(p * 2.03 + 7.1) + .17 * vnoise(p * 4.1 + 21.); }
`;

export function picture(width, height, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  draw(canvas.getContext('2d'), width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.premultiplyAlpha = true; texture.anisotropy = 4;
  return texture;
}

/** Number 41 on a downhill bike: the one she steers in the game, and the one who turns up outside the window. Rides towards +x. */
export class Rider {
  /**
   * `shapes` are geometries. `lit` makes a material from a `surface` in GLSL, which sets `base`, `sun`, `ao`, `thin`, `gloss`,
   * `tight` and `metal`; it brings `rough` and `sunAt` along, and the light. `uniforms` get what bends the body.
   */
  constructor(shapes, lit, uniforms) {
    this.uniforms = uniforms;
    const bend = 'p.y -= uCrouch * give; p.x -= uCrouch * give * .45; p.z += uShift * give;', attributes = 'attribute float give;';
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
        base *= .75 + .4 * dust; thin = .12;` }),
      pants: lit({ attributes, vertex: bend, vertexColors: true, surface: `${cloth} base = mix(vec3(.034, .037, .042), vec3(.2, .13, .08), smoothstep(.75, .42, vL.y) * dust * 1.1); base = mix(base, vec3(.02, .16, .155), smoothstep(.93, .96, abs(vI.z)) * step(.5, vL.y));` }),
      black: lit({ attributes, vertex: bend, vertexColors: true, surface: 'float dust = rough(vL * 25.); base = mix(vec3(.025), vec3(.2, .13, .08), step(vL.y, .6) * dust * .9); sun = sunAt(vP); ao = .5 + .5 * n.y * .5 + .25; gloss = .4; tight = 14.;' }),
      helmet: lit({ attributes, vertex: bend, vertexColors: true, surface: /* glsl */ `
        vec3 k = vL - vec3(.235, 1.515, 0.); float up = k.y * .993 - k.x * .12; base = vec3(.7, .69, .66); base = mix(base, vec3(.75, .2, .055), smoothstep(.024, .022, abs(k.z))); base = mix(base, vec3(.02, .22, .215), smoothstep(-.035, -.037, up + k.x * .25));
        float strap = smoothstep(.018, .0165, abs(up + .008)); base = mix(base, vec3(.02), strap); gloss = 1. - strap; tight = 220.; sun = sunAt(vP); ao = .5 + .5 * smoothstep(-.8, .4, n.y);` }),
      peak: lit({ attributes, vertex: bend, vertexColors: true, side: THREE.DoubleSide, surface: 'base = mix(vec3(.02, .22, .215), vec3(.75, .2, .055), smoothstep(.024, .022, abs(vL.z))); gloss = .8; tight = 120.; sun = sunAt(vP);' }),
    };
    const bike = lit({ vertexColors: true, surface: 'float mud = rough(vL * 18.); gloss = vUv.x; metal = vUv.y; tight = 30. + 200. * vUv.x * vUv.x; base = mix(base, vec3(.2, .13, .08), smoothstep(.5, .72, mud) * smoothstep(.85, .3, vL.y) * .75); gloss *= 1. - smoothstep(.5, .72, mud) * .8; sun = sunAt(vP); ao = .6 + .4 * n.y;', side: THREE.DoubleSide });
    const tire = lit({ vertexColors: true, surface: 'gloss = vUv.x; metal = vUv.y; float mud = rough(vL * 30.); base = mix(base, vec3(.22, .145, .09), smoothstep(.3, .36, length(vL.xy)) * smoothstep(.35, .6, mud) * .7); sun = sunAt(vP); ao = .75;', side: THREE.DoubleSide });
    this.group = new THREE.Group();
    this.group.rotation.order = 'YZX';
    this.sprung = new THREE.Group();
    this.sprung.add(new THREE.Mesh(shapes.frame, bike), ...Object.entries(made).map(([name, material]) => new THREE.Mesh(shapes[name], material)));
    this.wheels = [WHEEL.rear, WHEEL.front].map((x) => { const mesh = new THREE.Mesh(shapes.wheel, tire); mesh.position.set(x, WHEEL.radius, 0); return mesh; });
    this.group.add(this.sprung, ...this.wheels);
  }

  /** Bends arms and legs and turns the wheels. `way` is how far the bike has come; returns how much the ground shakes it. */
  move({ clock, flying, press, lean, way }) {
    // Rough ground shakes the wheels more than the rider, who takes the rest with arms and legs.
    const rattle = (1 - flying) * (Math.sin(clock * 47) * 0.5 + Math.sin(clock * 71 + 1) * 0.3 + Math.sin(clock * 29) * 0.4);
    this.sprung.position.y = rattle * 0.006 - Math.max(0, press) * 0.16 + flying * 0.02;
    this.uniforms.uCrouch.value = THREE.MathUtils.clamp(0.035 + press * 0.85 - flying * 0.02, -0.03, 0.16) + rattle * 0.004;
    this.uniforms.uShift.value = -lean * 0.13;
    this.wheels.forEach((wheel, i) => { wheel.rotation.z = -(way / WHEEL.radius) - i; wheel.position.y = WHEEL.radius + rattle * 0.004 * (i ? 1 : -1); });
    return rattle;
  }
}
