// Composes and renders the soundtrack: `node tools/compose.mjs`. Needs ffmpeg for the AAC files.
//
// The idea: what sounds like film music turns out to come from her headphones. Close to her it is full and wide,
// next to him only the train is left. Once the sound is shared, a second voice joins the melody.
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SR = 44100, BEAT = 0.6, BAR = 2.4, TAU = Math.PI * 2;
const root = new URL('..', import.meta.url).pathname;
const only = process.argv[2];

let seed = 1;
const rnd = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
const noise = Float32Array.from({ length: SR * 7 }, () => rnd() * 2 - 1);
const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const track = (keys) => (t) => {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) if (t < keys[i][0]) return keys[i - 1][1] + (keys[i][1] - keys[i - 1][1]) * smooth(keys[i - 1][0], keys[i][0], t);
  return keys.at(-1)[1];
};

class Bus {
  constructor(length) { this.l = new Float32Array(length); this.r = new Float32Array(length); }

  /** Adds a voice; `make` returns a function of the time since its start that gives left and right. */
  play(at, duration, voice) {
    const from = Math.round(at * SR), n = Math.round(duration * SR), out = [0, 0];
    for (let i = Math.max(0, -from); i < n && from + i < this.l.length; i++) {
      voice(i / SR, out, i);
      this.l[from + i] += out[0]; this.r[from + i] += out[1];
    }
  }

  mix(other, gain = 1) {
    const g = typeof gain === 'function' ? gain : null;
    for (let i = 0; i < this.l.length; i++) {
      const k = g ? g(i / SR) : gain;
      this.l[i] += other.l[i] * k; this.r[i] += other.r[i] * k;
    }
    return this;
  }

  copy() { const b = new Bus(this.l.length); b.l.set(this.l); b.r.set(this.r); return b; }

  /** State variable filter; the cutoff may change over time. */
  filter(type, cutoff, q = 0.7) {
    for (const x of [this.l, this.r]) {
      const f = svf(type, q);
      const fixed = typeof cutoff === 'number';
      if (fixed) f.tune(cutoff);
      for (let i = 0; i < x.length; i++) {
        if (!fixed && i % 32 === 0) f.tune(cutoff(i / SR));
        x[i] = f(x[i]);
      }
    }
    return this;
  }

  mono(amount = 1) {
    for (let i = 0; i < this.l.length; i++) { const m = (this.l[i] + this.r[i]) / 2; this.l[i] += (m - this.l[i]) * amount; this.r[i] += (m - this.r[i]) * amount; }
    return this;
  }
}

function svf(type, q = 0.7) {
  let a = 0, b = 0, g = 0, k = 1 / q, d = 1;
  const f = (x) => {
    const hp = (x - (k + g) * a - b) * d, bp = g * hp + a, lp = g * bp + b;
    a = g * hp + bp; b = g * bp + lp;
    return type === 'lp' ? lp : type === 'hp' ? hp : bp * k;
  };
  f.tune = (c) => { g = Math.tan(Math.PI * Math.min(c, SR * 0.45) / SR); d = 1 / (1 + g * (g + k)); };
  f.tune(1000);
  return f;
}

/** Band-limited saw. */
function saw(f, phase = rnd()) {
  let p = phase; const d = f / SR;
  return (bend = 1) => {
    const s = d * bend; p += s; if (p >= 1) p -= 1;
    let v = 2 * p - 1;
    if (p < s) { const t = p / s; v -= t + t - t * t - 1; } else if (p > 1 - s) { const t = (p - 1) / s; v -= t * t + t + t + 1; }
    return v;
  };
}

/** A hall: eight damped delay lines feeding each other. */
function reverb(bus, { time = 2.6, damp = 5200, pre = 0.018, low = 180 } = {}) {
  const out = new Bus(bus.l.length);
  const sizes = [1557, 1867, 2179, 2503, 2851, 3217, 3581, 3989];
  const lines = sizes.map((n) => ({ x: new Float32Array(n), n, g: 10 ** ((-3 * n) / SR / time), f: svf('lp', 0.6), at: 0 }));
  lines.forEach((l) => l.f.tune(damp));
  const cut = [svf('hp'), svf('hp')]; cut.forEach((f) => f.tune(low));
  const all = [113, 337, 241, 461].map((n, i) => ({ x: new Float32Array(n), n, at: 0, side: i % 2 }));
  const wait = Math.round(pre * SR), v = new Float32Array(8);
  for (let i = 0; i < out.l.length; i++) {
    const input = i >= wait ? [cut[0](bus.l[i - wait]), cut[1](bus.r[i - wait])] : [0, 0];
    for (const a of all) { const y = a.x[a.at], w = input[a.side] + y * 0.62; a.x[a.at] = w; a.at = (a.at + 1) % a.n; input[a.side] = y - w * 0.62; }
    let sum = 0;
    for (let k = 0; k < 8; k++) { const l = lines[k]; v[k] = l.f(l.x[l.at]) * l.g; sum += v[k]; }
    for (let k = 0; k < 8; k++) { const l = lines[k]; l.x[l.at] = v[k] - sum * 0.25 + input[k % 2]; l.at = (l.at + 1) % l.n; }
    out.l[i] = (v[0] + v[2] - v[4] + v[6]) * 0.42; out.r[i] = (v[1] + v[3] - v[5] + v[7]) * 0.42;
  }
  return out;
}

