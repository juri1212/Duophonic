// Renders the stills that stand in for the film while it loads (public/images/title*.webp and hero*.webp).
//
//   node tools/build-stills.mjs     then open the address it prints in a browser with WebGL
//
// They are the first frame of the title and of the hero, cut wider than any one window shows. The styles under
// "Stills" in src/styles.css lay them out like the camera frames the live picture, so that the film takes over
// without a jump. Run this again after changing titleShot, heroShot or anything they show.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));

/**
 * `cut` is the part of the picture plane in the still: left, top, width and height from the point the camera looks at,
 * where 1 is the height that the shot's own field of view covers. The same numbers are in the styles.
 * `like` is the aspect ratio of a typical window, `zoom` how much wider than the shot the camera frames there: blur and
 * plankton are sized by the window.
 */
const stills = [
  { name: 'title', mode: 'title', cut: [-1.62, -0.345, 2.7, 1.145], scale: 1000, like: 1.6, zoom: 1 },
  { name: 'title-tall', mode: 'title', cut: [-0.43, -0.655, 1.26, 2.185], scale: 720, like: 0.46, zoom: 1.97 },
  { name: 'hero', mode: 'hero', cut: [-1.89, -0.59, 2.7, 1.115], scale: 1000, like: 1.6, zoom: 1 },
  { name: 'hero-tall', mode: 'hero', cut: [-0.61, -1.515, 1.22, 1.895], scale: 720, like: 0.46, zoom: 1.73 },
];

/** Runs in the browser. */
async function shoot(stills) {
  const { Stage } = await import('/src/film/stage.js');
  const { END } = await import('/src/film/time.js');
  const { shapes } = await import('/src/shapes/index.js');
  const canvas = document.querySelector('canvas'), stage = new Stage(canvas), { post, camera } = stage;
  const offset = camera.setViewOffset, rad = Math.PI / 360;
  stage.resize(1600, 1000, 1);
  await stage.load('/', shapes());
  await stage.whole;
  // Vignette and fringes belong to the window; the styles add the first and nobody misses the second. Grain only costs bytes.
  const { uVignette, uGrain, uShift } = post.finalPass.uniforms;
  uVignette.value = uGrain.value = 0;
  const render = post.render.bind(post);
  for (const { name, mode, cut: [x, y, w, h], scale, like, zoom } of stills) {
    // Twice the size, for edges as fine as on a dense display.
    stage.resize(w * scale, h * scale, 2);
    // The shot as it is on a wide window; the cut replaces what that window would show of it.
    stage.aspect = 1.6;
    camera.setViewOffset = camera.clearViewOffset = () => offset.call(camera, 1.6, 1, x + 0.8, y + 0.5, w, h);
    stage.whale.pointScale.value = 2 * scale * zoom * 1.3;
    const blur = (like * zoom) / w;
    post.lensPass.uniforms.uMax.value = 0.016 * blur;
    post.render = (scene, view, state) => {
      const { fov } = view;
      uShift.value = 0;
      // Contact shadows are measured with the field of view of the whole picture.
      view.fov = Math.atan(Math.tan(fov * rad) * h) / rad;
      render(scene, view, { ...state, aperture: state.aperture * blur });
      view.fov = fov;
    };
    stage.render(mode, 0, mode === 'hero' ? END : 0, { groove: { her: 0, him: 0 }, idle: 0 });
    const picture = await new Promise((resolve) => { canvas.toBlob(resolve); });
    await fetch(`/still/${name}`, { method: 'POST', body: picture });
  }
  document.title = 'done';
  await fetch('/still/', { method: 'POST' });
}

const server = await createServer({
  root, logLevel: 'warn',
  plugins: [{
    name: 'stills',
    configureServer: ({ middlewares }) => {
      middlewares.use('/still', async (request, response) => {
        if (request.method !== 'POST') {
          response.setHeader('Content-Type', 'text/html');
          // The fonts are for the lettering on the train.
          const fonts = ['unbounded', 'figtree'].map((font) => `<link rel="stylesheet" href="/node_modules/@fontsource-variable/${font}/wght.css">`).join('');
          response.end(`<!doctype html><title>Rendering</title>${fonts}<canvas></canvas><script type="module">(${shoot})(${JSON.stringify(stills)})</script>`);
          return;
        }
        const name = request.url.slice(1), chunks = [];
        for await (const chunk of request) chunks.push(chunk);
        const still = stills.find((each) => each.name === name);
        if (still) {
          const [,, w, h] = still.cut;
          const file = await sharp(Buffer.concat(chunks)).resize(Math.round(w * still.scale), Math.round(h * still.scale)).webp({ quality: 80, effort: 6 }).toBuffer();
          writeFileSync(`${root}public/images/${name}.webp`, file);
          console.log(name, `${Math.round(file.length / 1024)} KB`);
        }
        response.end();
        if (!name) { await server.close(); process.exit(); }
      });
    },
  }],
});
await server.listen();
console.log(`Open ${server.resolvedUrls.local[0]}still in a browser.`);
