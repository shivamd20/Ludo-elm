import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { PawnSet } from "../../shared/cast";
import type { Color } from "../../shared/engine";
import { HALF } from "./layout";
import type { DieSet } from "./looks";
import { dieFace, STAIN, type Textures } from "./textures";

export const DIE = 1.4;
export const FLOOR_Y = -0.9;

export const gold = new THREE.MeshPhysicalMaterial({ color: 0xe0ac3e, metalness: 0.85, roughness: 0.28 });

export const turned = (profile: [number, number][], segments = 32) =>
  new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segments);

/** One mesh in two materials: the player's enamel first, then gold. */
function enamelled(enamel: THREE.BufferGeometry[], metal: THREE.BufferGeometry[]): THREE.BufferGeometry {
  // Mixed sources: drop indices so everything can be joined.
  const join = (parts: THREE.BufferGeometry[]) => mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)));
  return mergeGeometries([join(enamel), join(metal)], true);
}

const ball = (r: number, x: number, y: number, z: number, scale: [number, number, number] = [1, 1, 1]) =>
  new THREE.SphereGeometry(r, 20, 14).scale(...scale).translate(x, y, z);

function gumbad() {
  const base = turned([[0, 0], [0.4, 0], [0.42, 0.05], [0.42, 0.12], [0.34, 0.17], [0.3, 0.24], [0.3, 0.55], [0.33, 0.58]]);
  const dome = turned([
    [0.33, 0.62], [0.41, 0.72], [0.42, 0.82], [0.37, 0.95], [0.26, 1.08], [0.13, 1.18], [0.05, 1.27], [0, 1.3],
  ]);
  const trim = turned([[0.3, 0.55], [0.38, 0.57], [0.39, 0.62], [0.33, 0.65]]);
  const finial = turned([[0.05, 1.25], [0.09, 1.31], [0.04, 1.36], [0.06, 1.41], [0, 1.55]], 12);
  return enamelled([base, dome], [trim, finial, turned([[0.42, 0.04], [0.445, 0.08], [0.42, 0.12]])]);
}

function haathi() {
  const leg = (x: number, z: number) => new THREE.CylinderGeometry(0.105, 0.12, 0.42, 12).translate(x, 0.21, z);
  const trunk = new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.82, 0.48), new THREE.Vector3(0, 0.62, 0.62),
      new THREE.Vector3(0, 0.4, 0.62), new THREE.Vector3(0, 0.32, 0.74),
    ]), 12, 0.075, 10);
  const tusk = (x: number) => new THREE.ConeGeometry(0.035, 0.22, 8).rotateX(2.1).translate(x, 0.62, 0.6);
  return enamelled(
    [
      ball(0.36, 0, 0.62, 0, [0.95, 0.9, 1.15]), ball(0.25, 0, 0.83, 0.38),
      ball(0.2, -0.27, 0.84, 0.3, [0.9, 1.15, 0.28]), ball(0.2, 0.27, 0.84, 0.3, [0.9, 1.15, 0.28]),
      leg(-0.17, 0.2), leg(0.17, 0.2), leg(-0.17, -0.22), leg(0.17, -0.22), trunk,
      new THREE.CylinderGeometry(0.4, 0.42, 0.05, 28).translate(0, 0.025, 0),
    ],
    [
      // Saddlecloth, howdah and tusks.
      new THREE.SphereGeometry(0.38, 20, 8, 0, Math.PI * 2, 0, 1.0).scale(0.98, 0.92, 0.82).translate(0, 0.63, -0.03),
      new THREE.CylinderGeometry(0.2, 0.17, 0.14, 8).translate(0, 1.03, -0.03),
      turned([[0.22, 1.24], [0.2, 1.3], [0.1, 1.4], [0.03, 1.46], [0, 1.54]], 16).translate(0, 0, -0.03),
      ...[[-0.14, 0.11], [0.14, 0.11], [-0.14, -0.17], [0.14, -0.17]].map(([x, z]) =>
        new THREE.CylinderGeometry(0.018, 0.018, 0.2, 6).translate(x, 1.16, z)),
      tusk(-0.1), tusk(0.1), ball(0.05, 0, 0.98, 0.56),
    ],
  );
}

