import * as THREE from 'three';

/** A geometry as plain arrays, which can go from the worker to the page without being copied. */
export function pack(geometry) {
  if (!geometry.boundingSphere) geometry.computeBoundingSphere();
  const { attributes, index, boundingSphere: { center, radius } } = geometry;
  return {
    attributes: Object.entries(attributes).map(([name, { array, itemSize }]) => [name, array, itemSize]),
    index: index?.array, sphere: [...center.toArray(), radius],
  };
}

export function unpack({ attributes, index, sphere: [x, y, z, radius] }) {
  const geometry = new THREE.BufferGeometry();
  for (const [name, array, size] of attributes) geometry.setAttribute(name, new THREE.BufferAttribute(array, size));
  if (index) geometry.setIndex(new THREE.BufferAttribute(index, 1));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(x, y, z), radius);
  return geometry;
}
