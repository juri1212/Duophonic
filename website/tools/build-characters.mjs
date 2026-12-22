// Builds the two passengers (public/models/*.glb) from Microsoft Rocketbox avatars (MIT license).
//
//   node tools/build-characters.mjs         both
//   node tools/build-characters.mjs her     only one of them
//
// The sources are ~90 MB each: an FBX with 175 facial shapes and uncompressed 2K textures. This
// keeps the shapes the film plays, splits the mesh by material, retouches the clothes and
// compresses everything to 1.7 MB for her and 2 MB for him, whose curls take half of that.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Document, NodeIO } from '@gltf-transform/core';
import { EXTTextureWebP, KHRMeshQuantization, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { meshopt, unpartition } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';
import * as THREE from 'three';
import * as herLook from './her.mjs';
import * as himLook from './him.mjs';
import { smoothNormals, weld } from './mesh.mjs';

// FBXLoader only touches the DOM to start loading textures, which are handled here instead.
globalThis.document = { createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, style: {} }) };
globalThis.window = globalThis;
const { FBXLoader } = await import('three/addons/loaders/FBXLoader.js');

const root = fileURLToPath(new URL('..', import.meta.url));
const cache = `${root}.work/cache/`;
const source = 'https://raw.githubusercontent.com/microsoft/Microsoft-Rocketbox/master/Assets/Avatars/Adults/';

/** `head` is the avatar the head and hair come from, if it is not the one with the clothes. All of them share one skeleton. */
const people = {
  her: { avatar: 'Female_Adult_08', prefix: 'f008', look: herLook },
  him: { avatar: 'Male_Adult_08', prefix: 'm014', head: { avatar: 'Male_Adult_06', prefix: 'm011' }, look: himLook },
};

/** The film's facial controls, each a sum of source shapes. */
const both = (name) => [`${name}Left`, `${name}Right`];
const shapes = {
  browDown: both('BrowDown'), browInner: ['BrowInnerUp'], browOuter: both('BrowOuterUp'),
  blink: both('EyeBlink'), squint: both('EyeSquint'), wide: both('EyeWide'), cheek: both('CheekSquint'),
  lookUp: both('EyeLookUp'), lookDown: both('EyeLookDown'),
  lookLeft: ['EyeLookOutLeft', 'EyeLookInRight'], lookRight: ['EyeLookInLeft', 'EyeLookOutRight'],
  jaw: ['JawOpen'], smileL: ['MouthSmileLeft'], smileR: ['MouthSmileRight'], dimple: both('MouthDimple'),
  upperUp: both('MouthUpperUp'), lowerDown: both('MouthLowerDown'), press: both('MouthPress'),
  stretch: both('MouthStretch'), pucker: ['MouthPucker'], funnel: ['MouthFunnel'],
};

async function fetchCached(path) {
  const file = cache + path;
  if (!existsSync(file)) {
    mkdirSync(dirname(file), { recursive: true });
    const response = await fetch(source + path);
    if (!response.ok) throw new Error(`${path}: ${response.status}`);
    writeFileSync(file, Buffer.from(await response.arrayBuffer()));
  }
  return readFileSync(file);
}

/** Uncompressed TGA to raw RGB(A), top row first. */
function decodeTGA(bytes) {
  if (bytes[2] !== 2) throw new Error('Only uncompressed true-color TGA is supported');
  const width = bytes.readUInt16LE(12), height = bytes.readUInt16LE(14), channels = bytes[16] / 8;
  const offset = 18 + bytes[0], flip = !(bytes[17] & 0x20);
  const data = Buffer.alloc(width * height * channels);
  for (let y = 0; y < height; y++) {
    const from = offset + (flip ? height - 1 - y : y) * width * channels;
    for (let x = 0; x < width; x++) {
      const s = from + x * channels, d = (y * width + x) * channels;
      data[d] = bytes[s + 2]; data[d + 1] = bytes[s + 1]; data[d + 2] = bytes[s];
      if (channels === 4) data[d + 3] = bytes[s + 3];
    }
  }
  return { data, info: { width, height, channels } };
}

async function texture(document, name, image, size, options = {}) {
  // Created before the picture is ready, so that every run writes the same file.
  const out = document.createTexture(name);
  let picture = sharp(image.data, { raw: image.info });
  if (options.map) picture = options.map(picture);
  const bytes = await picture.resize(size, size, { kernel: 'lanczos3' }).webp({ quality: 84, alphaQuality: 90, effort: 6, ...options.webp }).toBuffer();
  return out.setImage(new Uint8Array(bytes)).setMimeType('image/webp');
}

