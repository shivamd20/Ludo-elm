import type { Face, PawnSet } from "../../shared/cast";

export type DieSet = "ivory" | "chandan" | "ebony";
export type HallName = "diya" | "chandni" | "basant";

export interface DollLook {
  face: Face;
  look: PawnSet;
}

/** Colours of a hall at one time of day. */
export interface HallLook {
  sky: [string, string];
  fog: number;
  stone: number;
  floor: number;
  key: number;
  keyPower: number;
  ambient: number;
  lamps: number;
  /** How dark the hall is away from the board. */
  dusk: number;
  garland: [number, number];
}

export const HALLS: Record<HallName, HallLook> = {
  // Evening, lit by oil lamps.
  diya: {
    sky: ["#141036", "#6b2a3c"],
    fog: 0x2a1018,
    stone: 0xa85f3e,
    floor: 0xffffff,
    key: 0xffd9a3,
    keyPower: 2.7,
    ambient: 0.42,
    lamps: 1,
    dusk: 0.92,
    garland: [0xff9a1f, 0xffd23a],
  },
  // Full moon on white marble.
  chandni: {
    sky: ["#050b24", "#31508c"],
    fog: 0x14223f,
    stone: 0xbfcbe2,
    floor: 0x93a4cf,
    key: 0xd6e2ff,
    keyPower: 3.0,
    ambient: 0.5,
    lamps: 0.8,
    dusk: 0.8,
    garland: [0xf6f3ea, 0xe9d9f5],
  },
  // A spring morning, mustard in flower.
  basant: {
    sky: ["#5fa9d6", "#ffe3a1"],
    fog: 0xf0c987,
    stone: 0xf0c690,
    floor: 0xffe2b8,
    key: 0xfff2d4,
    keyPower: 3.3,
    ambient: 0.75,
    lamps: 0.35,
    dusk: 0.3,
    garland: [0xffc21a, 0xff6f3c],
  },
};
