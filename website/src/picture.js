import * as THREE from 'three';

/** Loads a picture as a texture. The browser decodes it away from the main thread, so the page keeps running meanwhile. */
export async function loadPicture(url, { srgb = true, repeat = false, anisotropy = 1 } = {}) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  const image = await createImageBitmap(await response.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const texture = new THREE.Texture(image);
  texture.flipY = false;
  if (srgb) texture.colorSpace = THREE.SRGBColorSpace;
  if (repeat) texture.wrapS = THREE.RepeatWrapping;
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;
  // The graphics memory has its own copy from then on.
  texture.onUpdate = () => { image.close(); texture.onUpdate = null; };
  return texture;
}
