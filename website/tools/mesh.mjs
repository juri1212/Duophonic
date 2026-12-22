// What both people need to be reshaped: small math, and normals that follow a new shape. Used by build-characters.mjs, her.mjs and him.mjs.
import * as THREE from 'three';

export const V = (x, y, z) => new THREE.Vector3(x, y, z);

export const smooth = (a, b, x) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };

export const inBox = (u, v, [left, top, right, bottom]) => u > left && u < right && v > top && v < bottom;

/** 1 at a point, fading out over the distances `s`. */
export const near = (p, [x, y, z], s) => Math.exp(-(((p.x - x) / s[0]) ** 2) - ((p.y - y) / s[1]) ** 2 - ((p.z - z) / s[2]) ** 2);

/** Random numbers that are the same on every run. */
export function dice(seed) {
  return () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
}

/** A curve through points, as positions at equal steps. */
export const curve = (points, steps) => new THREE.CatmullRomCurve3(points).getSpacedPoints(steps);

export const join = (a, b) => { const all = new a.constructor(a.length + b.length); all.set(a); all.set(b, a.length); return all; };

/** Numbers the corners so that those at the same place share one. */
export function weld(positions) {
  const places = new Map(), ids = new Uint32Array(positions.length / 3);
  for (let i = 0; i < ids.length; i++) {
    const key = [0, 1, 2].map((k) => Math.round(positions[i * 3 + k] * 500)).join();
    if (!places.has(key)) places.set(key, places.size);
    ids[i] = places.get(key);
  }
  return { ids, count: places.size };
}

export function smoothNormals(positions, ids, count) {
  const sums = new Float64Array(count * 3);
  const a = V(0, 0, 0), b = V(0, 0, 0), c = V(0, 0, 0);
  for (let i = 0; i < positions.length; i += 9) {
    a.fromArray(positions, i); b.fromArray(positions, i + 3); c.fromArray(positions, i + 6);
    b.sub(a); c.sub(a); b.cross(c);
    for (let k = 0; k < 3; k++) {
      const id = ids[i / 3 + k] * 3;
      sums[id] += b.x; sums[id + 1] += b.y; sums[id + 2] += b.z;
    }
  }
  for (let i = 0; i < count; i++) a.fromArray(sums, i * 3).normalize().toArray(sums, i * 3);
  return sums;
}

/** Turns the normals of a mesh as far as its surface turned between two shapes. */
export function followShape(normals, before, after, { ids, count }) {
  const old = smoothNormals(before, ids, count), now = smoothNormals(after, ids, count), v = V(0, 0, 0), w = V(0, 0, 0);
  ids.forEach((id, i) => v.fromArray(normals, i * 3).add(w.fromArray(now, id * 3)).sub(w.fromArray(old, id * 3)).normalize().toArray(normals, i * 3));
}

/** Slimmer arms, sleeves and watch included: everything that follows an arm moves towards its bones. */
export function slimArms({ rest, joints, weight, bones, places }, corners, amount) {
  const bone = (name) => bones.indexOf(`Bip01_${name}`), line = new THREE.Line3();
  for (const side of ['L', 'R']) {
    const [shoulder, elbow, wrist] = ['UpperArm', 'Forearm', 'Hand'].map((n) => places[bone(`${side}_${n}`)]);
    const arm = new Set(bones.flatMap((name, k) => (new RegExp(`^Bip01_${side}_(UpperArm|Forearm|UpArmTwist|ForeTwist|ForearmTwist)`).test(name) ? [k] : [])));
    for (const i of corners) {
      let follows = 0;
      for (let k = 0; k < 4; k++) if (arm.has(joints[i * 4 + k])) follows += weight[i * 4 + k];
      if (!follows) continue;
      const p = V(0, 0, 0).fromArray(rest, i * 3), [a, b] = [line.set(shoulder, elbow).closestPointToPoint(p, true, V(0, 0, 0)), line.set(elbow, wrist).closestPointToPoint(p, true, V(0, 0, 0))];
      p.lerp(a.distanceTo(p) < b.distanceTo(p) ? a : b, amount * follows).toArray(rest, i * 3);
    }
  }
}
