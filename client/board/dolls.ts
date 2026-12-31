import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Face } from "../../shared/cast";
import type { Color } from "../../shared/engine";
import { gold, turned } from "./pieces";
import { STAIN } from "./textures";

/** Height of a doll from floor to turban, roughly. */
export const DOLL_HEIGHT = 5;

type Mood = "calm" | "happy" | "sad";

const SKIN: Record<Face, string> = { dadaji: "#c98d5e", nani: "#d9a273", chacha: "#b87a4b", bua: "#dba677" };
const CLOTH: Record<Color, { deep: string; bright: string }> = {
  red: { deep: "#8e1220", bright: STAIN.red },
  green: { deep: "#0a5a33", bright: STAIN.green },
  yellow: { deep: "#c47c04", bright: STAIN.yellow },
  blue: { deep: "#133f8c", bright: STAIN.blue },
};

const lacquer = (color: string | number, roughness = 0.42) =>
  new THREE.MeshPhysicalMaterial({ color, roughness, clearcoat: 0.6, clearcoatRoughness: 0.25 });

const white = lacquer("#f6f1e6", 0.6);
const black = lacquer("#17100e", 0.4);
const pearl = lacquer("#fff8ea", 0.25);
const ruby = lacquer("#b3122a", 0.2);

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")!] as const;
}

function toTexture(c: HTMLCanvasElement) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Hand-painted face, wrapped round the head. The front is at a quarter of the width. */
function faceTexture(face: Face, mood: Mood): THREE.Texture {
  const [c, g] = canvas(1024, 512);
  g.fillStyle = SKIN[face];
  g.fillRect(0, 0, 1024, 512);
  const cx = 256;
  const eyeY = 252;
  const woman = face === "nani" || face === "bua";
  g.lineCap = "round";
  g.lineJoin = "round";

  // Rosy cheeks.
  for (const s of [-1, 1]) {
    const r = g.createRadialGradient(cx + s * 78, 312, 0, cx + s * 78, 312, 42);
    r.addColorStop(0, woman ? "rgba(214,72,72,.5)" : "rgba(196,76,56,.36)");
    r.addColorStop(1, "rgba(214,72,72,0)");
    g.fillStyle = r;
    g.fillRect(cx + s * 78 - 45, 265, 90, 90);
  }

  const old = face === "dadaji" || face === "nani";
  for (const s of [-1, 1]) {
    const x = cx + s * 52;
    g.strokeStyle = "#1a0f0c";
    if (mood === "happy") {
      g.lineWidth = 11;
      g.beginPath();
      g.arc(x, eyeY + 12, 25, Math.PI * 1.12, Math.PI * 1.88);
      g.stroke();
    } else {
      const lid = mood === "sad" ? 13 : 21;
      g.fillStyle = "#fffaf0";
      g.beginPath();
      g.moveTo(x - 33, eyeY + 3);
      g.quadraticCurveTo(x, eyeY - lid * 1.7, x + 33, eyeY + 3);
      g.quadraticCurveTo(x, eyeY + 30, x - 33, eyeY + 3);
      g.fill();
      g.save();
      g.clip();
      g.fillStyle = "#3a1d10";
      g.beginPath();
      g.arc(x, eyeY + (mood === "sad" ? 6 : 1), 16, 0, 7);
      g.fill();
      g.fillStyle = "#fff";
      g.beginPath();
      g.arc(x + 6, eyeY - 5, 5, 0, 7);
      g.fill();
      g.restore();
      // Kajal, drawn out to a point for the women.
      g.lineWidth = woman ? 7 : 5;
      g.beginPath();
      g.moveTo(x - 33, eyeY + 3);
      g.quadraticCurveTo(x, eyeY - lid * 1.7, x + 33, eyeY + 3);
      if (woman) g.moveTo(x + s * 33, eyeY + 3), g.lineTo(x + s * 45, eyeY - 6);
      g.stroke();
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(x - 33, eyeY + 3);
      g.quadraticCurveTo(x, eyeY + 30, x + 33, eyeY + 3);
      g.stroke();
    }
    g.strokeStyle = old ? "#efe9dc" : "#1a0f0c";
    g.lineWidth = woman ? 7 : 12;
    const tilt = mood === "sad" ? 13 : mood === "happy" ? -4 : 0;
    g.beginPath();
    g.moveTo(x - s * 30, eyeY - 44 - tilt);
    g.quadraticCurveTo(x, eyeY - 60, x + s * 34, eyeY - 40 + tilt);
    g.stroke();
  }

  // Mouth.
  const my = 356;
  if (mood === "happy") {
    g.fillStyle = "#6e1218";
    g.beginPath();
    g.moveTo(cx - 40, my - 12);
    g.quadraticCurveTo(cx, my + 58, cx + 40, my - 12);
    g.closePath();
    g.fill();
    g.fillStyle = "#fff";
    g.fillRect(cx - 28, my - 12, 56, 10);
  } else {
    g.strokeStyle = woman ? "#b3182c" : "#7a2f22";
    g.lineWidth = woman ? 13 : 9;
    g.beginPath();
    if (mood === "sad") g.arc(cx, my + 32, 32, Math.PI * 1.22, Math.PI * 1.78);
    else g.arc(cx, my - 30, 38, Math.PI * 0.24, Math.PI * 0.76);
    g.stroke();
  }

  if (woman) {
    g.fillStyle = "#b8142a";
    g.beginPath();
    g.arc(cx, 186, 12, 0, 7);
    g.fill();
  } else {
    // Tilak.
    g.strokeStyle = "#c2281f";
    g.lineWidth = 9;
    g.beginPath();
    g.moveTo(cx, 150);
    g.lineTo(cx, 192);
    g.stroke();
  }
  if (old) {
    g.strokeStyle = "rgba(90,45,25,.35)";
    g.lineWidth = 3;
    for (const y of [160, 174]) {
      g.beginPath();
      g.moveTo(cx + 26, y);
      g.quadraticCurveTo(cx + 46, y - 6, cx + 70, y + 2);
      g.moveTo(cx - 26, y);
      g.quadraticCurveTo(cx - 46, y - 6, cx - 70, y + 2);
      g.stroke();
    }
  }
  return toTexture(c);
}

