import { DurableObject } from "cloudflare:workers";
import { botPick, legalPawns, move, newGame, roll, type Color, type Ev, type Game } from "../shared/engine";
import { eventsMs } from "../shared/timing";
import type { GameRecord } from "./archive";
import { archive, type Env } from "./env";
import { cleanName, createRoom, parseMessage, playerId, randomInt, upgrade } from "./identity";

export const TURN_MS = 20_000;
/** How long a dropped player has before a bot plays their turn. */
export const DROP_GRACE_MS = 8_000;
const BOT_MS = 900;
const ABANDON_MS = 30 * 60_000;
const LOBBY_MS = 2 * 60 * 60_000;
const MAX_SOCKETS = 40;
/** Missing this many turns in a row hands the seat to a bot until the player acts. */
const IDLE_LIMIT = 2;
export const EMOJI_COUNT = 8;

export interface NewSeat {
  pid: string;
  name: string;
}

interface Seat extends NewSeat {
  left: boolean;
  idle: number;
  droppedAt: number;
}

interface State {
  code: string;
  kind: "private" | "quick";
  status: "lobby" | "playing" | "done";
  size: number;
  createdAt: number;
  startedAt: number;
  endedAt: number;
  abandoned: boolean;
  archived: boolean;
  seats: Seat[];
  game: Game | null;
  log: Ev[];
  seq: number;
  /** When the current animation finishes on clients. */
  readyAt: number;
  /** When the server acts next: a turn timeout, a bot move, or giving up on an empty room. */
  deadline: number;
  rematch: string | null;
}

interface Attachment {
  pid: string;
  reactedAt: number;
}

export interface Replay {
  code: string;
  kind: string;
  startedAt: number;
  endedAt: number;
  abandoned: boolean;
  players: { name: string; color: Color; place: number; captures: number; bot: boolean }[];
  log: Ev[];
}

export class GameRoom extends DurableObject<Env> {
  private state: State | undefined;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.state = ctx.storage.kv.get<State>("state");
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  // ---- RPC -----------------------------------------------------------------

  /** Returns false when the code is already taken. */
  async create(code: string, kind: State["kind"], size: number, seats: NewSeat[]): Promise<boolean> {
    if (this.state) return false;
    const now = Date.now();
    this.state = {
      code,
      kind,
      status: "lobby",
      size,
      createdAt: now,
      startedAt: 0,
      endedAt: 0,
      abandoned: false,
      archived: false,
      seats: seats.map((s) => ({ ...s, left: false, idle: 0, droppedAt: now })),
      game: null,
      log: [],
      seq: 0,
      readyAt: now,
      deadline: now + LOBBY_MS,
      rematch: null,
    };
    if (seats.length === size) this.start(this.state);
    await this.commit(this.state);
    return true;
  }

  async exists(): Promise<boolean> {
    return this.state !== undefined;
  }

  async replay(): Promise<Replay | null> {
    const s = this.state;
    if (!s?.game || s.status !== "done") return null;
    return {
      code: s.code,
      kind: s.kind,
      startedAt: s.startedAt,
      endedAt: s.endedAt,
      abandoned: s.abandoned,
      players: this.players(s),
      log: s.log,
    };
  }

  // ---- Sockets ---------------------------------------------------------------

  async fetch(request: Request): Promise<Response> {
    if (!this.state) return new Response("No such room", { status: 404 });
    if (this.ctx.getWebSockets().length >= MAX_SOCKETS) return new Response("Room is full", { status: 503 });
    return upgrade(this.ctx, request);
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    const s = this.state;
    const msg = parseMessage(raw);
    if (!s || !msg) return;

    if (msg.t === "join") {
      const pid = await playerId(msg.token);
      if (!pid) return ws.close(4400, "bad token");
      await this.join(s, ws, pid, cleanName(msg.name));
      return;
    }

    const att = ws.deserializeAttachment() as Attachment | null;
    if (!att) return;
    const seat = s.seats.findIndex((x) => x.pid === att.pid);
    if (seat < 0) return;

    switch (msg.t) {
      case "start":
        if (s.status === "lobby" && seat === this.host(s) && s.seats.length >= 2) {
          this.start(s);
          await this.commit(s);
        }
        return;
      case "roll":
        if (this.canAct(s, seat, "roll")) await this.act(s, roll(s.game!, randomInt(6) + 1), seat);
        return;
      case "move":
        if (this.canAct(s, seat, "move") && typeof msg.pawn === "number") {
          const events = move(s.game!, msg.pawn);
          if (events.length) await this.act(s, events, seat);
        }
        return;
      case "back":
        s.seats[seat].idle = 0;
        this.reschedule(s);
        await this.commit(s);
        return;
      case "react": {
        const now = Date.now();
        const emoji = msg.emoji;
        if (typeof emoji !== "number" || !Number.isInteger(emoji) || emoji < 0 || emoji >= EMOJI_COUNT) return;
        if (now - att.reactedAt < 700) return;
        ws.serializeAttachment({ ...att, reactedAt: now } satisfies Attachment);
        this.broadcast(JSON.stringify({ t: "react", seat, emoji }));
        return;
      }
      case "leave":
        await this.leave(s, seat);
        ws.close(1000, "left");
        return;
      case "rematch":
        if (s.status === "done" && !s.rematch) {
          const code = await createRoom(this.env, "private", s.seats.length);
          // Another player may have asked while the room was being created.
          s.rematch ??= code;
          await this.commit(s);
        }
        return;
    }
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    await this.dropped(ws);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.dropped(ws);
  }

