import { DurableObject } from "cloudflare:workers";
import type { Face } from "../shared/cast";
import type { Color } from "../shared/engine";
import type { Env } from "./env";

interface RecordedPlayer {
  pid: string;
  name: string;
  color: Color;
  place: number;
  captures: number;
  bot: boolean;
  /** Missing from games recorded before the family joined. */
  face?: Face;
  computer?: boolean;
}

export interface GameRecord {
  code: string;
  kind: string;
  startedAt: number;
  endedAt: number;
  abandoned: boolean;
  rolls: number;
  players: RecordedPlayer[];
}

export interface GameSummary extends Omit<GameRecord, "players"> {
  players: (Omit<RecordedPlayer, "pid"> & { you: boolean })[];
}

export interface Stats {
  played: number;
  won: number;
  captures: number;
}

const PAGE = 20;

/** Index of finished games. The move-by-move logs stay in each game's own room. */
export class Archive extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS games (
        code TEXT PRIMARY KEY,
        ended_at INTEGER NOT NULL,
        abandoned INTEGER NOT NULL,
        record TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS games_feed ON games (abandoned, ended_at DESC);
      CREATE TABLE IF NOT EXISTS players (
        pid TEXT NOT NULL,
        ended_at INTEGER NOT NULL,
        code TEXT NOT NULL,
        place INTEGER NOT NULL,
        captures INTEGER NOT NULL,
        PRIMARY KEY (pid, ended_at, code)
      ) WITHOUT ROWID;
    `);
  }

  /** Safe to call again for the same game. */
  async record(game: GameRecord): Promise<void> {
    this.ctx.storage.transactionSync(() => {
      this.ctx.storage.sql.exec(
        "INSERT OR REPLACE INTO games (code, ended_at, abandoned, record) VALUES (?, ?, ?, ?)",
        game.code,
        game.endedAt,
        game.abandoned ? 1 : 0,
        JSON.stringify(game),
      );
      for (const p of game.players) {
        if (p.computer) continue;
        this.ctx.storage.sql.exec(
          "INSERT OR REPLACE INTO players (pid, ended_at, code, place, captures) VALUES (?, ?, ?, ?, ?)",
          p.pid,
          game.endedAt,
          game.code,
          game.abandoned ? 0 : p.place,
          p.captures,
        );
      }
    });
  }

  /** Games between people. Playing alone against the computer stays out of the public list. */
  async feed(before: number, viewer: string | null): Promise<GameSummary[]> {
    return this.ctx.storage.sql
      .exec<{ record: string }>(
        `SELECT record FROM games
         WHERE abandoned = 0 AND ended_at < ? AND json_extract(record, '$.kind') <> 'solo'
         ORDER BY ended_at DESC LIMIT ?`,
        before,
        PAGE,
      )
      .toArray()
      .map((row) => summarise(row.record, viewer));
  }

  async mine(pid: string, before: number): Promise<{ games: GameSummary[]; stats: Stats }> {
    const games = this.ctx.storage.sql
      .exec<{ record: string }>(
        `SELECT g.record FROM players p JOIN games g ON g.code = p.code
         WHERE p.pid = ? AND p.ended_at < ? ORDER BY p.ended_at DESC LIMIT ?`,
        pid,
        before,
        PAGE,
      )
      .toArray()
      .map((row) => summarise(row.record, pid));
    const stats = this.ctx.storage.sql
      .exec<{ played: number; won: number; captures: number }>(
        `SELECT COUNT(*) AS played, COALESCE(SUM(place = 1), 0) AS won, COALESCE(SUM(captures), 0) AS captures
         FROM players WHERE pid = ?`,
        pid,
      )
      .one();
    return { games, stats };
  }
}

/** Player ids never leave the server. */
function summarise(record: string, viewer: string | null): GameSummary {
  const { players, ...game } = JSON.parse(record) as GameRecord;
  return { ...game, players: players.map(({ pid, ...p }) => ({ ...p, you: pid === viewer })) };
}
