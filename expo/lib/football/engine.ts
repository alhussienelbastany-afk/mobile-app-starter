// Turn-based 11v11 football — pure rules and simulation, no react-native/three imports,
// so bun test can run it.
//
// The match plays in turns, like the mobile football games this is modelled on:
//
//   hold   — one team owns the ball and EVERY player stands still. The user picks the next pass
//            (or a shot); nothing moves until he does.
//   pass   — the ball travels to a spot in front of the receiver, who runs onto it. A pass takes
//            up to ~3 seconds, then the whole pitch freezes again.
//   shot   — the ball flies at goal and the keeper dives.
//   press  — a defender the user picked runs at the opponent on the ball to win it back.
//   settle — a short beat after the ball is controlled, then back to hold.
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
  /** Match-clock seconds in a half (45 minutes). */
  halfClock: 2700,
  /** Match seconds per real second while the ball is live (turns are not timed). */
  clockRate: 12,
  goalPause: 2.2,
  halfPause: 2.0,
  /** Beat after a player controls the ball before the next turn starts. */
  settle: 0.3,
  /** Seconds both teams keep moving after a pass, then the whole pitch freezes again. */
  move: 3,
  /** How long the opponent holds the ball before it plays its own pass. */
  aiHold: 3.2,
} as const;

export const PLAY = {
  /** How close a receiver has to be to the ball to control it. */
  controlR: 1.7,
  /** Radius in which an opponent standing in the lane cuts the pass out. */
  interceptR: 1.95,
  /** Distance at which a pressing defender commits the tackle. */
  pressR: 1.55,
  tackleChance: 0.7,
  /** How fast a keeper slides across his line for a shot. */
  gkDiveSpeed: 3.7,
  gkReach: 1.1,
  /** A pass at full power covers ~3 s of flight. */
  passSpeed: 12,
  /** How quickly a ball rolled into space slows down (m/s²), used to pick the power for it. */
  rollDecel: 3.4,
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
  curveX: number;
  curveZ: number;
  curveT: number;
};

export type Phase = "kickoff" | "play" | "goal" | "setpiece" | "penalty" | "halftime" | "fulltime";

/** Whose move it is right now. */
export type Turn = "hold" | "move" | "shot" | "press" | "settle";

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

/** A ball in flight: a pass (with a receiver running onto it) or a shot at goal. */
export type Flight = {
  kind: "pass" | "shot";
  team: 0 | 1;
  /** Player running onto the pass, or -1 for a ball played into space. */
  receiver: number;
  fromX: number;
  fromZ: number;
  toX: number;
  toZ: number;
  t: number;
  T: number;
  /** How high the ball lifts (metres). */
  arc: number;
  /** Polyline the ball follows (the line the user drew). Straight line when absent. */
  path?: { x: number; z: number }[];
  /** Cumulative arc length of `path`, so the flight can be sampled by distance. */
  cum?: number[];
};

export type Press = { defender: number; target: number };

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
  /** Whose move it is. */
  turn: Turn;
  turnT: number;
  /** Seconds left in the movement window that follows a pass. */
  moveT: number;
  /** Where each player (indexed by id) runs during that window. */
  runs: { x: number; z: number }[] | null;
  flight: Flight | null;
  press: Press | null;
  /** Countdown before the opponent plays its own pass. */
  aiT: number;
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
  /** The player the user is playing with right now: the carrier, or the picked defender. */
  controlledId: number | null;
  /** Short lock so the user cannot fire a second action on top of the first. */
  actLockT: number;
  /** Seconds since the last shot (drives the camera zoom-in). */
  shotT: number;
  /** Small cooldowns so woodwork events are not spammed. */
  woodworkT: number;
  /** Kicks the user has played this match — the level's star rating reads this. */
  userKicks: number;
};

export type Aim = {
  dirX: number;
  dirZ: number;
  power: number;
  /** Teammate to pass to, or null to kick the ball at goal / into space. */
  targetId: number | null;
  /** Where the drawn line ends: the ball is played to that point, teammate or not. */
  point?: { x: number; z: number };
  /** True for a shot at goal, false for a pass into space. */
  shot?: boolean;
  penalty?: boolean;
  /** Only dribble with the ball (kept for API compatibility). */
  hold?: boolean;
  /** -1..1 sideways bend of the ball path. */
  curve?: number;
};

export type PathPoint = { x: number; y: number; z: number };

export type KickPreview = {
  points: PathPoint[];
  targetId: number | null;
  shot: boolean;
  power: number;
};

/** Wide 4-4-2: the team is spread over the whole pitch so passes open up lanes. */
const FORM: { role: Role; u: number; v: number; num: number }[] = [
  { role: "GK", u: -49.5, v: 0, num: 1 },
  { role: "DF", u: -34, v: -26, num: 2 },
  { role: "DF", u: -37, v: -9, num: 4 },
  { role: "DF", u: -37, v: 9, num: 5 },
  { role: "DF", u: -34, v: 26, num: 3 },
  { role: "MF", u: -12, v: -29, num: 6 },
  { role: "MF", u: -15, v: -10, num: 8 },
  { role: "MF", u: -15, v: 10, num: 7 },
  { role: "MF", u: -12, v: 29, num: 11 },
  { role: "FW", u: -1, v: -13, num: 9 },
  { role: "FW", u: -1, v: 13, num: 10 },
];

