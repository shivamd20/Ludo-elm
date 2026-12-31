import { PLAIN, type Style } from "./cast";

/**
 * Pure Ludo rules. The server is the only place that runs these; clients
 * receive the resulting events and animate them.
 *
 * A pawn's position is its progress along its own route:
 *   -1        in the yard
 *   0..50     on the shared 52-cell track (0 is the colour's start cell)
 *   51..55    in the colour's home column
 *   56        home
 */
export const COLORS = ["red", "green", "yellow", "blue"] as const;
export type Color = (typeof COLORS)[number];

export const YARD = -1;
export const LAST_TRACK = 50;
export const HOME = 56;

const START: Record<Color, number> = { red: 2, green: 15, yellow: 28, blue: 41 };
/** Start cells and stars: pawns here cannot be captured. */
export const SAFE_CELLS = new Set([2, 15, 28, 41, 10, 23, 36, 49]);

/**
 * Events are compact arrays because the same encoding is stored as the replay log.
 *   ["r", seat, value]                          rolled
 *   ["m", seat, pawn, from, to, [[seat, pawn]]] moved, capturing the listed pawns
 *   ["s", seat, "none" | "three"]               turn lost: no legal move / third six
 *   ["f", seat, place]                          seat finished in that place
 */
export type Ev =
  | ["r", number, number]
  | ["m", number, number, number, number, [number, number][]]
  | ["s", number, "none" | "three"]
  | ["f", number, number];

export interface Game {
  colors: Color[];
  pawns: number[][];
  turn: number;
  phase: "roll" | "move" | "over";
  dice: number;
  /** Consecutive sixes rolled in the current turn. */
  sixes: number;
  /** Finishing place per seat, 0 while still playing. */
  places: number[];
  captures: number[];
}

export function colorsFor(players: number): Color[] {
  if (players === 2) return ["red", "yellow"];
  if (players === 3) return ["red", "green", "yellow"];
  return ["red", "green", "yellow", "blue"];
}

/** A short game has two pawns each, and the first is already out so nobody waits for a 6 to begin. */
export const startingPawns = (each: number): number[] => (each === 2 ? [0, YARD] : [YARD, YARD, YARD, YARD]);

export function newGame(players: number, each = 4): Game {
  const colors = colorsFor(players);
  return {
    colors,
    pawns: colors.map(() => startingPawns(each)),
    turn: 0,
    phase: "roll",
    dice: 0,
    sixes: 0,
    places: colors.map(() => 0),
    captures: colors.map(() => 0),
  };
}

/** Shared track cell (1..52), or null when the pawn is off the shared track. */
export function trackCell(color: Color, progress: number): number | null {
  if (progress < 0 || progress > LAST_TRACK) return null;
  return ((START[color] - 1 + progress) % 52) + 1;
}

export function target(progress: number, dice: number): number | null {
  if (progress === YARD) return dice === 6 ? 0 : null;
  return progress + dice <= HOME ? progress + dice : null;
}

export function legalPawns(g: Game): number[] {
  if (g.phase !== "move") return [];
  return movable(g, g.dice);
}

function movable(g: Game, dice: number): number[] {
  return g.pawns[g.turn].flatMap((p, i) => (p < HOME && target(p, dice) !== null ? [i] : []));
}

function passTurn(g: Game) {
  g.sixes = 0;
  g.dice = 0;
  g.phase = "roll";
  do g.turn = (g.turn + 1) % g.colors.length;
  while (g.places[g.turn] > 0);
}

export function roll(g: Game, value: number): Ev[] {
  if (g.phase !== "roll") return [];
  const seat = g.turn;
  const events: Ev[] = [["r", seat, value]];
  g.sixes = value === 6 ? g.sixes + 1 : 0;

  if (g.sixes === 3) {
    events.push(["s", seat, "three"]);
    passTurn(g);
    return events;
  }

  const options = movable(g, value);
  if (options.length === 0) {
    events.push(["s", seat, "none"]);
    passTurn(g);
    return events;
  }

  g.dice = value;
  g.phase = "move";
  // Nothing to decide when every option starts from the same square.
  const from = g.pawns[seat][options[0]];
  if (options.every((i) => g.pawns[seat][i] === from)) events.push(...move(g, options[0]));
  return events;
}

