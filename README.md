# लूडो · Ludo

Ludo in a royal dice hall, made for the whole family. It opens in Hindi, switches
to English in one tap, says every number aloud and shows newcomers where to touch.

**Play: https://ludo.shvm.in**

- Play at once against the family (Dadaji, Nani, Chachaji and Bua, played by the computer), invite people over WhatsApp, or meet strangers online
- Short games with two pawns each, or full games with four
- Lamps earned by playing, and by a daily blessing, unlock new pawns, dice and halls
- Dice and rules run on the server, so nobody can cheat
- Drop out and the computer plays your turns until you come back
- Every finished game is kept, with a full 3D replay you can share

No sign-up.

## How it fits together

| Part | What it does |
| --- | --- |
| `client/elm` | The whole app in Elm 0.19.3: pages, state, lines the family says, history and replays |
| `client/board` | `<ludo-board>`, a custom element that renders the hall, dolls and board with Three.js, and makes every sound |
| `client/main.ts`, `client/socket.ts`, `client/speech.ts` | Ports: player identity, WebSocket with reconnects, the phone's own voice, sharing |
| `shared/engine.ts` | The rules, as pure functions |
| `shared/cast.ts` | The family: who they are and how each one plays |
| `worker/room.ts` | `GameRoom` Durable Object, one per game: seats, dice, turn timers, bots, move log |
| `worker/matchmaker.ts` | `Matchmaker` Durable Object: the quick-match queue |
| `worker/archive.ts` | `Archive` Durable Object: SQLite index of finished games |

The server sends each position together with the events that led to it. The board
animates the events and tells Elm when it has caught up, and only then does the
next player's button light up.

There are no accounts. Each browser keeps a random secret token; the server stores
only its hash, and never sends it to other players. Settings, lamps
and unlocked things stay in the browser. A game keeps the name, character and pawns each
player brought to the table.

Every string the player sees is written as `w "हिन्दी" "English"`, side by side in the Elm code.

## Rules

A 6 brings a pawn out. In a short game one pawn starts outside. A 6, a capture or bringing a pawn home earns another roll.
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
node tools/portraits.mjs   # redraw the portraits and treasure pictures from the 3D models; needs `npm run dev`
npm run deploy      # needs `wrangler login`
```
