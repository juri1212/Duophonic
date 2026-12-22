import '@fontsource-variable/unbounded/wght.css';
import '@fontsource-variable/figtree/wght.css';
import { BEAT, END, FLIP, clamp, smooth } from './film/time.js';
import { createPanel } from './panel.js';
import { Sound } from './sound.js';
import { createVoices } from './voices.js';

const $ = (selector) => document.querySelector(selector);
const html = document.documentElement;
const base = import.meta.env.BASE_URL;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const sound = new Sound(base);
const canvas = $('#film');

// `t` counts seconds since the film started. It holds still in film time while the switch waits for someone.
const film = { mode: 'title', origin: 0, dropAt: Infinity, hero: 0, stage: null, ready: false, waking: false, queued: null, link: null, paused: 0 };
const seconds = () => performance.now() / 1000;
/** The film takes over from a still of its first frame: it stands for a moment, then gathers speed. */
const wake = (t) => { const over = 2.6, u = clamp((t - 0.45) / over); return over * (u ** 3 - u ** 4 / 2) + Math.max(0, t - 0.45 - over); };
const params = new URLSearchParams(location.search);

const captions = [
  [0.9, 4.5, 'Friday, 19:42. The last train north.'], [9.9, 13.2, '288 km/h, and hardly a sound inside.'], [15.6, 19.6, 'Coach 2, seats 41 and 42'],
  [24.2, 26.3, 'Her new game sounds incredible.'], [26.6, 28.6, 'He can’t hear any of it.'], [29, 31.6, 'She knows a switch for that.'],
];

function screen(name) {
  html.classList.remove('at-title', 'at-film', 'at-page');
  html.classList.add(`at-${name}`);
  for (const node of document.querySelectorAll('[data-page]')) node.inert = name !== 'page';
  $('#title').inert = name !== 'title';
  $('#film-ui').inert = name !== 'film';
}

// Loading ---------------------------------------------------------------------------------------------------------

let loading;
function load() {
  loading ??= (async () => {
    const { Stage } = await import('./film/stage.js');
    const stage = new Stage(canvas);
    film.stage = stage;
    fit();
    await stage.load(base, (part) => progress(part * 0.92));
    progress(1);
    film.origin = film.hero = seconds();
    film.ready = film.waking = true;
    html.classList.add('film-ready');
    if (film.queued) begin(film.queued);
  })().catch((error) => {
    console.warn('The film can’t play here.', error);
    html.classList.add('no-film');
    film.stage = null;
    if (film.mode === 'title') toPage();
  });
  return loading;
}

function progress(part) {
  html.style.setProperty('--progress', part);
  const label = $('[data-loading]');
  label.textContent = part < 1 ? `Loading the scenery, ${Math.round(part * 100)}%` : 'Best with headphones on';
}

// The film --------------------------------------------------------------------------------------------------------

function begin({ muted = false } = {}) {
  if (!film.ready) {
    film.queued = { muted };
    $('[data-loading]').textContent = 'Starting as soon as the scenery is here';
    return;
  }
  film.queued = null;
  Object.assign(film, { mode: 'film', waking: false, dropAt: Infinity, shared: false, solo: false, link: null });
  hear();
  filmPanel.set(false, true);
  if (!muted) setSound(true); else setSound(false);
  film.origin = seconds() + 0.12;
  follow();
  screen('film');
  window.scrollTo(0, 0);
}

/** Starts the soundtrack at the point where the film is now. */
function follow() {
  if (!sound.context || !sound.on) return;
  const t = seconds() - film.origin;
  if (film.mode === 'film') sound.at(filmTime(t) + (t >= FLIP && t < film.dropAt ? t - FLIP : 0), t < film.dropAt);
  else if (film.mode === 'hero' && !sound.page) sound.rest();
  film.link = seconds() - sound.now;
}

/** Nobody nods or sways. */
const still = { groove: { her: 0, him: 0 }, idle: 0 };
const filmTime = (t) => (t < film.dropAt ? Math.min(t, FLIP - 0.001) : FLIP + t - film.dropAt);

function flip() {
  if (film.mode !== 'film' || film.dropAt < Infinity) return;
  const t = seconds() - film.origin;
  // His ear opens at once; the music answers on the next beat.
  film.shared = true; film.solo = false; hear();
  film.dropAt = Math.ceil((t + 0.03) / BEAT) * BEAT;
  if (sound.context && sound.on) sound.drop(sound.now + film.dropAt - t);
  sound.tick(true);
}

function toPage() {
  const fromFilm = film.mode === 'film';
  Object.assign(film, { mode: 'hero', waking: false, hero: seconds(), queued: null, solo: false });
  hear();
  if (sound.context && sound.on && !(fromFilm && sound.page && filmTime(seconds() - film.origin) >= END)) sound.rest(1.2);
  screen('page');
  // Leave the focus where the page starts for keyboards and screen readers.
  if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
}

