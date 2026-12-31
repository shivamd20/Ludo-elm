import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { HOME, YARD, type Color, type Ev } from "../../shared/engine";
import { CAPTURE_MS, FINISH_MS, LEAVE_YARD_MS, ROLL_MS, SKIP_MS, STEP_MS } from "../../shared/timing";
import type { Actions, Position } from "./element";
import { AZIMUTH, pawnSpot, yardCentre } from "./layout";
import { DIE, FACE_UP, makeBoard, makeDie, pawnGeometry, pawnMaterial } from "./pieces";
import { setMuted, sfx, unlock } from "./sound";
import { makeTextures, STAIN } from "./textures";

const BACKGROUND = 0x1c100b;
const GOLD = 0xffd672;

interface Pawn {
  mesh: THREE.Mesh;
  ring: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  color: Color;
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

interface Confetti {
  mesh: THREE.InstancedMesh;
  bits: { p: THREE.Vector3; v: THREE.Vector3; r: THREE.Euler; s: THREE.Vector3 }[];
  age: number;
}

const ABANDONED = Symbol("abandoned");
const UP = new THREE.Vector3(0, 1, 0);

const smooth = (t: number) => t * t * (3 - 2 * t);

export class BoardScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(32, 1, 1, 200);
  private controls: OrbitControls;
  private lights = new THREE.Group();
  private die = makeDie();
  private yardGlow: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private pawnGeo = pawnGeometry();
  private ringGeo = new THREE.RingGeometry(0.45, 0.6, 40).rotateX(-Math.PI / 2);
  private pawns: Pawn[][] = [];
  private confetti: Confetti[] = [];
  private tweens = new Set<Tween>();

  private key = "";
  private colors: Color[] = [];
  private seq = -1;
  private queue: Position[] = [];
  private working = false;
  private dieEpoch = 0;
  private turnShown = -1;

  private actions: Actions = { roll: false, legal: [] };
  private seat = -1;
  private speed = 1;
  private showcase = false;
  private reduced = matchMedia("(prefers-reduced-motion: reduce)");

  private frame = 0;
  private last = 0;
  private dirtyUntil = 0;
  private slowFrames = 0;
  private touched = false;
  private azimuth = 0;
  private resizer: ResizeObserver;
  private down: { x: number; y: number } | null = null;

