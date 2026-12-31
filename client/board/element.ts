import type { Color, Ev } from "../../shared/engine";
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
  legal: number[];
}

export interface BoardProps {
  /** Which game this is; changing it resets the board. */
  key: string;
  positions: Position[];
  view: Color | null;
  seat: number;
  actions: Actions;
  speed: number;
  /** Slowly turning, non-interactive board behind menus. */
  showcase: boolean;
}

/**
 * <ludo-board> renders whatever Elm hands it and reports back:
 *   settled  {detail: seq}    animations up to this position have finished
 *   pawn     {detail: index}  the player tapped one of their movable pawns
 *   roll                      the player tapped the die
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
      this.scene = new BoardScene(this, (name, detail) => this.report(name, detail));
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
