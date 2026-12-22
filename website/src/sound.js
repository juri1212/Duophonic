import { DROP, FLIP, HOLD } from './film/time.js';

// Loops carry a quarter of a second of themselves on both ends, so that encoder delays can't open a gap.
const PAD = 0.15;

/** The soundtrack. Keeps the time for the film while it plays. */
export class Sound {
  constructor(base) {
    this.base = base;
    this.on = true;
    this.buffers = {};
    this.loading = {};
  }

  /**
   * Fetches pieces of the soundtrack, each of them once: `intro`, `hold`, `drop`, `page`. A missing one stays silent.
   * `opening` is a small file with the first seconds of `intro`, so that the film doesn't have to wait for all of it.
   */
  load(...names) {
    return Promise.all(names.map((name) => (this.loading[name] ??= this.#fetch(name).catch((error) => { console.warn('Sound is not available.', error); }))));
  }

  has(...names) { return names.every((name) => this.buffers[name]); }

  async #fetch(name) {
    if (!(window.AudioContext ?? window.webkitAudioContext)) return;
    const response = await fetch(`${this.base}audio/${name}.m4a`);
    this.buffers[name] = await new OfflineAudioContext(2, 1, 44100).decodeAudioData(await response.arrayBuffer());
  }

  /** Has to be called from a click or a key press. */
  unlock() {
    if (this.context) { this.context.resume(); return; }
    const Context = window.AudioContext ?? window.webkitAudioContext;
    if (!Context) return;
    const c = this.context = new Context({ latencyHint: 'interactive' });
    this.master = c.createGain();
    this.master.gain.value = this.on ? 0.9 : 0;
    // Left and right have their own volume, so that one pair of headphones can play two listeners.
    const split = c.createChannelSplitter(2), merge = c.createChannelMerger(2);
    this.music = c.createGain();
    this.ears = [c.createGain(), c.createGain()];
    this.cross = [c.createGain(), c.createGain()];
    this.meters = [c.createAnalyser(), c.createAnalyser()];
    this.music.connect(split);
    this.ears.forEach((ear, i) => {
      this.cross[i].gain.value = 0;
      split.connect(ear, i);
      split.connect(this.cross[i], 1 - i); this.cross[i].connect(ear);
      ear.connect(this.meters[i]); ear.connect(merge, 0, i);
      this.meters[i].fftSize = 1024;
    });
    merge.connect(this.master).connect(c.destination);
    c.resume();
  }

  get running() { return this.context?.state === 'running'; }
  get now() { return this.context.currentTime; }

  set(on) {
    this.on = on;
    if (on) this.unlock();
    this.master?.gain.setTargetAtTime(on ? 0.9 : 0, this.context.currentTime, 0.05);
  }

  #play(name, at, { loop = 0, offset = 0, fade = 0, end = 0 } = {}) {
    const buffer = this.buffers[name];
    if (!this.context || !buffer || offset >= buffer.duration) return null;
    const source = this.context.createBufferSource(), gain = this.context.createGain();
    source.buffer = buffer;
    source.connect(gain).connect(this.music);
    if (loop) { source.loop = true; source.loopStart = PAD; source.loopEnd = PAD + loop; }
    gain.gain.setValueAtTime(fade ? 0 : 1, at);
    if (fade) gain.gain.linearRampToValueAtTime(1, at + fade);
    if (end) { gain.gain.setValueAtTime(1, Math.max(at, end - 0.6)); gain.gain.linearRampToValueAtTime(0, end); }
    // The loops begin a quarter of a second before their first beat.
    source.start(at, loop ? 0.25 + offset : offset);
    const voice = { stop: (when, over = 0.4) => { gain.gain.cancelScheduledValues(when); gain.gain.setValueAtTime(1, when); gain.gain.linearRampToValueAtTime(0, when + over); source.stop(when + over + 0.05); } };
    (this.playing ??= []).push(voice);
    return voice;
  }

  /** Plays the soundtrack from film time `t` on; `waiting` keeps the bridge going until `drop`. */
  at(t, waiting) {
    this.stop(0.05);
    const now = this.now + (t < 0 ? -t : 0.02), from = Math.max(0, t);
    if (waiting && !this.has('intro', 'hold')) {
      // Fades out at its end, in case the rest is late.
      this.partly = { since: now - from, opening: this.#play('opening', now, { offset: from, end: now - from + this.buffers.opening?.duration }) };
    } else if (waiting) {
      if (from < FLIP) this.intro = this.#play('intro', now, { offset: from });
      this.bridge = this.#play('hold', now + Math.max(0, FLIP - from), { loop: HOLD, offset: Math.max(0, from - FLIP) % HOLD });
    } else {
      if (from < FLIP + DROP) this.#play('drop', now, { offset: from - FLIP });
      this.page = this.#play('page', now + Math.max(0, FLIP + DROP - from), { loop: 8 * 2.4 });
    }
  }

  /** Once `intro` and `hold` are here, they take over from the opening. Both consist of the same samples, so nobody hears it. */
  join() {
    if (!this.partly) return;
    const { since, opening } = this.partly, now = Math.max(since, this.now + 0.05), from = now - since;
    const left = opening ? this.buffers.opening.duration - from : 0, fade = left > 0.8 ? 0.1 : 0.8;
    this.partly = null;
    if (left > 0.8) opening.stop(now, fade);
    if (from < FLIP) this.intro = this.#play('intro', now, { offset: from, fade });
    this.bridge = this.#play('hold', now + Math.max(0, FLIP - from), { loop: HOLD, offset: Math.max(0, from - FLIP) % HOLD });
  }

  drop(at) {
    this.intro?.stop(at, 0.25);
    this.bridge?.stop(at, 0.12);
    this.#play('drop', at);
    this.page = this.#play('page', at + DROP, { loop: 8 * 2.4 });
  }

  /** The calm loop under the page. */
  rest(fade = 2.5) {
    if (!this.context) return;
    this.stop(0.6);
    this.page = this.#play('page', this.now + 0.05, { loop: 8 * 2.4, fade });
  }

  stop(over = 0.3) {
    const at = this.context?.currentTime ?? 0;
    for (const voice of this.playing ?? []) { try { voice.stop(at, over); } catch { /* It had not started. */ } }
    this.playing = [];
    this.page = this.partly = null;
  }

  /** Volumes for the left and the right ear, both with the full music; `null` goes back to stereo. `ease` is in seconds. */
  split(volumes, ease = 0.06) {
    if (!this.context) return;
    const t = this.context.currentTime;
    this.ears.forEach((ear, i) => {
      ear.gain.setTargetAtTime(volumes ? volumes[i] ** 1.6 * 0.72 : 1, t, ease);
      this.cross[i].gain.setTargetAtTime(volumes ? 0.8 : 0, t, ease);
    });
  }

  /** Waveform of one ear into `target`. */
  wave(ear, target) {
    if (!this.running || !this.on) return false;
    this.meters[ear].getFloatTimeDomainData(target);
    return true;
  }

  /** The switch itself, heard at once while the music waits for its beat. */
  tick(up = true) {
    if (!this.context) return;
    const c = this.context, t = c.currentTime, o = c.createOscillator(), g = c.createGain();
    o.type = 'triangle'; o.frequency.setValueAtTime(up ? 880 : 620, t); o.frequency.exponentialRampToValueAtTime(up ? 1760 : 410, t + 0.05);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.16, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + 0.1);
  }
}
