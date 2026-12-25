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
  /** Seconds both teams keep moving after a kick before the game waits for the next one. */
  moveWindow: 3,
  /** Seconds the blue team takes to pick its kick when the game is waiting on it. */
  aiThink: 1.1,
} as const;

export const PLAY = {
  gkSpeed: 6.2,
  gkDiveSpeed: 11.5,
  accel: 22,
  decel: 30,
  tackleR: 1.35,
  tackleCooldown: 0.45,
  controlR: 1.2,
  gkReach: 1.75,
  gkCatchH: 2.55,
  dribbleSpeedMul: 0.86,
  gravity: 9.81,
  rollDecel: 3.4,
  airDrag: 0.12,
  bounce: 0.52,
  curveAccel: 7.5,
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
  diveT: number;
  guessT: number;
  guessZ: number;
  skin: number;
  hair: number;
  /** Action pose for the renderer: 0 none, 1 pass, 2 shot, 3 tackle/save, 4 receive. */
  act: number;
  actT: number;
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
  prevY: number;
  owner: number | null;
  lastTeam: 0 | 1;
  lastTouch: number;
  /** True while the free ball is a shot at goal (keeper reacts, camera tightens). */
  shot: boolean;
  passTo: number;
  lockedTo: number;
  lockT: number;
  rolling: number;
  /** Lateral (Magnus) acceleration of a curled kick, decays over curveT. */
  curveX: number;
  curveZ: number;
  curveT: number;
};

export type Phase = "kickoff" | "play" | "goal" | "setpiece" | "penalty" | "halftime" | "fulltime";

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

export type UserTackle = {
  pid: number;
  dirX: number;
  dirZ: number;
  t: number;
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
  /** Pending user-directed tackle (drag toward the opponent carrier). */
  userTackle: UserTackle | null;
  /** Defender the user selected for a tackle (for the on-pitch ring). */
  selectedDefender: number | null;
  /** The red player the user controls right now: the carrier, or the defender chasing the ball. */
  controlledId: number | null;
  /** Short lock so the user cannot fire a second action on top of the first. */
  actLockT: number;
  /** Seconds since the last shot (drives the camera zoom-in). */
  shotT: number;
  /** Small cooldowns so woodwork events are not spammed. */
  woodworkT: number;
  /** Turn state in open play: "wait" = everyone stands until the carrier kicks, "move" = both teams run. */
  turn: "wait" | "move";
  /** Seconds spent in the current turn state. */
  turnT: number;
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
  /** -1..1 sideways bend of the ball path (curl around defenders / keeper). */
  curve?: number;
};

export type PathPoint = { x: number; y: number; z: number };

export type KickPreview = {
  points: PathPoint[];
  targetId: number | null;
  shot: boolean;
  power: number;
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

const PACE: Record<Role, number> = { GK: 6.2, DF: 6.95, MF: 7.2, FW: 7.65 };

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const hypot = Math.hypot;
const clampAbs = (v: number, max: number) => Math.max(-max, Math.min(max, v));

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
  if (s.events.length > 16) s.events.shift();
}

export function lastEvent(s: MatchState): MatchEvent | null {
  return s.events.length ? s.events[s.events.length - 1] : null;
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
    prevY: PITCH.ballR,
    owner: null,
    lastTeam: 1,
    lastTouch: -1,
    shot: false,
    passTo: -1,
    lockedTo: -1,
    lockT: 0,
    rolling: 0,
    curveX: 0,
    curveZ: 0,
    curveT: 0,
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
    userTackle: null,
    selectedDefender: null,
    controlledId: null,
    actLockT: 0,
    shotT: 0,
    woodworkT: 0,
    turn: "move",
    turnT: 0,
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
        diveT: 0,
        guessT: 0,
        guessZ: 0,
        skin: Math.floor(rnd(s) * 5),
        hair: Math.floor(rnd(s) * 4),
        act: 0,
        actT: 0,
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
    p.x = isTaker ? -0.9 * dir : p.baseU * dir;
    p.z = isTaker ? 0.4 : p.baseV * dir;
    p.vx = 0;
    p.vz = 0;
    p.yaw = dir === 1 ? 0 : Math.PI;
    p.stun = 0;
    p.tackleT = 0;
    p.thinkT = 0.3;
    p.carryT = 0;
    p.dive = 0;
    p.diveT = 0;
    p.guessT = 0;
    p.act = 0;
    p.actT = 0;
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
  b.prevY = PITCH.ballR;
  b.owner = null;
  b.passTo = -1;
  b.lockedTo = -1;
  b.lockT = 0;
  b.curveX = 0;
  b.curveZ = 0;
  b.curveT = 0;
  b.lastTeam = (1 - team) as 0 | 1;
  b.shot = false;
  s.kickoffTeam = team;
  s.kickoffTaker = team * 11 + 10;
  s.phase = "kickoff";
  s.phaseT = 0;
  s.penalty = null;
  s.setPiece = null;
  s.userTackle = null;
  s.selectedDefender = null;
  s.controlledId = null;
  s.actLockT = 0;
  s.possTeam = team;
}

