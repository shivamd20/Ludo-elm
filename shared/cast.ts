/** The family around the board. Names and lines live in the client, in both languages. */
export const FACES = ["dadaji", "nani", "chacha", "bua"] as const;
export type Face = (typeof FACES)[number];

/** Pawn sets a player can bring to the board. */
export const PAWN_SETS = ["classic", "gumbad", "haathi", "mukut"] as const;
export type PawnSet = (typeof PAWN_SETS)[number];

export const isFace = (x: unknown): x is Face => FACES.includes(x as Face);
export const isPawnSet = (x: unknown): x is PawnSet => PAWN_SETS.includes(x as PawnSet);

/** What a computer player cares about, as multipliers on the plain bot's judgement. */
export interface Style {
  capture: number;
  safety: number;
  home: number;
  out: number;
  /** Extra eagerness to push the pawn that is already ahead. */
  lead: number;
}

export const PLAIN: Style = { capture: 1, safety: 1, home: 1, out: 1, lead: 1 };

export const STYLES: Record<Face, Style> = {
  // Careful: hugs the starred squares.
  dadaji: { capture: 0.8, safety: 1.8, home: 1, out: 1, lead: 1 },
  // Gets everyone home, one by one.
  nani: { capture: 0.7, safety: 1.2, home: 1.8, out: 1.2, lead: 1.5 },
  // Will chase anybody.
  chacha: { capture: 2, safety: 0.4, home: 0.8, out: 1.3, lead: 0.8 },
  // Races one pawn as far as it will go.
  bua: { capture: 1, safety: 0.7, home: 1.2, out: 0.5, lead: 4 },
};

export const FAVOURITE_SET: Record<Face, PawnSet> = {
  dadaji: "haathi",
  nani: "gumbad",
  chacha: "mukut",
  bua: "classic",
};