/** Robe or sari in the player's colour. The front is in the middle. */
function clothTexture(face: Face, color: Color): THREE.Texture {
  const w = 1024;
  const h = 512;
  const [c, g] = canvas(w, h);
  const { deep, bright } = CLOTH[color];
  const zari = "#f3cd6b";
  const base = g.createLinearGradient(0, 0, 0, h);
  base.addColorStop(0, bright);
  base.addColorStop(1, deep);
  g.fillStyle = base;
  g.fillRect(0, 0, w, h);
  g.fillStyle = zari;
  for (let y = 40; y < 380; y += 44) {
    for (let x = (y / 44) % 2 ? 0 : 32; x < w; x += 64) {
      g.beginPath();
      g.arc(x, y, 5, 0, 7);
      g.fill();
    }
  }
  // Hem.
  g.fillRect(0, 392, w, 7);
  g.fillStyle = deep;
  g.fillRect(0, 399, w, 70);
  g.fillStyle = zari;
  for (let x = 0; x < w; x += 64) {
    g.beginPath();
    g.moveTo(x, 460);
    g.quadraticCurveTo(x + 4, 418, x + 32, 408);
    g.quadraticCurveTo(x + 60, 418, x + 64, 460);
    g.fill();
  }
  g.fillRect(0, 464, w, 48);

  const mid = w / 2;
  if (face === "nani" || face === "bua") {
    // Pleats, and the pallu crossing from hip to shoulder.
    g.strokeStyle = "rgba(0,0,0,.28)";
    g.lineWidth = 5;
    for (let i = -3; i <= 3; i++) {
      g.beginPath();
      g.moveTo(mid + i * 9, 250);
      g.lineTo(mid + i * 24, 392);
      g.stroke();
    }
    g.lineWidth = 62;
    g.strokeStyle = deep;
    g.beginPath();
    g.moveTo(mid - 210, 235);
    g.quadraticCurveTo(mid - 20, 190, mid + 130, 0);
    g.stroke();
    g.strokeStyle = zari;
    g.lineWidth = 9;
    for (const o of [-32, 32]) {
      g.beginPath();
      g.moveTo(mid - 210, 235 + o);
      g.quadraticCurveTo(mid - 20 + o * 0.5, 190 + o * 0.8, mid + 130 + o, 0);
      g.stroke();
    }
  } else {
    // Angarkha: overlapping front with a gold edge, and a sash.
    g.strokeStyle = zari;
    g.lineWidth = 14;
    g.beginPath();
    g.moveTo(mid - 40, 0);
    g.quadraticCurveTo(mid + 70, 90, mid + 40, 210);
    g.lineTo(mid + 52, 392);
    g.stroke();
    g.fillStyle = face === "dadaji" ? "#f4ead2" : "#e0701c";
    g.fillRect(0, 196, w, 48);
    g.fillStyle = zari;
    g.fillRect(0, 192, w, 6);
    g.fillRect(0, 242, w, 6);
  }
  const t = toTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

const BODY: [number, number][] = [
  [0, 0], [1.05, 0.02], [1.4, 0.16], [1.5, 0.4], [1.44, 0.8], [1.24, 1.3], [0.98, 1.75], [0.86, 2.05],
  [0.92, 2.3], [0.96, 2.52], [0.86, 2.72], [0.55, 2.86], [0.34, 2.95],
];

const HEAD_Y = 3.62;
const HEAD_R = 0.92;

/** Wound cloth: rings of a turban, each a little tilted, over a cap. */
function turban(rings: [number, number, number, number][], cap: [number, number]): THREE.BufferGeometry {
  return mergeGeometries([
    ...rings.map(([r, tube, y, tilt]) =>
      new THREE.TorusGeometry(r, tube, 12, 36).rotateX(Math.PI / 2 + 0.12).rotateZ(tilt).translate(0, y, 0)),
    new THREE.SphereGeometry(cap[0], 28, 12, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, cap[1], 0),
  ]);
}

function tube(points: [number, number, number][], r: number, segments = 20) {
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), segments, r, 8);
}

