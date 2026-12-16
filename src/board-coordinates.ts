export function boardRotation(clockwiseTurns = 1, flipped = false) {
  return (clockwiseTurns + (flipped ? 2 : 0)) % 4;
}

export function viewPoint(u: number, v: number, flipped = false, turns = 1) {
  switch (boardRotation(turns, flipped)) {
    case 1:
      return { x: 1 - v, y: u };
    case 2:
      return { x: 1 - u, y: 1 - v };
    case 3:
      return { x: v, y: 1 - u };
    default:
      return { x: u, y: v };
  }
}

export function boardPoint(x: number, y: number, flipped = false, turns = 1) {
  const { x: u, y: v } = viewPoint(
    x,
    y,
    false,
    (4 - boardRotation(turns, flipped)) % 4,
  );
  return { u, v };
}

export const viewHeading = (heading: number, flipped = false, turns = 1) =>
  heading + boardRotation(turns, flipped) * 90;
export const HORIZONTAL_FOV = 103;

export const normalizeHeading = (h: number) => ((h % 360) + 360) % 360;
export const headingToYaw = (h: number) => -Math.PI / 2 - (h * Math.PI) / 180;
export const yawToHeading = (y: number) =>
  normalizeHeading(((-y - Math.PI / 2) * 180) / Math.PI);
