/**
 * Works out the shapes of the landscape, the coach and the game next to the page, which stays free to load and to react meanwhile.
 * Returns a promise for each of them. Where that isn't possible, the page does it itself.
 */
export function shapes() {
  const names = ['outside', 'coach', 'game'], done = {}, failed = {};
  const parts = Object.fromEntries(names.map((name) => [name, new Promise((resolve, reject) => { done[name] = resolve; failed[name] = reject; })]));
  for (const part of Object.values(parts)) part.catch(() => {});
  const here = () => import('./make.js').then(({ make }) => { for (const name of names) done[name](make[name]()); }).catch((error) => { for (const name of names) failed[name](error); });
  try {
    // The built page starts it in its head already, see vite.config.js.
    const worker = window.early ?? new Worker(new URL('./worker.js', import.meta.url), { type: 'module', name: 'shapes' });
    window.early = null;
    let left = names.length;
    worker.onmessage = ({ data: { name, result } }) => { done[name](result); if (--left === 0) worker.terminate(); };
    worker.onerror = () => { worker.terminate(); here(); };
    if (worker.failed) worker.onerror();
    else for (const name of names) worker.postMessage(name);
  } catch { here(); }
  return parts;
}
