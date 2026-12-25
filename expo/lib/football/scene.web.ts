// Web 3D scene of the match (three.js WebGLRenderer). Everything here is decorative + camera:
// the simulation lives in ./engine, and this file turns a MatchState into pixels every frame.
//
// World units are metres. x = pitch length (+x is the goal the red team attacks), z = width, y = up.

import * as THREE from "three";

import { attackDir, clamp, passOptions, PITCH, type MatchState, type PathPoint, type Player } from "./engine";
import { HAIR_TONES, KIT_PRESETS, SKIN_TONES, type SceneLook, type SceneOptions } from "./look";

export type AimPreview = {
  points: PathPoint[];
  targetId: number | null;
  shot: boolean;
  power: number;
  /** Where the finger points on the pitch: the camera leans that way so the target stays in view. */
  focus?: { x: number; z: number };
};

export type MatchScene = {
  resize: (width: number, height: number) => void;
  screenToWorld: (clientX: number, clientY: number) => { x: number; z: number } | null;
  render: (s: MatchState, preview: AimPreview | null, dt: number, elapsed: number) => void;
  dispose: () => void;
};

export type { SceneLook, SceneOptions };

const HOME_KIT = { shirt: 0xe11d2e, shorts: 0xffffff, socks: 0xe11d2e, boot: 0x141414 };
const AWAY_KIT = { shirt: 0x1f4fd8, shorts: 0xf4f4f4, socks: 0x1f4fd8, boot: 0x141414 };
const GK_KITS = [
  { shirt: 0xffd400, shorts: 0x1b1b1b, socks: 0xffd400, boot: 0x141414 },
  { shirt: 0x18c97a, shorts: 0x1b1b1b, socks: 0x18c97a, boot: 0x141414 },
];
const SKINS = SKIN_TONES;
const HAIRS = HAIR_TONES;
// Muted, mixed clothing instead of confetti: a real crowd reads as a textured mass of dark tones
// with a few club colours showing through.
const CROWD_COLORS = [
  0x2a3340, 0x39424f, 0x1f2833, 0x4b5563, 0x6b7280, 0x8b93a1, 0xa8b0bd, 0x9f2f3a, 0x2c4a86, 0x3f6b4a,
  0xd8d2c4, 0x22282f, 0x475569, 0x7c2d38, 0x1e3a5f,
];
const AD_COLORS = [0x9f1f2e, 0xb98a12, 0x1b3f7a, 0xd7dbe0, 0x145c34, 0x121c2b, 0xb24a1c, 0x1f7f96];