const sphere = (r: number, x = 0, y = 0, z = 0, s: [number, number, number] = [1, 1, 1]) =>
  new THREE.SphereGeometry(r, 20, 14).scale(...s).translate(x, y, z);

/** A Thanjavur-style doll: a round-bottomed body that rocks, and a head that nods on its own. */
export class Doll {
  readonly group = new THREE.Group();
  private rocker = new THREE.Group();
  private head = new THREE.Group();
  private arms: THREE.Group[] = [];
  private faceMaterial: THREE.MeshPhysicalMaterial;
  private moods: Record<Mood, THREE.Texture>;
  private mood: Mood = "calm";
  private moodUntil = 0;
  private act: { name: "cheer" | "shake" | "throw" | "dance"; start: number; length: number } | null = null;
  private now = 0;
  private phase = Math.random() * 6;
  /** Waiting for this doll's player. */
  active = false;

  constructor(readonly face: Face, color: Color) {
    this.moods = { calm: faceTexture(face, "calm"), happy: faceTexture(face, "happy"), sad: faceTexture(face, "sad") };
    this.faceMaterial = new THREE.MeshPhysicalMaterial({ map: this.moods.calm, roughness: 0.5, clearcoat: 0.35, clearcoatRoughness: 0.4 });
    const cloth = new THREE.MeshPhysicalMaterial({ map: clothTexture(face, color), roughness: 0.45, clearcoat: 0.5, clearcoatRoughness: 0.3 });
    const skin = lacquer(SKIN[face], 0.5);
    const plain = lacquer(CLOTH[color].bright);
    const add = (to: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material) => {
      const mesh = new THREE.Mesh(g, m);
      mesh.castShadow = true;
      to.add(mesh);
      return mesh;
    };

    add(this.rocker, turned(BODY, 40).rotateY(Math.PI), cloth).receiveShadow = true;
    add(this.rocker, new THREE.CylinderGeometry(0.33, 0.36, 0.4, 20).translate(0, 3, 0), skin);
    // Necklaces.
    add(this.rocker, new THREE.TorusGeometry(0.52, 0.07, 8, 32).rotateX(Math.PI / 2 + 0.35).translate(0, 2.86, 0.06), gold);
    add(this.rocker, new THREE.TorusGeometry(0.68, 0.055, 8, 32).rotateX(Math.PI / 2 + 0.62).translate(0, 2.72, 0.16), pearl);
    add(this.rocker, sphere(0.12, 0, 2.38, 0.98, [1, 1.2, 0.5]), ruby);

    for (const side of [-1, 1]) {
      const arm = new THREE.Group();
      arm.position.set(side * 0.86, 2.55, 0.05);
      add(arm, new THREE.CapsuleGeometry(0.21, 0.72, 6, 14).translate(0, -0.45, 0), plain);
      add(arm, new THREE.TorusGeometry(0.2, 0.06, 8, 20).rotateX(Math.PI / 2).translate(0, -0.92, 0), gold);
      add(arm, sphere(0.2, 0, -1.08, 0), skin);
      this.arms.push(arm);
      this.rocker.add(arm);
    }

    const { head } = this;
    head.position.y = HEAD_Y;
    add(head, new THREE.SphereGeometry(HEAD_R, 40, 28), this.faceMaterial);
    add(head, sphere(0.13, 0, -0.1, 0.93, [0.85, 1.1, 0.9]), skin);
    add(head, mergeGeometries([sphere(0.17, -0.9, -0.08, 0, [0.5, 1, 0.8]), sphere(0.17, 0.9, -0.08, 0, [0.5, 1, 0.8])]), skin);
    this[face](head, add, plain);
    this.rocker.add(head);
    this.group.add(this.rocker);
  }

