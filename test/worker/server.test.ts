import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { env as rawEnv, exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import type { Env } from "../../worker/env";

const env = rawEnv as unknown as Env;
const app = (exports as unknown as { default: Fetcher }).default;
const BASE = "https://ludo.test";

class Client {
  messages: any[] = [];
  private waiters: (() => void)[] = [];
  closed = false;

  private constructor(readonly ws: WebSocket, readonly token: string) {
    ws.addEventListener("message", (e) => {
      if (e.data !== "pong") this.messages.push(JSON.parse(e.data as string));
      this.waiters.splice(0).forEach((f) => f());
    });
    ws.addEventListener("close", () => {
      this.closed = true;
      this.waiters.splice(0).forEach((f) => f());
    });
  }

  static async open(path: string, token: string) {
    const res = await app.fetch(BASE + path, { headers: { Upgrade: "websocket" } });
    if (!res.webSocket) throw new Error(`no socket: ${res.status}`);
    res.webSocket.accept();
    return new Client(res.webSocket, token);
  }

  static async room(code: string, token: string, name = "Tester") {
    const c = await Client.open(`/api/rooms/${code}/ws`, token);
    c.send({ t: "join", token, name });
    await c.until(() => c.state);
    return c;
  }

  send(msg: unknown) {
    this.ws.send(JSON.stringify(msg));
  }

  get state() {
    return this.messages.findLast((m) => m.t === "state");
  }

  async until<T>(check: () => T, ms = 5000): Promise<NonNullable<T>> {
    const end = Date.now() + ms;
    for (;;) {
      const value = check();
      if (value) return value;
      if (Date.now() > end) throw new Error(`timed out; last: ${JSON.stringify(this.messages.at(-1))}`);
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 50);
        this.waiters.push(() => { clearTimeout(timer); resolve(); });
      });
    }
  }
}

let n = 0;
const token = () => `test-token-${++n}-${crypto.randomUUID()}`;

async function newRoom(size = 2): Promise<string> {
  const res = await app.fetch(`${BASE}/api/rooms`, { method: "POST", body: JSON.stringify({ size }) });
  expect(res.status).toBe(201);
  return ((await res.json()) as { code: string }).code;
}

const room = (code: string) => env.ROOMS.getByName(code) as unknown as DurableObjectStub;

/** Makes the pending timeout due now and runs it. */
async function forceAlarm(code: string) {
  await runInDurableObject(room(code), (instance: any) => { instance.state.deadline = 1; });
  await runDurableObjectAlarm(room(code));
}

async function started() {
  const code = await newRoom();
  const tokens = [token(), token()];
  const a = await Client.room(code, tokens[0], "Asha");
  const b = await Client.room(code, tokens[1], "Bilal");
  await a.until(() => a.state.status === "playing");
  await b.until(() => b.state.status === "playing");
  return { code, tokens, players: [a, b] };
}

describe("rooms", () => {
  it("rejects bad sizes, bad codes and unknown rooms", async () => {
    const bad = await app.fetch(`${BASE}/api/rooms`, { method: "POST", body: JSON.stringify({ size: 9 }) });
    expect(bad.status).toBe(400);
    expect((await app.fetch(`${BASE}/api/rooms/ZZZZZZ`)).status).toBe(404);
    expect((await app.fetch(`${BASE}/api/rooms/nope`)).status).toBe(404);
    expect((await app.fetch(`${BASE}/api/games/ZZZZZZ`)).status).toBe(404);
  });

  it("starts when full, seats players in order, and lets latecomers watch", async () => {
    const { code, players } = await started();
    expect(players[0].state.you).toBe(0);
    expect(players[1].state.you).toBe(1);
    expect(players[0].state.seats.map((s: any) => [s.name, s.color])).toEqual([["Asha", "red"], ["Bilal", "yellow"]]);
    const watcher = await Client.room(code, token());
    expect(watcher.state).toMatchObject({ you: null, status: "playing" });
  });

  it("lets only the host start early, with the players present", async () => {
    const code = await newRoom(4);
    const a = await Client.room(code, token());
    const b = await Client.room(code, token());
    await a.until(() => a.state.seats.length === 2);
    b.send({ t: "start" });
    b.send({ t: "react", emoji: 1 });
    await a.until(() => a.messages.some((m) => m.t === "react"));
    expect(a.state.status).toBe("lobby");
    a.send({ t: "start" });
    await a.until(() => a.state.status === "playing");
    expect(a.state.seats.length).toBe(2);
  });

  it("refuses actions from the wrong player", async () => {
    const { players } = await started();
    const turn = players[0].state.turn;
    const other = players[1 - turn];
    other.send({ t: "roll" });
    other.send({ t: "react", emoji: 0 });
    await other.until(() => other.messages.some((m) => m.t === "react"));
    expect(other.state.seq).toBe(1);
    players[turn].send({ t: "roll" });
    await other.until(() => other.state.seq === 2);
    expect(other.state.events[0].slice(0, 2)).toEqual(["r", turn]);
  });

  it("never sends player ids or tokens to clients", async () => {
    const { players, tokens } = await started();
    const text = JSON.stringify(players[0].messages);
    expect(text).not.toContain("pid");
    for (const t of tokens) expect(text).not.toContain(t);
  });

  it("gives the seat back after a reconnect, with a bot playing meanwhile", async () => {
    const { code, players, tokens } = await started();
    const turn = players[0].state.turn;
    const other = players[1 - turn];
    players[turn].ws.close(1000, "gone");
    await other.until(() => other.state.seats[turn].bot === true);
    await forceAlarm(code);
    await other.until(() => other.state.seq > 1);
    const back = await Client.room(code, tokens[turn]);
    expect(back.state.you).toBe(turn);
    await other.until(() => other.state.seats[turn].bot === false);
  });

  it("auto-plays on timeout and hands over to a bot after two misses", async () => {
    const { code, players } = await started();
    const [a] = players;
    for (let i = 0; i < 30 && !a.state.seats.some((s: any) => s.bot); i++) {
      const seq = a.state.seq;
      await forceAlarm(code);
      await a.until(() => a.state.seq > seq);
    }
    const seat = a.state.seats.findIndex((s: any) => s.bot);
    expect(seat).toBeGreaterThanOrEqual(0);
    players[seat].send({ t: "back" });
    await a.until(() => !a.state.seats[seat].bot);
  });

  it("deletes an empty lobby once it expires", async () => {
    const code = await newRoom();
    await forceAlarm(code);
    expect((await app.fetch(`${BASE}/api/rooms/${code}`)).status).toBe(404);
  });
});