const filmPanel = createPanel({
  devices: [{ name: 'Her AirPods Max', icon: 'max', volume: 74 }, { name: 'His AirPods Pro', icon: 'buds', volume: 58 }],
  onChange: (panel) => { if (panel.on) flip(); else panel.set(true, true); },
});
$('[data-film-panel]').append(filmPanel.root);

const ui = { caption: $('[data-caption]'), toast: $('[data-toast]'), panel: $('[data-film-panel]'), cursor: $('[data-cursor]'), p1: $('[data-tag=p1]'), p2: $('[data-tag=p2]') };
const bars = $('.bar');
const say = (node, text) => {
  if (text && node.textContent !== text) node.textContent = text;
  node.classList.toggle('show', !!text);
};

function place(node, [x, y], show, text) {
  if (show) {
    const { innerWidth: w, innerHeight: h } = window;
    const span = node.lastElementChild;
    if (span.textContent !== text) span.textContent = text;
    const half = node.offsetWidth / 2 + 12;
    node.style.transform = `translate(${Math.min(w - half, Math.max(half, x * w))}px, ${Math.max(h * 0.16, y * h)}px) translate(-50%, -100%)`;
  }
  node.classList.toggle('show', show);
}

function overlay(t, T) {
  const stage = film.stage, waiting = t < film.dropAt;
  say(ui.caption, captions.find(([from, to]) => T > from && T < to)?.[2] ?? (waiting && T > 32.3 ? (matchMedia('(hover: none)').matches ? 'Tap the switch' : 'Flip the switch, or press Enter') : ''));
  say(ui.toast, T > FLIP + 0.25 && T < FLIP + 2.3 ? 'Player two has joined' : '');

  const her = stage.project(-0.33, 2.66, -0.55), him = stage.project(-0.33, 2.7, -1.04);
  place(ui.p1, her, T > 22 && T < 25.9, T < 24 ? 'AirPods Max' : 'AirPods Max, turned up');
  place(ui.p2, him, (T > 22.3 && T < 23.9) || (T > 26.7 && T < 28.6), T < 24 ? 'AirPods Pro' : 'AirPods Pro, hears the train');

  const open = T >= 31.8 && T < FLIP + 0.05 || (!waiting && T < FLIP + 0.05);
  if (open) {
    const { topLeft, bottomRight } = stage.display(), { innerWidth: w, innerHeight: h } = window;
    const left = topLeft[0] * w, top = topLeft[1] * h, width = (bottomRight[0] - topLeft[0]) * w, height = (bottomRight[1] - topLeft[1]) * h;
    const tall = ui.panel.offsetHeight, small = width < 720, beside = small && w > h * 1.1;
    let scale, x, y;
    if (beside) {
      // Phone held sideways: next to the display.
      scale = Math.min(1, (w - left - width - 28) / 320, (h * 0.76) / tall);
      x = left + width + 14; y = (h - tall * scale) / 2;
    } else if (small) {
      // Upright: below the display.
      scale = Math.min(1.08, (w - 32) / 320);
      x = (w - 320 * scale) / 2; y = Math.min(top + height + 14, h - tall * scale - h * 0.2);
    } else {
      // Below the app's icon in the menu bar of the display.
      scale = Math.max(0.86, Math.min(1.5, (height * 0.74) / tall, width / 1000));
      x = Math.min(left + width * 0.863 - 160 * scale + 40, left + width - 320 * scale - 8); y = top + height * 0.052;
    }
    ui.panel.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
    if (!ui.panel.classList.contains('show')) { ui.panel.classList.add('show'); filmPanel.button.focus({ preventScroll: true }); }

    // Nobody there? Then her hand does it.
    const wait = waiting ? t - FLIP : -1, go = smooth(4.4, 5.7, wait);
    ui.cursor.classList.toggle('show', wait > 4.2);
    if (wait > 4.2) {
      const box = filmPanel.button.getBoundingClientRect(), from = [left + width * 0.42, top + height * 0.72];
      ui.cursor.style.transform = `translate(${from[0] + (box.x + box.width * 0.42 - from[0]) * go}px, ${from[1] + (box.y + box.height * 0.4 - from[1]) * go}px)`;
      if (wait > 6) filmPanel.set(true);
    }
  } else { ui.panel.classList.remove('show'); ui.cursor.classList.remove('show'); }
}

function fit() {
  const { stage } = film;
  if (!stage) return;
  const box = canvas.getBoundingClientRect();
  if (!box.width) return;
  stage.resize(box.width, box.height, ratio);
}

