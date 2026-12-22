/** Two lines that leave one cable: what each ear hears, drawn across the page. */
export function createVoices(canvas, sound, panel) {
  const c = canvas.getContext('2d');
  const data = [new Float32Array(1024), new Float32Array(1024)];
  const levels = [0, 0];
  let split = 1, width = 0, height = 0;
  const colors = ['#19c9c0', '#ff7a50'];
  new ResizeObserver(() => {
    const ratio = Math.min(devicePixelRatio, 2);
    width = canvas.clientWidth; height = canvas.clientHeight;
    canvas.width = width * ratio; canvas.height = height * ratio;
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    voices.dirty = true;
  }).observe(canvas);

  const voices = {
    active: false, dirty: true,
    frame(time) {
      if ((!voices.active && !voices.dirty) || !width) return;
      voices.dirty = false;
      split += ((panel.on ? 1 : 0) - split) * 0.09;
      c.clearRect(0, 0, width, height);
      const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
      const middle = height * 0.5, gap = Math.min(170, height * 0.24) * split, fork = width * 0.06, reach = Math.min(380, width * 0.4);
      [1, 0].forEach((i) => {
        const heard = sound.wave(i, data[i]);
        levels[i] += ((i && !panel.on ? 0 : panel.volumes[i]) - levels[i]) * 0.12;
        const loud = levels[i];
        c.beginPath();
        for (let x = 0; x <= width + 4; x += 3) {
          const u = Math.min(1, Math.max(0, (x - fork) / reach)), s = u * u * (3 - 2 * u);
          let w;
          if (heard) {
            const k = 4 + (x / width) * 900;
            w = 0; for (let j = -3; j <= 3; j++) w += data[i][(k + j) | 0]; w = (w / 7) * 3.4 / Math.max(0.25, loud ** 1.6);
          } else {
            const t = still ? 0 : time;
            w = (Math.sin(x * 0.021 - t * 3.1) * 0.5 + Math.sin(x * 0.047 + t * 2.3) * 0.28 + Math.sin(x * 0.0083 - t * 1.3) * 0.4) * 0.5 * (0.65 + 0.35 * Math.sin(x * 0.004 - t * 0.9));
          }
          c.lineTo(x, middle + (i ? 1 : -1) * gap * s + w * Math.min(62, height * 0.2) * loud * s);
        }
        c.lineWidth = 3.5; c.lineJoin = 'round'; c.strokeStyle = colors[i];
        c.globalAlpha = i ? 0.25 + 0.75 * split : 1;
        c.stroke();
      });
      c.globalAlpha = 1;
    },
  };
  return voices;
}