function mukut() {
  const body = turned([
    [0, 0], [0.38, 0], [0.42, 0.04], [0.42, 0.11], [0.35, 0.17], [0.27, 0.3], [0.2, 0.5], [0.19, 0.62],
    [0.27, 0.7], [0.29, 0.76], [0.25, 0.82],
  ]);
  const crown = turned([[0.22, 0.8], [0.27, 0.84], [0.27, 0.92], [0.33, 1.06], [0.27, 1.05], [0.2, 0.92]]);
  const points = Array.from({ length: 7 }, (_, i) => {
    const a = (i / 7) * Math.PI * 2;
    return [
      new THREE.ConeGeometry(0.07, 0.2, 8).translate(Math.sin(a) * 0.3, 1.13, Math.cos(a) * 0.3),
      ball(0.045, Math.sin(a) * 0.3, 1.25, Math.cos(a) * 0.3),
    ];
  }).flat();
  return enamelled([body, ball(0.2, 0, 1.02, 0, [1, 1.15, 1])], [crown, ...points, ball(0.065, 0, 1.3, 0), turned([[0.42, 0.03], [0.445, 0.07], [0.42, 0.11]])]);
}

const pawnGeometries = new Map<PawnSet, THREE.BufferGeometry>();
export function pawnMesh(color: Color, set: PawnSet): THREE.Mesh {
  let g = pawnGeometries.get(set);
  if (!g) {
    g = { classic: classicPawn, gumbad, haathi, mukut }[set]();
    pawnGeometries.set(set, g);
  }
  const mesh = new THREE.Mesh(g, set === "classic" ? pawnMaterial(color) : [pawnMaterial(color), gold]);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

function classicPawn(): THREE.BufferGeometry {
  // Half profile of a turned pawn: [radius, height].
  const profile: [number, number][] = [
    [0, 0], [0.33, 0], [0.365, 0.03], [0.365, 0.09], [0.33, 0.13], [0.3, 0.15], [0.305, 0.18],
    [0.27, 0.23], [0.2, 0.33], [0.145, 0.47], [0.122, 0.6], [0.125, 0.65], [0.2, 0.68], [0.215, 0.7],
    [0.2, 0.725], [0.135, 0.745],
  ];
  const head = 0.222;
  const centre = 0.92;
  for (let i = 1; i <= 14; i++) {
    const a = -0.92 + (i / 14) * (Math.PI / 2 + 0.92);
    profile.push([Math.max(0, Math.cos(a) * head), centre + Math.sin(a) * head]);
  }
  return new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r * 1.16, y * 1.2)), 40);
}

const pawnMaterials = new Map<Color, THREE.Material>();
function pawnMaterial(color: Color): THREE.Material {
  let m = pawnMaterials.get(color);
  if (!m) {
    m = new THREE.MeshPhysicalMaterial({
      color: STAIN[color],
      roughness: 0.38,
      clearcoat: 1,
      clearcoatRoughness: 0.08,
    });
    pawnMaterials.set(color, m);
  }
  return m;
}

/** Quaternion that turns each value face up. */
export const FACE_UP: Record<number, THREE.Quaternion> = (() => {
  const q = (x: number, z: number) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, 0, z));
  const h = Math.PI / 2;
  // Box sides in material order hold 3, 4, 1, 6, 2, 5 on +x, -x, +y, -y, +z, -z.
  return { 1: q(0, 0), 6: q(Math.PI, 0), 2: q(-h, 0), 5: q(h, 0), 3: q(0, h), 4: q(0, -h) };
})();