/**
 * The sound's clock, read once per frame. Some outputs move it on in large steps; between two of them it is carried on
 * here, or the picture would jump back and forth. It counts as stalled when no step comes for a while.
 */
const clock = { read: -1, at: 0 };
function hearing() {
  const { now } = sound, at = seconds();
  if (now !== clock.read) { clock.read = now; clock.at = at; }
  const since = at - clock.at;
  return { now: now + Math.min(since, 0.3), stalled: since > 0.3 };
}

// Start with what the display asks for, then settle on what the graphics can do.
let ratio = Math.min(devicePixelRatio, 1.6) * (Math.min(innerWidth, innerHeight) < 600 ? 0.85 : 1);
let slow = 0, frames = 0, strikes = 0, last = 0, seen = true;
const pointer = [0, 0];

function frame(now) {
  requestAnimationFrame(frame);
  const delta = now - last; last = now;
  voices.frame(now / 1000);
  const { stage } = film;
  if (!film.ready || !stage || document.hidden) return;

  // The soundtrack keeps the time: when it stalls, the film waits.
  if (film.mode === 'film' && film.link !== null && sound.context) {
    const heard = hearing(), drift = seconds() - heard.now - film.link;
    const step = heard.stalled || Math.abs(drift) > 0.05 ? drift : drift * 0.02;
    film.origin += step; film.link += step;
  }
  if (film.mode === 'hero' && !seen) return;

  if (delta < 100) {
    frames++; slow += delta;
    if (frames === 24) {
      const average = slow / frames; frames = slow = 0;
      const least = Math.min(0.62, devicePixelRatio);
      // A single hiccup doesn't count.
      strikes = average > 21 ? strikes + 1 : 0;
      if (strikes > 1 && ratio > least) { ratio = Math.max(least, ratio * (average > 34 ? 0.72 : 0.86)); fit(); }
    }
  }

  stage.pointer[0] += (pointer[0] - stage.pointer[0]) * 0.05;
  stage.pointer[1] += (pointer[1] - stage.pointer[1]) * 0.05;
  const wide = stage.aspect > 1.1, room = wide ? [0.2, 0.03] : [0, 0.3];
  if (film.mode === 'title') {
    stage.shift = wide ? [0.1, -0.2] : [-0.16, -0.2]; stage.matte = 0;
    stage.render('title', 0, wake(seconds() - film.origin));
  } else if (film.mode === 'film') {
    const t = Math.max(0, seconds() - film.origin), T = filmTime(t);
    if (T >= END) { toPage(); film.hero = seconds() - (T - END); return; }
    const make = smooth(49.8, 52.6, T);
    // On a phone the display moves aside, so that the panel fits next to it.
    const aside = !wide ? [0, -0.17] : innerHeight < 560 ? [-0.16, 0] : null;
    stage.shift = aside && T >= 28.8 && T < FLIP ? aside.map((v) => v * smooth(28.8, 31.2, T)) : room.map((v) => v * make);
    stage.matte = ((2 * bars.offsetHeight) / innerHeight) * (1 - make);
    const black = T < 0.8 ? 1 - T / 0.8 : 0;
    // One short flash of teal as the sound arrives.
    const flash = T >= FLIP ? 0.55 * Math.exp(-(T - FLIP) * 9) : 0;
    const { screen } = stage.render('film', T, t < film.dropAt ? t : T, { groove: { her: (T > 14 ? 1 : 0.4) * (1 - make), him: smooth(FLIP + 0.6, FLIP + 2, T) * (1 - make) }, idle: 1 - make, fade: flash ? [0.5, 1, 0.96, flash] : [0.01, 0.03, 0.04, black] });
    if (film.solo !== (screen && !film.shared)) { film.solo = !film.solo; hear(); }
    overlay(t, T);
  } else {
    stage.shift = room; stage.matte = 0;
    const since = film.waking ? wake(seconds() - film.hero) : seconds() - film.hero;
    // The two of them came to rest as the film ended. On the page they hold still and only blink.
    stage.render('hero', since, END + since, still);
  }
}

// Sound -----------------------------------------------------------------------------------------------------------

function setSound(on) {
  if (on) sound.load();
  sound.set(on);
  hear();
  const button = $('[data-sound]');
  button.setAttribute('aria-pressed', on);
  $('[data-sound-label]').textContent = on ? 'on' : 'off';
  $('[data-try-sound]').textContent = on ? 'Turn the sound off' : 'Turn the sound on';
  hint();
}

function toggleSound() {
  const on = !(sound.on && sound.context);
  setSound(on);
  if (on) sound.load().then(follow);
}

$('[data-sound]').addEventListener('click', toggleSound);
$('[data-try-sound]').addEventListener('click', toggleSound);

