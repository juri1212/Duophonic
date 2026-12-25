import { headphoneShapes } from '../cabin/headphones.js';
import { interior } from '../cabin/interior.js';
import { surfaces } from '../cabin/textures.js';
import { forest } from '../downhill/forest.js';
import { rider } from '../downhill/rider.js';
import { ridge } from '../race/ridge.js';
import { scenery } from '../world/scenery.js';
import { pack } from './pack.js';

const packed = (shapes) => Object.fromEntries(Object.entries(shapes).map(([name, geometry]) => [name, pack(geometry)]));

/** The film's world and the one of the game, in the order in which they are needed. */
export const make = {
  outside: () => scenery(),
  coach: () => ({ interior: packed(interior()), surfaces: surfaces(), headphones: packed(headphoneShapes()) }),
  game: () => ({ ...forest(), rider: rider(), ridge: ridge() }),
};
