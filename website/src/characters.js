import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { loadPicture } from './picture.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const Q = () => new THREE.Quaternion();
const qa = Q(), qb = Q(), qc = Q(), euler = new THREE.Euler();

/** `small` is for pictures so small that the full textures would only be scaled down. */
export async function loadCharacters(base, { small = false, onProgress } = {}) {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const [her, him] = await Promise.all(['her', 'him'].map(async (name) => {
    const picture = (part, srgb) => loadPicture(`${base}models/${small ? 'small/' : ''}${name}-${part}.avif`, { srgb, anisotropy: srgb ? 8 : 1 });
    const surface = async (part) => {
      const [map, normalMap, roughnessMap] = await Promise.all([picture(part, true), picture(`${part}-normal`, false), picture(`${part}-rough`, false)]);
      return { map, normalMap, roughnessMap, roughness: 1 };
    };
    const [{ scene }, head, body, map] = await Promise.all([loader.loadAsync(`${base}models/${name}.glb`), surface('head'), surface('body'), picture('hair', true)]);
    onProgress?.();
    return new Character(scene, name, { head, body, hair: { map } });
  }));
  return { her, him };
}

/** Lets light bleed past the shadow line in red, the way it does through skin. `shine`: how bright lamps show in the eyes; dark ones lose their color to them. */
function skin(material, eyes, shine = 1) {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <lights_physical_pars_fragment>', THREE.ShaderChunk.lights_physical_pars_fragment.replace(
        'reflectedLight.directDiffuse += irradiance * ',
        `vec3 wrap = vec3( .26, .09, .05 ) * skinAmount;
         reflectedLight.directDiffuse += saturate( ( dot( geometryNormal, directLight.direction ) + wrap ) / ( 1. + wrap ) ) * directLight.color * `).replace(
        'irradiance * specularBRDF', 'irradiance * eyeShine * specularBRDF'))
      .replace('#include <common>', '#include <common>\nfloat skinAmount = 0., eyeShine = 1.;')
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        vec3 sk = diffuseColor.rgb;
        skinAmount = smoothstep( .4, .55, ( sk.r - sk.b ) / max( sk.r, .01 ) ) * smoothstep( .08, .25, sk.r );
        ${eyes ? `if ( vMapUv.x < .33 && vMapUv.y > .855 && vMapUv.x > .19 ) { roughnessFactor = .2; eyeShine = ${shine.toFixed(2)}; skinAmount = 0.; diffuseColor.rgb *= .5; }` : ''}`);
  };
  material.customProgramCacheKey = () => `skin${eyes}${shine}`;
  return material;
}

/**
 * Soft edges for hair: how much of the pixel the strands cover, from eight samples, instead of a hard cut.
 * `lengths`: where in the picture the strands over her shoulders are (tools/her.mjs). They twist, so
 * their shading goes from one side to the other without a step.
 */
function strands(material, lengths) {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <alphatest_fragment>', /* glsl */ `
      vec2 sx = dFdx( vMapUv ), sy = dFdy( vMapUv );
      float cover = 0.;
      for ( int i = 0; i < 8; i ++ ) {
        float t = float( i ) * 2.399963, r = sqrt( ( float( i ) + .5 ) / 8. ) * .85;
        cover += smoothstep( alphaTest - .2, alphaTest + .2, texture2D( map, vMapUv + sx * cos( t ) * r + sy * sin( t ) * r ).a );
      }
      diffuseColor.a = cover / 8.;
      if ( diffuseColor.a < .05 ) discard;`);
    if (!lengths) return;
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>', /* glsl */ `
      #include <normal_fragment_begin>
      if ( vMapUv.x > ${lengths[0]} && vMapUv.x < ${lengths[2]} && vMapUv.y > ${lengths[1]} && vMapUv.y < ${lengths[3]} ) {
        vec3 eye = normalize( vViewPosition );
        normal *= faceDirection;
        normal = normalize( normal - 2. * min( dot( normal, eye ), 0. ) * eye );
      }`);
  };
  material.customProgramCacheKey = () => `strands ${lengths}`;
}

/**
 * Curls: every lock is lit as part of the whole head of hair, whichever side of it faces the camera, and
 * shines along its strands instead of across a flat surface, once white and once in the color of the hair.
 */
function curls(material) {
  strands(material);
  const { onBeforeCompile } = material;
  material.onBeforeCompile = (shader) => {
    onBeforeCompile(shader);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 _strand; varying vec3 vStrand;')
      .replace('#include <skinnormal_vertex>', '#include <skinnormal_vertex>\nvStrand = normalMatrix * ( skinMatrix * vec4( _strand.xyz, 0. ) ).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vStrand; vec3 strand; float stagger;')
      .replace('#include <normal_fragment_begin>', /* glsl */ `
        #include <normal_fragment_begin>
        normal *= faceDirection;
        strand = normalize( vStrand );
        stagger = ( dot( texture2D( map, vMapUv ).rgb, vec3( 1.4 ) ) - .3 ) * .5;`)
      .replace('#include <lights_physical_pars_fragment>', THREE.ShaderChunk.lights_physical_pars_fragment
        .replace('reflectedLight.directSpecular += irradiance * specularBRDF * material.multiScatteringCompensation;', /* glsl */ `
          vec3 between = normalize( directLight.direction + geometryViewDir );
          float a = dot( normalize( strand + geometryNormal * ( stagger - .1 ) ), between ), b = dot( normalize( strand + geometryNormal * ( stagger + .12 ) ), between );
          float lit = saturate( dot( geometryNormal, directLight.direction ) * .75 + .25 );
          reflectedLight.directSpecular += directLight.color * lit * ( pow( max( 0., 1. - a * a ), 60. ) * .022 + pow( max( 0., 1. - b * b ), 14. ) * .3 * material.diffuseColor );`)
        .replace('reflectedLight.directDiffuse += irradiance * ', 'reflectedLight.directDiffuse += saturate( ( dot( geometryNormal, directLight.direction ) + .3 ) / 1.3 ) * directLight.color * '));
  };
  material.customProgramCacheKey = () => 'curls';
}

/** Two-bone arms, finger curls and gaze on top of a Biped skeleton in its A-pose. */
export class Character {
  constructor(model, name, surfaces) {
    this.name = name;
    /** Turned so that the character faces +x, the way the train travels. */
    this.root = new THREE.Group();
    this.root.rotation.y = Math.PI / 2;
    this.root.add(model);
    this.bones = {};
    this.meshes = {};
    model.updateMatrixWorld(true);
    this.root.updateMatrixWorld(true);
    const toModel = this.root.matrixWorld.clone().invert();

    model.traverse((o) => {
      if (o.isMesh) {
        const kind = o.material.name;
        this.meshes[kind] = o;
        o.frustumCulled = false;
        o.castShadow = o.receiveShadow = true;
        const m = o.material;
        Object.assign(m, surfaces[kind]);
        if (kind === 'hair') {
          m.alphaToCoverage = true;
          m.alphaTest = 0.32;
          if (name === 'her') strands(m, [0.69, 0.01, 0.806, 0.605]); else curls(m);
          m.roughness = name === 'her' ? 0.74 : 0.8;
          m.color.set(name === 'her' ? '#f0e8e2' : '#ffffff');
          m.side = THREE.DoubleSide;
          m.shadowSide = THREE.DoubleSide;
          o.renderOrder = 2;
        } else {
          skin(m, kind === 'head', name === 'her' ? 1 : 0.3);
          m.normalScale?.setScalar(kind === 'head' ? 0.9 : 1);
        }
      }
      if (o.isBone || o.name.startsWith('Bip01')) this.bones[o.name.replace('Bip01_', '')] = o;
    });

    // Rest orientation and position of every bone, in the model's own axes: +x left, +y up, +z forward.
    this.rest = {};
    for (const [key, bone] of Object.entries(this.bones)) {
      const m = new THREE.Matrix4().multiplyMatrices(toModel, bone.matrixWorld);
      const p = V(), q = Q();
      m.decompose(p, q, V());
      this.rest[key] = { p, q, local: bone.quaternion.clone(), position: bone.position.clone(), parent: Q() };
    }
    for (const [key, bone] of Object.entries(this.bones)) {
      const parent = Object.keys(this.bones).find((k) => this.bones[k] === bone.parent);
      if (parent) this.rest[key].parent.copy(this.rest[parent].q);
    }
    this.hands = { L: this.#handFrame('L'), R: this.#handFrame('R') };
    this.hair = null;
  }

  #handFrame(side) {
    const at = (name) => this.rest[`${side}_${name}`].p;
    const finger = at('Finger2').clone().sub(at('Hand')).normalize();
    const across = at('Finger4').clone().sub(at('Finger1')).normalize();
    const palm = finger.clone().cross(across).multiplyScalar(side === 'L' ? -1 : 1).normalize();
    return { finger, palm, basis: basis(finger, palm) };
  }

  reset() {
    for (const [key, bone] of Object.entries(this.bones)) {
      bone.quaternion.copy(this.rest[key].local);
      bone.position.copy(this.rest[key].position);
    }
  }

  /**
   * Rotates a bone in the model's axes, on top of what its parents do.
   * x leans forward, y turns to the character's left, z tilts towards the right shoulder... in radians.
   */
  turn(name, x = 0, y = 0, z = 0) {
    this.#delta(name, qa.setFromEuler(euler.set(x, y, z, 'YXZ')));
  }

  #delta(name, q) {
    const { parent } = this.rest[name];
    const bone = this.bones[name];
    // local = parent⁻¹ · delta · parent · local
    qb.copy(parent).invert().multiply(q).multiply(parent);
    bone.quaternion.premultiply(qb);
  }

  express(values) {
    for (const kind of ['head', 'hair']) {
      const mesh = this.meshes[kind];
      if (!mesh?.morphTargetInfluences) continue;
      mesh.morphTargetInfluences.fill(0);
      for (const [key, value] of Object.entries(values)) {
        mesh.morphTargetInfluences[mesh.morphTargetDictionary[key]] = value;
      }
    }
  }

  /** Turns the eyes; the lids follow through the expression. */
  gaze(yaw, pitch) {
    for (const eye of ['LEye', 'REye']) this.turn(eye, pitch, yaw, 0);
  }

  /** Puts a hand at a world position with the elbow towards `pole`; fingers point along `finger`, the palm faces `palm`. */
  reach(side, target, pole, finger, palm) {
    const [upper, lower, hand] = ['UpperArm', 'Forearm', 'Hand'].map((n) => this.bones[`${side}_${n}`]);
    upper.updateWorldMatrix(true, true);
    const s = upper.getWorldPosition(V());
    const a = lower.position.length(), b = hand.position.length();
    const dir = target.clone().sub(s);
    const d = Math.min(dir.length(), (a + b) * 0.998);
    dir.normalize();
    const along = (a * a - b * b + d * d) / (2 * d);
    const out = Math.sqrt(Math.max(a * a - along * along, 0));
    const bend = pole.clone().addScaledVector(dir, -pole.dot(dir)).normalize();
    const elbow = s.clone().addScaledVector(dir, along).addScaledVector(bend, out);
    aim(upper, lower, elbow);
    aim(lower, hand, target);
    if (finger) {
      // From the hand's rest frame to the requested one, both in world space.
      const { basis: from } = this.hands[side];
      const to = basis(finger, palm);
      const world = to.multiply(from.clone().invert()).multiply(this.rest[`${side}_Hand`].q);
      lower.updateWorldMatrix(true, false);
      hand.quaternion.copy(lower.getWorldQuaternion(qa).invert().multiply(world));
      hand.updateMatrixWorld(true);
    }
  }

  /** Curls the fingers towards the palm; `amount` is one value or one per finger from index to little. */
  curl(side, amount, thumb = 0.3) {
    const { finger, palm } = this.hands[side];
    const axis = finger.clone().cross(palm).normalize();
    for (let i = 1; i <= 4; i++) {
      const value = Array.isArray(amount) ? amount[i - 1] : amount;
      ['', '1', '2'].forEach((joint, j) => {
        this.#delta(`${side}_Finger${i}${joint}`, qc.setFromAxisAngle(axis, value * [0.8, 1, 0.7][j]));
      });
    }
    this.#delta(`${side}_Finger01`, qc.setFromAxisAngle(axis, thumb));
  }

  /** Attaches an object that is modeled around the head's rest position. */
  wear(object) {
    const head = this.bones.Head, { p, q } = this.rest.Head;
    object.matrixAutoUpdate = false;
    object.matrix.compose(p, q, V(1, 1, 1)).invert().multiply(new THREE.Matrix4().compose(object.position, object.quaternion, object.scale));
    head.add(object);
  }

  /** World position of a point given in the model's rest pose near the head. */
  headPoint(x, y, z, out = V()) {
    const { p, q } = this.rest.Head;
    out.set(x, y, z).sub(p).applyQuaternion(qa.copy(q).invert());
    this.bones.Head.updateWorldMatrix(true, false);
    return out.applyMatrix4(this.bones.Head.matrixWorld);
  }
}

function basis(finger, palm) {
  const z = palm.clone().normalize();
  const x = finger.clone().addScaledVector(z, -finger.dot(z)).normalize();
  const y = z.clone().cross(x);
  return Q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}

/** Rotates `bone` so that its child lies in the direction of `target`. */
function aim(bone, child, target) {
  bone.updateWorldMatrix(true, false);
  const world = bone.getWorldQuaternion(Q());
  const from = child.position.clone().applyQuaternion(world).normalize();
  const to = target.clone().sub(bone.getWorldPosition(V())).normalize();
  const next = Q().setFromUnitVectors(from, to).multiply(world);
  bone.quaternion.copy(bone.parent.getWorldQuaternion(Q()).invert().multiply(next));
  bone.updateMatrixWorld(true);
}
