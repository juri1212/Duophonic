// Where the joints of the rider and the wheels are: x forwards, z to the right, the ground at y = 0.

export const WHEEL = { radius: 0.372, rear: -0.55, front: 0.72 };
export const hip = [-0.33, 1, 0.1], shoulder = [0.1, 1.37, 0.19], elbow = [0.2, 1.2, 0.47], hand = [0.415, 1.075, 0.35];
export const legs = { [-1]: { ankle: [0.03, 0.45, -0.14], knee: [0.13, 0.82, -0.24], toe: [0.19, 0.375, -0.16] }, 1: { ankle: [-0.33, 0.45, 0.14], knee: [0.03, 0.76, 0.27], toe: [-0.17, 0.375, 0.17] } };
export const sided = ([x, y, z], s) => [x, y, z * s];

/** Roughly the same shape for the shadow on the ground: from, to, radius. */
export const outline = [
  [[-0.33, 1.02, 0], [0.08, 1.36, 0], 0.17], [[0.2, 1.5, 0], [0.27, 1.53, 0], 0.13],
  ...[-1, 1].flatMap((s) => [[sided(shoulder, s), sided(elbow, s), 0.07], [sided(elbow, s), sided(hand, s), 0.05], [sided(hip, s), legs[s].knee, 0.09], [legs[s].knee, legs[s].ankle, 0.06]]),
  [[-0.09, 0.36, 0], [0.4, 0.9, 0], 0.035], [[0.41, 1.02, 0], [0.71, 0.38, 0], 0.045],
];
