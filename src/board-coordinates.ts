// Ascent source minimap puts attackers at the right. A clockwise quarter-turn
// displays attackers below defenders while persisted UV and world positions stay unchanged.
export const viewPoint = (u: number, v: number, flipped = false) =>
  flipped ? { x: v, y: 1 - u } : { x: 1 - v, y: u };
export const boardPoint = (x: number, y: number, flipped = false) =>
  flipped ? { u: 1 - y, v: x } : { u: y, v: 1 - x };
export const viewHeading = (heading: number, flipped = false) =>
  heading + (flipped ? 270 : 90);
