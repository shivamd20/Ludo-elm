import * as THREE from "three";
import type { Color } from "../../shared/engine";
import { CORNER, SLOT, TRACK } from "./layout";
import type { DieSet } from "./looks";

/** Enamel colours of the pawns, the dolls' clothes and everything else that says whose is whose. */
export const STAIN: Record<Color, string> = {
  red: "#c8202f",
  green: "#12854a",
  yellow: "#f2a90f",
  blue: "#1f5fc4",
};

/** Coloured stone set into the marble. */
const STONE: Record<Color, [string, string]> = {
  red: ["#86091a", "#b81c2a"],
  green: ["#054528", "#0f7443"],
  yellow: ["#c87504", "#eba01a"],
  blue: ["#0b2f7c", "#1d56b8"],
};
const ARROW: Record<Color, string> = { ...STAIN, yellow: "#c07a00" };
const GOLD = "#b98a2f";
const GOLD_LIGHT = "#f0d48a";

type RGB = [number, number, number];

function noise2(seed: number) {
  const perm = new Uint8Array(512);
  let s = seed;
  const rand = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  const p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  return (x: number, y: number) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;
    const u = xf * xf * (3 - 2 * xf);
    const v = yf * yf * (3 - 2 * yf);
    const at = (a: number, b: number) => perm[perm[(xi + a) & 255] + ((yi + b) & 255)] / 255;
    const top = at(0, 0) * (1 - u) + at(1, 0) * u;
    const bottom = at(0, 1) * (1 - u) + at(1, 1) * u;
    return top * (1 - v) + bottom * v;
  };
}

/** Wood figure in 0..1, with the grain running along x. */
function grain(size: number, seed: number, rings: number): Float32Array {
  const noise = noise2(seed);
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const warp = noise(u * 1.6, v * 3) * 1.6 + noise(u * 4, v * 9) * 0.35;
      const ring = 0.5 + 0.5 * Math.sin((v * rings + warp * 3.2) * Math.PI);
      const fibre = noise(u * 9, v * 260);
      const pore = noise(u * 26, v * 520) > 0.86 ? 0.18 : 0;
      out[y * size + x] = Math.min(1, Math.max(0, ring ** 1.6 * 0.5 + fibre * 0.42 + 0.1 - pore));
    }
  }
  return out;
}

function tint(field: Float32Array, size: number, dark: RGB, light: RGB): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < field.length; i++) {
    const t = field[i];
    for (let c = 0; c < 3; c++) img.data[i * 4 + c] = dark[c] + (light[c] - dark[c]) * t;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function texture(canvas: HTMLCanvasElement, srgb = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** White marble with soft grey and honey veins. */
function marble(size: number, seed: number): Float32Array {
  const noise = noise2(seed);
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x / size) * 5;
      const v = (y / size) * 5;
      const warp = noise(u * 1.3, v * 1.3) * 2.4 + noise(u * 4, v * 4) * 0.7;
      const vein = Math.abs(Math.sin((u * 0.8 + v * 1.1 + warp) * 1.9));
      const cloud = noise(u * 2.2 + 40, v * 2.2);
      out[y * size + x] = Math.min(1, 0.45 * Math.min(1, vein * 3.2) + 0.35 + cloud * 0.25);
    }
  }
  return out;
}

export interface Textures {
  board: THREE.Texture;
  boardBump: THREE.Texture;
  frame: THREE.Texture;
  floor: THREE.Texture;
  rug: THREE.Texture;
}

export function makeTextures(resolution: number): Textures {
  const size = 768;
  const white = tint(marble(size, 23), size, [196, 180, 160], [255, 250, 240]);
  const stone = tint(marble(size, 71), size, [120, 120, 120], [255, 255, 255]);
  const rosewood = tint(grain(size, 11, 9), size, [38, 12, 10], [104, 40, 26]);

  const { board, bump } = drawBoard(white, stone, resolution);
  return {
    board: texture(board),
    boardBump: texture(bump, false),
    frame: texture(rosewood),
    floor: texture(drawFloor(stone)),
    rug: texture(drawRug(resolution)),
  };
}

