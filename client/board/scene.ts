import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { PawnSet } from "../../shared/cast";
import { HOME, YARD, type Color, type Ev } from "../../shared/engine";
import { CAPTURE_MS, FINISH_MS, HOME_MS, LEAVE_YARD_MS, ROLL_MS, SIX_MS, SKIP_MS, STEP_MS } from "../../shared/timing";
import { Doll, DOLL_HEIGHT } from "./dolls";
import type { Actions, Emit, Position } from "./element";
import { glowTexture, Hall } from "./hall";
import { AZIMUTH, pawnSpot, yardCentre } from "./layout";
import type { DieSet, DollLook, HallName } from "./looks";
import { DIE, dieMaterials, FACE_UP, FLOOR_Y, makeBoard, makeDie, pawnMesh } from "./pieces";
import { setMuted, sfx, unlock } from "./sound";
import { makeTextures, STAIN } from "./textures";

const GOLD = 0xffd672;
/** Saturated enough to show on white marble. */
const GLOW = 0xffa200;
const MARIGOLD = ["#ff9416", "#ffc528", "#ff6a1c", "#f7e3b0"];
/** Quiet moments only need enough frames for a sway and a flicker. */
const IDLE_FRAME_MS = 45;

interface Pawn {
  mesh: THREE.Mesh;
  ring: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  color: Color;
  set: PawnSet;
  progress: number;
  /** Resting place, including the offset used when several pawns share a square. */
  rest: THREE.Vector3;
  scale: number;
  busy: boolean;
}

interface Tween {
  start: number;
  length: number;
  step: (t: number) => void;
  done: () => void;
  fail: (reason: unknown) => void;
}

interface Petals {
  mesh: THREE.InstancedMesh;
  bits: { p: THREE.Vector3; v: THREE.Vector3; r: THREE.Euler; s: THREE.Vector3; wait: number }[];
  age: number;
  life: number;
}

const ABANDONED = Symbol("abandoned");
const UP = new THREE.Vector3(0, 1, 0);

const smooth = (t: number) => t * t * (3 - 2 * t);
/** Progress through [a, b], held at the ends. */
const span = (t: number, a: number, b: number) => Math.min(1, Math.max(0, (t - a) / (b - a)));

function badge(label: number): THREE.Sprite {
  const c = document.createElement("canvas");
  c.width = c.height = 96;
  const g = c.getContext("2d")!;
  g.beginPath();
  g.arc(48, 48, 42, 0, 7);
  g.fillStyle = "#3a0d14";
  g.fill();
  g.lineWidth = 7;
  g.strokeStyle = "#ffd672";
  g.stroke();
  g.fillStyle = "#fff6e0";
  g.font = "800 60px 'Baloo 2', sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(String(label), 48, 53);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthTest: false, transparent: true }));
  sprite.scale.setScalar(1.1);
  sprite.renderOrder = 10;
  sprite.visible = false;
  return sprite;
}

