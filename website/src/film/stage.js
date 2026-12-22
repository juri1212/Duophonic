import * as THREE from 'three';
import { loadCharacters } from '../characters.js';
import { Cabin, cabinEnvironments } from '../cabin/cabin.js';
import { earbuds, headphones, laptop, SCREEN } from '../cabin/props.js';
import { CABIN, SEATS } from '../cabin/sizes.js';
import { Post } from '../post.js';
import { unpack } from '../shapes/pack.js';
import { createSky, loadSky, skyUniforms, sunDir } from '../world/sky.js';
import { Land, outdoorUniforms } from '../world/land.js';
import { Track } from '../world/track.js';
import { Train } from '../world/train.js';
import { Water } from '../world/water.js';
import { Whale } from '../world/whale.js';
import { LAPTOP, compose } from './film.js';
import { Game } from './game.js';
import { BEAT } from './time.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const F = CABIN.floor;
const lerp = THREE.MathUtils.lerp;
/** One value per time of day: golden hour, dusk, night. */
const byTime = (tod, values) => {
  const i = Math.min(1, Math.floor(tod)), u = Math.min(1, tod - i);
  return Array.isArray(values[0]) ? values[i].map((v, k) => lerp(v, values[i + 1][k], u)) : lerp(values[i], values[i + 1], u);
};
/** Lets the page breathe between two pieces of work. */
const pause = () => new Promise((resolve) => { setTimeout(resolve); });
/** The same for many small pieces: only once they add up to a good part of a frame. */
const breathe = () => { let from = performance.now(); return async () => { if (performance.now() - from > 6) { await pause(); from = performance.now(); } }; };
const wobble = (t, seed) => Math.sin(t * 1.7 + seed) * 0.5 + Math.sin(t * 2.9 + seed * 2.3) * 0.3 + Math.sin(t * 5.3 + seed * 1.7) * 0.2;