  private async dropped(ws: WebSocket) {
    const s = this.state;
    const att = ws.deserializeAttachment() as Attachment | null;
    ws.serializeAttachment(null);
    const seat = s?.seats.find((x) => x.pid === att?.pid);
    if (!s || !seat || this.online().has(seat.pid)) return;
    seat.droppedAt = Date.now();
    this.reschedule(s);
    await this.commit(s);
  }

  private async join(s: State, ws: WebSocket, pid: string, name: string) {
    ws.serializeAttachment({ pid, reactedAt: 0 } satisfies Attachment);
    const seat = s.seats.find((x) => x.pid === pid);
    if (seat) {
      seat.left = false;
      seat.idle = 0;
      if (s.status === "lobby") seat.name = name;
    } else if (s.status === "lobby" && s.seats.length < s.size) {
      s.seats.push({ pid, name, left: false, idle: 0, droppedAt: 0 });
    } else {
      // Everyone else watches.
      ws.send(this.view(s, pid, []));
      return;
    }
    const online = this.online();
    if (s.status === "lobby" && s.seats.length === s.size && s.seats.every((x) => online.has(x.pid))) this.start(s);
    else this.reschedule(s);
    await this.commit(s);
  }

  private async leave(s: State, seat: number) {
    if (s.status === "lobby") {
      s.seats.splice(seat, 1);
    } else if (s.status === "playing") {
      s.seats[seat].left = true;
      if (s.seats.every((x) => x.left)) this.finish(s, true);
      else this.reschedule(s);
    } else return;
    await this.commit(s);
  }

  // ---- Game ------------------------------------------------------------------

  private start(s: State) {
    const now = Date.now();
    s.size = s.seats.length;
    s.status = "playing";
    s.startedAt = now;
    s.game = newGame(s.size);
    s.game.turn = randomInt(s.size);
    s.seq = 1;
    s.readyAt = now;
    this.reschedule(s);
  }

  private canAct(s: State, seat: number, phase: Game["phase"]) {
    return s.status === "playing" && s.game!.turn === seat && s.game!.phase === phase;
  }

  /** Applies the outcome of an action. `by` is the seat of the human who acted, if any. */
  private async act(s: State, events: Ev[], by?: number) {
    if (by !== undefined) s.seats[by].idle = 0;
    s.log.push(...events);
    s.seq++;
    s.readyAt = Math.max(Date.now(), by === undefined ? s.readyAt : 0) + eventsMs(events);
    if (s.game!.phase === "over") this.finish(s, false);
    else this.reschedule(s);
    await this.commit(s, events);
  }

  private finish(s: State, abandoned: boolean) {
    s.status = "done";
    s.abandoned = abandoned;
    s.endedAt = Date.now();
    s.deadline = 0;
  }

  private botControls(s: State, seat: Seat, online: Set<string>) {
    return seat.left || seat.idle >= IDLE_LIMIT || !online.has(seat.pid);
  }

  /** Works out when the server must act next. */
  private reschedule(s: State) {
    const now = Date.now();
    const online = this.online();
    if (s.status === "lobby") {
      s.deadline = now + LOBBY_MS;
    } else if (s.status === "playing") {
      const seat = s.seats[s.game!.turn];
      if (!s.seats.some((x) => !x.left && online.has(x.pid))) {
        // Nobody is here, so hold the game until someone returns.
        s.deadline = now + ABANDON_MS;
      } else if (this.botControls(s, seat, online)) {
        const waitForReturn = seat.left || seat.idle >= IDLE_LIMIT ? 0 : seat.droppedAt + DROP_GRACE_MS;
        s.deadline = Math.max(now, s.readyAt + BOT_MS, waitForReturn);
      } else {
        // Keep a running countdown when this is just someone else connecting.
        const fresh = Math.max(now, s.readyAt) + TURN_MS;
        const running = s.deadline > now && s.deadline <= fresh && s.readyAt <= now && this.countingFor === s.seq;
        s.deadline = running ? s.deadline : fresh;
        this.countingFor = s.seq;
      }
    }
  }
  private countingFor = -1;

