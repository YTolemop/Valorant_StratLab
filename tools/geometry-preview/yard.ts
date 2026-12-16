import type { TerrainBrush } from "../../src/viewer/brush-terrain";

export const spawn = { x: -1, y: 0, z: -8 };

const paving = 0x697e77;
const landing = 0x527674;
const concrete = 0xa89e87;

export const yard: readonly TerrainBrush[] = [
  { role: "ground", x: [-9, 0], z: [-11, 11], bottom: -0.45, top: 0, color: paving },
  { role: "ground", x: [0, 9], z: [-11, 11], bottom: -0.45, top: 0, color: paving },
  { role: "ground", x: [-3, 3], z: [-4, 2], bottom: -0.45, top: [0, 1.25], color: landing },
  { role: "ground", x: [-3, 3], z: [2, 8], bottom: -0.45, top: 1.25, color: landing },
  { role: "obstacle", x: [4, 5.8], z: [-2.4, -0.5], bottom: 0, top: 0.5, color: 0xbb7653 },
  { role: "obstacle", x: [-6.2, -4.5], z: [2, 4.6], bottom: 0, top: 1.05, color: concrete },
  { role: "wall", x: [-9, -8.6], z: [-11, 11], bottom: -0.45, top: 3.1, color: concrete },
  { role: "wall", x: [8.6, 9], z: [-11, 11], bottom: -0.45, top: 3.1, color: concrete },
  { role: "wall", x: [-9, 9], z: [-11, -10.6], bottom: -0.45, top: 3.1, color: concrete },
  { role: "wall", x: [-9, 9], z: [10.6, 11], bottom: -0.45, top: 3.1, color: concrete },
  { role: "wall", x: [4.5, 5], z: [4.5, 7.2], bottom: 0, top: 2.5, color: concrete },
  { role: "wall", x: [7.5, 8], z: [4.5, 7.2], bottom: 0, top: 2.5, color: concrete },
  { role: "roof", x: [4.5, 8], z: [4.5, 7.2], bottom: 2.3, top: 2.55, color: 0x527674 },
  { role: "decoration", x: [-7, -6], z: [-6, -5.5], bottom: 0, top: 0.35, color: 0x587c48 },
];
