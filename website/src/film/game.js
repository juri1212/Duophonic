import * as THREE from 'three';
import { noiseGLSL, noiseUniforms } from '../world/sky.js';
import { Whale } from '../world/whale.js';

const W = 1176, H = 760;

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

/** What she is playing: "Nightwhale", drawn into the notebook's display. */
export class Game {
  constructor(whale) {
    this.target = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 4, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 8 });
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(42, W / H, 0.1, 400);
    this.clock = { value: 0 };
    this.beat = { value: 0 };
    const sky = new THREE.Mesh(new THREE.SphereGeometry(200, 32, 24), new THREE.ShaderMaterial({
      vertexShader: 'varying vec3 vD; void main() { vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: /* glsl */ `
        varying vec3 vD; uniform float uClock;
        ${noiseGLSL}
        void main() {
          vec3 d = normalize(vD);
          vec3 c = mix(vec3(.02, .1, .15), vec3(.006, .012, .05), smoothstep(-.05, .6, d.y));
          vec3 m = normalize(vec3(1., .16, -.36)); float a = dot(d, m);
          c += vec3(.8, .95, 1.) * smoothstep(.9945, .9952, a) * (.8 + .5 * fbm(d * 40.)) + vec3(.1, .22, .28) * pow(max(a, 0.), 24.) + vec3(.03, .08, .1) * pow(max(a, 0.), 5.);
          vec3 p = d * 130., i = floor(p), f = fract(p) - .5; c += step(.93, hash(i)) * smoothstep(.2, 0., length(f)) * smoothstep(.02, .3, d.y) * vec3(.8, .9, 1.);
          // Seas of cloud above and below.
          for (int k = 0; k < 2; k++) {
            float h = k == 0 ? -.16 : .3; float s = d.y * sign(h); if (s < .012) continue;
            vec2 q = d.xz / s * abs(h) * 4.; q.x += uClock * .22;
            float n = fbm(vec3(q, uClock * .03 + float(k) * 9.)), l = n - fbm(vec3(q + vec2(.14, -.08), uClock * .03 + float(k) * 9.));
            float cover = smoothstep(k == 0 ? .3 : .5, k == 0 ? .62 : .82, n) * smoothstep(.012, .09, s);
            c = mix(c, mix(vec3(.012, .035, .07), vec3(.12, .32, .4), clamp(n * .7 + l * 4., 0., 1.)), cover * (k == 0 ? 1. : .55));
          }
          gl_FragColor = vec4(c, 1.);
        }`,
      uniforms: { ...noiseUniforms, uClock: this.clock }, side: THREE.BackSide, depthWrite: false,
    }));
    this.whale = new Whale(whale, { plankton: 500 });
    this.whale.group.scale.setScalar(10);
    this.whale.uniforms.uClock = this.clock;
    this.whale.body.material.uniforms.uClock = this.clock;
    this.whale.points.material.uniforms.uClock = this.clock;
    this.whale.pointScale.value = 950;
    this.whale.uniforms.uAmbient.value.set(0.09, 0.17, 0.22);
    this.scene.add(sky, this.whale.group);

    // Sound rings to swim through.
    this.rings = Array.from({ length: 6 }, (_, i) => {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(3.1, 0.035, 10, 90).rotateY(Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      ring.userData.k = i;
      this.scene.add(ring);
      return ring;
    });

    const canvas = document.createElement('canvas');
    canvas.width = W * 1.5; canvas.height = H * 1.5;
    this.context = canvas.getContext('2d');
    this.context.scale(1.5, 1.5);
    this.hudTexture = new THREE.CanvasTexture(canvas);
    this.hudTexture.colorSpace = THREE.SRGBColorSpace;
    this.hudTexture.anisotropy = 4;
    this.hud = new THREE.Scene();
    this.hud.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ map: this.hudTexture, transparent: true, depthTest: false, depthWrite: false })));
    this.flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.open = false;
    this.draw(false);
  }

  /** The display is at most about as wide as the picture, so it needs no more detail than that. */
  resize(width) {
    const w = Math.min(W, Math.max(480, Math.round(width * 1.2 / 8) * 8));
    this.target.setSize(w, Math.round(w * H / W));
    this.whale.pointScale.value = 950 * w / W;
  }

  /** Menu bar and score; `open` highlights the app's icon while its panel is showing. */
  draw(open) {
    this.open = open;
    const c = this.context;
    c.clearRect(0, 0, W, H);
    const font = (weight, size) => { c.font = `${weight} ${size}px "Figtree Variable", ui-sans-serif, system-ui, sans-serif`; };
    c.fillStyle = 'rgba(6,14,20,.62)'; c.fillRect(0, 0, W, 30);
    c.fillStyle = 'rgba(240,250,252,.95)'; c.textBaseline = 'middle';
    font(700, 14.5); c.fillText('Nightwhale', 20, 16);
    font(500, 14.5); let x = 116;
    for (const item of ['Game', 'View', 'Window', 'Help']) { c.fillText(item, x, 16); x += c.measureText(item).width + 20; }
    c.textAlign = 'right'; c.fillText('Fri 19:42', W - 18, 16); c.textAlign = 'left';
    if (open) { c.fillStyle = 'rgba(255,255,255,.26)'; c.beginPath(); c.roundRect(W - 178, 3, 34, 24, 6); c.fill(); }
    drawMark(c, W - 170, 6, 18, 'rgba(240,250,252,.96)');
    c.strokeStyle = 'rgba(240,250,252,.9)'; c.lineWidth = 1.4; c.beginPath(); c.roundRect(W - 130, 10, 24, 12, 3.5); c.stroke();
    c.fillStyle = 'rgba(240,250,252,.9)'; c.beginPath(); c.roundRect(W - 128, 12, 16, 8, 2); c.fill();

    c.shadowColor = 'rgba(0,20,30,.8)'; c.shadowBlur = 12;
    c.fillStyle = '#eafffb'; font(650, 15); c.letterSpacing = '3px'; c.fillText('CHAPTER 3', 40, H - 78);
    font(700, 30); c.letterSpacing = '0px'; c.fillText('The Sky Below', 40, H - 48);
    c.textAlign = 'right'; font(500, 15); c.fillText('Follow the song', W - 40, H - 78);
    c.strokeStyle = 'rgba(120,255,235,.95)'; c.lineWidth = 3; c.lineCap = 'round';
    for (let i = 0; i < 26; i++) { const h = 4 + 15 * Math.abs(Math.sin(i * 0.9) * Math.cos(i * 0.37 + 1)); c.globalAlpha = i < 17 ? 1 : 0.3; c.beginPath(); c.moveTo(W - 40 - i * 7, H - 46 - h / 2); c.lineTo(W - 40 - i * 7, H - 46 + h / 2); c.stroke(); }
    c.globalAlpha = 1; c.textAlign = 'left'; c.shadowBlur = 0;
    this.hudTexture.needsUpdate = true;
  }

  render(renderer, clock, pulse) {
    this.clock.value = clock;
    const { group, uniforms } = this.whale;
    uniforms.uPulse.value = pulse * 0.5;
    group.position.set(Math.sin(clock * 0.5) * 0.5, Math.sin(clock * 0.37) * 0.6, Math.cos(clock * 0.31) * 0.7);
    group.rotation.set(Math.sin(clock * 0.4) * 0.22, Math.sin(clock * 0.31) * 0.12, Math.sin(clock * 0.45) * 0.1);
    for (const ring of this.rings) {
      const span = 78, x = 52 - ((ring.userData.k * 13 + clock * 10.8) % span);
      ring.position.set(x, Math.sin(ring.userData.k * 2.1) * 1.3, Math.cos(ring.userData.k * 1.7) * 1.5);
      const passed = Math.max(0, -x) / 26;
      ring.scale.setScalar(1 + Math.max(0, 3 - Math.abs(x)) * 0.05);
      const near = Math.exp(-(((x - 2) / 5) ** 2));
      ring.material.color.setRGB(0.12 + near * 1.6, 0.9 + near * 1.1, 0.8 + near).multiplyScalar(0.75 * (1 - passed) * Math.min(1, (52 - x) / 14));
    }
    this.camera.position.set(-9.4, 3.1, 7.6);
    this.camera.lookAt(4.2, 0.1, -0.8);
    const auto = renderer.autoClear;
    renderer.setRenderTarget(this.target);
    renderer.autoClear = true;
    renderer.render(this.scene, this.camera);
    renderer.autoClear = false;
    renderer.render(this.hud, this.flat);
    renderer.autoClear = auto;
    renderer.setRenderTarget(null);
  }
}
