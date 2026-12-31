import { archive, matchmaker, type Env } from "./env";
import { CODE_PATTERN, createRoom, isSize, pawnsEach, playerId } from "./identity";

export { Archive } from "./archive";
export { Matchmaker } from "./matchmaker";
export { GameRoom } from "./room";

const json = (body: unknown, status = 200, cache = "no-store") =>
  Response.json(body, { status, headers: { "Cache-Control": cache } });

const notFound = () => json({ error: "not found" }, 404);

async function api(request: Request, env: Env, url: URL): Promise<Response> {
  const [, , resource, code, action] = url.pathname.split("/");
  const route = `${request.method} ${resource}`;

  if (code !== undefined && resource !== "match" && !CODE_PATTERN.test(code)) return notFound();

  switch (route) {
    case "POST rooms": {
      if (code) return notFound();
      const { success } = await env.CREATE_LIMIT.limit({ key: request.headers.get("CF-Connecting-IP") ?? "local" });
      if (!success) return json({ error: "too many rooms, try again in a minute" }, 429);
      const body = (await request.json().catch(() => null)) as { size?: unknown; pawns?: unknown; solo?: unknown } | null;
      const size = body?.size;
      if (!isSize(size)) return json({ error: "size must be 2, 3 or 4" }, 400);
      return json({ code: await createRoom(env, { kind: body?.solo === true ? "solo" : "private", size, each: pawnsEach(body?.pawns) }) }, 201);
    }

    case "GET rooms": {
      if (!code) return notFound();
      const room = env.ROOMS.getByName(code);
      if (action === "ws") return room.fetch(request);
      const about = await room.about();
      return about ? json({ code, ...about }) : notFound();
    }

    case "GET match":
      return matchmaker(env).fetch(request);

    case "GET games": {
      if (!code) return notFound();
      const replay = await env.ROOMS.getByName(code).replay();
      // A finished game never changes.
      return replay ? json(replay, 200, "public, max-age=86400") : notFound();
    }

    case "GET feed": {
      const viewer = await playerId(bearer(request));
      const [games, waiting] = await Promise.all([
        archive(env).feed(before(url), viewer),
        matchmaker(env).waiting(),
      ]);
      return json({ games, waiting });
    }

    case "GET mine": {
      const pid = await playerId(bearer(request));
      return pid ? json(await archive(env).mine(pid, before(url))) : json({ error: "missing player token" }, 401);
    }
  }
  return notFound();
}

const bearer = (request: Request) => request.headers.get("Authorization")?.replace(/^Bearer /, "");

const before = (url: URL) => Number(url.searchParams.get("before")) || Number.MAX_SAFE_INTEGER;

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return notFound();
    try {
      return await api(request, env, url);
    } catch (error) {
      console.error(error);
      return json({ error: "something went wrong" }, 500);
    }
  },
} satisfies ExportedHandler<Env>;