export class Stage {
  #shadows = 0; #clock = 0;

  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(1);
    // Asking for errors waits for every shader, one after the other.
    this.renderer.debug.checkShaderErrors = import.meta.env.DEV;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.info.autoReset = false;
    this.post = new Post(this.renderer);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.05, 9000);
    this.size = [0, 0];
    /** Moves the picture sideways so that text has room next to it; fractions of the picture. */
    this.shift = [0, 0];
    this.pointer = [0, 0];
    /** Share of the picture's height that black bars cover. */
    this.matte = 0;
    // For her display on phones: the `height` it should have at least and the `margin` to its right, in fractions of the
    // picture, and how far the camera got there, from 0 to 1.
    this.near = { height: 0, margin: 0, amount: 0 };
    /** Trees smaller than this many pixels are drawn in their simple version. */
    this.fine = 24;
  }

  /**
   * Loads what the title shows: the world outside. The coach and the two of them follow behind it: `fetched` tells when
   * they are here, `whole` when they can be shown. `shapes` come from shapes/index.js, `onProgress` covers everything, and
   * `between` can fetch something before the two of them, who are large.
   */
  async load(base, shapes, { onProgress = () => {}, between = () => {} } = {}) {
    let done = 0;
    const step = () => onProgress(++done / 9);
    const count = async (promise) => { const result = await promise; step(); return result; };
    const golden = count(loadSky(base, 'golden'));
    // The lettering on the train and on her display is drawn with these.
    const fonts = Promise.all(['Unbounded', 'Figtree'].map((name) => document.fonts.load(`600 20px "${name} Variable"`)));
    const small = Math.min(this.canvas.width, this.canvas.height) < 900;
    this.fetched = golden.then(between).then(() => Promise.all([loadCharacters(base, { small, onProgress: step }), count(loadSky(base, 'dusk'))]));
    this.fetched.catch(() => {});
    const coach = this.#outside(shapes.outside, golden, fonts).then(async () => { step(); await this.#coach(shapes.coach, step); });
    // The coach is put together while the two of them are still on their way.
    this.whole = Promise.all([this.fetched, coach]).then(async ([[{ her, him }]]) => { await this.#board(her, him); step(); });
    this.whole.catch(() => {});
    await Promise.race([this.ready, this.whole]);
  }

  /**
   * All of these light the coach only. They are there from the start, since three.js makes every shader anew when the
   * number of lights changes, also those of the world outside, which has its own light.
   */
  #lights() {
    const color = (r, g, b) => new THREE.Color(r, g, b);
    this.sun = new THREE.DirectionalLight(0xffffff, 1);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.02;
    this.sun.shadow.radius = 3;
    this.sun.shadow.camera.near = 0.1;
    this.sun.shadow.camera.far = 24;
    // Light from the display on her face, and from the whale through the window.
    this.glare = new THREE.SpotLight(color(0.42, 0.9, 1), 1, 4, 1, 0.9, 1.6);
    this.glare.position.set(LAPTOP[0] + 0.28, F + 0.92, SEATS.aisle);
    this.glare.target.position.set(-0.4, F + 1.15, SEATS.aisle - 0.12);
    this.pulse = new THREE.PointLight(color(0.1, 1, 0.92), 0, 6, 1.4);
    this.lamp = new THREE.SpotLight(color(1, 0.72, 0.46), 1, 5, 0.9, 1, 1.4);
    this.lamp.position.set(0.75, F + 2.15, 0.35);
    this.lamp.target.position.set(-0.4, F + 1.1, -0.8);
    this.scene.add(this.sun, this.sun.target, this.glare, this.glare.target, this.pulse, this.lamp, this.lamp.target);
  }

  async #outside(shapes, ...needs) {
    let show;
    this.ready = new Promise((resolve) => { show = resolve; });
    const { scene, post } = this;
    this.#lights();
    this.sky = createSky();
    this.water = new Water();
    const world = await shapes;
    this.land = new Land(world);
    this.track = new Track(world.shapes);
    this.outdoor = new THREE.Group();
    this.outdoor.add(this.sky, this.water.mesh, this.land.group, this.track.group);
    // The coach hides most of the outside, so the outside is drawn after it.
    this.outdoor.traverse((o) => { if (o !== this.sky) o.renderOrder = o === this.water.mesh ? 2 : 1; });
    await Promise.all(needs);
    this.train = new Train();
    scene.add(this.outdoor, this.train.group);
    if (!this.aspect) this.resize(640, 400, 1);
    this.#fit();
    await Promise.all([this.#compile(scene, post.main), this.#compile(post.outside.slice(0, 2), post.main), this.#compile(post.outside.slice(2), null)]);
    this.#rehearse('title', 0);
    await pause();
    show();
  }

  /** Everything in the coach but the two of them. */
  async #coach(shapes, step) {
    const { scene, renderer, post } = this;
    const color = (r, g, b) => new THREE.Color(r, g, b);
    this.environments = await cabinEnvironments(renderer, [
      { sky: color(0.95, 0.85, 0.85), window: color(4.6, 2.8, 1.7), strips: color(7, 5, 3.2), base: color(0.3, 0.24, 0.2) },
      { sky: color(0.5, 0.42, 0.62), window: color(1.7, 0.95, 1.05), strips: color(8, 5.6, 3.5), base: color(0.27, 0.21, 0.19) },
      { sky: color(0.03, 0.09, 0.13), window: color(0.1, 0.5, 0.52), strips: color(8, 5.5, 3.4), base: color(0.2, 0.16, 0.145) },
    ], pause);
    step();

    const made = await shapes, whale = unpack(made.whale);
    this.cabin = new Cabin(made.interior, made.surfaces);
    const indoor = this.indoor = new THREE.Group();
    indoor.add(this.cabin.group);
    await pause();
    this.game = new Game(whale);
    this.laptop = laptop(this.game.target.texture);
    this.laptop.group.position.set(...LAPTOP);
    indoor.add(this.laptop.group);
    this.headphones = headphones(made.headphones);
    await pause();

    // Compiled next to the picture that is already running.
    scene.environment = this.environments[0];
    this.whale = new Whale(whale);
    this.whale.group.traverse((o) => { o.renderOrder = 1; });
    const compiling = [], rest = breathe();
    for (const [what, target, place] of [
      ...[...this.cabin.group.children, this.laptop.group, this.whale.group].map((o) => [o, post.main, scene]),
      [this.game.scene, this.game.target], [this.game.hud, this.game.target], ...post.inside.map((material) => [[material], post.main]),
    ]) { compiling.push(this.#compile(what, target, place)); await rest(); }
    await Promise.all(compiling);
    this.outdoor.add(this.whale.group);
    this.#fit();
    step();
  }

  /** The two of them take their seats, and everything is rehearsed once, so that no cut stutters later. */
  async #board(her, him) {
    const { scene, post, indoor } = this;
    this.her = her; this.him = him;
    this.headphones.position.set(0, 1.592, -0.028);
    this.headphones.rotation.x = -0.1;
    her.wear(this.headphones);
    him.wear(earbuds({ x: 0.0735, y: 1.6575, z: 0.0165 }));
    const people = new THREE.Group();
    people.add(her.root, him.root);
    for (const one of [her.root, him.root]) await this.#compile(one, post.main, scene);
    indoor.add(people);
    await this.#introduce(indoor);
    scene.add(indoor);
    for (const t of [13.9, 25, 32, 38]) { this.#rehearse('film', t); await pause(); }
  }

  /** Compiles the shaders of an object or of passes for a target, without holding up the page where the browser can do that. */
  async #compile(what, target, scene = null) {
    const { renderer, camera } = this;
    let object = what;
    if (Array.isArray(what)) { object = new THREE.Scene(); for (const material of what) object.add(new THREE.Mesh(this.post.quad.geometry, material)); }
    renderer.setRenderTarget(target);
    const compiled = renderer.compileAsync(object, camera, scene);
    renderer.setRenderTarget(null);
    await compiled;
  }

  /**
   * With its first picture, an object brings its textures, its shape and its shader for shadows to the graphics. All of the
   * coach at once would stop the film that is already running, so this draws a few objects at a time, unseen.
   */
  async #introduce(group) {
    const { scene, renderer, post } = this, camera = this.camera.clone(), meshes = [], textures = new Set(), rest = breathe();
    const lights = scene.children.filter((o) => o.isLight);
    group.traverse((o) => { if (o.isMesh) meshes.push(o); });
    for (const { material } of meshes) for (const value of Object.values(material)) if (value?.isTexture && value.image?.width) textures.add(value);
    for (const texture of textures) { renderer.initTexture(texture); await rest(); }
    // What a camera sees is decided by layers. The lights have to be in it, or the shaders would be different ones.
    camera.layers.set(1);
    for (const light of lights) light.layers.enable(1);
    for (let i = 0; i < meshes.length; i += 3) {
      const few = meshes.slice(i, i + 3), culled = few.map((mesh) => mesh.frustumCulled);
      for (const mesh of few) { mesh.layers.enable(1); mesh.frustumCulled = false; }
      // The film, which is still outside, keeps it hidden.
      group.visible = true;
      scene.add(group);
      renderer.setRenderTarget(post.main);
      renderer.shadowMap.needsUpdate = true;
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      scene.remove(group);
      few.forEach((mesh, k) => { mesh.layers.disable(1); mesh.frustumCulled = culled[k]; });
      await rest();
    }
    for (const light of lights) light.layers.disable(1);
  }

  /** Draws a moment without showing it. */
  #rehearse(mode, t) { this.render(mode, t, t, { show: false }); }

  /** Milliseconds until the graphics are done with what `draw` gives them. */
  time(draw) {
    const gl = this.renderer.getContext(), pixel = new Uint8Array(4);
    // Reading a pixel waits for everything before it.
    const finish = () => { this.renderer.setRenderTarget(null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); return performance.now(); };
    const from = finish();
    draw();
    return finish() - from;
  }

  /** `ratio`: pixels of the canvas for each one of the page; `detail`: how many of them the scene is drawn with. */
  resize(width, height, ratio, detail = ratio) {
    const { canvas } = this, even = (v) => Math.max(2, Math.round(v / 2) * 2);
    const W = Math.round(width * ratio), H = Math.round(height * ratio), w = even(width * detail), h = even(height * detail);
    if (canvas.width !== W || canvas.height !== H) this.renderer.setSize(W, H, false);
    this.post.resize(w, h, W / w);
    this.aspect = width / height;
    if (this.size[0] === w && this.size[1] === h) return;
    this.size = [w, h];
    if (this.water) this.#fit();
  }

  #fit() {
    const [w, h] = this.size;
    this.water.resize(Math.round(w * 0.5), Math.round(h * 0.5));
    if (this.whale) this.whale.pointScale.value = h * 1.3;
    // Up close, the display is wider than the picture.
    this.game?.resize(w * Math.max(1, (this.near.height * SCREEN.w) / SCREEN.h / this.aspect));
  }

  /** Sitting, breathing, nodding to the beat; the rest comes from the script. `idle` 0 keeps body, head and gaze still. */
  #act(state, clock, groove, idle) {
    const { her, him } = this;
    for (const [who, ch, z] of [['her', her, SEATS.aisle], ['him', him, SEATS.window]]) {
      const a = state.act[who], seed = who === 'her' ? 0 : 4, beat = clock / BEAT;
      // A nod goes down on the beat and comes back up slower.
      const nod = Math.cos((beat % 1) ** 0.75 * Math.PI * 2) * 0.5 + 0.5;
      const feel = who === 'her' ? groove.her : groove.him;
      const sway = wobble(clock * 0.9, seed) * 0.006 * idle, breath = Math.sin(clock * 1.5 + seed) * idle;
      ch.reset();
      ch.root.position.set(SEATS.x - 0.1, F + 0.55 - ch.rest.Pelvis.p.y, z);
      ch.turn('Pelvis', -0.12);
      for (const s of ['L', 'R']) { ch.turn(`${s}_Thigh`, -1.35, 0, s === 'L' ? -0.02 : 0.02); ch.turn(`${s}_Calf`, 1.35); }
      ch.turn('Spine1', (who === 'her' ? 0.14 : 0.04) + a.lean + breath * 0.006 + nod * feel * 0.012, a.yaw * 0.12, sway + (who === 'him' ? -a.lean * 1.2 : 0));
      ch.turn('Spine2', breath * 0.008);
      ch.turn('Neck', 0.05 + a.pitch * 0.35 + nod * feel * 0.03, a.yaw * 0.32, sway);
      ch.turn('Head', a.pitch * 0.65 + nod * feel * 0.055 + wobble(clock * 0.6, seed + 1) * 0.012 * idle, a.yaw * 0.6 + wobble(clock * 0.45, seed + 2) * 0.02 * idle, wobble(clock * 0.5, seed + 3) * 0.018 * idle + Math.sin(beat * Math.PI) * feel * 0.02);
      ch.root.updateMatrixWorld(true);

      // Eyes lead the head and jump between points of interest.
      const hop = Math.floor(clock * 1.3 + seed), jump = (k) => ((Math.sin(hop * 127.1 + k * 311.7) * 43758.5453) % 1);
      ch.gaze(jump(1) * 0.05 * idle + a.yaw * 0.12, jump(2) * 0.03 * idle + a.pitch * 0.35);
      const cycle = 3.7 + seed * 0.2, since = (clock + seed * 1.1) % cycle;
      const blink = Math.max(0, 1 - Math.abs(since - 0.09) / 0.085);
      // She smiles with her lips almost closed.
      const soft = who === 'her' ? 0.35 : 1, { brow } = a, jaw = a.jaw * (who === 'her' ? lerp(1, soft, 0.6) : 0.5), smile = a.smile * (who === 'her' ? 0.8 : 1);
      const joy = THREE.MathUtils.smoothstep(smile, 0.75, 1.1), down = Math.max(0, a.pitch);
      // He smiles with his eyes, and shows only his upper teeth.
      const eyes = who === 'her' ? 0.3 : 0.65, [lower, open] = who === 'her' ? [0.3, 0.13] : [0.1, 0.03];
      ch.express({
        blink: Math.min(1, blink + (down * 0.9 + (who === 'him' ? smile * 0.06 : 0)) * (1 - blink)), smileL: smile * 1.02, smileR: smile * 0.94, cheek: smile * 0.6, squint: smile * eyes, dimple: smile * 0.3,
        upperUp: joy * 0.42 * soft, lowerDown: joy * lower * soft, jaw: Math.max(jaw * 0.55, joy * open * soft), browOuter: brow * 0.75, browInner: brow * 0.6, wide: brow * (who === 'her' ? 0.35 : 0.15) * (1 - blink), lookDown: down * 1.6,
      });
    }
    const tap = (k) => Math.max(0, Math.sin(clock * 5.3 + k * 2.1) * Math.sin(clock * 1.9 + k)) * 0.12;
    for (const [s, k] of [['L', -1], ['R', 1]]) {
      her.reach(s, V(-0.05, F + 0.787, SEATS.aisle + k * 0.082), V(-0.3, -1, k * 0.5), V(1, -0.05, -k * 0.25), V(0, -1, 0));
      her.curl(s, [0.3 + tap(k), 0.34 + tap(k + 2), 0.36 + tap(k + 5), 0.4]);
      him.reach(s, V(-0.02, F + 0.6, SEATS.window + k * 0.1), V(-0.3, -1, k * 0.4), V(1, -0.1, -k * 0.5), V(0, -1, 0));
      him.curl(s, 0.32);
    }
  }

  #frame(state, clock) {
    const { camera } = this;
    const portrait = Math.max(0, 1.45 - this.aspect);
    const eye = V(...state.eye), look = V(...state.look);
    let fov = state.fov, [across, up] = this.shift;
    if (state.screen) {
      // Keep the whole display in the picture, or on phones its full height; `need` compares with what the shot shows of it.
      const { height, margin, amount } = this.near;
      const least = (SCREEN.h * 1.08) / (1 - this.matte), whole = Math.max(least, (SCREEN.w / this.aspect) * 1.08);
      const close = height ? THREE.MathUtils.clamp(SCREEN.h / height, least, whole) : whole;
      const need = lerp(whole, close, amount) / 0.2224;
      // What doesn't fit is cut off on the left, because the app's icon is on the right.
      across += Math.min(0, 0.5 - margin - SCREEN.w / (close * this.aspect) / 2) * amount;
      fov = THREE.MathUtils.radToDeg(Math.atan(Math.tan(THREE.MathUtils.degToRad(fov / 2)) * Math.max(1, need))) * 2;
    } else {
      fov = THREE.MathUtils.radToDeg(Math.atan(Math.tan(THREE.MathUtils.degToRad(fov / 2)) / (1 - this.matte * 0.7))) * 2;
    }
    if (!state.screen && portrait > 0) {
      const t = Math.tan(THREE.MathUtils.degToRad(fov / 2)) * (state.inside ? lerp(1, 1.45 / this.aspect, state.cut === 'hero' || state.cut === 48 ? 0.34 : 0.66) : lerp(1, 1.45 / this.aspect, 0.45));
      fov = Math.min(78, THREE.MathUtils.radToDeg(Math.atan(t)) * 2);
    }
    const s = state.shake;
    eye.add(V(wobble(clock * 5, 1), wobble(clock * 6.1, 2), wobble(clock * 5.3, 3)).multiplyScalar(s));
    if (state.inside) { eye.x += this.pointer[1] * 0.012; eye.z += this.pointer[0] * 0.03; }
    camera.position.copy(eye);
    camera.fov = fov;
    camera.aspect = this.aspect;
    camera.lookAt(look);
    camera.rotateZ(wobble(clock * 2.2, 5) * s * 0.4);
    if (across || up) camera.setViewOffset(this.aspect, 1, -across * this.aspect, -up, this.aspect, 1); else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }

  /** Whether the camera can see the display: from behind the lid, nobody needs a new picture on it. */
  #faces() {
    const { screen } = this.laptop, { camera } = this;
    screen.updateWorldMatrix(true, false);
    const middle = V(0, 0.1065, 0).applyMatrix4(screen.matrixWorld);
    const front = V(-1, 0, 0).transformDirection(screen.matrixWorld);
    if (front.dot(camera.position.clone().sub(middle)) <= 0) return false;
    const p = middle.project(camera);
    return p.z < 1 && Math.abs(p.x) < 1.6 && Math.abs(p.y) < 1.6;
  }

  render(mode, t, clock, { groove = { her: 1, him: 0 }, idle = 1, fade = [0, 0, 0, 0], show = true } = {}) {
    const state = compose(mode, t, clock);
    const { scene, renderer, post } = this;
    renderer.info.reset();
    this.#frame(state, clock);
    const { tod, travel, whale } = state;

    // The world outside.
    skyUniforms.uTod.value = tod;
    skyUniforms.uClock.value = clock;
    // From inside, the eye is set for the coach and the world outside is brighter.
    skyUniforms.uGain.value = state.inside ? byTime(tod, [1.55, 1.7, 1.9]) : 1;
    skyUniforms.uAurora.value = THREE.MathUtils.smoothstep(tod, 1.3, 2);
    skyUniforms.uSunCol.value.setRGB(...byTime(tod, [[2.9, 1.72, 0.86], [1.5, 0.62, 0.36], [0.03, 0.09, 0.12]])).multiplyScalar(skyUniforms.uGain.value);
    outdoorUniforms.uNight.value = Math.min(1, tod);
    outdoorUniforms.uGround.value = this.water.uniforms.uGround.value = travel % 9600;
    this.water.update(clock);
    this.land.update(travel, clock);
    this.track.update(travel);
    this.train.open = !!state.open;
    this.train.group.visible = !!state.train;
    this.train.dazzle(this.camera.position, lerp(0.28, 1, Math.min(1, tod)));
    if (this.whale) {
      const { group, uniforms } = this.whale;
      group.visible = whale.visible;
      uniforms.uClock.value = clock;
      uniforms.uPulse.value = Math.exp(-(clock / BEAT % 2) * 1.6) * 0.6;
      group.position.set(...whale.position);
      group.scale.setScalar(whale.scale);
      group.rotation.set(whale.roll, whale.yaw, whale.pitch);
    }
    const lit = whale.visible ? 1 : 0;
    outdoorUniforms.uGlowPos.value.set(...whale.position, lit * 0.55);
    this.water.uniforms.uGlow.value.set(...whale.position, lit);

    // The coach.
    if (this.indoor) this.indoor.visible = !!state.cabin;
    // Shadows hardly move between two pictures, on the page even less. A cut needs new ones at once.
    const cut = state.cut !== this.state?.cut || !this.state.cabin || Math.abs(clock - this.#clock) > 0.2;
    this.#clock = clock;
    const shadows = state.cabin && (cut || ++this.#shadows % (mode === 'hero' ? 4 : 2) === 0);
    if (shadows) this.#shadows = 0;
    if (state.cabin) {
      scene.environment = this.environments[state.env];
      scene.environmentIntensity = tod < 1 ? 0.62 : 0.78;
      this.#act(state, clock, groove, idle);
      // Masts cut through the sunlight.
      const p = (((travel - 24) % 48) + 48) % 48, mast = Math.min(p, 48 - p);
      const flicker = 1 - 0.7 * Math.exp(-((mast / 2.6) ** 2));
      const day = Math.max(0, 1 - tod * 0.9);
      const close = state.inside && state.eye[0] < 1.5;
      this.cabin.close = close;
      this.sun.color.setRGB(...(tod < 1 ? [1, 0.62, 0.34] : [0.12, 0.9, 0.85]));
      // At night the same light comes from the whale.
      const near = whale.visible ? Math.exp(-((whale.position[0] / 26) ** 2)) : 0;
      this.sun.intensity = tod < 1 ? 6.4 * day * flicker : 0.3 + near * 2.6;
      const focus = close ? V(-0.2, 2.1, -0.5) : V(2.6, 2.1, 0);
      const dir = tod < 1 ? V(sunDir.x, 0.21, sunDir.z).normalize() : V(whale.position[0] * 0.03 + 0.25, 0.3, -1).normalize();
      this.sun.position.copy(dir).multiplyScalar(11).add(focus);
      this.sun.target.position.copy(focus);
      const c = this.sun.shadow.camera, w = close ? 2.1 : 8.5;
      c.left = -w; c.right = w; c.top = close ? 1.5 : 2.6; c.bottom = close ? -1.5 : -2.6;
      c.updateProjectionMatrix();
      this.glare.intensity = lerp(1.2, 1.9, Math.min(1, tod)) + Math.sin(clock * 3.1) * 0.08;
      this.lamp.intensity = lerp(1.7, 5.4, Math.min(1, tod));
      this.pulse.position.set(0.05, F + 1.35, -0.85);
      this.pulse.intensity = state.flash * 2;
    }

    if (state.cabin && state.inside) {
      const open = mode !== 'film' || t >= 31.8;
      if (this.game.open !== open) this.game.draw(open);
      if (this.#faces()) this.game.render(renderer, clock, Math.exp(-(clock / BEAT % 1) * 4));
    }
    if (this.laptop) this.laptop.material.color.setScalar(state.screen ? 1.05 : 1.5);

    if (state.mirror) {
      outdoorUniforms.uPlain.value = 1;
      this.land.simplify(this.camera.position, 0);
      this.water.reflect(renderer, scene, this.camera, [this.water.mesh, this.sky, this.track.wires, ...(this.indoor ? [this.indoor] : [])]);
      outdoorUniforms.uPlain.value = 0;
    }
    // Trees of the size of a few dozen pixels don't need all of their needles.
    this.land.simplify(this.camera.position, (13 * this.size[1]) / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2))) / this.fine);
    this.water.uniforms.uUse.value = state.mirror;

    const u = post.finalPass.uniforms;
    u.uTime.value = clock;
    u.uBloom.value = state.inside ? 0.26 : lerp(0.3, 0.42, Math.min(1, tod));
    u.uExposure.value = state.inside ? 1.06 : byTime(tod, [1.05, 1.2, 1.75]);
    u.uShift.value = 0.0035 + state.flash * 0.03;
    u.uSaturation.value = 1.05;
    u.uFade.value.set(...fade);
    // Not any earlier: the reflection leaves out the coach.
    if (shadows) renderer.shadowMap.needsUpdate = true;
    post.render(scene, this.camera, { ...state, show });
    this.state = state;
    return state;
  }

  /** Projects a world point to fractions of the picture. */
  project(x, y, z) {
    const p = V(x, y, z).project(this.camera);
    return [p.x / 2 + 0.5, 0.5 - p.y / 2, p.z];
  }

  /** Corners of the display on the notebook, for placing the app's panel. */
  display() {
    const { screen } = this.laptop;
    screen.updateWorldMatrix(true, false);
    const at = (z, y) => { const p = V(-0.0006, 0.1065 + y * SCREEN.h / 2, z * SCREEN.w / 2).applyMatrix4(screen.matrixWorld); return this.project(p.x, p.y, p.z); };
    // From behind the keyboard, the left edge of the picture is at -z.
    return { topLeft: at(-1, 1), bottomRight: at(1, -1) };
  }
}