/** Rocketbox ships specular maps; the shaders want roughness in the green channel. */
function toRoughness({ data, info }, low, high) {
  const out = Buffer.alloc(info.width * info.height * 3);
  for (let i = 0; i < info.width * info.height; i++) {
    const s = (data[i * 3] + data[i * 3 + 1] + data[i * 3 + 2]) / 765;
    out[i * 3] = 255;
    out[i * 3 + 1] = Math.round(255 * (high + (low - high) * Math.min(1, s * 1.6)));
  }
  return { data: out, info: { ...info, channels: 3 } };
}

/** An avatar's mesh in the bones' rest pose, in centimeters, with the film's facial shapes. */
async function load(avatar) {
  const bytes = await fetchCached(`${avatar}/Export/${avatar}_facial.fbx`);
  const scene = new FBXLoader().parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '');
  scene.updateMatrixWorld(true);
  let mesh;
  scene.traverse((o) => { if (o.isSkinnedMesh) mesh = o; });
  const { geometry, skeleton, morphTargetDictionary } = mesh;
  const materials = [mesh.material].flat().map((m) => m.name.split('_')[1]);

  // The rest shape comes from the bones, in case the file stores a different bind pose.
  const rest = geometry.attributes.position.array.slice();
  const v = new THREE.Vector3(), w = new THREE.Vector3(), m = new THREE.Matrix4(), acc = new THREE.Vector3();
  let moved = 0;
  for (let i = 0; i < rest.length / 3; i++) {
    v.fromArray(rest, i * 3).applyMatrix4(mesh.bindMatrix);
    acc.set(0, 0, 0);
    for (let k = 0; k < 4; k++) {
      const weight = geometry.attributes.skinWeight.array[i * 4 + k];
      if (!weight) continue;
      const j = geometry.attributes.skinIndex.array[i * 4 + k];
      m.multiplyMatrices(skeleton.bones[j].matrixWorld, skeleton.boneInverses[j]);
      acc.addScaledVector(w.copy(v).applyMatrix4(m), weight);
    }
    moved = Math.max(moved, acc.distanceTo(v));
    acc.toArray(rest, i * 3);
  }

  // The file's own up axis differs; directions need the same rotation as the positions.
  const linear = new THREE.Matrix3().setFromMatrix4(mesh.bindMatrix), turn = new THREE.Matrix3().getNormalMatrix(mesh.bindMatrix);
  const normals = geometry.attributes.normal.array.slice();
  for (let i = 0; i < normals.length; i += 3) v.fromArray(normals, i).applyMatrix3(turn).normalize().toArray(normals, i);

  // Facial shapes as sums of the source shapes.
  const morphs = Object.fromEntries(Object.entries(shapes).map(([key, parts]) => {
    const sum = new Float32Array(rest.length);
    for (const part of parts) {
      const index = Object.entries(morphTargetDictionary).find(([k]) => k.endsWith(`_${part}`) && k.includes('AK_'))?.[1];
      if (index === undefined) throw new Error(`Missing shape ${part}`);
      const { array } = geometry.morphAttributes.position[index];
      for (let i = 0; i < array.length; i++) sum[i] += array[i];
    }
    for (let i = 0; i < sum.length; i += 3) v.fromArray(sum, i).applyMatrix3(linear).toArray(sum, i);
    return [key, sum];
  }));
  const { uv: { array: uv }, skinIndex: { array: joints }, skinWeight: { array: weight } } = geometry.attributes;
  return { bones: skeleton.bones, materials, moved, rest, normals, uv, joints, weight, groups: geometry.groups, morphs };
}

/** The clothes of one avatar with the head and hair of another. */
function graft(body, head) {
  const pieces = [[body, ['body']], [head, ['head', 'opacity']]].flatMap(([from, parts]) => from.groups.filter((g) => parts.includes(from.materials[g.materialIndex])).map((g) => ({ from, ...g })));
  const gather = (get, size) => {
    const out = new Float32Array(pieces.reduce((sum, g) => sum + g.count, 0) * size);
    let at = 0;
    for (const { from, start, count } of pieces) { out.set(get(from).subarray(start * size, (start + count) * size), at); at += count * size; }
    return out;
  };
  let start = 0;
  const groups = pieces.map(({ from, count, materialIndex }) => { start += count; return { start: start - count, count, materialIndex: body.materials.indexOf(from.materials[materialIndex]) }; });
  const same = head.bones.map((bone) => body.bones.findIndex(({ name }) => name === bone.name));
  const joints = gather((from) => (from === head ? Float32Array.from(from.joints, (j) => same[j]) : Float32Array.from(from.joints)), 4);
  return {
    ...body, groups, joints, rest: gather((x) => x.rest, 3), normals: gather((x) => x.normals, 3), uv: gather((x) => x.uv, 2), weight: gather((x) => x.weight, 4),
    morphs: Object.fromEntries(Object.keys(shapes).map((key) => [key, gather((x) => x.morphs[key], 3)])),
  };
}