function pingPong(bus, time = BEAT * 0.75, feedback = 0.46) {
  const out = new Bus(bus.l.length), n = Math.round(time * SR), f = svf('lp'); f.tune(3600);
  for (let i = n; i < out.l.length; i++) {
    out.l[i] = f((bus.l[i - n] + bus.r[i - n]) * 0.5) + out.r[i - n] * feedback;
    out.r[i] = out.l[i - n] * feedback * 1.5;
  }
  return out;
}

// The song -------------------------------------------------------------------------------------------------------

// D minor 9, B flat major 7, F add 9, C add 9: [bass, voicing].
const chords = [[38, [50, 57, 60, 64, 65]], [34, [46, 53, 57, 62, 65]], [41, [53, 57, 60, 67, 69]], [36, [48, 55, 60, 62, 64]]];
// [beat, length, note]
const melody = [
  [[0, 1.5, 74], [1.5, 0.5, 77], [2, 1, 76], [3, 1, 72]], [[0, 1.5, 74], [1.5, 0.5, 70], [2, 2, 69]],
  [[0, 1.5, 72], [1.5, 0.5, 77], [2, 1, 81], [3, 1, 79]], [[0, 1, 79], [1, 1, 76], [2, 0.5, 74], [2.5, 0.5, 76], [3, 1, 72]],
  [[0, 1.5, 81], [1.5, 0.5, 77], [2, 1, 76], [3, 1, 77]], [[0, 1.5, 74], [1.5, 0.5, 77], [2, 1, 82], [3, 1, 81]],
  [[0, 2, 84], [2, 1, 81], [3, 1, 77]], [[0, 1.5, 79], [1.5, 0.5, 81], [2, 2, 79]],
];
const steps = Array.from({ length: 128 }, (_, n) => n).filter((n) => [0, 2, 4, 5, 7, 9, 10].includes(n % 12)); // F major
const below = (note, count) => steps[steps.indexOf(note) - count];

