import type { Color, Ev } from "../../shared/engine";
import type { DieSet, DollLook, HallName } from "./looks";
import type { BoardScene } from "./scene";
import { setMuted } from "./sound";

export interface Position {
  seq: number;
  /** What happened since the previous position. Empty means jump straight here. */
  events: Ev[];
  colors: Color[];
  pawns: number[][];
  turn: number;
  dice: number;
  playing: boolean;
}

export interface Actions {
  roll: boolean;
  /** Moves on offer. `label` is the number shown over the pawn when there is a real choice. */
  options: { pawn: number; to: number; captures: boolean; label: number }[];
}

/** Something worth a word from the family, reported at the instant it happens on the board. */
export type Moment =
  | { kind: "rolled"; seat: number; value: number }
  | { kind: "stuck"; seat: number }
  | { kind: "three"; seat: number }
  | { kind: "out"; seat: number }
  | { kind: "capture"; seat: number; other: number }
  | { kind: "home"; seat: number }
  | { kind: "finish"; seat: number; place: number };

export type Emit = {
  (name: "settled", detail: number): void;
  (name: "pawn", detail: number): void;
  (name: "roll", detail: null): void;
  (name: "moment", detail: Moment): void;
};

export interface BoardProps {
  /** Which game this is; changing it resets the board. */
  key: string;
  positions: Position[];
  view: Color | null;
  seat: number;
  actions: Actions;
  speed: number;
  /** The family gathered behind the board, shown behind menus. */
  showcase: boolean;
  /** One doll per seat. */
  dolls: DollLook[];
  die: DieSet;
  hall: HallName;
}

/**
 * <ludo-board> renders whatever Elm hands it and reports back:
 *   settled  {detail: seq}    animations up to this position have finished
 *   pawn     {detail: index}  the player tapped one of their movable pawns
 *   roll                      the player tapped the die
 *   moment   {detail: Moment} something just happened on the board
 *
 * It also keeps CSS variables on the document root that say where the dolls and
 * the first choice are on screen; see BoardScene.publish.
 */
class LudoBoard extends HTMLElement {
  private props: BoardProps | null = null;
  private scene: BoardScene | null = null;
  private broken = false;
  private reported = "";

  set board(props: BoardProps) {
    this.props = props;
    this.apply();
  }

  set muted(value: boolean) {
    setMuted(value);
  }

  connectedCallback() {
    void this.load();
  }

  disconnectedCallback() {
    this.scene?.dispose();
    this.scene = null;
  }

  private async load() {
    try {
      const { BoardScene } = await import("./scene");
      if (!this.isConnected || this.scene) return;
      this.scene = new BoardScene(this, (name: string, detail: unknown) => this.report(name, detail));
      this.classList.add("ready");
    } catch (error) {
      // No WebGL: the buttons in the interface still work, so keep the game going.
      console.error(error);
      this.broken = true;
      this.classList.add("broken");
    }
    this.apply();
  }

  private apply() {
    const p = this.props;
    if (!p) return;
    if (this.broken) {
      const last = p.positions.at(-1);
      const mark = `${p.key}:${last?.seq}`;
      if (last && mark !== this.reported) {
        this.reported = mark;
        this.report("settled", last.seq);
      }
      return;
    }
    if (!this.scene) return;
    this.scene.setLooks(p.dolls, p.die, p.hall);
    this.scene.setShowcase(p.showcase);
    this.scene.setView(p.view);
    this.scene.setSpeed(p.speed);
    this.scene.setActions(p.actions, p.seat);
    this.scene.feed(p.key, p.positions);
  }

  /** Elm sets properties while rendering, so never call back into it synchronously. */
  private report(name: string, detail: unknown) {
    queueMicrotask(() => this.dispatchEvent(new CustomEvent(name, { detail })));
  }
}

customElements.define("ludo-board", LudoBoard);
