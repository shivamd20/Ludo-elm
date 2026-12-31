import type { Archive } from "./archive";
import type { Matchmaker } from "./matchmaker";
import type { GameRoom } from "./room";

export interface Env {
  ROOMS: DurableObjectNamespace<GameRoom>;
  MATCHMAKER: DurableObjectNamespace<Matchmaker>;
  ARCHIVE: DurableObjectNamespace<Archive>;
  CREATE_LIMIT: RateLimit;
}

export const archive = (env: Env) => env.ARCHIVE.getByName("games");
export const matchmaker = (env: Env) => env.MATCHMAKER.getByName("public");
