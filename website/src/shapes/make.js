import { headphoneShapes } from '../cabin/headphones.js';
import { interior } from '../cabin/interior.js';
import { surfaces } from '../cabin/textures.js';
import { scenery } from '../world/scenery.js';
import { whaleShape } from '../world/whale-shape.js';
import { pack } from './pack.js';

const packed = (shapes) => Object.fromEntries(Object.entries(shapes).map(([name, geometry]) => [name, pack(geometry)]));

/** The two halves of the film's world, in the order in which it needs them. */
export const make = {
  outside: () => scenery(),
  coach: () => ({ interior: packed(interior()), surfaces: surfaces(), headphones: packed(headphoneShapes()), whale: pack(whaleShape()) }),
};