  constructor(
    private host: HTMLElement,
    private emit: (name: "settled" | "pawn" | "roll", detail: unknown) => void,
  ) {
    const small = Math.min(innerWidth, innerHeight) < 600;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    const canvas = this.renderer.domElement;
    canvas.setAttribute("aria-hidden", "true");
    host.append(canvas);

    this.scene.background = new THREE.Color(BACKGROUND);
    this.scene.fog = new THREE.Fog(BACKGROUND, 34, 78);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.42;
    pmrem.dispose();

    const key = new THREE.DirectionalLight(0xffe2b8, 3.1);
    key.position.set(-9, 17, 5);
    key.castShadow = true;
    key.shadow.mapSize.setScalar(small ? 1024 : 2048);
    key.shadow.radius = 4;
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.03;
    const box = key.shadow.camera;
    box.left = box.bottom = -12;
    box.right = box.top = 12;
    box.near = 4;
    box.far = 40;
    const fill = new THREE.DirectionalLight(0x9db8ff, 0.35);
    fill.position.set(10, 8, -8);
    this.lights.add(key, key.target, fill, fill.target);
    this.scene.add(this.lights);

    this.scene.add(makeBoard(makeTextures(small ? 1536 : 2048)));

    this.die.castShadow = true;
    this.die.visible = false;
    this.scene.add(this.die);

    const glow = new THREE.Shape().moveTo(-3, -3).lineTo(3, -3).lineTo(3, 3).lineTo(-3, 3).closePath();
    glow.holes.push(new THREE.Path().moveTo(-2.78, -2.78).lineTo(-2.78, 2.78).lineTo(2.78, 2.78).lineTo(2.78, -2.78).closePath());
    this.yardGlow = new THREE.Mesh(
      new THREE.ShapeGeometry(glow).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: GOLD, transparent: true, depthWrite: false }),
    );
    this.yardGlow.position.y = 0.012;
    this.yardGlow.visible = false;
    this.scene.add(this.yardGlow);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enablePan = false;
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.rotateSpeed = 0.6;
    this.controls.minPolarAngle = 0.05;
    this.controls.maxPolarAngle = 1.2;
    this.controls.addEventListener("change", () => this.wake());
    this.controls.addEventListener("start", () => (this.touched = true));

    canvas.addEventListener("pointerdown", this.onDown);
    canvas.addEventListener("pointerup", this.onUp);
    canvas.addEventListener("pointermove", this.onMove);
    canvas.addEventListener("dblclick", this.onReset);
    addEventListener("pointerdown", unlock, { passive: true });
    document.addEventListener("visibilitychange", this.onVisibility);

    this.resizer = new ResizeObserver(() => this.resize());
    this.resizer.observe(host);
    this.resize();
    this.frame = requestAnimationFrame(this.tick);
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    this.abandon();
    this.resizer.disconnect();
    this.controls.dispose();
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

  setShowcase(on: boolean) {
    if (on === this.showcase) return;
    this.showcase = on;
    this.controls.enabled = !on;
    this.touched = false;
    this.resize();
  }

  setActions(a: Actions, seat: number) {
    const mine = (x: Actions) => x.roll || x.legal.length > 0;
    if (mine(a) && !mine(this.actions) && a.roll) sfx.yourTurn();
    this.actions = a;
    this.seat = seat;
    this.wake();
  }

  /** Faces the board so this colour's yard is nearest the player. */
  setView(color: Color | null) {
    const azimuth = color ? AZIMUTH[color] : AZIMUTH.blue;
    if (azimuth === this.azimuth) return;
    this.azimuth = azimuth;
    this.touched = false;
    this.resize();
  }

  feed(key: string, positions: Position[]) {
    if (key !== this.key) {
      this.key = key;
      this.seq = -1;
      this.queue = [];
      this.abandon();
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
        return this.loseTurn();
      case "f":
        this.celebrate(e[1], e[2]);
        return this.tween(FINISH_MS, () => {});
    }
  }

  private async throwDie(seat: number, value: number) {
    this.dieEpoch++;
    const home = yardCentre(this.colors[seat]);
    const from = this.die.position.clone();
    if (!this.die.visible) from.set(home.x, DIE / 2, home.z);
    this.die.visible = true;
    this.showTurn(seat);
    const end = FACE_UP[value].clone().premultiply(
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), (Math.random() - 0.5) * 0.9),
    );
    const angle = Math.random() * Math.PI * 2;
    const axis = new THREE.Vector3(Math.cos(angle), 0.35, Math.sin(angle)).normalize();
    const spin = new THREE.Quaternion();
    const turns = Math.PI * 2 * 2.5;
    // Arcs of a bouncing die: [start, end, height].
    const arcs = [[0, 0.52, 3.1], [0.52, 0.78, 0.85], [0.78, 0.92, 0.22]];
    let bounce = 0;
    await this.tween(ROLL_MS - 150, (t) => {
      const arc = arcs.findIndex(([, b]) => t < b);
      const hop = arc < 0 ? 0 : (() => {
        const [a, b, h] = arcs[arc];
        const k = (t - a) / (b - a);
        return 4 * h * k * (1 - k);
      })();
      const landed = arc < 0 ? arcs.length : arc;
      if (landed > bounce) {
        sfx.die([1, 0.55, 0.3][bounce] ?? 0.2);
        bounce = landed;
      }
      const k = smooth(Math.min(1, t / 0.92));
      this.die.position.set(
        from.x + (home.x - from.x) * k,
        DIE / 2 + hop + (hop > 0 ? 0.16 : 0),
        from.z + (home.z - from.z) * k,
      );
      const left = 1 - Math.min(1, t / 0.92);
      spin.setFromAxisAngle(axis, turns * left * left);
      this.die.quaternion.copy(spin).multiply(end);
    });
    await this.tween(150, () => {});
  }

  private async loseTurn() {
    sfx.lost();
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
    const stops = from === YARD ? [0] : Array.from({ length: to - from }, (_, i) => from + i + 1);
    const length = from === YARD ? LEAVE_YARD_MS : STEP_MS;
    const height = from === YARD ? 1.5 : 0.5;
    const start = pawn.mesh.position.clone().setY(0);
    const scale = pawn.mesh.scale.x;
    for (const [i, stop] of stops.entries()) {
      const spot = pawnSpot(pawn.color, stop, index);
      const lift = stop === HOME ? 1.1 : height;
      await this.tween(length, (t) => {
        const k = smooth(t);
        pawn.mesh.position.set(
          start.x + (spot.x - start.x) * k,
          4 * lift * t * (1 - t),
          start.z + (spot.z - start.z) * k,
        );
        if (i === 0) pawn.mesh.scale.setScalar(scale + (1 - scale) * k);
      });
      start.set(spot.x, 0, spot.z);
      sfx.step(i);
    }
    pawn.progress = to;
    pawn.busy = false;
    if (to === HOME) {
      sfx.home();
      this.burst(new THREE.Vector3(start.x, 0.6, start.z), pawn.color, 40);
    }

    if (hits.length) {
      sfx.capture();
      const taken = hits.map(([s, i]) => this.pawns[s][i]);
      const places = hits.map(([s, i]) => pawnSpot(this.colors[s], YARD, i));
      const starts = taken.map((p) => p.mesh.position.clone());
      taken.forEach((p) => (p.busy = true));
      await this.tween(CAPTURE_MS, (t) => {
        const k = smooth(t);
        taken.forEach((p, i) => {
          p.mesh.position.set(
            starts[i].x + (places[i].x - starts[i].x) * k,
            4 * 3 * t * (1 - t),
            starts[i].z + (places[i].z - starts[i].z) * k,
          );
          p.mesh.rotation.x = k * Math.PI * 2;
        });
      });
      for (const p of taken) {
        p.mesh.rotation.x = 0;
        p.progress = YARD;
        p.busy = false;
      }
    }
    this.arrange(true);
  }

  private celebrate(seat: number, place: number) {
    if (place === 1) {
      sfx.win();
      const c = yardCentre(this.colors[seat]);
      this.burst(new THREE.Vector3(0, 1, 0), this.colors[seat], 130);
      this.burst(new THREE.Vector3(c.x, 1, c.z), this.colors[seat], 90);
    } else {
      sfx.home();
    }
  }

  // ---- Placing pieces ------------------------------------------------------------

  /** Puts everything where it belongs, with no animation. */
  private place(p: Position) {
    if (p.colors.join() !== this.colors.join()) {
      for (const pawn of this.pawns.flat()) this.scene.remove(pawn.mesh, pawn.ring);
      this.colors = p.colors;
      this.pawns = p.colors.map((color) => Array.from({ length: 4 }, () => this.makePawn(color)));
    }
    this.pawns.forEach((row, s) => row.forEach((pawn, i) => {
      pawn.progress = p.pawns[s][i];
      pawn.busy = false;
      pawn.mesh.rotation.set(0, 0, 0);
    }));
    this.arrange(false);
    this.turnShown = -1;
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
    this.showTurn(color ? p.turn : -1);
    if (!color) return;
    const spot = yardCentre(color);
    if (p.dice > 0 && !animate) this.die.quaternion.copy(FACE_UP[p.dice]);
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
    this.yardGlow.visible = seat >= 0;
    if (seat < 0) return;
    const c = yardCentre(this.colors[seat]);
    this.yardGlow.position.set(c.x, 0.012, c.z);
  }

  private makePawn(color: Color): Pawn {
    const mesh = new THREE.Mesh(this.pawnGeo, pawnMaterial(color));
    mesh.castShadow = mesh.receiveShadow = true;
    const ring = new THREE.Mesh(
      this.ringGeo,
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false }),
    );
    ring.visible = false;
    this.scene.add(mesh, ring);
    return { mesh, ring, color, progress: YARD, rest: new THREE.Vector3(), scale: 1, busy: false };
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

  private burst(at: THREE.Vector3, color: Color, count: number) {
    if (this.reduced.matches || document.hidden) return;
    const mesh = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(0.16, 0.24),
      new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.5 }),
      count,
    );
    mesh.frustumCulled = false;
    const palette = [STAIN[color], STAIN[color], "#ffd672", "#fff3d9"].map((c) => new THREE.Color(c));
    const bits = Array.from({ length: count }, (_, i) => {
      mesh.setColorAt(i, palette[i % palette.length]);
      const a = Math.random() * Math.PI * 2;
      const out = 1 + Math.random() * 3.6;
      return {
        p: at.clone(),
        v: new THREE.Vector3(Math.cos(a) * out, 5 + Math.random() * 6, Math.sin(a) * out),
        r: new THREE.Euler(Math.random() * 6, Math.random() * 6, 0),
        s: new THREE.Vector3(5 + Math.random() * 9, 4 + Math.random() * 7, 0),
      };
    });
    this.scene.add(mesh);
    this.confetti.push({ mesh, bits, age: 0 });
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
    const dt = Math.min(0.05, (now - this.last) / 1000);
    const gap = now - this.last;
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

    const choosing = this.actions.roll || this.actions.legal.length > 0;
    const spinning = this.showcase && !this.reduced.matches;
    this.controls.autoRotate = spinning;
    this.controls.autoRotateSpeed = 0.5;
    const active = this.tweens.size > 0 || choosing || spinning || this.confetti.length > 0;
    this.controls.update(dt);
    if (!active && now > this.dirtyUntil) {
      this.slowFrames = 0;
      return;
    }

    this.highlight(now / 1000);
    this.stepConfetti(dt);
    this.adapt(gap);
    this.renderer.render(this.scene, this.camera);
  };

  private highlight(time: number) {
    const pulse = this.reduced.matches ? 0.8 : 0.5 + 0.5 * Math.sin(time * 5);
    this.pawns.forEach((row, s) => row.forEach((pawn, i) => {
      const on = s === this.seat && this.actions.legal.includes(i) && !pawn.busy;
      pawn.ring.visible = on;
      if (on) {
        pawn.ring.position.set(pawn.rest.x, 0.03, pawn.rest.z);
        pawn.ring.scale.setScalar(pawn.scale * (1 + pulse * 0.16));
        pawn.ring.material.opacity = 0.55 + pulse * 0.45;
        if (this.tweens.size === 0) pawn.mesh.position.y = this.reduced.matches ? 0 : Math.abs(Math.sin(time * 5)) * 0.16;
      } else if (this.tweens.size === 0 && !pawn.busy) {
        pawn.mesh.position.y = 0;
      }
    }));
    const live = this.actions.roll || this.actions.legal.length > 0;
    this.yardGlow.material.opacity = live ? 0.55 + pulse * 0.45 : 0.6;
    if (this.actions.roll && this.tweens.size === 0) {
      const lift = this.reduced.matches ? 0 : Math.abs(Math.sin(time * 4)) * 0.3;
      this.die.position.y = DIE / 2 + lift;
      if (!this.reduced.matches) this.die.rotateOnWorldAxis(UP, 0.012);
    }
  }

  private stepConfetti(dt: number) {
    if (!this.confetti.length) return;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const one = new THREE.Vector3(1, 1, 1);
    this.confetti = this.confetti.filter((c) => {
      c.age += dt;
      c.bits.forEach((b, i) => {
        b.v.y -= 11 * dt;
        b.v.multiplyScalar(1 - 1.1 * dt);
        if (b.v.y < -2.2) b.v.y = -2.2;
        b.p.addScaledVector(b.v, dt);
        if (b.p.y < 0.03) {
          b.p.y = 0.03;
          b.v.set(0, 0, 0);
        } else {
          b.r.x += b.s.x * dt;
          b.r.y += b.s.y * dt;
        }
        m.compose(b.p, q.setFromEuler(b.r), one.setScalar(Math.max(0.001, Math.min(1, (4 - c.age) / 0.8))));
        c.mesh.setMatrixAt(i, m);
      });
      c.mesh.instanceMatrix.needsUpdate = true;
      if (c.age < 4) return true;
      this.scene.remove(c.mesh);
      c.mesh.geometry.dispose();
      (c.mesh.material as THREE.Material).dispose();
      c.mesh.dispose();
      return false;
    });
  }

  /** Drops resolution on devices that cannot keep up. */
  private adapt(gap: number) {
    this.slowFrames = gap > 34 && gap < 400 ? this.slowFrames + 1 : Math.max(0, this.slowFrames - 2);
    if (this.slowFrames < 45) return;
    this.slowFrames = 0;
    const ratio = this.renderer.getPixelRatio();
    if (ratio > 1) this.renderer.setPixelRatio(Math.max(1, ratio * 0.75));
  }

  // ---- Camera ------------------------------------------------------------------------

  private onReset = () => {
    this.touched = false;
    this.resize();
  };

  private resize() {
    const w = this.host.clientWidth;
    const h = this.host.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (!this.touched) this.fit(w, h);
    // Resizing clears the canvas, so draw straight away to avoid a flash.
    this.renderer.render(this.scene, this.camera);
    this.wake();
  }

  /** Chooses the distance and offset that fit the board into the space the interface leaves free. */
  private fit(w: number, h: number) {
    const style = getComputedStyle(this.host);
    const inset = (side: string) => parseFloat(style.getPropertyValue(`--board-${side}`)) || 0;
    const left = inset("left");
    const right = w - inset("right");
    const top = inset("top");
    const bottom = h - inset("bottom");
    const availW = Math.max(120, right - left);
    const availH = Math.max(120, bottom - top);
    const polar = this.showcase ? 0.95 : availW / availH < 1 ? 0.5 : 0.72;
    const azimuth = this.azimuth + (this.showcase ? 0.5 : 0);

    // Flush leftover spin so it does not carry over into the new view.
    this.controls.autoRotate = false;
    this.controls.enableDamping = false;
    this.controls.update();

    this.camera.clearViewOffset();
    const dir = new THREE.Vector3().setFromSphericalCoords(1, polar, azimuth);
    const reach = this.showcase ? 8.2 * Math.SQRT2 : 8.45;
    const corners = this.showcase
      ? Array.from({ length: 12 }, (_, i) => new THREE.Vector3(Math.cos(i * 0.5236) * reach, 0, Math.sin(i * 0.5236) * reach))
      : [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, z]) => new THREE.Vector3(x * reach, 0, z * reach));
    const v = new THREE.Vector3();
    const bounds = (distance: number) => {
      this.camera.position.copy(dir).multiplyScalar(distance);
      this.camera.lookAt(0, 0, 0);
      this.camera.updateMatrixWorld();
      const b = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity };
      for (const c of corners) {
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
    let far = 120;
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
    this.controls.minDistance = far * 0.45;
    this.controls.maxDistance = far * 1.35;
    (this.scene.fog as THREE.Fog).near = far + 6;
    (this.scene.fog as THREE.Fog).far = far + 46;
    this.lights.rotation.y = azimuth;
    this.controls.update();
    this.controls.enableDamping = true;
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
    if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 9) return;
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
    const distance = (p: THREE.Vector3, y: number) => {
      v.set(p.x, y, p.z).project(this.camera);
      return Math.hypot(((v.x + 1) / 2) * rect.width + rect.left - e.clientX, ((1 - v.y) / 2) * rect.height + rect.top - e.clientY);
    };
    if (this.actions.roll) return distance(this.die.position, DIE / 2) < 60 ? "die" : null;
    let best: number | null = null;
    let bestDistance = 46;
    for (const i of this.actions.legal) {
      const pawn = this.pawns[this.seat]?.[i];
      if (!pawn) continue;
      const d = distance(pawn.rest, 0.5 * pawn.scale);
      if (d < bestDistance) {
        best = i;
        bestDistance = d;
      }
    }
    return best;
  }
}
