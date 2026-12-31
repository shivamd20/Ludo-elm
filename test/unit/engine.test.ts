import { describe, expect, it } from "vitest";
import {
  botPick, conclude, HOME, legalPawns, move, newGame, options, roll, SAFE_CELLS, trackCell, YARD, type Ev, type Game,
} from "../../shared/engine";
import { FACES, STYLES } from "../../shared/cast";

const game = (pawns: number[][], turn = 0): Game => ({ ...newGame(pawns.length), pawns, turn });
const yard = () => [YARD, YARD, YARD, YARD];

describe("track", () => {
  it("starts each colour on its start cell and ends one short of a full lap", () => {
    expect(trackCell("red", 0)).toBe(2);
    expect(trackCell("red", 50)).toBe(52);
    expect(trackCell("green", 50)).toBe(13);
    expect(trackCell("yellow", 50)).toBe(26);
    expect(trackCell("blue", 50)).toBe(39);
    expect(trackCell("red", 51)).toBeNull();
  });
});

describe("rolling", () => {
  it("passes the turn when nothing can move", () => {
    const g = newGame(2);
    expect(roll(g, 5)).toEqual([["r", 0, 5], ["s", 0, "none"]]);
    expect(g).toMatchObject({ turn: 1, phase: "roll" });
  });

  it("moves out automatically on a six and keeps the turn", () => {
    const g = newGame(2);
    expect(roll(g, 6)).toEqual([["r", 0, 6], ["m", 0, 0, YARD, 0, []]]);
    expect(g).toMatchObject({ turn: 0, phase: "roll" });
  });

  it("waits for a choice when options differ", () => {
    const g = game([[3, YARD, YARD, 10], yard()]);
    expect(roll(g, 6)).toEqual([["r", 0, 6]]);
    expect(legalPawns(g)).toEqual([0, 1, 2, 3]);
    expect(move(g, 3)).toEqual([["m", 0, 3, 10, 16, []]]);
    expect(g.turn).toBe(0);
  });

  it("forfeits the turn on a third six in a row", () => {
    const g = game([[3, 20, YARD, YARD], yard()]);
    roll(g, 6); move(g, 0);
    roll(g, 6); move(g, 0);
    expect(roll(g, 6)).toEqual([["r", 0, 6], ["s", 0, "three"]]);
    expect(g).toMatchObject({ turn: 1, sixes: 0 });
    expect(g.pawns[0]).toEqual([15, 20, YARD, YARD]);
  });

  it("does not count sixes across a different roll", () => {
    const g = game([[3, 20, YARD, YARD], yard()]);
    roll(g, 6); move(g, 0);
    roll(g, 6); move(g, 0);
    roll(g, 2);
    expect(g.sixes).toBe(0);
  });

  it("ignores rolls and moves out of phase", () => {
    const g = game([[3, 20, YARD, YARD], yard()]);
    expect(move(g, 0)).toEqual([]);
    roll(g, 4);
    expect(roll(g, 4)).toEqual([]);
    expect(move(g, 2)).toEqual([]);
  });
});

describe("captures", () => {
  // Red progress 30 is cell 32; yellow reaches cell 32 at progress 4.
  it("sends every opposing pawn on the cell home and grants another turn", () => {
    const g = game([[28, YARD, YARD, YARD], [4, 4, YARD, YARD]]);
    const events = roll(g, 2);
    expect(events[1]).toEqual(["m", 0, 0, 28, 30, [[1, 0], [1, 1]]]);
    expect(g.pawns[1]).toEqual(yard());
    expect(g).toMatchObject({ turn: 0, captures: [2, 0] });
  });

  it("never captures on stars or start cells", () => {
    // Cell 36 is a star: red progress 34, yellow progress 8.
    expect(SAFE_CELLS.has(36)).toBe(true);
    const g = game([[32, YARD, YARD, YARD], [8, YARD, YARD, YARD]]);
    roll(g, 2);
    expect(g.pawns[1][0]).toBe(8);
    expect(g.turn).toBe(1);
  });
});

