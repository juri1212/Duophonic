import * as THREE from 'three';
import { loadPicture } from '../picture.js';

/**
 * Random values for `vnoise`. Green repeats red, shifted by the step from one layer of the noise to the next, so that a
 * single filtered read returns both layers. That is what makes noise affordable on phones.
 */
function noiseTexture() {
  const size = 256, data = new Uint8Array(size * size * 2);
  let a = 9;
  for (let i = 0; i < size * size; i++) {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    data[i * 2] = (t ^ (t >>> 14)) >>> 24;
  }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) data[(y * size + x) * 2 + 1] = data[(((y + 17) % size) * size + ((x + 37) % size)) * 2];
  const texture = new THREE.DataTexture(data, size, size, THREE.RGFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** Whoever uses `noiseGLSL` needs these as well. */
export const noiseUniforms = { tNoise: { value: noiseTexture() } };

export const noiseGLSL = /* glsl */ `
uniform sampler2D tNoise;
float hash(vec3 p) { p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vnoise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * f * (f * (f * 6. - 15.) + 10.);
  vec2 n = textureLod(tNoise, (i.xy + i.z * vec2(37., 17.) + f.xy + .5) / 256., 0.).rg;
  return mix(n.x, n.y, f.z);
}
float fbm(vec3 p) { float a = .5, s = 0.; for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = p * 2.03 + 7.1; a *= .5; } return s; }
`;

/** World-space direction towards the sun, low over the water on the passengers' side. */
export const sunDir = new THREE.Vector3(0.8, 0.115, -1).normalize();
const azimuth = Math.atan2(sunDir.z, sunDir.x) / (Math.PI * 2);

/** `uTod` runs from 0 (golden hour) over 1 (dusk) to 2 (night). */
export const skyUniforms = {
  ...noiseUniforms,
  tGolden: { value: null }, tDusk: { value: null }, uTurn: { value: new THREE.Vector2(0.6 - azimuth, 0.672 - azimuth) },
  uTod: { value: 0 }, uSunDir: { value: sunDir }, uSunCol: { value: new THREE.Color() }, uClock: { value: 0 }, uAurora: { value: 0 }, uGain: { value: 1 },
};

export const skyGLSL = /* glsl */ `
uniform sampler2D tGolden, tDusk; uniform vec2 uTurn; uniform float uTod, uClock, uAurora, uGain; uniform vec3 uSunDir, uSunCol;
vec3 hdr(vec3 c, float k) { float l = max(c.r, max(c.g, c.b)); return c * (1. + k * pow(l, 5.)); }
/** Sky radiance; a higher lod gives a blurrier sky for haze, rough reflections and ambient light. */
vec3 skyColor(vec3 d, float lod) {
  float u = atan(d.z, d.x) / 6.2831853, v = asin(clamp(d.y, 0., 1.)) / 1.5707963;
  v = 1. - clamp(v, pow(2., lod) / 2048. + .004, 1.);
  vec3 g = vec3(0.), k = vec3(0.);
  if (uTod < 1.) g = hdr(textureLod(tGolden, vec2(u + uTurn.x, v), lod).rgb, 2.6) * vec3(1.12, .95, .8);
  if (uTod > 0.) k = hdr(textureLod(tDusk, vec2(u + uTurn.y, v), lod).rgb, 1.2) * vec3(.62, .5, .62);
  vec3 c = mix(g, k, clamp(uTod, 0., 1.));
  if (uTod > 1.) {
    float h = max(d.y, 0.);
    vec3 n = mix(vec3(.012, .06, .085), vec3(.004, .009, .028), smoothstep(0., .5, h)) + dot(k, vec3(.33)) * vec3(.05, .085, .13);
    c = mix(c, n, clamp(uTod - 1., 0., 1.));
  }
  return c * uGain;
}
vec3 hazeColor(vec3 v) { return skyColor(normalize(vec3(v.x, .035, v.z)), 4.5); }
`;

/** Northern lights, seen through `steps` layers from bottom to top; `start` between 0 and 1 hides the steps. Needs both of the above. */
export const auroraGLSL = /* glsl */ `
vec3 aurora(vec3 d, float start, int steps) {
  if (d.y < .02) return vec3(0.);
  vec3 s = vec3(0.);
  for (int i = 0; i < steps; i++) {
    float f = (float(i) + start) / float(steps);
    vec2 p = d.xz / (d.y + .12) * (.5 + f * .8);
    float w = vnoise(vec3(p * .55, uClock * .04)) * 3.;
    float c = abs(sin(p.x * .6 - p.y * .42 + w + 1.));
    float band = pow(max(1. - c, 0.), 9.) * (.45 + .55 * vnoise(vec3(p * 7., uClock * .3)));
    s += mix(vec3(.05, .85, .62), vec3(.5, .22, .6), smoothstep(.3, 1., f)) * band * (1. - f * .75);
  }
  return s / float(steps) * 1.7 * smoothstep(.02, .2, d.y) * uAurora * uGain * 1.25;
}
`;

/** The sky of a time of day, 'golden' or 'dusk'. The film begins in the golden hour, so dusk can come later. */
export async function loadSky(base, name) {
  const texture = await loadPicture(`${base}sky/${name}.avif`, { repeat: true });
  skyUniforms[name === 'golden' ? 'tGolden' : 'tDusk'].value = texture;
  return texture;
}

export function createSky() {
  const material = new THREE.ShaderMaterial({
    vertexShader: 'varying vec3 vD; void main() { vD = position; vec4 p = projectionMatrix * viewMatrix * vec4(cameraPosition + position * 100., 1.); gl_Position = p.xyww; }',
    fragmentShader: /* glsl */ `
      varying vec3 vD;
      ${noiseGLSL}
      ${skyGLSL}
      float star(vec3 d, float n, float size) {
        vec3 p = d * n, i = floor(p), f = fract(p) - .5;
        float h = hash(i + .5);
        vec3 o = vec3(hash(i + 3.1), hash(i + 5.7), hash(i + 9.3)) - .5;
        return smoothstep(size, 0., length(f - o * .6)) * step(.88, h) * (.6 + .4 * sin(uClock * (1. + h * 3.) + h * 90.)) * (.3 + h * h);
      }
      ${auroraGLSL}
      void main() {
        vec3 d = normalize(vD);
        vec3 c = skyColor(d, 0.);
        float night = clamp(uTod - .75, 0., 1.);
        if (night > 0.) {
          float s = star(d, 110., .17) + star(d, 210., .2) * .7 + star(d, 60., .1) * 1.6;
          float way = smoothstep(.45, .85, fbm(d * 3.4 + 2.)) * smoothstep(.5, .0, abs(dot(d, normalize(vec3(.55, .6, .6)))));
          c += uGain * (vec3(.85, .92, 1.) * s * 1.1 + vec3(.05, .065, .11) * way) * night * night * smoothstep(.03, .3, d.y);
        }
        c += uSunCol * smoothstep(.9992, .99985, dot(d, uSunDir)) * 2.2 * (1. - smoothstep(0., .8, uTod));
        if (uAurora > .01) c += aurora(d, hash(vec3(gl_FragCoord.xy, 1.)), 24);
        gl_FragColor = vec4(c, 1.);
      }`,
    uniforms: skyUniforms, side: THREE.BackSide, depthWrite: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), material);
  mesh.frustumCulled = false;
  // Last of the solid things, so that only the sky that can be seen is computed.
  mesh.renderOrder = 3;
  return mesh;
}
