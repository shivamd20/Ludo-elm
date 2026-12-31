import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { HALLS, type HallName } from "./looks";
import { FLOOR_Y, gold, turned } from "./pieces";
import type { Textures } from "./textures";

/** Only the far half of the hall is built: the camera stands where the near half would be. */
const SIDES = 6;
const STEP = Math.PI / 6;
const FIRST = Math.PI / 2;
const RADIUS = 27;
const HEIGHT = 15;

/** Soft round glow used for flames and sparks. */
export const glowTexture = (() => {
  let t: THREE.Texture | null = null;
  return () => {
    if (t) return t;
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const ctx = c.getContext("2d")!;
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.25, "rgba(255,220,150,.75)");
    g.addColorStop(1, "rgba(255,140,40,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    return (t = new THREE.CanvasTexture(c));
  };
})();

function pillar(): THREE.BufferGeometry {
  return turned([
    [1.5, 0], [1.5, 0.7], [1.25, 0.9], [1.35, 1.3], [1.05, 1.7], [0.8, 2.1], [0.95, 2.4], [0.72, 2.7],
    [0.66, HEIGHT - 5], [0.85, HEIGHT - 4.7], [0.7, HEIGHT - 4.4], [0.95, HEIGHT - 3.9], [1.35, HEIGHT - 3.4], [1.35, HEIGHT - 3],
  ], 16);
}

/** A cusped arch filling one side of the hall. */
function arch(width: number): THREE.BufferGeometry {
  const w = width / 2 + 0.2;
  const spring = HEIGHT - 3.4;
  const top = HEIGHT + 3.4;
  const shape = new THREE.Shape();
  shape.moveTo(-w, spring);
  const cusps = 7;
  const inner = w - 1.0;
  const rise = 4.4;
  const on = (t: number): [number, number] => {
    const a = Math.PI * (1 - t);
    // Pointed at the crown.
    return [Math.cos(a) * inner, spring + Math.sin(a) * rise * (0.82 + 0.18 * (1 - Math.abs(2 * t - 1)))];
  };
  shape.lineTo(...on(0));
  for (let i = 0; i < cusps; i++) {
    const [x1, y1] = on(i / cusps);
    const [x2, y2] = on((i + 1) / cusps);
    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2;
    const n = new THREE.Vector2(-(y2 - y1), x2 - x1).normalize().multiplyScalar(0.95);
    shape.quadraticCurveTo(mx + n.x, my + n.y, x2, y2);
  }
  shape.lineTo(w, spring);
  shape.lineTo(w, top);
  shape.lineTo(-w, top);
  shape.closePath();
  return new THREE.ExtrudeGeometry(shape, { depth: 0.9, bevelEnabled: false, curveSegments: 8 }).translate(0, 0, -0.45);
}

function diya(): THREE.BufferGeometry {
  return turned([[0, 0], [0.22, 0], [0.42, 0.16], [0.46, 0.26], [0.38, 0.24], [0.2, 0.14], [0, 0.12]], 14);
}

/** The dice hall round the board: carpet, pillars, arches, garlands and lamps. */
export class Hall {
  readonly group = new THREE.Group();
  private stone = new THREE.MeshStandardMaterial({ roughness: 0.75 });
  private floor: THREE.MeshStandardMaterial;
  private dusk: THREE.MeshBasicMaterial;
  private sky: THREE.ShaderMaterial;
  private blooms: THREE.InstancedMesh;
  private flames: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private name: HallName | null = null;
  private flareLevel = 0;