function lotus(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, petals: number, width = 0.36) {
  ctx.beginPath();
  for (let i = 0; i < petals; i++) {
    const a = (i / petals) * Math.PI * 2 - Math.PI / 2;
    const half = (Math.PI / petals) * (width / 0.36);
    const at = (angle: number, d: number) => [x + Math.cos(angle) * d, y + Math.sin(angle) * d] as const;
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(...at(a - half, r * 0.72), ...at(a, r));
    ctx.quadraticCurveTo(...at(a + half, r * 0.72), x, y);
  }
}

/** Sandstone slabs with an eight-pointed inlay, one repeat. */
function drawFloor(stone: HTMLCanvasElement): HTMLCanvasElement {
  const px = 512;
  const c = document.createElement("canvas");
  c.width = c.height = px;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#6e2b22";
  ctx.fillRect(0, 0, px, px);
  const h = px / 2;
  const eight = (r: number, fill: string) => {
    ctx.fillStyle = fill;
    for (const turn of [0, Math.PI / 4]) {
      ctx.save();
      ctx.translate(h, h);
      ctx.rotate(turn);
      ctx.fillRect(-r, -r, r * 2, r * 2);
      ctx.restore();
    }
  };
  eight(h * 0.62, "#c69664");
  eight(h * 0.57, "#4c1a18");
  eight(h * 0.3, "#c69664");
  eight(h * 0.26, "#7d352a");
  ctx.fillStyle = "#c69664";
  for (const [x, y] of [[0, 0], [px, 0], [0, px], [px, px]]) {
    ctx.beginPath();
    ctx.arc(x, y, h * 0.2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalCompositeOperation = "multiply";
  ctx.drawImage(stone, 0, 0, px, px);
  return c;
}

/** The carpet under the board: indigo field, marigold and rose borders. */
function drawRug(px: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = c.height = px;
  const ctx = c.getContext("2d")!;
  ctx.scale(px / 100, px / 100);
  const frame = (inset: number, colour: string) => {
    ctx.fillStyle = colour;
    ctx.fillRect(inset, inset, 100 - inset * 2, 100 - inset * 2);
  };
  frame(0, "#e2b04c");
  frame(0.9, "#5c0d1f");
  frame(9, "#e2b04c");
  frame(9.8, "#0f2c47");
  frame(12.6, "#e2b04c");
  frame(13.2, "#43101f");
  // Flowers along the wide border, buds along the narrow one.
  const along = (d: number, n: number, draw: (x: number, y: number, i: number) => void) => {
    for (let i = 0; i < n; i++) {
      const t = d + ((100 - d * 2) * i) / n;
      draw(t, d, i);
      draw(100 - d, t, i);
      draw(100 - t, 100 - d, i);
      draw(d, 100 - t, i);
    }
  };
  along(5, 14, (x, y, i) => {
    ctx.fillStyle = i % 2 ? "#f3c86a" : "#e8806c";
    lotus(ctx, x, y, 2.9, 8);
    ctx.fill();
    ctx.fillStyle = "#5c0d1f";
    ctx.beginPath();
    ctx.arc(x, y, 0.8, 0, Math.PI * 2);
    ctx.fill();
  });
  along(11.2, 40, (x, y, i) => {
    ctx.fillStyle = i % 2 ? "#f3c86a" : "#f4e4c4";
    ctx.beginPath();
    ctx.arc(x, y, 0.55, 0, Math.PI * 2);
    ctx.fill();
  });
  // Woven threads.
  ctx.globalAlpha = 0.09;
  ctx.fillStyle = "#000";
  for (let i = 0; i < 100; i += 0.5) ctx.fillRect(0, i, 100, 0.2);
  return c;
}

function star(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const k = i % 2 ? r * 0.44 : r;
    ctx.lineTo(x + Math.cos(a) * k, y + Math.sin(a) * k);
  }
  ctx.closePath();
}

function drawBoard(white: HTMLCanvasElement, stone: HTMLCanvasElement, px: number) {
  const make = () => {
    const c = document.createElement("canvas");
    c.width = c.height = px;
    const ctx = c.getContext("2d")!;
    ctx.scale(px / 15, px / 15);
    return [c, ctx] as const;
  };
  const [board, ctx] = make();
  const [bump, bctx] = make();
  type Path = (c: CanvasRenderingContext2D) => void;

  ctx.drawImage(white, 0, 0, 15, 15);
  bctx.fillStyle = "#808080";
  bctx.fillRect(0, 0, 15, 15);

  /** Coloured stone cut to shape, with the marble's veins showing through. */
  const inlay = (color: Color, path: Path, box: [number, number, number, number]) => {
    const [x, y, w, h] = box;
    ctx.save();
    ctx.beginPath();
    path(ctx);
    ctx.clip();
    const g = ctx.createLinearGradient(x, y, x + w, y + h);
    g.addColorStop(0, STONE[color][1]);
    g.addColorStop(1, STONE[color][0]);
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
    ctx.globalCompositeOperation = "soft-light";
    ctx.globalAlpha = 0.45;
    ctx.drawImage(stone, x - 1, y - 1, 9, 9);
    ctx.restore();
  };
  /** Brass wire hammered into the stone. */
  const wire = (path: Path, width = 0.05) => {
    for (const [c, style, w] of [
      [ctx, "rgba(70,38,8,.55)", width * 1.7],
      [ctx, GOLD, width],
      [ctx, GOLD_LIGHT, width * 0.35],
      [bctx, "#d0d0d0", width],
    ] as const) {
      c.strokeStyle = style;
      c.lineWidth = w;
      c.lineJoin = "round";
      c.beginPath();
      path(c);
      c.stroke();
    }
  };
  const gold = (path: Path) => {
    ctx.fillStyle = GOLD_LIGHT;
    path(ctx);
    ctx.fill();
  };

  const colours = Object.keys(CORNER) as Color[];
  const column: Record<Color, (i: number) => [number, number]> = {
    red: (i) => [i, 7],
    green: (i) => [7, i],
    yellow: (i) => [14 - i, 7],
    blue: (i) => [7, 14 - i],
  };
  const start: Record<Color, [number, number]> = { red: [1, 6], green: [8, 1], yellow: [13, 8], blue: [6, 13] };

  for (const color of colours) {
    for (const [c, r] of [1, 2, 3, 4, 5].map((i) => column[color](i)).concat([start[color]])) {
      inlay(color, (g) => g.rect(c, r, 1, 1), [c, r, 1, 1]);
    }

    // Arrow on the square where the colour turns for home.
    const [ec, er] = column[color](0);
    ctx.save();
    ctx.translate(ec + 0.5, er + 0.5);
    ctx.rotate({ red: 0, green: Math.PI / 2, yellow: Math.PI, blue: -Math.PI / 2 }[color]);
    ctx.fillStyle = ARROW[color];
    ctx.beginPath();
    ctx.moveTo(-0.3, -0.1);
    ctx.lineTo(0.02, -0.1);
    ctx.lineTo(0.02, -0.28);
    ctx.lineTo(0.35, 0);
    ctx.lineTo(0.02, 0.28);
    ctx.lineTo(0.02, 0.1);
    ctx.lineTo(-0.3, 0.1);
    ctx.fill();
    ctx.restore();

    // Yard: a panel of coloured stone round a marble court with four seats.
    const x = CORNER[color][0] < 0 ? 0 : 9;
    const y = CORNER[color][1] < 0 ? 0 : 9;
    inlay(color, (g) => g.rect(x, y, 6, 6), [x, y, 6, 6]);
    wire((g) => g.rect(x + 0.2, y + 0.2, 5.6, 5.6), 0.045);
    for (const [cx, cy] of [[0.62, 0.62], [5.38, 0.62], [0.62, 5.38], [5.38, 5.38]]) gold((g) => lotus(g, x + cx, y + cy, 0.3, 8));
    const court: Path = (g) => g.roundRect(x + 0.85, y + 0.85, 4.3, 4.3, 1.1);
    ctx.save();
    ctx.beginPath();
    court(ctx);
    ctx.clip();
    ctx.drawImage(white, x - 2, y - 3, 12, 12);
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = STONE[color][0];
    lotus(ctx, x + 3, y + 3, 2.1, 16);
    ctx.fill();
    ctx.restore();
    wire(court, 0.08);
    for (const dx of [-SLOT, SLOT]) {
      for (const dy of [-SLOT, SLOT]) {
        const cx = x + 3 + dx;
        const cy = y + 3 + dy;
        const seat: Path = (g) => g.arc(cx, cy, 0.52, 0, Math.PI * 2);
        inlay(color, seat, [cx - 0.55, cy - 0.55, 1.1, 1.1]);
        wire(seat, 0.06);
      }
    }
  }

  for (const [c, r] of TRACK) wire((g) => g.rect(c, r, 1, 1));
  for (const color of colours) for (let i = 1; i <= 5; i++) wire((g) => g.rect(...column[color](i), 1, 1));

  // Safe squares carry a star: gold on the coloured start squares, dark stone elsewhere.
  for (const [c, r] of Object.values(start)) gold((g) => star(g, c + 0.5, r + 0.52, 0.36));
  for (const [c, r] of [[6, 2], [12, 6], [8, 12], [2, 8]]) {
    ctx.fillStyle = "#4a2413";
    star(ctx, c + 0.5, r + 0.52, 0.38);
    ctx.fill();
    ctx.strokeStyle = GOLD;
    ctx.lineWidth = 0.04;
    ctx.stroke();
  }

  // Centre: four triangles meeting under a golden lotus.
  const tri: Record<Color, [number, number][]> = {
    red: [[6, 6], [6, 9]],
    green: [[6, 6], [9, 6]],
    yellow: [[9, 6], [9, 9]],
    blue: [[6, 9], [9, 9]],
  };
  for (const color of colours) {
    const path: Path = (g) => {
      const [a, b] = tri[color];
      g.moveTo(...a);
      g.lineTo(...b);
      g.lineTo(7.5, 7.5);
      g.closePath();
    };
    inlay(color, path, [6, 6, 3, 3]);
    wire(path, 0.06);
  }
  gold((g) => lotus(g, 7.5, 7.5, 0.62, 12));
  ctx.fillStyle = "#8c1d2c";
  ctx.beginPath();
  ctx.arc(7.5, 7.5, 0.16, 0, Math.PI * 2);
  ctx.fill();
  return { board, bump };
}

const DIE_COLOURS: Record<DieSet, { body: string; pip: string; one: string }> = {
  ivory: { body: "#fbf1dd", pip: "#24160f", one: "#b3261b" },
  chandan: { body: "#c98b4e", pip: "#fff1d6", one: "#fff1d6" },
  ebony: { body: "#221614", pip: "#f2c75c", one: "#f2c75c" },
};

/** One face of the die, with drilled pips. */
export function dieFace(value: number, set: DieSet): { map: THREE.Texture; bump: THREE.Texture } {
  const size = 256;
  const colours = DIE_COLOURS[set];
  const draw = (bg: string, fill: (ctx: CanvasRenderingContext2D, x: number, y: number, r: number) => void) => {
    const c = document.createElement("canvas");
    c.width = c.height = size;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, size, size);
    const [a, m, b] = [0.27, 0.5, 0.73].map((v) => v * size);
    const pips: Record<number, [number, number][]> = {
      1: [[m, m]],
      2: [[a, a], [b, b]],
      3: [[a, a], [m, m], [b, b]],
      4: [[a, a], [b, a], [a, b], [b, b]],
      5: [[a, a], [b, a], [m, m], [a, b], [b, b]],
      6: [[a, a], [b, a], [a, m], [b, m], [a, b], [b, b]],
    };
    for (const [x, y] of pips[value]) fill(ctx, x, y, size * (value === 1 ? 0.13 : 0.092));
    return c;
  };
  const dot = (style: string) => (ctx: CanvasRenderingContext2D, x: number, y: number, r: number) => {
    ctx.fillStyle = style;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  };
  return {
    map: texture(draw(colours.body, dot(value === 1 ? colours.one : colours.pip))),
    bump: texture(draw("#ffffff", dot("#202020")), false),
  };
}
