// Pure rules and simulation of Line Goal 11v11 — no react-native/three imports, so bun test can run it.
//
// Pitch frame: x along the length (-52.5 .. 52.5), z across the width (-34 .. 34), y up.
// Team 0 (the user, red) always attacks +x; team 1 (blue) attacks -x.

export const PITCH = {
  halfL: 52.5,
  halfW: 34,
  goalHalf: 3.66,
  goalH: 2.44,
  penDepth: 16.5,
  penHalfW: 20.16,
  sixDepth: 5.5,
  sixHalfW: 9.16,
  circleR: 9.15,
  penSpot: 11,
  ballR: 0.12,
} as const;

export const TIMING = {
  /** Real seconds a half lasts. */
  halfReal: 150,
  /** Match-clock seconds in a half (45 minutes). */
  halfClock: 2700,
  /** Match clock seconds per real second. */
  clockRate: 18,
  settle: 0.85,
  goalPause: 2.4,
  halfPause: 2.2,
  penaltySettle: 1.2,
} as const;

export const PLAY = {
  gkSpeed: 5.9,
  gkDiveSpeed: 9.4,
  accel: 24,
  tackleR: 1.3,
  tackleCooldown: 0.4,
  controlR: 1.15,
  gkReach: 1.75,
  gkCatchH: 2.55,
  dribbleSpeedMul: 0.86,
  gravity: 9.81,
} as const;

export type Role = "GK" | "DF" | "MF" | "FW";

export type Player = {
  id: number;
  team: 0 | 1;
  role: Role;
  isKeeper: boolean;
  num: number;
  /** Formation spot (team-local, attacking +u). */
  baseU: number;
  baseV: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  pace: number;
  stun: number;
  thinkT: number;
  tackleT: number;
  carryT: number;
  /** Run cycle phase for the renderer. */
  run: number;
  /** Keeper dive pose, -1..1 (for the renderer). */
  dive: number;
  guessT: number;
  guessZ: number;
  skin: number;
  hair: number;
};

export type Ball = {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  prevX: number;
  prevZ: number;
  owner: number | null;
  lastTeam: 0 | 1;
  lastTouch: number;
  passTo: number;
  lockedTo: number;
  lockT: number;
  rolling: number;
};

export type Phase = "kickoff" | "play" | "decide" | "goal" | "setpiece" | "penalty" | "halftime" | "fulltime";

export type Decide = {
  taker: number;
  penalty: boolean;
  since: number;
};

export type SetPiece = {
  type: "throwin" | "goalkick" | "corner" | "freekick";
  team: 0 | 1;
  x: number;
  z: number;
  taker: number;
};

export type Penalty = {
  team: 0 | 1;
  x: number;
  z: number;
  taker: number;
};

export type MatchEvent = {
  id: number;
  clock: number;
  kind: "goal" | "info" | "save" | "penalty" | "whistle" | "tackle";
  text: string;
  team?: 0 | 1;
};

export type MatchState = {
  seed: number;
  players: Player[];
  ball: Ball;
  score: [number, number];
  /** Match clock in seconds: 0..2700 first half, 2700..5400 second half. */
  clock: number;
  half: 1 | 2;
  phase: Phase;
  phaseT: number;
  decide: Decide | null;
  penalty: Penalty | null;
  setPiece: SetPiece | null;
  kickoffTeam: 0 | 1;
  kickoffTaker: number;
  events: MatchEvent[];
  eventSeq: number;
  possTeam: 0 | 1;
  scorer: number;
  lastGoalTeam: 0 | 1;
  userTeam: 0;
  saves: [number, number];
  shots: [number, number];
};

export type Aim = {
  dirX: number;
  dirZ: number;
  power: number;
  /** Teammate to pass to, or null to kick the ball into space / at goal. */
  targetId: number | null;
  penalty?: boolean;
  /** Only dribble with the ball (AI carries the ball rather than kicking it). */
  hold?: boolean;
};

const FORM: { role: Role; u: number; v: number; num: number }[] = [
  { role: "GK", u: -48.5, v: 0, num: 1 },
  { role: "DF", u: -36, v: -22, num: 2 },
  { role: "DF", u: -38, v: -8, num: 4 },
  { role: "DF", u: -38, v: 8, num: 5 },
  { role: "DF", u: -36, v: 22, num: 3 },
  { role: "MF", u: -16, v: -25, num: 6 },
  { role: "MF", u: -14, v: -7, num: 8 },
  { role: "MF", u: -14, v: 7, num: 7 },
  { role: "MF", u: -16, v: 25, num: 11 },
  { role: "FW", u: -2, v: -8, num: 9 },
  { role: "FW", u: -2, v: 8, num: 10 },
];

const PACE: Record<Role, number> = { GK: 5.9, DF: 6.95, MF: 7.2, FW: 7.65 };

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const hypot = Math.hypot;

function rnd(s: MatchState): number {
  s.seed = (Math.imul(s.seed, 1664525) + 1013904223) >>> 0;
  return s.seed / 4294967296;
}

export function attackDir(team: number): 1 | -1 {
  return team === 0 ? 1 : -1;
}

/** x of the goal a team attacks. */
export function attackGoalX(team: number): number {
  return PITCH.halfL * attackDir(team);
}

function angleToward(from: number, to: number, maxStep: number): number {
  let d = to - from;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return from + clamp(d, -maxStep, maxStep);
}

function pushEvent(s: MatchState, kind: MatchEvent["kind"], text: string, team?: 0 | 1): void {
  s.eventSeq += 1;
  s.events.push({ id: s.eventSeq, clock: s.clock, kind, text, team });
  if (s.events.length > 12) s.events.shift();
}

export function keeperOf(s: MatchState, team: 0 | 1): Player {
  return s.players[team * 11];
}

function makeBall(): Ball {
  return {
    x: 0,
    y: PITCH.ballR,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    prevX: 0,
    prevZ: 0,
    owner: null,
    lastTeam: 1,
    lastTouch: -1,
    passTo: -1,
    lockedTo: -1,
    lockT: 0,
    rolling: 0,
  };
}

