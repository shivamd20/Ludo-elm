import "@fontsource/baloo-2/devanagari-600.css";
import "@fontsource/baloo-2/devanagari-800.css";
import "@fontsource/baloo-2/latin-600.css";
import "@fontsource/baloo-2/latin-800.css";
import "@fontsource/mukta/devanagari-400.css";
import "@fontsource/mukta/devanagari-600.css";
import "@fontsource/mukta/latin-400.css";
import "@fontsource/mukta/latin-600.css";
import "@fontsource/yatra-one/devanagari-400.css";
import "@fontsource/yatra-one/latin-400.css";
import "./style.css";
import "./board/element";
import { Elm } from "./elm/Main.elm";
import { randomName } from "./names";
import { Socket } from "./socket";
import { hush, speak, type Line } from "./speech";

/** What this browser remembers. Elm owns every field but the first two; see Session.elm. */
interface Player {
  token: string;
  alias: [hindi: string, english: string];
  lang?: string;
  muted?: boolean;
  voice?: boolean;
}

type Outgoing =
  | { tag: "connect"; path: string; hello: unknown }
  | { tag: "send"; message: unknown }
  | { tag: "disconnect" }
  | { tag: "leave" }
  | { tag: "save"; player: Partial<Player> }
  | ({ tag: "speak" } & Line)
  | { tag: "share"; url: string; text: string };

const KEY = "ludo.player";

function loadPlayer(): Player {
  let saved: Partial<Player> = {};
  try {
    saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {};
  } catch {
    // Private mode or damaged data: play as someone new.
  }
  return {
    ...saved,
    token: saved.token ?? crypto.randomUUID() + crypto.randomUUID(),
    alias: saved.alias ?? randomName(),
  };
}

function savePlayer() {
  document.documentElement.lang = player.lang ?? "hi";
  try {
    localStorage.setItem(KEY, JSON.stringify(player));
  } catch {
    // Nothing persists, but this session still works.
  }
}

const player = loadPlayer();
savePlayer();

const app = Elm.Main.init({ flags: { ...player, origin: location.origin } });
const socket = new Socket((event) => app.ports.socketEvents.send(event));

app.ports.outgoing.subscribe((msg: Outgoing) => {
  switch (msg.tag) {
    case "connect":
      return socket.open(msg.path, msg.hello);
    case "send":
      return socket.send(msg.message);
    case "disconnect":
      hush();
      return socket.close();
    case "leave":
      hush();
      socket.send({ t: "leave" });
      return socket.close();
    case "save":
      Object.assign(player, msg.player);
      if (player.muted || player.voice === false) hush();
      return savePlayer();
    case "speak":
      return speak(msg);
    case "share":
      return void share(msg.url, msg.text);
  }
});

async function share(url: string, text: string) {
  if (navigator.share && matchMedia("(pointer: coarse)").matches) {
    try {
      await navigator.share({ url, text, title: player.lang === "en" ? "Ludo" : "लूडो" });
      return;
    } catch (error) {
      if ((error as Error).name === "AbortError") return;
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    app.ports.copied.send(true);
  } catch {
    prompt(player.lang === "en" ? "Copy this link" : "यह लिंक कॉपी करें", url);
  }
}
