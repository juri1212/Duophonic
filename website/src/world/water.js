import * as THREE from 'three';
import { WATER } from './sizes.js';
import { auroraGLSL, noiseGLSL, skyGLSL, skyUniforms } from './sky.js';

/** Drifting waves, from long to short: wave vector, then phase (set for every frame) and length. */
const waves = Array.from({ length: 17 }, (_, i) => {
  const length = 34 * 0.74 ** i, angle = 0.6 + i * 2.399, k = (Math.PI * 2) / length;
  return new THREE.Vector4(Math.cos(angle) * k, Math.sin(angle) * k, 0, length);
});

/** The sea, with a planar reflection of the train, the viaduct and the islands. */
export class Water {
  constructor() {
    this.target = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType });
    this.camera = new THREE.PerspectiveCamera();
    this.matrix = new THREE.Matrix4();
    this.uniforms = {
      ...skyUniforms,
      tMirror: { value: this.target.texture }, uMirror: { value: this.matrix }, uUse: { value: 1 }, uGround: { value: 0 },
      uWaves: { value: waves },
    };
    const material = new THREE.ShaderMaterial({
      vertexShader: /* glsl */ `
        uniform mat4 uMirror; varying vec4 vM; varying vec3 vP; flat varying vec3 vUp;
        ${skyGLSL}
        void main() {
          // The same for all of the water, so it is only looked up here.
          vUp = skyColor(vec3(0., 1., .01), 7.);
          vec4 w = modelMatrix * vec4(position, 1.); vP = w.xyz; vM = uMirror * w; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: /* glsl */ `
        varying vec4 vM; varying vec3 vP; flat varying vec3 vUp;
        uniform sampler2D tMirror; uniform float uUse, uGround; uniform vec4 uWaves[17];
        ${noiseGLSL}
        ${skyGLSL}
        ${auroraGLSL}
        // Sum of the waves with their exact slopes; the smallest ones fade out before they alias.
        vec2 waves(vec2 p, float dist) {
          vec2 s = vec2(0.); float amp = .045 / 6.2831853;
          for (int i = 0; i < 17; i++) {
            vec4 wave = uWaves[i];
            // All that follow are shorter still.
            if (dist > wave.w * 90.) break;
            float fade = 1. - smoothstep(wave.w * 22., wave.w * 90., dist);
            float ph = dot(p, wave.xy) + wave.z, w = exp(sin(ph) - 1.) * wave.w;
            s += wave.xy * (w * cos(ph) * amp * fade);
            p += wave.xy * (w * wave.w * .0031831);
            amp *= .985;
          }
          return s;
        }
        void main() {
          vec3 toEye = cameraPosition - vP; float dist = length(toEye); vec3 v = toEye / dist;
          vec2 g = vec2(vP.x + uGround, vP.z);
          float gust = .55 + .75 * smoothstep(.3, .7, vnoise(vec3(g * .011, uClock * .03)));
          vec2 s = waves(g, dist) * gust;
          vec3 n = normalize(vec3(-s.x, 1., -s.y));
          // Unresolved waves tilt the far water towards the viewer and blur what it mirrors.
          float rough = smoothstep(40., 900., dist);
          vec3 r = reflect(-v, n); r.y = abs(r.y) + rough * .055; r = normalize(r);
          vec3 sky = skyColor(r, 1. + rough * 3.);
          // A few layers are enough for what the waves tear apart.
          if (uAurora > .01) sky += aurora(r, .5, 4);
          vec4 m = texture2D(tMirror, vM.xy / vM.w + vec2(s.x * .35, abs(s.y) * .9 + s.y * .3) * clamp(14. / dist, .05, .8));
          vec3 mirror = mix(sky, m.rgb, m.a * uUse);
          float fres = .02 + .98 * pow(1. - clamp(dot(n, v), 0., 1.), 5.);
          fres = mix(fres, min(fres, .55), rough * .5);
          vec3 body = vUp * vec3(.03, .1, .12) + uSunCol * vec3(.002, .02, .02) * (.5 + s.x * 4.);
          vec3 c = mix(body, mirror, fres);
          float sp = max(dot(normalize(reflect(-v, normalize(vec3(-s.x * 1.3, 1., -s.y * 1.3)))), uSunDir), 0.);
          c += uSunCol * (pow(sp, mix(900., 160., rough)) * mix(7., 1.1, rough) + pow(sp, 40.) * .1);
          c += vec3(.01, .2, .17) * uAurora * uGain * (.1 + clamp(s.x * 3. + s.y * 2., 0., 1.) * .9) * exp(-dist * .004);
          float haze = 1. - exp(-dist * dist * 9e-8 - dist * 1.1e-4);
          c = mix(c, hazeColor(-v), haze);
          gl_FragColor = vec4(c, 1.);
        }`,
      uniforms: this.uniforms,
    });
    const geometry = new THREE.CircleGeometry(6000, 64).rotateX(-Math.PI / 2);
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.position.y = WATER;
    this.mesh.renderOrder = -5;
  }

  update(clock) {
    waves.forEach((wave, i) => { wave.z = (clock * Math.sqrt((9.8 * Math.PI * 2) / wave.w) * 0.8 + i * 1.7) % (Math.PI * 2); });
  }

  resize(width, height) { this.target.setSize(Math.max(8, Math.round(width)), Math.max(8, Math.round(height))); }

  /** Renders the mirrored view. The mirror's alpha marks where something other than sky reflects. */
  reflect(renderer, scene, camera, hidden) {
    const up = camera.position.y - WATER;
    const cam = this.camera;
    const eye = camera.getWorldPosition(new THREE.Vector3());
    const look = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).add(eye);
    const top = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
    const flip = (p) => { p.y = 2 * WATER - p.y; return p; };
    cam.position.copy(flip(eye.clone()));
    cam.up.set(top.x, -top.y, top.z);
    cam.lookAt(flip(look));
    cam.projectionMatrix.copy(camera.projectionMatrix);
    // The mirrored view is the wrong way round, so a picture that is moved sideways moves the other way in it.
    cam.projectionMatrix.elements[8] *= -1;
    cam.near = camera.near; cam.far = camera.far;
    cam.updateMatrixWorld();
    cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
    this.matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
    const visible = hidden.map((o) => o.visible);
    hidden.forEach((o) => { o.visible = false; });
    renderer.setRenderTarget(this.target);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    if (up > 0) renderer.render(scene, cam);
    renderer.setRenderTarget(null);
    hidden.forEach((o, i) => { o.visible = visible[i]; });
  }
}