  private spectacles(head: THREE.Group, add: (o: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material) => void) {
    const rim = (x: number) => new THREE.TorusGeometry(0.235, 0.028, 8, 28).rotateY(x * 0.9).translate(x, 0.02, 0.97);
    add(head, mergeGeometries([
      rim(-0.32), rim(0.32),
      tube([[-0.1, 0.06, 1.02], [0, 0.1, 1.05], [0.1, 0.06, 1.02]], 0.026, 6),
      tube([[0.55, 0.05, 0.88], [0.8, 0.05, 0.5], [0.94, 0, 0.05]], 0.024, 8),
      tube([[-0.55, 0.05, 0.88], [-0.8, 0.05, 0.5], [-0.94, 0, 0.05]], 0.024, 8),
    ]), gold);
  }

  /** Jewelled plume on the front of a turban. */
  private kalgi(head: THREE.Group, add: (o: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material) => void, y: number, plume: THREE.Material) {
    add(head, sphere(0.15, 0, y, 0.98, [1, 1.3, 0.5]), ruby);
    add(head, new THREE.TorusGeometry(0.16, 0.04, 8, 20).scale(1, 1.3, 1).translate(0, y, 1.0), gold);
    add(head, sphere(0.13, 0.0, y + 0.62, 0.86, [0.75, 3.1, 0.4]), plume);
    add(head, sphere(0.06, 0, y + 1.02, 0.82), gold);
  }

  private dadaji(head: THREE.Group, add: (o: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material) => void) {
    add(head, turban([[0.78, 0.26, 0.42, 0.1], [0.74, 0.26, 0.62, -0.12], [0.6, 0.25, 0.82, 0.08]], [0.6, 0.8]), white);
    add(head, new THREE.TorusGeometry(0.93, 0.06, 8, 36).rotateX(Math.PI / 2 + 0.14).translate(0, 0.42, 0.06), gold);
    this.kalgi(head, add, 0.55, ruby);
    // A full white beard and a moustache over it.
    add(head, mergeGeometries([
      sphere(0.6, 0, -0.72, 0.42, [1.0, 0.72, 0.72]), sphere(0.36, 0, -1.02, 0.52, [0.9, 1, 0.8]),
      sphere(0.3, -0.58, -0.45, 0.45, [0.8, 1.3, 0.9]), sphere(0.3, 0.58, -0.45, 0.45, [0.8, 1.3, 0.9]),
    ]), white);
    add(head, mergeGeometries([sphere(0.2, -0.18, -0.3, 0.9, [1.35, 0.6, 0.6]), sphere(0.2, 0.18, -0.3, 0.9, [1.35, 0.6, 0.6])]), pearl);
    this.spectacles(head, add);
  }