export function createMatch(seed = 20261224): MatchState {
  const s: MatchState = {
    seed: seed >>> 0 || 1,
    players: [],
    ball: makeBall(),
    score: [0, 0],
    clock: 0,
    half: 1,
    phase: "kickoff",
    phaseT: 0,
    decide: null,
    penalty: null,
    setPiece: null,
    kickoffTeam: 0,
    kickoffTaker: 0,
    events: [],
    eventSeq: 0,
    possTeam: 1,
    scorer: -1,
    lastGoalTeam: 1,
    userTeam: 0,
    saves: [0, 0],
    shots: [0, 0],
  };
  for (const team of [0, 1] as const) {
    FORM.forEach((f, i) => {
      const id = team * 11 + i;
      s.players.push({
        id,
        team,
        role: f.role,
        isKeeper: f.role === "GK",
        num: f.num,
        baseU: f.u,
        baseV: f.v,
        x: f.u * attackDir(team),
        z: f.v * attackDir(team),
        vx: 0,
        vz: 0,
        yaw: team === 0 ? 0 : Math.PI,
        pace: PACE[f.role] + (rnd(s) - 0.5) * 0.45,
        stun: 0,
        thinkT: 0.25,
        tackleT: 0,
        carryT: 0,
        run: rnd(s) * Math.PI * 2,
        dive: 0,
        guessT: 0,
        guessZ: 0,
        skin: Math.floor(rnd(s) * 5),
        hair: Math.floor(rnd(s) * 4),
      });
    });
  }
  setupKickoff(s, 0);
  pushEvent(s, "info", "بداية الماتش");
  return s;
}

// ---------------------------------------------------------------------------------------------
// Restarts

function placeTeamsForKickoff(s: MatchState, team: 0 | 1): void {
  for (const p of s.players) {
    const dir = attackDir(p.team);
    const isTaker = p.id === team * 11 + 10;
    p.x = isTaker ? -0.7 * dir : p.baseU * dir;
    p.z = p.baseV * dir;
    p.vx = 0;
    p.vz = 0;
    p.yaw = dir === 1 ? 0 : Math.PI;
    p.stun = 0;
    p.tackleT = 0;
    p.thinkT = 0.3;
    p.carryT = 0;
    p.dive = 0;
    p.guessT = 0;
  }
}

export function setupKickoff(s: MatchState, team: 0 | 1): void {
  placeTeamsForKickoff(s, team);
  const b = s.ball;
  b.x = 0;
  b.z = 0;
  b.y = PITCH.ballR;
  b.vx = 0;
  b.vy = 0;
  b.vz = 0;
  b.prevX = 0;
  b.prevZ = 0;
  b.owner = null;
  b.passTo = -1;
  b.lockedTo = -1;
  b.lockT = 0;
  b.lastTeam = (1 - team) as 0 | 1;
  s.kickoffTeam = team;
  s.kickoffTaker = team * 11 + 10;
  s.phase = "kickoff";
  s.phaseT = 0;
  s.decide = null;
  s.penalty = null;
  s.setPiece = null;
  s.possTeam = team;
}

function nearestTo(s: MatchState, team: 0 | 1, x: number, z: number, attackersOnly: boolean): number {
  let best = -1;
  let bestD = Infinity;
  for (const p of s.players) {
    if (p.team !== team) continue;
    if (p.isKeeper) continue;
    if (attackersOnly && p.role === "DF") continue;
    const d = hypot(p.x - x, p.z - z);
    if (d < bestD) {
      bestD = d;
      best = p.id;
    }
  }
  return best >= 0 ? best : team * 11 + 9;
}

function startSetPiece(
  s: MatchState,
  type: SetPiece["type"],
  team: 0 | 1,
  x: number,
  z: number,
  taker: number,
): void {
  const b = s.ball;
  b.x = clamp(x, -PITCH.halfL, PITCH.halfL);
  b.z = clamp(z, -PITCH.halfW, PITCH.halfW);
  b.y = PITCH.ballR;
  b.vx = 0;
  b.vy = 0;
  b.vz = 0;
  b.owner = null;
  b.passTo = -1;
  b.lockT = 0;
  b.lastTeam = (1 - team) as 0 | 1;
  s.setPiece = { type, team, x: b.x, z: b.z, taker };
  s.phase = "setpiece";
  s.phaseT = 0;
  s.decide = null;
  s.penalty = null;
  s.possTeam = team;
  pushEvent(s, "info", type === "corner" ? "ركلة ركنية" : type === "goalkick" ? "ركلة مرمى" : "رمية تماس", team);
}

export function enterPenalty(s: MatchState, team: 0 | 1): void {
  const dir = attackDir(team);
  const gx = PITCH.halfL * dir;
  const spotX = gx - PITCH.penSpot * dir;
  const taker = team * 11 + 10;
  s.penalty = { team, x: spotX, z: 0, taker };
  s.phase = "penalty";
  s.phaseT = 0;
  s.decide = null;
  s.setPiece = null;
  s.possTeam = team;
  const b = s.ball;
  b.x = spotX;
  b.z = 0;
  b.y = PITCH.ballR;
  b.vx = 0;
  b.vy = 0;
  b.vz = 0;
  b.owner = taker;
  b.lastTeam = team;
  b.lastTouch = taker;
  b.lockT = 0;
  for (const p of s.players) {
    p.vx = 0;
    p.vz = 0;
    p.stun = 0;
    p.guessT = 0;
    p.thinkT = 0.4;
  }
  pushEvent(s, "penalty", "ركلة جزاء!", team);
}

export function enterDecide(s: MatchState, pid: number, penalty: boolean): void {
  const p = s.players[pid];
  const b = s.ball;
  s.phase = "decide";
  s.phaseT = 0;
  s.decide = { taker: pid, penalty, since: 0 };
  if (penalty && s.penalty) {
    b.x = s.penalty.x;
    b.z = s.penalty.z;
    b.y = PITCH.ballR;
    p.x = s.penalty.x - attackDir(p.team) * 1.15;
    p.z = s.penalty.z;
    p.yaw = p.team === 0 ? 0 : Math.PI;
  } else {
    stickBall(p, b);
  }
  b.owner = pid;
  b.vx = 0;
  b.vy = 0;
  b.vz = 0;
  b.passTo = -1;
  b.lockedTo = -1;
  b.lockT = 0;
  b.lastTouch = pid;
  b.lastTeam = p.team;
  for (const q of s.players) {
    q.vx = 0;
    q.vz = 0;
    q.guessT = 0;
  }
  s.possTeam = p.team;
}

function stickBall(p: Player, b: Ball): void {
  b.x = p.x + Math.cos(p.yaw) * 0.48;
  b.z = p.z + Math.sin(p.yaw) * 0.48;
  b.y = PITCH.ballR;
  b.vx = p.vx;
  b.vz = p.vz;
  b.prevX = b.x;
  b.prevZ = b.z;
}