export function dieMaterials(set: DieSet): THREE.Material[] {
  return [3, 4, 1, 6, 2, 5].map((value) => {
    const { map, bump } = dieFace(value, set);
    return new THREE.MeshPhysicalMaterial({
      map,
      bumpMap: bump,
      bumpScale: 3,
      roughness: 0.3,
      clearcoat: 0.7,
      clearcoatRoughness: 0.15,
    });
  });
}

export const makeDie = () => new THREE.Mesh<THREE.BufferGeometry, THREE.Material[]>(new RoundedBoxGeometry(DIE, DIE, DIE, 5, 0.2), []);

export function makeBoard(t: Textures): THREE.Group {
  const group = new THREE.Group();

  const top = new THREE.Mesh(
    new THREE.PlaneGeometry(HALF * 2, HALF * 2),
    new THREE.MeshPhysicalMaterial({
      color: 0xd2ccc2,
      map: t.board,
      bumpMap: t.boardBump,
      bumpScale: 1.6,
      roughness: 0.62,
      envMapIntensity: 0.55,
      specularIntensity: 0.5,
    }),
  );
  top.rotation.x = -Math.PI / 2;
  top.receiveShadow = true;
  group.add(top);

  // Raised rosewood frame with a rounded outer edge.
  const outer = 8.35;
  const radius = 0.7;
  const shape = new THREE.Shape();
  shape.moveTo(-outer + radius, -outer);
  shape.lineTo(outer - radius, -outer);
  shape.quadraticCurveTo(outer, -outer, outer, -outer + radius);
  shape.lineTo(outer, outer - radius);
  shape.quadraticCurveTo(outer, outer, outer - radius, outer);
  shape.lineTo(-outer + radius, outer);
  shape.quadraticCurveTo(-outer, outer, -outer, outer - radius);
  shape.lineTo(-outer, -outer + radius);
  shape.quadraticCurveTo(-outer, -outer, -outer + radius, -outer);
  const hole = new THREE.Path();
  hole.moveTo(-HALF, -HALF);
  hole.lineTo(-HALF, HALF);
  hole.lineTo(HALF, HALF);
  hole.lineTo(HALF, -HALF);
  hole.closePath();
  shape.holes.push(hole);
  const bevel = 0.07;
  const frameGeometry = new THREE.ExtrudeGeometry(shape, {
    depth: 0.16 - FLOOR_Y - bevel * 2,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelOffset: -bevel,
    bevelSegments: 4,
    curveSegments: 12,
  });
  frameGeometry.rotateX(-Math.PI / 2);
  frameGeometry.translate(0, FLOOR_Y + bevel, 0);
  const frameTexture = t.frame.clone();
  frameTexture.repeat.set(1 / 9, 1 / 9);
  const frame = new THREE.Mesh(
    frameGeometry,
    new THREE.MeshPhysicalMaterial({ map: frameTexture, roughness: 0.5, clearcoat: 0.35, clearcoatRoughness: 0.35, envMapIntensity: 0.6 }),
  );
  frame.castShadow = frame.receiveShadow = true;
  group.add(frame);

  // Brass beading along both edges of the frame, and studs at the corners.
  const rail = (half: number, y: number, r: number) => {
    const bar = () => new THREE.CylinderGeometry(r, r, half * 2, 10).rotateZ(Math.PI / 2);
    return [0, 1, 2, 3].map((i) => bar().translate(0, y, half).rotateY((i * Math.PI) / 2));
  };
  const studs = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, z]) =>
    turned([[0.32, 0], [0.3, 0.07], [0.16, 0.14], [0, 0.17]], 20).translate(x * 7.93, 0.15, z * 7.93));
  const trim = new THREE.Mesh(mergeGeometries([...rail(HALF + 0.03, 0.17, 0.05), ...studs]), gold);
  trim.castShadow = trim.receiveShadow = true;
  group.add(trim);
  return group;
}
