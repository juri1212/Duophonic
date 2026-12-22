/** Below this many pixels for each one of the page the picture gets soft. Then half the frames are the lesser evil. */
const soft = (most) => Math.max(most * 0.6, 0.75);
/** How much longer the more demanding shots take than the title. */
const HEAVY = 1.75;
const median = (list) => list.toSorted((a, b) => a - b)[list.length >> 1];

/**
 * Decides how sharp the scene is drawn and how often.
 *
 * Late frames alone say little: in a power-saving mode a phone shows 30 of them per second, however quick the graphics
 * are. So the display is watched while nothing is drawn yet, and before the picture loses any pixels, a frame is timed.
 */
export class Pace {
  /** Pixels for each one of the page, along one side. */
  detail = 1;
  most = 1;
  /** Time between two frames of the display, in milliseconds. */
  interval = 1000 / 60;
  /** Whether every other frame is left out. */
  half = false;
  /** The same by choice: see `rest`. */
  resting = false;
  #set = false; #unit = Infinity; #awake = null;
  #raw = []; #seen = Infinity; #count = 0;
  #sum = 0; #frames = 0; #late = 0; #calm = 0; #patience = 5000; #ceiling = Infinity;

  /** `width` and `height` of the picture on the page. */
  fit(width, height, dense = devicePixelRatio) {
    const before = this.most;
    // No more than eight million pixels: beyond that only the memory notices.
    this.most = Math.min(dense, 2, Math.sqrt(8e6 / (width * height)));
    this.detail = this.#set ? Math.min(this.most, Math.max(this.least, (this.detail * this.most) / before)) : this.most;
  }

  get least() { return Math.min(this.most, Math.max(this.most / 2, 0.62)); }
  /** Fast displays get every second or third frame, which leaves 60 or a little more. */
  get #full() { return Math.max(1, Math.floor(17.4 / this.interval)); }
  /** Resting leaves out every other picture only where they come more than 40 times per second: a phone in power-saving mode keeps its 30. */
  get every() { const full = this.#full; return full * (this.half || (this.resting && this.interval * full < 25) ? 2 : 1); }
  /** Milliseconds between two pictures, and what drawing one may take. */
  get step() { return this.interval * this.every; }
  get budget() { return this.step * 0.8; }

  /** Call for every frame of the display. Returns whether to draw. */
  tick(delta, drawing) {
    if (delta > 4 && delta < 100) this.#raw.push(delta);
    if (this.#raw.length === 15) {
      const typical = median(this.#raw);
      this.#raw = [];
      // While the film draws, late frames don't make the display any slower.
      if (typical < this.#seen) { this.#seen = typical; if (!drawing || typical < this.interval) this.interval = typical; }
    }
    return ++this.#count % this.every === 0;
  }

  /** Call for every frame that was drawn. Returns whether the next one should be timed. */
  drawn(delta) {
    if (delta > 250) return false;
    this.#sum += delta;
    if (++this.#frames < 24) return false;
    const average = this.#sum / this.#frames, late = average > this.step * 1.22;
    this.#calm = late ? 0 : this.#calm + this.#sum;
    // A single hiccup doesn't count.
    this.#late = late ? this.#late + 1 : 0;
    this.#sum = this.#frames = 0;
    this.average = average;
    if (this.#late > 1) return true;
    return (this.detail < this.most * 0.95 || this.half) && this.#calm > this.#patience;
  }

  /**
   * Takes the time in milliseconds that a frame took to draw, and how demanding it was compared to the title.
   * Returns whether `detail` changed.
   */
  timed(cost, weight = HEAVY) {
    this.#unit = cost / this.detail ** 2;
    const before = this.detail, late = this.#late > 1;
    this.#late = this.#calm = 0;
    if (late) {
      // The graphics are quick enough, so it is the display that takes its time.
      if (cost < this.budget) { if (this.average > this.interval * 1.22) this.interval = this.average / this.every; return false; }
      this.#ceiling = this.detail * 0.95;
      this.#aim(cost);
    } else {
      const { half } = this;
      this.half = false;
      // What is spare now may be needed two shots later.
      this.#aim(cost * 1.15 * Math.max(1, HEAVY / weight), half);
      // Not worth a visible change? Then look again, but less and less often.
      if (this.half === half && this.detail < before * 1.1) { this.detail = before; this.#patience *= 2; }
    }
    return this.detail !== before;
  }

  /** The first guess, from the time that the title took. */
  start(cost) { this.#set = true; this.half = false; this.#unit = (cost * HEAVY) / this.detail ** 2; this.#aim(cost * HEAVY); }

  /**
   * For scenes in which hardly anything moves: every other frame is enough, and each of them may take twice as long, so
   * the picture gets as sharp as it can. When something moves again, all frames come back, unless that would cost
   * sharpness. Returns whether `detail` changed: another scene (`over`) gets back what it had before.
   */
  rest(on, over = false) {
    const before = this.detail;
    if (over ? !this.#awake : on === this.resting || (!on && this.#unit * before ** 2 > this.interval * this.#full * 0.8)) return false;
    this.resting = on;
    this.#late = this.#calm = this.#sum = this.#frames = 0;
    if (on) this.#awake ??= { detail: before, half: this.half, most: this.most };
    if (over) { const { detail, half, most } = this.#awake; this.detail = Math.min(this.most, (detail * this.most) / most); this.half = half; this.#awake = null; }
    return this.detail !== before;
  }

  /** Another scene: what was too much for the last one may be fine now. */
  forget() { this.#ceiling = Infinity; this.#patience = 5000; this.#late = this.#calm = this.#sum = this.#frames = 0; }

  #aim(cost, rarer = true) {
    const fits = () => this.detail * Math.sqrt(this.budget / cost);
    if (rarer && !this.half && this.step < 25 && fits() < soft(this.most)) this.half = true;
    this.detail = Math.max(this.least, Math.min(this.most, this.#ceiling, fits()));
  }
}