const PACE: Record<Role, number> = { GK: 5.6, DF: 6.9, MF: 7.2, FW: 7.6 };

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const hypot = Math.hypot;
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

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
    phase: "play",
    phaseT: 0,
    turn: "hold",
    turnT: 0,
    moveT: 0,
    runs: null,
    flight: null,
    press: null,
    aiT: TIMING.aiHold,
    penalty: null,
    setPiece: null,
    kickoffTeam: 0,
    kickoffTaker: 0,
    events: [],
    eventSeq: 0,
    possTeam: 0,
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
    userKicks: 0,
  };
  for (const team of [0, 1] as const) {
    FORM.forEach((f, i) => {
      const id = team * 11 + i;
      const dir = attackDir(team);
      s.players.push({
        id,
        team,
        role: f.role,
        isKeeper: f.role === "GK",
        num: f.num,
        baseU: f.u,
        baseV: f.v,
        x: f.u * dir,
        z: f.v * dir,
        vx: 0,
        vz: 0,
        yaw: dir === 1 ? 0 : Math.PI,
        pace: PACE[f.role] + (rnd(s) - 0.5) * 0.4,
        stun: 0,
        thinkT: 0,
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
  pushEvent(s, "info", "بداية الماتش — دورك بالكرة");
  return s;
}

// ---------------------------------------------------------------------------------------------
// Restarts

export function setupKickoff(s: MatchState, team: 0 | 1): void {
  const takerId = team * 11 + 10;
  for (const p of s.players) {
    const dir = attackDir(p.team);
    const isTaker = p.id === takerId;
    p.x = isTaker ? -0.7 * dir : p.baseU * dir;
    p.z = isTaker ? 0.5 * dir : p.baseV * dir;
    p.vx = 0;
    p.vz = 0;
    p.yaw = dir === 1 ? 0 : Math.PI;
    p.stun = 0;
    p.tackleT = 0;
    p.thinkT = 0;
    p.carryT = 0;
    p.dive = 0;
    p.diveT = 0;
    p.guessT = 0;
    p.act = 0;
    p.actT = 0;
  }
  s.phase = "play";
  s.phaseT = 0;
  s.penalty = null;
  s.setPiece = null;
  s.userTackle = null;
  s.selectedDefender = null;
  s.controlledId = null;
  s.actLockT = 0;
  s.shotT = 0;
  s.kickoffTeam = team;
  s.kickoffTaker = takerId;
  const b = s.ball;
  const t = s.players[takerId];
  b.x = t.x;
  b.z = t.z;
  b.y = PITCH.ballR;
  b.vx = 0;
  b.vy = 0;
  b.vz = 0;
  b.prevX = b.x;
  b.prevZ = b.z;
  b.prevY = b.y;
  b.passTo = -1;
  b.lockedTo = -1;
  b.lockT = 0;
  b.curveX = 0;
  b.curveZ = 0;
  b.curveT = 0;
  b.shot = false;
  b.owner = takerId;
  b.lastTouch = takerId;
  b.lastTeam = team;
  s.possTeam = team;
  s.turn = "hold";
  s.turnT = 0;
  s.moveT = 0;
  s.runs = null;
  s.flight = null;
  s.press = null;
  s.aiT = TIMING.aiHold;
  if (team === s.userTeam) s.controlledId = takerId;
}

/** Hands possession to a player without ending the turn he is in. */
function takeBall(s: MatchState, pid: number): void {
  const p = s.players[pid];
  const b = s.ball;
  b.owner = pid;
  b.passTo = -1;
  b.lockedTo = -1;
  b.lockT = 0;
  b.curveX = 0;
  b.curveZ = 0;
  b.curveT = 0;
  b.shot = false;
  b.lastTouch = pid;
  b.lastTeam = p.team;
  b.vx = 0;
  b.vy = 0;
  b.vz = 0;
  b.y = PITCH.ballR;
  b.x = p.x;
  b.z = p.z;
  p.vx = 0;
  p.vz = 0;
  p.stun = 0;
  p.act = 4;
  p.actT = 0.26;
  s.possTeam = p.team;
  s.flight = null;
  s.press = null;
  s.userTackle = null;
  s.controlledId = p.team === s.userTeam ? pid : null;
}

/** Puts the ball at a player's feet and hands him the next turn. */
function giveBall(s: MatchState, pid: number): void {
  takeBall(s, pid);
  s.turn = "settle";
  s.turnT = TIMING.settle;
  s.selectedDefender = null;
  s.aiT = TIMING.aiHold;
  s.runs = null;
  s.moveT = 0;
}

/** Keeps the ball at the carrier's feet, just in front of him. */
function ballAtFeet(b: Ball, p: Player): void {
  b.x = p.x + Math.cos(p.yaw) * 0.42;
  b.z = p.z + Math.sin(p.yaw) * 0.42;
  b.y = PITCH.ballR;
}

// ---------------------------------------------------------------------------------------------
// Passing and shooting

/** Distance a player is from the straight line between two points. */
function laneDistance(ax: number, az: number, bx: number, bz: number, px: number, pz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz;
  if (len2 < 0.0001) return hypot(px - ax, pz - az);
  const k = clamp(((px - ax) * dx + (pz - az) * dz) / len2, 0, 1);
  return hypot(px - (ax + dx * k), pz - (az + dz * k));
}

/**
 * The pass options for the man on the ball: every teammate, with `open` = how clear the lane is
 * (1 = nobody near it, 0 = an opponent stands on it).
 */
export function passOptions(
  s: MatchState,
  takerId: number,
): { id: number; x: number; z: number; open: number; d: number }[] {
  const t = s.players[takerId];
  if (!t) return [];
  const out: { id: number; x: number; z: number; open: number; d: number }[] = [];
  for (const q of s.players) {
    if (q.team !== t.team || q.id === takerId) continue;
    const d = hypot(q.x - t.x, q.z - t.z);
    if (d < 3) continue;
    let open = 1;
    for (const o of s.players) {
      if (o.team === t.team) continue;
      const perp = laneDistance(t.x, t.z, q.x, q.z, o.x, o.z);
      if (perp < 3) open = Math.min(open, perp / 3);
    }
    out.push({ id: q.id, x: q.x, z: q.z, open, d });
  }
  return out;
}

/** Starts a pass: the ball travels to a spot in front of the receiver, who runs onto it. */
export function startPass(s: MatchState, passerId: number, targetId: number, power: number): void {
  const passer = s.players[passerId];
  const q = s.players[targetId];
  if (!passer || !q) return;
  const b = s.ball;
  const dx = q.x - b.x;
  const dz = q.z - b.z;
  const dist = hypot(dx, dz) || 1;
  const ux = dx / dist;
  const uz = dz / dist;
  // Played into the space in front of the receiver so he has to run onto it.
  const lead = clamp(dist * (0.06 + power * 0.1), 1, 6);
  const toX = clamp(q.x + ux * lead, -PITCH.halfL + 1.2, PITCH.halfL - 1.2);
  const toZ = clamp(q.z + uz * lead, -PITCH.halfW + 1.2, PITCH.halfW - 1.2);
  startPassToPoint(s, passerId, targetId, toX, toZ, power);
}

/**
 * Plays the ball to any point on the pitch: the line the user drew. `targetId` is the teammate
 * meant to run onto it (-1 when the line ends in empty grass nobody is close to).
 */
export function startPassToPoint(
  s: MatchState,
  passerId: number,
  targetId: number,
  toX: number,
  toZ: number,
  power: number,
): void {
  const passer = s.players[passerId];
  if (!passer) return;
  const b = s.ball;
  const d2 = hypot(toX - b.x, toZ - b.z) || 1;
  // A longer ball hangs a little longer, but never so long that the turn loses its shape.
  const T = clamp(d2 / 20, 0.45, 2.8);

  for (const p of s.players) {
    p.vx = 0;
    p.vz = 0;
  }
  s.flight = {
    kind: "pass",
    team: passer.team,
    receiver: targetId,
    fromX: b.x,
    fromZ: b.z,
    toX,
    toZ,
    t: 0,
    T,
    arc: clamp(d2 * 0.012 * (0.4 + power), 0, 1.4),
  };
  s.turn = "move";
  s.turnT = 0;
  s.moveT = TIMING.move;
  // Both teams run for three seconds, then the pitch freezes until the next pass.
  setupRuns(s, passer.team, toX, toZ, targetId);
  b.owner = null;
  b.passTo = targetId;
  b.shot = false;
  b.lastTouch = passerId;
  b.lastTeam = passer.team;
  passer.act = 1;
  passer.actT = 0.34;
  passer.yaw = Math.atan2(toZ - b.z, toX - b.x);
  s.controlledId = null;
  s.selectedDefender = null;
}

/**
 * Free kick into space: the ball rolls to exactly where the drawn line ended — the corner, the
 * flank, behind the defence — and whoever of the passer's team is nearest chases it down.
 */
export function startSpacePass(s: MatchState, passerId: number, x: number, z: number, power: number): void {
  const passer = s.players[passerId];
  if (!passer) return;
  const toX = clamp(x, -PITCH.halfL + 1.2, PITCH.halfL - 1.2);
  const toZ = clamp(z, -PITCH.halfW + 1.2, PITCH.halfW - 1.2);
  let receiver = -1;
  let bestD = 10;
  for (const q of s.players) {
    if (q.team !== passer.team || q.id === passerId || q.isKeeper) continue;
    const d = hypot(q.x - toX, q.z - toZ);
    if (d < bestD) {
      bestD = d;
      receiver = q.id;
    }
  }
  startPassToPoint(s, passerId, receiver, toX, toZ, power);
}

/** Cumulative arc length of a drawn polyline, so a flight can be sampled by distance. */
function cumulativeLength(pts: { x: number; z: number }[]): number[] {
  const cum = [0];
  for (let i = 1; i < pts.length; i += 1) {
    cum.push(cum[i - 1] + hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
  }
  return cum;
}

/**
 * Plays the ball along the exact line the user drew with his finger. The ball follows the
 * polyline, the man nearest the end of the line runs onto it, and both teams get the movement
 * window. A line that ends in the goal mouth is a shot.
 */
export function startDrawnKick(
  s: MatchState,
  passerId: number,
  pts: { x: number; z: number }[],
  _curl = 0,
  power = 0.5,
): boolean {
  if (s.phase !== "play" || s.turn !== "hold") return false;
  const passer = s.players[passerId];
  if (!passer || pts.length < 2) return false;
  const b = s.ball;
  // The line always starts at the ball, even when the finger started a little way off it.
  const path = hypot(pts[0].x - b.x, pts[0].z - b.z) > 0.6 ? [{ x: b.x, z: b.z }, ...pts] : pts.slice();
  const end = path[path.length - 1];
  const cum = cumulativeLength(path);
  const total = cum[cum.length - 1] || 1;
  const dir = attackDir(passer.team);
  const inGoal =
    Math.abs(end.z) < PITCH.goalHalf + 0.6 &&
    (end.x - b.x) * dir > 2 &&
    Math.abs(PITCH.halfL * dir - end.x) < 4.5;
  // A long, fast flick leaves the foot much harder than a short slow one.
  const pw = clamp(power, 0.15, 1);

  for (const p of s.players) {
    p.vx = 0;
    p.vz = 0;
  }
  s.userKicks += 1;
  passer.act = inGoal ? 2 : 1;
  passer.actT = 0.34;
  passer.yaw = Math.atan2(end.z - b.z, end.x - b.x);
  s.controlledId = null;
  s.selectedDefender = null;
  b.owner = null;
  b.lastTouch = passerId;
  b.lastTeam = passer.team;
  b.shot = inGoal;
  b.curveX = 0;
  b.curveZ = 0;
  b.curveT = 0;

  if (inGoal) {
    s.shots[passer.team] += 1;
    // A hammered shot travels 20–42 m/s, so it arrives before the keeper can set himself.
    const shotSpeed = 20 + pw * 22;
    const T = clamp(total / shotSpeed, 0.16, 1.3);
    s.flight = {
      kind: "shot",
      team: passer.team,
      receiver: -1,
      fromX: b.x,
      fromZ: b.z,
      toX: end.x,
      toZ: clamp(end.z, -(PITCH.goalHalf - 0.3), PITCH.goalHalf - 0.3),
      t: 0,
      T,
      // Harder shots stay low and skid; a gentle flick lifts over the grass.
      arc: clamp(0.5 - pw * 0.32 + total * 0.004, 0.1, 1.2),
      path,
      cum,
    };
    s.turn = "shot";
    b.passTo = -1;
    s.shotT = 0;
    return true;
  }

  // Receiver: the teammate nearest the end of the line (not the passer).
  let receiver = -1;
  let bestD = 9;
  for (const q of s.players) {
    if (q.team !== passer.team || q.id === passerId) continue;
    const d = hypot(q.x - end.x, q.z - end.z) + (q.isKeeper ? 3 : 0);
    if (d < bestD) {
      bestD = d;
      receiver = q.id;
    }
  }

  // The pass leaves the foot at 8–32 m/s depending on the drag, instead of one fixed speed.
  const T = clamp(total / (8 + pw * 24), 0.28, 2.8);
  s.flight = {
    kind: "pass",
    team: passer.team,
    receiver,
    fromX: b.x,
    fromZ: b.z,
    toX: end.x,
    toZ: end.z,
    t: 0,
    T,
    arc: clamp(total * 0.02 * (1.15 - pw), 0, 1.2),
    path,
    cum,
  };
  s.turn = "move";
  s.turnT = 0;
  // Both teams run for three seconds, then the pitch freezes until the next drawn line.
  s.moveT = Math.max(TIMING.move, T + 0.6);
  setupRuns(s, passer.team, end.x, end.z, receiver);
  b.passTo = receiver;
  return true;
}

/** Starts a shot (or a long clearance into space when the drag does not point at the goal). */
function startShot(s: MatchState, shooterId: number, dirX: number, dirZ: number, power: number): void {
  const p = s.players[shooterId];
  if (!p) return;
  const b = s.ball;
  const dir = attackDir(p.team);
  const gx = PITCH.halfL * dir;
  const len = hypot(dirX, dirZ) || 1;
  const ux = dirX / len;
  const uz = dirZ / len;

  for (const q of s.players) {
    q.vx = 0;
    q.vz = 0;
  }
  p.act = 2;
  p.actT = 0.34;
  p.yaw = Math.atan2(uz, ux);
  s.controlledId = null;
  s.selectedDefender = null;
  s.shots[p.team] += 1;

  // A long ball from the halfway line is a clearance, not a shot.
  const towardGoal = ux * dir > 0.25 && (gx - b.x) * dir > 0 && Math.hypot(gx - b.x, b.z) < 42;
  if (towardGoal) {
    const t = (gx - b.x) / ux;
    const crossZ = b.z + uz * t;
    const toZ = clamp(crossZ, -(PITCH.goalHalf + 2.6), PITCH.goalHalf + 2.6);
    const dist = hypot(gx - b.x, toZ - b.z) || 1;
    const T = clamp(dist / (26 + power * 14), 0.22, 1.5);
    s.flight = {
      kind: "shot",
      team: p.team,
      receiver: -1,
      fromX: b.x,
      fromZ: b.z,
      toX: gx,
      toZ,
      t: 0,
      T,
      arc: clamp(0.25 + power * 1.15 + rnd(s) * 0.5, 0.2, 1.9),
    };
    s.turn = "shot";
    b.owner = null;
    b.passTo = -1;
    b.shot = true;
    b.lastTouch = shooterId;
    b.lastTeam = p.team;
    s.shotT = 0;
    return;
  }

  // Clearance / through ball into space.
  const dist = clamp(power * 26, 10, 30);
  const toX = clamp(b.x + ux * dist, -PITCH.halfL + 1, PITCH.halfL - 1);
  const toZ = clamp(b.z + uz * dist, -PITCH.halfW + 1, PITCH.halfW - 1);
  const d2 = hypot(toX - b.x, toZ - b.z) || 1;
  s.flight = {
    kind: "pass",
    team: p.team,
    receiver: -1,
    fromX: b.x,
    fromZ: b.z,
    toX,
    toZ,
    t: 0,
    T: clamp(d2 / 16, 0.6, 2.6),
    arc: clamp(power * 1.6, 0, 2.2),
  };
  s.turn = "move";
  s.turnT = 0;
  s.moveT = TIMING.move;
  setupRuns(s, p.team, toX, toZ, -1);
  b.owner = null;
  b.passTo = -1;
  b.shot = false;
  b.lastTouch = shooterId;
  b.lastTeam = p.team;
}

/** An opponent standing in the lane cuts the pass out. */
function checkIntercept(s: MatchState): boolean {
  const f = s.flight;
  if (!f || f.kind !== "pass" || f.t < 0.16) return false;
  const b = s.ball;
  let best: Player | null = null;
  let bestD: number = PLAY.interceptR;
  for (const p of s.players) {
    if (p.team === f.team) continue;
    const d = hypot(p.x - b.x, p.z - b.z);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  if (!best) return false;
  best.act = 3;
  best.actT = 0.32;
  // The cut-out keeps the movement window running: both teams finish their runs, then stop.
  takeBall(s, best.id);
  pushEvent(s, "tackle", best.team === s.userTeam ? "قطعت الكرة!" : "الخصم قطع الكرة", best.team);
  return true;
}

function resolveShot(s: MatchState, f: Flight): void {
  const dir = attackDir(f.team);
  const keeper = keeperOf(s, (1 - f.team) as 0 | 1);
  const b = s.ball;
  const z = f.toZ;
  const y = PITCH.ballR + f.arc;
  const onTarget = Math.abs(z) <= PITCH.goalHalf - 0.1 && y <= PITCH.goalH - 0.05;
  const keeperZ = keeper.z;
  const saved = onTarget && Math.abs(keeperZ - z) <= PLAY.gkReach;

  if (onTarget && !saved) {
    s.score[f.team] += 1;
    s.lastGoalTeam = f.team;
    s.scorer = b.lastTouch;
    s.phase = "goal";
    s.phaseT = 0;
    s.flight = null;
    s.turn = "settle";
    s.turnT = 0;
    b.shot = false;
    b.vx = 0;
    b.vz = 0;
    b.y = clamp(y, PITCH.ballR, PITCH.goalH - 0.1);
    pushEvent(s, "goal", f.team === 0 ? "هدف! للأحمر ⚽" : "هدف! للأزرق ⚽", f.team);
    return;
  }

  s.flight = null;
  b.shot = false;
  if (saved) {
    s.saves[keeper.team] += 1;
    keeper.act = 3;
    keeper.actT = 0.4;
    giveBall(s, keeper.id);
    pushEvent(s, "save", "تصدي الحارس!", keeper.team);
    return;
  }
  // Wide or over the bar: goal kick to the keeper.
  giveBall(s, keeper.id);
  pushEvent(s, "info", f.team === s.userTeam ? "الكرة بره" : "الخصم سدد بره");
}

// ---------------------------------------------------------------------------------------------
// Turn helpers

/** The user's player on the ball, or null when it is not his turn to pass. */
export function userCarrier(s: MatchState): Player | null {
  if (s.phase !== "play" || s.turn !== "hold") return null;
  const owner = s.ball.owner;
  if (owner == null) return null;
  const p = s.players[owner];
  return p && p.team === s.userTeam ? p : null;
}

/** The opponent holding the ball (the user has to defend). */
export function opponentCarrier(s: MatchState): Player | null {
  if (s.phase !== "play" || s.turn !== "hold") return null;
  const owner = s.ball.owner;
  if (owner == null) return null;
  const p = s.players[owner];
  return p && p.team !== s.userTeam ? p : null;
}

/** The user picks one of his own players (first tap when defending). */
export function selectDefender(s: MatchState, pid: number): boolean {
  const p = s.players[pid];
  if (!p || p.team !== s.userTeam || p.isKeeper) return false;
  if (s.phase !== "play" || s.turn !== "hold") return false;
  if (!opponentCarrier(s)) return false;
  s.selectedDefender = pid;
  s.controlledId = pid;
  return true;
}

/** The user sends the picked defender at the opponent on the ball. */
export function applyUserTackle(s: MatchState, defenderId: number, _dirX = 0, _dirZ = 0): boolean {
  if (s.phase !== "play" || s.turn !== "hold") return false;
  const carrier = opponentCarrier(s);
  if (!carrier) return false;
  const d = s.players[defenderId];
  if (!d || d.team !== s.userTeam || d.isKeeper) return false;
  s.press = { defender: defenderId, target: carrier.id };
  s.selectedDefender = defenderId;
  s.controlledId = defenderId;
  s.turn = "press";
  s.turnT = 0;
  return true;
}

export function applyUserAim(s: MatchState, aim: Aim): boolean {
  if (s.phase !== "play" || s.turn !== "hold") return false;
  const owner = s.ball.owner;
  if (owner == null) return false;
  const p = s.players[owner];
  if (p.team !== s.userTeam) return false;
  s.userKicks += 1;
  const power = clamp(aim.power, 0.15, 1);
  if (aim.targetId != null && s.players[aim.targetId]) {
    startPass(s, owner, aim.targetId, power);
  } else if (!aim.shot && aim.point) {
    // The line ended on open grass: play it exactly there.
    startSpacePass(s, owner, aim.point.x, aim.point.z, power);
  } else {
    startShot(s, owner, aim.dirX, aim.dirZ, power);
  }
  return true;
}

/**
 * Drops the ball at a chosen player's feet and hands the next turn over — the start of a level's
 * scenario (a corner, a free kick, a counter).
 */
export function startFrom(s: MatchState, carrierId: number): void {
  const p = s.players[carrierId];
  if (!p) return;
  takeBall(s, carrierId);
  s.phase = "play";
  s.phaseT = 0;
  s.turn = "hold";
  s.turnT = 0;
  s.moveT = 0;
  s.runs = null;
  s.flight = null;
  s.press = null;
  s.penalty = null;
  s.setPiece = null;
  s.selectedDefender = null;
  s.controlledId = p.team === s.userTeam ? carrierId : null;
  s.aiT = TIMING.aiHold;
  s.userKicks = 0;
}

/** Simple auto-policy used by tests and the idle AI: best open pass, otherwise shoot. */
export function chooseAim(s: MatchState, pid: number, _penalty = false): Aim {
  const p = s.players[pid];
  const dir = attackDir(p.team);
  const opts = passOptions(s, pid);
  let best: { id: number; open: number; d: number; x: number; z: number } | null = null;
  let bestScore = -Infinity;
  for (const o of opts) {
    const forward = (s.players[o.id].x - p.x) * dir;
    const score = o.open * 2 + forward * 0.06 - o.d * 0.01;
    if (score > bestScore) {
      bestScore = score;
      best = o;
    }
  }
  const goalX = PITCH.halfL * dir;
  if (!best || (goalX - p.x) * dir < 24) {
    const dx = goalX - s.ball.x;
    const dz = -s.ball.z * 0.4;
    const d = hypot(dx, dz) || 1;
    return { dirX: dx / d, dirZ: dz / d, power: 0.9, targetId: null };
  }
  return { dirX: s.players[best.id].x - s.ball.x, dirZ: s.players[best.id].z - s.ball.z, power: 0.6, targetId: best.id };
}

/** Points of the exact path a kick would take, for the on-screen guide. */
export function previewKick(s: MatchState, aim: Aim, takerId?: number | null): KickPreview {
  const b = s.ball;
  const taker = takerId != null ? s.players[takerId] : null;
  const dir = attackDir(taker?.team ?? s.userTeam);
  let toX = b.x + aim.dirX * 12;
  let toZ = b.z + aim.dirZ * 12;
  let shot = false;
  let arc = 0;

  if (aim.targetId != null && s.players[aim.targetId]) {
    const q = s.players[aim.targetId];
    const dx = q.x - b.x;
    const dz = q.z - b.z;
    const d = hypot(dx, dz) || 1;
    const lead = clamp(d * (0.06 + aim.power * 0.1), 1, 6);
    toX = clamp(q.x + (dx / d) * lead, -PITCH.halfL + 1.2, PITCH.halfL - 1.2);
    toZ = clamp(q.z + (dz / d) * lead, -PITCH.halfW + 1.2, PITCH.halfW - 1.2);
    arc = clamp(d * 0.012 * (0.4 + aim.power), 0, 1.4);
  } else if (!aim.shot && aim.point) {
    // Free line into space: the guide ends exactly under the finger.
    toX = clamp(aim.point.x, -PITCH.halfL + 1.2, PITCH.halfL - 1.2);
    toZ = clamp(aim.point.z, -PITCH.halfW + 1.2, PITCH.halfW - 1.2);
    arc = clamp(hypot(toX - b.x, toZ - b.z) * 0.012 * (0.4 + aim.power), 0, 1.4);
  } else {
    const len = hypot(aim.dirX, aim.dirZ) || 1;
    const ux = aim.dirX / len;
    const uz = aim.dirZ / len;
    const gx = PITCH.halfL * dir;
    if (ux * dir > 0.25 && (gx - b.x) * dir > 0) {
      const t = (gx - b.x) / ux;
      toX = gx;
      toZ = clamp(b.z + uz * t, -(PITCH.goalHalf + 2.6), PITCH.goalHalf + 2.6);
      shot = true;
      arc = clamp(0.25 + aim.power * 1.15, 0.2, 1.9);
    } else {
      toX = clamp(b.x + ux * clamp(aim.power * 26, 10, 30), -PITCH.halfL + 1, PITCH.halfL - 1);
      toZ = clamp(b.z + uz * clamp(aim.power * 26, 10, 30), -PITCH.halfW + 1, PITCH.halfW - 1);
      arc = clamp(aim.power * 1.6, 0, 2.2);
    }
  }

  const points: PathPoint[] = [];
  const n = 40;
  for (let i = 1; i <= n; i += 1) {
    const k = i / n;
    points.push({
      x: lerp(b.x, toX, k),
      z: lerp(b.z, toZ, k),
      y: PITCH.ballR + arc * Math.sin(Math.PI * k),
    });
  }
  return { points, targetId: aim.targetId, shot, power: aim.power };
}

export function formatClock(s: MatchState): string {
  const total = Math.max(0, Math.floor(s.clock));
  const mm = Math.floor(total / 60);
  const ss = total % 60;
  return `${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")}`;
}

// ---------------------------------------------------------------------------------------------
// The opponent's own turn

function aiAction(s: MatchState): void {
  const owner = s.ball.owner;
  if (owner == null) return;
  const c = s.players[owner];
  const dir = attackDir(c.team);
  const gx = PITCH.halfL * dir;
  const goalDist = hypot(gx - c.x, c.z);

  if (goalDist < 25 && rnd(s) < 0.5) {
    startShot(s, owner, gx - s.ball.x, -s.ball.z * 0.5, 0.55 + rnd(s) * 0.35);
    return;
  }

  const opts = passOptions(s, owner).filter((o) => o.open > 0.2 && s.players[o.id].isKeeper === false);
  if (!opts.length) {
    startShot(s, owner, gx - s.ball.x, -s.ball.z, 0.85);
    return;
  }
  opts.sort((a, b) => {
    const sa = (s.players[a.id].x - c.x) * dir * 0.1 + a.open * 2 - a.d * 0.02;
    const sb = (s.players[b.id].x - c.x) * dir * 0.1 + b.open * 2 - b.d * 0.02;
    return sb - sa;
  });
  const pick = opts[0];
  startPass(s, owner, pick.id, 0.5 + rnd(s) * 0.35);
}

// ---------------------------------------------------------------------------------------------
// Simulation

function ballAtFlight(s: MatchState, f: Flight): void {
  const k = clamp(f.t / f.T, 0, 1);
  const b = s.ball;
  b.prevX = b.x;
  b.prevZ = b.z;
  b.prevY = b.y;
  if (f.path && f.path.length > 1 && f.cum && f.cum.length === f.path.length) {
    // The drawn line: the ball travels along the polyline at constant speed, so it passes
    // through exactly the spots the finger passed through.
    const total = f.cum[f.cum.length - 1] || 1;
    // A struck ball leaves the foot at its fastest and loses pace as it travels; a shot keeps
    // far more of its speed than a rolled pass, which dies near the end of the line.
    const shape = f.kind === "shot" ? 1.08 : 1.45;
    const target = (1 - Math.pow(1 - k, shape)) * total;
    let i = 1;
    while (i < f.cum.length - 1 && f.cum[i] < target) i += 1;
    const a = f.path[i - 1];
    const c = f.path[i];
    const segLen = f.cum[i] - f.cum[i - 1] || 1e-6;
    const u = clamp((target - f.cum[i - 1]) / segLen, 0, 1);
    b.x = lerp(a.x, c.x, u);
    b.z = lerp(a.z, c.z, u);
    const sp = (total / f.T) * shape * Math.pow(Math.max(0, 1 - k), shape - 1);
    b.vx = ((c.x - a.x) / segLen) * sp;
    b.vz = ((c.z - a.z) / segLen) * sp;
  } else {
    b.x = lerp(f.fromX, f.toX, k);
    b.z = lerp(f.fromZ, f.toZ, k);
    b.vx = (f.toX - f.fromX) / f.T;
    b.vz = (f.toZ - f.fromZ) / f.T;
  }
  b.y = PITCH.ballR + f.arc * (f.kind === "shot" ? k : Math.sin(Math.PI * k));
  b.vy = f.kind === "shot" ? f.arc / f.T : (f.arc * Math.PI * Math.cos(Math.PI * k)) / f.T;
  b.rolling += Math.hypot(b.vx, b.vz) * 0.02;
}

/**
 * Assigns every player a run for the three-second movement window that follows a pass:
 * the receiver attacks the ball, his team pushes up to support, the other team drops and
 * slides toward the ball, and the closest defender goes to press it.
 */
function setupRuns(
  s: MatchState,
  passerTeam: 0 | 1,
  arrivalX: number,
  arrivalZ: number,
  receiver: number,
): void {
  const halfL = PITCH.halfL;
  const halfW = PITCH.halfW;
  const runs: { x: number; z: number }[] = [];

  for (const p of s.players) {
    // Everything is measured from the player's own goal line, so both teams keep their shape
    // whichever way they attack.
    const ownDir = attackDir(p.team);
    const ownGoal = -ownDir * halfL;
    const ballDepth = (arrivalX - ownGoal) * ownDir;
    const attacking = p.team === passerTeam;

    if (p.isKeeper) {
      runs.push({
        x: ownGoal + ownDir * 2.2,
        z: clamp(arrivalZ * 0.3, -PITCH.goalHalf + 0.6, PITCH.goalHalf - 0.6),
      });
      continue;
    }
    if (p.id === receiver) {
      runs.push({ x: arrivalX, z: arrivalZ });
      continue;
    }

    // How far up the pitch this player's line sits, relative to the ball.
    let depth: number;
    if (attacking) {
      // The team with the ball pushes up, but the back four stay behind it.
      if (p.role === "DF") depth = clamp(ballDepth - 20, 14, 50);
      else if (p.role === "MF") depth = clamp(ballDepth - 4, 24, 72);
      else depth = clamp(ballDepth + 14, 38, 94);
    } else {
      // Defending: drop between the ball and the goal, forwards stay as an outlet.
      if (p.role === "DF") depth = clamp(ballDepth - 11, 9, 34);
      else if (p.role === "MF") depth = clamp(ballDepth - 3, 17, 58);
      else depth = clamp(ballDepth + 13, 26, 82);
    }

    // Lateral shape: the block slides toward the ball's side, and the attack spreads wide.
    const slide = clamp((arrivalZ - p.baseV * ownDir) * 0.3, -8, 8);
    let z = p.baseV * ownDir + slide * (attacking ? 0.55 : 0.85);
    if (attacking && p.role === "FW") {
      // Forwards attack the channels, hugging their own touchline.
      const side = p.baseV >= 0 ? 1 : -1;
      z = side * clamp(Math.abs(p.baseV) + 14, 12, halfW - 7) + slide * 0.25;
    } else if (attacking && p.role === "MF" && Math.abs(p.baseV) > 20) {
      // Wide midfielders hold the flank.
      z = (p.baseV >= 0 ? 1 : -1) * (halfW - 8) + slide * 0.25;
    }

    let tx = clamp(ownGoal + ownDir * depth, -halfL + 3, halfL - 3);
    let tz = clamp(z, -halfW + 2.5, halfW - 2.5);
    // Never stand still: if the shape already puts him where he is, give him a few metres to cover.
    const away = hypot(tx - p.x, tz - p.z);
    if (away < 3.5) {
      const ax = away > 0.2 ? (tx - p.x) / away : ownDir;
      const az = away > 0.2 ? (tz - p.z) / away : (p.baseV >= 0 ? 1 : -1);
      tx = clamp(tx + ax * 4, -halfL + 3, halfL - 3);
      tz = clamp(tz + az * 4, -halfW + 2.5, halfW - 2.5);
    }
    runs.push({ x: tx, z: tz });
  }

  // The defender nearest the ball's landing spot closes it down.
  let closest = -1;
  let closestD = Infinity;
  for (const p of s.players) {
    if (p.team === passerTeam || p.isKeeper) continue;
    const d = hypot(p.x - arrivalX, p.z - arrivalZ);
    if (d < closestD) {
      closestD = d;
      closest = p.id;
    }
  }
  if (closest >= 0 && closestD < 22) runs[closest] = { x: arrivalX, z: arrivalZ };
  s.runs = runs;
}

/** Moves every player toward the run assigned for this turn's movement window. */
function moveAlongRuns(s: MatchState, dt: number): void {
  if (!s.runs) return;
  for (const p of s.players) {
    const t = s.runs[p.id];
    if (!t) continue;
    const dx = t.x - p.x;
    const dz = t.z - p.z;
    const d = hypot(dx, dz);
    if (d < 0.1) {
      // Decelerate into the stop instead of snapping to a halt.
      const sp = hypot(p.vx, p.vz);
      const next = Math.max(0, sp - 18 * dt);
      const k = sp > 0.001 ? next / sp : 0;
      p.vx *= k;
      p.vz *= k;
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      continue;
    }
    const ux = dx / d;
    const uz = dz / d;
    // Ease off over the last couple of metres so he settles on the spot rather than jolting.
    const target = Math.min(p.pace, d * 1.8);
    const sp = hypot(p.vx, p.vz);
    // Acceleration is limited: heavy first steps, quick build-up, then a real sprint.
    const accel = sp < target ? 13 * dt : 26 * dt;
    const speed = sp < target ? Math.min(target, sp + accel) : Math.max(target, sp - accel);
    // Turn the body toward the run at a human rate instead of snapping to the direction.
    const want = Math.atan2(uz, ux);
    let turn = want - p.yaw;
    while (turn > Math.PI) turn -= Math.PI * 2;
    while (turn < -Math.PI) turn += Math.PI * 2;
    p.yaw += clamp(turn, -9 * dt, 9 * dt);
    p.vx = ux * speed;
    p.vz = uz * speed;
    p.x = clamp(p.x + p.vx * dt, -PITCH.halfL + 0.6, PITCH.halfL - 0.6);
    p.z = clamp(p.z + p.vz * dt, -PITCH.halfW + 0.6, PITCH.halfW - 0.6);
    p.run += dt * (2 + speed * 1.15);
  }
}

function resolveTackle(s: MatchState): void {
  const pr = s.press;
  if (!pr) return;
  const d = s.players[pr.defender];
  const c = s.players[pr.target];
  s.press = null;
  d.vx = 0;
  d.vz = 0;
  const chance = clamp(PLAY.tackleChance + (d.pace - c.pace) * 0.06, 0.3, 0.9);
  if (rnd(s) < chance) {
    d.act = 3;
    d.actT = 0.4;
    giveBall(s, d.id);
    pushEvent(s, "tackle", "افتكاك! الكرة معاك", s.userTeam);
    return;
  }
  s.turn = "hold";
  s.aiT = 1.2;
  s.selectedDefender = null;
  s.controlledId = null;
  pushEvent(s, "info", "الخصم عدّى — جرّب لاعب تاني");
}

export function advance(s: MatchState, dtRaw: number): void {
  const dt = clamp(dtRaw, 0, 0.1);
  if (s.phase === "fulltime") return;

  if (s.phase === "goal") {
    s.phaseT += dt;
    if (s.phaseT >= TIMING.goalPause) setupKickoff(s, s.lastGoalTeam === 0 ? 1 : 0);
    return;
  }
  if (s.phase === "halftime") {
    s.phaseT += dt;
    if (s.phaseT >= TIMING.halfPause) {
      s.half = 2;
      s.phase = "play";
      s.phaseT = 0;
      setupKickoff(s, (1 - s.kickoffTeam) as 0 | 1);
      pushEvent(s, "whistle", "بداية الشوط الثاني");
    }
    return;
  }

  // Action poses fade out.
  for (const p of s.players) {
    if (p.actT > 0) p.actT = Math.max(0, p.actT - dt);
    if (p.stun > 0) p.stun = Math.max(0, p.stun - dt);
  }
  if (s.actLockT > 0) s.actLockT = Math.max(0, s.actLockT - dt);
  if (s.shotT > 0) s.shotT = Math.max(0, s.shotT - dt);

  const owner = s.ball.owner != null ? s.players[s.ball.owner] : null;

  // The clock only runs while the ball is live — the user is never rushed on a decision.
  if (s.turn !== "hold" && s.turn !== "settle") {
    s.clock += dt * TIMING.clockRate;
    if (s.clock >= TIMING.halfClock * 2) {
      s.phase = "fulltime";
      pushEvent(s, "whistle", "نهاية الماتش");
      return;
    }
    if (s.half === 1 && s.clock >= TIMING.halfClock) {
      s.phase = "halftime";
      s.phaseT = 0;
      s.flight = null;
      s.press = null;
      s.ball.owner = null;
      pushEvent(s, "whistle", "نهاية الشوط الأول");
      return;
    }
  }

  switch (s.turn) {
    case "settle": {
      s.turnT -= dt;
      if (owner) ballAtFeet(s.ball, owner);
      if (s.turnT <= 0) {
        s.turn = "hold";
        s.turnT = 0;
        s.aiT = TIMING.aiHold;
        if (owner && owner.team !== s.userTeam) {
          pushEvent(s, "info", "الخصم معاه الكرة — اضغط لاعب من فريقك");
        }
      }
      break;
    }
    case "hold": {
      if (owner) {
        ballAtFeet(s.ball, owner);
        owner.vx = 0;
        owner.vz = 0;
      }
      if (owner && owner.team !== s.userTeam) {
        // The opponent waits while the user is lining up his tackle, so the two taps fit.
        if (s.selectedDefender != null && s.turnT < 6) {
          s.turnT += dt;
        } else {
          s.aiT -= dt;
          if (s.aiT <= 0) aiAction(s);
        }
      }
      break;
    }
    case "move": {
      // The ball travels while BOTH teams make their runs, then everything freezes again.
      const f = s.flight;
      if (f) {
        f.t += dt;
        ballAtFlight(s, f);
        if (f.kind === "pass") checkIntercept(s);
        if (s.flight && f.t >= f.T) {
          let best: Player | null = null;
          let bestD: number = PLAY.controlR;
          for (const p of s.players) {
            const d = hypot(p.x - s.ball.x, p.z - s.ball.z);
            if (d < bestD) {
              bestD = d;
              best = p;
            }
          }
          if (!best) {
            let nd = Infinity;
            for (const p of s.players) {
              const d = hypot(p.x - s.ball.x, p.z - s.ball.z);
              if (d < nd) {
                nd = d;
                best = p;
              }
            }
          }
          if (best) takeBall(s, best.id);
        }
      }
      if (s.ball.owner != null) ballAtFeet(s.ball, s.players[s.ball.owner]);
      moveAlongRuns(s, dt);
      s.moveT -= dt;
      if (s.moveT <= 0) {
        s.runs = null;
        s.turn = "settle";
        s.turnT = TIMING.settle;
        s.aiT = TIMING.aiHold;
      }
      break;
    }
    case "shot": {
      const f = s.flight;
      if (!f) {
        s.turn = "settle";
        s.turnT = TIMING.settle;
        break;
      }
      f.t += dt;
      ballAtFlight(s, f);
      s.shotT += dt;
      const keeper = keeperOf(s, (1 - f.team) as 0 | 1);
      const dir = attackDir(f.team);
      keeper.x = -dir * (PITCH.halfL - 0.35);
      keeper.z = clamp(keeper.z, -PITCH.goalHalf, PITCH.goalHalf);
      if (f.t > 0.14) {
        const tz = clamp(f.toZ, -(PITCH.goalHalf + 0.5), PITCH.goalHalf + 0.5);
        const dz = tz - keeper.z;
        const step = Math.sign(dz) * Math.min(Math.abs(dz), PLAY.gkDiveSpeed * dt);
        keeper.z += step;
        keeper.vz = step / Math.max(dt, 0.0001);
        keeper.dive = clamp(keeper.z / PITCH.goalHalf, -1, 1);
        keeper.yaw = dir === 1 ? 0 : Math.PI;
      }
      if (f.t >= f.T) resolveShot(s, f);
      break;
    }
    case "press": {
      const pr = s.press;
      if (!pr) {
        s.turn = "hold";
        break;
      }
      const d = s.players[pr.defender];
      const c = s.players[pr.target];
      const dx = c.x - d.x;
      const dz = c.z - d.z;
      const dist = hypot(dx, dz);
      s.turnT += dt;
      if (dist > 0.05) {
        const sp = Math.min(d.pace, dist / Math.max(dt, 0.0001));
        d.vx = (dx / dist) * sp;
        d.vz = (dz / dist) * sp;
        d.x = clamp(d.x + d.vx * dt, -PITCH.halfL + 0.6, PITCH.halfL - 0.6);
        d.z = clamp(d.z + d.vz * dt, -PITCH.halfW + 0.6, PITCH.halfW - 0.6);
        d.yaw = Math.atan2(dz, dx);
        d.run += dt * 8;
      }
      ballAtFeet(s.ball, c);
      if (dist <= PLAY.pressR || s.turnT > 4) resolveTackle(s);
      break;
    }
  }
}