const instruments = {
  pad(bus, at, length, notes, { gain = 1, bright = 1 }) {
    for (const [i, note] of notes.entries()) {
      const pan = i / (notes.length - 1) - 0.5;
      const voices = [-9, -4, 3, 8].map((cents) => saw(hz(note) * 2 ** (cents / 1200)));
      const fl = svf('lp', 0.8), fr = svf('lp', 0.8), drift = rnd() * 6;
      bus.play(at - 0.05, length + 1.3, (t, out, k) => {
        if (k % 32 === 0) { const c = (650 + 1100 * bright * (0.6 + 0.4 * Math.sin(t * 1.3 + drift))) * (0.5 + 0.5 * smooth(0, 0.7, t)); fl.tune(c); fr.tune(c * 1.07); }
        const e = smooth(0, 0.35, t) * (1 - smooth(length, length + 1.25, t)) * 0.052 * gain;
        const a = voices[0]() + voices[2](), b = voices[1]() + voices[3]();
        out[0] = fl(a) * e * (1 - pan * 0.8); out[1] = fr(b) * e * (1 + pan * 0.8);
      });
    }
  },
  pluck(bus, at, note, { gain = 1, bright = 1, pan = 0 }) {
    const a = saw(hz(note)), b = saw(hz(note) * 1.004), f = svf('lp', 1.6);
    bus.play(at, 0.5, (t, out, k) => {
      if (k % 8 === 0) f.tune(280 + 4200 * bright * Math.exp(-t * 17));
      const v = f(a() + b()) * Math.exp(-t * 8.5) * Math.min(1, t * 600) * 0.1 * gain;
      out[0] = v * (1 - pan); out[1] = v * (1 + pan);
    });
  },
  bass(bus, at, length, note, { gain = 1, bright = 1 }) {
    const a = saw(hz(note), 0), b = saw(hz(note) * 1.003, 0.3), f = svf('lp', 1); let p = 0;
    bus.play(at, length + 0.1, (t, out, k) => {
      if (k % 16 === 0) f.tune(120 + 620 * bright * Math.exp(-t * 6));
      p += hz(note) / SR;
      const e = Math.min(1, t * 300) * (1 - smooth(length, length + 0.09, t));
      const v = (Math.sin(p * TAU) * 0.3 + f(a() + b()) * 0.17) * e * gain;
      out[0] = v; out[1] = v;
    });
  },
  /** Something between a flute and a voice; the second one is lower, warmer and stands on the other side. */
  voice(bus, notes, { gain = 1, second = false, pan = 0 }) {
    const first = notes[0].at, end = notes.at(-1).at + notes.at(-1).length;
    let p = 0, f = hz(notes[0].note), n = 0, level = 0; const air = svf('bp', 1.4), body = svf('lp', 0.8);
    bus.play(first, end - first + 0.6, (t, out, k) => {
      while (n + 1 < notes.length && first + t >= notes[n + 1].at) n++;
      const note = notes[n], u = first + t - note.at, target = hz(note.note);
      f += (target - f) * (1 - Math.exp(-1 / (SR * 0.018)));
      const on = u < note.length - 0.05 ? 1 : 0;
      level += (on * (0.72 + 0.28 * Math.exp(-u * 3)) - level) * (1 - Math.exp(-1 / (SR * (on ? 0.028 : 0.11))));
      p += f * (1 + 0.0055 * Math.sin(t * TAU * 5.1) * smooth(0.18, 0.55, u)) / SR;
      const w = p * TAU;
      let v = second ? Math.sin(w) + 0.42 * Math.sin(2 * w) + 0.3 * Math.sin(3 * w) + 0.1 * Math.sin(5 * w) : Math.sin(w) + 0.3 * Math.sin(2 * w) + 0.13 * Math.sin(3 * w) + 0.05 * Math.sin(4 * w);
      if (k % 32 === 0) { air.tune(f * 2.02); body.tune(second ? 2400 : 5200); }
      v = body(v + air(noise[(k * 3 + 999) % noise.length]) * 0.16) * level * 0.17 * gain;
      out[0] = v * (1 - pan); out[1] = v * (1 + pan);
    });
  },
  kick(bus, at, gain = 1) {
    let p = 0;
    bus.play(at, 0.42, (t, out) => {
      p += (44 + 130 * Math.exp(-t * 32)) / SR;
      const v = (Math.sin(p * TAU) * Math.exp(-t * 8.5) * 0.78 + noise[(t * SR) | 0] * Math.exp(-t * 420) * 0.12) * gain;
      out[0] = v; out[1] = v;
    });
  },
  clap(bus, at, gain = 1) {
    const f = svf('bp', 0.9), g = svf('hp'); f.tune(1700); g.tune(700);
    bus.play(at, 0.4, (t, out, k) => {
      const e = Math.exp(-t * 17) + (t < 0.03 ? Math.exp(-((t * 100) % 1) * 5) : 0);
      const v = g(f(noise[(k + 7777) % noise.length])) * e * 0.42 * gain;
      out[0] = v; out[1] = v * 0.92;
    });
  },
  hat(bus, at, gain = 1, long = false, pan = 0.25) {
    const f = svf('hp'); f.tune(7800); const o = (rnd() * SR * 3) | 0;
    bus.play(at, long ? 0.35 : 0.09, (t, out, k) => {
      const v = f(noise[(k + o) % noise.length]) * Math.exp(-t * (long ? 13 : 62)) * 0.13 * gain;
      out[0] = v * (1 - pan); out[1] = v * (1 + pan);
    });
  },
  boom(bus, at, gain = 1) {
    let p = 0; const f = svf('lp'); f.tune(420);
    bus.play(at, 3, (t, out, k) => {
      p += (30 + 42 * Math.exp(-t * 5)) / SR;
      const v = (Math.sin(p * TAU) * Math.exp(-t * 1.7) * 0.75 + f(noise[k % noise.length]) * Math.exp(-t * 3.2) * 0.8) * Math.min(1, t * 200) * gain;
      out[0] = v; out[1] = v;
    });
  },
  riser(bus, at, length, gain = 1) {
    const f = svf('bp', 2.2), g = svf('bp', 2.2);
    bus.play(at, length, (t, out, k) => {
      const u = t / length;
      if (k % 32 === 0) { f.tune(300 * 22 ** u); g.tune(330 * 22 ** u); }
      const e = u ** 2.4 * 0.32 * gain * (1 - smooth(0.985, 1, u));
      out[0] = f(noise[k % noise.length]) * e; out[1] = g(noise[(k + 50000) % noise.length]) * e;
    });
  },
};

