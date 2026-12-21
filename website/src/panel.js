const icon = (body, box = 24) => `<svg viewBox="0 0 ${box} ${box}" aria-hidden="true">${body}</svg>`;
const mark = '<path fill="currentColor" d="M472 226V200Q472 174 490 152L500 140Q512 126 524 140L534 152Q552 174 552 200V226ZM472 244h80v46h-80zM472 308h80v72h-80z"/><rect fill="currentColor" x="412" y="360" width="200" height="170" rx="60"/><path fill="none" stroke="currentColor" stroke-width="52" d="M512 530V552C512 626 322 600 322 672V740M512 530V552C512 626 702 600 702 672V740"/><path fill="currentColor" fill-rule="evenodd" d="M322 684A80 80 0 0 1 402 764V808A80 80 0 0 1 242 808V764A80 80 0 0 1 322 684ZM322 778A34 34 0 1 0 322 846A34 34 0 1 0 322 778ZM702 684A80 80 0 0 1 782 764V808A80 80 0 0 1 622 808V764A80 80 0 0 1 702 684ZM702 778A34 34 0 1 0 702 846A34 34 0 1 0 702 778Z"/>';
export const markIcon = `<svg viewBox="190 110 644 800" aria-hidden="true">${mark}</svg>`;

const icons = {
  max: icon('<path d="M5 14v-2.4a7 7 0 0 1 14 0V14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><rect x="3.4" y="12.6" width="5" height="7.6" rx="2.3" fill="currentColor"/><rect x="15.6" y="12.6" width="5" height="7.6" rx="2.3" fill="currentColor"/>'),
  buds: icon('<path fill="currentColor" d="M7.4 5.2a3.5 3.5 0 0 0-1.2 6.8c.5.2.9.6.9 1.2v5a1.3 1.3 0 0 0 2.6 0V9.4c0-2.4-.6-4.2-2.3-4.2ZM16.6 5.2a3.5 3.5 0 0 1 1.2 6.8c-.5.2-.9.6-.9 1.2v5a1.3 1.3 0 0 1-2.6 0V9.4c0-2.4.6-4.2 2.3-4.2Z"/>'),
  sound: icon('<path fill="currentColor" d="M4 9.6v4.8c0 .5.4.9.9.9h2.5l3.7 3.1c.5.4 1.2 0 1.2-.6V6.2c0-.6-.7-1-1.2-.6L7.4 8.7H4.9c-.5 0-.9.4-.9.9Z"/><path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" d="M15 9.3a4 4 0 0 1 0 5.4M17.5 7a7.3 7.3 0 0 1 0 10"/>'),
  wave: icon('<path fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" d="M4 10.5v3M7.2 8v8M10.4 4.8v14.4M13.6 7v10M16.8 9v6M20 10.8v2.4"/>'),
};

/**
 * The app's menu bar panel, rebuilt for the web: a switch and two outputs with their own volume.
 * Calls `onChange({ on, volumes })` whenever someone uses it.
 */
export function createPanel({ devices, on = false, onChange = () => {} }) {
  const root = document.createElement('div');
  root.className = 'panel';
  root.innerHTML = `
    <div class="panel-head">
      <span class="panel-app">${markIcon}</span>
      <span class="panel-text"><b>Audio Sharing</b><small data-status></small></span>
      <button class="switch" type="button" role="switch" aria-checked="false" aria-label="Audio Sharing"><i></i></button>
    </div>
    <div class="panel-plate">
      ${devices.map((device, i) => `
        ${i ? '<div class="panel-sync"><span data-sync></span></div>' : ''}
        <div class="panel-device">
          <span class="panel-badge">${icons[device.icon]}</span>
          <span class="panel-text"><b>${device.name}</b><small>Output ${i + 1} · ${i ? 'Drift corrected' : 'Clock source'}</small></span>
        </div>
        <label class="volume"><span class="hidden">Volume of ${device.name}</span>${icons.sound}<input type="range" min="0" max="100" value="${device.volume}"></label>`).join('')}
    </div>`;
  const button = root.querySelector('.switch'), inputs = [...root.querySelectorAll('input')];
  const panel = {
    root, button, inputs, on,
    get volumes() { return inputs.map((input) => input.value / 100); },
    set(value, silent = false) {
      panel.on = value;
      button.setAttribute('aria-checked', value);
      root.classList.toggle('is-on', value);
      root.querySelector('[data-status]').textContent = value ? 'Playing on both outputs' : 'Play on two outputs at once';
      root.querySelector('[data-sync]').innerHTML = value ? `${icons.wave}In Sync` : 'Not Sharing';
      if (!silent) onChange(panel);
    },
  };
  button.addEventListener('click', () => panel.set(!panel.on));
  for (const input of inputs) {
    const paint = () => input.parentElement.style.setProperty('--level', input.value / 100);
    input.addEventListener('input', () => { paint(); onChange(panel); });
    paint();
  }
  panel.set(on, true);
  return panel;
}