  constructor(textures: Textures, private scene: THREE.Scene, private key: THREE.DirectionalLight) {
    const { group } = this;

    const floorMap = textures.floor.clone();
    floorMap.repeat.set(26, 26);
    this.floor = new THREE.MeshStandardMaterial({ map: floorMap, roughness: 0.55 });
    const floor = new THREE.Mesh(new THREE.CircleGeometry(80, 48).rotateX(-Math.PI / 2), this.floor);
    floor.position.y = FLOOR_Y - 0.04;
    floor.receiveShadow = true;
    const rug = new THREE.Mesh(
      new THREE.PlaneGeometry(33, 33).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ map: textures.rug, roughness: 0.95 }),
    );
    rug.position.y = FLOOR_Y;
    rug.receiveShadow = true;
    // Lamplight pools on the board and falls away towards the walls.
    const dusk = document.createElement("canvas");
    dusk.width = dusk.height = 512;
    const pen = dusk.getContext("2d")!;
    const fade = pen.createRadialGradient(256, 256, 0, 256, 256, 256);
    fade.addColorStop(0, "rgba(0,0,0,0)");
    fade.addColorStop(0.13, "rgba(0,0,0,.12)");
    fade.addColorStop(0.28, "rgba(0,0,0,.72)");
    fade.addColorStop(0.55, "rgba(0,0,0,.94)");
    pen.fillStyle = fade;
    pen.fillRect(0, 0, 512, 512);
    this.dusk = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(dusk), transparent: true, depthWrite: false });
    const shade = new THREE.Mesh(new THREE.CircleGeometry(80, 48).rotateX(-Math.PI / 2), this.dusk);
    shade.position.y = FLOOR_Y + 0.02;
    group.add(floor, rug, shade);

    const side = 2 * RADIUS * Math.sin(STEP / 2);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const one = new THREE.Vector3(1, 1, 1);
    const around = (angle: number, r: number, y: number) => new THREE.Vector3(Math.sin(angle) * r, y, Math.cos(angle) * r);
    const pillars = new THREE.InstancedMesh(pillar(), this.stone, SIDES + 1);
    const arches = new THREE.InstancedMesh(arch(side), this.stone, SIDES);
    const rings = new THREE.InstancedMesh(
      mergeGeometries([2.4, HEIGHT - 4.7].map((y) => new THREE.TorusGeometry(0.95, 0.09, 8, 24).rotateX(Math.PI / 2).translate(0, y, 0))),
      gold,
      SIDES + 1,
    );
    for (let i = 0; i <= SIDES; i++) {
      pillars.setMatrixAt(i, m.compose(around(FIRST + i * STEP, RADIUS, FLOOR_Y), q.identity(), one));
      rings.setMatrixAt(i, m);
      if (i === SIDES) break;
      const a = FIRST + (i + 0.5) * STEP;
      arches.setMatrixAt(i, m.compose(around(a, RADIUS * Math.cos(STEP / 2), FLOOR_Y), q.setFromAxisAngle(up, a), one));
    }
    group.add(pillars, arches, rings);

    // Marigold strings hanging between the pillars, with a tassel at each one.
    const strand = 34;
    const drop = 7;
    const perSide = strand + drop;
    this.blooms = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(0.27, 0),
      new THREE.MeshStandardMaterial({ roughness: 0.8, flatShading: true }),
      SIDES * perSide,
    );
    for (let i = 0; i < SIDES; i++) {
      const a = around(FIRST + i * STEP, RADIUS - 1.5, HEIGHT - 4.2);
      const b = around(FIRST + (i + 1) * STEP, RADIUS - 1.5, HEIGHT - 4.2);
      for (let j = 0; j < perSide; j++) {
        const p = a.clone();
        if (j < strand) {
          const t = j / strand;
          p.lerp(b, t).y -= 4 * 2.6 * t * (1 - t);
        } else p.y -= (j - strand) * 0.5;
        q.setFromEuler(new THREE.Euler(j * 1.7, j * 2.3, 0));
        this.blooms.setMatrixAt(i * perSide + j, m.compose(p, q, one));
      }
    }
    group.add(this.blooms);

    // Lamps along the carpet and on chains overhead.
    const flames: number[] = [];
    const sizes: number[] = [];
    const spots: THREE.Vector3[] = [];
    for (let i = 0; i < 4; i++) {
      for (const t of [-14, -7, 0, 7, 14]) {
        spots.push(new THREE.Vector3(t, FLOOR_Y, 17.8).applyAxisAngle(up, (i * Math.PI) / 2));
      }
    }
    const diyas = new THREE.InstancedMesh(diya(), new THREE.MeshStandardMaterial({ color: 0x5e2614, roughness: 0.9 }), spots.length);
    spots.forEach((p, i) => {
      diyas.setMatrixAt(i, m.compose(p, q.identity(), one.setScalar(1.25)));
      flames.push(p.x, p.y + 0.75, p.z);
      sizes.push(3.4);
    });
    one.setScalar(1);
    diyas.castShadow = false;
    group.add(diyas);

    const lampShape = mergeGeometries([
      turned([[0, 0], [0.7, 0.25], [0.95, 0.75], [0.75, 0.8], [0.3, 1.1], [0.06, 1.3], [0.06, 12]], 14),
    ]);
    const hanging = new THREE.InstancedMesh(lampShape, gold, 4);
    for (let i = 0; i < 4; i++) {
      const p = around(FIRST + ((i + 0.5) * Math.PI) / 4, 19, 7.6);
      hanging.setMatrixAt(i, m.compose(p, q.identity(), one));
      flames.push(p.x, p.y + 1.1, p.z);
      sizes.push(7);
    }
    group.add(hanging);

    const points = new THREE.BufferGeometry();
    points.setAttribute("position", new THREE.Float32BufferAttribute(flames, 3));
    points.setAttribute("size", new THREE.Float32BufferAttribute(sizes, 1));
    this.flames = new THREE.Points(
      points,
      new THREE.ShaderMaterial({
        uniforms: { map: { value: glowTexture() }, time: { value: 0 }, power: { value: 1 }, height: { value: 800 } },
        vertexShader: `
          attribute float size; uniform float time; uniform float height; uniform float power; varying float glow;
          void main() {
            vec4 p = modelViewMatrix * vec4(position, 1.);
            glow = .8 + .2 * sin(time * 9. + position.x * 3.) * sin(time * 5.3 + position.z * 2.);
            gl_PointSize = size * glow * (.75 + .25 * min(power, 2.)) * height * projectionMatrix[1][1] * .5 / -p.z;
            gl_Position = projectionMatrix * p;
            // Drawn a little nearer than it is, so the floor does not cut the glow in half.
            vec4 q = projectionMatrix * (p + vec4(0., 0., 3., 0.));
            gl_Position.z = q.z / q.w * gl_Position.w;
          }`,
        fragmentShader: `
          uniform sampler2D map; uniform float power; varying float glow;
          void main() { gl_FragColor = vec4(1., .72, .34, 1.) * texture2D(map, gl_PointCoord).a * glow * min(power, 1.7); }`,
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
      }),
    );
    group.add(this.flames);

    this.sky = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: { top: { value: new THREE.Color() }, bottom: { value: new THREE.Color() }, stars: { value: 0 }, haze: { value: new THREE.Color() } },
      vertexShader: "varying vec3 d; void main() { d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
      fragmentShader: `
        uniform vec3 top; uniform vec3 bottom; uniform vec3 haze; uniform float stars; varying vec3 d;
        float hash(vec3 p) { return fract(sin(dot(p, vec3(12.9, 78.2, 37.7))) * 43758.5); }
        void main() {
          vec3 n = normalize(d);
          vec3 c = mix(haze, mix(bottom, top, smoothstep(.04, .4, n.y)), smoothstep(-.02, .06, n.y));
          vec3 cell = floor(n * 90.);
          float s = step(.9965, hash(cell)) * smoothstep(.5, .1, length(fract(n * 90.) - .5));
          float moon = smoothstep(.99965, .9997, dot(n, normalize(vec3(-.075, .062, -1.))));
          gl_FragColor = vec4(c + stars * (s + moon * vec3(1., .97, .86)), 1.);
          #include <colorspace_fragment>
        }`,
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(110, 32, 16), this.sky);
    group.add(sky);
    this.set("diya");
  }

  set(name: HallName) {
    if (name === this.name) return;
    this.name = name;
    const look = HALLS[name];
    this.stone.color.set(look.stone);
    this.floor.color.set(look.floor);
    this.sky.uniforms.top.value.set(look.sky[0]);
    this.sky.uniforms.bottom.value.set(look.sky[1]);
    this.sky.uniforms.haze.value.set(look.fog);
    this.sky.uniforms.stars.value = name === "basant" ? 0 : 1;
    (this.scene.fog as THREE.Fog).color.set(look.fog);
    this.scene.environmentIntensity = look.ambient;
    this.key.color.set(look.key);
    this.key.intensity = look.keyPower;
    this.dusk.opacity = look.dusk;
    this.dusk.color.set(look.fog).multiplyScalar(0.25);
    const c = new THREE.Color();
    for (let i = 0; i < this.blooms.count; i++) this.blooms.setColorAt(i, c.set(look.garland[i % 5 < 3 ? 0 : 1]));
    this.blooms.instanceColor!.needsUpdate = true;
  }

  /** Every lamp leaps up, for a win or a capture. */
  flare(amount: number) {
    this.flareLevel = Math.max(this.flareLevel, amount);
  }

  update(time: number, dt: number, height: number) {
    this.flareLevel = Math.max(0, this.flareLevel - dt * 0.8);
    const u = this.flames.material.uniforms;
    u.time.value = time;
    u.height.value = height;
    u.power.value = HALLS[this.name!].lamps + this.flareLevel;
  }
}
