// Prepares the two sky panoramas (public/sky/*.avif) from Poly Haven captures (CC0).
//
//   node tools/build-skies.mjs
//
// Only the half above the horizon is kept; the sea and its haze cover the rest.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = fileURLToPath(new URL('..', import.meta.url));
const skies = { golden: 'kloppenheim_06_puresky', dusk: 'belfast_sunset_puresky' };

for (const [name, id] of Object.entries(skies)) {
  const file = `${root}.work/cache/${id}.jpg`;
  if (!existsSync(file)) {
    mkdirSync(`${root}.work/cache`, { recursive: true });
    const response = await fetch(`https://dl.polyhaven.org/file/ph-assets/HDRIs/extra/Tonemapped%20JPG/${id}.jpg`);
    if (!response.ok) throw new Error(`${id}: ${response.status}`);
    writeFileSync(file, Buffer.from(await response.arrayBuffer()));
  }
  mkdirSync(`${root}public/sky`, { recursive: true });
  const out = `${root}public/sky/${name}.avif`;
  await sharp(file, { limitInputPixels: false })
    .extract({ left: 0, top: 0, width: 8192, height: 2048 })
    .resize(4096, 1024, { fit: 'fill' })
    .avif({ quality: 72, effort: 6, chromaSubsampling: '4:4:4' })
    .toFile(out);
  console.log(name, `${Math.round(readFileSync(out).length / 1024)} KB`);
}