// The panel to try ------------------------------------------------------------------------------------------------

let trying = false;
const tryPanel = createPanel({
  on: true,
  devices: [{ name: 'Your left ear', icon: 'max', volume: 72 }, { name: 'Your right ear', icon: 'buds', volume: 54 }],
  onChange: (panel) => { if (panel.on !== tried) { tried = panel.on; sound.tick(panel.on); } hint(); hear(); },
});
let tried = true;
$('[data-try-panel]').append(tryPanel.root);

/** Which ear hears what. While the film looks at her display, the sound is only on the right, until the switch shares it. */
function hear() {
  if (film.solo) { sound.split([0, 1], 0.012); return; }
  const [left, right] = tryPanel.volumes;
  sound.split(trying ? [left, tryPanel.on ? right : 0] : null);
}

function hint() {
  if (!tryPanel) return;
  $('[data-try-hint]').textContent = !(sound.on && sound.context) ? '' : tryPanel.on ? 'Both ears play. Turn the switch off and listen to what happens on the right.' : 'Only the left ear plays. That’s how it was for him, too.';
}

const voices = createVoices($('[data-voices]'), sound, tryPanel);

// Wiring ----------------------------------------------------------------------------------------------------------

for (const button of document.querySelectorAll('[data-start]')) button.addEventListener('click', () => begin({ muted: button.dataset.start === 'muted' }));
for (const button of document.querySelectorAll('[data-skip]')) button.addEventListener('click', toPage);
$('[data-replay]').addEventListener('click', () => {
  window.scrollTo(0, 0);
  sound.stop();
  if (!film.ready) { screen('title'); film.mode = 'title'; film.origin = seconds(); }
  load();
  begin();
});

// Moving the mouse over the menu takes the mark back from the keyboard.
$('.menu').addEventListener('pointermove', (event) => { if (event.target.closest('button')) $('.menu :focus-visible')?.blur(); });

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && film.mode !== 'hero') { toPage(); return; }
  if (film.mode === 'title' && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
    // Move on from the marked item: the focused one, else the hovered one, else the first.
    const items = [...$('.menu').children], at = Math.max(0, items.indexOf($('.menu :focus-visible') ?? $('.menu button:hover')));
    items[(at + (event.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length].focus();
    event.preventDefault();
  } else if (film.mode === 'title' && event.key === 'Enter' && document.activeElement === document.body) $('.menu button:hover, .menu:not(:has(button:hover)) button:first-child').click();
  else if (film.mode === 'film' && event.key === 'Enter' && document.activeElement !== filmPanel.button && ui.panel.classList.contains('show')) filmPanel.set(true);
});

addEventListener('pointermove', (event) => { pointer[0] = event.clientX / innerWidth - 0.5; pointer[1] = event.clientY / innerHeight - 0.5; }, { passive: true });
new ResizeObserver(fit).observe(canvas);

document.addEventListener('visibilitychange', () => {
  if (document.hidden) { film.paused = seconds(); film.silent = !sound.running; sound.context?.suspend(); return; }
  // Also while the sound is off: the film follows its clock either way.
  sound.context?.resume();
  const gap = seconds() - film.paused;
  film.hero += gap;
  if (film.silent || film.link === null) { film.origin += gap; if (film.link !== null) film.link += gap; }
});

const header = () => $('.nav').classList.toggle('over', scrollY > 12);
addEventListener('scroll', header, { passive: true });
header();

new IntersectionObserver(([entry]) => { seen = entry.isIntersecting; }).observe($('#top'));
new IntersectionObserver(([entry]) => { $('[data-sound]').classList.toggle('away', !entry.isIntersecting); }, { threshold: 0.2 }).observe($('#top'));
new IntersectionObserver(([entry]) => { trying = entry.isIntersecting; voices.active = trying; hear(); }, { threshold: 0.35 }).observe($('#try'));
new IntersectionObserver((entries) => { for (const entry of entries) if (entry.isIntersecting) entry.target.classList.add('seen'); }, { threshold: 0.2 }).observe($('.line'));

film.origin = seconds();
if (html.classList.contains('at-page')) {
  film.mode = 'hero'; film.hero = seconds();
  screen('page');
  if (!calm) requestIdleCallback?.(load) ?? setTimeout(load, 800);
} else {
  screen('title');
  load();
  sound.load();
}
requestAnimationFrame(frame);

if (params.has('t')) {
  // For checking single moments: ?t=25 starts there.
  load().then(() => { begin({ muted: true }); film.origin = seconds() - Number(params.get('t')); });
}
if (import.meta.env.DEV) window.duophonic = { film, sound, filmPanel, begin, toPage, seconds, get ratio() { return ratio; } };