/**
 * Plays `bars` from `start`. A bar is { c: chord, pad, bright, arp, bass, kick, clap, hat, a: phrase, ga, b: phrase, gb }.
 * Phrases index into the melody; the second voice sings a third below, or a sixth where the first one goes high.
 */
function song(length, bars, start) {
  const bed = new Bus(length), low = new Bus(length), drums = new Bus(length), wet = new Bus(length), echo = new Bus(length), lead = new Bus(length);
  const kicks = [], sing = { a: [], b: [] };
  bars.forEach((bar, i) => {
    const at = start + i * BAR, [rootNote, notes] = chords[bar.c], bright = bar.bright ?? 1;
    if (bar.pad) instruments.pad(bed, at, BAR, notes, { gain: bar.pad, bright });
    if (bar.arp) {
      const tones = [...notes.slice(1).map((n) => n + 12), notes[1] + 24, notes[2] + 24], order = [0, 2, 4, 1, 3, 5, 2, 4, 1, 3, 5, 2, 4, 3, 1, 2];
      for (let s = 0; s < 16; s++) instruments.pluck(echo, at + s * BEAT / 4, tones[order[s] % tones.length], { gain: bar.arp * (s % 4 ? 0.7 : 1) * (s % 2 ? 0.8 : 1), bright, pan: Math.sin(s * 2.4) * 0.55 });
    }
    if (bar.bass) for (const [b, l] of [[0, 0.7], [0.75, 0.2], [1.5, 0.4], [2, 0.45], [2.75, 0.2], [3.25, 0.2], [3.5, 0.4]]) instruments.bass(low, at + b * BEAT, l * BEAT, rootNote + (b === 3.25 ? 12 : 0), { gain: bar.bass, bright });
    if (bar.sub) instruments.bass(low, at, BAR * 0.96, rootNote, { gain: bar.sub, bright: 0.2 });
    if (bar.kick) for (let b = 0; b < 4; b++) { instruments.kick(drums, at + b * BEAT, bar.kick); kicks.push(at + b * BEAT); }
    if (bar.clap) for (const b of [1, 3]) instruments.clap(drums, at + b * BEAT, bar.clap);
    if (bar.hat) for (let s = 0; s < 16; s++) instruments.hat(drums, at + s * BEAT / 4 + (s % 2 ? 0.012 : 0), bar.hat * [0.45, 0.3, 1, 0.35][s % 4], s % 8 === 6, s % 2 ? -0.3 : 0.25);
    for (const who of ['a', 'b']) {
      if (bar[who] === undefined) continue;
      const line = melody[bar[who]].map(([b, l, n]) => ({ at: at + b * BEAT, length: l * BEAT, note: who === 'a' ? n : below(n, bar[who] > 3 ? 5 : 2), g: bar[`g${who}`] ?? 1 }));
      const last = sing[who].at(-1);
      if (last && last.bar === i - 1 && last.g === line[0].g) { last.bar = i; last.notes.push(...line); } else sing[who].push({ bar: i, g: line[0].g, notes: line });
    }
  });
  for (const { notes, g } of sing.a) instruments.voice(lead, notes, { gain: g, pan: -0.28 });
  for (const { notes, g } of sing.b) instruments.voice(lead, notes, { gain: g * 0.92, second: true, pan: 0.42 });

  // Everything but the drums makes room for the kick.
  const duck = new Float32Array(length).fill(1);
  for (const at of kicks) {
    const from = Math.round(at * SR);
    for (let i = 0; i < SR * 0.42 && from + i < length; i++) if (from + i >= 0) duck[from + i] = Math.min(duck[from + i], 1 - 0.58 * Math.exp(-(i / SR) * 8.5));
  }
  const d = (t) => duck[Math.min(length - 1, (t * SR) | 0)];
  wet.mix(bed, 0.42).mix(echo, 0.34).mix(lead, 0.62).mix(drums, 0.05);
  const out = new Bus(length);
  out.mix(bed, (t) => d(t)).mix(low, (t) => 0.35 + 0.65 * d(t)).mix(echo, 0.8).mix(pingPong(echo), 0.34).mix(pingPong(lead, BEAT * 1.5, 0.34), 0.22).mix(lead, 1).mix(drums, 1);
  out.mix(reverb(wet), (t) => 0.55 * (0.45 + 0.55 * d(t)));
  // Mastering: air on top, a little less weight below.
  const air = out.copy().filter('hp', 2600, 0.6), weight = out.copy().filter('lp', 105, 0.6);
  return out.mix(air, 1.5).mix(weight, -0.34);
}

