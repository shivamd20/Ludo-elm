export type SocketEvent = { event: "open" } | { event: "lost" } | { event: "message"; data: unknown };

const PING_MS = 20_000;

/** One WebSocket at a time, which keeps reconnecting until it is closed or replaced. */
export class Socket {
  private ws: WebSocket | null = null;
  private target: { path: string; hello: unknown } | null = null;
  private attempt = 0;
  private retry = 0;
  private ping = 0;
  private lastHeard = 0;

  constructor(private emit: (event: SocketEvent) => void) {
    // Phones suspend background tabs; reconnect as soon as the player returns.
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) this.revive();
    });
    addEventListener("online", () => this.revive());
  }

  open(path: string, hello: unknown) {
    this.close();
    this.target = { path, hello };
    this.attempt = 0;
    this.dial();
  }

  send(message: unknown) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(message));
  }

  close() {
    this.target = null;
    this.drop();
  }

  private drop() {
    clearTimeout(this.retry);
    clearInterval(this.ping);
    const ws = this.ws;
    this.ws = null;
    ws?.close(1000);
  }

  private revive() {
    if (!this.target) return;
    const quiet = Date.now() - this.lastHeard > PING_MS * 1.5;
    if (this.ws?.readyState === WebSocket.OPEN && !quiet) return;
    this.attempt = 0;
    this.drop();
    this.dial();
  }

  private dial() {
    const target = this.target;
    if (!target) return;
    const ws = new WebSocket(location.origin.replace(/^http/, "ws") + target.path);
    this.ws = ws;
    ws.onopen = () => {
      if (ws !== this.ws) return;
      this.attempt = 0;
      this.lastHeard = Date.now();
      ws.send(JSON.stringify(target.hello));
      this.emit({ event: "open" });
      this.ping = window.setInterval(() => {
        // No answer to the last pings: the connection is dead even if the browser has not noticed.
        if (Date.now() - this.lastHeard > PING_MS * 2.5) this.lost(ws);
        else ws.send("ping");
      }, PING_MS);
    };
    ws.onmessage = (e) => {
      if (ws !== this.ws) return;
      this.lastHeard = Date.now();
      if (e.data !== "pong") this.emit({ event: "message", data: JSON.parse(e.data) });
    };
    ws.onclose = (e) => {
      // 4000 means another tab took this player's place in the queue.
      if (e.code === 4000 && ws === this.ws) this.target = null;
      this.lost(ws);
    };
  }

  private lost(ws: WebSocket) {
    if (ws !== this.ws) return;
    this.drop();
    this.emit({ event: "lost" });
    if (!this.target) return;
    const delay = Math.min(8000, 400 * 2 ** this.attempt++) * (0.7 + Math.random() * 0.6);
    this.retry = window.setTimeout(() => this.dial(), delay);
  }
}