  async alarm(): Promise<void> {
    const s = this.state;
    if (!s) return;
    const now = Date.now();

    if (s.status === "done") {
      if (!s.archived) await this.record(s);
      return;
    }
    if (now < s.deadline - 20) {
      await this.ctx.storage.setAlarm(s.deadline);
      return;
    }
    if (s.status === "lobby") {
      if (this.ctx.getWebSockets().length > 0) {
        this.reschedule(s);
        await this.commit(s);
      } else {
        this.state = undefined;
        await this.ctx.storage.deleteAlarm();
        await this.ctx.storage.deleteAll();
      }
      return;
    }

    const online = this.online();
    if (!s.seats.some((x) => !x.left && online.has(x.pid))) {
      this.finish(s, true);
      await this.commit(s);
      return;
    }
    const g = s.game!;
    const seat = s.seats[g.turn];
    if (!this.botControls(s, seat, online)) seat.idle++;
    await this.act(s, g.phase === "roll" ? roll(g, randomInt(6) + 1) : move(g, botPick(g)));
  }

  // ---- Output ------------------------------------------------------------------

  /** Persists, arms the alarm, then tells everyone. */
  private async commit(s: State, events: Ev[] = []) {
    this.ctx.storage.kv.put("state", s);
    if (s.deadline > 0) await this.ctx.storage.setAlarm(s.deadline);
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment() as Attachment | null;
      if (att) this.send(ws, this.view(s, att.pid, events));
    }
    if (s.status === "done" && !s.archived) await this.record(s);
  }

  private async record(s: State) {
    // An abandoned game nobody really played is not worth a history entry.
    if (s.abandoned && s.log.length < 20) return;
    try {
      const record: GameRecord = {
        code: s.code,
        kind: s.kind,
        startedAt: s.startedAt,
        endedAt: s.endedAt,
        abandoned: s.abandoned,
        rolls: s.log.filter((e) => e[0] === "r").length,
        players: this.players(s).map((p, i) => ({ ...p, pid: s.seats[i].pid })),
      };
      await archive(this.env).record(record);
      s.archived = true;
      this.ctx.storage.kv.put("state", s);
    } catch (error) {
      console.error("archiving failed, will retry", error);
      await this.ctx.storage.setAlarm(Date.now() + 30_000);
    }
  }

  private players(s: State) {
    return s.seats.map((seat, i) => ({
      name: seat.name,
      color: s.game!.colors[i],
      place: s.game!.places[i],
      captures: s.game!.captures[i],
      bot: seat.left || seat.idle >= IDLE_LIMIT,
    }));
  }

  private online(): Set<string> {
    const pids = new Set<string>();
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment() as Attachment | null;
      if (att) pids.add(att.pid);
    }
    return pids;
  }

  /** The longest-seated player who is present can start the game. */
  private host(s: State): number {
    const online = this.online();
    return s.seats.findIndex((x) => online.has(x.pid));
  }

  private view(s: State, pid: string, events: Ev[]): string {
    const now = Date.now();
    const online = this.online();
    const you = s.seats.findIndex((x) => x.pid === pid);
    const g = s.game;
    return JSON.stringify({
      t: "state",
      code: s.code,
      kind: s.kind,
      status: s.status,
      abandoned: s.abandoned,
      size: s.size,
      you: you < 0 ? null : you,
      host: s.status === "lobby" && you >= 0 && you === this.host(s),
      seats: s.seats.map((x, i) => ({
        name: x.name,
        color: g ? g.colors[i] : null,
        online: online.has(x.pid) && !x.left,
        bot: s.status === "playing" && this.botControls(s, x, online),
        place: g ? g.places[i] : 0,
        captures: g ? g.captures[i] : 0,
      })),
      pawns: g ? g.pawns : [],
      turn: g ? g.turn : 0,
      phase: g ? g.phase : "roll",
      dice: g ? g.dice : 0,
      legal: g ? legalPawns(g) : [],
      left: Math.max(0, Math.min(TURN_MS, s.deadline - Math.max(now, s.readyAt))),
      seq: s.seq,
      events,
      rematch: s.rematch,
    });
  }

  private broadcast(data: string) {
    for (const ws of this.ctx.getWebSockets()) if (ws.deserializeAttachment()) this.send(ws, data);
  }

  private send(ws: WebSocket, data: string) {
    try {
      ws.send(data);
    } catch {
      // The close handler will deal with it.
    }
  }
}