export class BoardScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(32, 1, 1, 260);
  private lights = new THREE.Group();
  private hall: Hall;
  private die = makeDie();
  private yardGlow: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private ringGeo = new THREE.RingGeometry(0.45, 0.62, 40).rotateX(-Math.PI / 2);
  private pawns: Pawn[][] = [];
  private dolls: Doll[] = [];
  private petals: Petals[] = [];
  private tweens = new Set<Tween>();
  private badges = [1, 2, 3, 4].map(badge);
  private targets: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[] = [];
  private shockwave: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private halo: THREE.Sprite;

  private key = "";
  private cast = "";
  private looks: DollLook[] = [];
  private dieSet: DieSet | null = null;
  private colors: Color[] = [];
  private seq = -1;
  private queue: Position[] = [];
  private working = false;
  private dieEpoch = 0;
  private turnShown = -1;

  private actions: Actions = { roll: false, options: [] };
  private seat = -1;
  private speed = 1;
  private showcase = false;
  private reduced = matchMedia("(prefers-reduced-motion: reduce)");

  private frame = 0;
  private last = 0;
  private drawn = 0;
  private dirtyUntil = 0;
  private slowFrames = 0;
  /** Set on devices that struggle even at low resolution: nothing moves unless the game does. */
  private frugal = false;
  private azimuth = 0;
  private resizer: ResizeObserver;
  private down: { x: number; y: number } | null = null;

  /** Where the camera rests, and what it is leaning in to look at. */
  private rest = { position: new THREE.Vector3(0, 40, 30), distance: 50 };
  private focus = { point: new THREE.Vector3(), amount: 0, zoom: 0.6, epoch: 0 };
  private tremor = 0;
  private published = new Map<string, string>();

  constructor(private host: HTMLElement, private emit: Emit) {
    const small = Math.min(innerWidth, innerHeight) < 600;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    const canvas = this.renderer.domElement;
    canvas.setAttribute("aria-hidden", "true");
    host.append(canvas);

    this.scene.fog = new THREE.Fog(0, 34, 78);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    const key = new THREE.DirectionalLight(0xffffff, 3);
    key.position.set(-10, 20, 9);
    key.castShadow = true;
    key.shadow.mapSize.setScalar(small ? 1024 : 2048);
    key.shadow.radius = 4;
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.04;
    const box = key.shadow.camera;
    box.left = box.bottom = -17;
    box.right = box.top = 17;
    box.near = 4;
    box.far = 50;
    const fill = new THREE.DirectionalLight(0xffb27a, 0.7);
    fill.position.set(10, 7, 12);
    this.lights.add(key, key.target, fill, fill.target);
    this.scene.add(this.lights);

    const textures = makeTextures(small ? 1536 : 2048);
    this.scene.add(makeBoard(textures));
    this.hall = new Hall(textures, this.scene, key);
    this.scene.add(this.hall.group);

    this.die.castShadow = true;
    this.die.visible = false;
    this.scene.add(this.die);

    const glow = new THREE.Shape().moveTo(-3, -3).lineTo(3, -3).lineTo(3, 3).lineTo(-3, 3).closePath();
    glow.holes.push(new THREE.Path().moveTo(-2.76, -2.76).lineTo(-2.76, 2.76).lineTo(2.76, 2.76).lineTo(2.76, -2.76).closePath());
    this.yardGlow = this.decal(new THREE.ShapeGeometry(glow), GLOW, 0.014);

    const tile = new THREE.Shape().moveTo(-0.5, -0.5).lineTo(0.5, -0.5).lineTo(0.5, 0.5).lineTo(-0.5, 0.5).closePath();
    tile.holes.push(new THREE.Path().moveTo(-0.3, -0.3).lineTo(-0.3, 0.3).lineTo(0.3, 0.3).lineTo(0.3, -0.3).closePath());
    const tileGeometry = new THREE.ShapeGeometry(tile);
    this.targets = [0, 1, 2, 3].map(() => this.decal(tileGeometry.clone(), GOLD, 0.02));
    this.shockwave = this.decal(new THREE.RingGeometry(0.8, 1, 48), 0xffffff, 0.03);
    this.halo = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: glowTexture(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }),
    );
    this.halo.visible = false;
    this.scene.add(this.halo, ...this.badges);

    canvas.addEventListener("pointerdown", this.onDown);
    canvas.addEventListener("pointerup", this.onUp);
    canvas.addEventListener("pointermove", this.onMove);
    addEventListener("pointerdown", unlock, { passive: true });
    document.addEventListener("visibilitychange", this.onVisibility);

    this.resizer = new ResizeObserver(() => this.resize());
    this.resizer.observe(host);
    this.frame = requestAnimationFrame(this.tick);
  }

  /** A flat, unlit shape just above the board. */
  private decal(g: THREE.BufferGeometry, color: number, y: number) {
    const mesh = new THREE.Mesh(
      g.rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, toneMapped: false }),
    );
    mesh.position.y = y;
    mesh.visible = false;
    this.scene.add(mesh);
    return mesh;
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    this.abandon();
    this.resizer.disconnect();
    removeEventListener("pointerdown", unlock);
    document.removeEventListener("visibilitychange", this.onVisibility);
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  // ---- Input from the element ------------------------------------------------

  setMuted = setMuted;

  setSpeed(speed: number) {
    this.speed = speed;
  }

  setLooks(dolls: DollLook[], die: DieSet, hall: HallName) {
    this.looks = dolls;
    this.hall.set(hall);
    if (die !== this.dieSet) {
      this.dieSet = die;
      this.die.material.forEach((m) => m.dispose());
      this.die.material = dieMaterials(die);
    }
    if (this.colors.length) this.gather(this.colors);
    this.wake();
  }

  setShowcase(on: boolean) {
    if (on === this.showcase) return;
    this.showcase = on;
    this.resize();
  }

  setActions(a: Actions, seat: number) {
    if (a.roll && !this.actions.roll) sfx.yourTurn();
    this.actions = a;
    this.seat = seat;
    this.wake();
  }

  /** Faces the board so this colour's yard is nearest the player. */
  setView(color: Color | null) {
    const azimuth = color ? AZIMUTH[color] : AZIMUTH.blue;
    if (azimuth === this.azimuth) return;
    this.azimuth = azimuth;
    this.resize();
    this.arrange(false);
  }

  feed(key: string, positions: Position[]) {
    if (key !== this.key) {
      this.key = key;
      this.seq = -1;
      this.queue = [];
      this.abandon();
      // Sweep up after the last game.
      this.petals.forEach((c) => (c.age = c.life));
    }
    for (const p of positions) {
      if (p.seq <= this.seq) continue;
      const gap = p.seq !== this.seq + 1;
      const snap = this.seq < 0 || gap || p.events.length === 0 || document.hidden;
      this.seq = p.seq;
      if (snap) {
        this.queue = [];
        this.abandon();
        this.place(p);
        this.emit("settled", p.seq);
      } else {
        this.queue.push(p);
      }
    }
    void this.work();
  }

  // ---- Playing back events -----------------------------------------------------

  private async work() {
    if (this.working) return;
    this.working = true;
    while (this.queue.length) {
      const p = this.queue.shift()!;
      try {
        for (const e of p.events) await this.play(e);
      } catch (reason) {
        if (reason === ABANDONED) continue;
        throw reason;
      }
      this.reconcile(p);
      this.emit("settled", p.seq);
    }
    this.working = false;
  }

  private play(e: Ev): Promise<void> {
    switch (e[0]) {
      case "r":
        return this.throwDie(e[1], e[2]);
      case "m":
        return this.movePawn(e);
      case "s":
        return this.loseTurn(e[1], e[2] === "three");
      case "f":
        this.celebrate(e[1], e[2]);
        return this.tween(FINISH_MS, () => {});
    }
  }

  private async throwDie(seat: number, value: number) {
    this.dieEpoch++;
    const home = yardCentre(this.colors[seat]);
    const doll = this.dolls[seat];
    const from = this.die.visible ? this.die.position.clone() : new THREE.Vector3(home.x, DIE / 2, home.z);
    // Up into the doll's hands, then out over the board.
    const hands = doll.group.position.clone().lerp(new THREE.Vector3(0, 0, 0), 0.16).setY(2.6);
    this.die.visible = true;
    this.showTurn(seat);
    doll.play("throw", (ROLL_MS * 0.55) / this.speed);
    sfx.rattle();
    const end = FACE_UP[value].clone().premultiply(
      new THREE.Quaternion().setFromAxisAngle(UP, this.azimuth + (Math.random() - 0.5) * 0.7),
    );
    const angle = Math.random() * Math.PI * 2;
    const axis = new THREE.Vector3(Math.cos(angle), 0.35, Math.sin(angle)).normalize();
    const spin = new THREE.Quaternion();
    const turns = Math.PI * 2 * 3;
    // Arcs of a bouncing die: [start, end, height].
    const arcs = [[0.24, 0.6, 2.6], [0.6, 0.8, 1.0], [0.8, 0.92, 0.28]];
    let bounce = 0;
    await this.tween(ROLL_MS - 150, (t) => {
      const arc = arcs.findIndex(([a, b]) => t >= a && t < b);
      if (t < 0.24) {
        const k = smooth(t / 0.24);
        this.die.position.lerpVectors(from, hands, k);
        this.die.position.y += Math.sin(t * 90) * 0.1;
      } else {
        const k = smooth(span(t, 0.24, 0.92));
        let hop = 0;
        if (arc >= 0) {
          const [a, b, h] = arcs[arc];
          const u = (t - a) / (b - a);
          hop = 4 * h * u * (1 - u) + (arc === 0 ? (hands.y - DIE / 2) * (1 - u) : 0);
        }
        this.die.position.set(
          hands.x + (home.x - hands.x) * k,
          DIE / 2 + hop + (hop > 0 ? 0.2 : 0),
          hands.z + (home.z - hands.z) * k,
        );
        const landed = arc < 0 ? arcs.length : arc;
        if (landed > bounce) {
          sfx.die([1, 0.55, 0.3][bounce] ?? 0.2);
          bounce = landed;
        }
      }
      const left = 1 - Math.min(1, t / 0.92);
      spin.setFromAxisAngle(axis, turns * left * left);
      this.die.quaternion.copy(spin).multiply(end);
    });
    this.emit("moment", { kind: "rolled", seat, value });
    if (value === 6) {
      sfx.six();
      doll.feel("happy", 1500);
      doll.play("cheer", 900 / this.speed);
      this.ripple(home.x, home.z, GOLD, 4.2);
      const settled = this.die.quaternion.clone();
      await this.tween(SIX_MS + 150, (t) => {
        this.die.position.y = DIE / 2 + 4 * 1.1 * t * (1 - t);
        this.die.quaternion.copy(spin.setFromAxisAngle(UP, smooth(t) * Math.PI * 2)).multiply(settled);
        this.shine(this.die.position, 5, Math.sin(Math.PI * t));
      });
    } else {
      await this.tween(150, (t) => this.die.scale.setScalar(1 + Math.sin(Math.PI * t) * 0.14));
    }
  }

  private async loseTurn(seat: number, three: boolean) {
    sfx.lost();
    this.emit("moment", { kind: three ? "three" : "stuck", seat });
    if (three) this.dolls[seat].feel("sad", 1600);
    this.dolls[seat].play("shake", SKIP_MS / this.speed);
    const x = this.die.position.x;
    await this.tween(SKIP_MS, (t) => {
      this.die.position.x = x + Math.sin(t * Math.PI * 6) * 0.12 * (1 - t);
    });
  }

  private async movePawn(e: Extract<Ev, ["m", ...unknown[]]>) {
    const [, seat, index, from, to, hits] = e;
    const pawn = this.pawns[seat]?.[index];
    if (!pawn) return;
    pawn.busy = true;
    const out = from === YARD;
    const stops = out ? [0] : Array.from({ length: to - from }, (_, i) => from + i + 1);
    const start = pawn.mesh.position.clone().setY(0);
    const scale = pawn.mesh.scale.x;
    if (out) {
      sfx.leap();
      this.emit("moment", { kind: "out", seat });
    }
    for (const [i, stop] of stops.entries()) {
      const spot = pawnSpot(pawn.color, stop, index);
      this.turn(pawn, spot.x - start.x, spot.z - start.z);
      const size = (k: number) => (i === 0 ? scale + (1 - scale) * k : 1);
      if (hits.length && i === stops.length - 1) {
        await this.strike(seat, pawn, start, spot, hits, size);
      } else {
        const lift = out ? 2.4 : stop === HOME ? 1.4 : 0.55;
        await this.tween(out ? LEAVE_YARD_MS : STEP_MS, (t) => {
          const k = smooth(t);
          pawn.mesh.position.set(start.x + (spot.x - start.x) * k, 4 * lift * t * (1 - t), start.z + (spot.z - start.z) * k);
          const s = size(k);
          const stretch = Math.sin(Math.PI * 2 * t) * 0.08;
          pawn.mesh.scale.set(s * (1 - stretch), s * (1 + stretch * 1.4), s * (1 - stretch));
        });
        sfx.step(i);
      }
      pawn.mesh.scale.setScalar(1);
      start.set(spot.x, 0, spot.z);
    }
    pawn.progress = to;
    pawn.busy = false;
    if (out) this.ripple(start.x, start.z, STAIN[pawn.color], 1.6);
    if (to === HOME) await this.arrive(seat, pawn, start);
    this.arrange(true);
  }

  /** The last hop of a capture: up slowly, down hard, and the other pawn goes flying home. */
  private async strike(
    seat: number,
    pawn: Pawn,
    start: THREE.Vector3,
    spot: { x: number; z: number },
    hits: [number, number][],
    size: (k: number) => number,
  ) {
    const taken = hits.map(([s, i]) => this.pawns[s][i]);
    const starts = taken.map((p) => p.mesh.position.clone());
    const places = hits.map(([s, i]) => pawnSpot(this.colors[s], YARD, i));
    taken.forEach((p) => (p.busy = true));
    const other = hits[0][0];
    const at = new THREE.Vector3(spot.x, 0, spot.z);
    this.lean(at, 0.5, CAPTURE_MS + STEP_MS);
    sfx.leap();
    const IMPACT = 0.36;
    let hit = false;
    await this.tween(CAPTURE_MS + STEP_MS, (t) => {
      const up = span(t, 0, IMPACT);
      const k = smooth(Math.min(1, up * 1.5));
      // Hangs at the top, then drops.
      const height = up < 0.62 ? Math.sin((up / 0.62) * (Math.PI / 2)) : 1 - ((up - 0.62) / 0.38) ** 2;
      pawn.mesh.position.set(start.x + (spot.x - start.x) * k, 3.6 * Math.max(0, height), start.z + (spot.z - start.z) * k);
      const squash = hit ? Math.sin(span(t, IMPACT, IMPACT + 0.13) * Math.PI) * 0.35 : 0;
      const s = size(k);
      pawn.mesh.scale.set(s * (1 + squash * 0.6), s * (1 - squash), s * (1 + squash * 0.6));
      if (up >= 1 && !hit) {
        hit = true;
        sfx.capture();
        this.tremor = 1;
        this.hall.flare(1);
        this.ripple(spot.x, spot.z, 0xffffff, 3.4);
        this.scatter(at.clone().setY(0.6), [STAIN[taken[0].color], STAIN[taken[0].color], ...MARIGOLD], 60);
        this.dolls[seat].feel("happy", 2600);
        this.dolls[seat].play("cheer", 1700 / this.speed);
        for (const s of new Set(hits.map(([s]) => s))) {
          this.dolls[s].feel("sad", 2600);
          this.dolls[s].play("shake", 1500 / this.speed);
        }
        this.emit("moment", { kind: "capture", seat, other });
      }
      const fly = span(t, IMPACT, 0.88);
      if (fly > 0) {
        taken.forEach((p, i) => {
          const m = smooth(fly);
          p.mesh.position.set(
            starts[i].x + (places[i].x - starts[i].x) * m,
            4 * 5.2 * fly * (1 - fly),
            starts[i].z + (places[i].z - starts[i].z) * m,
          );
          p.mesh.rotation.x = m * Math.PI * 6;
          p.mesh.scale.setScalar(1);
        });
      }
    });
    for (const p of taken) {
      p.mesh.rotation.x = 0;
      p.progress = YARD;
      p.busy = false;
    }
    sfx.step(1);
  }

  private async arrive(seat: number, pawn: Pawn, at: THREE.Vector3) {
    sfx.home();
    this.emit("moment", { kind: "home", seat });
    this.lean(new THREE.Vector3(0, 0, 0), 0.62, HOME_MS + 300);
    this.dolls[seat].feel("happy", 2200);
    this.dolls[seat].play("cheer", 1500 / this.speed);
    this.hall.flare(0.6);
    this.ripple(0, 0, GOLD, 4);
    this.scatter(new THREE.Vector3(at.x, 0.6, at.z), [STAIN[pawn.color], ...MARIGOLD], 70);
    const facing = pawn.mesh.rotation.y;
    await this.tween(HOME_MS, (t) => {
      pawn.mesh.position.y = 4 * 1.2 * t * (1 - t);
      pawn.mesh.rotation.y = facing + smooth(t) * Math.PI * 4;
      this.shine(pawn.mesh.position, 6, Math.sin(Math.PI * t));
    });
  }

  private celebrate(seat: number, place: number) {
    this.emit("moment", { kind: "finish", seat, place });
    const doll = this.dolls[seat];
    const last = place === this.colors.length;
    if (place === 1) {
      sfx.win();
      this.hall.flare(2.4);
      this.lean(doll.group.position.clone().multiplyScalar(0.55).setY(1), 0.62, 4200);
      doll.feel("happy", 9000);
      doll.play("dance", 4600 / this.speed);
      this.rain(240);
      this.scatter(doll.group.position.clone().setY(3), [STAIN[this.colors[seat]], ...MARIGOLD], 90);
    } else if (last) {
      doll.play("shake", 1200 / this.speed);
    } else {
      sfx.home();
      doll.feel("happy", 3000);
      doll.play("cheer", 1500 / this.speed);
    }
  }

  // ---- Placing pieces ------------------------------------------------------------

  /** Seats the family and hands out pawns, if anything about them changed. */
  private gather(colors: Color[]) {
    const looks = colors.map((_, i) => this.looks[i] ?? { face: "dadaji", look: "classic" });
    const cast = colors.map((c, i) => `${c}:${looks[i].face}:${looks[i].look}`).join();
    if (cast === this.cast && this.dolls.length === colors.length) return;
    this.cast = cast;
    for (const d of this.dolls) {
      this.scene.remove(d.group);
      d.dispose();
    }
    this.dolls = colors.map((c, i) => new Doll(looks[i].face, c));
    this.scene.add(...this.dolls.map((d) => d.group));
    this.pawns.forEach((row, s) => row.forEach((pawn) => {
      const set = looks[s]?.look;
      if (!set || (pawn.set === set && pawn.color === colors[s])) return;
      const next = pawnMesh(colors[s], set);
      next.position.copy(pawn.mesh.position);
      next.scale.copy(pawn.mesh.scale);
      this.scene.remove(pawn.mesh);
      this.scene.add(next);
      Object.assign(pawn, { mesh: next, set });
      this.turn(pawn, 0, 0);
    }));
    this.resize();
  }

  /** Puts everything where it belongs, with no animation. */
  private place(p: Position) {
    const same = p.colors.join() === this.colors.join() && p.pawns.every((row, s) => row.length === this.pawns[s]?.length);
    if (!same) {
      for (const pawn of this.pawns.flat()) this.scene.remove(pawn.mesh, pawn.ring);
      this.colors = p.colors;
      this.pawns = p.colors.map((color, s) => p.pawns[s].map(() => this.makePawn(color, this.looks[s]?.look ?? "classic")));
    }
    this.gather(p.colors);
    this.pawns.forEach((row, s) => row.forEach((pawn, i) => {
      pawn.progress = p.pawns[s][i];
      pawn.busy = false;
      this.turn(pawn, 0, 0);
    }));
    this.arrange(false);
    this.turnShown = -1;
    this.focus.amount = 0;
    this.focus.epoch++;
    this.halo.visible = this.shockwave.visible = false;
    this.finishTurn(p, false);
  }

  /** After animating, make sure the board agrees with the server. */
  private reconcile(p: Position) {
    let moved = false;
    this.pawns.forEach((row, s) => row.forEach((pawn, i) => {
      if (pawn.progress !== p.pawns[s][i]) {
        pawn.progress = p.pawns[s][i];
        moved = true;
      }
    }));
    if (moved) this.arrange(false);
    this.finishTurn(p, true);
  }

  private finishTurn(p: Position, animate: boolean) {
    const color = p.playing ? this.colors[p.turn] : undefined;
    this.die.visible = !!color;
    this.die.scale.setScalar(1);
    this.showTurn(color ? p.turn : -1);
    if (!color) return;
    const spot = yardCentre(color);
    if (p.dice > 0 && !animate) this.die.quaternion.setFromAxisAngle(UP, this.azimuth).multiply(FACE_UP[p.dice]);
    const from = this.die.position.clone();
    const mine = ++this.dieEpoch;
    if (!animate || from.distanceToSquared(new THREE.Vector3(spot.x, from.y, spot.z)) < 0.01) {
      this.die.position.set(spot.x, DIE / 2, spot.z);
      return;
    }
    // Pass the die to the next player.
    this.glide(420, (t) => {
      if (mine !== this.dieEpoch) return;
      const k = smooth(t);
      this.die.position.set(from.x + (spot.x - from.x) * k, DIE / 2 + 4 * 1.4 * t * (1 - t), from.z + (spot.z - from.z) * k);
    });
  }

  private showTurn(seat: number) {
    if (seat === this.turnShown) return;
    this.turnShown = seat;
    this.dolls.forEach((d, i) => (d.active = i === seat && !this.showcase));
    this.yardGlow.visible = seat >= 0 && !this.showcase;
    if (seat < 0) return;
    const c = yardCentre(this.colors[seat]);
    this.yardGlow.position.set(c.x, 0.014, c.z);
  }

  private makePawn(color: Color, set: PawnSet): Pawn {
    const mesh = pawnMesh(color, set);
    const ring = new THREE.Mesh(
      this.ringGeo,
      new THREE.MeshBasicMaterial({ color: GLOW, transparent: true, depthWrite: false, toneMapped: false }),
    );
    ring.visible = false;
    this.scene.add(mesh, ring);
    return { mesh, ring, color, set, progress: YARD, rest: new THREE.Vector3(), scale: 1, busy: false };
  }

  /** Elephants look where they are going, and at the player when they stand still. */
  private turn(pawn: Pawn, dx: number, dz: number) {
    pawn.mesh.rotation.set(0, dx || dz ? Math.atan2(dx, dz) : this.azimuth - 0.6, 0);
  }

  /** Works out resting places, fanning out pawns that share a square. */
  private arrange(animate: boolean) {
    const groups = new Map<string, { pawn: Pawn; x: number; z: number }[]>();
    this.pawns.forEach((row) => row.forEach((pawn, i) => {
      const { x, z } = pawnSpot(pawn.color, pawn.progress, i);
      const key = `${x.toFixed(2)},${z.toFixed(2)}`;
      groups.set(key, [...(groups.get(key) ?? []), { pawn, x, z }]);
    }));
    const right = new THREE.Vector2(Math.cos(this.azimuth), -Math.sin(this.azimuth));
    for (const group of groups.values()) {
      const n = group.length;
      const scale = n === 1 ? 1 : n === 2 ? 0.82 : n <= 4 ? 0.68 : 0.55;
      const radius = n === 1 ? 0 : n === 2 ? 0.23 : 0.27;
      group.forEach(({ pawn, x, z }, i) => {
        const a = (i / n) * Math.PI * 2 + (n > 2 ? Math.PI / 4 : 0);
        const u = Math.cos(a) * radius;
        const v = Math.sin(a) * radius;
        pawn.rest.set(x + right.x * u - right.y * v, 0, z + right.y * u + right.x * v);
        pawn.scale = scale;
        if (pawn.busy) return;
        const from = pawn.mesh.position.clone();
        const s = pawn.mesh.scale.x;
        const target = pawn.rest.clone();
        if (!animate) {
          pawn.mesh.position.copy(target);
          pawn.mesh.scale.setScalar(scale);
        } else if (from.distanceToSquared(target) > 1e-4 || Math.abs(s - scale) > 1e-3) {
          this.glide(140, (t) => {
            if (pawn.busy) return;
            pawn.mesh.position.lerpVectors(from, target, t);
            pawn.mesh.scale.setScalar(s + (scale - s) * t);
          });
        }
      });
    }
    this.wake();
  }

  // ---- Effects ---------------------------------------------------------------------

  private get calm() {
    return this.reduced.matches || document.hidden || this.speed > 3;
  }

  private ripple(x: number, z: number, color: THREE.ColorRepresentation, size: number) {
    const m = this.shockwave;
    m.material.color.set(color);
    m.position.set(x, 0.03, z);
    this.glide(620, (t) => {
      m.visible = t < 1;
      m.scale.setScalar(0.3 + (size - 0.3) * (1 - (1 - t) ** 3));
      m.material.opacity = 0.9 * (1 - t);
    });
  }

  private shine(at: THREE.Vector3, size: number, strength: number) {
    this.halo.visible = strength > 0.01;
    this.halo.position.copy(at).setY(at.y + 0.5);
    this.halo.scale.setScalar(size);
    this.halo.material.opacity = strength * 0.7;
  }

  /** Leans the camera in on a point and back out. */
  private lean(point: THREE.Vector3, zoom: number, length: number) {
    if (this.calm) return;
    const f = this.focus;
    const mine = ++f.epoch;
    const from = f.amount;
    f.point.copy(point);
    f.zoom = zoom;
    this.glide(length, (t) => {
      if (mine !== f.epoch) return;
      f.amount = t < 0.3 ? from + (1 - from) * smooth(t / 0.3) : 1 - smooth(span(t, 0.66, 1));
    });
  }

  private scatter(at: THREE.Vector3, colours: string[], count: number) {
    this.shed(count, colours, 3.6, () => {
      const a = Math.random() * Math.PI * 2;
      const out = 1 + Math.random() * 4;
      return { p: at.clone(), v: new THREE.Vector3(Math.cos(a) * out, 5 + Math.random() * 6, Math.sin(a) * out), wait: 0 };
    });
  }

  /** Marigold petals falling over the whole hall. */
  private rain(count: number) {
    this.shed(count, MARIGOLD, 8, () => ({
      p: new THREE.Vector3((Math.random() - 0.5) * 30, 13 + Math.random() * 5, (Math.random() - 0.5) * 30),
      v: new THREE.Vector3(0, -1, 0),
      wait: Math.random() * 3.6,
    }));
  }

  private shed(count: number, colours: string[], life: number, make: () => { p: THREE.Vector3; v: THREE.Vector3; wait: number }) {
    if (this.calm) return;
    const mesh = new THREE.InstancedMesh(
      new THREE.CircleGeometry(0.17, 7).scale(0.75, 1.3, 1),
      new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.7 }),
      this.frugal ? Math.ceil(count / 3) : count,
    );
    mesh.frustumCulled = false;
    const palette = colours.map((c) => new THREE.Color(c));
    const bits = Array.from({ length: mesh.count }, (_, i) => {
      mesh.setColorAt(i, palette[i % palette.length]);
      return {
        ...make(),
        r: new THREE.Euler(Math.random() * 6, Math.random() * 6, 0),
        s: new THREE.Vector3(3 + Math.random() * 6, 3 + Math.random() * 5, 0),
      };
    });
    this.scene.add(mesh);
    this.petals.push({ mesh, bits, age: 0, life });
    this.wake();
  }

  // ---- Frame loop ------------------------------------------------------------------

  private tween(length: number, step: (t: number) => void): Promise<void> {
    if (document.hidden) {
      step(1);
      return Promise.resolve();
    }
    return new Promise((done, fail) => {
      this.tweens.add({ start: -1, length: length / this.speed, step, done, fail });
      this.wake();
    });
  }

  /** A tween nobody waits for. */
  private glide(length: number, step: (t: number) => void) {
    this.tween(length, step).catch(() => {});
  }

  /** Drops every running animation; code awaiting one stops there. */
  private abandon() {
    this.dieEpoch++;
    const pending = [...this.tweens];
    this.tweens.clear();
    pending.forEach((t) => t.fail(ABANDONED));
  }

  private wake() {
    this.dirtyUntil = performance.now() + 250;
  }

  private tick = (now: number) => {
    this.frame = requestAnimationFrame(this.tick);
    const gap = now - this.last;
    const dt = Math.min(0.05, gap / 1000);
    this.last = now;

    for (const tween of [...this.tweens]) {
      if (tween.start < 0) tween.start = now;
      const t = Math.min(1, (now - tween.start) / tween.length);
      tween.step(t);
      if (t >= 1) {
        this.tweens.delete(tween);
        tween.done();
      }
    }

    const choosing = this.actions.roll || this.actions.options.length > 0;
    const lively =
      this.tweens.size > 0 || choosing || this.petals.length > 0 || this.tremor > 0.01 ||
      now < this.dirtyUntil || this.dolls.some((d) => d.busy);
    if (!lively) {
      this.slowFrames = 0;
      if (this.frugal || this.reduced.matches || now - this.drawn < IDLE_FRAME_MS) return;
    }

    const time = now / 1000;
    const since = Math.min(0.1, (now - this.drawn) / 1000);
    this.drawn = now;
    this.highlight(time);
    this.stepPetals(dt);
    this.dolls.forEach((d) => d.update(time, this.frugal || this.reduced.matches));
    this.hall.update(this.reduced.matches ? 0 : time, since, this.renderer.domElement.height);
    this.aim(time, dt);
    if (lively) this.adapt(gap);
    this.draw(true);
  };

  private draw(shadows: boolean) {
    this.renderer.shadowMap.needsUpdate = shadows;
    this.renderer.render(this.scene, this.camera);
    this.publish();
  }

  private highlight(time: number) {
    const still = this.reduced.matches;
    const pulse = still ? 0.8 : 0.5 + 0.5 * Math.sin(time * 5);
    const { options, roll } = this.actions;
    this.targets.forEach((t) => (t.visible = false));
    this.badges.forEach((b) => (b.visible = false));
    this.pawns.forEach((row, s) => row.forEach((pawn, i) => {
      const option = s === this.seat && !pawn.busy ? options.find((o) => o.pawn === i) : undefined;
      pawn.ring.visible = !!option;
      if (option) {
        pawn.ring.position.set(pawn.rest.x, 0.03, pawn.rest.z);
        pawn.ring.scale.setScalar(pawn.scale * (1.05 + pulse * 0.3));
        pawn.ring.material.opacity = 0.55 + pulse * 0.45;
        if (this.tweens.size === 0) pawn.mesh.position.y = still ? 0 : Math.abs(Math.sin(time * 5)) * 0.32;

        const spot = pawnSpot(pawn.color, option.to, i);
        const target = this.targets[options.indexOf(option)];
        target.visible = true;
        target.position.set(spot.x, 0.02, spot.z);
        // In the player's own colour; one that takes a pawn beats harder.
        target.scale.setScalar(option.captures ? 1 + pulse * 0.35 : 0.95);
        target.material.color.set(STAIN[pawn.color]);
        target.material.opacity = 0.65 + pulse * 0.35;
        if (option.label > 0) {
          const b = this.badges[option.label - 1];
          b.visible = true;
          b.position.set(pawn.rest.x, 2.15 * pawn.scale, pawn.rest.z);
        }
      } else if (this.tweens.size === 0 && !pawn.busy) {
        pawn.mesh.position.y = 0;
      }
    }));
    this.yardGlow.material.opacity = roll || options.length ? 0.55 + pulse * 0.45 : 0.75;
    if (roll && this.tweens.size === 0) {
      this.die.position.y = DIE / 2 + (still ? 0 : Math.abs(Math.sin(time * 4)) * 0.55);
      if (!still) this.die.rotateOnWorldAxis(UP, 0.014);
      this.shine(this.die.position, 4.6, 0.35 + pulse * 0.3);
    } else if (this.tweens.size === 0) {
      this.halo.visible = false;
    }
  }

  private stepPetals(dt: number) {
    if (!this.petals.length) return;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const one = new THREE.Vector3(1, 1, 1);
    this.petals = this.petals.filter((c) => {
      c.age += dt;
      c.bits.forEach((b, i) => {
        if (c.age < b.wait) {
          c.mesh.setMatrixAt(i, m.makeScale(0, 0, 0));
          return;
        }
        b.v.y -= 11 * dt;
        b.v.multiplyScalar(1 - 1.1 * dt);
        if (b.v.y < -2.6) b.v.y = -2.6;
        b.p.addScaledVector(b.v, dt);
        // The board stands proud of the carpet.
        const ground = Math.max(Math.abs(b.p.x), Math.abs(b.p.z)) < 8.3 ? 0.03 : FLOOR_Y + 0.03;
        if (b.p.y < ground) {
          b.p.y = ground;
          b.v.set(0, 0, 0);
          b.r.x = Math.PI / 2;
          b.r.y = 0;
        } else {
          b.p.x += Math.sin(c.age * 3 + i) * dt * 0.8;
          b.r.x += b.s.x * dt;
          b.r.y += b.s.y * dt;
        }
        m.compose(b.p, q.setFromEuler(b.r), one.setScalar(Math.max(0.001, Math.min(1, (c.life - c.age) / 0.8))));
        c.mesh.setMatrixAt(i, m);
      });
      c.mesh.instanceMatrix.needsUpdate = true;
      if (c.age < c.life) return true;
      this.scene.remove(c.mesh);
      c.mesh.geometry.dispose();
      (c.mesh.material as THREE.Material).dispose();
      c.mesh.dispose();
      return false;
    });
  }

  /** Drops resolution, then idle motion, on devices that cannot keep up. */
  private adapt(gap: number) {
    this.slowFrames = gap > 34 && gap < 400 ? this.slowFrames + 1 : Math.max(0, this.slowFrames - 2);
    if (this.slowFrames < 45) return;
    this.slowFrames = 0;
    const ratio = this.renderer.getPixelRatio();
    if (ratio > 1) this.renderer.setPixelRatio(Math.max(1, ratio * 0.75));
    else this.frugal = true;
  }

  // ---- Camera ------------------------------------------------------------------------

  private resize() {
    const w = this.host.clientWidth;
    const h = this.host.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.fit(w, h);
    this.aim(0, 0);
    // Resizing clears the canvas, so draw straight away to avoid a flash.
    this.draw(true);
    this.wake();
  }

  /** Points the camera: at rest, swaying a little behind menus, or leaning in on something. */
  private aim(time: number, dt: number) {
    const f = this.focus;
    const look = f.point.clone().multiplyScalar(f.amount);
    const p = this.rest.position.clone();
    if (this.showcase && !this.reduced.matches && !this.frugal) p.applyAxisAngle(UP, Math.sin(time * 0.22) * 0.1);
    p.multiplyScalar(1 - (1 - f.zoom) * f.amount).add(look);
    this.tremor = Math.max(0, this.tremor - dt * 2.6);
    if (this.tremor > 0 && !this.calm) {
      p.x += Math.sin(time * 71) * this.tremor * 0.28;
      p.y += Math.sin(time * 83) * this.tremor * 0.28;
    }
    this.camera.position.copy(p);
    this.camera.lookAt(look);
    this.camera.updateMatrixWorld();
  }

  /** Seats the dolls around the board to suit the shape of the space. Returns points that must stay in view. */
  private seatDolls(wide: boolean): THREE.Vector3[] {
    const right = new THREE.Vector3(Math.cos(this.azimuth), 0, -Math.sin(this.azimuth));
    const near = new THREE.Vector3(Math.sin(this.azimuth), 0, Math.cos(this.azimuth));
    const points: THREE.Vector3[] = [];
    this.dolls.forEach((doll, i) => {
      const c = yardCentre(this.colors[i]);
      const corner = new THREE.Vector3(c.x, 0, c.z);
      const r = Math.sign(corner.dot(right));
      const n = Math.sign(corner.dot(near));
      const g = doll.group;
      let lean = 0.3;
      let yaw = r * 0.3;
      let scale = 1;
      if (this.showcase) {
        // A family portrait behind the board.
        const x = i - (this.dolls.length - 1) / 2;
        g.position.copy(right).multiplyScalar(x * 4.5).addScaledVector(near, -11.4 + Math.abs(x) * 0.6);
        yaw = x * 0.12;
        lean = 0.04;
        scale = 1.5;
      } else if (wide) {
        g.position.copy(right).multiplyScalar(r * 11.6).addScaledVector(near, n > 0 ? 4.6 : -3.4);
        yaw = r * 0.45;
        lean = 0.4;
      } else {
        g.position.copy(right).multiplyScalar(r * 5.4).addScaledVector(near, n > 0 ? 13 : -10.6);
        scale = n > 0 ? 0.86 : 1;
      }
      g.position.y = FLOOR_Y;
      g.scale.setScalar(scale);
      g.rotation.set(-lean, this.azimuth - yaw, 0, "YXZ");
      for (const y of [0, DOLL_HEIGHT * scale]) {
        for (const x of [-1.7, 1.7]) {
          points.push(g.position.clone().addScaledVector(right, x * scale).addScaledVector(near, y ? -lean * y : 0).setY(FLOOR_Y + y));
        }
      }
    });
    return points;
  }

  /** Chooses the distance and offset that fit the board and the dolls into the space the interface leaves free. */
  private fit(w: number, h: number) {
    const style = getComputedStyle(this.host);
    const inset = (side: string) => parseFloat(style.getPropertyValue(`--board-${side}`)) || 0;
    const left = inset("left");
    const right = w - inset("right");
    const top = inset("top");
    const bottom = h - inset("bottom");
    const availW = Math.max(120, right - left);
    const availH = Math.max(120, bottom - top);
    const wide = availW / availH > 1.15;
    const polar = this.showcase ? 1.3 : wide ? 0.72 : 0.7;
    const points = this.seatDolls(wide);
    document.documentElement.dataset.table = wide ? "wide" : "tall";
    for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) points.push(new THREE.Vector3(x * 8.5, 0, z * 8.5));

    this.camera.clearViewOffset();
    const dir = new THREE.Vector3().setFromSphericalCoords(1, polar, this.azimuth);
    const v = new THREE.Vector3();
    const bounds = (distance: number) => {
      this.camera.position.copy(dir).multiplyScalar(distance);
      this.camera.lookAt(0, 0, 0);
      this.camera.updateMatrixWorld();
      const b = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity };
      for (const c of points) {
        v.copy(c).project(this.camera);
        const x = ((v.x + 1) / 2) * w;
        const y = ((1 - v.y) / 2) * h;
        b.x0 = Math.min(b.x0, x);
        b.x1 = Math.max(b.x1, x);
        b.y0 = Math.min(b.y0, y);
        b.y1 = Math.max(b.y1, y);
      }
      return b;
    };
    let near = 14;
    let far = 130;
    for (let i = 0; i < 24; i++) {
      const mid = (near + far) / 2;
      const b = bounds(mid);
      if (b.x1 - b.x0 > availW || b.y1 - b.y0 > availH) near = mid;
      else far = mid;
    }
    const b = bounds(far);
    const dx = (b.x0 + b.x1) / 2 - (left + right) / 2;
    const dy = (b.y0 + b.y1) / 2 - (top + bottom) / 2;
    this.camera.setViewOffset(w, h, dx, dy, w, h);
    this.rest = { position: dir.multiplyScalar(far), distance: far };
    const fog = this.scene.fog as THREE.Fog;
    fog.near = far + 16;
    fog.far = far + 66;
    this.lights.rotation.y = this.azimuth;
    this.hall.group.rotation.y = this.azimuth;
  }

  /**
   * Tells the stylesheet where things are, as pixels on the document root:
   *   --s{seat}-x/-y  where a seat's name plate goes: over a far doll, under a near one
   *   --b{seat}-x/-y  beside a doll's face, for speech
   *   --hint-x/-y     the first pawn on offer, for the pointing hand
   */
  private publish() {
    if (this.showcase) return;
    const w = this.host.clientWidth;
    const h = this.host.clientHeight;
    const v = new THREE.Vector3();
    const set = (name: string, at: THREE.Vector3) => {
      v.copy(at).project(this.camera);
      for (const [axis, value] of [["x", ((v.x + 1) / 2) * w], ["y", ((1 - v.y) / 2) * h]] as const) {
        const key = `--${name}-${axis}`;
        const px = `${Math.round(value)}px`;
        if (this.published.get(key) === px) continue;
        this.published.set(key, px);
        document.documentElement.style.setProperty(key, px);
      }
    };
    const near = new THREE.Vector3(Math.sin(this.azimuth), 0, Math.cos(this.azimuth));
    this.dolls.forEach((d, i) => {
      const { position, scale } = d.group;
      const under = position.dot(near) > 0 || document.documentElement.dataset.table === "wide";
      const p = position.clone();
      if (under) p.addScaledVector(near, 1.6 * scale.x);
      else p.setY(FLOOR_Y + DOLL_HEIGHT * scale.x).addScaledVector(near, -1.6);
      set(`s${i}`, p);
      set(`b${i}`, position.clone().setY(FLOOR_Y + 3.6 * scale.x).addScaledVector(near, -1));
    });
    const first = this.actions.options[0];
    const pawn = first && this.pawns[this.seat]?.[first.pawn];
    if (pawn) set("hint", pawn.rest);
  }

  // ---- Pointer -------------------------------------------------------------------------

  private onVisibility = () => {
    // Skip to the latest position instead of replaying what was missed.
    if (document.hidden) [...this.tweens].forEach((t) => { this.tweens.delete(t); t.step(1); t.done(); });
    else this.wake();
  };

  private onDown = (e: PointerEvent) => {
    this.down = { x: e.clientX, y: e.clientY };
  };

  private onUp = (e: PointerEvent) => {
    const d = this.down;
    this.down = null;
    // Unsteady fingers slide a little.
    if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 24) return;
    const hit = this.pick(e);
    if (hit === "die") this.emit("roll", null);
    else if (hit !== null) this.emit("pawn", hit);
  };

  private onMove = (e: PointerEvent) => {
    if (e.pointerType !== "mouse" || e.buttons) return;
    this.renderer.domElement.style.cursor = this.pick(e) === null ? "" : "pointer";
  };

  /** Nearest thing the player may act on, with a generous touch radius. */
  private pick(e: PointerEvent): number | "die" | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const v = new THREE.Vector3();
    const distance = (x: number, y: number, z: number) => {
      v.set(x, y, z).project(this.camera);
      return Math.hypot(((v.x + 1) / 2) * rect.width + rect.left - e.clientX, ((1 - v.y) / 2) * rect.height + rect.top - e.clientY);
    };
    // The whole yard counts as the die.
    if (this.actions.roll) return distance(this.die.position.x, DIE / 2, this.die.position.z) < 80 ? "die" : null;
    let best: number | null = null;
    let bestDistance = 50;
    for (const { pawn: i, to } of this.actions.options) {
      const pawn = this.pawns[this.seat]?.[i];
      if (!pawn) continue;
      const spot = pawnSpot(pawn.color, to, i);
      // Pawns win over the squares they would land on.
      const d = Math.min(distance(pawn.rest.x, 0.6 * pawn.scale, pawn.rest.z), distance(spot.x, 0, spot.z) + 8);
      if (d < bestDistance) {
        best = i;
        bestDistance = d;
      }
    }
    return best;
  }
}