function nearestTo(s: MatchState, team: 0 | 1, x: number, z: number, keepers: boolean): number {
  let best = -1;
  let bestD = Infinity;
  for (const p of s.players) {
    if (p.team !== team) continue;
    if (p.isKeeper && !keepers) continue;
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
  b.lockedTo = -1;
  b.lockT = 0;
  b.curveX = 0;
  b.curveZ = 0;
  b.curveT = 0;
  b.lastTeam = (1 - team) as 0 | 1;
  b.shot = false;
  s.setPiece = { type, team, x: b.x, z: b.z, taker };
  s.phase = "setpiece";
  s.phaseT = 0;
  s.penalty = null;
  s.userTackle = null;
  s.selectedDefender = null;
  s.controlledId = null;
  s.possTeam = team;
  for (const p of s.players) {
    p.vx = 0;
    p.vz = 0;
    p.stun = 0;
    p.dive = 0;
    p.diveT = 0;
  }
  // Put the taker next to the ball.
  const t = s.players[taker];
  const dir = attackDir(team);
  if (t) {
    t.x = clamp(b.x - (type === "throwin" ? 0 : dir * 0.8), -PITCH.halfL + 0.5, PITCH.halfL - 0.5);
    t.z = clamp(b.z + (type === "throwin" ? (b.z > 0 ? -0.6 : 0.6) : 0), -PITCH.halfW + 0.5, PITCH.halfW - 0.5);
  }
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
  s.setPiece = null;
  s.userTackle = null;
  s.selectedDefender = null;
  s.controlledId = team === s.userTeam ? taker : null;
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
  b.passTo = -1;
  b.lockedTo = -1;
  b.curveX = 0;
  b.curveZ = 0;
  b.curveT = 0;
  const keeper = keeperOf(s, (1 - team) as 0 | 1);
  keeper.x = gx - dir * 0.2;
  keeper.z = 0;
  keeper.yaw = team === 0 ? Math.PI : 0;
  keeper.dive = 0;
  const t = s.players[taker];
  t.x = spotX - dir * 1.15;
  t.z = 0;
  t.yaw = dir === 1 ? 0 : Math.PI;
  for (const p of s.players) {
    if (p.id !== taker && p.id !== keeper.id) {
      p.x = clamp(p.x, -PITCH.halfL + 9, PITCH.halfL - 9);
      p.z = clamp(p.z + (p.z >= 0 ? 3 : -3), -PITCH.halfW + 2, PITCH.halfW - 2);
    }
    p.vx = 0;
    p.vz = 0;
    p.stun = 0;
    p.guessT = 0;
    p.thinkT = 0.4;
    p.dive = 0;
    p.diveT = 0;
  }
  pushEvent(s, "penalty", "ركلة جزاء!", team);
}

function giveBall(s: MatchState, pid: number): void {
  const p = s.players[pid];
  const b = s.ball;
  b.owner = pid;
  b.y = PITCH.ballR;
  b.vy = 0;
  b.passTo = -1;
  b.lockedTo = -1;
  b.lockT = 0;
  b.curveX = 0;
  b.curveZ = 0;
  b.curveT = 0;
  b.shot = false;
  b.lastTouch = pid;
  b.lastTeam = p.team;
  // Soften the ball instead of teleporting it onto the foot.
  b.vx *= 0.3;
  b.vz *= 0.3;
  p.stun = 0;
  p.tackleT = 0.3;
  p.thinkT = 0.5 + rnd(s) * 0.5;
  p.carryT = 0;
  p.guessT = 0;
  p.act = 4;
  p.actT = 0.28;
  s.possTeam = p.team;
  s.userTackle = null;
  s.selectedDefender = null;
  // A restart (kick-off, throw-in, free kick) hands the ball over and waits for the kick.
  if (s.phase !== "play") {
    s.phase = "play";
    s.phaseT = 0;
    s.turn = "wait";
    s.turnT = 0;
    s.setPiece = null;
    s.penalty = null;
  }
  if (p.team === s.userTeam) {
    s.controlledId = pid;
    s.selectedDefender = null;
  }
}

// ---------------------------------------------------------------------------------------------
// Kicking (shared by real kicks and the on-screen preview so the drawn curve is the true physics)

type Kinematics = {
  vx: number;
  vy: number;
  vz: number;
  curveX: number;
  curveZ: number;
  curveT: number;
  passTo: number;
  lockT: number;
  shot: boolean;
};

/** Where a receiver will be a moment from now (used by the AI to score pass options). */
function targetLead(s: MatchState, q: Player): { x: number; z: number } {
  const lead = clamp(hypot(q.x - s.ball.x, q.z - s.ball.z) / 18, 0.25, 1.2);
  return {
    x: clamp(q.x + q.vx * lead, -PITCH.halfL + 1.2, PITCH.halfL - 1.2),
    z: clamp(q.z + q.vz * lead, -PITCH.halfW + 1.2, PITCH.halfW - 1.2),
  };
}

/** Speed that makes a rolling pass travel roughly `dist` metres. */
function speedForDistance(dist: number): number {
  return clamp(Math.sqrt(2 * PLAY.rollDecel * Math.max(0.5, dist)), 7.5, 30);
}

/**
 * Where the receiver will be when the pass arrives, and how hard to play it.
 * Iterates a few times so a long pass is led properly instead of aimed at today's feet.
 */
function passSolution(
  bx: number,
  bz: number,
  q: Player,
  power: number,
): { tx: number; tz: number; speed: number; T: number; dist: number } {
  let tx = q.x;
  let tz = q.z;
  let speed = speedForDistance(hypot(tx - bx, tz - bz));
  let T = 0.2;
  let dist = hypot(tx - bx, tz - bz);
  for (let i = 0; i < 4; i += 1) {
    // Time the ball needs to roll the intended distance (decelerating the whole way).
    T = (2 * dist) / Math.max(1, speed);
    tx = clamp(q.x + q.vx * T, -PITCH.halfL + 1, PITCH.halfL - 1);
    tz = clamp(q.z + q.vz * T, -PITCH.halfW + 1, PITCH.halfW - 1);
    dist = hypot(tx - bx, tz - bz);
    // Under-hit passes drop short so the receiver comes back to meet them; hard passes are
    // played into the space ahead of his run.
    const wanted = clamp(dist * (0.78 + 0.42 * power), 2.2, 70);
    speed = speedForDistance(wanted);
    T = (2 * wanted) / Math.max(1, speed);
  }
  return { tx, tz, speed, T, dist };
}

function kickKinematics(s: MatchState, p: Player, aim: Aim): Kinematics {
  const b = s.ball;
  const bx = b.x;
  const bz = b.z;
  const dir = attackDir(p.team);
  const pen = aim.penalty === true;
  const power = clamp(aim.power, 0.05, 1);
  const curve = clamp(aim.curve ?? 0, -1, 1);

  // Soft dribble touch: the carrier (or receiver) runs onto it.
  if (aim.hold) {
    const len = hypot(aim.dirX, aim.dirZ) || 1;
    const sp = 4.4 + power * 2.4;
    return {
      vx: (aim.dirX / len) * sp,
      vy: 0,
      vz: (aim.dirZ / len) * sp,
      curveX: 0,
      curveZ: 0,
      curveT: 0,
      passTo: -1,
      lockT: 0.55,
      shot: false,
    };
  }

  // Pass to a teammate: power scales both pace and distance. Under-hit passes fall short
  // so the receiver runs back onto them; over-hit passes are played into the space ahead.
  if (aim.targetId != null && !pen) {
    const q = s.players[aim.targetId];
    if (q) {
      const sol = passSolution(bx, bz, q, power);
      const dx0 = sol.tx - bx;
      const dz0 = sol.tz - bz;
      const baseDist = hypot(dx0, dz0) || 1;
      const speed = sol.speed;
      const ux = dx0 / baseDist;
      const uz = dz0 / baseDist;
      const T = clamp(sol.T, 0.2, 3.4);
      const aLat = curve * PLAY.curveAccel;
      // skew the launch so the bow ends up back on the target line at time T
      const skew = -0.5 * aLat * T;
      let vy = 0;
      if (power > 0.82 && baseDist > 22) vy = clamp(1 + (power - 0.82) * 8, 1, 3.4);
      return {
        vx: ux * speed + -uz * skew,
        vy,
        vz: uz * speed + ux * skew,
        curveX: -uz * aLat,
        curveZ: ux * aLat,
        curveT: 2.6,
        passTo: q.id,
        lockT: 0,
        shot: false,
      };
    }
  }

  let ux = aim.dirX;
  let uz = aim.dirZ;
  let len = hypot(ux, uz);
  if (len < 0.001) {
    ux = dir;
    uz = 0;
    len = 1;
  }
  ux /= len;
  uz /= len;
  const gx = attackGoalX(p.team);
  const goalDir = gx - bx;

  if (pen) {
    // Find where the aim ray crosses the goal line and pick that corner.
    let targetZ: number;
    if (ux * dir > 0.12) {
      const t = (gx - bx) / ux;
      targetZ = clamp(bz + uz * t, -(PITCH.goalHalf - 0.3), PITCH.goalHalf - 0.3);
    } else {
      targetZ = 0;
    }
    const ddx = gx - bx;
    const ddz = targetZ - bz;
    const dd = hypot(ddx, ddz) || 1;
    const speed = 22 + power * 9;
    const T = dd / (speed * 0.93);
    const hGoal = 0.85;
    const vy = clamp((hGoal - PITCH.ballR + 0.5 * PLAY.gravity * T * T) / T, 1, 8.5);
    const aLat = curve * PLAY.curveAccel * 0.9;
    const skew = -0.5 * aLat * T;
    const vx0 = ddx / dd;
    const vz0 = ddz / dd;
    return {
      vx: vx0 * speed + -vz0 * skew,
      vy,
      vz: vz0 * speed + vx0 * skew,
      curveX: -vz0 * aLat,
      curveZ: vx0 * aLat,
      curveT: 2.2,
      passTo: -1,
      lockT: 0,
      shot: true,
    };
  }

  const exactlyAtGoal = ux * dir > 0.45 && goalDir * dir > 3;
  const aimedAtGoal = power > 0.5 && exactlyAtGoal && goalDir * dir < 48;
  let speed = 13.5 + power * 18.5;
  let vy = 0;
  let aLatScale = 1;
  if (aimedAtGoal) {
    // Ray crossing the goal line → exact corner (clamped inside the frame).
    const t = (gx - bx) / ux;
    const crossZ = bz + uz * t;
    const targetZ = clamp(crossZ, -(PITCH.goalHalf - 0.28), PITCH.goalHalf - 0.28);
    const ddx = gx - bx;
    const ddz = targetZ - bz;
    const dd = hypot(ddx, ddz) || 1;
    const ux2 = ddx / dd;
    const uz2 = ddz / dd;
    speed = clamp(speed, 16, 33);
    const T = dd / (speed * 0.92);
    const hGoal = clamp(0.5 + power * 0.85, 0.5, 1.85);
    vy = clamp((hGoal - PITCH.ballR + 0.5 * PLAY.gravity * T * T) / T, -2, 8.5);
    const aLat = curve * PLAY.curveAccel * 1.05;
    const skew = -0.5 * aLat * T;
    ux = ux2;
    uz = uz2;
    aLatScale = 1;
    return {
      vx: ux * speed + -uz * skew,
      vy,
      vz: uz * speed + ux * skew,
      curveX: -uz * aLat,
      curveZ: ux * aLat,
      curveT: 2.2,
      passTo: -1,
      lockT: 0,
      shot: true,
    };
  }

  // Kick into space / clearance along the drag direction.
  speed = 11.5 + power * 20;
  if (power > 0.78) vy = clamp((power - 0.78) * 26, 0.8, 5.2);
  const aLat = curve * PLAY.curveAccel * aLatScale;
  return {
    vx: ux * speed,
    vy,
    vz: uz * speed,
    curveX: -uz * aLat,
    curveZ: ux * aLat,
    curveT: 2.4,
    passTo: -1,
    lockT: 0,
    shot: false,
  };
}

export function kick(s: MatchState, pid: number, aim: Aim): void {
  const p = s.players[pid];
  const dir = attackDir(p.team);
  const b = s.ball;
  const pen = aim.penalty === true;

  if (pen) {
    const spot = penaltySpot(p.team);
    b.x = spot.x;
    b.z = spot.z;
    b.y = PITCH.ballR;
    p.x = spot.x - dir * 1.15;
    p.z = spot.z;
    p.yaw = dir === 1 ? 0 : Math.PI;
  }

  const kin = kickKinematics(s, p, aim);
  b.owner = null;
  b.vx = kin.vx;
  b.vy = kin.vy;
  b.vz = kin.vz;
  b.curveX = kin.curveX;
  b.curveZ = kin.curveZ;
  b.curveT = kin.curveT;
  b.passTo = kin.passTo;
  // Soft dribble: only the carrier runs onto it. Real kicks: a short no-touch window so the
  // kicker cannot instantly re-collect the ball at his feet on the very next frame.
  if (aim.hold) {
    b.lockedTo = kin.lockT > 0 ? pid : -1;
    b.lockT = kin.lockT;
  } else {
    b.lockedTo = -1;
    b.lockT = 0.2;
  }
  b.lastTouch = pid;
  b.lastTeam = p.team;
  b.prevX = b.x;
  b.prevZ = b.z;
  b.prevY = b.y;
  b.shot = kin.shot;

  // Face the kick and play the kick animation.
  const sp = hypot(kin.vx, kin.vz);
  if (sp > 0.5) p.yaw = Math.atan2(kin.vz, kin.vx);
  p.act = kin.shot && aim.hold !== true && aim.targetId == null && !pen ? 2 : 1;
  p.actT = aim.hold ? 0.18 : 0.34;
  p.thinkT = 0.5 + rnd(s) * 0.5;
  p.carryT = 0;
  if (s.phase === "penalty" || s.phase === "setpiece" || s.phase === "kickoff") {
    s.phase = "play";
    s.phaseT = 0;
  }
  s.penalty = null;
  s.setPiece = null;
  s.possTeam = p.team;
  // Every kick starts a new movement window for both teams.
  s.turn = "move";
  s.turnT = 0;
  // One action at a time: the next user kick has to wait for this one to clear the boot.
  if (p.team === s.userTeam) {
    s.actLockT = 0.32;
    s.controlledId = null;
    s.selectedDefender = null;
  }
  if (kin.shot) {
    s.shots[p.team] += 1;
    s.shotT = 0;
    // Keeper of the defending team starts reacting immediately.
    const gk = keeperOf(s, (1 - p.team) as 0 | 1);
    gk.guessT = 0.9;
  }
}

export function penaltySpot(team: 0 | 1): { x: number; z: number } {
  const dir = attackDir(team);
  return { x: PITCH.halfL * dir - PITCH.penSpot * dir, z: 0 };
}

/** Simulates the exact kick for the on-screen curved trajectory guide. */
export function previewKick(s: MatchState, aim: Aim, takerId?: number | null): KickPreview {
  const id = takerId ?? s.ball.owner;
  if (id == null) return { points: [], targetId: aim.targetId, shot: false, power: aim.power };
  const p = s.players[id];
  const kin = kickKinematics(s, p, aim);
  const points: PathPoint[] = [];
  let x = s.ball.x;
  let y = s.ball.y;
  let z = s.ball.z;
  let vx = kin.vx;
  let vy = kin.vy;
  let vz = kin.vz;
  let cx = kin.curveX;
  let cz = kin.curveZ;
  let ct = kin.curveT;
  const dt = 0.05;
  points.push({ x, y, z });
  const maxT = 2.1;
  for (let t = 0; t < maxT; t += dt) {
    if (ct > 0) {
      const cf = Math.exp(-0.9 * dt);
      vx += cx * dt;
      vz += cz * dt;
      cx *= cf;
      cz *= cf;
      ct -= dt;
    }
    vy -= PLAY.gravity * dt;
    const drag = Math.exp(-PLAY.airDrag * dt);
    vx *= drag;
    vz *= drag;
    vy *= drag;
    x += vx * dt;
    y += vy * dt;
    z += vz * dt;
    if (y <= PITCH.ballR) {
      y = PITCH.ballR;
      if (vy < -0.8) {
        vy = -vy * PLAY.bounce;
        vx *= 0.86;
        vz *= 0.86;
      } else vy = 0;
      const sp = hypot(vx, vz);
      if (sp > 0) {
        const ns = Math.max(0, sp - PLAY.rollDecel * dt);
        vx *= ns / sp;
        vz *= ns / sp;
      }
    }
    if (t % 0.1 < dt) points.push({ x, y, z });
    // stop at the goal line or when the ball settles
    if (Math.abs(x) > PITCH.halfL - 0.1) {
      points.push({ x, y, z });
      break;
    }
    if (hypot(vx, vz) < 0.8 && y <= PITCH.ballR + 0.01) break;
  }
  return { points, targetId: aim.targetId, shot: kin.shot, power: aim.power };
}

/** AI decision for a carrier: shoot, pass, or dribble on. */
export function chooseAim(s: MatchState, pid: number, penalty = false): Aim {
  const p = s.players[pid];
  const dir = attackDir(p.team);
  const b = s.ball;
  const owns = b.owner === pid;
  const bx = owns ? b.x : p.x + Math.cos(p.yaw) * 0.5;
  const bz = owns ? b.z : p.z + Math.sin(p.yaw) * 0.5;
  const gx = attackGoalX(p.team);
  const oppKeeper = keeperOf(s, (1 - p.team) as 0 | 1);
  const isPen = penalty || (s.penalty != null && s.phase !== "play");

  if (isPen) {
    const side = oppKeeper.z > 0.2 ? -1 : oppKeeper.z < -0.2 ? 1 : rnd(s) < 0.5 ? -1 : 1;
    const tz = clampAbs(side * (PITCH.goalHalf - 0.5) + (rnd(s) - 0.5) * 0.6, PITCH.goalHalf - 0.35);
    const dx = gx - bx;
    const dz = tz - bz;
    const d = hypot(dx, dz) || 1;
    return { dirX: dx / d, dirZ: dz / d, power: 0.9, targetId: null, penalty: true, curve: (rnd(s) - 0.5) * 0.3 };
  }

  const near = nearestOpponentInfo(s, p);
  const gdx = gx - bx;
  const gdz = 0 - bz;
  const gd = hypot(gdx, gdz);
  const onGoalSide = gdx * dir > 0.4;
  const inRange = gd < 30 && Math.abs(bz) < 24 && onGoalSide;
  // Inside the box the carrier shoots even under pressure instead of dribbling into a keeper forever.
  const boxShot = inRange && gd < 11;
  const blocked = near.d < 1.3 && !boxShot;
  const shotProb = gd < 15 ? 0.72 : 0.5;
  if (inRange && !blocked && rnd(s) < shotProb) {
    const side = oppKeeper.z > 0.15 ? -1 : oppKeeper.z < -0.15 ? 1 : rnd(s) < 0.5 ? -1 : 1;
    const tz = clampAbs(side * (PITCH.goalHalf - 0.55) + (rnd(s) - 0.5) * 0.9, PITCH.goalHalf - 0.3);
    const dx = gx - bx;
    const dz = tz - bz;
    const d = hypot(dx, dz) || 1;
    return {
      dirX: dx / d,
      dirZ: dz / d,
      power: clamp(0.72 + gd * 0.008 + rnd(s) * 0.16, 0.72, 0.97),
      targetId: null,
      curve: (rnd(s) - 0.5) * 0.6,
    };
  }

  // Look for the best pass: open lane, forward progress, and support.
  let best: { id: number; score: number; lane: number; d: number } | null = null;
  for (const q of s.players) {
    if (q.team !== p.team || q.id === p.id) continue;
    const lead = targetLead(s, q);
    const dx = lead.x - bx;
    const dz = lead.z - bz;
    const d = hypot(dx, dz);
    if (d < 3.5 || d > 52) continue;
    const progress = (q.x - p.x) * dir;
    const lane = laneOpenness(s, bx, bz, lead.x, lead.z, p.team);
    let score = progress * 0.55 + lane * 8 + d * 0.12;
    if (q.isKeeper) score = -d * 0.4 + lane * 4 - 8;
    if (progress < -6) score -= 7;
    if (q.role === "FW") score += 2.5;
    if (q.role === "MF") score += 1.2;
    if (!best || score > best.score) best = { id: q.id, score, lane, d };
  }

  if (best && (near.d < 2.4 || best.lane > 0.5 || rnd(s) < 0.55)) {
    const q = s.players[best.id];
    const lead = targetLead(s, q);
    const dx = lead.x - bx;
    const dz = lead.z - bz;
    const d = hypot(dx, dz) || 1;
    const curve = autoCurve(s, bx, bz, lead.x, lead.z, q.id) + (rnd(s) - 0.5) * 0.2;
    const power = clamp(0.42 + best.d / 75 + rnd(s) * 0.12, 0.35, 0.8);
    return { dirX: dx / d, dirZ: dz / d, power, targetId: best.id, curve };
  }

  // Boxed in near goal with no pass on: forced shot at the best corner.
  if (boxShot) {
    const side = oppKeeper.z > 0.15 ? -1 : oppKeeper.z < -0.15 ? 1 : rnd(s) < 0.5 ? -1 : 1;
    const tz = clampAbs(side * (PITCH.goalHalf - 0.62) + (rnd(s) - 0.5) * 0.8, PITCH.goalHalf - 0.35);
    const dx = gx - bx;
    const dz = tz - bz;
    const d = hypot(dx, dz) || 1;
    return { dirX: dx / d, dirZ: dz / d, power: clamp(0.8 + rnd(s) * 0.14, 0.8, 0.96), targetId: null, curve: (rnd(s) - 0.5) * 0.4 };
  }

  // Under heavy pressure deep in our half, clear it downfield.
  if (near.d < 1.9 && (p.x - attackGoalX(p.team)) * dir < -30) {
    const side = rnd(s) < 0.5 ? -1 : 1;
    const dx = dir * 0.86;
    const dz = side * 0.5;
    const d = hypot(dx, dz) || 1;
    return { dirX: dx / d, dirZ: dz / d, power: 0.86, targetId: null, curve: 0 };
  }

  // Dribble on: a soft touch toward the best run.
  const dp = dribblePoint(s, p);
  const dx = dp.x - p.x;
  const dz = dp.z - p.z;
  const d = hypot(dx, dz) || 1;
  return { dirX: dx / d, dirZ: dz / d, power: 0.24, targetId: null, hold: true, curve: 0 };
}

/** The red player the user can act with right now (carrier, or penalty taker). */
export function userCarrier(s: MatchState): Player | null {
  if (s.phase === "penalty") {
    const pen = s.penalty;
    if (!pen || pen.team !== s.userTeam) return null;
    return s.players[pen.taker];
  }
  if (s.phase !== "play" || s.turn !== "wait") return null;
  const id = s.ball.owner;
  if (id == null) return null;
  const p = s.players[id];
  return p.team === s.userTeam && !p.isKeeper ? p : null;
}

/**
 * The user releases the ball: a pass, a shot or a clearance. Only the player who actually
 * holds the ball can kick, and only one action can be live at a time.
 */
export function applyUserAim(s: MatchState, aim: Aim): boolean {
  if (s.actLockT > 0) return false;
  const p = userCarrier(s);
  if (!p) return false;
  const isPen = s.phase === "penalty";
  const finalAim: Aim = isPen ? { ...aim, penalty: true } : aim;
  kick(s, p.id, finalAim);
  return true;
}

/** Pass options for the on-screen guide: every teammate the user can play in. */
export function passOptions(s: MatchState, takerId: number): { id: number; x: number; z: number; open: number; d: number }[] {
  const p = s.players[takerId];
  if (!p) return [];
  const out: { id: number; x: number; z: number; open: number; d: number }[] = [];
  const b = s.ball;
  for (const q of s.players) {
    if (q.team !== p.team || q.id === p.id) continue;
    const d = hypot(q.x - b.x, q.z - b.z);
    if (d < 2.5 || d > 45) continue;
    const open = laneOpenness(s, b.x, b.z, q.x, q.z, p.team);
    out.push({ id: q.id, x: q.x, z: q.z, open, d });
  }
  return out;
}

/** User directs a defender toward the opponent carrier to attempt a tackle. */
export function applyUserTackle(s: MatchState, defenderId: number, dirX: number, dirZ: number): boolean {
  if (s.phase !== "play") return false;
  const b = s.ball;
  if (b.owner == null) return false;
  const carrier = s.players[b.owner];
  if (carrier.team === s.userTeam) return false;
  const d = s.players[defenderId];
  if (!d || d.team !== s.userTeam || d.isKeeper || d.stun > 0) return false;
  const len = hypot(dirX, dirZ) || 1;
  s.userTackle = { pid: defenderId, dirX: dirX / len, dirZ: dirZ / len, t: 0.95 };
  s.selectedDefender = defenderId;
  return true;
}

// ---------------------------------------------------------------------------------------------
// AI helpers

function nearestOpponentInfo(s: MatchState, p: Player): { p: Player | null; d: number } {
  let best: Player | null = null;
  let bestD = Infinity;
  for (const q of s.players) {
    if (q.team === p.team || q.isKeeper) continue;
    const d = hypot(q.x - p.x, q.z - p.z);
    if (d < bestD) {
      bestD = d;
      best = q;
    }
  }
  return { p: best, d: bestD };
}

/** Min distance from any opponent to the segment a→b, normalised to 0..1. */
function laneOpenness(s: MatchState, ax: number, az: number, bx: number, bz: number, team: number | null): number {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz || 1;
  let minD = 8;
  for (const q of s.players) {
    if (q.team === team || q.isKeeper) continue;
    const t = clamp(((q.x - ax) * dx + (q.z - az) * dz) / len2, 0.08, 0.95);
    const px = ax + dx * t;
    const pz = az + dz * t;
    const d = hypot(q.x - px, q.z - pz);
    if (d < minD) minD = d;
  }
  return clamp(minD / 4.5, 0, 1);
}

/** Bend the pass around the first defender sitting in the lane. */
function autoCurve(s: MatchState, ax: number, az: number, bx: number, bz: number, skipId: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz || 1;
  let best: { side: number; strength: number } | null = null;
  for (const q of s.players) {
    if (q.isKeeper) continue;
    if (q.id === skipId) continue;
    const t = ((q.x - ax) * dx + (q.z - az) * dz) / len2;
    if (t < 0.12 || t > 0.92) continue;
    const px = ax + dx * t;
    const pz = az + dz * t;
    const d = hypot(q.x - px, q.z - pz);
    if (d > 4.2) continue;
    // Which side of the travel line is the opponent on?
    const side = Math.sign(dx * (q.z - az) - dz * (q.x - ax)) || 1;
    const strength = clamp(1 - d / 4.5, 0, 1) * 0.72;
    if (!best || strength > best.strength) best = { side, strength };
  }
  return best ? -best.side * best.strength : 0;
}

function dribblePoint(s: MatchState, p: Player): { x: number; z: number } {
  const dir = attackDir(p.team);
  const gx = attackGoalX(p.team);
  let tx = gx;
  let tz = 0;
  const opp = nearestOpponentInfo(s, p);
  let ax = tx - p.x;
  let az = tz - p.z;
  const al = hypot(ax, az) || 1;
  ax /= al;
  az /= al;
  if (opp.p && opp.d < 7.5) {
    const ox = opp.p.x - p.x;
    const oz = opp.p.z - p.z;
    const along = ox * ax + oz * az;
    if (along > -0.5 && along < 7) {
      const side = ox * -az + oz * ax >= 0 ? -1 : 1;
      const k = (1 - opp.d / 7.5) * 6.8;
      tz = clamp(p.z + side * k * 1.35, -(PITCH.halfW - 3), PITCH.halfW - 3);
      tx = p.x + dir * 9;
    }
  }
  if (Math.abs(gx - p.x) < 17) {
    // Bear down on goal: cut inside toward the mouth.
    tx = gx;
    tz = clamp(p.z * 0.35, -2.4, 2.4);
  }
  tx = clamp(tx, -PITCH.halfL + 1.5, PITCH.halfL - 1.5);
  tz = clamp(tz, -PITCH.halfW + 2, PITCH.halfW - 2);
  return { x: tx, z: tz };
}

/**
 * Earliest point where this player can actually meet the moving ball. The ball is simulated with
 * the same drag / gravity / rolling friction the real ball uses, so the receiver's run is timed
 * with the pass instead of guessing.
 */
function interceptPoint(s: MatchState, p: Player): { x: number; z: number } {
  const b = s.ball;
  let vx = b.vx;
  let vz = b.vz;
  let vy = b.vy;
  let y = b.y;
  let x = b.x;
  let z = b.z;
  const dt = 0.05;
  const maxV = p.pace * 1.06;
  for (let t = dt; t <= 3.2; t += dt) {
    vy -= PLAY.gravity * dt;
    const drag = Math.exp(-PLAY.airDrag * dt);
    vx *= drag;
    vz *= drag;
    vy *= drag;
    x += vx * dt;
    y += vy * dt;
    z += vz * dt;
    if (y <= PITCH.ballR) {
      y = PITCH.ballR;
      vy = vy < -1 ? -vy * PLAY.bounce : 0;
      const sp = hypot(vx, vz);
      if (sp > 0.001) {
        const ns = Math.max(0, sp - PLAY.rollDecel * dt);
        vx *= ns / sp;
        vz *= ns / sp;
      }
    }
    if (Math.abs(x) > PITCH.halfL - 0.3 || Math.abs(z) > PITCH.halfW - 0.3) {
      return { x: clamp(x, -PITCH.halfL, PITCH.halfL), z: clamp(z, -PITCH.halfW, PITCH.halfW) };
    }
    if (hypot(x - p.x, z - p.z) <= maxV * t + 0.5) return { x, z };
  }
  return { x: clamp(x, -PITCH.halfL, PITCH.halfL), z: clamp(z, -PITCH.halfW, PITCH.halfW) };
}

/** Off-ball positioning: open passing lanes with the ball, mark and cover without it. */
function shapeTarget(s: MatchState, p: Player, ourBall: boolean): { x: number; z: number } {
  const dir = attackDir(p.team);
  const b = s.ball;
  const bu = b.x * dir;
  const bv = b.z * dir;
  const baseU = p.baseU;
  const baseV = p.baseV;
  let u: number;
  let v: number;
  const opp = nearestOpponentInfo(s, p);

  if (ourBall) {
    // Attacking shape: advance, offer angles, drift away from markers.
    if (p.role === "DF") {
      u = clamp(bu - 24, -46, 10);
      v = baseV * 0.9 + bv * 0.06;
    } else if (p.role === "MF") {
      u = clamp(bu * 0.5 + (bu + 7) * 0.5, -8, 34);
      v = baseV * 0.78 + bv * 0.22 + (baseV > 0 ? 2 : -2);
    } else {
      u = clamp(bu + 13 + (baseV > 0 ? 2 : -2), 2, 44);
      v = baseV * 0.72 + bv * 0.12;
    }
    if (opp.p && opp.d < 5.5) {
      const away = Math.sign(p.z - opp.p.z) || (baseV >= 0 ? 1 : -1);
      v += away * (5.5 - opp.d) * 0.85;
      u += (opp.p.x * dir < bu ? -2.5 : 3.5);
    }
    if (Math.abs(u) > PITCH.halfL - 3) u = clamp(u, -PITCH.halfL + 3, PITCH.halfL - 3);
    v = clamp(v, -(PITCH.halfW - 2.5), PITCH.halfW - 2.5);
  } else {
    // Defensive shape: line between ball and goal, marking + cover.
    const goalU = -PITCH.halfL;
    if (p.role === "DF") {
      const line = clamp(bu - 17, -47, 6);
      u = clamp(line + (baseU + 37) * 0.25, -47, 7);
      v = baseV * 0.84 + bv * 0.13;
    } else if (p.role === "MF") {
      u = clamp(bu - 8 + (baseU + 15) * 0.35, -45, 20);
      v = baseV * 0.82 + bv * 0.16;
    } else {
      u = clamp(bu + 3, -20, 42);
      v = baseV * 0.9 + bv * 0.08;
    }
    // Mark the nearest opponent on our side of the ball (goal-side of him).
    if (opp.p && opp.d < 9 && opp.d > 0.5) {
      const markU = opp.p.x * dir;
      const shouldMark = (p.role === "DF" && Math.abs(opp.p.z - p.z) < 12) || (p.role === "MF" && Math.abs(opp.p.z - p.z) < 9);
      if (shouldMark && (goalU < markU && markU < bu + 4)) {
        u = u * 0.45 + (markU - 1.6) * 0.55;
        v = v * 0.5 + (opp.p.z * dir - (opp.p.z > 0 ? 0.8 : -0.8)) * 0.5;
      }
    }
    v = clamp(v, -(PITCH.halfW - 2), PITCH.halfW - 2);
  }
  return { x: clamp(u * dir, -PITCH.halfL + 0.6, PITCH.halfL - 0.6), z: clamp(v * dir, -PITCH.halfW + 0.6, PITCH.halfW - 0.6) };
}

// ---------------------------------------------------------------------------------------------
// Movement

function steer(p: Player, tx: number, tz: number, maxSpeed: number, dt: number): void {
  const dx = tx - p.x;
  const dz = tz - p.z;
  const dist = hypot(dx, dz);
  let desired = maxSpeed;
  if (dist < 1.2) desired = Math.min(desired, Math.sqrt(2 * PLAY.decel * Math.max(0, dist)) * 0.85 + 0.2);
  let dvx = 0;
  let dvz = 0;
  if (dist > 0.1) {
    const inv = 1 / dist;
    dvx = dx * inv * desired;
    dvz = dz * inv * desired;
  }
  const cur = hypot(p.vx, p.vz);
  const rate = desired < cur ? PLAY.decel : PLAY.accel;
  let ddx = dvx - p.vx;
  let ddz = dvz - p.vz;
  const dl = hypot(ddx, ddz);
  const maxDelta = rate * dt;
  if (dl > maxDelta) {
    ddx *= maxDelta / dl;
    ddz *= maxDelta / dl;
  }
  p.vx += ddx;
  p.vz += ddz;
  p.x += p.vx * dt;
  p.z += p.vz * dt;
  const sp = hypot(p.vx, p.vz);
  if (sp > 0.35) p.yaw = angleToward(p.yaw, Math.atan2(p.vz, p.vx), 9.5 * dt);
  p.run += sp * dt * 1.6;
}

function separate(s: MatchState): void {
  const ps = s.players;
  const minD = 1.12;
  for (let iter = 0; iter < 2; iter += 1) {
    for (let i = 0; i < ps.length; i += 1) {
      for (let j = i + 1; j < ps.length; j += 1) {
        const a = ps[i];
        const c = ps[j];
        let dx = c.x - a.x;
        let dz = c.z - a.z;
        let d = hypot(dx, dz);
        if (d >= minD) continue;
        if (d < 0.0001) {
          dx = a.id % 2 === 0 ? 0.02 : -0.02;
          dz = 0.02;
          d = hypot(dx, dz);
        }
        const nx = dx / d;
        const nz = dz / d;
        const pen = (minD - d) / 2;
        a.x -= nx * pen;
        a.z -= nz * pen;
        c.x += nx * pen;
        c.z += nz * pen;
        // Kill closing velocity along the normal so players cannot walk through each other.
        const rel = (c.vx - a.vx) * nx + (c.vz - a.vz) * nz;
        if (rel < 0) {
          const imp = rel * 0.55;
          a.vx += nx * imp;
          a.vz += nz * imp;
          c.vx -= nx * imp;
          c.vz -= nz * imp;
        }
      }
    }
  }
  for (const p of ps) {
    if (p.isKeeper) {
      const dir = attackDir(p.team);
      const gx = -dir * PITCH.halfL;
      p.x = clamp(p.x, gx - 0.7 * dir > gx ? gx - 0.2 : Math.min(gx - 2.4, gx), gx + 2.6);
      p.x = clamp(p.x, Math.min(gx - dir * 0.9, gx), Math.max(gx - dir * 0.9, gx));
      p.z = clamp(p.z, -PITCH.goalHalf - 1.6, PITCH.goalHalf + 1.6);
    } else {
      p.x = clamp(p.x, -PITCH.halfL + 0.35, PITCH.halfL - 0.35);
      p.z = clamp(p.z, -PITCH.halfW + 0.35, PITCH.halfW - 0.35);
    }
  }
}

function updateKeeper(s: MatchState, k: Player, dt: number): void {
  const dir = attackDir(k.team);
  const gx = -dir * PITCH.halfL;
  const b = s.ball;
  const owner = b.owner != null ? s.players[b.owner] : null;
  const weHave = owner != null && owner.team === k.team;
  let tx = gx + dir * 0.85;
  let tz = clamp(b.z * 0.32, -(PITCH.goalHalf - 0.25), PITCH.goalHalf - 0.25);
  let maxSpeed: number = PLAY.gkSpeed;

  if (k.diveT > 0) k.diveT -= dt;
  if (k.guessT > 0) k.guessT -= dt;

  if (weHave) {
    const distOwn = Math.abs(b.x - gx);
    tx = gx + dir * clamp(2 + (50 - distOwn) * 0.08, 2, 7.5);
    tz = clamp(b.z * 0.45, -12, 12);
    k.dive *= Math.exp(-8 * dt);
  } else if (owner == null && b.lockT <= 0) {
    // Incoming ball: predict crossing of our goal plane and dive if it is wide of our body.
    const towardGoal = b.vx * dir < -1.5;
    const tCross = towardGoal ? (gx - b.x) / b.vx : -1;
    if (tCross > 0 && tCross < 1.15) {
      const zc = b.z + b.vz * tCross;
      const yc = Math.max(PITCH.ballR, b.y + b.vy * tCross - 0.5 * PLAY.gravity * tCross * tCross);
      const side = Math.sign(zc - k.z) || 1;
      const reach = 0.85 + Math.abs(k.dive) * 1.1;
      if (Math.abs(zc - k.z) > reach && yc < PLAY.gkCatchH && Math.abs(zc) < PITCH.goalHalf + 1.6) {
        k.diveT = 0.7;
        k.dive += (side - k.dive) * Math.min(1, dt * 12);
        tz = zc + side * 0.55;
        tx = gx + dir * 0.7;
        maxSpeed = PLAY.gkDiveSpeed;
      } else {
        tz = zc;
        k.dive *= Math.exp(-7 * dt);
      }
    } else {
      const distGoal = hypot(b.x - gx, b.z);
      const advance = clamp((46 - distGoal) * 0.085, 0.9, 4.2);
      tx = gx + dir * advance;
      k.dive *= Math.exp(-7 * dt);
    }
  } else if (!weHave) {
    // Opponent has the ball: come off the line, cover the angle.
    const distGoal = hypot(b.x - gx, b.z);
    const advance = clamp((46 - distGoal) * 0.075, 0.85, 3.6);
    tx = gx + dir * advance;
    tz = clamp(b.z * 0.32, -(PITCH.goalHalf - 0.25), PITCH.goalHalf - 0.25);
    k.dive *= Math.exp(-7 * dt);
  } else {
    k.dive *= Math.exp(-7 * dt);
  }
  if (k.diveT <= 0) k.dive *= Math.exp(-6 * dt);

  // Keepers steer with their own accel profile.
  const dx = tx - k.x;
  const dz = tz - k.z;
  const dist = hypot(dx, dz);
  const desX = dist > 0.1 ? (dx / dist) * Math.min(maxSpeed, dist * 3.2) : 0;
  const desZ = dist > 0.1 ? (dz / dist) * Math.min(maxSpeed, dist * 3.2) : 0;
  const accel = k.diveT > 0 ? 34 : 20;
  let ddx = desX - k.vx;
  let ddz = desZ - k.vz;
  const dl = hypot(ddx, ddz);
  const md = accel * dt;
  if (dl > md) {
    ddx *= md / dl;
    ddz *= md / dl;
  }
  k.vx += ddx;
  k.vz += ddz;
  k.x += k.vx * dt;
  k.z += k.vz * dt;
  // face the ball
  const fx = b.x - k.x;
  const fz = b.z - k.z;
  if (hypot(fx, fz) > 0.4) k.yaw = angleToward(k.yaw, Math.atan2(fz, fx), 8 * dt);
  k.run += hypot(k.vx, k.vz) * dt * 1.3;
}

// ---------------------------------------------------------------------------------------------
// Ball physics

function moveBall(s: MatchState, dt: number): void {
  const b = s.ball;
  b.prevX = b.x;
  b.prevZ = b.z;
  b.prevY = b.y;
  if (b.owner != null) {
    const p = s.players[b.owner];
    // The carrier keeps the ball: a stiff spring pins it just ahead of his running foot, so the
    // ball rolls with him instead of being dropped or left behind.
    const tx = p.x + Math.cos(p.yaw) * 0.55;
    const tz = p.z + Math.sin(p.yaw) * 0.55;
    const k = 120;
    const c = 15;
    const ax = (tx - b.x) * k - b.vx * c;
    const az = (tz - b.z) * k - b.vz * c;
    b.vx += clamp(ax, -220, 220) * dt;
    b.vz += clamp(az, -220, 220) * dt;
    b.x += b.vx * dt;
    b.z += b.vz * dt;
    // A hard turn can stretch the spring for one frame; pull the ball back in instead of
    // letting it break loose or snap somewhere else.
    const sx = b.x - p.x;
    const sz = b.z - p.z;
    const stretch = hypot(sx, sz);
    if (stretch > 1.6) {
      const f = 1.6 / stretch;
      b.x = p.x + sx * f;
      b.z = p.z + sz * f;
      b.vx *= 0.4;
      b.vz *= 0.4;
    }
    b.y = PITCH.ballR;
    b.vy = 0;
    b.shot = false;
    b.rolling += hypot(b.vx, b.vz) * dt;
    return;
  }

  // Free ball: gravity, air drag, curve (Magnus), bounce and rolling friction.
  b.vy -= PLAY.gravity * dt;
  const drag = Math.exp(-PLAY.airDrag * dt);
  b.vx *= drag;
  b.vz *= drag;
  b.vy *= drag;
  if (b.curveT > 0) {
    const cf = Math.exp(-0.9 * dt);
    b.vx += b.curveX * dt;
    b.vz += b.curveZ * dt;
    b.curveX *= cf;
    b.curveZ *= cf;
    b.curveT -= dt;
  }
  b.x += b.vx * dt;
  b.y += b.vy * dt;
  b.z += b.vz * dt;
  if (b.y <= PITCH.ballR) {
    b.y = PITCH.ballR;
    if (b.vy < -1.0) {
      b.vy = -b.vy * PLAY.bounce;
      b.vx *= 0.86;
      b.vz *= 0.86;
    } else {
      b.vy = 0;
    }
  }
  if (b.y <= PITCH.ballR + 0.015) {
    const sp = hypot(b.vx, b.vz);
    if (sp > 0.001) {
      const ns = Math.max(0, sp - PLAY.rollDecel * dt);
      b.vx *= ns / sp;
      b.vz *= ns / sp;
    }
    b.rolling += sp * dt;
  }
  if (b.lockT > 0) {
    b.lockT = Math.max(0, b.lockT - dt);
    if (b.lockT === 0) b.lockedTo = -1;
  }
}

function keeperSave(s: MatchState, k: Player): boolean {
  const b = s.ball;
  const dz = b.z - k.z;
  const dx = b.x - k.x;
  const reach = PLAY.gkReach + Math.abs(k.dive) * 1.2;
  if (b.y > PLAY.gkCatchH) return false;
  if (Math.abs(dz) > reach) return false;
  if (Math.abs(dx) > 1.15) return false;
  const speed = hypot(b.vx, b.vz);
  const cleanCatch = speed < 13 && Math.abs(dz) < 0.8 && b.y < 1.9 && b.vy < 3;
  if (cleanCatch) {
    b.x = k.x;
    b.z = k.z;
    giveBall(s, k.id);
    pushEvent(s, "save", "الحارس استلم الكورة", k.team);
    return true;
  }
  // Parry: punch the ball away from goal and out of the danger zone (no position snap).
  const dir = attackDir(k.team);
  const side = Math.sign(dz) || (rnd(s) < 0.5 ? -1 : 1);
  b.vx = dir * (3.2 + rnd(s) * 3.6) + b.vx * 0.12;
  b.vz = side * (2.6 + rnd(s) * 3.8) + b.vz * 0.15;
  b.vy = clamp(Math.abs(b.vy) * 0.35 + 2.6, 1.6, 6.5);
  b.curveX = 0;
  b.curveZ = 0;
  b.curveT = 0;
  b.lastTouch = k.id;
  b.lastTeam = k.team;
  b.passTo = -1;
  b.lockedTo = -1;
  b.lockT = 0.35;
  k.act = 3;
  k.actT = 0.45;
  s.saves[k.team] += 1;
  pushEvent(s, "save", "تصدية رائعة من الحارس!", k.team);
  return true;
}

function tryPickups(s: MatchState): void {
  const b = s.ball;
  if (b.owner != null) return;
  if (s.phase !== "play" && s.phase !== "penalty") return;
  // Just kicked or parried: the ball must travel before anyone can touch it again.
  if (b.lockT > 0 && b.lockedTo < 0) return;
  // During a soft dribble touch only the runner can take it.
  if (b.lockedTo >= 0 && b.lockT > 0) {
    const p = s.players[b.lockedTo];
    if (p && p.stun <= 0 && b.y < 1.05) {
      const d = hypot(b.x - p.x, b.z - p.z);
      if (d < PLAY.controlR + 0.35) giveBall(s, p.id);
    }
    return;
  }
  // The intended receiver gets first claim on the pass, so a pass is received by the man it was
  // played to (and an opponent standing in the lane can still cut it out).
  if (b.passTo >= 0) {
    const q = s.players[b.passTo];
    if (q && q.stun <= 0 && b.y < 1.35) {
      const dq = hypot(b.x - q.x, b.z - q.z);
      if (dq < PLAY.controlR + 0.45) {
        giveBall(s, q.id);
        return;
      }
    }
  }
  let best = -1;
  let bestD = 99;
  for (const p of s.players) {
    if (p.stun > 0) continue;
    const d = hypot(b.x - p.x, b.z - p.z);
    if (p.isKeeper) {
      if (d < PLAY.gkReach + Math.abs(p.dive) * 1.2 && b.y < PLAY.gkCatchH) {
        if (keeperSave(s, p)) return;
      }
      continue;
    }
    const r = PLAY.controlR + Math.min(0.35, hypot(p.vx, p.vz) * 0.03);
    if (d > r) continue;
    if (b.y > 1.05) continue;
    if (d < bestD) {
      bestD = d;
      best = p.id;
    }
  }
  if (best >= 0) giveBall(s, best);
}

function checkWoodworkAndGoal(s: MatchState): boolean {
  const b = s.ball;
  if (b.owner != null) return false;
  if (s.woodworkT > 0) return false;
  const postR = 0.085;

  for (const side of [1, -1] as const) {
    const gx = side * PITCH.halfL;
    // Segment crossing the goal plane between the previous and current position.
    const crossed = (b.prevX - gx) * (b.x - gx) <= 0 && b.prevX !== b.x;
    if (crossed) {
      const t = (gx - b.prevX) / (b.x - b.prevX);
      const zc = b.prevZ + (b.z - b.prevZ) * t;
      const yc = b.prevY + (b.y - b.prevY) * t;
      // Posts
      for (const zs of [1, -1] as const) {
        const pz = zs * PITCH.goalHalf;
        if (Math.abs(zc - pz) < postR + PITCH.ballR && yc < PITCH.goalH + 0.05) {
          b.vx = -b.vx * 0.58;
          b.vz = (zc >= pz ? 1 : -1) * 1.6 + b.vz * 0.25;
          b.vy = Math.max(b.vy, 1.2);
          b.x = b.prevX;
          b.z = zc + (zc >= pz ? 1 : -1) * (postR + PITCH.ballR + 0.02);
          b.curveT = 0;
          s.woodworkT = 0.4;
          pushEvent(s, "info", "الكورة في القائم!", b.lastTeam);
          return false;
        }
      }
      // Crossbar
      if (Math.abs(zc) < PITCH.goalHalf + postR && Math.abs(yc - PITCH.goalH) < postR + PITCH.ballR) {
        b.vx = -b.vx * 0.5;
        b.vy = -Math.abs(b.vy) * 0.5 - 1.4;
        b.x = b.prevX;
        b.z = zc;
        b.curveT = 0;
        s.woodworkT = 0.4;
        pushEvent(s, "info", "الكورة في العارضة!", b.lastTeam);
        return false;
      }
    }
    // Goal: the WHOLE ball must be over the goal line, inside the mouth.
    const overLine = side === 1 ? b.x - PITCH.ballR > gx : b.x + PITCH.ballR < gx;
    if (overLine && Math.abs(b.z) < PITCH.goalHalf && b.y < PITCH.goalH) {
      const team: 0 | 1 = side === 1 ? 0 : 1;
      if (s.phase === "play" || s.phase === "penalty") {
        scoreGoal(s, team);
        return true;
      }
    }
  }
  return false;
}

function checkOutOfBounds(s: MatchState): void {
  const b = s.ball;
  if (b.owner != null) return;
  if (s.phase !== "play" && s.phase !== "penalty") return;
  for (const side of [1, -1] as const) {
    const gx = side * PITCH.halfL;
    const over = side === 1 ? b.x - PITCH.ballR > gx : b.x + PITCH.ballR < gx;
    if (!over) continue;
    // Defending team at this goal:
    const defTeam: 0 | 1 = side === 1 ? 1 : 0;
    const last = b.lastTeam;
    if (last === defTeam) {
      // Corner to the attacking team
      const atk: 0 | 1 = (1 - defTeam) as 0 | 1;
      const cz = b.z >= 0 ? PITCH.halfW : -PITCH.halfW;
      const taker = nearestTo(s, atk, gx - attackDir(atk) * 1, cz, false);
      startSetPiece(s, "corner", atk, gx - attackDir(atk) * 0.35, cz - Math.sign(cz) * 0.35, taker);
    } else {
      const taker = keeperOf(s, defTeam).id;
      startSetPiece(s, "goalkick", defTeam, gx - attackDir(defTeam) * PITCH.sixDepth, 0, taker);
    }
    return;
  }
  if (Math.abs(b.z) - PITCH.ballR > PITCH.halfW) {
    const toTeam = (1 - b.lastTeam) as 0 | 1;
    const zx = b.z > 0 ? PITCH.halfW - 0.25 : -(PITCH.halfW - 0.25);
    const taker = nearestTo(s, toTeam, b.x, zx, false);
    startSetPiece(s, "throwin", toTeam, clamp(b.x, -PITCH.halfL + 1, PITCH.halfL - 1), zx, taker);
  }
}

// ---------------------------------------------------------------------------------------------
// Tackling

function tryTackle(s: MatchState, pid: number, targetPid: number, user: boolean): boolean {
  const p = s.players[pid];
  const o = s.players[targetPid];
  const b = s.ball;
  if (b.owner !== targetPid) return false;
  if (p.stun > 0 || p.tackleT > 0) return false;
  const dx = o.x - p.x;
  const dz = o.z - p.z;
  const d = hypot(dx, dz);
  if (d > PLAY.tackleR) return false;
  const l = d || 1;
  const align = (p.vx * dx + p.vz * dz) / l;
  const closing = clamp(align / 6, 0, 1);
  const distFactor = clamp(1.22 - (d - 0.4) / 1.6, 0.18, 0.95);
  const carrierSpeed = clamp(hypot(o.vx, o.vz) / 18, 0, 1);
  let chance = distFactor * (0.55 + 0.35 * closing + 0.2 * (1 - carrierSpeed));
  if (user) chance += 0.24;
  chance = clamp(chance, 0.12, 0.94);

  p.tackleT = PLAY.tackleCooldown;
  p.act = 3;
  p.actT = 0.3;

  if (s.userTeam === p.team) s.selectedDefender = p.id;
  if (rnd(s) < chance) {
    p.tackleT = 0.7;
    // The ball is already within tackling distance: hand it over instead of moving it.
    b.vx *= 0.2;
    b.vz *= 0.2;
    giveBall(s, pid);
    pushEvent(s, "tackle", user ? "قطع الكورة! تدخل ناجح" : "افتكاك ناجح", p.team);
    return true;
  }
  p.stun = 0.5;
  o.vx += (dx / l) * 0.9;
  o.vz += (dz / l) * 0.9;
  pushEvent(s, "tackle", "افتكاك فاشل", p.team);
  return false;
}

// ---------------------------------------------------------------------------------------------
// Match flow

function scoreGoal(s: MatchState, team: 0 | 1): void {
  s.score[team] += 1;
  s.scorer = s.ball.lastTouch >= 0 ? s.ball.lastTouch : team * 11 + 10;
  s.lastGoalTeam = team;
  s.possTeam = team;
  s.phase = "goal";
  s.phaseT = 0;
  s.penalty = null;
  s.setPiece = null;
  s.userTackle = null;
  s.selectedDefender = null;
  s.controlledId = null;
  const b = s.ball;
  b.owner = null;
  b.passTo = -1;
  b.lockedTo = -1;
  b.lockT = 0;
  b.vx *= 0.45;
  b.vz *= 0.45;
  b.curveT = 0;
  for (const p of s.players) {
    p.vx = 0;
    p.vz = 0;
    p.act = 0;
    p.actT = 0;
  }
  pushEvent(s, "goal", team === 0 ? "هدف للأحمر! ⚽" : "هدف للأزرق! ⚽", team);
}

function enterHalftime(s: MatchState): void {
  s.phase = "halftime";
  s.phaseT = 0;
  s.penalty = null;
  s.setPiece = null;
  s.userTackle = null;
  s.selectedDefender = null;
  s.controlledId = null;
  s.ball.owner = null;
  for (const p of s.players) {
    p.vx = 0;
    p.vz = 0;
  }
  pushEvent(s, "whistle", "نهاية الشوط الأول");
}

function enterFulltime(s: MatchState): void {
  s.phase = "fulltime";
  s.phaseT = 0;
  s.penalty = null;
  s.setPiece = null;
  s.userTackle = null;
  s.selectedDefender = null;
  s.controlledId = null;
  s.ball.owner = null;
  for (const p of s.players) {
    p.vx = 0;
    p.vz = 0;
  }
  pushEvent(s, "whistle", "نهاية الماتش");
}

export function formatClock(s: MatchState): string {
  const total = clamp(Math.floor(s.clock), 0, TIMING.halfClock * 2);
  const mm = Math.floor(total / 60);
  const ss = total % 60;
  return `${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")}`;
}

type TeamCtx = {
  chase: [number, number];
  presser: [number, number];
  cover: [number, number];
  /** The one player whose job is to run onto the moving ball (pass receiver / loose-ball chaser). */
  runner: number;
};

function buildContext(s: MatchState): TeamCtx {
  const b = s.ball;
  const ctx: TeamCtx = { chase: [-1, -1], presser: [-1, -1], cover: [-1, -1], runner: -1 };
  const owner = b.owner != null ? s.players[b.owner] : null;
  // The intended receiver is decided once, for the whole pitch, not per team: otherwise the
  // defending team's chaser overwrote it and the pass was never actually met by its target.
  if (owner == null) {
    if (b.passTo >= 0) ctx.runner = b.passTo;
    else if (b.lockedTo >= 0 && b.lockT > 0) ctx.runner = b.lockedTo;
  }
  // Nearest to the ball (or the predicted intercept) per team.
  for (const team of [0, 1] as const) {
    let c1 = -1;
    let c1d = Infinity;
    let c2 = -1;
    let c2d = Infinity;
    let p1 = -1;
    let p1d = Infinity;
    let p2 = -1;
    let p2d = Infinity;
    const isPassTeam = owner == null && b.passTo >= 0 && s.players[b.passTo].team === team;
    for (const p of s.players) {
      if (p.team !== team || p.isKeeper) continue;
      const ref = owner && owner.team !== team ? owner : b;
      const dPress = hypot(p.x - (ref.x + ref.vx * 0.15), p.z - (ref.z + ref.vz * 0.15));
      if (dPress < p1d) {
        p2 = p1;
        p2d = p1d;
        p1 = p.id;
        p1d = dPress;
      } else if (dPress < p2d) {
        p2 = p.id;
        p2d = dPress;
      }
      if (!isPassTeam && (owner == null || owner.team === team)) {
        // Only one chaser per team when the ball is loose.
        const ip = owner == null ? interceptPoint(s, p) : { x: ref.x, z: ref.z };
        const d = hypot(p.x - ip.x, p.z - ip.z);
        if (d < c1d) {
          c2 = c1;
          c2d = c1d;
          c1 = p.id;
          c1d = d;
        } else if (d < c2d) {
          c2 = p.id;
          c2d = d;
        }
      }
    }
    ctx.presser[team] = p1;
    ctx.cover[team] = p2;
    ctx.chase[team] = c1;
    void c2;
  }
  // A loose ball nobody was named for: the closest player from either side goes for it.
  if (owner == null && ctx.runner < 0) {
    let best = -1;
    let bestD = Infinity;
    for (const p of s.players) {
      if (p.isKeeper) continue;
      const d = hypot(p.x - b.x, p.z - b.z);
      if (d < bestD) {
        bestD = d;
        best = p.id;
      }
    }
    ctx.runner = best;
  }
  return ctx;
}

function pressureFactor(s: MatchState, owner: Player): number {
  let minD = Infinity;
  for (const q of s.players) {
    if (q.team === owner.team || q.isKeeper) continue;
    const d = hypot(q.x - owner.x, q.z - owner.z);
    if (d < minD) minD = d;
  }
  if (minD < 2.3) return 0.8;
  if (minD < 4) return 0.92;
  return 1;
}

export function advance(s: MatchState, dtRaw: number): void {
  const dt = Math.min(0.05, Math.max(0.0001, dtRaw));
  const b = s.ball;
  if (s.actLockT > 0) s.actLockT = Math.max(0, s.actLockT - dt);
  if (s.shotT < 10) s.shotT += dt;

  // Clock only runs while the ball is in play / restarting.
  const waiting = s.phase === "play" && s.turn === "wait" && b.owner != null;
  if (!waiting && (s.phase === "play" || s.phase === "kickoff" || s.phase === "setpiece" || s.phase === "penalty")) {
    s.clock = Math.min(s.clock + dt * TIMING.clockRate, TIMING.halfClock * 2);
  }
  if (s.clock >= TIMING.halfClock * 2 && s.phase !== "fulltime") {
    enterFulltime(s);
    return;
  }

  s.phaseT += dt;
  if (s.woodworkT > 0) s.woodworkT = Math.max(0, s.woodworkT - dt);

  switch (s.phase) {
    case "kickoff":
      if (s.phaseT >= TIMING.settle) {
        giveBall(s, s.kickoffTaker);
      }
      return;

    case "goal": {
      // Ball settles in the net while players celebrate.
      moveBall(s, dt);
      for (const p of s.players) {
        if (p.actT > 0) p.actT -= dt;
      }
      if (s.phaseT >= TIMING.goalPause) {
        if (s.half === 1 && s.clock >= TIMING.halfClock - 2) enterHalftime(s);
        else setupKickoff(s, s.lastGoalTeam === 0 ? 1 : 0);
      }
      return;
    }

    case "halftime":
      if (s.phaseT >= TIMING.halfPause) {
        s.half = 2;
        setupKickoff(s, 1);
      }
      return;

    case "fulltime":
      return;

    case "setpiece": {
      const sp = s.setPiece;
      if (!sp) return;
      const taker = s.players[sp.taker];
      // Walk the taker to the ball, then take it.
      const dir = attackDir(sp.team);
      const tx = clamp(sp.x - dir * 0.72, -PITCH.halfL + 0.4, PITCH.halfL - 0.4);
      const tz = clamp(sp.z, -PITCH.halfW + 0.5, PITCH.halfW - 0.5);
      steer(taker, tx, tz, taker.pace * 0.8, dt);
      if (s.phaseT >= TIMING.settle && hypot(taker.x - b.x, taker.z - b.z) < 1.6) {
        s.setPiece = null;
        giveBall(s, sp.taker);
      } else if (s.phaseT > TIMING.settle + 1.4) {
        s.setPiece = null;
        giveBall(s, sp.taker);
      }
      return;
    }

    case "penalty": {
      const pen = s.penalty;
      if (!pen) return;
      // Keeper moves on the line. The AI taker strikes after the settle pause; the user's
      // penalty waits for the drag, so the taker can pick his corner.
      const gk = keeperOf(s, (1 - pen.team) as 0 | 1);
      steer(gk, gk.x, clamp(b.z * 0.3, -1, 1), PLAY.gkSpeed, dt);
      if (pen.team !== s.userTeam && s.phaseT >= TIMING.penaltySettle) {
        const aim = chooseAim(s, pen.taker, true);
        aim.penalty = true;
        kick(s, pen.taker, aim);
      }
      return;
    }

    case "play":
      break;
  }

  // ------------------------------ live play ------------------------------
  let owner = b.owner != null ? s.players[b.owner] : null;

  // Turn-based flow: while the game waits, everybody stands still. The user's carrier waits for
  // the drawn line; a blue carrier (or any keeper) takes a moment and then plays it himself.
  if (s.turn === "wait") {
    if (!owner) {
      s.turn = "move";
      s.turnT = 0;
    } else {
      for (const p of s.players) {
        if (p.actT > 0) p.actT = Math.max(0, p.actT - dt);
      }
      if (owner.team === s.userTeam && !owner.isKeeper) return;
      s.turnT += dt;
      if (s.turnT < TIMING.aiThink) return;
      kick(s, owner.id, chooseAim(s, owner.id, false));
      owner = b.owner != null ? s.players[b.owner] : null;
    }
  }
  s.turnT += dt;

  const ctx = buildContext(s);
  const oppHasBall = owner != null && owner.team !== s.userTeam;
  const ourBall = owner != null && owner.team === s.userTeam;

  // Which red player the user is controlling: the carrier, or the man closest to the ball when
  // defending (so the tackle drag and the on-pitch ring always have a target).
  if (ourBall && owner) {
    s.controlledId = owner.id;
  } else if (oppHasBall) {
    if (s.selectedDefender != null) s.controlledId = s.selectedDefender;
    else {
      let best = -1;
      let bestD = Infinity;
      for (const p of s.players) {
        if (p.team !== s.userTeam || p.isKeeper) continue;
        const d = hypot(p.x - b.x, p.z - b.z);
        if (d < bestD) {
          bestD = d;
          best = p.id;
        }
      }
      s.controlledId = best >= 0 ? best : null;
    }
  } else {
    s.controlledId = null;
  }

  // User tackle intent: the chosen defender sprints to intercept the carrier.
  if (s.userTackle) {
    const ut = s.userTackle;
    ut.t -= dt;
    if (ut.t <= 0 || !oppHasBall || ut.pid === b.owner) {
      s.userTackle = null;
    }
  }

  // Update every player.
  for (const p of s.players) {
    if (p.actT > 0) p.actT = Math.max(0, p.actT - dt);
    if (p.tackleT > 0) p.tackleT = Math.max(0, p.tackleT - dt);
    if (p.stun > 0) {
      p.stun = Math.max(0, p.stun - dt);
      p.vx *= Math.exp(-8 * dt);
      p.vz *= Math.exp(-8 * dt);
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      continue;
    }
    if (p.isKeeper) {
      updateKeeper(s, p, dt);
      continue;
    }
    const dir = attackDir(p.team);
    let tgt: { x: number; z: number };
    let speed = p.pace;

    if (p.id === ctx.runner && !(ourBall && owner?.id === p.id)) {
      // Run onto the pass / dribble touch / loose ball.
      tgt = interceptPoint(s, p);
      speed = p.pace * 1.06;
    } else if (owner && owner.id === p.id) {
      tgt = dribblePoint(s, p);
      speed = p.pace * PLAY.dribbleSpeedMul * pressureFactor(s, owner);
    } else if (oppHasBall && owner) {
      const ut = s.userTackle;
      const isUserPick = ut != null && ut.pid === p.id;
      if (isUserPick) {
        // Drive toward the point facing the opponent's run, biased by the drag direction.
        tgt = {
          x: clamp(owner.x + owner.vx * 0.24 + ut.dirX * 0.7, -PITCH.halfL, PITCH.halfL),
          z: clamp(owner.z + owner.vz * 0.24 + ut.dirZ * 0.7, -PITCH.halfW, PITCH.halfW),
        };
        speed = p.pace * 1.14;
      } else if (ctx.presser[p.team] === p.id) {
        tgt = { x: owner.x + owner.vx * 0.18, z: owner.z + owner.vz * 0.18 };
        speed = p.pace * 1.08;
      } else if (ctx.cover[p.team] === p.id) {
        // Cover: sit goal-side between the carrier and our goal.
        const gx = -dir * PITCH.halfL;
        const ax = gx - owner.x;
        const az = 0 - owner.z;
        const al = hypot(ax, az) || 1;
        tgt = { x: owner.x + (ax / al) * 4.2, z: owner.z + (az / al) * 4.2 };
        speed = p.pace * 0.98;
      } else {
        tgt = shapeTarget(s, p, false);
      }
    } else if (!owner) {
      if (ctx.chase[p.team] === p.id) {
        tgt = interceptPoint(s, p);
        speed = p.pace * 1.08;
      } else {
        tgt = shapeTarget(s, p, b.lastTeam === p.team);
      }
    } else {
      tgt = shapeTarget(s, p, ourBall);
    }

    steer(p, tgt.x, tgt.z, speed, dt);
  }

  // AI / auto pressing tackles: defend the carrier with real resistance.
  if (oppHasBall && owner) {
    const carrier = owner;
    for (const team of [0, 1] as const) {
      if (team === carrier.team) continue;
      const pid = ctx.presser[team];
      if (pid < 0) continue;
      const p = s.players[pid];
      if (p.stun > 0 || p.tackleT > 0) continue;
      const d = hypot(carrier.x - p.x, carrier.z - p.z);
      if (d > PLAY.tackleR) continue;
      // The user's selected defender gets a short timing-driven, higher-quality attempt.
      const isUserPick = s.userTackle != null && s.userTackle.pid === pid;
      const cool = p.tackleT > 0;
      if (cool) continue;
      if (team === s.userTeam && isUserPick) {
        const attempted = tryTackle(s, pid, carrier.id, true);
        s.userTackle = null;
        owner = b.owner != null ? s.players[b.owner] : null;
        if (attempted) break;
      } else if (rnd(s) < dt * (team === s.userTeam ? 7 : 5.5)) {
        tryTackle(s, pid, carrier.id, false);
        owner = b.owner != null ? s.players[b.owner] : null;
        if (s.phase !== "play") break;
      }
    }
  }
  if (s.phase !== "play") return;
  owner = b.owner != null ? s.players[b.owner] : null;

  // Physical separation prevents overlap / passing through each other.
  separate(s);

  // Ball physics, woodwork, goals, out-of-bounds, pickups.
  moveBall(s, dt);
  if (checkWoodworkAndGoal(s)) return;
  checkOutOfBounds(s);
  if (s.phase !== "play") return;
  tryPickups(s);

  // The movement window is over once somebody has the ball under control: stop and wait.
  if (s.phase === "play" && s.turn === "move" && s.turnT >= TIMING.moveWindow && b.owner != null) {
    s.turn = "wait";
    s.turnT = 0;
    s.userTackle = null;
    for (const p of s.players) {
      p.vx = 0;
      p.vz = 0;
    }
    b.vx = 0;
    b.vz = 0;
  }

  // Half-time when the clock reaches 45:00.
  if (s.half === 1 && s.clock >= TIMING.halfClock && s.phase === "play") {
    enterHalftime(s);
  }
}
