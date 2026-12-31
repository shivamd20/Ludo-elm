import type { Env } from "./env";
import type { NewSeat } from "./room";

/** No I, L, O, 0 or 1: codes get read aloud and typed on phones. */
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const CODE_PATTERN = /^[A-HJKMNP-Z2-9]{6}$/;

/** Unbiased integer in [0, n). */
export function randomInt(n: number): number {
  const limit = 256 - (256 % n);
  const byte = new Uint8Array(1);
  do crypto.getRandomValues(byte);
  while (byte[0] >= limit);
  return byte[0] % n;
}

/**
 * Browsers hold a random secret token. Only its hash is stored or passed
 * around, so nothing the server keeps can be used to take over a seat.
 */
export async function playerId(token: unknown): Promise<string | null> {
  if (typeof token !== "string" || token.length < 16 || token.length > 100) return null;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(digest).slice(0, 16)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function cleanName(name: unknown): string {
  if (typeof name !== "string") return "Player";
  const cleaned = name.replace(/[\p{C}\p{Zl}\p{Zp}]/gu, "").replace(/\s+/g, " ").trim();
  return [...cleaned].slice(0, 16).join("") || "Player";
}

export async function createRoom(
  env: Env,
  kind: "private" | "quick",
  size: number,
  seats: NewSeat[] = [],
): Promise<string> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = Array.from({ length: 6 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
    if (await env.ROOMS.getByName(code).create(code, kind, size, seats)) return code;
  }
  throw new Error("could not allocate a room code");
}

export function parseMessage(raw: string | ArrayBuffer): Record<string, unknown> | null {
  if (typeof raw !== "string" || raw.length > 1024) return null;
  try {
    const value = JSON.parse(raw);
    return value && typeof value === "object" && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

export function upgrade(ctx: DurableObjectState, request: Request): Response {
  if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
    return new Response("Expected WebSocket", { status: 426 });
  }
  const { 0: client, 1: server } = new WebSocketPair();
  ctx.acceptWebSocket(server);
  return new Response(null, { status: 101, webSocket: client });
}
