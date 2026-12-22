import * as THREE from 'three';

const vertexShader = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';

/** Lens and film: contact shadows, depth of field, bloom, tone curve and grading. */
export class Post {
  constructor(renderer) {
    this.renderer = renderer;
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.quad.frustumCulled = false;
    this.scene = new THREE.Scene();
    this.scene.add(this.quad);
    this.camera = new THREE.Camera();
    const half = { type: THREE.HalfFloatType, depthBuffer: false };
    this.main = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4, depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType) });
    this.ao = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false });
    this.aoBlur = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false });
    this.lens = new THREE.WebGLRenderTarget(4, 4, half);
    this.sharp = new THREE.WebGLRenderTarget(4, 4, half);
    this.levels = Array.from({ length: 6 }, () => new THREE.WebGLRenderTarget(4, 4, half));
    this.ups = Array.from({ length: 5 }, () => new THREE.WebGLRenderTarget(4, 4, half));

    const pass = (fragmentShader, uniforms) => new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms, depthTest: false, depthWrite: false });
    const depth = { tDepth: { value: this.main.depthTexture }, uNear: { value: 0.05 }, uFar: { value: 9000 } };
    const readDepth = 'uniform sampler2D tDepth; uniform float uNear, uFar; float eyeZ(vec2 uv) { float z = texture2D(tDepth, uv).x; return uNear * uFar / (uFar - z * (uFar - uNear)); }';

    this.aoPass = pass(/* glsl */ `
      varying vec2 vUv; uniform vec2 uProj; uniform float uRadius; ${readDepth}
      vec3 at(vec2 uv) { float z = eyeZ(uv); return vec3((uv * 2. - 1.) * uProj * z, -z); }
      void main() {
        vec3 p = at(vUv);
        if (-p.z > 14.) { gl_FragColor = vec4(1.); return; }
        vec3 n = normalize(cross(dFdx(p), dFdy(p)));
        float a = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) * 6.2831853, o = 0.;
        float r = uRadius / -p.z;
        for (int i = 0; i < 14; i++) {
          float f = (float(i) + .5) / 14.; float t = a + float(i) * 2.399963;
          vec2 d = vec2(cos(t), sin(t)) * sqrt(f) * r / uProj * .5;
          vec3 q = at(vUv + d) - p; float l = length(q);
          o += max(0., dot(n, q / max(l, 1e-4)) - .12) * smoothstep(uRadius * 1.6, uRadius * .2, l);
        }
        gl_FragColor = vec4(vec3(clamp(1. - o / 14. * 2.6, 0., 1.)), 1.);
      }`, { ...depth, uProj: { value: new THREE.Vector2() }, uRadius: { value: 0.22 } });

    this.aoBlurPass = pass(/* glsl */ `
      varying vec2 vUv; uniform sampler2D tAO; uniform vec2 uTexel; ${readDepth}
      void main() {
        float z = eyeZ(vUv), s = 0., w = 0.;
        for (int x = -2; x <= 2; x++) for (int y = -2; y <= 2; y++) {
          vec2 uv = vUv + vec2(x, y) * uTexel; float k = exp(-abs(eyeZ(uv) - z) * 12. / max(z * .2, .1));
          s += texture2D(tAO, uv).r * k; w += k;
        }
        gl_FragColor = vec4(vec3(s / w), 1.);
      }`, { ...depth, tAO: { value: this.ao.texture }, uTexel: { value: new THREE.Vector2() } });

    this.lensPass = pass(/* glsl */ `
      varying vec2 vUv; uniform sampler2D tColor, tAO; uniform float uFocus, uAperture, uMax, uAspect, uAOAmount; ${readDepth}
      float coc(float z) { return clamp(uAperture * (z - uFocus) / z, -uMax, uMax); }
      vec3 color(vec2 uv) { return min(texture2D(tColor, uv).rgb, vec3(24.)) * mix(1., texture2D(tAO, uv).r, uAOAmount); }
      void main() {
        float z = eyeZ(vUv), c = coc(z);
        vec3 s = color(vUv);
        if (uAperture < 1e-5) { gl_FragColor = vec4(s, 0.); return; }
        float w = 1.; vec3 sum = s;
        float a = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) * 6.2831853;
        for (int i = 0; i < 30; i++) {
          float f = sqrt((float(i) + .5) / 30.); float t = float(i) * 2.399963 + a * .35;
          vec2 uv = vUv + vec2(cos(t), sin(t) * uAspect) * f * uMax;
          float sz = eyeZ(uv), sc = coc(sz);
          // A sample reaches this pixel if its own blur disc is large enough; blurred background can't bleed over sharp foreground.
          float reach = sz > z ? min(abs(sc), abs(c) * 1.6) : abs(sc);
          float k = smoothstep(f * uMax - uMax * .08, f * uMax + uMax * .04, reach);
          vec3 col = color(uv);
          k *= 1. + min(dot(col, vec3(.3)), 6.) * .5;
          sum += col * k; w += k;
        }
        gl_FragColor = vec4(sum / w, clamp(abs(c) / uMax + (w - 1.) / 41., 0., 1.));
      }`, { ...depth, tColor: { value: this.main.texture }, tAO: { value: this.aoBlur.texture }, uFocus: { value: 2 }, uAperture: { value: 0 }, uMax: { value: 0.016 }, uAspect: { value: 1.6 }, uAOAmount: { value: 1 } });

    // The blur above is noisy by design; this evens it out where the picture is out of focus. Steps of 1.5 texels leave no pixel out.
    this.fillPass = pass(/* glsl */ `
      varying vec2 vUv; uniform sampler2D tColor; uniform vec2 uTexel;
      void main() {
        vec4 c = texture2D(tColor, vUv); vec4 s = vec4(0.); float w = 0.;
        for (int x = -2; x <= 2; x++) for (int y = -2; y <= 2; y++) {
          vec4 t = texture2D(tColor, vUv + vec2(x, y) * uTexel * (.5 + c.a));
          float k = min(1., t.a * 6. + .02); s += t * k; w += k;
        }
        gl_FragColor = vec4(mix(c.rgb, s.rgb / w, smoothstep(.02, .25, c.a)), 1.);
      }`, { tColor: { value: this.lens.texture }, uTexel: { value: new THREE.Vector2() } });

    this.downPass = pass(/* glsl */ `
      varying vec2 vUv; uniform sampler2D tColor; uniform vec2 uTexel; uniform float uFirst;
      vec3 t(vec2 o) { vec3 c = texture2D(tColor, vUv + o * uTexel).rgb; if (uFirst > .5) { float b = max(max(c.r, c.g), c.b); c *= smoothstep(.55, 1.9, b); c = min(c, vec3(14.)); c /= 1. + b * .06; } return c; }
      void main() { gl_FragColor = vec4((t(vec2(0.)) * 4. + t(vec2(-1., -1.)) + t(vec2(1., -1.)) + t(vec2(-1., 1.)) + t(vec2(1., 1.))) / 8., 1.); }`,
    { tColor: { value: null }, uTexel: { value: new THREE.Vector2() }, uFirst: { value: 0 } });

    this.upPass = pass(/* glsl */ `
      varying vec2 vUv; uniform sampler2D tColor, tBase; uniform vec2 uTexel; uniform float uMix;
      vec3 t(float x, float y) { return texture2D(tColor, vUv + vec2(x, y) * uTexel).rgb; }
      void main() {
        vec3 c = (t(-1., 0.) + t(1., 0.) + t(0., -1.) + t(0., 1.)) * 2. + t(-1., -1.) + t(1., -1.) + t(-1., 1.) + t(1., 1.) + t(0., 0.) * 4.;
        gl_FragColor = vec4(texture2D(tBase, vUv).rgb + c / 16. * uMix, 1.);
      }`, { tColor: { value: null }, tBase: { value: null }, uTexel: { value: new THREE.Vector2() }, uMix: { value: 0.9 } });

    this.finalPass = pass(/* glsl */ `
      varying vec2 vUv; uniform sampler2D tColor, tBloom;
      uniform float uBloom, uExposure, uTime, uGrain, uVignette, uShift, uSaturation, uAspect; uniform vec3 uLift, uGain; uniform vec4 uFade;
      vec3 aces(vec3 x) {
        x = mat3(.59719, .076, .0284, .35458, .90834, .13383, .04823, .01566, .83777) * x;
        vec3 a = x * (x + .0245786) - .000090537, b = x * (.983729 * x + .4329510) + .238081;
        return clamp(mat3(1.60475, -.10208, -.00327, -.53108, 1.10813, -.07276, -.07367, -.00605, 1.07602) * (a / b), 0., 1.);
      }
      void main() {
        vec2 d = vUv - .5; float r2 = dot(d * vec2(uAspect, 1.), d * vec2(uAspect, 1.));
        vec2 o = d * r2 * uShift;
        vec3 c = vec3(texture2D(tColor, vUv + o).r, texture2D(tColor, vUv).g, texture2D(tColor, vUv - o).b);
        c += texture2D(tBloom, vUv).rgb * uBloom;
        c *= uExposure * mix(1., smoothstep(1.25, .1, r2), uVignette);
        c = aces(c);
        float l = dot(c, vec3(.2126, .7152, .0722));
        c = mix(vec3(l), c, uSaturation);
        c = c * uGain + uLift * (1. - c) * (1. - l);
        c = mix(c * 12.92, 1.055 * pow(max(c, vec3(0.)), vec3(1. / 2.4)) - .055, step(.0031308, c));
        float g = fract(sin(dot(gl_FragCoord.xy + fract(uTime * 7.13) * 91., vec2(12.9898, 78.233))) * 43758.5453) - .5;
        c += g * uGrain * (1. - l * .7);
        gl_FragColor = vec4(mix(c, uFade.rgb, uFade.a), 1.);
      }`, {
      tColor: { value: this.lens.texture }, tBloom: { value: this.ups[0].texture }, uBloom: { value: 0.5 }, uExposure: { value: 1 }, uTime: { value: 0 },
      uGrain: { value: 0.035 }, uVignette: { value: 0.6 }, uShift: { value: 0.0035 }, uSaturation: { value: 1.06 }, uAspect: { value: 1.6 },
      uLift: { value: new THREE.Vector3(0.004, 0.012, 0.02) }, uGain: { value: new THREE.Vector3(1.02, 1, 0.97) }, uFade: { value: new THREE.Vector4(0, 0, 0, 0) },
    });
  }

  resize(width, height) {
    this.width = width; this.height = height;
    this.main.setSize(width, height);
    this.lens.setSize(width, height);
    this.sharp.setSize(width, height);
    const hw = Math.max(2, width >> 1), hh = Math.max(2, height >> 1);
    this.ao.setSize(hw, hh); this.aoBlur.setSize(hw, hh);
    this.levels.forEach((t, i) => t.setSize(Math.max(2, width >> (i + 1)), Math.max(2, height >> (i + 1))));
    this.ups.forEach((t, i) => t.setSize(Math.max(2, width >> (i + 1)), Math.max(2, height >> (i + 1))));
  }

  #draw(material, target) {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.scene, this.camera);
  }

  /** `lens`: focus distance, aperture (0 turns the blur off) and how much contact shadow to add. */
  render(scene, camera, { focus = 2, aperture = 0, ao = 1, output = null }) {
    const { renderer } = this;
    renderer.setRenderTarget(this.main);
    renderer.setClearColor(0x000000, 1);
    renderer.clear();
    renderer.render(scene, camera);
    for (const p of [this.aoPass, this.aoBlurPass, this.lensPass]) { p.uniforms.uNear.value = camera.near; p.uniforms.uFar.value = camera.far; }
    const aspect = this.width / this.height;
    if (ao > 0) {
      const t = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      this.aoPass.uniforms.uProj.value.set(t * aspect, t);
      this.#draw(this.aoPass, this.ao);
      this.aoBlurPass.uniforms.uTexel.value.set(1 / this.ao.width, 1 / this.ao.height);
      this.#draw(this.aoBlurPass, this.aoBlur);
    }
    const l = this.lensPass.uniforms;
    l.uFocus.value = focus; l.uAperture.value = aperture; l.uAspect.value = aspect; l.uAOAmount.value = ao;
    this.#draw(this.lensPass, this.lens);

    let picture = this.lens;
    if (aperture > 0) {
      this.fillPass.uniforms.uTexel.value.set(1 / this.width, 1 / this.height);
      this.#draw(this.fillPass, this.sharp);
      picture = this.sharp;
    }
    this.finalPass.uniforms.tColor.value = picture.texture;

    let from = picture;
    this.levels.forEach((to, i) => {
      this.downPass.uniforms.tColor.value = from.texture;
      this.downPass.uniforms.uFirst.value = i === 0 ? 1 : 0;
      this.downPass.uniforms.uTexel.value.set(1 / from.width, 1 / from.height);
      this.#draw(this.downPass, to);
      from = to;
    });
    for (let i = 4; i >= 0; i--) {
      this.upPass.uniforms.tColor.value = from.texture;
      this.upPass.uniforms.tBase.value = this.levels[i].texture;
      this.upPass.uniforms.uTexel.value.set(1 / from.width, 1 / from.height);
      this.#draw(this.upPass, this.ups[i]);
      from = this.ups[i];
    }
    this.finalPass.uniforms.uAspect.value = aspect;
    this.#draw(this.finalPass, output);
  }
}
