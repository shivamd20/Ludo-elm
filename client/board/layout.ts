import { HOME, trackCell, YARD, type Color } from "../../shared/engine";

/**
 * World space: one unit per board square, origin at the centre of the board,
 * +x to the right and +z towards the bottom of the classic layout
 * (red top-left, green top-right, yellow bottom-right, blue bottom-left).
 */
export interface Spot {
  x: number;
  z: number;
}

export const HALF = 7.5;

const range = (from: number, to: number) => {
  const step = from <= to ? 1 : -1;
  return Array.from({ length: Math.abs(to - from) + 1 }, (_, i) => from + i * step);
};

/** [column, row] of each shared track cell, clockwise. Index 0 is cell 1. */
export const TRACK: [number, number][] = [
  ...range(0, 5).map((c) => [c, 6]),
  ...range(5, 0).map((r) => [6, r]),
  [7, 0],
  ...range(0, 5).map((r) => [8, r]),
  ...range(9, 14).map((c) => [c, 6]),
  [14, 7],
  ...range(14, 9).map((c) => [c, 8]),
  ...range(9, 14).map((r) => [8, r]),
  [7, 14],
  ...range(14, 9).map((r) => [6, r]),
  ...range(5, 0).map((c) => [c, 8]),
  [0, 7],
] as [number, number][];

/** Direction from the board centre towards each colour's yard. */
export const CORNER: Record<Color, [number, number]> = {
  red: [-1, -1],
  green: [1, -1],
  yellow: [1, 1],
  blue: [-1, 1],
};

/** Unit step along each home column, towards the centre. */
const INWARD: Record<Color, [number, number]> = {
  red: [1, 0],
  green: [0, 1],
  yellow: [-1, 0],
  blue: [0, -1],
};

/** Camera azimuth that puts a colour's yard at the bottom left. */
export const AZIMUTH: Record<Color, number> = {
  red: -Math.PI / 2,
  green: Math.PI,
  yellow: Math.PI / 2,
  blue: 0,
};

export const yardCentre = (color: Color): Spot => ({ x: CORNER[color][0] * 4.5, z: CORNER[color][1] * 4.5 });

export const SLOT = 1.32;

export function pawnSpot(color: Color, progress: number, pawn: number): Spot {
  if (progress === YARD) {
    const c = yardCentre(color);
    return { x: c.x + (pawn % 2 ? SLOT : -SLOT), z: c.z + (pawn < 2 ? -SLOT : SLOT) };
  }
  const [dx, dz] = INWARD[color];
  if (progress === HOME) {
    // Line the finished pawns up along the wide edge of the colour's triangle.
    const along = (pawn - 1.5) * 0.52;
    return { x: -dx * 1.08 + dz * along, z: -dz * 1.08 + dx * along };
  }
  const cell = trackCell(color, progress);
  if (cell !== null) {
    const [c, r] = TRACK[cell - 1];
    return { x: c - 7, z: r - 7 };
  }
  const step = progress - 50;
  return { x: -dx * (7 - step), z: -dz * (7 - step) };
}