describe("home", () => {
  it("needs an exact roll and rewards it with another turn", () => {
    const g = game([[54, YARD, YARD, YARD], yard()]);
    expect(roll(g, 3)[1]).toEqual(["s", 0, "none"]);
    g.turn = 0;
    roll(g, 2);
    expect(g.pawns[0][0]).toBe(HOME);
    expect(g.turn).toBe(0);
  });

  it("ends a two-player game when one player is home", () => {
    const g = game([[HOME, HOME, HOME, 55], yard()]);
    expect(roll(g, 1).slice(-2)).toEqual([["f", 0, 1], ["f", 1, 2]]);
    expect(g).toMatchObject({ phase: "over", places: [1, 2] });
  });

  it("plays on for the remaining places and skips finished players", () => {
    const g = game([[HOME, HOME, HOME, 55], [5, 9, YARD, YARD], yard()]);
    roll(g, 1);
    expect(g).toMatchObject({ phase: "roll", turn: 1, places: [1, 0, 0] });
    g.turn = 2;
    roll(g, 1);
    expect(g.turn).toBe(1);
  });
});

describe("whole games", () => {
  it.each([2, 3, 4])("finish with valid places for %i players, and the log replays to the same board", (n) => {
    for (let run = 0; run < 100; run++) {
      const g = newGame(n);
      const log: Ev[] = [];
      let guard = 0;
      while (g.phase !== "over") {
        if (++guard > 20_000) throw new Error("game did not end");
        log.push(...(g.phase === "roll" ? roll(g, 1 + Math.floor(Math.random() * 6)) : move(g, botPick(g))));
      }
      expect([...g.places].sort()).toEqual(Array.from({ length: n }, (_, i) => i + 1));

      const board = newGame(n).pawns;
      for (const e of log) {
        if (e[0] !== "m") continue;
        expect(board[e[1]][e[2]]).toBe(e[3]);
        board[e[1]][e[2]] = e[4];
        for (const [s, p] of e[5]) board[s][p] = YARD;
      }
      expect(board).toEqual(g.pawns);
    }
  });
});

describe("short games", () => {
  it("gives two pawns each, with one already out", () => {
    expect(newGame(3, 2).pawns).toEqual([[0, YARD], [0, YARD], [0, YARD]]);
  });

  it("is won with both pawns home", () => {
    const g = game([[HOME, 53], [0, YARD]]);
    expect(roll(g, 3)).toEqual([["r", 0, 3], ["m", 0, 1, 53, HOME, []], ["f", 0, 1], ["f", 1, 2]]);
    expect(g.phase).toBe("over");
  });
});

describe("options", () => {
  it("says what each move would do", () => {
    // Red on 3 lands on cell 10 (a star); red on 0 lands on yellow at cell 7.
    const g = game([[3, 0, YARD, YARD], [31, YARD, YARD, YARD]]);
    roll(g, 5);
    expect(options(g)).toEqual([
      { pawn: 0, from: 3, to: 8, hits: [], safe: true },
      { pawn: 1, from: 0, to: 5, hits: [[1, 0]], safe: false },
    ]);
  });
});

describe("concluding early", () => {
  it("places the rest by how far they have come", () => {
    const g = { ...game([[HOME, HOME], [3, YARD], [40, 2]]), places: [1, 0, 0] };
    expect(conclude(g)).toEqual([["f", 2, 2], ["f", 1, 3]]);
    expect(g).toMatchObject({ phase: "over", places: [1, 3, 2] });
  });
});

describe("family styles", () => {
  it.each(FACES)("%s finishes games with legal moves", (face) => {
    const g = newGame(2, 2);
    let turns = 0;
    while (g.phase !== "over" && ++turns < 5000) {
      if (g.phase === "roll") roll(g, 1 + Math.floor(Math.random() * 6));
      else expect(move(g, botPick(g, STYLES[face])).length).toBeGreaterThan(0);
    }
    expect(g.phase).toBe("over");
  });

  it("Chachaji goes for the capture", () => {
    const g = () => ({ ...game([[3, 0], [31, 37]]), phase: "move" as const, dice: 5 });
    expect(botPick(g(), STYLES.chacha)).toBe(1);
  });
});
