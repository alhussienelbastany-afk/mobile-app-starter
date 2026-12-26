// Line Goal — 11 v 11 football played in turns. Pure rules and simulation: no react-native or
// three imports, so `bun test` runs it.
//
// How a match flows:
//
//   hold   — one player has the ball and the whole pitch stands still. The user draws the line the
//            ball should follow (to a teammate, into space, or into the goal); the blue team
//            thinks for a moment and plays its own ball.
//   move   — the ball travels along that line and BOTH teams play football for two seconds:
//            the receiver runs onto the ball and carries it, teammates find space, the other
//            team presses, marks, cuts passing lanes out and tackles.
//   shot   — the ball flies at goal: defenders can block it, the keeper dives.
//   settle — everybody eases to a stop, then the next hold begins.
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
  /** Match seconds per real second while the ball is live (thinking time is free). */
  clockRate: 30,
  goalPause: 2.4,
  halfPause: 2.0,
  /** Pause before a goal kick, corner, free kick or penalty is set up. */
  restartPause: 1.1,
  /** Everybody eases to a stop after the movement window. */
  settle: 0.35,
  /** Seconds both teams move after every kick, then the pitch freezes. */
  move: 2,
  /** How long the blue team holds the ball before it plays. */
  aiThink: 0.9,
} as const;

export const PLAY = {
  /** How close a player has to be to a ball at rest or arriving to control it. */
  controlR: 1.5,
  /** An opponent this close to a low pass in flight cuts it out. */
  interceptR: 1.2,
  /** A defender this close to a shot blocks it. */
  blockR: 0.7,
  /** A defender this close to the man carrying the ball goes in for the tackle. */
  tackleR: 1.25,
  tackleWin: 0.46,
  foulChance: 0.1,
  /** Keeper: reaction time, speed across the line, and reach of the dive. */
  gkReact: 0.2,
  gkDiveSpeed: 6.2,
  gkReach: 0.95,
  /** A ball above this height flies over outfield players. */
  headH: 1.8,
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
  /** Seconds left on the floor after a lost duel. */
  stun: number;
  thinkT: number;
  /** Cooldown before this player can tackle again. */
  tackleT: number;
  /** Seconds this player has had the ball. */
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
  owner: number | null;
  lastTeam: 0 | 1;
  lastTouch: number;
  /** True while the ball in flight is a shot at goal. */
  shot: boolean;
};

export type Phase = "play" | "goal" | "setpiece" | "halftime" | "fulltime";
export type Turn = "hold" | "move" | "shot" | "settle";

export type SetPiece = {
  type: "goalkick" | "corner" | "freekick" | "penalty";
  team: 0 | 1;
  x: number;
  z: number;
};

export type MatchEvent = {
  id: number;
  clock: number;
  kind: "goal" | "info" | "save" | "penalty" | "whistle" | "tackle";
  text: string;
  team?: 0 | 1;
};

export type Pt = { x: number; z: number };

/** A ball in flight along a line: a pass (somebody runs onto it) or a shot at goal. */
export type Flight = {
  kind: "pass" | "shot";
  team: 0 | 1;
  /** Player running onto the pass, or -1 for a ball into space. */
  receiver: number;
  toX: number;
  toZ: number;
  t: number;
  T: number;
  /** Highest point of the ball (a shot: its height on the goal line). */
  arc: number;
  /** The line the ball follows, and the cumulative length of it. */
  path: Pt[];
  cum: number[];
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
  turn: Turn;
  turnT: number;
  /** Seconds left in the movement window. */
  moveT: number;
  flight: Flight | null;
  /** Countdown before the blue team plays its ball. */
  aiT: number;
  /** The restart being set up (phase "setpiece"), or the one the holder is about to take. */
  setPiece: SetPiece | null;
  /** True while the ball on the spot is a penalty: the only kick allowed is a shot. */
  penalty: boolean;
  kickoffTeam: 0 | 1;
  events: MatchEvent[];
  eventSeq: number;
  possTeam: 0 | 1;
  scorer: number;
  lastGoalTeam: 0 | 1;
  userTeam: 0;
  saves: [number, number];
  shots: [number, number];
  /** The user's player on the ball (for the marker), or null. */
  controlledId: number | null;
  /** Seconds since the last shot was struck (drives the camera). */
  shotT: number;
  /** Kicks the user has played this match — the level's star rating reads this. */
  userKicks: number;
};

export type PathPoint = { x: number; y: number; z: number };

