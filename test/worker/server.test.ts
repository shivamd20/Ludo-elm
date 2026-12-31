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

const room = (code: string) => env.ROOMS.getByName(code) as any;

/** Makes the pending timeout due now and runs it. */
async function forceAlarm(code: string) {
  await (runInDurableObject as any)(room(code), (instance: any) => { instance.state.deadline = 1; });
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
  it("falls back to known characters and pawn sets", async () => {
    const code = await newRoom();
    const t = token();
    const c = await Client.open(`/api/rooms/${code}/ws`, t);
    c.send({ t: "join", token: t, name: "Asha", face: "<script>", look: "haathi" });
    await c.until(() => c.state);
    expect(c.state.seats[0]).toMatchObject({ face: "dadaji", look: "haathi", computer: false });
  });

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

describe("alone against the family", () => {
  const solo = async (size: number, face?: string) => {
    const res = await app.fetch(`${BASE}/api/rooms`, {
      method: "POST",
      body: JSON.stringify({ size, pawns: 2, solo: true }),
    });
    const { code } = (await res.json()) as { code: string };
    const t = token();
    const c = await Client.open(`/api/rooms/${code}/ws`, t);
    c.send({ t: "join", token: t, name: "Asha", face });
    await c.until(() => c.state);
    return { code, t, c };
  };

  it("starts at once, with relatives other than the one the player chose", async () => {
    const { c } = await solo(4, "nani");
    expect(c.state).toMatchObject({ status: "playing", kind: "solo", each: 2, you: 0 });
    expect(c.state.seats.map((s: any) => s.computer)).toEqual([false, true, true, true]);
    expect(new Set(c.state.seats.map((s: any) => s.face))).toEqual(new Set(["nani", "dadaji", "chacha", "bua"]));
    expect(c.state.pawns.every((p: number[]) => p.length === 2)).toBe(true);
  });

  it("ends when the player leaves", async () => {
    const { code, c } = await solo(2);
    c.send({ t: "leave" });
    await c.until(() => c.closed);
    expect(((await (await app.fetch(`${BASE}/api/games/${code}`)).json()) as any).abandoned).toBe(true);
  });

  it("plays to the end, stays out of the public feed, and rematches with the same settings", async () => {
    const { code, t, c } = await solo(3);
    while (c.state.status === "playing") {
      const s = c.state;
      if (s.turn === 0) c.send(s.phase === "roll" ? { t: "roll" } : { t: "move", pawn: s.options[0].pawn });
      else await forceAlarm(code);
      await c.until(() => c.state.seq > s.seq);
    }
    expect(c.state.seats.map((s: any) => s.place).sort()).toEqual([1, 2, 3]);
    const get = (path: string) =>
      app.fetch(BASE + path, { headers: { Authorization: `Bearer ${t}` } }).then((r) => r.json()) as Promise<any>;
    let mine: any;
    for (let i = 0; i < 40; i++) {
      mine = await get("/api/mine");
      if (mine.games.length) break;
      await new Promise((r) => setTimeout(r, 50));
    }
    expect(mine.games[0]).toMatchObject({ code, kind: "solo" });
    expect((await get("/api/feed")).games.some((g: any) => g.code === code)).toBe(false);
    expect((await get(`/api/games/${code}`)).each).toBe(2);

    c.send({ t: "rematch" });
    const next = await c.until(() => c.state.rematch);
    expect(await get(`/api/rooms/${next}`)).toEqual({ code: next, kind: "solo", status: "lobby" });
  }, 60_000);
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

    // A short game is a different queue.
    const short = await Client.open("/api/match/ws", tokens[2] + "x");
    short.send({ t: "queue", token: tokens[2] + "x", name: "Q", size: 4, pawns: 2 });
    await short.until(() => short.messages.some((m) => m.t === "waiting" && m.count === 1));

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
