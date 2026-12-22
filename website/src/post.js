import * as THREE from 'three';

const vertexShader = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';

/**
 * The blur looks at 270 points of a disc, but every pixel only at 30 of them. Three by three pixels have all of them
 * together, and evening out that many neighbors afterwards gives the full disc. Here are the directions and the shares of
 * the disc's area up to there for the first of the nine pixels.
 */
const TURN = 2.399963;
const DISC = Array.from({ length: 30 }, (_, i) => new THREE.Vector3(Math.cos(i * 9 * TURN), Math.sin(i * 9 * TURN), i / 30));

/** Colors without alpha fit into half the memory of half floats, if the graphics can draw into that. */
function lightFormat(renderer) {
  const gl = renderer.getContext();
  if (!gl.getExtension('EXT_color_buffer_float')) return { type: THREE.HalfFloatType };
  const buffer = gl.createRenderbuffer(), frame = gl.createFramebuffer();
  gl.bindRenderbuffer(gl.RENDERBUFFER, buffer);
  gl.renderbufferStorageMultisample(gl.RENDERBUFFER, 4, gl.R11F_G11F_B10F, 4, 4);
  gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, buffer);
  const works = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE && gl.getError() === gl.NO_ERROR;
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.bindRenderbuffer(gl.RENDERBUFFER, null);
  gl.deleteFramebuffer(frame); gl.deleteRenderbuffer(buffer);
  renderer.resetState();
  return works ? { format: THREE.RGBFormat, type: THREE.UnsignedInt101111Type } : { type: THREE.HalfFloatType };
}

/**
 * Lens and film: contact shadows, depth of field, bloom, tone curve and grading. The scene is drawn at the size given to
 * `resize`; the last step runs at the size of the output and sharpens if that is larger.
 */
export class Post {
  constructor(renderer) {
    this.renderer = renderer;
    const triangle = new THREE.BufferGeometry();
    triangle.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    triangle.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    this.quad = new THREE.Mesh(triangle);
    this.quad.frustumCulled = false;
    this.scene = new THREE.Scene();
    this.scene.add(this.quad);
    this.camera = new THREE.Camera();
    const light = lightFormat(renderer), plain = { depthBuffer: false }, target = (options) => new THREE.WebGLRenderTarget(4, 4, options);
    const exact = { ...plain, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter };
    this.main = target({ ...light, samples: 4, depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType) });
    // Half the size: distances, contact shadows, what gets blurred, and the blur.
    this.near = target({ ...exact, type: THREE.HalfFloatType, format: THREE.RedFormat });
    this.ao = target({ ...exact, type: THREE.HalfFloatType, format: THREE.RGFormat });
    this.aoBlur = target({ ...plain, format: THREE.RedFormat });
    this.soft = target({ ...plain, type: THREE.HalfFloatType });
    this.wide = target({ ...plain, type: THREE.HalfFloatType });
    this.blur = target({ ...exact, type: THREE.HalfFloatType });
    this.fill = target({ ...exact, type: THREE.HalfFloatType });
    this.lens = target({ ...plain, ...light });
    this.levels = Array.from({ length: 6 }, () => target({ ...plain, ...light }));
    this.ups = Array.from({ length: 5 }, () => target({ ...plain, ...light }));

