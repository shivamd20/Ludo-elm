import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { Color } from "../../shared/engine";
import { HALF } from "./layout";
import { dieFace, STAIN, type Textures } from "./textures";

export const DIE = 1.02;
export const TABLE_Y = -0.62;

export function pawnGeometry(): THREE.BufferGeometry {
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
export function pawnMaterial(color: Color): THREE.Material {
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

export function makeDie(): THREE.Mesh {
  const materials = [3, 4, 1, 6, 2, 5].map((value) => {
    const { map, bump } = dieFace(value);
    return new THREE.MeshPhysicalMaterial({
      map,
      bumpMap: bump,
      bumpScale: 3,
      roughness: 0.3,
      clearcoat: 0.7,
      clearcoatRoughness: 0.15,
    });
  });
  return new THREE.Mesh(new RoundedBoxGeometry(DIE, DIE, DIE, 5, 0.15), materials);
}

export function makeBoard(t: Textures): THREE.Group {
  const group = new THREE.Group();

  const top = new THREE.Mesh(
    new THREE.PlaneGeometry(HALF * 2, HALF * 2),
    new THREE.MeshPhysicalMaterial({
      map: t.board,
      bumpMap: t.boardBump,
      bumpScale: 2.5,
      roughness: 0.5,
      clearcoat: 0.45,
      clearcoatRoughness: 0.28,
    }),
  );
  top.rotation.x = -Math.PI / 2;
  top.receiveShadow = true;
  group.add(top);

  // Raised walnut frame with a rounded outer edge.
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
    depth: 0.16 - TABLE_Y - bevel * 2,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelOffset: -bevel,
    bevelSegments: 4,
    curveSegments: 12,
  });
  frameGeometry.rotateX(-Math.PI / 2);
  frameGeometry.translate(0, TABLE_Y + bevel, 0);
  const frameTexture = t.frame.clone();
  frameTexture.repeat.set(1 / 9, 1 / 9);
  const frame = new THREE.Mesh(
    frameGeometry,
    new THREE.MeshPhysicalMaterial({ map: frameTexture, roughness: 0.42, clearcoat: 0.7, clearcoatRoughness: 0.2 }),
  );
  frame.castShadow = frame.receiveShadow = true;
  group.add(frame);

  const tableTexture = t.table.clone();
  tableTexture.repeat.set(9, 9);
  const table = new THREE.Mesh(
    new THREE.CircleGeometry(75, 48),
    new THREE.MeshStandardMaterial({ map: tableTexture, roughness: 0.7 }),
  );
  table.rotation.x = -Math.PI / 2;
  table.position.y = TABLE_Y;
  table.receiveShadow = true;
  group.add(table);
  return group;
}