// The train ------------------------------------------------------------------------------------------------------

function wind(length, level, tone) {
  const bus = new Bus(length), f = [svf('lp', 0.7), svf('lp', 0.7), svf('bp', 0.8), svf('bp', 0.8)];
  for (let i = 0; i < length; i++) {
    const t = i / SR;
    if (i % 32 === 0) { const c = tone(t); f[0].tune(c * 0.5); f[1].tune(c * 0.52); f[2].tune(c * 2.6 * (1 + 0.2 * Math.sin(t * 2.1))); f[3].tune(c * 2.8 * (1 + 0.2 * Math.sin(t * 1.7 + 1))); }
    const g = level(t), a = noise[(i * 1) % noise.length], b = noise[(i + 90000) % noise.length];
    bus.l[i] = (f[0](a) * 1.5 + f[2](a) * 0.4) * g; bus.r[i] = (f[1](b) * 1.5 + f[3](b) * 0.4) * g;
  }
  return bus;
}

/** Wheels over joints: a double knock on one and three. */
function rails(length, from, to, level) {
  const bus = new Bus(length);
  for (let at = from; at < to - 0.01; at += BEAT * 2) {
    for (const [o, g] of [[0, 1], [0.095, 0.8], [0.3, 0.42], [0.385, 0.34]]) {
      let p = 0; const f = svf('bp', 1.2); f.tune(900 + rnd() * 300);
      bus.play(at + o, 0.16, (t, out, k) => {
        p += (62 + 60 * Math.exp(-t * 60)) / SR;
        const v = (Math.sin(p * TAU) * Math.exp(-t * 30) * 0.5 + f(noise[(k * 2 + 333) % noise.length]) * Math.exp(-t * 75) * 0.34) * g * level(at + o);
        out[0] = v; out[1] = v * 0.94;
      });
    }
  }
  return bus;
}

/**
 * The rider outside: tires on dirt while the wheels touch the ground, the clicking freewheel while they don't. `ground` is
 * 1 and 0 for that, `level` how close he is, `pan` where.
 */
function bike(bus, from, to, ground, level, pan) {
  const dirt = svf('bp', 0.8), grit = svf('bp', 1.4), tick = svf('bp', 3.2), ring = svf('bp', 5);
  dirt.tune(520); grit.tune(2300); tick.tune(3600); ring.tune(5400);
  let turn = 0, since = 1;
  bus.play(from, to - from, (t, out, k) => {
    const at = from + t, on = ground(at), l = level(at), p = pan(at);
    // The pawls click a little slower the longer the wheel spins freely.
    turn += (62 - 7 * Math.sin(at * 0.9)) / SR; since += 1 / SR;
    if (turn >= 1) { turn -= 1; since = 0; }
    const rumble = 0.6 + 0.4 * Math.sin(at * 61) * Math.sin(at * 23), hiss = noise[(k * 2 + 1234) % noise.length], hit = noise[(k + 60000) % noise.length] * Math.exp(-since * 900);
    const v = ((dirt(hiss) * 0.8 * rumble + grit(hiss) * 0.2) * on + (tick(hit) * 3 + ring(hit) * 1.3) * (1 - on)) * l;
    out[0] = v * (1 - p) * 0.5; out[1] = v * (1 + p) * 0.5;
  });
}

/** Both tires come down: a dull thump and a spray of dirt. */
function landing(bus, at, gain = 1, pan = 0) {
  const spray = svf('bp', 0.7); spray.tune(1500);
  let p = 0;
  bus.play(at, 0.7, (t, out, k) => {
    p += (48 + 70 * Math.exp(-t * 28)) / SR;
    const v = (Math.sin(p * TAU) * (Math.exp(-t * 13) + 0.5 * Math.exp(-(((t - 0.07) * 40) ** 2))) * 0.6 + spray(noise[(k * 3 + 777) % noise.length]) * Math.exp(-t * 9) * 0.5) * Math.min(1, t * 400) * gain;
    out[0] = v * (1 - pan); out[1] = v * (1 + pan);
  });
}

function chime(bus, at, notes, gain = 1) {
  notes.forEach((note, i) => { const f = hz(note); bus.play(at + i * 0.075, 1.4, (t, out) => { const v = (Math.sin(TAU * f * t) + 0.4 * Math.sin(TAU * f * 2.756 * t) * Math.exp(-t * 9) + 0.2 * Math.sin(TAU * f * 5.4 * t) * Math.exp(-t * 22)) * Math.exp(-t * 4.2) * Math.min(1, t * 900) * 0.11 * gain; out[0] = v; out[1] = v; }); });
}