/** 4-4-2 spread over the pitch. */
const FORM: { role: Role; u: number; v: number; num: number }[] = [
  { role: "GK", u: -49.5, v: 0, num: 1 },
  { role: "DF", u: -34, v: -24, num: 2 },
  { role: "DF", u: -37, v: -8, num: 4 },
  { role: "DF", u: -37, v: 8, num: 5 },
  { role: "DF", u: -34, v: 24, num: 3 },
  { role: "MF", u: -14, v: -27, num: 7 },
  { role: "MF", u: -17, v: -9, num: 8 },
  { role: "MF", u: -17, v: 9, num: 6 },
  { role: "MF", u: -14, v: 27, num: 11 },
  { role: "FW", u: -2, v: -9, num: 9 },
  { role: "FW", u: -2, v: 9, num: 10 },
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

export function formatClock(s: MatchState): string {
  const total = Math.max(0, Math.floor(s.clock));
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

// ---------------------------------------------------------------------------------------------
// Setup and restarts

export function createMatch(seed = 20261224): MatchState {
  const s: MatchState = {
    seed: seed >>> 0 || 1,
    players: [],
    ball: { x: 0, y: PITCH.ballR, z: 0, vx: 0, vy: 0, vz: 0, owner: null, lastTeam: 0, lastTouch: -1, shot: false },
    score: [0, 0],
    clock: 0,
    half: 1,
    phase: "play",
    phaseT: 0,
    turn: "hold",
    turnT: 0,
    moveT: 0,
    flight: null,
    aiT: TIMING.aiThink,
    setPiece: null,
    penalty: false,
    kickoffTeam: 0,
    events: [],
    eventSeq: 0,
    possTeam: 0,
    scorer: -1,
    lastGoalTeam: 1,
    userTeam: 0,
    saves: [0, 0],
    shots: [0, 0],
    controlledId: null,
    shotT: 0,
    userKicks: 0,
  };
  for (const team of [0, 1] as const) {
    FORM.forEach((f, i) => {
      const dir = attackDir(team);
      s.players.push({
        id: team * 11 + i,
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
  pushEvent(s, "info", "بداية الماتش — ارسم خط التمريرة");
  return s;
}

function resetPlayer(p: Player, x: number, z: number, yaw: number): void {
  p.x = x;
  p.z = z;
  p.vx = 0;
  p.vz = 0;
  p.yaw = yaw;
  p.stun = 0;
  p.tackleT = 0;
  p.carryT = 0;
  p.dive = 0;
  p.act = 0;
  p.actT = 0;
}

/** Puts the ball on a spot at a player's feet and starts his turn. */
function handOver(s: MatchState, takerId: number, x: number, z: number): void {
  const b = s.ball;
  b.x = x;
  b.z = z;
  b.y = PITCH.ballR;
  b.vx = 0;
  b.vy = 0;
  b.vz = 0;
  b.shot = false;
  takeBall(s, takerId);
  s.players[takerId].act = 0;
  s.players[takerId].actT = 0;
  s.phase = "play";
  s.phaseT = 0;
  s.turn = "hold";
  s.turnT = 0;
  s.moveT = 0;
  s.flight = null;
  s.aiT = TIMING.aiThink + 0.5;
  s.shotT = 0;
}

export function setupKickoff(s: MatchState, team: 0 | 1): void {
  const takerId = team * 11 + 10;
  const partnerId = team * 11 + 9;
  for (const p of s.players) {
    const dir = attackDir(p.team);
    const yaw = dir === 1 ? 0 : Math.PI;
    if (p.id === takerId) resetPlayer(p, -0.5 * dir, 0, yaw);
    else if (p.id === partnerId) resetPlayer(p, -2.2 * dir, -5 * dir, yaw);
    else resetPlayer(p, p.baseU * dir, p.baseV * dir, yaw);
  }
  s.kickoffTeam = team;
  s.setPiece = null;
  s.penalty = false;
  handOver(s, takerId, 0, 0);
}

/** Gives possession to a player without ending the turn that is running. */
function takeBall(s: MatchState, pid: number): void {
  const p = s.players[pid];
  const b = s.ball;
  b.owner = pid;
  b.shot = false;
  b.lastTouch = pid;
  b.lastTeam = p.team;
  p.stun = 0;
  p.carryT = 0;
  p.act = 4;
  p.actT = 0.26;
  s.possTeam = p.team;
  s.flight = null;
  s.controlledId = p.team === s.userTeam ? pid : null;
}

/** Keeps the ball at the carrier's feet; it rolls there instead of jumping. */
function ballAtFeet(b: Ball, p: Player, dt: number): void {
  const tx = p.x + Math.cos(p.yaw) * 0.42;
  const tz = p.z + Math.sin(p.yaw) * 0.42;
  const k = dt > 0 ? 1 - Math.exp(-22 * dt) : 1;
  b.x = lerp(b.x, tx, k);
  b.z = lerp(b.z, tz, k);
  b.y = lerp(b.y, PITCH.ballR, k);
  b.vx = p.vx;
  b.vz = p.vz;
  b.vy = 0;
}

/**
 * Drops the ball at a chosen player's feet and starts his turn — the start of a level's
 * scenario (a corner, a free kick, a counter).
 */
export function startFrom(s: MatchState, carrierId: number): void {
  const p = s.players[carrierId];
  if (!p) return;
  s.setPiece = null;
  s.penalty = false;
  handOver(s, carrierId, p.x + Math.cos(p.yaw) * 0.42, p.z + Math.sin(p.yaw) * 0.42);
  s.userKicks = 0;
}

/** Stops play for a goal kick, corner, free kick or penalty; it is set up after a short pause. */
export function awardSetPiece(s: MatchState, sp: SetPiece): void {
  s.setPiece = sp;
  s.phase = "setpiece";
  s.phaseT = 0;
  s.flight = null;
  s.ball.owner = null;
  s.ball.shot = false;
  s.controlledId = null;
}

const CORNER_ATTACK: [number, number][] = [[7, -2.5], [6, 2.6], [11, 0.5], [13, -6], [17, 5], [22, -3]];
const CORNER_DEFEND: [number, number][] = [[2.5, -2.2], [2.8, 2.4], [5.5, 0.3], [6.5, -4.5], [8, 3.6], [10, -1.5], [12, 5.5], [15, 0]];

function applySetPiece(s: MatchState): void {
  const sp = s.setPiece;
  if (!sp) return;
  const dir = attackDir(sp.team);
  const goalX = PITCH.halfL * dir;
  let bx = sp.x;
  let bz = sp.z;
  let taker = -1;

  // Everybody takes up his shape around the ball first.
  for (const p of s.players) {
    const t = shape(p, bx, bz, p.team === sp.team);
    resetPlayer(p, t.x, t.z, attackDir(p.team) === 1 ? 0 : Math.PI);
  }
  for (const team of [0, 1] as const) {
    const k = keeperOf(s, team);
    resetPlayer(k, -attackDir(team) * (PITCH.halfL - 1.2), 0, attackDir(team) === 1 ? 0 : Math.PI);
  }

  if (sp.type === "goalkick") {
    bx = -goalX + dir * PITCH.sixDepth;
    bz = 0;
    taker = sp.team * 11;
  } else if (sp.type === "corner") {
    const side = sp.z >= 0 ? 1 : -1;
    bx = goalX - dir * 0.9;
    bz = side * (PITCH.halfW - 0.9);
    // The wide midfielder on that side takes it; the rest load the box and get marked.
    taker = sp.team * 11 + (side * dir > 0 ? 8 : 5);
    let a = 0;
    let d = 0;
    for (const p of s.players) {
      if (p.isKeeper || p.id === taker) continue;
      if (p.team === sp.team && p.role !== "DF") {
        const o = CORNER_ATTACK[a++ % CORNER_ATTACK.length];
        resetPlayer(p, goalX - dir * o[0], o[1], dir === 1 ? 0 : Math.PI);
      } else if (p.team !== sp.team && p.role !== "FW") {
        const o = CORNER_DEFEND[d++ % CORNER_DEFEND.length];
        resetPlayer(p, goalX - dir * o[0], o[1], dir === 1 ? Math.PI : 0);
      }
    }
  } else if (sp.type === "penalty") {
    bx = goalX - dir * PITCH.penSpot;
    bz = 0;
    taker = sp.team * 11 + 10;
    let i = 0;
    for (const p of s.players) {
      if (p.isKeeper || p.id === taker) continue;
      // Everyone else waits outside the box.
      const row = i % 2;
      const col = Math.floor(i / 2) - 4.5;
      i += 1;
      resetPlayer(p, goalX - dir * (PITCH.penDepth + 1.6 + row * 2.4), col * 3.6, p.team === sp.team ? (dir === 1 ? 0 : Math.PI) : dir === 1 ? Math.PI : 0);
    }
  } else {
    // Free kick: the nearest team-mate stands over it, opponents drop ten yards.
    let bd = Infinity;
    for (const p of s.players) {
      if (p.team !== sp.team || p.isKeeper) continue;
      const d = hypot(p.x - bx, p.z - bz);
      if (d < bd) {
        bd = d;
        taker = p.id;
      }
    }
    for (const p of s.players) {
      if (p.team === sp.team || p.isKeeper) continue;
      const dx = p.x - bx;
      const dz = p.z - bz;
      const d = hypot(dx, dz);
      if (d < PITCH.circleR) {
        const ux = d > 0.2 ? dx / d : dir;
        const uz = d > 0.2 ? dz / d : 0;
        p.x = clamp(bx + ux * (PITCH.circleR + 0.3), -PITCH.halfL + 1, PITCH.halfL - 1);
        p.z = clamp(bz + uz * (PITCH.circleR + 0.3), -PITCH.halfW + 1, PITCH.halfW - 1);
      }
    }
  }

  const t = s.players[taker];
  const yaw = sp.type === "corner" ? Math.atan2(-bz, goalX - dir * 8 - bx) : dir === 1 ? 0 : Math.PI;
  resetPlayer(t, bx - Math.cos(yaw) * 0.42, bz - Math.sin(yaw) * 0.42, yaw);
  s.penalty = sp.type === "penalty";
  handOver(s, taker, bx, bz);
}

// ---------------------------------------------------------------------------------------------
// Geometry helpers

function laneDistance(ax: number, az: number, bx: number, bz: number, px: number, pz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz;
  if (len2 < 0.0001) return hypot(px - ax, pz - az);
  const k = clamp(((px - ax) * dx + (pz - az) * dz) / len2, 0, 1);
  return hypot(px - (ax + dx * k), pz - (az + dz * k));
}

function cumulativeLength(pts: Pt[]): number[] {
  const cum = [0];
  for (let i = 1; i < pts.length; i += 1) cum.push(cum[i - 1] + hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
  return cum;
}

/** How the ball loses pace along its line: a pass dies toward the end, a shot hardly slows. */
const easeOf = (f: Flight) => (f.kind === "shot" ? 1.08 : 1.45);

/** Point of the line at a fraction (0..1) of its length, with the direction of travel. */
function pointAt(f: Flight, g: number): { x: number; z: number; ux: number; uz: number } {
  const total = f.cum[f.cum.length - 1] || 1e-6;
  const target = clamp(g, 0, 1) * total;
  let i = 1;
  while (i < f.cum.length - 1 && f.cum[i] < target) i += 1;
  const a = f.path[i - 1];
  const c = f.path[i];
  const seg = f.cum[i] - f.cum[i - 1] || 1e-6;
  const u = clamp((target - f.cum[i - 1]) / seg, 0, 1);
  return { x: lerp(a.x, c.x, u), z: lerp(a.z, c.z, u), ux: (c.x - a.x) / seg, uz: (c.z - a.z) / seg };
}

function heightAt(f: Flight, k: number): number {
  return PITCH.ballR + f.arc * (f.kind === "shot" ? k : Math.sin(Math.PI * k));
}

function ballAtFlight(s: MatchState, f: Flight): void {
  const k = clamp(f.t / f.T, 0, 1);
  const e = easeOf(f);
  const total = f.cum[f.cum.length - 1] || 1e-6;
  const pt = pointAt(f, 1 - Math.pow(1 - k, e));
  const sp = (total / f.T) * e * Math.pow(Math.max(0, 1 - k), e - 1);
  const b = s.ball;
  b.x = pt.x;
  b.z = pt.z;
  b.vx = pt.ux * sp;
  b.vz = pt.uz * sp;
  b.y = heightAt(f, k);
  b.vy = f.kind === "shot" ? f.arc / f.T : (f.arc * Math.PI * Math.cos(Math.PI * k)) / f.T;
}

function nearestOpponent(s: MatchState, team: number, x: number, z: number): { q: Player | null; d: number } {
  let q: Player | null = null;
  let d = Infinity;
  for (const o of s.players) {
    if (o.team === team) continue;
    const od = hypot(o.x - x, o.z - z);
    if (od < d) {
      d = od;
      q = o;
    }
  }
  return { q, d };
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

// ---------------------------------------------------------------------------------------------
// Kicking

/** The user's player on the ball, or null when it is not his turn. */
export function userCarrier(s: MatchState): Player | null {
  if (s.phase !== "play" || s.turn !== "hold" || s.ball.owner == null) return null;
  const p = s.players[s.ball.owner];
  return p.team === s.userTeam ? p : null;
}

/** The blue player on the ball while it is the blue team's turn. */
export function opponentCarrier(s: MatchState): Player | null {
  if (s.phase !== "play" || s.turn !== "hold" || s.ball.owner == null) return null;
  const p = s.players[s.ball.owner];
  return p.team !== s.userTeam ? p : null;
}

/** True when a line ending at this point is a shot for a team (it ends in the goal mouth). */
export function isGoalMouth(team: number, x: number, z: number): boolean {
  const dir = attackDir(team);
  return Math.abs(z) < PITCH.goalHalf + 0.8 && x * dir > PITCH.halfL - 4.5;
}

/**
 * Plays the ball along a line. The ball follows the line exactly; the teammate nearest its end
 * runs onto it, and both teams move for two seconds. A line that ends in the goal mouth is a
 * shot (`height` = how high it crosses the goal line).
 */
function launch(s: MatchState, passerId: number, pts: Pt[], power: number, height?: number, noise = 0): boolean {
  if (s.phase !== "play" || s.turn !== "hold" || s.ball.owner !== passerId) return false;
  const passer = s.players[passerId];
  if (!passer || pts.length < 2) return false;
  const b = s.ball;
  const dir = attackDir(passer.team);
  // The line always starts at the ball, even when the finger started a little way off it.
  const path: Pt[] = [{ x: b.x, z: b.z }];
  for (const p of pts) {
    const last = path[path.length - 1];
    if (hypot(p.x - last.x, p.z - last.z) > 0.25) path.push({ x: p.x, z: p.z });
  }
  if (path.length < 2) return false;
  const end = path[path.length - 1];
  const pw = clamp(power, 0.15, 1);
  const shot = s.penalty || (isGoalMouth(passer.team, end.x, end.z) && (end.x - b.x) * dir > 1.5);

  passer.act = shot ? 2 : 1;
  passer.actT = 0.34;
  passer.yaw = Math.atan2(path[1].z - b.z, path[1].x - b.x);
  s.controlledId = null;
  b.owner = null;
  b.lastTouch = passerId;
  b.lastTeam = passer.team;
  b.shot = shot;
  s.possTeam = passer.team;
  s.turnT = 0;
  s.moveT = TIMING.move;
  for (const p of s.players) p.tackleT = 0;

  if (shot) {
    const goalX = PITCH.halfL * dir;
    const dist = hypot(goalX - b.x, end.z - b.z);
    // The further out and the harder it is hit, the less exact the strike.
    const spread = noise + 0.12 + dist * 0.012 * (0.6 + pw);
    end.x = goalX + dir * 0.9;
    end.z = clamp(end.z, -(PITCH.goalHalf + 1.6), PITCH.goalHalf + 1.6) + (rnd(s) - 0.5) * 2 * spread;
    const cum = cumulativeLength(path);
    const total = cum[cum.length - 1];
    const arc = height != null ? clamp(height, 0.1, 3.2) : clamp(0.35 + (1 - pw) * 0.7 + total * 0.02 + (rnd(s) - 0.5) * 0.5, 0.1, 2.9);
    s.shots[passer.team] += 1;
    s.flight = { kind: "shot", team: passer.team, receiver: -1, toX: end.x, toZ: end.z, t: 0, T: clamp(total / (19 + pw * 15), 0.2, 1.4), arc, path, cum };
    s.turn = "shot";
    s.shotT = 0;
    return true;
  }

  end.x = clamp(end.x + (rnd(s) - 0.5) * 2 * noise, -PITCH.halfL + 1, PITCH.halfL - 1);
  end.z = clamp(end.z + (rnd(s) - 0.5) * 2 * noise, -PITCH.halfW + 1, PITCH.halfW - 1);
  const cum = cumulativeLength(path);
  const total = cum[cum.length - 1];
  // Whoever of the passer's team is nearest the end of the line runs onto it.
  let receiver = -1;
  let bestD = 10;
  for (const q of s.players) {
    if (q.team !== passer.team || q.id === passerId) continue;
    const d = hypot(q.x - end.x, q.z - end.z) + (q.isKeeper ? 3 : 0);
    if (d < bestD) {
      bestD = d;
      receiver = q.id;
    }
  }
  // Long balls are lifted over the midfield; short ones stay on the grass.
  const arc = total > 26 ? clamp(total * 0.09, 2.6, 5) : clamp(total * 0.02 * (1.15 - pw), 0, 0.9);
  // Every pass arrives inside the two-second window.
  const T = clamp(total / (9 + pw * 17), 0.3, TIMING.move - 0.2);
  s.flight = { kind: "pass", team: passer.team, receiver, toX: end.x, toZ: end.z, t: 0, T, arc, path, cum };
  s.turn = "move";
  return true;
}

/**
 * The user's kick: the ball follows the exact line he drew. `power` (0..1) comes from how long
 * and fast the drag was; `height` is where on the goal a shot is aimed, when the finger ended on it.
 */
export function startDrawnKick(
  s: MatchState,
  passerId: number,
  pts: Pt[],
  _curl = 0,
  power = 0.5,
  height?: number,
): boolean {
  const p = s.players[passerId];
  if (!p || p.team !== s.userTeam) return false;
  const ok = launch(s, passerId, pts, power, height);
  if (ok) s.userKicks += 1;
  return ok;
}

/** The user tapped a teammate: a straight pass to his feet. */
export function tapPass(s: MatchState, targetId: number): boolean {
  const c = userCarrier(s);
  const q = s.players[targetId];
  if (!c || !q || q.team !== c.team || q.id === c.id) return false;
  const d = hypot(q.x - c.x, q.z - c.z);
  return startDrawnKick(s, c.id, [{ x: s.ball.x, z: s.ball.z }, { x: q.x, z: q.z }], 0, clamp(0.35 + d / 60, 0.35, 0.9));
}

/** The carrier keeps the ball and runs with it for the two seconds. */
function startCarry(s: MatchState): void {
  s.turn = "move";
  s.turnT = 0;
  s.moveT = TIMING.move;
  s.flight = null;
  s.controlledId = null;
  for (const p of s.players) p.tackleT = 0;
}

// ---------------------------------------------------------------------------------------------
// The football brain: what the man on the ball does

export type Decision =
  | { kind: "shot"; x: number; z: number; power: number }
  | { kind: "pass"; x: number; z: number; power: number; targetId: number }
  | { kind: "carry" };

/** Picks the best action for the man on the ball: shoot, pass to a free man, or run with it. */
export function decide(s: MatchState, pid: number): Decision {
  const p = s.players[pid];
  const dir = attackDir(p.team);
  const goalX = PITCH.halfL * dir;
  const gd = hypot(goalX - p.x, p.z);
  const keeper = keeperOf(s, (1 - p.team) as 0 | 1);
  const far = (keeper.z >= 0 ? -1 : 1) * (PITCH.goalHalf - 0.75);
  if (s.penalty) return { kind: "shot", x: goalX, z: (rnd(s) < 0.5 ? -1 : 1) * (PITCH.goalHalf - 0.9), power: 0.9 };

  const pressure = nearestOpponent(s, p.team, p.x, p.z).d;

  // Shot: close enough, with a sight of goal.
  let shotScore = -Infinity;
  if (gd < 27 && (goalX - p.x) * dir > 1.5) {
    let blocked = 0;
    for (const o of s.players) {
      if (o.team === p.team || o.isKeeper) continue;
      if (laneDistance(p.x, p.z, goalX, far, o.x, o.z) < 1.1) blocked += 1;
    }
    const angle = Math.abs(p.z) / Math.max(1, Math.abs(goalX - p.x));
    shotScore = 2.5 - gd * 0.085 - blocked * 0.7 - Math.max(0, angle - 0.8) * 1.2 + rnd(s) * 0.3;
  }

  // Pass: a free man, an open lane, and ground gained.
  let best: Decision | null = null;
  let passScore = -Infinity;
  for (const q of s.players) {
    if (q.team !== p.team || q.id === pid) continue;
    const d = hypot(q.x - p.x, q.z - p.z);
    if (d < 4) continue;
    // The keeper is only an outlet for a defender in trouble.
    if (q.isKeeper && (pressure > 5 || d > 28)) continue;
    const space = nearestOpponent(s, p.team, q.x, q.z).d;
    // Play it in front of a man who has room to run, to feet otherwise.
    const lead = q.isKeeper ? 0 : clamp(space * 0.45, 0, 4);
    const tx = clamp(q.x + dir * lead, -PITCH.halfL + 2, PITCH.halfL - 2);
    const tz = q.z;
    const lofted = hypot(tx - p.x, tz - p.z) > 26;
    let open = 1;
    for (const o of s.players) {
      if (o.team === p.team) continue;
      const perp = laneDistance(p.x, p.z, tx, tz, o.x, o.z);
      // A lifted ball only has to beat the men near where it starts and lands.
      const near = hypot(o.x - p.x, o.z - p.z) < 6 || hypot(o.x - tx, o.z - tz) < 6;
      if (perp < 3 && (!lofted || near)) open = Math.min(open, perp / 3);
    }
    if (open < 0.42) continue;
    const progress = clamp(((tx - p.x) * dir) / 24, -1, 1);
    const inBox = (goalX - tx) * dir < 18 && Math.abs(tz) < 16 ? 0.5 : 0;
    const score =
      open * 1.3 + clamp(space / 7, 0, 1) * 0.7 + progress * 0.95 + inBox - Math.max(0, d - 30) * 0.05 - (lofted ? 0.25 : 0) + rnd(s) * 0.3;
    if (score > passScore) {
      passScore = score;
      best = { kind: "pass", x: tx, z: tz, targetId: q.id, power: clamp(0.3 + d / 45, 0.35, 0.95) };
    }
  }

  // Carry: room in front to run into.
  let ahead = 12;
  for (const o of s.players) {
    if (o.team === p.team) continue;
    const fx = (o.x - p.x) * dir;
    if (fx > -1 && fx < 12 && Math.abs(o.z - p.z) < 5) ahead = Math.min(ahead, hypot(o.x - p.x, o.z - p.z));
  }
  const carryScore = p.isKeeper ? -Infinity : 0.75 + clamp(ahead / 12, 0, 1) * 0.9 - (pressure < 3 ? 0.7 : 0) + rnd(s) * 0.2;

  if (shotScore > Math.max(passScore, carryScore) || (!best && shotScore > -Infinity && carryScore < 1)) {
    return { kind: "shot", x: goalX, z: far, power: clamp(0.55 + gd / 50, 0.6, 1) };
  }
  if (best && passScore >= carryScore) return best;
  if (carryScore > -Infinity) return { kind: "carry" };
  // A keeper with nobody free clears it long.
  return { kind: "pass", x: p.x + dir * 34, z: clamp(p.z + (rnd(s) - 0.5) * 30, -24, 24), targetId: -1, power: 0.9 };
}

/**
 * Plays the turn of whoever is on the ball with the football brain — the blue team's move, and
 * a way to let a match play itself. `noise` is how inexact the kick is, in metres.
 */
export function autoPlay(s: MatchState, noise = 0.9): boolean {
  if (s.phase !== "play" || s.turn !== "hold" || s.ball.owner == null) return false;
  const pid = s.ball.owner;
  const d = decide(s, pid);
  if (d.kind === "carry") {
    startCarry(s);
    return true;
  }
  const from = { x: s.ball.x, z: s.ball.z };
  if (d.kind === "shot") {
    const dir = attackDir(s.players[pid].team);
    return launch(s, pid, [from, { x: d.x - dir * 1.2, z: d.z }], d.power, undefined, noise * 0.9);
  }
  return launch(s, pid, [from, { x: d.x, z: d.z }], d.power, undefined, noise);
}

// ---------------------------------------------------------------------------------------------
// The football brain: where everybody else runs

/** A player's place in the team shape for a ball at (bx, bz). */
function shape(p: Player, bx: number, bz: number, attacking: boolean): Pt {
  const dir = attackDir(p.team);
  const ownGoal = -dir * PITCH.halfL;
  if (p.isKeeper) {
    const depth = (bx - ownGoal) * dir;
    return { x: ownGoal + dir * (1 + clamp((depth - 30) * 0.06, 0, 5)), z: clamp(bz * 0.2, -PITCH.goalHalf + 0.7, PITCH.goalHalf - 0.7) };
  }
  // Everything is measured from the player's own goal line, so both teams share the logic.
  const ballDepth = (bx - ownGoal) * dir;
  const quirk = ((p.num * 37) % 7) - 3;
  const wide = Math.abs(p.baseV) > 20;
  const side = p.baseV >= 0 ? 1 : -1;
  const finalThird = ballDepth > 78;
  const ownThird = ballDepth < 30;
  let depth: number;
  let v: number;
  if (attacking) {
    if (p.role === "DF") depth = clamp(ballDepth - (wide ? 16 : 24), 14, wide ? 74 : 60);
    else if (p.role === "MF") depth = clamp(ballDepth + (wide ? 4 : -7) + quirk, 22, wide ? 96 : 88);
    else depth = clamp(ballDepth + 13 + quirk, 36, 99);
    // The attack stretches the pitch, then crowds the box in the final third.
    if (p.role === "FW") v = side * (finalThird ? 4.5 : 9);
    else if (wide) v = side * (finalThird ? (p.role === "MF" ? 15 : 24) : PITCH.halfW - 6);
    else v = p.baseV * (finalThird ? 0.9 : 1.1);
    v += clamp((bz * dir - v) * 0.22, -6, 6);
  } else {
    if (p.role === "DF") depth = clamp(ballDepth - 12, 6, 42);
    else if (p.role === "MF") depth = clamp(ballDepth - 3 + quirk * 0.5, 15, 62);
    else depth = clamp(ballDepth + 15, 28, 82);
    // The block slides toward the ball and narrows in front of its own goal.
    v = p.baseV * (ownThird ? 0.55 : 0.8);
    v += clamp((bz * dir - v) * 0.38, -11, 11);
  }
  return {
    x: clamp(ownGoal + dir * depth, -PITCH.halfL + 2.5, PITCH.halfL - 2.5),
    z: clamp(v * dir, -PITCH.halfW + 2.5, PITCH.halfW - 2.5),
  };
}

/** Where a defender can meet a pass before it arrives: the first point of the line he reaches in time. */
function interceptSpot(f: Flight, p: Player): Pt {
  const e = easeOf(f);
  for (let i = 1; i <= 12; i += 1) {
    const g = i / 12;
    const k = 1 - Math.pow(1 - g, 1 / e);
    const tBall = k * f.T - f.t;
    if (tBall <= 0 || heightAt(f, k) > PLAY.headH) continue;
    const pt = pointAt(f, g);
    if (hypot(pt.x - p.x, pt.z - p.z) / p.pace + 0.12 < tBall) return pt;
  }
  return { x: f.toX, z: f.toZ };
}

type Run = { x: number; z: number; sp: number };

/** Decides where every player runs right now. Recomputed every frame, so runs bend with the play. */
function think(s: MatchState): Run[] {
  const f = s.flight;
  const b = s.ball;
  const owner = b.owner != null ? s.players[b.owner] : null;
  const spot = f ? { x: f.toX, z: f.toZ } : owner ? { x: owner.x, z: owner.z } : { x: b.x, z: b.z };
  const poss = (f ? f.team : owner ? owner.team : s.possTeam) as 0 | 1;
  const dirA = attackDir(poss);
  const loose = !f && !owner;
  const runs: Run[] = [];

  // Offside line: the attackers stay level with the last outfield defender (or the ball).
  let line = b.x * dirA;
  for (const q of s.players) if (q.team !== poss && !q.isKeeper) line = Math.max(line, q.x * dirA);

  for (const p of s.players) {
    const attacking = p.team === poss;
    const t = shape(p, spot.x, spot.z, attacking);
    let x = t.x;
    let z = t.z;
    if (!p.isKeeper && attacking) {
      if (x * dirA > line - 0.7) x = (line - 0.7) * dirA;
      // Step away from a marker to offer a pass.
      const m = nearestOpponent(s, p.team, x, z);
      if (m.q && m.d < 4.5) {
        const d = Math.max(0.4, m.d);
        z += ((z - m.q.z) / d || (p.baseV >= 0 ? 1 : -1)) * (4.5 - m.d) * 0.9;
        x += ((x - m.q.x) / d) * (4.5 - m.d) * 0.4;
      }
    }
    runs.push({ x, z, sp: p.pace * (p.isKeeper ? 0.7 : 0.82) });
  }

  // Marking: defenders and midfielders pick up the nearest free attacker, goal side of him.
  const marked = new Set<number>();
  for (const p of s.players) {
    if (p.team === poss || p.isKeeper || p.role === "FW") continue;
    const own = -attackDir(p.team) * PITCH.halfL;
    let pick: Player | null = null;
    let pd = 11;
    for (const a of s.players) {
      if (a.team !== poss || a.isKeeper || marked.has(a.id) || a.id === b.owner) continue;
      const d = hypot(a.x - runs[p.id].x, a.z - runs[p.id].z);
      if (d < pd) {
        pd = d;
        pick = a;
      }
    }
    if (!pick) continue;
    marked.add(pick.id);
    const gx = own - pick.x;
    const gz = -pick.z * 0.5;
    const gl = hypot(gx, gz) || 1;
    const r = runs[p.id];
    r.x = lerp(r.x, pick.x + (gx / gl) * 1.7, 0.62);
    r.z = lerp(r.z, pick.z + (gz / gl) * 1.7, 0.62);
  }

  // The man on the ball carries it at goal, drifting away from the nearest defenders.
  if (owner) {
    const r = runs[owner.id];
    if (owner.isKeeper) {
      r.x = owner.x;
      r.z = owner.z;
    } else {
      const dir = attackDir(owner.team);
      const room = (PITCH.halfL * dir - owner.x) * dir;
      let tx = owner.x + dir * Math.min(8, Math.max(1.5, room - 6));
      let tz = owner.z + clamp(-owner.z * (room < 30 ? 0.35 : 0.08), -4, 4);
      for (const o of s.players) {
        if (o.team === owner.team || o.isKeeper) continue;
        const d = hypot(o.x - owner.x, o.z - owner.z);
        if (d < 7 && (o.x - owner.x) * dir > -1.5) tz += (owner.z >= o.z ? 1 : -1) * (7 - d) * 0.9;
      }
      r.x = clamp(tx, -PITCH.halfL + 2, PITCH.halfL - 2);
      r.z = clamp(tz, -PITCH.halfW + 2, PITCH.halfW - 2);
      r.sp = owner.pace * 0.8;
      void tx;
    }
  }

  // The receiver attacks the ball; with no receiver the nearest team-mate chases it.
  let chaser = f ? f.receiver : -1;
  if ((f && chaser < 0) || loose) {
    let bd = Infinity;
    for (const p of s.players) {
      if (p.team !== poss) continue;
      const d = hypot(p.x - spot.x, p.z - spot.z) + (p.isKeeper ? 8 : 0);
      if (d < bd) {
        bd = d;
        chaser = p.id;
      }
    }
  }
  if (chaser >= 0 && !(f && f.kind === "shot")) {
    runs[chaser] = { x: spot.x, z: spot.z, sp: s.players[chaser].pace };
  }

  // The other team: the nearest man closes the ball down, the next one covers behind him.
  const order = s.players
    .filter((p) => p.team !== poss && !p.isKeeper && p.stun <= 0)
    .sort((a, c) => hypot(a.x - spot.x, a.z - spot.z) - hypot(c.x - spot.x, c.z - spot.z));
  const presser = order[0];
  if (presser && !(f && f.kind === "shot")) {
    let t: Pt = spot;
    if (f) t = interceptSpot(f, presser);
    else if (owner) t = { x: owner.x + owner.vx * 0.25, z: owner.z + owner.vz * 0.25 };
    runs[presser.id] = { x: t.x, z: t.z, sp: presser.pace };
  }
  const cover = order[1];
  if (cover && !(f && f.kind === "shot")) {
    const own = -attackDir(cover.team) * PITCH.halfL;
    const gx = own - spot.x;
    const gz = -spot.z;
    const gl = hypot(gx, gz) || 1;
    runs[cover.id] = { x: spot.x + (gx / gl) * 5, z: spot.z + (gz / gl) * 5, sp: cover.pace * 0.92 };
  }
  // A keeper comes for a ball that is dropping right in front of him.
  const gk = keeperOf(s, (1 - poss) as 0 | 1);
  if (!(f && f.kind === "shot") && hypot(gk.x - spot.x, gk.z - spot.z) < 7 && (!owner || loose)) {
    runs[gk.id] = { x: spot.x, z: spot.z, sp: gk.pace };
  }
  return runs;
}

function brake(p: Player, dt: number, decel = 20): void {
  const sp = hypot(p.vx, p.vz);
  if (sp < 0.001) {
    p.vx = 0;
    p.vz = 0;
    return;
  }
  const k = Math.max(0, sp - decel * dt) / sp;
  p.vx *= k;
  p.vz *= k;
  p.x = clamp(p.x + p.vx * dt, -PITCH.halfL + 0.4, PITCH.halfL - 0.4);
  p.z = clamp(p.z + p.vz * dt, -PITCH.halfW + 0.4, PITCH.halfW - 0.4);
}

/** Runs a player toward a point with real acceleration, braking and turning — no snapping. */
function steer(p: Player, r: Run, dt: number): void {
  const dx = r.x - p.x;
  const dz = r.z - p.z;
  const d = hypot(dx, dz);
  if (p.stun > 0 || d < 0.15) {
    brake(p, dt);
    return;
  }
  const sp = hypot(p.vx, p.vz);
  const want = Math.min(r.sp, d * 2.2 + 0.4);
  const speed = sp < want ? Math.min(want, sp + 15 * dt) : Math.max(want, sp - 24 * dt);
  let hx = dx / d;
  let hz = dz / d;
  if (sp > 0.6) {
    // The run bends toward its new line instead of flipping to it.
    const k = 1 - Math.exp(-10 * dt);
    hx = lerp(p.vx / sp, hx, k);
    hz = lerp(p.vz / sp, hz, k);
    const hl = hypot(hx, hz) || 1;
    hx /= hl;
    hz /= hl;
  }
  p.vx = hx * speed;
  p.vz = hz * speed;
  p.x = clamp(p.x + p.vx * dt, -PITCH.halfL + 0.4, PITCH.halfL - 0.4);
  p.z = clamp(p.z + p.vz * dt, -PITCH.halfW + 0.4, PITCH.halfW - 0.4);
  if (speed > 0.4) {
    let turn = Math.atan2(hz, hx) - p.yaw;
    while (turn > Math.PI) turn -= Math.PI * 2;
    while (turn < -Math.PI) turn += Math.PI * 2;
    p.yaw += clamp(turn, -11 * dt, 11 * dt);
  }
  p.run += dt * (2 + speed * 1.15);
}

function movePlayers(s: MatchState, dt: number, skip = -1): void {
  const runs = think(s);
  for (const p of s.players) if (p.id !== skip) steer(p, runs[p.id], dt);
  // Bodies do not pass through each other.
  for (let i = 0; i < s.players.length; i += 1) {
    for (let j = i + 1; j < s.players.length; j += 1) {
      const a = s.players[i];
      const c = s.players[j];
      const dx = c.x - a.x;
      const dz = c.z - a.z;
      const d = hypot(dx, dz);
      if (d > 0.001 && d < 0.75) {
        const push = (0.75 - d) / 2;
        a.x -= (dx / d) * push;
        a.z -= (dz / d) * push;
        c.x += (dx / d) * push;
        c.z += (dz / d) * push;
      }
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Duels

/** The ball changes hands in open play; the movement window ends soon after. */
function turnover(s: MatchState, winner: Player, text: string): void {
  winner.act = 3;
  winner.actT = 0.36;
  takeBall(s, winner.id);
  winner.act = 3;
  s.turn = "move";
  s.moveT = Math.min(Math.max(s.moveT, 0), 0.6);
  pushEvent(s, "tackle", text, winner.team);
}

function tryIntercept(s: MatchState, f: Flight): boolean {
  if (f.t < 0.14 || s.ball.y > PLAY.headH) return false;
  const b = s.ball;
  let best: Player | null = null;
  let bestD: number = PLAY.interceptR;
  for (const p of s.players) {
    if (p.team === f.team || p.stun > 0) continue;
    const d = hypot(p.x - b.x, p.z - b.z);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  if (!best) return false;
  turnover(s, best, best.team === s.userTeam ? "قطعت التمريرة!" : "الخصم قطع التمريرة");
  return true;
}

/** The pass has arrived: the nearest man controls it, and a defender touch-tight can nick it. */
function receive(s: MatchState, f: Flight): void {
  const b = s.ball;
  s.flight = null;
  b.vx = 0;
  b.vz = 0;
  b.vy = 0;
  b.y = PITCH.ballR;
  let mine: Player | null = null;
  let mineD: number = PLAY.controlR;
  let theirs: Player | null = null;
  let theirsD: number = PLAY.controlR;
  for (const p of s.players) {
    if (p.stun > 0) continue;
    const d = hypot(p.x - b.x, p.z - b.z);
    if (p.team === f.team && d < mineD) {
      mineD = d;
      mine = p;
    } else if (p.team !== f.team && d < theirsD) {
      theirsD = d;
      theirs = p;
    }
  }
  if (mine && theirs) {
    // A contested ball: whoever is nearer usually wins it.
    if (rnd(s) < clamp(0.3 + (mineD - theirsD) * 0.4, 0.1, 0.85)) mine = null;
    else theirs = null;
  }
  if (mine) takeBall(s, mine.id);
  else if (theirs) turnover(s, theirs, theirs.team === s.userTeam ? "كسبت الكرة!" : "الخصم كسب الكرة");
  // Otherwise the ball is loose and both teams chase it.
}

/** A defender who reaches the man on the ball goes in: wins it, is beaten, or gives a foul away. */
function tryTackle(s: MatchState, c: Player): void {
  if (c.carryT < 0.4) return;
  for (const d of s.players) {
    if (d.team === c.team || d.stun > 0 || d.tackleT > 0) continue;
    if (hypot(d.x - c.x, d.z - c.z) > PLAY.tackleR) continue;
    d.tackleT = 1.4;
    d.act = 3;
    d.actT = 0.36;
    const r = rnd(s);
    const win = d.isKeeper ? 0.8 : clamp(PLAY.tackleWin + (d.pace - c.pace) * 0.05, 0.25, 0.7);
    if (r < win) {
      c.stun = 0.7;
      turnover(s, d, d.team === s.userTeam ? "افتكاك! الكرة معاك" : "الخصم افتك الكرة");
      return;
    }
    if (!d.isKeeper && r > 1 - PLAY.foulChance) {
      const dir = attackDir(c.team);
      const inBox = (PITCH.halfL * dir - c.x) * dir < PITCH.penDepth && Math.abs(c.z) < PITCH.penHalfW;
      awardSetPiece(s, { type: inBox ? "penalty" : "freekick", team: c.team, x: c.x, z: c.z });
      pushEvent(s, inBox ? "penalty" : "whistle", inBox ? "ركلة جزاء!" : "خطأ — ركلة حرة", c.team);
      return;
    }
    // Beaten: the defender is left on the floor for a moment.
    d.stun = 0.8;
  }
}

function resolveShot(s: MatchState, f: Flight): void {
  const b = s.ball;
  const defTeam = (1 - f.team) as 0 | 1;
  const keeper = keeperOf(s, defTeam);
  const z = f.toZ;
  const y = PITCH.ballR + f.arc;
  const onTarget = Math.abs(z) < PITCH.goalHalf - 0.12 && y < PITCH.goalH - 0.08;
  const saved = onTarget && Math.abs(keeper.z - z) <= PLAY.gkReach && keeper.stun <= 0;
  s.flight = null;
  s.penalty = false;
  b.shot = false;

  if (onTarget && !saved) {
    s.score[f.team] += 1;
    s.lastGoalTeam = f.team;
    s.scorer = b.lastTouch;
    s.phase = "goal";
    s.phaseT = 0;
    s.turn = "settle";
    s.controlledId = null;
    pushEvent(s, "goal", f.team === 0 ? "هدف! للأحمر ⚽" : "هدف! للأزرق ⚽", f.team);
    return;
  }
  if (saved) {
    s.saves[defTeam] += 1;
    keeper.act = 3;
    keeper.actT = 0.4;
    // A hard shot into the corner can only be pushed away for a corner.
    if (Math.abs(z) > 2.2 && rnd(s) < 0.45) {
      awardSetPiece(s, { type: "corner", team: f.team, x: b.x, z: z >= 0 ? 1 : -1 });
      pushEvent(s, "save", "تصدي رائع — ركنية", defTeam);
      return;
    }
    takeBall(s, keeper.id);
    s.turn = "settle";
    s.turnT = TIMING.settle + 0.5;
    pushEvent(s, "save", "تصدي الحارس!", defTeam);
    return;
  }
  const post = Math.abs(Math.abs(z) - PITCH.goalHalf) < 0.14 && y < PITCH.goalH;
  awardSetPiece(s, { type: "goalkick", team: defTeam, x: b.x, z: 0 });
  pushEvent(s, "info", post ? "في القائم!" : y >= PITCH.goalH - 0.08 && Math.abs(z) < PITCH.goalHalf ? "فوق العارضة" : "الكرة بره المرمى");
}

// ---------------------------------------------------------------------------------------------
// Simulation

/** Ends the half or the match — only between turns, never while the ball is in the air. */
function checkClock(s: MatchState): boolean {
  if (s.clock >= TIMING.halfClock * 2) {
    s.clock = TIMING.halfClock * 2;
    s.phase = "fulltime";
    s.controlledId = null;
    pushEvent(s, "whistle", "نهاية الماتش");
    return true;
  }
  if (s.half === 1 && s.clock >= TIMING.halfClock) {
    s.clock = TIMING.halfClock;
    s.phase = "halftime";
    s.phaseT = 0;
    s.controlledId = null;
    pushEvent(s, "whistle", "نهاية الشوط الأول");
    return true;
  }
  return false;
}

export function advance(s: MatchState, dtRaw: number): void {
  const dt = clamp(dtRaw, 0, 0.1);
  if (s.phase === "fulltime") return;

  for (const p of s.players) {
    if (p.actT > 0) p.actT = Math.max(0, p.actT - dt);
    if (p.stun > 0) p.stun = Math.max(0, p.stun - dt);
    if (p.tackleT > 0) p.tackleT = Math.max(0, p.tackleT - dt);
  }
  const b = s.ball;

  if (s.phase !== "play") {
    s.phaseT += dt;
    for (const p of s.players) brake(p, dt, 9);
    // A ball left loose by the whistle rolls to a stop.
    if (b.owner == null) {
      const k = Math.exp(-3 * dt);
      b.vx *= k;
      b.vz *= k;
      b.x += b.vx * dt;
      b.z += b.vz * dt;
      b.y = Math.max(PITCH.ballR, b.y + b.vy * dt);
      b.vy = b.y > PITCH.ballR ? b.vy - 9.8 * dt : 0;
      // The net (or the hoardings) stops it.
      const lim = PITCH.halfL + 1.7;
      if (Math.abs(b.x) > lim) {
        b.x = Math.sign(b.x) * lim;
        b.vx = 0;
        b.vz *= 0.5;
      }
    }
    if (s.phase === "goal" && s.phaseT >= TIMING.goalPause) {
      const next = (1 - s.lastGoalTeam) as 0 | 1;
      if (!checkClock(s)) setupKickoff(s, next);
    } else if (s.phase === "halftime" && s.phaseT >= TIMING.halfPause) {
      s.half = 2;
      setupKickoff(s, (1 - s.kickoffTeam) as 0 | 1);
      pushEvent(s, "whistle", "بداية الشوط الثاني");
    } else if (s.phase === "setpiece" && s.phaseT >= TIMING.restartPause) {
      if (!checkClock(s)) applySetPiece(s);
    }
    return;
  }

  let owner = b.owner != null ? s.players[b.owner] : null;

  switch (s.turn) {
    case "hold": {
      // Nothing moves. The user is never rushed; the blue team plays after a short think.
      for (const p of s.players) {
        p.vx = 0;
        p.vz = 0;
      }
      if (!owner) {
        // Should not happen; hand the ball to the nearest player rather than stall.
        s.turn = "move";
        s.moveT = 0.5;
        break;
      }
      ballAtFeet(b, owner, dt);
      if (owner.team !== s.userTeam) {
        s.aiT -= dt;
        if (s.aiT <= 0) autoPlay(s);
      }
      break;
    }

    case "move": {
      s.clock += dt * TIMING.clockRate;
      s.moveT -= dt;
      s.turnT += dt;
      const f = s.flight;
      if (f) {
        f.t += dt;
        ballAtFlight(s, f);
        if (!tryIntercept(s, f) && f.t >= f.T) receive(s, f);
      } else if (!owner) {
        // Loose ball: the first man to it has it.
        let best: Player | null = null;
        let bestD = s.moveT < -5 ? Infinity : PLAY.controlR;
        for (const p of s.players) {
          const d = hypot(p.x - b.x, p.z - b.z);
          if (d < bestD && (p.stun <= 0 || s.moveT < -5)) {
            bestD = d;
            best = p;
          }
        }
        if (best) {
          if (best.team !== b.lastTeam) turnover(s, best, best.team === s.userTeam ? "كسبت الكرة!" : "الخصم كسب الكرة");
          else takeBall(s, best.id);
        }
      }
      owner = b.owner != null ? s.players[b.owner] : null;
      if (owner) {
        owner.carryT += dt;
        tryTackle(s, owner);
        if (s.phase !== "play") return;
      }
      movePlayers(s, dt);
      owner = b.owner != null ? s.players[b.owner] : null;
      if (owner) ballAtFeet(b, owner, dt);
      if (s.moveT <= 0 && owner) {
        s.turn = "settle";
        s.turnT = TIMING.settle;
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
      s.clock += dt * TIMING.clockRate;
      f.t += dt;
      s.shotT += dt;
      ballAtFlight(s, f);
      const defTeam = (1 - f.team) as 0 | 1;
      const keeper = keeperOf(s, defTeam);
      // A defender in the way blocks it (never a penalty: the box is empty).
      if (f.t > 0.08 && b.y < PLAY.headH) {
        for (const p of s.players) {
          if (p.team === f.team || p.isKeeper || p.stun > 0) continue;
          if (hypot(p.x - b.x, p.z - b.z) < PLAY.blockR) {
            s.penalty = false;
            turnover(s, p, p.team === s.userTeam ? "بلوك! صدّيت التسديدة" : "المدافع صد التسديدة");
            return;
          }
        }
      }
      // The keeper reads it after a beat and goes across his line.
      if (f.t > PLAY.gkReact) {
        const tz = clamp(f.toZ, -(PITCH.goalHalf + 0.4), PITCH.goalHalf + 0.4);
        const dz = tz - keeper.z;
        const step = Math.sign(dz) * Math.min(Math.abs(dz), PLAY.gkDiveSpeed * dt);
        keeper.z += step;
        keeper.vx = 0;
        keeper.vz = step / Math.max(dt, 0.0001);
        if (Math.abs(dz) > 0.5) keeper.dive = clamp(keeper.dive + Math.sign(dz) * dt * 5, -1, 1);
      }
      movePlayers(s, dt, keeper.id);
      if (f.t >= f.T) resolveShot(s, f);
      break;
    }

    case "settle": {
      // Everybody eases to a stop; then the next man decides.
      s.clock += dt * TIMING.clockRate;
      s.turnT -= dt;
      for (const p of s.players) {
        brake(p, dt, 22);
        if (p.isKeeper && p.dive !== 0) p.dive = Math.abs(p.dive) < 0.08 ? 0 : p.dive * Math.exp(-6 * dt);
      }
      if (owner) ballAtFeet(b, owner, dt);
      if (s.turnT <= 0) {
        if (checkClock(s)) break;
        for (const p of s.players) p.dive = 0;
        s.turn = "hold";
        s.turnT = 0;
        s.aiT = TIMING.aiThink;
        if (owner && owner.team === s.userTeam) s.controlledId = owner.id;
      }
      break;
    }
  }
}