function giveBall(s: MatchState, pid: number): void {
  const p = s.players[pid];
  const b = s.ball;
  b.owner = pid;
  b.vx = 0;
  b.vy = 0;
  b.vz = 0;
  b.y = PITCH.ballR;
  b.passTo = -1;
  b.lockedTo = -1;
  b.lockT = 0;
  b.lastTouch = pid;
  b.lastTeam = p.team;
  p.stun = 0;
  p.tackleT = 0;
  p.guessT = 0;
  p.thinkT = 0.28;
  p.carryT = 0;
  s.possTeam = p.team;
  if (p.team === s.userTeam) {
    enterDecide(s, pid, false);
  } else {
    stickBall(p, b);
    // The AI team takes over immediately: a kickoff or set piece is live again.
    if (s.phase !== "play") {
      s.phase = "play";
      s.phaseT = 0;
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Kicking

export function penaltySpot(team: 0 | 1): { x: number; z: number } {
  const dir = attackDir(team);
  return { x: PITCH.halfL * dir - PITCH.penSpot * dir, z: 0 };
}

/** Clamps a kick that crosses the attacking goal line into the goal mouth, so user shots stay on frame. */
function snapOnFrame(bx: number, bz: number, ux: number, uz: number, team: 0 | 1, margin: number): { ux: number; uz: number } {
  const dir = attackDir(team);
  const gx = PITCH.halfL * dir;
  if (ux * dir <= 0.05) return { ux, uz };
  const t = (gx - bx) / ux;
  if (t <= 0) return { ux, uz };
  const crossZ = bz + uz * t;
  const lim = PITCH.goalHalf + 1.6;
  if (Math.abs(crossZ) > lim) return { ux, uz };
  const target = clamp(crossZ, -(PITCH.goalHalf - margin), PITCH.goalHalf - margin);
  const dx = gx - bx;
  const dz = target - bz;
  const d = hypot(dx, dz) || 1;
  return { ux: dx / d, uz: dz / d };
}

type Kinematics = {
  vx: number;
  vy: number;
  vz: number;
  passTo: number;
  lockT: number;
};

/**
 * Launch velocity of a kick. Shared by the real kick and the on-screen aim preview so the drawn
 * trajectory is the exact same physics the ball will follow.
 */
function kickKinematics(
  team: 0 | 1,
  bx: number,
  bz: number,
  aim: Aim,
  target: { id: number; x: number; z: number; vx: number; vz: number } | null,
): Kinematics {
  const dir = attackDir(team);
  const pen = aim.penalty === true;
  const power = clamp(aim.power, 0, 1);

  // A soft touch forward: the carrier runs onto it (used by the "skip" action to keep play flowing).
  if (aim.hold) {
    const len = hypot(aim.dirX, aim.dirZ) || 1;
    return { vx: (aim.dirX / len) * 5.4, vy: 0, vz: (aim.dirZ / len) * 5.4, passTo: -1, lockT: 0.4 };
  }

  // Pass to a teammate: weighted for his run, lofted when hit hard.
  if (target && !pen) {
    const d0 = hypot(target.x - bx, target.z - bz);
    const speed = clamp(9.5 + d0 * 0.42, 11, 26) * (0.88 + power * 0.2);
    const T = d0 / speed;
    const tx = clamp(target.x + target.vx * T * 0.9, -PITCH.halfL + 1.2, PITCH.halfL - 1.2);
    const tz = clamp(target.z + target.vz * T * 0.9, -PITCH.halfW + 1.2, PITCH.halfW - 1.2);
    const dx = tx - bx;
    const dz = tz - bz;
    const d = hypot(dx, dz) || 1;
    let vy = 0;
    if (power > 0.74) {
      const tf = d / speed;
      vy = clamp(0.5 * PLAY.gravity * tf, 1.6, 9.5);
    }
    return { vx: (dx / d) * speed, vy, vz: (dz / d) * speed, passTo: target.id, lockT: 0.24 };
  }

  // Kick at goal / into space.
  const len = hypot(aim.dirX, aim.dirZ) || 1;
  let ux = aim.dirX / len;
  let uz = aim.dirZ / len;

  if (pen) {
    ({ ux, uz } = snapOnFrame(bx, bz, ux, uz, team, 0.45));
    const speed = 22 + power * 9;
    const T = PITCH.penSpot / speed;
    const vy = (0.95 - PITCH.ballR + 0.5 * PLAY.gravity * T * T) / T;
    return { vx: ux * speed, vy, vz: uz * speed, passTo: -1, lockT: 1.5 };
  }

  let speed = 12.5 + power * 21.5;
  const aimedAtGoal = power > 0.5 && ux * dir > 0.35;
  if (aimedAtGoal) ({ ux, uz } = snapOnFrame(bx, bz, ux, uz, team, 0.55));
  let vy = 0;
  if (power > 0.66 && ux * dir > 0.2 && hypot(attackGoalX(team) - bx, bz) < 42) {
    // Driven shot: low arc toward the goal.
    const gx = attackGoalX(team);
    const T = clamp((gx - bx) / (ux * speed), 0.25, 1.6);
    vy = clamp((0.95 - PITCH.ballR + 0.5 * PLAY.gravity * T * T) / T, 1.2, 8.5);
    speed *= 1.08;
  }
  return { vx: ux * speed, vy, vz: uz * speed, passTo: -1, lockT: 0.26 };
}

export function kick(s: MatchState, pid: number, aim: Aim): void {
  const p = s.players[pid];
  const dir = attackDir(p.team);
  const b = s.ball;
  const pen = aim.penalty === true;
  const spot = penaltySpot(p.team);

  if (pen) {
    b.x = spot.x;
    b.z = spot.z;
    p.x = spot.x - dir * 1.15;
    p.z = spot.z;
    p.yaw = dir === 1 ? 0 : Math.PI;
  } else {
    b.x = p.x + Math.cos(p.yaw) * 0.48;
    b.z = p.z + Math.sin(p.yaw) * 0.48;
  }
  b.y = PITCH.ballR;
  b.prevX = b.x;
  b.prevZ = b.z;
  b.owner = null;
  b.vy = 0;
  b.passTo = -1;
  b.lockedTo = pid;
  b.lastTouch = pid;
  b.lastTeam = p.team;
  s.possTeam = p.team;

  const target = aim.targetId != null ? s.players[aim.targetId] : null;
  const k = kickKinematics(p.team, b.x, b.z, aim, target);
  b.vx = k.vx;
  b.vy = k.vy;
  b.vz = k.vz;
  b.lockT = k.lockT;
  b.passTo = aim.hold ? pid : k.passTo;

  if (pen) {
    // The keeper has to guess a side.
    const gk = keeperOf(s, (1 - p.team) as 0 | 1);
    gk.guessZ = (rnd(s) < 0.5 ? -1 : 1) * (1.0 + rnd(s) * 1.9);
    gk.guessT = 0.62;
    gk.thinkT = 0.6;
  } else if (!aim.hold && aim.targetId == null && hypot(b.vx, b.vz) > 24) {
    s.shots[p.team === 0 ? 0 : 1] += 1;
  }
}

export type PathPoint = { x: number; y: number; z: number };

/**
 * Integrates the ball flight of a planned kick with the exact match physics: gravity, bounce,
 * air drag and rolling friction. Stops at the intended receiver or when the ball settles.
 */
export function previewKick(s: MatchState, pid: number, aim: Aim, dt = 0.045, maxSteps = 34): PathPoint[] {
  const p = s.players[pid];
  const pen = aim.penalty === true;
  const spot = penaltySpot(p.team);
  const bx = pen ? spot.x : p.x + Math.cos(p.yaw) * 0.48;
  const bz = pen ? spot.z : p.z + Math.sin(p.yaw) * 0.48;
  const target = aim.targetId != null ? s.players[aim.targetId] : null;
  const k = kickKinematics(p.team, bx, bz, aim, target);

  const pts: PathPoint[] = [{ x: bx, y: PITCH.ballR, z: bz }];
  let x = bx;
  let y = PITCH.ballR;
  let z = bz;
  let vx = k.vx;
  let vy = k.vy;
  let vz = k.vz;
  const stopGap = target ? 0.9 : 0;

  for (let i = 0; i < maxSteps; i += 1) {
    vy -= PLAY.gravity * dt;
    x += vx * dt;
    y += vy * dt;
    z += vz * dt;
    if (y <= PITCH.ballR) {
      y = PITCH.ballR;
      if (vy < -1.4) vy = -vy * 0.48;
      else vy = 0;
      const f = Math.exp(-1.05 * dt);
      vx *= f;
      vz *= f;
    } else {
      const f = Math.exp(-0.2 * dt);
      vx *= f;
      vz *= f;
    }
    if (Math.abs(x) > PITCH.halfL + 1.8 || Math.abs(z) > PITCH.halfW + 1.5) {
      x = clamp(x, -PITCH.halfL - 1.8, PITCH.halfL + 1.8);
      z = clamp(z, -PITCH.halfW - 1.5, PITCH.halfW + 1.5);
      pts.push({ x, y, z });
      break;
    }
    if (target && Math.abs(x - target.x) < stopGap && Math.abs(z - target.z) < stopGap) {
      pts.push({ x: target.x, y: PITCH.ballR, z: target.z });
      break;
    }
    if (hypot(vx, vz) < 0.8 && y <= PITCH.ballR) break;
    pts.push({ x, y, z });
  }
  return pts;
}

export function applyUserAim(s: MatchState, aim: Aim): boolean {
  if (s.phase !== "decide" || !s.decide) return false;
  const d = s.decide;
  s.decide = null;
  s.phase = "play";
  s.phaseT = 0;
  kick(s, d.taker, { ...aim, penalty: d.penalty });
  return true;
}

export function autoAct(s: MatchState): boolean {
  if (s.phase !== "decide" || !s.decide) return false;
  const d = s.decide;
  const p = s.players[d.taker];
  const aim = chooseAim(s, d.taker, d.penalty);
  s.decide = null;
  s.phase = "play";
  s.phaseT = 0;
  if (d.penalty) {
    kick(s, d.taker, aim);
  } else if (aim.hold) {
    const dp = dribblePoint(s, p);
    const dx = dp.x - p.x;
    const dz = dp.z - p.z;
    const l = hypot(dx, dz) || 1;
    kick(s, d.taker, { dirX: dx / l, dirZ: dz / l, power: 0.1, targetId: null, hold: true });
  } else {
    kick(s, d.taker, aim);
  }
  return true;
}

// ---------------------------------------------------------------------------------------------
// AI

/** Closest opponent distance to the straight line from p to q (how open the pass lane is). */
function laneOpenness(s: MatchState, p: Player, q: Player): number {
  const ax = p.x;
  const az = p.z;
  const bx = q.x;
  const bz = q.z;
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz || 1;
  let best = Infinity;
  for (const o of s.players) {
    if (o.team === p.team) continue;
    const t = clamp(((o.x - ax) * dx + (o.z - az) * dz) / len2, 0, 1);
    const px = ax + dx * t;
    const pz = az + dz * t;
    const d = hypot(o.x - px, o.z - pz);
    if (d < best) best = d;
  }
  return best;
}

function dribblePoint(s: MatchState, p: Player): { x: number; z: number } {
  const dir = attackDir(p.team);
  const gx = attackGoalX(p.team);
  let tx = gx - dir * 2.5;
  let tz = clamp(p.z * 0.5, -11, 11);
  let ax = 0;
  let az = 0;
  for (const o of s.players) {
    if (o.team === p.team) continue;
    const dx = p.x - o.x;
    const dz = p.z - o.z;
    const d = hypot(dx, dz);
    if (d < 7 && d > 0.05) {
      const w = (7 - d) / 7;
      ax += (dx / d) * w;
      az += (dz / d) * w;
    }
  }
  tx += ax * 10;
  tz += az * 11;
  if (Math.abs(tz) > 24) tz = 20 * Math.sign(tz);
  return { x: clamp(tx, -PITCH.halfL + 2, PITCH.halfL - 2), z: clamp(tz, -PITCH.halfW + 2, PITCH.halfW - 2) };
}

export function chooseAim(s: MatchState, pid: number, penalty = false): Aim {
  const p = s.players[pid];
  const dir = attackDir(p.team);
  const gx = attackGoalX(p.team);

  if (penalty) {
    const side = rnd(s) < 0.5 ? -1 : 1;
    const tz = side * (1.5 + rnd(s) * 1.6);
    const spot = penaltySpot(p.team);
    const dx = gx - spot.x;
    const dz = tz - spot.z;
    const d = hypot(dx, dz) || 1;
    return { dirX: dx / d, dirZ: dz / d, power: 0.62 + rnd(s) * 0.32, targetId: null, penalty: true };
  }

  const distGoal = hypot(gx - p.x, p.z);
  const angleOk = Math.abs(p.z) < 24 - distGoal * 0.4;
  const shootChance = distGoal < 12 ? 0.92 : distGoal < 19 ? 0.55 : distGoal < 26 ? 0.2 : distGoal < 33 ? 0.05 : 0;
  const keeper = keeperOf(s, (1 - p.team) as 0 | 1);
  if (angleOk && rnd(s) < shootChance) {
    const side = keeper.z >= 0 ? -1 : 1;
    const tz = side * (PITCH.goalHalf - 0.5) * (0.72 + rnd(s) * 0.28);
    const dx = gx - p.x;
    const dz = tz - p.z;
    const d = hypot(dx, dz) || 1;
    return { dirX: dx / d, dirZ: dz / d, power: 0.74 + rnd(s) * 0.24, targetId: null };
  }

  let best = -1;
  let bestScore = -Infinity;
  for (const q of s.players) {
    if (q.team !== p.team || q.id === pid || q.isKeeper || q.stun > 0) continue;
    const d = hypot(q.x - p.x, q.z - p.z);
    if (d < 5 || d > 58) continue;
    const open = laneOpenness(s, p, q);
    if (open < 1.8) continue;
    const progress = (q.x - p.x) * dir;
    const score =
      progress * 0.5 + Math.min(open, 8) * 2.6 - d * 0.16 + (q.role === "FW" ? 4 : q.role === "MF" ? 1 : -2) + rnd(s) * 2.6;
    if (score > bestScore) {
      bestScore = score;
      best = q.id;
    }
  }
  const holdBias = distGoal > 30 ? 0.45 : 0.3;
  if (best >= 0 && bestScore > 9 && rnd(s) > holdBias * 0.3) {
    const q = s.players[best];
    const dx = q.x - p.x;
    const dz = q.z - p.z;
    const d = hypot(dx, dz) || 1;
    return { dirX: dx / d, dirZ: dz / d, power: clamp(0.42 + d / 80, 0.4, 0.95), targetId: best };
  }

  const dp = dribblePoint(s, p);
  const dx = dp.x - p.x;
  const dz = dp.z - p.z;
  const d = hypot(dx, dz) || 1;
  return { dirX: dx / d, dirZ: dz / d, power: 0.1, targetId: null, hold: true };
}

// ---------------------------------------------------------------------------------------------
// Movement

function steer(p: Player, tx: number, tz: number, maxSpeed: number, dt: number, accel: number): void {
  const dx = tx - p.x;
  const dz = tz - p.z;
  const d = hypot(dx, dz);
  const arrival = d > 1.3 ? 1 : Math.max(0.15, d / 1.3);
  const wantVx = d > 0.04 ? (dx / d) * maxSpeed * arrival : 0;
  const wantVz = d > 0.04 ? (dz / d) * maxSpeed * arrival : 0;
  let dvx = wantVx - p.vx;
  let dvz = wantVz - p.vz;
  const m = hypot(dvx, dvz);
  const max = accel * dt;
  if (m > max) {
    dvx = (dvx / m) * max;
    dvz = (dvz / m) * max;
  }
  p.vx += dvx;
  p.vz += dvz;
  const sp = hypot(p.vx, p.vz);
  if (sp > 0.6) p.yaw = angleToward(p.yaw, Math.atan2(p.vz, p.vx), 11 * dt);
  p.x = clamp(p.x + p.vx * dt, -PITCH.halfL - 1.2, PITCH.halfL + 1.2);
  p.z = clamp(p.z + p.vz * dt, -PITCH.halfW - 1.2, PITCH.halfW + 1.2);
  p.run += sp * dt * 1.75;
}

function slowDown(p: Player, dt: number): void {
  const f = Math.exp(-8 * dt);
  p.vx *= f;
  p.vz *= f;
  p.x += p.vx * dt;
  p.z += p.vz * dt;
}

function separate(players: Player[]): void {
  const minD = 1.05;
  for (let i = 0; i < players.length; i++) {
    const a = players[i];
    for (let j = i + 1; j < players.length; j++) {
      const b = players[j];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const d = hypot(dx, dz);
      if (d > 0.001 && d < minD) {
        const push = ((minD - d) / d) * 0.5;
        a.x -= dx * push;
        a.z -= dz * push;
        b.x += dx * push;
        b.z += dz * push;
      }
    }
  }
}

function shapeTarget(s: MatchState, p: Player): { x: number; z: number } {
  const dir = attackDir(p.team);
  const b = s.ball;
  const owner = b.owner != null ? s.players[b.owner] : null;
  const ourBall = owner != null && owner.team === p.team;
  const bu = b.x * dir;
  const bv = b.z * dir;
  const baseU = p.baseU;
  const baseV = p.baseV;
  let u: number;
  let v: number;

  if (p.role === "DF") {
    if (ourBall) {
      u = clamp(bu - 25, -47, 4);
    } else {
      u = clamp(bu - 17, -48, 12);
    }
    v = clamp(baseV + bv * 0.45, -30, 30);
  } else if (p.role === "MF") {
    const wide = Math.abs(baseV) > 16;
    if (ourBall) {
      u = clamp(bu + (wide ? 8 : 2), -40, 46);
      v = clamp(baseV * (wide ? 0.98 : 0.75) + bv * 0.2, -31, 31);
    } else {
      u = clamp(bu - (wide ? 9 : 8), -47, 32);
      v = clamp(baseV * (wide ? 0.92 : 0.7) + bv * 0.4, -30, 30);
    }
  } else {
    // FW: runs the channels, looking for space ahead of the ball.
    if (ourBall) {
      u = clamp(bu + (baseV > 0 ? 17 : 15), -6, 47);
      v = clamp(baseV * (baseV > 0 ? 1.1 : 1.25) + bv * 0.15, -25, 25);
      // Stretch a defence that sits deep.
      if (u > 34) v = clamp(v + (baseV > 0 ? 3 : -3), -27, 27);
    } else {
      u = clamp(bu - 4 + (baseV > 0 ? 3 : -1), -28, 44);
      v = clamp(baseV + bv * 0.32, -22, 22);
    }
  }
  return { x: clamp(u * dir, -PITCH.halfL + 1.5, PITCH.halfL - 1.5), z: clamp(v * dir, -PITCH.halfW + 1.5, PITCH.halfW - 1.5) };
}

function insideBox(goalX: number, dir: 1 | -1, x: number, z: number): boolean {
  const nearGoal = dir === 1 ? x >= goalX - PITCH.penDepth && x <= goalX : x <= goalX + PITCH.penDepth && x >= goalX;
  return nearGoal && Math.abs(z) <= PITCH.penHalfW;
}

function keeperThreat(s: MatchState, p: Player): boolean {
  const b = s.ball;
  if (b.owner != null) return false;
  const dir = attackDir(p.team);
  const gx = -PITCH.halfL * dir;
  const sp = hypot(b.vx, b.vz);
  if (sp < 7) return false;
  if ((gx - b.x) * b.vx <= 0) return false;
  const t = (gx - b.x) / b.vx;
  if (t <= 0 || t > 3) return false;
  const crossZ = b.z + b.vz * t;
  return Math.abs(crossZ) < PITCH.goalHalf + 2;
}

function keeperTarget(s: MatchState, p: Player): { x: number; z: number } {
  const dir = attackDir(p.team);
  const gx = -PITCH.halfL * dir;
  const b = s.ball;

  if (p.guessT > 0) return { x: gx + dir * 0.55, z: clamp(p.guessZ, -3.6, 3.6) };

  let tz = clamp(b.z * 0.38, -3.1, 3.1);
  let tx = gx + dir * 1.5;

  if (keeperThreat(s, p)) {
    const t = (gx - b.x) / b.vx;
    const crossZ = b.z + b.vz * t;
    tz = clamp(crossZ, -PITCH.goalHalf - 1.0, PITCH.goalHalf + 1.0);
    tx = gx + dir * 0.6;
  } else if (b.owner == null) {
    // Sweeper-keeper: come and collect a loose ball in the box.
    if (insideBox(gx, dir, b.x, b.z)) {
      const d = hypot(b.x - p.x, b.z - p.z);
      if (d < 11) return { x: clamp(b.x, Math.min(gx, gx + dir * (PITCH.penDepth - 1)), Math.max(gx, gx + dir * (PITCH.penDepth - 1))), z: clamp(b.z, -16, 16) };
    }
  } else {
    const o = s.players[b.owner];
    if (o.team !== p.team) {
      const dGoal = hypot(o.x - gx, o.z);
      if (dGoal < 12) {
        tx = gx + dir * (dGoal < 6 ? 1.6 : 3.0);
        tz = clamp(o.z * 0.65, -3.4, 3.4);
      }
    }
  }
  return { x: tx, z: clamp(tz, -PITCH.goalHalf - 1.25, PITCH.goalHalf + 1.25) };
}

function chasePoint(s: MatchState, p: Player): { x: number; z: number } {
  const b = s.ball;
  const d = hypot(b.x - p.x, b.z - p.z);
  const lead = clamp(d / 8.5, 0, 0.8);
  return {
    x: clamp(b.x + b.vx * lead, -PITCH.halfL, PITCH.halfL),
    z: clamp(b.z + b.vz * lead, -PITCH.halfW, PITCH.halfW),
  };
}

function interceptPoint(s: MatchState, p: Player): { x: number; z: number } | null {
  const b = s.ball;
  const sp = hypot(b.vx, b.vz);
  if (sp < 3) return null;
  const rx = p.x - b.x;
  const rz = p.z - b.z;
  const t = clamp((rx * b.vx + rz * b.vz) / (sp * sp), 0.05, 1.5);
  const px = b.x + b.vx * t;
  const pz = b.z + b.vz * t;
  if (Math.abs(px) > PITCH.halfL + 2 || Math.abs(pz) > PITCH.halfW + 2) return null;
  if (hypot(px - p.x, pz - p.z) < 6.5) return { x: px, z: pz };
  return null;
}

function setPieceTarget(s: MatchState, p: Player): { x: number; z: number } {
  const sp = s.setPiece!;
  const dir = attackDir(sp.team);
  if (p.id === sp.taker) return { x: sp.x - dir * 0.75 * (p.team === sp.team ? 1 : -1), z: sp.z };
  const t = shapeTarget(s, p);
  // Keep the taker's team onside-ish around the ball, opponents a little off it.
  return t;
}

function penaltyTarget(s: MatchState, p: Player): { x: number; z: number } {
  const pen = s.penalty!;
  const dir = attackDir(pen.team);
  const gx = attackGoalX(pen.team);
  if (p.team !== pen.team && p.isKeeper) return { x: gx - dir * 0.45, z: 0 };
  if (p.id === pen.taker) return { x: pen.x - dir * 1.15, z: pen.z };
  const edge = gx - dir * (PITCH.penDepth + 2.2);
  const idx = p.id % 11;
  const z = ((idx * 37) % 30) - 15;
  const tz = p.team === pen.team ? z : -z;
  return { x: edge - dir * ((idx % 3) * 1.6), z: tz };
}

// ---------------------------------------------------------------------------------------------
// Ball

function moveBall(s: MatchState, dt: number): void {
  const b = s.ball;
  b.prevX = b.x;
  b.prevZ = b.z;
  b.vy -= PLAY.gravity * dt;
  b.x += b.vx * dt;
  b.y += b.vy * dt;
  b.z += b.vz * dt;
  if (b.y <= PITCH.ballR) {
    b.y = PITCH.ballR;
    if (b.vy < -1.4) b.vy = -b.vy * 0.48;
    else b.vy = 0;
    const f = Math.exp(-1.05 * dt);
    b.vx *= f;
    b.vz *= f;
    const sp = hypot(b.vx, b.vz);
    if (sp < 0.3) {
      b.vx = 0;
      b.vz = 0;
    }
  } else {
    const f = Math.exp(-0.2 * dt);
    b.vx *= f;
    b.vz *= f;
  }
  b.rolling += hypot(b.vx, b.vz) * dt;
  if (b.lockT > 0) {
    b.lockT = Math.max(0, b.lockT - dt);
    if (b.lockT === 0) b.lockedTo = -1;
  }
}

function scoreGoal(s: MatchState, team: 0 | 1): void {
  s.score[team] += 1;
  s.scorer = s.ball.lastTouch >= 0 ? s.ball.lastTouch : team * 11 + 10;
  s.lastGoalTeam = team;
  s.possTeam = team;
  s.phase = "goal";
  s.phaseT = 0;
  s.decide = null;
  s.penalty = null;
  s.setPiece = null;
  const b = s.ball;
  b.owner = null;
  b.vx *= 0.35;
  b.vz *= 0.35;
  b.vy = 0;
  for (const p of s.players) {
    p.vx = 0;
    p.vz = 0;
    p.guessT = 0;
  }
  pushEvent(s, "goal", team === 0 ? "هدف للأحمر!" : "هدف للأزرق!", team);
}

function checkGoalAndOut(s: MatchState): void {
  const b = s.ball;
  const gx = PITCH.halfL;
  if ((b.prevX < gx && b.x >= gx) || (b.prevX > -gx && b.x <= -gx)) {
    const side = b.x >= gx ? 1 : -1;
    if (Math.abs(b.z) <= PITCH.goalHalf && b.y <= PITCH.goalH) {
      scoreGoal(s, side === 1 ? 0 : 1);
      return;
    }
    const attackingTeam: 0 | 1 = side === 1 ? 0 : 1;
    const defendingTeam: 0 | 1 = (1 - attackingTeam) as 0 | 1;
    if (b.lastTeam === attackingTeam) {
      startSetPiece(s, "goalkick", defendingTeam, side * (gx - 5.2), 0, keeperOf(s, defendingTeam).id);
    } else {
      const cz = b.z >= 0 ? PITCH.halfW - 0.3 : -(PITCH.halfW - 0.3);
      const taker = nearestTo(s, attackingTeam, side * gx, cz, true);
      startSetPiece(s, "corner", attackingTeam, side * (gx - 0.3), cz, taker);
    }
    return;
  }
  if (Math.abs(b.z) > PITCH.halfW) {
    const team: 0 | 1 = (1 - b.lastTeam) as 0 | 1;
    const x = clamp(b.x, -PITCH.halfL + 1.5, PITCH.halfL - 1.5);
    const z = b.z > 0 ? PITCH.halfW - 0.25 : -(PITCH.halfW - 0.25);
    const taker = nearestTo(s, team, x, z, false);
    startSetPiece(s, "throwin", team, x, z, taker);
  }
}

function tryPickups(s: MatchState): void {
  const b = s.ball;
  if (b.owner != null) return;
  const sp = hypot(b.vx, b.vz);
  for (const p of s.players) {
    if (p.stun > 0) continue;
    if (b.lockT > 0 && b.lockedTo === p.id) continue;
    const d = hypot(b.x - p.x, b.z - p.z);
    const reach = p.isKeeper ? PLAY.gkReach : PLAY.controlR + (b.passTo === p.id ? 0.25 : 0);
    if (d > reach) continue;
    if (p.isKeeper) {
      const nearGoal = insideBox(-PITCH.halfL * attackDir(p.team), attackDir(p.team), b.x, b.z);
      if (b.y > (nearGoal ? PLAY.gkCatchH : 2.0)) continue;
      if (sp > 16) {
        s.saves[p.team]++;
        pushEvent(s, "save", p.team === 0 ? "تصدى لها حارسك!" : "تصدى لها حارس الخصم!", p.team);
      } else if (b.passTo !== p.id && sp > 4) {
        // Parried rather than held: poke it away from goal.
      }
      giveBall(s, p.id);
      return;
    }
    if (b.y > 1.55) continue;
    if (b.passTo === p.id) {
      giveBall(s, p.id);
      return;
    }
    if (b.passTo >= 0 && s.players[b.passTo].team === p.team) continue;
    const chance = sp < 14 ? 1 : sp < 24 ? 0.2 : 0.03;
    if (rnd(s) < chance) {
      // A defender hacking down a shot inside his own box can concede a penalty.
      const attackingTeam: 0 | 1 = (1 - p.team) as 0 | 1;
      const ownGoalX = -PITCH.halfL * attackDir(p.team);
      if (p.team === 1 && b.lastTeam === 0 && sp > 12 && insideBox(ownGoalX, attackDir(p.team), p.x, p.z) && rnd(s) < 0.14) {
        enterPenalty(s, 0);
        return;
      }
      giveBall(s, p.id);
      return;
    }
  }
}

function tryTackles(s: MatchState, _dt: number): void {
  const b = s.ball;
  if (b.owner == null) return;
  const carrier = s.players[b.owner];
  if (carrier.team === s.userTeam) return;
  for (const p of s.players) {
    if (p.team === carrier.team || p.isKeeper || p.stun > 0 || p.tackleT > 0) continue;
    const d = hypot(b.x - p.x, b.z - p.z);
    if (d > PLAY.tackleR) continue;
    p.tackleT = PLAY.tackleCooldown;
    if (rnd(s) >= 0.36) continue;
    // Foul in the box?
    const attackingGoal = attackGoalX(carrier.team);
    if (insideBox(attackingGoal, attackDir(carrier.team), carrier.x, carrier.z) && rnd(s) < 0.34) {
      enterPenalty(s, carrier.team);
      return;
    }
    const dir = attackDir(p.team);
    carrier.stun = 0.36;
    b.owner = null;
    b.lastTouch = p.id;
    b.lastTeam = p.team;
    b.passTo = -1;
    b.lockedTo = carrier.id;
    b.lockT = 0.34;
    b.vx = dir * 3.2 + (rnd(s) - 0.5) * 3;
    b.vz = (rnd(s) - 0.5) * 5;
    b.vy = 0;
    s.possTeam = p.team;
    pushEvent(s, "tackle", "افتكاك!", p.team);
    return;
  }
}

// ---------------------------------------------------------------------------------------------
// Play tick

function updatePlay(s: MatchState, dt: number): void {
  const b = s.ball;
  const owner = b.owner != null ? s.players[b.owner] : null;

  // Who chases / presses for each team.
  const chaser = [-1, -1];
  const presser = [-1, -1];
  for (const team of [0, 1] as const) {
    const oppCarrier = owner && owner.team !== team ? owner : null;
    const focus = oppCarrier ?? b;
    let bestD = Infinity;
    for (const p of s.players) {
      if (p.team !== team || p.isKeeper || p.stun > 0) continue;
      const d = hypot(focus.x - p.x, focus.z - p.z);
      if (d < bestD) {
        bestD = d;
        if (oppCarrier) presser[team] = p.id;
        else chaser[team] = p.id;
      }
    }
  }

  for (const p of s.players) {
    if (p.tackleT > 0) p.tackleT = Math.max(0, p.tackleT - dt);
    if (p.guessT > 0) p.guessT = Math.max(0, p.guessT - dt);
    if (p.thinkT > 0) p.thinkT = Math.max(0, p.thinkT - dt);
    if (p.carryT > 0) p.carryT = Math.max(0, p.carryT - dt);
    if (p.stun > 0) {
      p.stun = Math.max(0, p.stun - dt);
      slowDown(p, dt);
      continue;
    }

    let tgt: { x: number; z: number };
    if (p.isKeeper) {
      tgt = keeperTarget(s, p);
      const urgent = p.guessT > 0 || keeperThreat(s, p);
      steer(p, tgt.x, tgt.z, urgent ? PLAY.gkDiveSpeed : p.pace, dt, urgent ? 34 : PLAY.accel);
      // Dive pose for the renderer.
      const lateral = p.vz;
      const wantDive = urgent ? clamp(lateral / 6, -1, 1) : 0;
      p.dive += (wantDive - p.dive) * Math.min(1, dt * 12);
      continue;
    }

    if (owner && owner.id === p.id) {
      tgt = dribblePoint(s, p);
    } else if (!owner && chaser[p.team] === p.id) {
      tgt = chasePoint(s, p);
    } else if (owner && owner.team !== p.team && presser[p.team] === p.id) {
      const gd = attackDir(p.team);
      tgt = { x: owner.x - gd * 0.55 + owner.vx * 0.14, z: owner.z + owner.vz * 0.14 };
    } else if (!owner && b.lastTeam !== p.team) {
      tgt = interceptPoint(s, p) ?? shapeTarget(s, p);
    } else {
      tgt = shapeTarget(s, p);
    }

    const maxSpeed = owner && owner.id === p.id ? p.pace * PLAY.dribbleSpeedMul : p.pace;
    steer(p, tgt.x, tgt.z, maxSpeed, dt, PLAY.accel);
    p.dive += (0 - p.dive) * Math.min(1, dt * 8);
  }

  separate(s.players);

  if (owner) {
    stickBall(owner, b);
  } else {
    moveBall(s, dt);
    checkGoalAndOut(s);
    if (s.phase !== "play") return;
    tryPickups(s);
    if (s.phase !== "play") return;
  }

  // AI carriers: think, then either keep dribbling or release the ball.
  const carrier = b.owner != null ? s.players[b.owner] : null;
  if (carrier && s.phase === "play") {
    if (carrier.team !== s.userTeam) {
      if (carrier.carryT <= 0 && carrier.thinkT <= 0) {
        carrier.thinkT = 0.3;
        const aim = chooseAim(s, carrier.id);
        if (!aim.hold) kick(s, carrier.id, aim);
        else carrier.carryT = 0.45;
      }
    }
  }

  tryTackles(s, dt);
  if (s.phase !== "play") return;

  s.clock += dt * TIMING.clockRate;
  if (s.half === 1 && s.clock >= TIMING.halfClock) {
    s.clock = TIMING.halfClock;
    s.phase = "halftime";
    s.phaseT = 0;
    s.decide = null;
    pushEvent(s, "whistle", "نهاية الشوط الأول");
  } else if (s.half === 2 && s.clock >= TIMING.halfClock * 2) {
    s.clock = TIMING.halfClock * 2;
    s.phase = "fulltime";
    s.phaseT = 0;
    s.decide = null;
    pushEvent(s, "whistle", "نهاية الماتش");
  }
}

// ---------------------------------------------------------------------------------------------
// Main advance

export function advance(s: MatchState, dtRaw: number): void {
  const dt = Math.min(Math.max(dtRaw, 0), 1 / 20);
  if (dt === 0) return;
  s.phaseT += dt;

  switch (s.phase) {
    case "decide": {
      if (s.decide) s.decide.since += dt;
      return;
    }
    case "kickoff": {
      // Players drift into their kickoff spots; the taker walks to the ball.
      for (const p of s.players) {
        let tgt: { x: number; z: number };
        if (p.id === s.kickoffTaker) {
          const dir = attackDir(p.team);
          tgt = { x: -0.75 * dir, z: 0 };
        } else {
          tgt = shapeTarget(s, p);
        }
        steer(p, tgt.x, tgt.z, p.pace * 0.8, dt, PLAY.accel);
      }
      separate(s.players);
      if (s.phaseT >= TIMING.settle) {
        const taker = s.players[s.kickoffTaker];
        const dir = attackDir(taker.team);
        taker.x = -0.7 * dir;
        taker.z = 0;
        taker.yaw = dir === 1 ? 0 : Math.PI;
        stickBall(taker, s.ball);
        giveBall(s, taker.id);
      }
      return;
    }
    case "play": {
      updatePlay(s, dt);
      return;
    }
    case "setpiece": {
      for (const p of s.players) {
        const tgt = setPieceTarget(s, p);
        const spd = p.id === s.setPiece?.taker ? p.pace * 1.05 : p.pace * 0.85;
        steer(p, tgt.x, tgt.z, spd, dt, PLAY.accel);
      }
      separate(s.players);
      if (s.phaseT >= TIMING.settle && s.setPiece) {
        const sp = s.setPiece;
        const taker = s.players[sp.taker];
        const dir = attackDir(taker.team);
        taker.x = sp.x - dir * 0.8;
        taker.z = sp.z;
        taker.yaw = dir === 1 ? 0 : Math.PI;
        taker.stun = 0;
        s.ball.x = sp.x;
        s.ball.z = sp.z;
        s.ball.y = PITCH.ballR;
        s.ball.lastTeam = taker.team;
        s.setPiece = null;
        giveBall(s, taker.id);
      }
      return;
    }
    case "penalty": {
      if (!s.penalty) {
        s.phase = "play";
        return;
      }
      for (const p of s.players) {
        const tgt = penaltyTarget(s, p);
        steer(p, tgt.x, tgt.z, p.pace, dt, PLAY.accel);
      }
      separate(s.players);
      const taker = s.players[s.penalty.taker];
      if (s.ball.owner === taker.id && s.phaseT < TIMING.penaltySettle) stickBall(taker, s.ball);
      if (s.phaseT >= TIMING.penaltySettle) {
        const pen = s.penalty;
        const spot = penaltySpot(pen.team);
        const dir = attackDir(pen.team);
        taker.x = spot.x - dir * 1.15;
        taker.z = spot.z;
        taker.yaw = dir === 1 ? 0 : Math.PI;
        taker.vx = 0;
        taker.vz = 0;
        s.ball.x = spot.x;
        s.ball.z = spot.z;
        s.ball.y = PITCH.ballR;
        s.ball.owner = taker.id;
        s.ball.vx = 0;
        s.ball.vy = 0;
        s.ball.vz = 0;
        if (pen.team === s.userTeam) {
          enterDecide(s, taker.id, true);
        } else {
          const aim = chooseAim(s, taker.id, true);
          s.penalty = null;
          s.phase = "play";
          s.phaseT = 0;
          kick(s, taker.id, aim);
        }
      }
      return;
    }
    case "goal": {
      // Scorer's team jogs toward the corner flag, the rest head back for the kickoff.
      for (const p of s.players) {
        if (p.isKeeper) continue;
        const dir = attackDir(p.team);
        const tgt =
          p.team === s.lastGoalTeam
            ? { x: clamp(attackGoalX(p.team) - dir * 4, -50, 50), z: p.id % 2 === 0 ? 12 : -12 }
            : shapeTarget(s, p);
        steer(p, tgt.x, tgt.z, p.pace * 0.7, dt, PLAY.accel);
      }
      separate(s.players);
      // Ball settles in the net.
      const gdir = attackDir(s.lastGoalTeam);
      const gx = PITCH.halfL * gdir;
      const b = s.ball;
      if ((b.x - gx) * gdir < 1.6) {
        b.vx *= Math.exp(-4 * dt);
        b.vz *= Math.exp(-4 * dt);
        b.x += b.vx * dt;
        b.z += b.vz * dt;
        const netX = gx + gdir * 1.75;
        if ((b.x - netX) * gdir > 0) b.x = netX;
      } else {
        moveBall(s, dt);
      }
      if (s.phaseT >= TIMING.goalPause) {
        setupKickoff(s, (1 - s.lastGoalTeam) as 0 | 1);
      }
      return;
    }
    case "halftime": {
      for (const p of s.players) {
        const tgt = shapeTarget(s, p);
        steer(p, tgt.x, tgt.z, p.pace * 0.6, dt, PLAY.accel);
      }
      separate(s.players);
      if (s.phaseT >= TIMING.halfPause) {
        s.half = 2;
        s.clock = TIMING.halfClock;
        setupKickoff(s, (1 - s.kickoffTeam) as 0 | 1);
        pushEvent(s, "info", "بداية الشوط الثاني");
      }
      return;
    }
    case "fulltime":
      return;
  }
}

// ---------------------------------------------------------------------------------------------
// UI helpers

export function formatClock(s: MatchState): string {
  const total = Math.floor(s.clock / 60);
  const sec = Math.floor(s.clock % 60);
  const mm = String(Math.min(total, 90)).padStart(2, "0");
  const ss = String(sec).padStart(2, "0");
  return `${mm}:${ss}`;
}

export function teamHasBall(s: MatchState, team: 0 | 1): boolean {
  return s.ball.owner != null && s.players[s.ball.owner].team === team;
}

export function lastEvent(s: MatchState): MatchEvent | null {
  return s.events.length ? s.events[s.events.length - 1] : null;
}