describe("a full game", () => {
  it("plays to the end, then appears in history, the feed and as a replay", async () => {
    const { code, players, tokens } = await started();
    const [a] = players;
    let sent = -1;
    while (a.state.status === "playing") {
      const s = a.state;
      if (s.seq === sent) { await a.until(() => a.state.seq > sent); continue; }
      sent = s.seq;
      players[s.turn].send(s.phase === "roll" ? { t: "roll" } : { t: "move", pawn: s.legal[s.legal.length - 1] });
    }
    expect(a.state.seats.map((s: any) => s.place).sort()).toEqual([1, 2]);

    const get = (path: string, t?: string) =>
      app.fetch(BASE + path, t ? { headers: { Authorization: `Bearer ${t}` } } : {}).then((r) => r.json()) as Promise<any>;
    let mine: any;
    for (let i = 0; i < 40; i++) {
      mine = await get("/api/mine", tokens[0]);
      if (mine.games.length) break;
      await new Promise((r) => setTimeout(r, 50));
    }
    expect(mine.stats.played).toBe(1);
    expect(mine.games[0].code).toBe(code);
    expect(mine.games[0].players.map((p: any) => p.you)).toEqual([true, false]);

    const feed = await get("/api/feed");
    expect(feed.games.some((g: any) => g.code === code)).toBe(true);
    expect(JSON.stringify(feed)).not.toContain("pid");

    const replay = await get(`/api/games/${code}`);
    expect(replay.log.filter((e: any) => e[0] === "f")).toHaveLength(2);

    a.send({ t: "rematch" });
    const next = await players[1].until(() => players[1].state.rematch);
    expect((await app.fetch(`${BASE}/api/rooms/${next}`)).status).toBe(200);
  }, 60_000);

  it("ends as abandoned when everyone leaves", async () => {
    const { code, players } = await started();
    players.forEach((p) => p.send({ t: "leave" }));
    await players[0].until(() => players[0].closed);
    await players[1].until(() => players[1].closed);
    const replay = (await (await app.fetch(`${BASE}/api/games/${code}`)).json()) as any;
    expect(replay.abandoned).toBe(true);
  });
});

describe("quick match", () => {
  it("pairs two strangers who asked for the same size", async () => {
    const tokens = [token(), token(), token()];
    const queue = async (t: string, size: number) => {
      const c = await Client.open("/api/match/ws", t);
      c.send({ t: "queue", token: t, name: "Q", size });
      return c;
    };
    const lone = await queue(tokens[2], 4);
    const a = await queue(tokens[0], 2);
    await a.until(() => a.messages.some((m) => m.t === "waiting" && m.count === 1));
    const b = await queue(tokens[1], 2);
    const find = (c: Client) => c.messages.find((m) => m.t === "matched")?.code;
    const code = await a.until(() => find(a));
    expect(await b.until(() => find(b))).toBe(code);
    expect(find(lone)).toBeUndefined();

    const p = await Client.room(code, tokens[0]);
    expect(p.state).toMatchObject({ status: "playing", you: 0, kind: "quick" });
    const stranger = await Client.room(code, token());
    expect(stranger.state.you).toBeNull();
  });

  it("does not match someone with their own second tab", async () => {
    const t = token();
    const first = await Client.open("/api/match/ws", t);
    first.send({ t: "queue", token: t, name: "Me", size: 2 });
    await first.until(() => first.messages.length);
    const second = await Client.open("/api/match/ws", t);
    second.send({ t: "queue", token: t, name: "Me", size: 2 });
    await first.until(() => first.closed);
    await second.until(() => second.messages.some((m) => m.t === "waiting" && m.count === 1));
    expect(second.messages.some((m) => m.t === "matched")).toBe(false);
  });
});
