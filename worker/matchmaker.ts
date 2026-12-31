import { DurableObject } from "cloudflare:workers";
import type { Env } from "./env";
import { createRoom, isSize, newSeat, parseMessage, pawnsEach, playerId, upgrade } from "./identity";
import type { NewSeat } from "./room";

interface Waiting extends NewSeat {
  size: number;
  each: 2 | 4;
  since: number;
}

/** Clients ping every 20 s; anyone silent for this long is gone. */
const STALE_MS = 50_000;

/** Pairs up strangers. The queue is the set of open sockets, so nothing needs storing. */
export class Matchmaker extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  async waiting(): Promise<number> {
    return this.queue().length;
  }

  async fetch(request: Request): Promise<Response> {
    return upgrade(this.ctx, request);
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    const msg = parseMessage(raw);
    if (msg?.t !== "queue") return;
    const pid = await playerId(msg.token);
    const size = msg.size;
    const each = pawnsEach(msg.pawns);
    if (!pid || !isSize(size)) return ws.close(4400, "bad request");

    // A second tab replaces the first, so nobody is matched against themselves.
    for (const other of this.queue()) {
      if (other.pid === pid && other.ws !== ws) this.dismiss(other.ws, "replaced");
    }
    ws.serializeAttachment({ ...newSeat(pid, msg), size, each, since: Date.now() } satisfies Waiting);

    const group = this.queue().filter((w) => w.size === size && w.each === each).slice(0, size);
    if (group.length === size) {
      // Take them out of the queue before awaiting so nobody is matched twice.
      for (const w of group) w.ws.serializeAttachment(null);
      const code = await createRoom(this.env, {
        kind: "quick",
        size,
        each,
        seats: group.map(({ pid, name, face, look }) => ({ pid, name, face, look })),
      });
      for (const w of group) this.send(w.ws, { t: "matched", code });
    }
    this.announce();
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    ws.serializeAttachment(null);
    this.announce();
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    ws.serializeAttachment(null);
    this.announce();
  }

  private queue(): (Waiting & { ws: WebSocket })[] {
    const now = Date.now();
    const list: (Waiting & { ws: WebSocket })[] = [];
    for (const ws of this.ctx.getWebSockets()) {
      const w = ws.deserializeAttachment() as Waiting | null;
      if (!w) continue;
      const seen = this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? w.since;
      if (now - Math.max(seen, w.since) > STALE_MS) this.dismiss(ws, "stale");
      else list.push({ ...w, ws });
    }
    return list.sort((a, b) => a.since - b.since);
  }

  private announce() {
    const queue = this.queue();
    for (const w of queue) {
      this.send(w.ws, { t: "waiting", count: queue.filter((x) => x.size === w.size && x.each === w.each).length, size: w.size });
    }
  }

  private dismiss(ws: WebSocket, reason: string) {
    ws.serializeAttachment(null);
    ws.close(4000, reason);
  }

  private send(ws: WebSocket, data: unknown) {
    try {
      ws.send(JSON.stringify(data));
    } catch {
      // The close handler will deal with it.
    }
  }
}