function click(bus, at, gain = 1, tone = 2100) {
  const f = svf('bp', 2.4); f.tune(tone);
  bus.play(at, 0.06, (t, out, k) => { const v = f(noise[(k + 4242) % noise.length]) * Math.exp(-t * 130) * 1.1 * gain + Math.sin(TAU * tone * 0.18 * t) * Math.exp(-t * 90) * 0.3 * gain; out[0] = v; out[1] = v; });
}

/** From inside someone's ears to the seat next to them: only a thin, narrow rest of the treble gets out. */
const leakage = (music) => music.copy().mono(0.9).filter('hp', 1500).filter('lp', 6500);

// Sections -------------------------------------------------------------------------------------------------------

const TAIL = 3;
const sections = {
  intro() {
    const total = 14 * BAR + TAIL, n = Math.round(total * SR);
    const c = (i) => i % 4;
    const bars = [
      { c: 0, pad: 0.75, bright: 0.45, sub: 0.7, arp: 0.35 }, { c: 1, pad: 0.85, bright: 0.65, sub: 0.75, arp: 0.5 },
      { c: 2, pad: 0.95, bright: 0.9, sub: 0.6, arp: 0.75, kick: 0.7, hat: 0.4 }, { c: 3, pad: 1, bright: 1.1, bass: 0.7, arp: 0.9, kick: 0.85, hat: 0.7 },
      { c: 0, pad: 1, bright: 1.3, bass: 0.95, arp: 1, kick: 1, clap: 0.8, hat: 1, a: 0, ga: 0.8 }, { c: 1, pad: 1, bright: 1.3, bass: 0.95, arp: 1, kick: 1, clap: 0.8, hat: 1, a: 1, ga: 0.8 },
      ...[2, 3, 0, 1].map((k) => ({ c: k, pad: 0.9, bright: 1, bass: 0.9, arp: 0.9, kick: 0.9, clap: 0.7, hat: 0.9, a: k, ga: 0.8 })),
      { c: 2, pad: 1.05, bright: 1.4, bass: 1, arp: 1.05, kick: 1, clap: 0.9, hat: 1, a: 6, ga: 1.05 }, { c: 3, pad: 1, bright: 1.2, bass: 0.95, arp: 1, kick: 1, clap: 0.8, hat: 1, a: 7, ga: 1 },
      { c: 0, pad: 0.9, bright: 0.8, sub: 0.8, arp: 0.9, hat: 0.5, a: 0, ga: 0.75 }, { c: 1, pad: 0.9, bright: 0.7, sub: 0.8, arp: 0.75, hat: 0.4, a: 1, ga: 0.7 },
    ];
    const music = song(n, bars, 0), leak = leakage(music);
    const master = new Bus(n), room = new Bus(n);
    // Outside, then through the window (14.15 s), along the aisle to her, to him, and back to her game.
    const full = track([[0, 0.9], [13.9, 1], [14.3, 0], [23.2, 0], [23.98, 0.35], [24.05, 1], [26.3, 1], [26.42, 0], [28.7, 0], [28.86, 0.95], [33.6, 0.9]]);
    const thin = track([[14, 0], [14.4, 0.16], [18, 0.4], [21.6, 0.95], [23.6, 1.7], [24.1, 0], [26.38, 0], [26.5, 0.55], [28.6, 0.55], [28.9, 0]]);
    const near = music.copy().filter('lp', track([[0, 18000], [13.4, 18000], [14.2, 380], [23.1, 380], [24.02, 18000], [28.75, 18000], [28.9, 9000], [33.6, 7000]]));
    master.mix(near, full).mix(leak, thin);
    // A little of the bass travels through the seat, too.
    master.mix(music.copy().filter('lp', 160), track([[14, 0], [14.4, 0.16], [23.5, 0.28], [24, 0], [26.4, 0], [26.6, 0.12], [28.7, 0.12], [28.9, 0]]));

    const outside = wind(n, track([[0, 0.02], [4.7, 0.05], [4.85, 0.06], [6.6, 0.16], [7.35, 0.85], [8.1, 0.55], [9.5, 0.12], [9.62, 0.36], [12, 0.34], [13.9, 0.5], [14.12, 0.72], [14.3, 0]]), track([[0, 500], [6.6, 800], [7.3, 2600], [8.6, 1100], [9.6, 1500], [13.8, 1700], [14.15, 2600]]));
    const cabin = wind(n, track([[14.1, 0], [14.3, 0.34], [23.9, 0.3], [24.1, 0.04], [26.36, 0.04], [26.46, 0.38], [28.72, 0.38], [28.9, 0.08], [33.6, 0.06]]), () => 230);
    const wheels = rails(n, 4.8, 14 * BAR, track([[4.8, 0.05], [6.6, 0.2], [7.3, 0.85], [9.4, 0.15], [9.6, 0.5], [14.1, 0.6], [14.3, 0.3], [23.9, 0.26], [24.05, 0.03], [26.38, 0.03], [26.46, 0.4], [28.7, 0.4], [28.86, 0.06], [33.6, 0.05]]));
    master.mix(outside, 0.62).mix(cabin, 1).mix(wheels, 0.8);
    // The horn drops in pitch as the train passes.
    for (const [f, g] of [[311, 1], [370, 0.8], [466, 0.6]]) {
      let p = 0;
      room.play(6.0, 2.2, (t, out) => { const s = 1.07 - 0.13 * smooth(1.05, 1.45, t); p += (f * s) / SR; const e = smooth(0, 0.12, t) * (1 - smooth(1.4, 2.2, t)) * (0.3 + smooth(0.4, 1.3, t)) * 0.06 * g; const v = (Math.sin(p * TAU) + 0.5 * Math.sin(p * TAU * 2) + 0.3 * Math.sin(p * TAU * 3)) * e; const pan = smooth(0.9, 1.6, t); out[0] = v * (0.5 + pan * 0.6); out[1] = v * (1.1 - pan * 0.6); });
    }
    instruments.boom(room, 7.2, 0.5); instruments.boom(room, 9.6, 0.55); instruments.riser(room, 12.4, 1.78, 0.9);
    instruments.boom(room, 14.16, 0.32); instruments.boom(room, 24, 0.42);
    chime(room, 0.15, [62, 69, 76], 0.5);
    click(master, 31.75, 0.4); chime(room, 31.8, [81, 86], 0.34); instruments.riser(room, 31.2, 2.4, 0.4);
    return master.mix(room, 1).mix(reverb(room, { time: 3.4 }), 0.6);
  },

  // She is ready to share; the harmony waits on F and C until the switch flips.
  hold() {
    const bars = [{ c: 2, pad: 0.9, bright: 0.7, sub: 0.75, arp: 0.75, hat: 0.4 }, { c: 3, pad: 0.95, bright: 0.85, sub: 0.75, arp: 0.85, hat: 0.5 }];
    return loop(bars, { cutoff: 9000, air: 0.06, knock: 0.05 });
  },

  drop() {
    const total = 8 * BAR + TAIL, n = Math.round(total * SR);
    const big = { pad: 1.12, bright: 1.6, bass: 1, arp: 1, kick: 1.05, clap: 0.95, hat: 1.05 };
    const bars = [
      { c: 0, ...big, a: 0, b: 0 }, { c: 1, ...big, a: 1, b: 1 }, { c: 2, ...big, a: 2, b: 2 }, { c: 3, ...big, bright: 1.8, a: 3, b: 3, ga: 1.05, gb: 1.05 },
      { c: 0, ...big, bright: 1.9, a: 4, b: 4, ga: 1.1, gb: 1.1 }, { c: 1, ...big, bright: 1.9, a: 5, b: 5, ga: 1.1, gb: 1.1 },
      { c: 2, pad: 1, bright: 1, sub: 0.9, arp: 0.7, a: 6, b: 6, ga: 0.9, gb: 0.9, hat: 0.4 }, { c: 3, pad: 0.95, bright: 0.7, sub: 0.8, arp: 0.6, a: 7, b: 7, ga: 0.75, gb: 0.75, hat: 0.3 },
    ];
    const master = song(n, bars, 0), room = new Bus(n);
    chime(room, 0, [74, 81, 86], 0.9); instruments.boom(room, 0.02, 0.95); instruments.boom(room, 7.2, 0.7);
    instruments.riser(room, 5.4, 1.78, 0.7);
    master.mix(wind(n, track([[0, 0.05], [7.15, 0.06], [7.25, 0.24], [14.3, 0.2], [14.5, 0.07]]), () => 420), 0.7);
    master.mix(rails(n, 0, 8 * BAR, track([[0, 0.05], [7.2, 0.24], [14.3, 0.2], [14.5, 0.08]])), 0.8);
    // The rider passes the window, hops, and jumps over the train at 7.38 s; he lands on the other side 4 s later. See src/race/line.js.
    const ground = track([[5.31, 1], [5.33, 0], [6.49, 0], [6.51, 1], [7.37, 1], [7.39, 0], [11.33, 0], [11.35, 1]]);
    bike(room, 3.6, 14.4, ground, track([[3.6, 0], [4.9, 0.16], [7.15, 0.2], [7.25, 0.5], [8.6, 0.42], [10.7, 0.8], [11.35, 0.62], [13.4, 0.5], [14.35, 0]]), track([[3.6, -0.5], [7.1, 0.35], [7.3, -0.1], [10.7, 0.1], [11, 0]]));
    landing(room, 6.5, 0.22, 0.2); landing(room, 11.34, 0.75);
    return master.mix(room, 0.9).mix(reverb(room, { time: 4.2 }), 0.75);
  },

  // What the page rests on: the same song, seen from the window seat.
  page() {
    const calm = { pad: 0.85, bright: 0.55, sub: 0.7, arp: 0.42, kick: 0.42, hat: 0.4 };
    const bars = [0, 1, 2, 3, 0, 1, 2, 3].map((c, i) => ({ c, ...calm, ...(i < 4 ? { a: i, b: i, ga: 0.62, gb: 0.62 } : i < 6 ? { arp: 0.55 } : { arp: 0.6, b: i, gb: 0.5 }) }));
    return loop(bars, { cutoff: 11000, air: 0.05, knock: 0.07 });
  },
};