async function build(name, { avatar, prefix, head = { avatar, prefix }, look }) {
  const own = await load(avatar), figure = head.avatar === avatar ? own : graft(own, await load(head.avatar));
  const { bones, materials, moved } = figure;

  const document = new Document();
  const buffer = document.createBuffer();
  document.createExtension(EXTTextureWebP).setRequired(true);
  const accessor = (type, array) => document.createAccessor().setType(type).setArray(array).setBuffer(buffer);

  // Bones, converted from centimeters to meters.
  const nodes = new Map();
  for (const bone of bones) {
    nodes.set(bone, document.createNode(bone.name)
      .setTranslation(bone.position.clone().multiplyScalar(0.01).toArray()).setRotation(bone.quaternion.toArray()));
  }
  const glScene = document.createScene(name);
  const skin = document.createSkin(name);
  const inverses = new Float32Array(bones.length * 16);
  bones.forEach((bone, i) => {
    const node = nodes.get(bone);
    if (nodes.has(bone.parent)) nodes.get(bone.parent).addChild(node);
    else {
      const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
      bone.matrixWorld.decompose(p, q, s);
      node.setTranslation(p.multiplyScalar(0.01).toArray()).setRotation(q.toArray());
      glScene.addChild(node);
    }
    const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    bone.matrixWorld.decompose(p, q, s);
    new THREE.Matrix4().compose(p.multiplyScalar(0.01), q, new THREE.Vector3(1, 1, 1)).invert().toArray(inverses, i * 16);
    skin.addJoint(node);
  });
  skin.setInverseBindMatrices(accessor('MAT4', inverses));

  // New hair adds triangles and a new face moves some; the facial shapes play on top of both.
  const { rest, normals, uv, joints, weight, groups, color, strand, morphs: sums = figure.morphs } = look.style({ ...figure, welded: weld(figure.rest), bones: bones.map((bone) => bone.name), places: bones.map((bone) => bone.getWorldPosition(new THREE.Vector3())) });

  // Normals follow the shapes, so smiles catch the light.
  const { ids, count } = weld(rest), baseNormals = smoothNormals(rest, ids, count);
  const morphs = Object.entries(sums).map(([key, moves]) => {
    const sum = new Float32Array(rest.length);
    sum.set(moves);
    const morph = { key, sum, normals: smoothNormals(rest.map((x, i) => x + sum[i]), ids, count) };
    for (let i = 0; i < morph.normals.length; i++) morph.normals[i] -= baseNormals[i];
    return morph;
  });

  const tga = (part) => { const from = part.startsWith('body') ? { avatar, prefix } : head; return fetchCached(`${from.avatar}/Textures/${from.prefix}_${part}.tga`).then(decodeTGA); };
  const [headColor, headNormal, headSpecular, bodyColor, bodyNormal, bodySpecular, opacity] = await Promise.all(
    ['head_color', 'head_normal', 'head_specular', 'body_color', 'body_normal', 'body_specular', 'opacity_color'].map(tga));
  look.retouchHead(headColor);
  look.retouchBody(bodyColor);
  look.retouchStrands(opacity);
  look.retouchHeadRelief?.(headNormal);
  look.retouchBodyRelief?.(bodyNormal);
  const [headMap, headN, headR, bodyMap, bodyN, bodyR, hairMap] = await Promise.all([
    texture(document, 'head', headColor, 2048), texture(document, 'headNormal', headNormal, 1024, { webp: { quality: 88 } }),
    texture(document, 'headRough', toRoughness(headSpecular, 0.34, 0.68), 512),
    texture(document, 'body', bodyColor, 1536), texture(document, 'bodyNormal', bodyNormal, 1024, { webp: { quality: 86 } }),
    texture(document, 'bodyRough', toRoughness(bodySpecular, 0.5, 0.95), 512),
    texture(document, 'hair', opacity, look.hairPicture.size, look.hairPicture),
  ]);
  const material = {
    head: document.createMaterial('head').setBaseColorTexture(headMap).setNormalTexture(headN).setMetallicRoughnessTexture(headR),
    body: document.createMaterial('body').setBaseColorTexture(bodyMap).setNormalTexture(bodyN).setMetallicRoughnessTexture(bodyR),
    opacity: document.createMaterial('hair').setBaseColorTexture(hairMap).setRoughnessFactor(0.6).setDoubleSided(true).setAlphaMode('MASK').setAlphaCutoff(0.4),
  };
  Object.values(material).forEach((x) => x.setMetallicFactor(0));

  const report = [];
  for (const [slot, part] of materials.entries()) {
    if (!groups.some((g) => g.materialIndex === slot)) continue;
    const vertices = new Map(), order = [], index = [];
    for (const group of groups.filter((g) => g.materialIndex === slot)) {
      for (let i = group.start; i < group.start + group.count; i++) {
        const key = `${ids[i]}|${[0, 1, 2].map((k) => normals[i * 3 + k].toFixed(2))}|${uv[i * 2].toFixed(5)},${uv[i * 2 + 1].toFixed(5)}`;
        if (!vertices.has(key)) { vertices.set(key, order.length); order.push(i); }
        index.push(vertices.get(key));
      }
    }
    const pick = (array, size, scale = 1) => {
      const out = new Float32Array(order.length * size);
      order.forEach((i, o) => { for (let k = 0; k < size; k++) out[o * size + k] = array[i * size + k] * scale; });
      return out;
    };
    const flipped = pick(uv, 2);
    for (let i = 1; i < flipped.length; i += 2) flipped[i] = 1 - flipped[i];
    const weights = pick(weight, 4);
    for (let i = 0; i < weights.length; i += 4) {
      const sum = weights[i] + weights[i + 1] + weights[i + 2] + weights[i + 3];
      for (let k = 0; k < 4; k++) weights[i + k] /= sum;
    }
    const prim = document.createPrimitive().setMaterial(material[part])
      .setIndices(accessor('SCALAR', new Uint16Array(index)))
      .setAttribute('POSITION', accessor('VEC3', pick(rest, 3, 0.01)))
      .setAttribute('NORMAL', accessor('VEC3', pick(normals, 3)))
      .setAttribute('TEXCOORD_0', accessor('VEC2', flipped))
      .setAttribute('JOINTS_0', accessor('VEC4', new Uint8Array(pick(joints, 4))))
      .setAttribute('WEIGHTS_0', accessor('VEC4', weights));
    if (color && part === 'opacity') prim.setAttribute('COLOR_0', accessor('VEC4', new Uint8Array(pick(color, 4, 255).map((x) => Math.min(255, x)))).setNormalized(true))
      .setAttribute('_STRAND', accessor('VEC4', new Int8Array(pick(strand, 4, 127))).setNormalized(true));
    const glMesh = document.createMesh(part);
    // Hair that is made here has no lashes in it, so it stays the same whatever the face does.
    if (part === 'head' || (part === 'opacity' && !color)) {
      for (const morph of morphs) {
        const deltas = new Float32Array(order.length * 3);
        order.forEach((i, o) => { for (let k = 0; k < 3; k++) deltas[o * 3 + k] = part === 'opacity' ? 0 : morph.normals[ids[i] * 3 + k]; });
        prim.addTarget(document.createPrimitiveTarget(morph.key)
          .setAttribute('POSITION', accessor('VEC3', pick(morph.sum, 3, 0.01)))
          .setAttribute('NORMAL', accessor('VEC3', deltas)));
      }
      glMesh.setWeights(morphs.map(() => 0)).setExtras({ targetNames: morphs.map((x) => x.key) });
    }
    glScene.addChild(document.createNode(part).setMesh(glMesh.addPrimitive(prim)).setSkin(skin));
    report.push(`${part} ${order.length}v/${index.length / 3}t`);
  }

  await document.transform(unpartition(), meshopt({ encoder: MeshoptEncoder, level: 'medium', quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 13 }));
  const io = new NodeIO().registerExtensions([EXTTextureWebP, KHRMeshQuantization, EXTMeshoptCompression])
    .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
  const file = `${root}public/models/${name}.glb`;
  mkdirSync(dirname(file), { recursive: true });
  const out = await io.writeBinary(document);
  writeFileSync(file, out);
  console.log(name, report.join(', '), `bind offset ${moved.toFixed(3)} cm`, `${Math.round(out.length / 1024)} KB`);
}

const only = process.argv.slice(2);
await Promise.all(Object.entries(people).filter(([name]) => !only.length || only.includes(name)).map(([name, person]) => build(name, person)));
