# Ludo

Multiplayer Ludo on a 3D wooden board. No sign-up: share a link or find a match.

**Play: https://ludo.shvm.in**

- Private rooms by link or code, and quick matches with strangers, for 2 to 4 players
- Dice and rules run on the server, so nobody can cheat
- Drop out and a bot plays your turns until you come back
- Every finished game is kept, with a full 3D replay you can share

## How it fits together

| Part | What it does |
| --- | --- |
| `client/elm` | The whole app in Elm 0.19.3: pages, state, HUD, history and replays |
| `client/board` | `<ludo-board>`, a custom element that renders the board with Three.js |
| `client/main.ts`, `client/socket.ts` | Ports: player identity, WebSocket with reconnects, sharing |
| `shared/engine.ts` | The rules, as pure functions |
| `worker/room.ts` | `GameRoom` Durable Object, one per game: seats, dice, turn timers, bots, move log |
| `worker/matchmaker.ts` | `Matchmaker` Durable Object: the quick-match queue |
| `worker/archive.ts` | `Archive` Durable Object: SQLite index of finished games |

The server sends each position together with the events that led to it. The board
animates the events and tells Elm when it has caught up, and only then does the
next player's button light up.

There are no accounts. Each browser keeps a random secret token; the server stores
only its hash, and never sends it to other players.

## Rules

A 6 brings a pawn out. A 6, a capture or bringing a pawn home earns another roll.
A third 6 in a row loses the turn. Starred squares are safe. Home needs an exact roll.
Each turn has 20 seconds, after which the server plays for you.

## Development

```bash
npm install
npm run build && npx wrangler dev   # the Worker, on http://localhost:8787
npm run dev                         # in another terminal: the client with hot reload
```

```bash
npm test            # rules and Durable Object tests
npm run typecheck
npm run deploy      # needs `wrangler login`
```
