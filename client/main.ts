import "@fontsource/baloo-2/latin-600.css";
import "@fontsource/baloo-2/latin-800.css";
import "@fontsource/mukta/latin-400.css";
import "@fontsource/mukta/latin-600.css";
import "./style.css";
import "./board/element";
import { Elm } from "./elm/Main.elm";
import { randomName } from "./names";
import { Socket } from "./socket";

type Outgoing =
  | { tag: "connect"; path: string; hello: unknown }
  | { tag: "send"; message: unknown }
  | { tag: "disconnect" }
  | { tag: "leave" }
  | { tag: "save"; name: string; muted: boolean }
  | { tag: "share"; url: string; text: string };

const KEY = "ludo.player";

interface Player {
  token: string;
  name: string;
  muted: boolean;
}

function loadPlayer(): Player {
  let saved: Partial<Player> = {};
  try {
    saved = JSON.parse(localStorage.getItem(KEY) ?? "{}");
  } catch {
    // Private mode or damaged data: play as someone new.
  }
  return {
    token: saved.token ?? crypto.randomUUID() + crypto.randomUUID(),
    name: saved.name ?? randomName(),
    muted: saved.muted ?? false,
  };
}

function savePlayer(player: Player) {
  try {
    localStorage.setItem(KEY, JSON.stringify(player));
  } catch {
    // Nothing persists, but this session still works.
  }
}

const player = loadPlayer();
savePlayer(player);

const app = Elm.Main.init({ flags: { ...player, origin: location.origin } });
const socket = new Socket((event) => app.ports.socketEvents.send(event));

app.ports.outgoing.subscribe((msg: Outgoing) => {
  switch (msg.tag) {
    case "connect":
      return socket.open(msg.path, msg.hello);
    case "send":
      return socket.send(msg.message);
    case "disconnect":
      return socket.close();
    case "leave":
      socket.send({ t: "leave" });
      return socket.close();
    case "save":
      Object.assign(player, { name: msg.name, muted: msg.muted });
      return savePlayer(player);
    case "share":
      return void share(msg.url, msg.text);
  }
});

async function share(url: string, text: string) {
  if (navigator.share && matchMedia("(pointer: coarse)").matches) {
    try {
      await navigator.share({ url, text, title: "Ludo" });
      return;
    } catch (error) {
      if ((error as Error).name === "AbortError") return;
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    app.ports.copied.send(true);
  } catch {
    prompt("Copy this link", url);
  }
}