    const pass = (fragmentShader, uniforms) => new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms, depthTest: false, depthWrite: false });
    const depth = { tDepth: { value: this.main.depthTexture }, uNear: { value: 0.05 }, uFar: { value: 9000 } };
    const readDepth = 'uniform sampler2D tDepth; uniform float uNear, uFar; float eyeZ(vec2 uv) { float z = texture2D(tDepth, uv).x; return uNear * uFar / (uFar - z * (uFar - uNear)); }';
    // How blurred something at a distance is, as a share of the largest blur; negative in front of the focus.
    const lens = { uFocus: { value: 2 }, uAperture: { value: 0 }, uMax: { value: 0.016 }, uAOAmount: { value: 1 } };
    const readLens = 'uniform float uFocus, uAperture, uMax, uAOAmount; float coc(float z) { return clamp(uAperture * (z - uFocus) / (z * uMax), -1., 1.); }';
    // How much two pixels have to do with each other: all if both are blurred, little if one is sharp and the other isn't.
    const alike = 'float alike(float a, float b, float k) { return exp(-abs(a - b) * k * (1. - smoothstep(.02, .18, min(abs(a), abs(b))))); }';
    // One pixel that isn't a number, as from 0 / 0, would grow into a black box as soon as something blurs it. Looks at the
    // bits, since graphics drivers may skip comparisons that only make a difference for such pixels.
    const valid = 'vec3 valid(vec3 c) { return any(equal(floatBitsToUint(c) & 0x7f800000u, uvec3(0x7f800000u))) ? vec3(0.) : c; }';
    const texel = { value: new THREE.Vector2() }, half = { value: new THREE.Vector2() };
    this.texel = texel.value; this.half = half.value;

    this.nearPass = pass(`varying vec2 vUv; ${readDepth} void main() { gl_FragColor = vec4(eyeZ(vUv), 0., 0., 1.); }`, depth);

    this.aoPass = pass(/* glsl */ `
      varying vec2 vUv; uniform sampler2D tNear; uniform vec2 uProj; uniform float uRadius; ${readDepth}
      vec3 at(vec2 uv, float z) { return vec3((uv * 2. - 1.) * uProj * z, -z); }
      void main() {
        vec3 p = at(vUv, eyeZ(vUv)), n = normalize(cross(dFdx(p), dFdy(p)));
        if (-p.z > 14.) { gl_FragColor = vec4(1., -p.z, 0., 1.); return; }
        float a = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) * 6.2831853, o = 0.;
        float r = uRadius / -p.z;
        for (int i = 0; i < 14; i++) {
          float f = (float(i) + .5) / 14.; float t = a + float(i) * 2.399963;
          vec2 uv = vUv + vec2(cos(t), sin(t)) * sqrt(f) * r / uProj * .5;
          vec3 q = at(uv, textureLod(tNear, uv, 0.).r) - p; float l = length(q);
          o += max(0., dot(n, q / max(l, 1e-4)) - .12) * smoothstep(uRadius * 1.6, uRadius * .2, l);
        }
        gl_FragColor = vec4(clamp(1. - o / 14. * 2.6, 0., 1.), -p.z, 0., 1.);
      }`, { ...depth, tNear: { value: this.near.texture }, uProj: { value: new THREE.Vector2() }, uRadius: { value: 0.22 } });

    this.aoBlurPass = pass(/* glsl */ `
      varying vec2 vUv; uniform sampler2D tAO; uniform vec2 uHalf;
      void main() {
        float z = texture2D(tAO, vUv).g, s = 0., w = 0., sharp = 12. / max(z * .2, .1);
        for (int x = -2; x <= 2; x++) for (int y = -2; y <= 2; y++) {
          vec2 t = textureLod(tAO, vUv + vec2(x, y) * uHalf, 0.).rg; float k = exp(-abs(t.g - z) * sharp);
          s += t.r * k; w += k;
        }
        gl_FragColor = vec4(s / w, 0., 0., 1.);
      }`, { tAO: { value: this.ao.texture }, uHalf: half });

    // Four pixels become one. Those at a different distance than the first count less, so that edges stay edges.
    this.softPass = pass(/* glsl */ `
      varying vec2 vUv; uniform sampler2D tColor, tAO; uniform vec2 uTexel; ${readDepth} ${readLens} ${valid}
      void main() {
        vec3 s = vec3(0.); float w = 0., c = 0.;
        for (int i = 0; i < 4; i++) {
          vec2 uv = vUv + (vec2(i & 1, i >> 1) - .5) * uTexel; float own = coc(eyeZ(uv));
          if (i == 0) c = own;
          float k = exp(-abs(own - c) * 12.);
          s += min(valid(texture2D(tColor, uv).rgb), vec3(24.)) * k; w += k;
        }
        gl_FragColor = vec4(s / w * mix(1., texture2D(tAO, vUv).r, uAOAmount), c);
      }`, { ...depth, ...lens, tColor: { value: this.main.texture }, tAO: { value: this.aoBlur.texture }, uTexel: texel });

    // On large pictures there is some room between the points that the blur looks at. Here nothing gets lost in between.
    this.widePass = pass(/* glsl */ `
      varying vec2 vUv; uniform sampler2D tSoft; uniform vec2 uHalf;
      void main() {
        vec4 s = vec4(0.); float w = 0., c = 0.;
        for (int i = 0; i < 4; i++) {
          vec4 one = textureLod(tSoft, vUv + (vec2(i & 1, i >> 1) - .5) * uHalf, 0.);
          if (i == 0) c = one.a;
          float k = exp(-abs(one.a - c) * 12.);
          s += one * k; w += k;
        }
        gl_FragColor = s / w;
      }`, { tSoft: { value: this.soft.texture }, uHalf: half });

    // The sum of what reaches a pixel from around it, and its share next to the pixel's own color.
    this.blurPass = pass(/* glsl */ `
      varying vec2 vUv; uniform sampler2D tSoft, tFrom; uniform float uMax, uAspect; uniform vec3 uDisc[30];
      void main() {
        float c = texture2D(tSoft, vUv).a, w = 0.; vec3 sum = vec3(0.);
        ivec2 q = ivec2(gl_FragCoord.xy) % 3; float n = float(q.x + q.y * 3), a = n * ${TURN};
        mat2 turn = mat2(cos(a), sin(a), -sin(a), cos(a));
        for (int i = 0; i < 30; i++) {
          vec3 d = uDisc[i]; float far = sqrt(d.z + (n + .5) / 270.);
          vec4 s = textureLod(tFrom, vUv + turn * d.xy * far * vec2(uMax, uMax * uAspect), 0.);
          // A sample reaches this pixel if its own blur disc is large enough; blurred background can't bleed over sharp foreground.
          float reach = s.a > c ? min(abs(s.a), abs(c) * 1.6) : abs(s.a);
          float k = smoothstep(far - .08, far + .04, reach) * (1. + min(dot(s.rgb, vec3(.3)), 6.) * .5);
          sum += s.rgb * k; w += k;
        }
        gl_FragColor = vec4(sum, w) / (1. + w);
      }`, { tSoft: { value: this.soft.texture }, tFrom: { value: null }, uMax: lens.uMax, uAspect: { value: 1.6 }, uDisc: { value: DISC } });

    // Puts the nine parts of the disc together where the picture is out of focus.
    this.fillPass = pass(/* glsl */ `
      varying vec2 vUv; uniform sampler2D tBlur, tSoft; uniform vec2 uHalf; ${alike}
      void main() {
        vec4 s = texture2D(tBlur, vUv); float w = 1., c = texture2D(tSoft, vUv).a, soft = smoothstep(.02, .25, s.a);
        if (soft > 0.) for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) {
          if (x == 0 && y == 0) continue;
          vec2 uv = vUv + vec2(x, y) * uHalf; float k = soft * alike(textureLod(tSoft, uv, 0.).a, c, 6.);
          s += textureLod(tBlur, uv, 0.) * k; w += k;
        }
        gl_FragColor = s / w;
      }`, { tBlur: { value: this.blur.texture }, tSoft: { value: this.soft.texture }, uHalf: half });

    // Back at full size: every pixel takes the blur from those of its four neighbors that are as far away as itself.
    this.lensPass = pass(/* glsl */ `
      varying vec2 vUv; uniform sampler2D tColor, tAO, tFill, tSoft; uniform vec2 uHalf; ${readDepth} ${readLens} ${alike} ${valid}
      void main() {
        vec3 s = min(valid(texture2D(tColor, vUv).rgb), vec3(24.)) * mix(1., texture2D(tAO, vUv).r, uAOAmount);
        if (uAperture > 0.) {
          float c = coc(eyeZ(vUv)), w = 0.; vec4 blur = vec4(0.); vec3 soft = vec3(0.);
          vec2 p = vUv / uHalf - .5, b = floor(p), f = p - b;
          for (int i = 0; i < 4; i++) {
            vec2 o = vec2(i & 1, i >> 1), uv = (b + o + .5) * uHalf, m = mix(1. - f, f, o);
            vec4 near = textureLod(tSoft, uv, 0.); float k = m.x * m.y * (alike(near.a, c, 9.) + .001);
            blur += textureLod(tFill, uv, 0.) * k; soft += near.rgb * k; w += k;
          }
          // The further out of focus, the less a pixel's own color counts: first its detail goes, then all of it.
          blur /= w;
          // Never nothing at all: where only sharp things surround a blurred pixel, as in a gap between hairs, there is no blur.
          float own = max((1. - blur.a) * (1. - smoothstep(.3, .6, abs(c))), .001);
          s = (mix(s, soft / w, smoothstep(.06, .24, abs(c))) * own + blur.rgb) / (own + blur.a);
        }
        gl_FragColor = vec4(s, 1.);
      }`, { ...depth, ...lens, tColor: { value: this.main.texture }, tAO: { value: this.aoBlur.texture }, tFill: { value: this.fill.texture }, tSoft: { value: this.soft.texture }, uHalf: half });

    this.downPass = pass(/* glsl */ `
      varying vec2 vUv; uniform sampler2D tColor; uniform vec2 uTexel; uniform float uFirst; ${valid}
      vec3 t(vec2 o) { vec3 c = texture2D(tColor, vUv + o * uTexel).rgb; if (uFirst > .5) { c = valid(c); float b = max(max(c.r, c.g), c.b); c *= smoothstep(.55, 1.9, b); c = min(c, vec3(14.)); c /= 1. + b * .06; } return c; }
      void main() { gl_FragColor = vec4((t(vec2(0.)) * 4. + t(vec2(-1., -1.)) + t(vec2(1., -1.)) + t(vec2(-1., 1.)) + t(vec2(1., 1.))) / 8., 1.); }`,
    { tColor: { value: null }, uTexel: { value: new THREE.Vector2() }, uFirst: { value: 0 } });

    // Four filtered reads add up to a tent over nine pixels.
    this.upPass = pass(/* glsl */ `
      varying vec2 vUv; uniform sampler2D tColor, tBase; uniform vec2 uTexel; uniform float uMix;
      vec3 t(float x, float y) { return texture2D(tColor, vUv + vec2(x, y) * uTexel).rgb; }
      void main() {
        vec3 c = t(-.6, -.6) + t(.6, -.6) + t(-.6, .6) + t(.6, .6);
        gl_FragColor = vec4(texture2D(tBase, vUv).rgb + c / 4. * uMix, 1.);
      }`, { tColor: { value: null }, tBase: { value: null }, uTexel: { value: new THREE.Vector2() }, uMix: { value: 0.9 } });

    this.finalPass = pass(/* glsl */ `
      varying vec2 vUv; uniform sampler2D tColor, tBloom; uniform vec2 uTexel;
      uniform float uBloom, uExposure, uTime, uGrain, uVignette, uShift, uSaturation, uAspect, uSharpen; uniform vec3 uLift, uGain; uniform vec4 uFade;
      vec3 aces(vec3 x) {
        x = mat3(.59719, .076, .0284, .35458, .90834, .13383, .04823, .01566, .83777) * x;
        vec3 a = x * (x + .0245786) - .000090537, b = x * (.983729 * x + .4329510) + .238081;
        return clamp(mat3(1.60475, -.10208, -.00327, -.53108, 1.10813, -.07276, -.07367, -.00605, 1.07602) * (a / b), 0., 1.);
      }
      void main() {
        vec2 d = vUv - .5; float r2 = dot(d * vec2(uAspect, 1.), d * vec2(uAspect, 1.));
        vec2 o = d * r2 * uShift;
        vec3 c = vec3(texture2D(tColor, vUv + o).r, texture2D(tColor, vUv).g, texture2D(tColor, vUv - o).b);
        if (uSharpen > 0.) {
          // The picture is enlarged: bring back the contrast between neighbors, but never beyond what they have.
          vec3 n = texture2D(tColor, vUv + vec2(0., uTexel.y)).rgb, s = texture2D(tColor, vUv - vec2(0., uTexel.y)).rgb;
          vec3 e = texture2D(tColor, vUv + vec2(uTexel.x, 0.)).rgb, w = texture2D(tColor, vUv - vec2(uTexel.x, 0.)).rgb;
          c = clamp(c + (c * 4. - n - s - e - w) * uSharpen, min(c, min(min(n, s), min(e, w))), max(c, max(max(n, s), max(e, w))));
        }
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
      tColor: { value: null }, tBloom: { value: this.ups[0].texture }, uTexel: texel, uBloom: { value: 0.5 }, uExposure: { value: 1 }, uTime: { value: 0 },
      uGrain: { value: 0.035 }, uVignette: { value: 0.6 }, uShift: { value: 0.0035 }, uSaturation: { value: 1.06 }, uAspect: { value: 1.6 }, uSharpen: { value: 0 },
      uLift: { value: new THREE.Vector3(0.004, 0.012, 0.02) }, uGain: { value: new THREE.Vector3(1.02, 1, 0.97) }, uFade: { value: new THREE.Vector4(0, 0, 0, 0) },
    });
  }

  /** The passes that shots without the coach use, and those that only it needs. */
  get outside() { return [this.downPass, this.upPass, this.finalPass]; }
  get inside() { return [this.nearPass, this.aoPass, this.aoBlurPass, this.softPass, this.widePass, this.blurPass, this.fillPass, this.lensPass]; }

  /** `enlarge`: how many pixels of the output there are for one of the scene, along one side. */
  resize(width, height, enlarge = 1) {
    this.finalPass.uniforms.uSharpen.value = Math.min(0.22, Math.max(0, enlarge - 1.05) * 0.4);
    if (this.width === width && this.height === height) return;
    this.width = width; this.height = height;
    this.texel.set(1 / width, 1 / height);
    const hw = Math.max(2, width >> 1), hh = Math.max(2, height >> 1);
    this.half.set(1 / hw, 1 / hh);
    this.main.setSize(width, height);
    this.lens.setSize(width, height);
    for (const t of [this.near, this.ao, this.aoBlur, this.soft, this.blur, this.fill]) t.setSize(hw, hh);
    this.wide.setSize(hw >> 1, hh >> 1);
    for (const list of [this.levels, this.ups]) list.forEach((t, i) => t.setSize(Math.max(2, width >> (i + 1)), Math.max(2, height >> (i + 1))));
  }

  #draw(material, target) {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.scene, this.camera);
  }

  /** Phones draw in tiles and copy them to memory. This tells them that nobody will read the samples or the depth again. */
  #forget() {
    const { renderer, main } = this, gl = renderer.getContext(), frame = renderer.properties.get(main).__webglMultisampledFramebuffer;
    if (!frame) return;
    renderer.state.bindFramebuffer(gl.READ_FRAMEBUFFER, frame);
    gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT]);
    renderer.state.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
  }

  /** `lens`: focus distance, aperture (0 turns the blur off) and how much contact shadow to add. */
  render(scene, camera, { focus = 2, aperture = 0, ao = 1, show = true }) {
    const { renderer, main } = this;
    main.resolveDepthBuffer = ao > 0 || aperture > 0;
    renderer.setRenderTarget(main);
    renderer.setClearColor(0x000000, 1);
    renderer.clear();
    renderer.render(scene, camera);
    this.#forget();
    const aspect = this.width / this.height;
    const l = this.lensPass.uniforms;
    l.uNear.value = camera.near; l.uFar.value = camera.far;
    l.uFocus.value = focus; l.uAperture.value = aperture; l.uAOAmount.value = ao;

    // Outside, everything is in focus and the scene is the picture.
    let picture = main;
    if (ao > 0) {
      const t = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      this.aoPass.uniforms.uProj.value.set(t * aspect, t);
      this.#draw(this.nearPass, this.near);
      this.#draw(this.aoPass, this.ao);
      this.#draw(this.aoBlurPass, this.aoBlur);
    }
    if (aperture > 0) {
      this.blurPass.uniforms.uAspect.value = aspect;
      this.#draw(this.softPass, this.soft);
      const wide = this.width > 1400;
      if (wide) this.#draw(this.widePass, this.wide);
      this.blurPass.uniforms.tFrom.value = (wide ? this.wide : this.soft).texture;
      this.#draw(this.blurPass, this.blur);
      this.#draw(this.fillPass, this.fill);
    }
    if (ao > 0 || aperture > 0) { this.#draw(this.lensPass, this.lens); picture = this.lens; }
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
    if (show) this.#draw(this.finalPass, null);
  }
}