export function captured(g: Game, seat: number, to: number): [number, number][] {
  const cell = trackCell(g.colors[seat], to);
  if (cell === null || SAFE_CELLS.has(cell)) return [];
  const hits: [number, number][] = [];
  g.pawns.forEach((pawns, s) => {
    if (s === seat) return;
    pawns.forEach((p, i) => {
      if (trackCell(g.colors[s], p) === cell) hits.push([s, i]);
    });
  });
  return hits;
}

export interface Option {
  pawn: number;
  from: number;
  to: number;
  hits: [number, number][];
  /** Lands where nobody can capture it. */
  safe: boolean;
}

/** Every legal move and what it would do, so clients can explain the choice. */
export function options(g: Game): Option[] {
  return legalPawns(g).map((pawn) => {
    const from = g.pawns[g.turn][pawn];
    const to = target(from, g.dice)!;
    const cell = trackCell(g.colors[g.turn], to);
    return { pawn, from, to, hits: captured(g, g.turn, to), safe: cell === null || SAFE_CELLS.has(cell) };
  });
}

export function move(g: Game, pawn: number): Ev[] {
  if (!legalPawns(g).includes(pawn)) return [];
  const seat = g.turn;
  const from = g.pawns[seat][pawn];
  const to = target(from, g.dice)!;
  const hits = captured(g, seat, to);

  g.pawns[seat][pawn] = to;
  for (const [s, i] of hits) g.pawns[s][i] = YARD;
  g.captures[seat] += hits.length;
  const events: Ev[] = [["m", seat, pawn, from, to, hits]];

  if (g.pawns[seat].every((p) => p === HOME)) {
    const place = Math.max(...g.places) + 1;
    g.places[seat] = place;
    events.push(["f", seat, place]);
    const left = g.places.flatMap((p, i) => (p === 0 ? [i] : []));
    if (left.length === 1) {
      g.places[left[0]] = place + 1;
      events.push(["f", left[0], place + 1]);
      g.phase = "over";
      g.dice = 0;
      return events;
    }
    passTurn(g);
    return events;
  }

  const again = g.dice === 6 || hits.length > 0 || to === HOME;
  if (again) {
    g.dice = 0;
    g.phase = "roll";
  } else {
    passTurn(g);
  }
  return events;
}

/** Ends a game early, placing whoever is still playing by how far they have come. */
export function conclude(g: Game): Ev[] {
  const distance = (seat: number) => g.pawns[seat].reduce((sum, p) => sum + p, 0);
  const rest = g.places.flatMap((p, i) => (p === 0 ? [i] : [])).sort((a, b) => distance(b) - distance(a));
  const events: Ev[] = rest.map((seat) => {
    g.places[seat] = Math.max(...g.places) + 1;
    return ["f", seat, g.places[seat]];
  });
  g.phase = "over";
  g.dice = 0;
  return events;
}

/** How many opposing pawns could capture a pawn of `seat` standing at `progress` with one roll. */
function threats(g: Game, seat: number, progress: number): number {
  const cell = trackCell(g.colors[seat], progress);
  if (cell === null || SAFE_CELLS.has(cell)) return 0;
  let n = 0;
  g.pawns.forEach((pawns, s) => {
    if (s === seat || g.places[s] > 0) return;
    for (const p of pawns) {
      if (p < 0) continue;
      for (let d = 1; d <= 6; d++) if (trackCell(g.colors[s], p + d) === cell) n++;
    }
  });
  return n;
}

/** The move a computer player makes. Stand-ins for absent players use the plain style. */
export function botPick(g: Game, style: Style = PLAIN): number {
  const seat = g.turn;
  let best = -1;
  let bestScore = -Infinity;
  for (const { pawn, from, to, hits } of options(g)) {
    let score = (to / 10) * style.lead;
    for (const [s, p] of hits) score += (40 + g.pawns[s][p]) * style.capture;
    if (to === HOME) score += 35 * style.home;
    if (from === YARD) score += 25 * style.out;
    if (from <= LAST_TRACK && to > LAST_TRACK) score += 20 * style.home;
    score += (threats(g, seat, from) - threats(g, seat, to)) * (6 + from / 5) * style.safety;
    if (score > bestScore) {
      best = pawn;
      bestScore = score;
    }
  }
  return best;
}