export function createMatchScene(
  canvas: HTMLCanvasElement,
  look: SceneLook = { skin: 0, hair: 0, kit: 0 },
  options: SceneOptions = { guides: true, zoom: 1 },
): MatchScene | null {
  const KITS = [KIT_PRESETS[clamp(Math.round(look.kit), 0, KIT_PRESETS.length - 1)] ?? HOME_KIT, AWAY_KIT];
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: "high-performance" });
  } catch {
    return null;
  }
  renderer.setPixelRatio(Math.min(2, (typeof window !== "undefined" && window.devicePixelRatio) || 1));
  // Filmic tone mapping + sRGB output: the flat, washed-out colours were the main reason the
  // pitch looked cheap. This gives the grass, kits and stands real depth.
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(48, 16 / 9, 0.5, 600);
  camera.position.set(-32, 25, 0);
  camera.lookAt(16, 1, 0);

  // -------------------------------------------------------------------------------------------
  // Materials

  const matCache = new Map<string, THREE.MeshStandardMaterial>();
  const mat = (color: number, rough = 0.78, metal = 0): THREE.MeshStandardMaterial => {
    const key = `${color}:${rough}:${metal}`;
    let m = matCache.get(key);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
      matCache.set(key, m);
    }
    return m;
  };

  // -------------------------------------------------------------------------------------------
  // Sky, lights, horizon

  const sky = (() => {
    const c = document.createElement("canvas");
    c.width = 8;
    c.height = 256;
    const g = c.getContext("2d")!;
    const grad = g.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, "#2f7fd6");
    grad.addColorStop(0.42, "#7bb9ee");
    grad.addColorStop(0.72, "#cfe9fb");
    grad.addColorStop(1, "#f2fbff");
    g.fillStyle = grad;
    g.fillRect(0, 0, 8, 256);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  scene.background = sky;
  scene.fog = new THREE.Fog(0xcfe6f7, 170, 330);

  scene.add(new THREE.HemisphereLight(0xd6ecff, 0x3e7a3c, 1.35));
  const sun = new THREE.DirectionalLight(0xfff3dc, 2.5);
  sun.position.set(45, 80, 40);
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0xbcd8ff, 0.7);
  fill.position.set(-50, 40, -35);
  scene.add(fill);

  const add = (mesh: THREE.Object3D) => {
    scene.add(mesh);
    return mesh;
  };
  const box = (w: number, h: number, d: number, material: THREE.Material, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    m.position.set(x, y, z);
    return add(m);
  };
  const flat = (geo: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(geo, material);
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, y, z);
    return add(m);
  };

  // -------------------------------------------------------------------------------------------
  // Ground + pitch

  // Stadium apron
  flat(new THREE.PlaneGeometry(260, 210), mat(0x24506b, 0.95), 0, -0.08, 0);

  // Grass with mowing stripes running across the pitch width
  const grassTex = (() => {
    const c = document.createElement("canvas");
    const S = 2048;
    const SH = 1024;
    c.width = S;
    c.height = SH;
    const g = c.getContext("2d")!;
    // Mown stripes across the pitch, each one shaded softly from edge to edge like real turf.
    const bands = 18;
    const bw = S / bands;
    for (let i = 0; i < bands; i += 1) {
      const grad = g.createLinearGradient(i * bw, 0, (i + 1) * bw, 0);
      if (i % 2 === 0) {
        grad.addColorStop(0, "#2f8236");
        grad.addColorStop(0.5, "#3a9440");
        grad.addColorStop(1, "#2f8236");
      } else {
        grad.addColorStop(0, "#24692b");
        grad.addColorStop(0.5, "#2c7733");
        grad.addColorStop(1, "#24692b");
      }
      g.fillStyle = grad;
      g.fillRect(i * bw, 0, bw + 1, SH);
    }
    // Lengthwise mower passes laid over the stripes (the faint checkerboard of a stadium pitch).
    const rowsN = 12;
    for (let j = 0; j < rowsN; j += 2) {
      g.fillStyle = "rgba(255,255,220,0.045)";
      g.fillRect(0, (j * SH) / rowsN, S, SH / rowsN);
    }
    // Grass blades: many short strokes in slightly different greens.
    const blades = ["rgba(20,70,25,0.16)", "rgba(190,235,140,0.10)", "rgba(10,50,18,0.12)", "rgba(120,200,90,0.10)"];
    for (let i = 0; i < 90000; i += 1) {
      g.fillStyle = blades[i & 3];
      g.fillRect(Math.random() * S, Math.random() * SH, 1 + (i & 1), 2 + ((i >> 1) & 3));
    }
    // Wear: goal mouths and the centre spot are a little drier.
    const wear = (x: number, y: number, r: number, a: number) => {
      const w = g.createRadialGradient(x, y, 0, x, y, r);
      w.addColorStop(0, `rgba(150,140,70,${a})`);
      w.addColorStop(1, "rgba(150,140,70,0)");
      g.fillStyle = w;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    };
    wear(S * 0.035, SH / 2, 95, 0.3);
    wear(S * 0.965, SH / 2, 95, 0.3);
    wear(S / 2, SH / 2, 70, 0.14);
    // Soft darkening toward the touchlines gives the surface depth.
    const vg = g.createLinearGradient(0, 0, 0, SH);
    vg.addColorStop(0, "rgba(0,30,10,0.16)");
    vg.addColorStop(0.18, "rgba(0,30,10,0)");
    vg.addColorStop(0.82, "rgba(0,30,10,0)");
    vg.addColorStop(1, "rgba(0,30,10,0.16)");
    g.fillStyle = vg;
    g.fillRect(0, 0, S, SH);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return t;
  })();
  const grassMat = new THREE.MeshStandardMaterial({ map: grassTex, roughness: 0.92, metalness: 0 });
  flat(new THREE.PlaneGeometry(PITCH.halfL * 2, PITCH.halfW * 2), grassMat, 0, 0, 0);
  // Slightly darker run-off strip around the grass
  flat(new THREE.PlaneGeometry(PITCH.halfL * 2 + 7, PITCH.halfW * 2 + 6), mat(0x2f7d3c, 0.95), 0, -0.02, 0);

  // White line markings (thin boxes / rings just above the grass)
  const flags: { mesh: THREE.Mesh; phase: number }[] = [];
  const lineMat = new THREE.MeshBasicMaterial({ color: 0xf6fff7 });
  const line = (w: number, d: number, x: number, z: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.03, d), lineMat);
    m.position.set(x, 0.018, z);
    m.renderOrder = 1;
    return add(m);
  };
  const LW = 0.14;
  const L = PITCH.halfL;
  const W = PITCH.halfW;
  // perimeter
  line(L * 2 + LW, LW, 0, W);
  line(L * 2 + LW, LW, 0, -W);
  line(LW, W * 2, L, 0);
  line(LW, W * 2, -L, 0);
  // halfway line + centre circle + spot
  line(LW, W * 2, 0, 0);
  flat(new THREE.RingGeometry(PITCH.circleR - LW, PITCH.circleR, 72), lineMat, 0, 0.02, 0);
  flat(new THREE.CircleGeometry(0.26, 20), lineMat, 0, 0.021, 0);
  // boxes + penalty spots + arcs + corner arcs
  for (const side of [1, -1] as const) {
    const gx = side * L;
    // penalty area
    line(LW, PITCH.penHalfW * 2, gx - side * PITCH.penDepth, 0);
    line(PITCH.penDepth, LW, gx - side * (PITCH.penDepth / 2), PITCH.penHalfW);
    line(PITCH.penDepth, LW, gx - side * (PITCH.penDepth / 2), -PITCH.penHalfW);
    // six-yard box
    line(LW, PITCH.sixHalfW * 2, gx - side * PITCH.sixDepth, 0);
    line(PITCH.sixDepth, LW, gx - side * (PITCH.sixDepth / 2), PITCH.sixHalfW);
    line(PITCH.sixDepth, LW, gx - side * (PITCH.sixDepth / 2), -PITCH.sixHalfW);
    // penalty spot
    flat(new THREE.CircleGeometry(0.24, 20), lineMat, gx - side * PITCH.penSpot, 0.021, 0);
    // penalty arc (the part outside the box)
    const arc = new THREE.RingGeometry(PITCH.circleR - LW, PITCH.circleR, 36, 1, 0, Math.PI * 0.74);
    const arcMesh = new THREE.Mesh(arc, lineMat);
    arcMesh.rotation.x = -Math.PI / 2;
    arcMesh.rotation.z = side === 1 ? Math.PI / 2 + (Math.PI - Math.PI * 0.74) / 2 : 0;
    arcMesh.position.set(gx - side * PITCH.penSpot, 0.02, 0);
    add(arcMesh);
    // corner arcs
    for (const zs of [1, -1] as const) {
      const q = new THREE.RingGeometry(0.95, 0.95 - LW, 14, 1, 0, Math.PI / 2);
      const qm = new THREE.Mesh(q, lineMat);
      qm.rotation.x = -Math.PI / 2;
      qm.rotation.z = Math.atan2(-zs, -side) + Math.PI / 2;
      qm.position.set(side * (L - 0.02), 0.022, zs * (W - 0.02));
      add(qm);

      // corner flag
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.7, 8), mat(0xf5b400, 0.5));
      pole.position.set(side * (L + 0.5), 0.85, zs * (W + 0.5));
      add(pole);
      const cloth = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 0.5, 6, 1), new THREE.MeshBasicMaterial({ color: 0xf5b400, side: THREE.DoubleSide }));
      cloth.geometry.translate(0.42, 0, 0);
      cloth.position.set(side * (L + 0.5), 1.45, zs * (W + 0.5));
      add(cloth);
      flags.push({ mesh: cloth, phase: Math.random() * 6 });
    }
  }

  // -------------------------------------------------------------------------------------------
  // LED advertising boards around the pitch

  const boardZ = W + 2.1;
  for (let i = 0; i < 13; i += 1) {
    const cx = -L - 2 + (i * (L * 2 + 4)) / 12;
    for (const zs of [1, -1] as const) {
      box(8.2, 1.05, 0.28, mat(AD_COLORS[(i + (zs > 0 ? 0 : 3)) % AD_COLORS.length], 0.45), cx, 0.55, zs * boardZ);
    }
  }
  for (let i = 0; i < 7; i += 1) {
    const cz = -W + 5 + (i * (W * 2 - 10)) / 6;
    for (const side of [1, -1] as const) {
      box(0.28, 1.05, 8.2, mat(AD_COLORS[(i + (side > 0 ? 2 : 5)) % AD_COLORS.length], 0.45), side * (L + 2.6), 0.55, cz);
    }
  }

  // -------------------------------------------------------------------------------------------
  // Stands + crowd

  const stands = new THREE.Group();
  const seatDepth = 0.74;
  const rowRise = 0.56;
  const rows = 14;
  // Dark slate stands: the pitch is the only saturated thing in frame.
  const concreteA = mat(0x1b2430, 0.94);
  const concreteB = mat(0x161e28, 0.94);
  const crowdPos: { x: number; y: number; z: number; rot: number }[] = [];

  const buildStand = (axis: "x" | "z", sign: 1 | -1, length: number, start: number, edge: number) => {
    for (let r = 0; r < rows; r += 1) {
      const h = (r + 1) * rowRise;
      const off = edge + r * seatDepth;
      const stepMat = r % 2 === 0 ? concreteA : concreteB;
      if (axis === "x") {
        const m = new THREE.Mesh(new THREE.BoxGeometry(length, h, seatDepth + 0.02), stepMat);
        m.position.set(0, h / 2, sign * off);
        stands.add(m);
      } else {
        const m = new THREE.Mesh(new THREE.BoxGeometry(seatDepth + 0.02, h, length), stepMat);
        m.position.set(sign * off, h / 2, 0);
        stands.add(m);
      }
      const top = h;
      const along = length - 1.0;
      const count = Math.floor(along / 0.62);
      const step = along / count;
      for (let c = 0; c <= count; c += 1) {
        if (Math.random() < 0.16) continue; // empty seats
        const t = start - along / 2 + c * step + (Math.random() - 0.5) * 0.16;
        const jog = (Math.random() - 0.5) * 0.14;
        if (axis === "x") crowdPos.push({ x: t, y: top + 0.28, z: sign * (off + jog), rot: 0 });
        else crowdPos.push({ x: sign * (off + jog), y: top + 0.28, z: t, rot: Math.PI / 2 });
      }
    }
    // Back wall behind the top row
    const wallH = rows * rowRise + 7;
    const wallOff = edge + rows * seatDepth + 1.6;
    if (axis === "x") {
      const m = new THREE.Mesh(new THREE.BoxGeometry(length + 12, wallH, 2.4), mat(0x182b47, 0.95));
      m.position.set(0, wallH / 2, sign * wallOff);
      stands.add(m);
    } else {
      const m = new THREE.Mesh(new THREE.BoxGeometry(2.4, wallH, length + 18), mat(0x182b47, 0.95));
      m.position.set(sign * wallOff, wallH / 2, 0);
      stands.add(m);
    }
  };

  buildStand("x", 1, 122, 0, 37.2);
  buildStand("x", -1, 122, 0, 37.2);
  buildStand("z", 1, 68, 0, 55.4);
  buildStand("z", -1, 68, 0, 55.4);
  add(stands);

  // Roof rim to close the stadium silhouette
  const rimMat = mat(0x14233d, 0.9);
  box(136, 1.4, 6, rimMat, 0, 15.2, 55.5);
  box(136, 1.4, 6, rimMat, 0, 15.2, -55.5);
  box(6, 1.4, 100, rimMat, 69.5, 15.2, 0);
  box(6, 1.4, 100, rimMat, -69.5, 15.2, 0);

  // Crowd: 4 phase groups (bob in a wave; they jump on goals)
  const crowdGroups = 4;
  const crowdGeo = new THREE.BoxGeometry(0.36, 0.52, 0.3);
  const crowdMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const crowdMeshes: THREE.InstancedMesh[] = [];
  {
    const buckets: { x: number; y: number; z: number; rot: number; color: THREE.Color }[][] = [[], [], [], []];
    for (const cp of crowdPos) {
      const b = Math.floor(Math.random() * crowdGroups);
      buckets[b].push({ ...cp, color: new THREE.Color(CROWD_COLORS[Math.floor(Math.random() * CROWD_COLORS.length)]) });
    }
    const dummy = new THREE.Object3D();
    for (const b of buckets) {
      const mesh = new THREE.InstancedMesh(crowdGeo, crowdMat, b.length);
      for (let i = 0; i < b.length; i += 1) {
        const e = b[i];
        dummy.position.set(e.x, e.y, e.z);
        dummy.rotation.set(0, e.rot, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        mesh.setColorAt(i, e.color);
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.frustumCulled = false;
      crowdMeshes.push(mesh);
      scene.add(mesh);
    }
  }

  // -------------------------------------------------------------------------------------------
  // Goals with a physically animated net

  const netTex = (() => {
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 256;
    const g = c.getContext("2d")!;
    g.clearRect(0, 0, 256, 256);
    // Knotted cord mesh: thin twine with a darker edge and a small knot at every crossing.
    const cell = 32;
    for (const [w, col] of [[4.2, "rgba(120,130,140,0.55)"], [2.4, "rgba(255,255,255,0.98)"]] as const) {
      g.strokeStyle = col;
      g.lineWidth = w;
      for (let i = 0; i <= 8; i += 1) {
        const p = i * cell;
        g.beginPath();
        g.moveTo(p, 0);
        g.lineTo(p, 256);
        g.stroke();
        g.beginPath();
        g.moveTo(0, p);
        g.lineTo(256, p);
        g.stroke();
      }
    }
    g.fillStyle = "rgba(255,255,255,1)";
    for (let i = 0; i <= 8; i += 1) {
      for (let j = 0; j <= 8; j += 1) {
        g.beginPath();
        g.arc(i * cell, j * cell, 3.4, 0, Math.PI * 2);
        g.fill();
      }
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();

  type NetPanel = {
    mesh: THREE.Mesh;
    base: Float32Array;
    w: number;
    h: number;
    amp: number;
    vel: number;
    cx: number;
    cy: number;
    sigma: number;
    side: 1 | -1;
  };

  const createPanel = (w: number, h: number, sx: number, sy: number, side: 1 | -1): NetPanel => {
    const geo = new THREE.PlaneGeometry(w, h, sx, sy);
    const tex = netTex.clone();
    tex.needsUpdate = true;
    // 8 cells per repeat, about 12 cm a cell like a real goal net.
    tex.repeat.set(w / 0.96, h / 0.96);
    const material = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      opacity: 0.9,
      alphaTest: 0.08,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, material);
    mesh.frustumCulled = false;
    add(mesh);
    const pos = geo.attributes.position;
    const base = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i += 1) {
      base[i * 2] = pos.getX(i);
      base[i * 2 + 1] = pos.getY(i);
    }
    return { mesh, base, w, h, amp: 0, vel: 0, cx: 0, cy: 0, sigma: 0.9, side };
  };

  type GoalNet = {
    side: 1 | -1;
    gx: number;
    depth: number;
    back: NetPanel;
    roof: NetPanel;
    sides: NetPanel[];
  };

  const goalNets: GoalNet[] = [];
  for (const side of [1, -1] as const) {
    const gx = side * L;
    // A real goal: the net runs back from the crossbar for a short roof, then slopes down to the
    // ground bar well behind the line.
    const depth = 2.3;
    const topDepth = 0.95;
    const gh = PITCH.goalH;
    const gw = PITCH.goalHalf * 2;
    const postMat = mat(0xffffff, 0.28, 0.3);
    const frameMat = mat(0xd9dee4, 0.45, 0.4);
    const tube = (ax: number, ay: number, az: number, bx2: number, by: number, bz: number, r: number, material: THREE.Material) => {
      const a = new THREE.Vector3(ax, ay, az);
      const b2 = new THREE.Vector3(bx2, by, bz);
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, a.distanceTo(b2), 14), material);
      m.position.copy(a).add(b2).multiplyScalar(0.5);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b2.clone().sub(a).normalize());
      add(m);
    };
    for (const zs of [1, -1] as const) {
      const z = zs * PITCH.goalHalf;
      tube(gx, 0, z, gx, gh, z, 0.07, postMat);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 8), postMat);
      cap.position.set(gx, gh, z);
      add(cap);
      // net supports: top bar, sloping stanchion, ground bar
      tube(gx, gh, z, gx + side * topDepth, gh, z, 0.03, frameMat);
      tube(gx + side * topDepth, gh, z, gx + side * depth, 0.03, z, 0.03, frameMat);
      tube(gx, 0.03, z, gx + side * depth, 0.03, z, 0.03, frameMat);
    }
    tube(gx, gh, -PITCH.goalHalf, gx, gh, PITCH.goalHalf, 0.07, postMat);
    tube(gx + side * topDepth, gh, -PITCH.goalHalf, gx + side * topDepth, gh, PITCH.goalHalf, 0.025, frameMat);
    tube(gx + side * depth, 0.03, -PITCH.goalHalf, gx + side * depth, 0.03, PITCH.goalHalf, 0.03, frameMat);

    // back net: local x -> world -z*side, local +z (normal) -> world +x*side; leans in at the top
    const slope = depth - topDepth;
    const back = createPanel(gw, Math.hypot(gh, slope), 24, 10, side);
    back.mesh.rotation.order = "YXZ";
    back.mesh.rotation.y = (side * Math.PI) / 2;
    back.mesh.rotation.x = -Math.atan2(slope, gh);
    back.mesh.position.set(gx + side * (topDepth + slope / 2), gh / 2, 0);
    // roof net: local y -> world -z, normal up
    const roof = createPanel(gw, topDepth, 24, 4, side);
    roof.mesh.rotation.x = -Math.PI / 2;
    roof.mesh.position.set(gx + side * (topDepth / 2), gh, 0);
    // side nets: full depth at the ground, narrowing to the roof depth at the top
    const taper = (p: NetPanel, frontSign: number) => {
      const pos = (p.mesh.geometry as THREE.PlaneGeometry).attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i += 1) {
        const x = p.base[i * 2];
        const y = p.base[i * 2 + 1];
        const f = (-frontSign * x + depth / 2) / depth;
        const dAtY = depth + (topDepth - depth) * ((y + gh / 2) / gh);
        const nx = (frontSign * depth) / 2 - frontSign * f * dAtY;
        p.base[i * 2] = nx;
        pos.setX(i, nx);
      }
      pos.needsUpdate = true;
    };
    const sideP = createPanel(depth, gh, 8, 10, side);
    sideP.mesh.position.set(gx + side * (depth / 2), gh / 2, PITCH.goalHalf);
    taper(sideP, -side);
    const sideN = createPanel(depth, gh, 8, 10, side);
    sideN.mesh.rotation.y = Math.PI;
    sideN.mesh.position.set(gx + side * (depth / 2), gh / 2, -PITCH.goalHalf);
    taper(sideN, side);
    goalNets.push({ side, gx, depth, back, roof, sides: [sideP, sideN] });
  }

  const hitPanel = (p: NetPanel, localX: number, localY: number, impulse: number, sigma = 1.2) => {
    p.cx = clamp(localX, -p.w * 0.48, p.w * 0.48);
    p.cy = clamp(localY, -p.h * 0.46, p.h * 0.46);
    p.sigma = sigma;
    p.vel += impulse;
  };

  const updatePanel = (p: NetPanel, dt: number, time: number) => {
    // damped spring: bulge out, flutter back
    p.vel += (-52 * p.amp - 6.2 * p.vel) * dt;
    p.amp = clamp(p.amp + p.vel * dt, -0.25, 1.35);
    const pos = (p.mesh.geometry as THREE.PlaneGeometry).attributes.position as THREE.BufferAttribute;
    const s2 = 2 * p.sigma * p.sigma;
    for (let i = 0; i < pos.count; i += 1) {
      const x = p.base[i * 2];
      const y = p.base[i * 2 + 1];
      const dx = x - p.cx;
      const dy = y - p.cy;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const g = Math.exp(-(dx * dx + dy * dy) / s2);
      // travelling ripple that rings away from the impact point
      const ripple = Math.cos(dist * 2.6 - time * 13) * g;
      const z = p.amp * (g * 1.05 + ripple * 0.35) * p.side;
      pos.setZ(i, z);
    }
    pos.needsUpdate = true;
  };

  // -------------------------------------------------------------------------------------------
  // Ball

  const ballTex = (() => {
    const c = document.createElement("canvas");
    c.width = 128;
    c.height = 128;
    const g = c.getContext("2d")!;
    g.fillStyle = "#ffffff";
    g.fillRect(0, 0, 128, 128);
    g.fillStyle = "#15181f";
    const patches: [number, number][] = [
      [22, 26], [64, 18], [104, 30], [40, 66], [86, 70], [16, 100], [64, 106], [112, 98],
    ];
    for (const [px, py] of patches) {
      g.beginPath();
      for (let k = 0; k < 5; k += 1) {
        const a = (k / 5) * Math.PI * 2 - Math.PI / 2;
        const rr = 12 + (k % 2) * 2;
        const x = px + Math.cos(a) * rr;
        const y = py + Math.sin(a) * rr;
        if (k === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.closePath();
      g.fill();
    }
    g.strokeStyle = "rgba(0,0,0,0.18)";
    g.lineWidth = 2;
    g.strokeRect(0, 0, 128, 128);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const ballMesh = new THREE.Mesh(
    new THREE.SphereGeometry(PITCH.ballR, 22, 16),
    new THREE.MeshStandardMaterial({ map: ballTex, roughness: 0.35, metalness: 0.05 }),
  );
  add(ballMesh);

  const ballShadowMat = new THREE.MeshBasicMaterial({ color: 0x0a1a0a, transparent: true, opacity: 0.42, depthWrite: false });
  const ballShadow = flat(new THREE.CircleGeometry(0.22, 18), ballShadowMat, 0, 0.03, 0);
  ballShadow.renderOrder = 2;

  // -------------------------------------------------------------------------------------------
  // Players

  // Rounded body parts (capsules) instead of boxes so the players read as human at a glance.
  const G = {
    chest: new THREE.CapsuleGeometry(0.185, 0.3, 10, 20),
    hips: new THREE.CapsuleGeometry(0.17, 0.1, 6, 16),
    neck: new THREE.CylinderGeometry(0.055, 0.062, 0.11, 14),
    head: new THREE.SphereGeometry(0.126, 24, 18),
    hair: new THREE.SphereGeometry(0.133, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.62),
    shortsLeg: new THREE.CapsuleGeometry(0.105, 0.14, 6, 16),
    thigh: new THREE.CapsuleGeometry(0.09, 0.2, 6, 16),
    knee: new THREE.SphereGeometry(0.082, 14, 10),
    shin: new THREE.CapsuleGeometry(0.075, 0.26, 6, 16),
    boot: new THREE.BoxGeometry(0.23, 0.085, 0.13),
    sleeve: new THREE.CapsuleGeometry(0.072, 0.1, 6, 14),
    upperArm: new THREE.CapsuleGeometry(0.055, 0.1, 6, 14),
    foreArm: new THREE.CapsuleGeometry(0.048, 0.14, 6, 14),
    hand: new THREE.SphereGeometry(0.058, 12, 10),
    shadow: new THREE.CircleGeometry(0.44, 24),
  };
  const shadowMat = new THREE.MeshBasicMaterial({ color: 0x0a1a0a, transparent: true, opacity: 0.3, depthWrite: false });

  type Rig = {
    root: THREE.Group;
    body: THREE.Group;
    legL: THREE.Group;
    legR: THREE.Group;
    kneeL: THREE.Group;
    kneeR: THREE.Group;
    armL: THREE.Group;
    armR: THREE.Group;
    elbowL: THREE.Group;
    elbowR: THREE.Group;
    head: THREE.Group;
    shadow: THREE.Mesh;
    rx: number;
    rz: number;
    phase: number;
    idle: number;
    /** Smoothed running speed, so a stop or a start eases instead of snapping. */
    spd: number;
  };

  const buildPlayer = (team: 0 | 1, isKeeper: boolean, skinIdx: number, hairIdx: number): Rig => {
    const kit = isKeeper ? GK_KITS[team] : KITS[team];
    const skinMat = mat(SKINS[skinIdx % SKINS.length], 0.62);
    const shirtMat = mat(kit.shirt, 0.72);
    const shortsMat = mat(kit.shorts, 0.72);
    const socksMat = mat(kit.socks, 0.7);
    const bootMat = mat(kit.boot, 0.35);
    const hairMat = mat(HAIRS[hairIdx % HAIRS.length], 0.9);

    const root = new THREE.Group();
    const body = new THREE.Group();
    root.add(body);

    const part = (geo: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D) => {
      const m = new THREE.Mesh(geo, material);
      m.position.set(x, y, z);
      parent.add(m);
      return m;
    };

    // pelvis + chest (flattened front-to-back so he is not a barrel)
    const hips = part(G.hips, shortsMat, 0, 0.96, 0, body);
    hips.scale.set(1, 1, 0.82);
    const chest = part(G.chest, shirtMat, 0, 1.22, 0, body);
    chest.scale.set(1, 1, 0.72);

    // neck + head
    part(G.neck, skinMat, 0, 1.47, 0, body);
    const head = new THREE.Group();
    head.position.set(0, 1.55, 0);
    body.add(head);
    part(G.head, skinMat, 0, 0.06, 0, head);
    const hair = part(G.hair, hairMat, -0.008, 0.075, 0, head);
    hair.rotation.z = 0.1;

    // legs: hip pivot with a knee below it, so the shin folds on the back swing like a real stride
    const makeLeg = (z: number) => {
      const hip = new THREE.Group();
      hip.position.set(0, 0.93, z);
      body.add(hip);
      const short = part(G.shortsLeg, shortsMat, 0, -0.05, 0, hip);
      short.scale.set(1, 1, 0.9);
      part(G.thigh, skinMat, 0, -0.24, 0, hip);
      const knee = new THREE.Group();
      knee.position.set(0, -0.44, 0);
      hip.add(knee);
      part(G.knee, skinMat, 0, 0.02, 0, knee);
      part(G.shin, socksMat, 0, -0.16, 0, knee);
      part(G.boot, bootMat, 0.055, -0.42, 0, knee);
      return { hip, knee };
    };
    const legL = makeLeg(0.115);
    const legR = makeLeg(-0.115);

    // arms: shoulder pivot with an elbow, so the forearms swing and bend while running
    const makeArm = (z: number) => {
      const shoulder = new THREE.Group();
      shoulder.position.set(0, 1.38, z);
      body.add(shoulder);
      part(G.sleeve, shirtMat, 0, -0.07, 0, shoulder);
      part(G.upperArm, skinMat, 0, -0.2, 0, shoulder);
      const elbow = new THREE.Group();
      elbow.position.set(0, -0.32, 0);
      shoulder.add(elbow);
      part(G.foreArm, skinMat, 0, -0.1, 0, elbow);
      part(G.hand, isKeeper ? mat(0xf1f1f1, 0.6) : skinMat, 0, -0.22, 0, elbow);
      return { shoulder, elbow };
    };
    const armL = makeArm(0.255);
    const armR = makeArm(-0.255);

    root.rotation.order = "YXZ";
    scene.add(root);

    const shadow = new THREE.Mesh(G.shadow, shadowMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.026;
    shadow.renderOrder = 1;
    scene.add(shadow);

    return {
      root,
      body,
      legL: legL.hip,
      kneeL: legL.knee,
      legR: legR.hip,
      kneeR: legR.knee,
      armL: armL.shoulder,
      elbowL: armL.elbow,
      armR: armR.shoulder,
      elbowR: armR.elbow,
      head,
      shadow,
      rx: 0,
      rz: 0,
      phase: 0,
      idle: 0,
      spd: 0,
    };
  };

  // Selection ring + arrow above the player who has the ball (time is frozen while it shows)
  const takerRing = new THREE.Mesh(
    new THREE.RingGeometry(0.6, 0.82, 36),
    new THREE.MeshBasicMaterial({ color: 0xffe33a, transparent: true, opacity: 0.95, side: THREE.DoubleSide }),
  );
  takerRing.rotation.x = -Math.PI / 2;
  takerRing.position.y = 0.04;
  takerRing.visible = false;
  add(takerRing);

  const takerCone = new THREE.Mesh(
    new THREE.ConeGeometry(0.2, 0.36, 4),
    new THREE.MeshBasicMaterial({ color: 0xffe33a }),
  );
  takerCone.rotation.z = Math.PI;
  takerCone.rotation.y = Math.PI / 4;
  takerCone.visible = false;
  add(takerCone);

  const targetRing = new THREE.Mesh(
    new THREE.RingGeometry(0.74, 0.96, 36),
    new THREE.MeshBasicMaterial({ color: 0x35e0ff, transparent: true, opacity: 0.95, side: THREE.DoubleSide }),
  );
  targetRing.rotation.x = -Math.PI / 2;
  targetRing.position.y = 0.045;
  targetRing.visible = false;
  add(targetRing);

  const defenderRing = new THREE.Mesh(
    new THREE.RingGeometry(0.68, 0.92, 36),
    new THREE.MeshBasicMaterial({ color: 0xff9d62, transparent: true, opacity: 0.95, side: THREE.DoubleSide }),
  );
  defenderRing.rotation.x = -Math.PI / 2;
  defenderRing.position.y = 0.05;
  defenderRing.visible = false;
  add(defenderRing);

  // Pass options: a ring under every teammate the user can play in, with the lane drawn from the
  // ball so the open passes are readable at a glance.
  const MAX_OPTIONS = 8;
  const optionRingGeo = new THREE.RingGeometry(0.52, 0.68, 24);
  const optionRings: THREE.Mesh[] = [];
  const optionLaneGeo = new THREE.BoxGeometry(1, 0.02, 0.07);
  const optionLanes: THREE.Mesh[] = [];
  for (let i = 0; i < MAX_OPTIONS; i += 1) {
    const ring = new THREE.Mesh(
      optionRingGeo,
      new THREE.MeshBasicMaterial({ color: 0x35e0ff, transparent: true, opacity: 0.8, side: THREE.DoubleSide }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.036;
    ring.visible = false;
    add(ring);
    optionRings.push(ring);
    const lane = new THREE.Mesh(
      optionLaneGeo,
      new THREE.MeshBasicMaterial({ color: 0x9becff, transparent: true, opacity: 0.28, depthWrite: false }),
    );
    lane.position.y = 0.03;
    lane.visible = false;
    add(lane);
    optionLanes.push(lane);
  }

  // Aim guide: one smooth line plus a dot trail, both following the real ball path.
  const MAX_DOTS = 48;
  const dots = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.115, 10, 8),
    new THREE.MeshBasicMaterial({ color: 0xfff27a }),
    MAX_DOTS,
  );
  dots.frustumCulled = false;
  dots.count = 0;
  add(dots);
  const dummy = new THREE.Object3D();

  const guideGeo = new THREE.BufferGeometry();
  guideGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(MAX_DOTS * 3), 3));
  const guideLine = new THREE.Line(
    guideGeo,
    new THREE.LineBasicMaterial({ color: 0xfff27a, transparent: true, opacity: 0.9 }),
  );
  guideLine.frustumCulled = false;
  guideLine.visible = false;
  add(guideLine);

  // -------------------------------------------------------------------------------------------
  // Camera state

  const camPos = new THREE.Vector3(-21, 17, 0);
  const camLook = new THREE.Vector3(11, 1, 0);
  const desiredPos = new THREE.Vector3();
  const desiredLook = new THREE.Vector3();
  let aspect = 16 / 9;
  let portrait = 1;

  const resize = (width: number, height: number) => {
    if (width <= 0 || height <= 0) return;
    renderer.setSize(width, height, false);
    aspect = width / height;
    portrait = aspect < 1 ? clamp(1 + (1 - aspect) * 0.75, 1, 1.5) : 1;
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
  };

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const hit = new THREE.Vector3();
  const screenToWorld = (clientX: number, clientY: number) => {
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    pointer.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    camera.updateMatrixWorld();
    raycaster.setFromCamera(pointer, camera);
    return raycaster.ray.intersectPlane(ground, hit) ? { x: hit.x, z: hit.z } : null;
  };

  // -------------------------------------------------------------------------------------------
  // Frame state

  let rigs: Rig[] = [];
  let rigsFor: MatchState | null = null;
  let lastPhase = "";
  let lastGoalTeam: 0 | 1 = 1;
  let excitement = 0;

  const ensureRigs = (s: MatchState) => {
    if (rigsFor === s && rigs.length === s.players.length) return;
    for (const r of rigs) {
      scene.remove(r.root);
      scene.remove(r.shadow);
    }
    rigs = s.players.map((p) =>
      buildPlayer(p.team, p.isKeeper, p.team === 0 ? look.skin : p.skin, p.team === 0 ? look.hair : p.hair),
    );
    rigsFor = s;
    rigs.forEach((r, i) => {
      r.rx = s.players[i].x;
      r.rz = s.players[i].z;
      r.phase = i * 0.7;
      r.idle = i * 1.31;
    });
  };

  const tmpAxis = new THREE.Vector3();
  const tmpQ = new THREE.Quaternion();
  const mood = new THREE.Color();

  const animatePlayer = (p: Player, rig: Rig, s: MatchState, dt: number, time: number, goalTeam: 0 | 1 | null) => {
    // smooth render position/rotation (never snaps even if the simulation jumps)
    const kPos = 1 - Math.exp(-16 * dt);
    rig.rx += (p.x - rig.rx) * kPos;
    rig.rz += (p.z - rig.rz) * kPos;
    rig.root.position.x = rig.rx;
    rig.root.position.z = rig.rz;
    rig.root.rotation.y = -p.yaw;
    rig.shadow.position.x = rig.rx;
    rig.shadow.position.z = rig.rz;

    rig.spd += (Math.hypot(p.vx, p.vz) - rig.spd) * (1 - Math.exp(-9 * dt));
    const speed = rig.spd;
    const running = speed > 0.35;
    const intensity = clamp(speed / 6.4, 0, 1.25);

    // stride frequency rises with speed
    rig.phase += dt * (running ? 4.2 + speed * 1.05 : 0);
    const stride = Math.min(1, 0.35 + intensity);
    const swing = running ? Math.sin(rig.phase) * stride * 0.95 : 0;
    rig.legL.rotation.z = swing;
    rig.legR.rotation.z = -swing;
    // The knee folds on the back swing and drives through on the way forward — that hinge is
    // what makes a stride read as running instead of scissoring.
    rig.kneeL.rotation.z = -0.06 - Math.max(0, -Math.sin(rig.phase)) * stride * 1.2;
    rig.kneeR.rotation.z = -0.06 - Math.max(0, Math.sin(rig.phase)) * stride * 1.2;
    rig.armL.rotation.z = -swing * 0.7;
    rig.armR.rotation.z = swing * 0.7;
    rig.elbowL.rotation.z = 0.28 + Math.max(0, swing) * 0.9;
    rig.elbowR.rotation.z = 0.28 + Math.max(0, -swing) * 0.9;

    // small arm counter-swing outwards + torso bob
    const bob = running ? Math.abs(Math.sin(rig.phase)) * 0.05 * Math.min(1, intensity + 0.3) : Math.sin(time * 2.1 + rig.idle) * 0.012;
    rig.root.position.y = bob;
    rig.body.rotation.z = running ? -Math.min(0.24, speed * 0.028) : 0;
    rig.body.rotation.x = running ? Math.sin(rig.phase) * 0.06 : 0;
    rig.head.rotation.y = running ? Math.sin(time * 1.3 + rig.idle) * 0.18 : Math.sin(time * 0.9 + rig.idle) * 0.5;

    // the player the user controls with the ball looks ready to release it
    const deciding = s.controlledId === p.id && s.ball.owner === p.id;
    if (deciding) {
      rig.body.rotation.z = -0.08;
      rig.armL.rotation.z = -0.55;
      rig.armR.rotation.z = 0.5;
      rig.head.rotation.y = 0;
      rig.root.position.y = 0.02 + Math.sin(time * 5) * 0.012;
    }

    rig.root.rotation.x = 0;
    if (p.actT > 0) {
      const action = Math.sin(clamp(p.actT / 0.38, 0, 1) * Math.PI);
      if (p.act === 1) {
        rig.body.rotation.z = -0.16 * action;
        rig.armL.rotation.z = -0.85 * action;
        rig.armR.rotation.z = 0.72 * action;
      } else if (p.act === 2) {
        rig.body.rotation.z = -0.28 * action;
        rig.legR.rotation.z = -0.95 * action;
        rig.armL.rotation.z = -0.95 * action;
        rig.armR.rotation.z = 0.95 * action;
      } else if (p.act === 3) {
        rig.body.rotation.z = 0.24 * action;
        rig.armL.rotation.z = -1.05 * action;
        rig.armR.rotation.z = 1.05 * action;
        rig.legL.rotation.z = 0.45 * action;
      } else if (p.act === 4) {
        rig.body.rotation.z = -0.1 * action;
        rig.armL.rotation.z = -0.38 * action;
        rig.armR.rotation.z = 0.38 * action;
      }
    }

    // keepers dive sideways with the pose the simulation computes
    if (p.isKeeper && Math.abs(p.dive) > 0.04) {
      const d = clamp(p.dive, -1.2, 1.2);
      rig.root.rotation.x = -d * 1.05;
      rig.root.position.y = 0.25 + (1 - Math.min(1, Math.abs(d))) * 0.55;
      rig.armL.rotation.z = -1.15 - Math.abs(d) * 0.4;
      rig.armR.rotation.z = 1.15 + Math.abs(d) * 0.4;
      rig.legL.rotation.z = 0.3 * d;
      rig.legR.rotation.z = -0.25 * d;
    } else if (p.isKeeper) {
      rig.root.rotation.x = 0;
      rig.armL.rotation.z = -0.35;
      rig.armR.rotation.z = 0.35;
    }

    // goal celebration: scorers hop with raised arms, conceding side drops heads
    if (goalTeam !== null) {
      if (p.team === goalTeam) {
        const hop = Math.abs(Math.sin(time * 7.5 + rig.idle));
        rig.root.position.y = hop * (p.isKeeper ? 0.12 : 0.42);
        rig.armL.rotation.z = 2.3 + Math.sin(time * 9 + rig.idle) * 0.35;
        rig.armR.rotation.z = -2.3 - Math.sin(time * 9 + rig.idle) * 0.35;
        rig.body.rotation.z = 0;
      } else {
        rig.head.rotation.x = 0.42;
        rig.body.rotation.z = 0.05;
      }
    } else {
      rig.head.rotation.x = 0;
    }
  };

  const render = (s: MatchState, preview: AimPreview | null, dt: number, elapsed: number) => {
    const d = clamp(dt, 0.001, 0.06);
    ensureRigs(s);

    if (s.phase !== lastPhase) {
      if (s.phase === "goal" && lastPhase !== "goal") {
        // Score: punch the net where the ball crossed the line
        const side = attackDir(s.lastGoalTeam) as 1 | -1;
        const net = goalNets.find((g) => g.side === side);
        const b = s.ball;
        if (net) {
          const speed = Math.hypot(b.vx, b.vz, b.vy);
          const imp = clamp(0.24 * speed + 0.8, 1.4, 6.2);
          // back panel local x = -side * worldZ ; local y = worldY - centre
          const lx = -side * b.z;
          const ly = b.y - PITCH.goalH / 2;
          hitPanel(net.back, lx, ly, imp, 1.35);
          hitPanel(net.roof, clamp(side * (b.x - net.gx), -net.depth * 0.45, net.depth * 0.45), -b.z, imp * 0.55, 1.3);
          for (const sn of net.sides) hitPanel(sn, clamp((b.x - net.gx) * side, -net.depth * 0.4, net.depth * 0.4), ly, imp * 0.3, 1.15);
          excitement = 1.6;
          lastGoalTeam = s.lastGoalTeam;
        }
      }
      lastPhase = s.phase;
    }

    // Net spring update (all four goal frames)
    for (const net of goalNets) {
      updatePanel(net.back, d, elapsed);
      updatePanel(net.roof, d, elapsed);
      for (const sn of net.sides) updatePanel(sn, d, elapsed);
    }
    // While the ball sits in the net after a goal, keep nudging the bulge toward it
    if (s.phase === "goal") {
      const side = attackDir(s.lastGoalTeam) as 1 | -1;
      const net = goalNets.find((g) => g.side === side);
      const b = s.ball;
      if (net && (b.x - net.gx) * side > 0.2) {
        hitPanel(net.back, -side * b.z, b.y - PITCH.goalH / 2, 0.55 * d * 12, 1.1);
      }
    }

    // Crowd wave + goal jump
    excitement = Math.max(0, excitement - d * 0.45);
    const freq = 2.2 + excitement * 5.5;
    for (let gi = 0; gi < crowdMeshes.length; gi += 1) {
      const m = crowdMeshes[gi];
      m.position.y = Math.sin(elapsed * freq + gi * 1.57) * (0.05 + excitement * 0.3);
    }
    // Corner flags flutter
    for (const f of flags) {
      f.mesh.rotation.y = Math.sin(elapsed * 4.2 + f.phase) * 0.45 - 0.3;
      f.mesh.rotation.z = Math.sin(elapsed * 6.1 + f.phase) * 0.08;
    }

    // Players
    const goalTeam: 0 | 1 | null = s.phase === "goal" ? s.lastGoalTeam : null;
    for (let i = 0; i < s.players.length; i += 1) animatePlayer(s.players[i], rigs[i], s, d, elapsed, goalTeam);

    // Controlled-player marker: the red man the user is playing with right now.
    const carrier = s.ball.owner == null ? null : s.players[s.ball.owner];
    const controlled = s.controlledId != null ? s.players[s.controlledId] : null;
    const taker = controlled;
    const receiver =
      s.flight && s.flight.receiver >= 0 ? s.players[s.flight.receiver] : null;
    const opponentOnBall = carrier != null && carrier.team !== s.userTeam && s.turn === "hold" ? carrier : null;
    const selectedDefender =
      s.phase === "play" && carrier != null && carrier.team !== s.userTeam && s.selectedDefender != null
        ? s.players[s.selectedDefender]
        : null;
    if (taker) {
      takerRing.visible = true;
      takerRing.position.x = taker.x;
      takerRing.position.z = taker.z;
      const pulse = 1 + Math.sin(elapsed * 7) * 0.08;
      takerRing.scale.set(pulse, pulse, pulse);
      takerCone.visible = true;
      takerCone.position.set(taker.x, 2.35 + Math.sin(elapsed * 5) * 0.09, taker.z);
      takerCone.rotation.y = elapsed * 2.2;
    } else {
      takerRing.visible = false;
      takerCone.visible = false;
    }

    // Pass options for the man on the ball: rings on every teammate plus the passing lane.
    const showOptions =
      options.guides && carrier != null && carrier.team === s.userTeam && s.phase === "play" && s.turn === "hold";
    if (showOptions && carrier) {
      const opts = passOptions(s, carrier.id).sort((a, b) => b.open - a.open).slice(0, MAX_OPTIONS);
      for (let i = 0; i < MAX_OPTIONS; i += 1) {
        const ring = optionRings[i];
        const lane = optionLanes[i];
        const o = opts[i];
        if (!o) {
          ring.visible = false;
          lane.visible = false;
          continue;
        }
        const p = s.players[o.id];
        const aimed = preview?.targetId === o.id;
        ring.visible = true;
        ring.position.x = p.x;
        ring.position.z = p.z;
        const s2 = (aimed ? 1.35 : 1) * (1 + Math.sin(elapsed * 6 + i) * 0.06);
        ring.scale.set(s2, s2, s2);
        (ring.material as THREE.MeshBasicMaterial).color.setHex(o.open > 0.45 ? 0x35e0ff : 0xffb347);
        (ring.material as THREE.MeshBasicMaterial).opacity = aimed ? 1 : 0.72;
        const dx = p.x - s.ball.x;
        const dz = p.z - s.ball.z;
        const len = Math.hypot(dx, dz);
        lane.visible = true;
        lane.position.set(s.ball.x + dx / 2, 0.03, s.ball.z + dz / 2);
        lane.scale.set(Math.max(0.4, len - 1.1), 1, 1);
        lane.rotation.y = -Math.atan2(dz, dx);
        (lane.material as THREE.MeshBasicMaterial).opacity = aimed ? 0.5 : 0.22;
      }
    } else {
      for (const r of optionRings) r.visible = false;
      for (const l of optionLanes) l.visible = false;
    }

    // Ball + rolling physics + shadow
    const b = s.ball;
    ballMesh.position.set(b.x, b.y, b.z);
    const groundSpeed = Math.hypot(b.vx, b.vz);
    if (groundSpeed > 0.08) {
      tmpAxis.set(b.vz, 0, -b.vx).normalize();
      tmpQ.setFromAxisAngle(tmpAxis, (groundSpeed * d) / PITCH.ballR);
      ballMesh.quaternion.premultiply(tmpQ);
    } else if (b.y > PITCH.ballR + 0.05) {
      tmpAxis.set(1, 0, 0.35).normalize();
      tmpQ.setFromAxisAngle(tmpAxis, d * 5);
      ballMesh.quaternion.premultiply(tmpQ);
    }
    ballShadow.position.x = b.x;
    ballShadow.position.z = b.z;
    const hFactor = clamp(1 - (b.y - PITCH.ballR) * 0.09, 0.35, 1);
    ballShadow.scale.set(hFactor, hFactor, hFactor);
    ballShadowMat.opacity = 0.42 * hFactor;

    // Aim preview: dots follow the exact kick physics, target ring pulses
    if (preview && preview.points.length > 1) {
      const n = Math.min(MAX_DOTS, preview.points.length);
      const color = preview.shot ? 0xff7a45 : 0xfff27a;
      dots.material.color.setHex(color);
      const pos = guideGeo.getAttribute("position") as THREE.BufferAttribute;
      for (let i = 0; i < n; i += 1) {
        const pt = preview.points[i];
        const taper = 0.95 - (i / n) * 0.5;
        const y = Math.max(pt.y, 0.16) + 0.12;
        dummy.position.set(pt.x, y, pt.z);
        dummy.scale.setScalar(taper);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        dots.setMatrixAt(i, dummy.matrix);
        pos.setXYZ(i, pt.x, y - 0.05, pt.z);
      }
      dots.count = n;
      dots.instanceMatrix.needsUpdate = true;
      pos.needsUpdate = true;
      guideGeo.setDrawRange(0, n);
      guideGeo.computeBoundingSphere();
      (guideLine.material as THREE.LineBasicMaterial).color.setHex(color);
      guideLine.visible = true;
    } else {
      dots.count = 0;
      guideLine.visible = false;
    }

    const ringOn =
      preview && preview.targetId != null ? s.players[preview.targetId] : (receiver ?? opponentOnBall);
    if (ringOn) {
      targetRing.visible = true;
      targetRing.position.x = ringOn.x;
      targetRing.position.z = ringOn.z;
      const pulse = 1 + Math.sin(elapsed * 8) * 0.1;
      targetRing.scale.set(pulse, pulse, pulse);
      (targetRing.material as THREE.MeshBasicMaterial).color.setHex(
        ringOn.team === s.userTeam ? 0x35e0ff : 0xff9d62,
      );
    } else {
      targetRing.visible = false;
    }

    if (selectedDefender) {
      defenderRing.visible = true;
      defenderRing.position.x = selectedDefender.x;
      defenderRing.position.z = selectedDefender.z;
      const pulse = 1 + Math.sin(elapsed * 9) * 0.08;
      defenderRing.scale.set(pulse, pulse, pulse);
    } else {
      defenderRing.visible = false;
    }

    // Camera: it travels with the USER'S team, not just the ball, so his players are always on
    // screen. The ball and his team are framed together and the view pulls back when they split.
    let sumX = 0;
    let sumZ = 0;
    let sumW = 0;
    for (const p of s.players) {
      if (p.team !== s.userTeam) continue;
      const w = 1 / (1 + Math.hypot(p.x - b.x, p.z - b.z) * 0.05);
      sumX += p.x * w;
      sumZ += p.z * w;
      sumW += w;
    }
    const teamX = sumW > 0 ? sumX / sumW : b.x;
    const teamZ = sumW > 0 ? sumZ / sumW : b.z;
    const spread = Math.hypot(b.x - teamX, b.z - teamZ);
    let fx = b.x * 0.5 + teamX * 0.5;
    let fz = b.z * 0.5 + teamZ * 0.5;
    // While a line is being drawn the camera leans toward the finger so the target stays in view.
    if (preview?.focus) {
      fx += clamp((preview.focus.x - fx) * 0.4, -14, 14);
      fz += clamp((preview.focus.z - fz) * 0.45, -12, 12);
    }
    const focusX = clamp(fx, -PITCH.halfL + 5, PITCH.halfL - 5);
    const focusZ = clamp(fz, -PITCH.halfW + 6, PITCH.halfW - 6);
    const goalDist = Math.hypot(PITCH.halfL - focusX, focusZ);
    const tight = clamp(1 - (goalDist - 12) / 30, 0, 1);
    const shotZoom = s.turn === "shot" ? clamp(s.shotT / 0.5, 0, 1) : 0;
    const zk = clamp(tight * 0.55 + shotZoom * 0.45, 0, 1);
    // Wide, broadcast-like three-quarter view from behind the attacking team: most of the pitch
    // stays in frame so the pass lanes read at a glance. Shots tighten slightly.
    const zoom = options.zoom > 0 ? options.zoom : 1;
    const pull = clamp(spread * 0.55, 0, 13);
    const back = (25 + pull - 5 * zk) * portrait * zoom;
    const height = (19 + pull * 0.5 - 4 * zk) * portrait * zoom;
    const ahead = 14 + 4 * zk;
    desiredPos.set(
      Math.max(focusX - back, -PITCH.halfL - 6),
      height + Math.sin(elapsed * 0.6) * 0.2,
      clamp(focusZ + 1.4, -PITCH.halfW - 8, PITCH.halfW + 8),
    );
    desiredLook.set(focusX + ahead, 1.1, focusZ * 0.55);

    const kCam = 1 - Math.exp(-5.5 * d);
    const kLook = 1 - Math.exp(-6.5 * d);
    camPos.lerp(desiredPos, kCam);
    camLook.lerp(desiredLook, kLook);
    camera.position.copy(camPos);
    camera.lookAt(camLook);

    // mood var kept for future lighting tweaks; touch renderer once
    void mood;
    renderer.render(scene, camera);
  };

  const dispose = () => {
    for (const r of rigs) {
      scene.remove(r.root);
      scene.remove(r.shadow);
    }
    rigs = [];
    rigsFor = null;
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const material = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(material)) material.forEach((x) => x.dispose());
      else material?.dispose();
    });
    matCache.forEach((m) => m.dispose());
    matCache.clear();
    grassTex.dispose();
    sky.dispose();
    netTex.dispose();
    ballTex.dispose();
    renderer.dispose();
  };

  resize(canvas.clientWidth || 800, canvas.clientHeight || 450);

  return { resize, screenToWorld, render, dispose };
}
