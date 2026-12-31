import * as THREE from "three";
import type { Color } from "../../shared/engine";
import { CORNER, SLOT, TRACK } from "./layout";

/** Stain colours, multiplied over the wood so the grain shows through. */
export const STAIN: Record<Color, string> = {
  red: "#cf3527",
  green: "#2f8f4e",
  yellow: "#f2b01e",
  blue: "#2a67b8",
};

/** Multiplying over yellow maple dulls blue, so the board uses a stronger stain. */
const BOARD_STAIN: Record<Color, string> = { ...STAIN, blue: "#2c78e8" };
const ARROW: Record<Color, string> = { ...STAIN, yellow: "#c58300" };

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

export interface Textures {
  board: THREE.Texture;
  boardBump: THREE.Texture;
  frame: THREE.Texture;
  table: THREE.Texture;
}

export function makeTextures(resolution: number): Textures {
  const size = 768;
  const figure = grain(size, 11, 9);
  const maple = tint(figure, size, [196, 146, 88], [243, 212, 160]);
  const walnut = tint(figure, size, [50, 27, 16], [122, 72, 42]);
  const table = tint(grain(size, 47, 3), size, [30, 19, 14], [52, 34, 25]);

  // Plank seams on the table.
  const t = table.getContext("2d")!;
  t.fillStyle = "rgba(8,4,2,.75)";
  for (let i = 0; i < 4; i++) t.fillRect(0, (i * size) / 4, size, 3);

  const { board, bump } = drawBoard(maple, walnut, resolution);
  return { board: texture(board), boardBump: texture(bump, false), frame: texture(walnut), table: texture(table) };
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

function drawBoard(maple: HTMLCanvasElement, walnut: HTMLCanvasElement, px: number) {
  const make = () => {
    const c = document.createElement("canvas");
    c.width = c.height = px;
    const ctx = c.getContext("2d")!;
    ctx.scale(px / 15, px / 15);
    return [c, ctx] as const;
  };
  const [board, ctx] = make();
  const [bump, bctx] = make();

  ctx.drawImage(maple, 0, 0, 15, 15);
  bctx.fillStyle = "#b4b4b4";
  bctx.fillRect(0, 0, 15, 15);

  const stain = (color: string, path: (c: CanvasRenderingContext2D) => void, alpha = 1) => {
    ctx.save();
    ctx.globalCompositeOperation = "multiply";
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.beginPath();
    path(ctx);
    ctx.fill();
    ctx.restore();
  };
  /** A routed groove: dark line on the wood, dip in the bump map. */
  const groove = (path: (c: CanvasRenderingContext2D) => void, width = 0.045) => {
    for (const [c, style] of [[ctx, "rgba(48,24,10,.8)"], [bctx, "#303030"]] as const) {
      c.strokeStyle = style;
      c.lineWidth = width;
      c.lineJoin = "round";
      c.beginPath();
      path(c);
      c.stroke();
    }
  };
  const inlay = (path: (c: CanvasRenderingContext2D) => void) => {
    ctx.save();
    ctx.beginPath();
    path(ctx);
    ctx.clip();
    // Offset from the board's own grain so the inlay reads as a separate piece.
    ctx.drawImage(maple, -3, -2, 19, 19);
    ctx.restore();
  };

  // Track squares and home columns.
  for (const [c, r] of TRACK) groove((g) => g.rect(c, r, 1, 1));
  const colours = Object.keys(CORNER) as Color[];
  const column: Record<Color, (i: number) => [number, number]> = {
    red: (i) => [i, 7],
    green: (i) => [7, i],
    yellow: (i) => [14 - i, 7],
    blue: (i) => [7, 14 - i],
  };
  const start: Record<Color, [number, number]> = { red: [1, 6], green: [8, 1], yellow: [13, 8], blue: [6, 13] };

  for (const color of colours) {
    for (let i = 1; i <= 5; i++) {
      const [c, r] = column[color](i);
      stain(BOARD_STAIN[color], (g) => g.rect(c, r, 1, 1));
      groove((g) => g.rect(c, r, 1, 1));
    }
    const [sc, sr] = start[color];
    stain(BOARD_STAIN[color], (g) => g.rect(sc, sr, 1, 1));
    groove((g) => g.rect(sc, sr, 1, 1));

    // Arrow on the square where the colour turns for home.
    const [ec, er] = column[color](0);
    ctx.save();
    ctx.translate(ec + 0.5, er + 0.5);
    ctx.rotate({ red: 0, green: Math.PI / 2, yellow: Math.PI, blue: -Math.PI / 2 }[color]);
    ctx.fillStyle = ARROW[color];
    ctx.beginPath();
    ctx.moveTo(-0.28, -0.09);
    ctx.lineTo(0.02, -0.09);
    ctx.lineTo(0.02, -0.26);
    ctx.lineTo(0.32, 0);
    ctx.lineTo(0.02, 0.26);
    ctx.lineTo(0.02, 0.09);
    ctx.lineTo(-0.28, 0.09);
    ctx.fill();
    ctx.restore();

    // Yard: stained panel, maple inlay, four turned dishes.
    const x = CORNER[color][0] < 0 ? 0 : 9;
    const y = CORNER[color][1] < 0 ? 0 : 9;
    stain(BOARD_STAIN[color], (g) => g.rect(x, y, 6, 6));
    groove((g) => g.rect(x, y, 6, 6), 0.07);
    inlay((g) => g.roundRect(x + 0.8, y + 0.8, 4.4, 4.4, 1.1));
    groove((g) => g.roundRect(x + 0.8, y + 0.8, 4.4, 4.4, 1.1), 0.07);
    for (const dx of [-SLOT, SLOT]) {
      for (const dy of [-SLOT, SLOT]) {
        const cx = x + 3 + dx;
        const cy = y + 3 + dy;
        stain(BOARD_STAIN[color], (g) => g.arc(cx, cy, 0.52, 0, Math.PI * 2));
        groove((g) => g.arc(cx, cy, 0.52, 0, Math.PI * 2), 0.06);
        const dish = bctx.createRadialGradient(cx, cy, 0, cx, cy, 0.5);
        dish.addColorStop(0, "#5a5a5a");
        dish.addColorStop(0.8, "#6c6c6c");
        dish.addColorStop(1, "#a8a8a8");
        bctx.fillStyle = dish;
        bctx.beginPath();
        bctx.arc(cx, cy, 0.5, 0, Math.PI * 2);
        bctx.fill();
      }
    }
  }

  // Safe squares carry a star: pale on the stained start squares, walnut elsewhere.
  for (const [c, r] of Object.values(start)) {
    ctx.fillStyle = "rgba(255,240,212,.92)";
    star(ctx, c + 0.5, r + 0.52, 0.33);
    ctx.fill();
  }
  for (const [c, r] of [[6, 2], [12, 6], [8, 12], [2, 8]]) {
    ctx.save();
    star(ctx, c + 0.5, r + 0.52, 0.35);
    ctx.clip();
    ctx.drawImage(walnut, 0, 0, 15, 15);
    ctx.restore();
  }

  // Centre triangles.
  const tri: Record<Color, [number, number][]> = {
    red: [[6, 6], [6, 9]],
    green: [[6, 6], [9, 6]],
    yellow: [[9, 6], [9, 9]],
    blue: [[6, 9], [9, 9]],
  };
  for (const color of colours) {
    const path = (g: CanvasRenderingContext2D) => {
      const [a, b] = tri[color];
      g.moveTo(...a);
      g.lineTo(...b);
      g.lineTo(7.5, 7.5);
      g.closePath();
    };
    stain(BOARD_STAIN[color], path);
    groove(path, 0.06);
  }
  return { board, bump };
}

/** One face of the die: ivory with drilled pips. */
export function dieFace(value: number): { map: THREE.Texture; bump: THREE.Texture } {
  const size = 256;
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
    map: texture(draw("#fbf1dd", dot(value === 1 ? "#b3261b" : "#24160f"))),
    bump: texture(draw("#ffffff", dot("#202020")), false),
  };
}