/** Folds everything that rings past the end back to the beginning, so that the loop has no seam. */
function loop(bars, { cutoff, air, knock }) {
  const length = bars.length * BAR, n = Math.round(length * SR), lead = Math.round(0.2 * SR);
  const bus = song(lead + n + 5 * SR, bars, 0.2).filter('lp', cutoff);
  bus.mix(rails(bus.l.length, 0.2, 0.2 + length, () => knock));
  const hush = wind(n + SR, () => air, () => 230);
  const out = new Bus(n + SR / 2);
  for (const side of ['l', 'r']) {
    const round = new Float32Array(n);
    for (let i = 0; i < bus.l.length; i++) round[(i - lead + n) % n] += bus[side][i];
    for (let i = 0; i < n; i++) { const u = Math.min(1, i / SR); round[i] += hush[side][i] * Math.sqrt(u) + (u < 1 ? hush[side][i + n] * Math.sqrt(1 - u) : 0); }
    for (let i = 0; i < out.l.length; i++) out[side][i] = round[(i - SR / 4 + n) % n];
  }
  return out;
}

const loudness = { intro: 0.86, hold: 0.78, drop: 0.78, page: 0.86 };
const work = join(tmpdir(), `duophonic-${process.pid}`);
mkdirSync(work, { recursive: true }); mkdirSync(`${root}public/audio`, { recursive: true });
for (const [name, render] of Object.entries(sections)) {
  if (only && only !== name) continue;
  seed = 1234;
  const bus = render();
  if (name === 'intro' || name === 'drop') bus.filter('hp', 26);
  const pcm = Buffer.alloc(bus.l.length * 4);
  let peak = 0;
  const shape = (x) => { const y = x * 0.92 * loudness[name]; const v = Math.abs(y) < 0.6 ? y : Math.sign(y) * (0.6 + 0.36 * Math.tanh((Math.abs(y) - 0.6) / 0.36)); peak = Math.max(peak, Math.abs(v)); return Math.round(v * 32000); };
  const fade = (i) => Math.min(1, name === 'intro' || name === 'drop' ? (bus.l.length - i) / (SR * 0.5) : 1);
  for (let i = 0; i < bus.l.length; i++) { pcm.writeInt16LE(shape(bus.l[i]) * fade(i), i * 4); pcm.writeInt16LE(shape(bus.r[i]) * fade(i), i * 4 + 2); }
  const head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + pcm.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(2, 22);
  head.writeUInt32LE(SR, 24); head.writeUInt32LE(SR * 4, 28); head.writeUInt16LE(4, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(pcm.length, 40);
  writeFileSync(join(work, `${name}.wav`), Buffer.concat([head, pcm]));
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', join(work, `${name}.wav`), '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', `${root}public/audio/${name}.m4a`]);
  // The start of the same file, not encoded again: the film switches from one to the other while they play.
  if (name === 'intro') execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', `${root}public/audio/intro.m4a`, '-t', '7.8', '-c', 'copy', '-movflags', '+faststart', `${root}public/audio/opening.m4a`]);
  console.log(name, `${(bus.l.length / SR).toFixed(2)} s`, `peak ${peak.toFixed(2)}`);
}
rmSync(work, { recursive: true });