  private chacha(head: THREE.Group, add: (o: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material) => void) {
    const pink = lacquer("#d81e6a", 0.55);
    add(head, turban([[0.8, 0.3, 0.45, -0.16], [0.82, 0.28, 0.7, 0.14], [0.66, 0.27, 0.92, -0.08]], [0.62, 0.9]), pink);
    // The fan of starched cloth on top, and a tail down the back.
    const fan = new THREE.Shape();
    fan.moveTo(0, 0);
    for (let i = 0; i <= 12; i++) {
      const a = Math.PI * (0.22 + (0.56 * i) / 12);
      const r = i % 2 ? 0.98 : 0.86;
      fan.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    add(head, new THREE.ExtrudeGeometry(fan, { depth: 0.07, bevelEnabled: false }).translate(-0.28, 1.05, -0.05), pink);
    add(head, tube([[0.3, 0.6, -0.8], [0.55, 0, -1], [0.6, -0.7, -0.95]], 0.17), pink);
    add(head, new THREE.TorusGeometry(1.0, 0.05, 8, 36).rotateX(Math.PI / 2 + 0.12).rotateZ(0.1).translate(0, 0.56, 0.05), gold);
    this.kalgi(head, add, 0.6, white);
    // Handlebar moustache.
    for (const s of [-1, 1]) {
      add(head, tube([[0, -0.27, 0.97], [s * 0.25, -0.33, 0.95], [s * 0.52, -0.25, 0.86], [s * 0.7, -0.02, 0.72], [s * 0.62, 0.08, 0.76]], 0.085), black);
    }
    add(head, sphere(0.07, 0.92, -0.28, 0), gold);
  }

  private nani(head: THREE.Group, add: (o: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material) => void, plain: THREE.Material) {
    // White hair parted in the middle, with the sari drawn over the head.
    add(head, mergeGeometries([
      sphere(0.6, -0.36, 0.5, 0.18, [1, 0.85, 1.22]), sphere(0.6, 0.36, 0.5, 0.18, [1, 0.85, 1.22]),
      sphere(0.86, 0, 0.1, -0.2),
    ]), white);
    const veil = new THREE.SphereGeometry(1.14, 36, 24, Math.PI * 0.76, Math.PI * 1.48, 0, Math.PI * 0.74);
    const veilMaterial = (plain as THREE.MeshPhysicalMaterial).clone();
    veilMaterial.side = THREE.DoubleSide;
    add(head, veil.rotateX(-0.12).translate(0, 0.06, -0.02), veilMaterial);
    add(head, tube([[-0.72, -0.72, 0.38], [-1.0, -0.1, 0.52], [-0.78, 0.68, 0.52], [0, 1.18, 0.38], [0.78, 0.68, 0.52], [1.0, -0.1, 0.52], [0.72, -0.72, 0.38]], 0.06, 48), gold);
    add(head, mergeGeometries([sphere(0.09, 0, 0.66, 0.86, [1, 1.2, 0.6]), tube([[0, 0.7, 0.84], [0, 0.92, 0.6], [0, 1.02, 0.3]], 0.025, 8)]), gold);
    add(head, new THREE.TorusGeometry(0.13, 0.02, 8, 24).translate(-0.17, -0.2, 0.98), gold);
    this.spectacles(head, add);
  }

  private bua(head: THREE.Group, add: (o: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material) => void) {
    add(head, mergeGeometries([
      sphere(0.62, -0.38, 0.5, 0.16, [1, 0.86, 1.2]), sphere(0.62, 0.38, 0.5, 0.16, [1, 0.86, 1.2]),
      sphere(0.93, 0, 0.1, -0.2), sphere(0.48, 0, 0.95, -0.42),
    ]), black);
    // Jasmine round the bun.
    add(head, mergeGeometries(Array.from({ length: 15 }, (_, i) => {
      const a = (i / 15) * Math.PI * 2;
      return sphere(0.12, Math.cos(a) * 0.46, 0.86 + Math.sin(a) * 0.12, -0.36 + Math.sin(a) * 0.46);
    })), pearl);
    add(head, mergeGeometries([
      sphere(0.11, 0, 0.6, 0.9, [1, 1.2, 0.6]),
      tube([[0, 0.66, 0.86], [0, 0.95, 0.6], [0, 1.05, 0.2]], 0.03, 10),
      tube([[-0.86, 0.05, 0.4], [-0.6, 0.62, 0.68], [0, 0.72, 0.84], [0.6, 0.62, 0.68], [0.86, 0.05, 0.4]], 0.025, 30),
      new THREE.TorusGeometry(0.07, 0.02, 8, 18).translate(0.14, -0.14, 1.0),
    ]), gold);
    for (const s of [-1, 1]) {
      add(head, turned([[0, 0], [0.17, 0], [0.16, 0.08], [0.08, 0.2], [0.03, 0.26], [0.03, 0.4]], 16).translate(s * 0.96, -0.6, 0.06), gold);
      add(head, sphere(0.05, s * 0.96, -0.64, 0.06), pearl);
    }
  }

  // ---- Behaviour ---------------------------------------------------------------

  feel(mood: Mood, ms: number) {
    this.setFace(mood);
    this.moodUntil = this.now + ms / 1000;
  }

  private setFace(mood: Mood) {
    if (mood === this.mood) return;
    this.mood = mood;
    this.faceMaterial.map = this.moods[mood];
  }

  play(name: "cheer" | "shake" | "throw" | "dance", ms: number) {
    this.act = { name, start: this.now, length: ms / 1000 };
  }

  get busy() {
    return this.act !== null || this.mood !== "calm";
  }

  update(time: number, still: boolean) {
    this.now = time;
    if (this.mood !== "calm" && time > this.moodUntil) this.setFace("calm");
    const t = time + this.phase;
    const r = this.rocker;
    let lift = 0;
    let spin = 0;
    let rockX = still ? 0 : Math.sin(t * 1.3) * 0.018;
    let rockZ = still ? 0 : Math.sin(t * 1.7) * 0.022;
    let nod = still ? 0 : Math.sin(t * 2.1) * 0.035;
    let shake = still ? 0 : Math.sin(t * 0.8) * 0.09;
    let arms = 0.28;
    let reach = 0.25;

    if (this.active && !still) {
      rockX += 0.07 + Math.sin(time * 4) * 0.03;
      nod += 0.08;
    }
    const a = this.act;
    if (a) {
      const k = (time - a.start) / a.length;
      if (k >= 1) this.act = null;
      else {
        const fade = Math.sin(Math.PI * Math.min(1, k * 1.02));
        const beat = (time - a.start) * 11;
        if (a.name === "cheer") {
          lift = Math.abs(Math.sin(beat * 0.7)) * 0.5 * fade;
          rockZ += Math.sin(beat * 0.7) * 0.16 * fade;
          arms += 2.3 * fade;
          nod -= 0.12 * fade;
        } else if (a.name === "dance") {
          lift = Math.abs(Math.sin(beat * 0.6)) * 0.7 * fade;
          spin = Math.PI * 4 * k;
          arms += (2.1 + Math.sin(beat * 1.2) * 0.5) * fade;
          shake += Math.sin(beat) * 0.2 * fade;
        } else if (a.name === "shake") {
          shake += Math.sin(beat * 1.3) * 0.42 * fade;
          rockX -= 0.13 * fade;
          nod += 0.12 * fade;
        } else {
          // Draw back, then throw.
          const swing = k < 0.45 ? -k / 0.45 : 1 - (k - 0.45) / 0.55;
          rockX += swing * 0.24;
          reach += k < 0.45 ? 0.5 * (k / 0.45) : 1.7 * (1 - (k - 0.45) / 0.55);
        }
      }
    }
    r.position.y = lift;
    r.rotation.set(rockX, spin, rockZ);
    this.head.rotation.set(nod, shake, 0);
    this.arms.forEach((arm, i) => {
      const side = i ? 1 : -1;
      arm.rotation.set(-reach, 0, side * arms);
    });
  }

  dispose() {
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
    Object.values(this.moods).forEach((t) => t.dispose());
  }
}
