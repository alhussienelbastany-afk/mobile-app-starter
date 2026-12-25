// Pure helpers for the drawn-path kick: the ball follows the exact polyline the user drew,
// so the on-screen guide line and the ball's real flight are the same curve.
// No react-native/three imports — bun-testable.

import { PITCH, PLAY, type MatchState, type PathPoint } from "./engine";

export type DrawnPath = {
  /** Points sampled from the finger, in world space, first point = ball position. */
  pts: { x: number; z: number }[];
};

/** Squared distance from point p to segment a-b. */
function segDist2(ax: number, az: number, bx: number, bz: number, px: number, pz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz;
  if (len2 < 1e-9) return (px - ax) * (px - ax) + (pz - az) * (pz - az);
  let k = ((px - ax) * dx + (pz - az) * dz) / len2;
  k = Math.max(0, Math.min(1, k));
  const cx = ax + dx * k - px;
  const cz = az + dz * k - pz;
  return cx * cx + cz * cz;
}

/** Douglas-Peucker simplification that never removes the endpoints. */
export function simplifyPath(pts: { x: number; z: number }[], eps = 0.55): { x: number; z: number }[] {
  if (pts.length < 3) return pts.slice();
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [lo, hi] = stack.pop() as [number, number];
    if (hi - lo < 2) continue;
    let maxD = 0;
    let idx = -1;
    for (let i = lo + 1; i < hi; i += 1) {
      const d2 = segDist2(pts[lo].x, pts[lo].z, pts[hi].x, pts[hi].z, pts[i].x, pts[i].z);
      if (d2 > maxD) {
        maxD = d2;
        idx = i;
      }
    }
    if (maxD > eps * eps) {
      keep[idx] = 1;
      stack.push([lo, idx], [idx, hi]);
    }
  }
  const out: { x: number; z: number }[] = [];
  for (let i = 0; i < pts.length; i += 1) if (keep[i]) out.push(pts[i]);
  return out;
}

/** Merges points closer than `minDist`, preserving order and endpoints. */
export function mergeClose(pts: { x: number; z: number }[], minDist = 1.4): { x: number; z: number }[] {
  if (pts.length < 3) return pts.slice();
  const out: { x: number; z: number }[] = [pts[0]];
  for (let i = 1; i < pts.length - 1; i += 1) {
    const last = out[out.length - 1];
    if (Math.hypot(pts[i].x - last.x, pts[i].z - last.z) >= minDist) out.push(pts[i]);
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/** Signed curl of the path: positive = bends left, negative = right. Drives the visual spin. */
export function pathCurl(pts: { x: number; z: number }[]): number {
  if (pts.length < 3) return 0;
  const ax = pts[pts.length - 1].x - pts[0].x;
  const az = pts[pts.length - 1].z - pts[0].z;
  const chord = Math.hypot(ax, az) || 1;
  let bow = 0;
  for (let i = 1; i < pts.length - 1; i += 1) {
    const dx = pts[i].x - pts[0].x;
    const dz = pts[i].z - pts[0].z;
    // cross product of chord and point offset, normalised by chord length = lateral bow in metres
    bow += (ax * dz - az * dx) / chord;
  }
  bow /= pts.length - 2;
  return Math.max(-1, Math.min(1, bow / 6));
}

/** Total drawn length — this is what the power meter reads. */
export function pathLength(pts: { x: number; z: number }[]): number {
  let d = 0;
  for (let i = 1; i < pts.length; i += 1) d += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
  return d;
}

/** Clamps every point inside the pitch with a small margin. */
export function clampPath(pts: { x: number; z: number }[]): { x: number; z: number }[] {
  const mx = PITCH.halfL - 1.2;
  const mz = PITCH.halfW - 1.2;
  return pts.map((p) => ({ x: Math.max(-mx, Math.min(mx, p.x)), z: Math.max(-mz, Math.min(mz, p.z)) }));
}

export type DrawnKick = {
  /** Polyline the ball will follow, world space, first point = ball start. */
  pts: { x: number; z: number }[];
  /** Path length in metres — the power. */
  length: number;
  /** -1..1 lateral bend (visual side-spin). */
  curl: number;
  /** True when the path ends inside the goal mouth (a shot, not a pass). */
  shot: boolean;
};

/**
 * Builds the kick from the raw drawn points: simplifies, merges, clamps, measures.
 * `minLen` filters accidental taps (those stay taps, handled elsewhere).
 */
export function buildDrawnKick(rawPts: { x: number; z: number }[], minLen = 2.5): DrawnKick | null {
  if (rawPts.length < 2) return null;
  const pts = clampPath(mergeClose(simplifyPath(rawPts), 1.4));
  const len = pathLength(pts);
  if (len < minLen) return null;
  const inGoal =
    Math.abs(pts[pts.length - 1].z) < PITCH.goalHalf &&
    pts[pts.length - 1].x > PITCH.halfL - 1.6;
  return { pts, length: len, curl: pathCurl(pts), shot: inGoal };
}

/**
 * Starts a pass that follows the drawn polyline exactly. The receiver runs onto the END of the
 * drawn path, and the flight samples the same points, so the ball passes through every drawn
 * spot in order. Flight duration comes from the path length, not the straight-line distance.
 */
export function startPathPass(
  s: MatchState,
  passerId: number,
  pts: { x: number; z: number }[],
  curl: number,
): boolean {
  const passer = s.players[passerId];
  if (!passer || pts.length < 2) return false;
  const b = s.ball;
  const first = pts[0];
  if (Math.hypot(first.x - b.x, first.z - b.z) > 2.5) {
    // The path must start at the ball; snap it there so flight and guide agree.
    pts = [{ x: b.x, z: b.z }, ...pts.slice(1)];
  }
  const end = pts[pts.length - 1];
  const total = pathLength(pts);

  // Receiver: teammate nearest the end of the line (not the passer, not the keeper unless close).
  let receiver = -1;
  let bestD = 9;
  for (const q of s.players) {
    if (q.team !== passer.team || q.id === passerId) continue;
    const d = Math.hypot(q.x - end.x, q.z - end.z) + (q.isKeeper ? 4 : 0);
    if (d < bestD) {
      bestD = d;
      receiver = q.id;
    }
  }

  const T = Math.max(0.4, Math.min(2.8, total / PLAY.passSpeed));
  const samples = pts.map((p) => ({ x: p.x, z: p.z }));

  for (const p of s.players) {
    p.vx = 0;
    p.vz = 0;
  }

  const flight = {
    kind: "pass" as const,
    team: passer.team,
    receiver,
    fromX: b.x,
    fromZ: b.z,
    toX: end.x,
    toZ: end.z,
    t: 0,
    T,
    arc: Math.min(1.2, total * 0.02),
    path: samples,
    totalLen: total,
    spin: curl,
  };
  (s as { drawnPath?: { pts: { x: number; z: number }[]; spin: number; endX: number; endZ: number } }).drawnPath = {
    pts: samples,
    spin: curl,
    endX: end.x,
    endZ: end.z,
  };

  s.flight = flight;
  s.turn = "move";
  s.turnT = 0;
  s.moveT = Math.max(TIMING_MOVE, T + 0.6);
  setupRunsPublic(s, passer.team, end.x, end.z, receiver);
  b.owner = null;
  b.passTo = receiver;
  b.shot = false;
  b.lastTouch = passerId;
  b.lastTeam = passer.team;
  passer.act = 1;
  passer.actT = 0.34;
  passer.yaw = Math.atan2(end.z - b.z, end.x - b.x);
  s.controlledId = null;
  s.selectedDefender = null;
  return true;
}

// The two internals below live in engine.ts; imported lazily via declaration to keep this file
// pure (no import cycle at runtime — engine re-exports the real ones).
import { TIMING as TIMING_MOVE, attackDir } from "./engine";
import { setupRuns as setupRunsPublic } from "./engine";

// attackDir is re-exported for callers that pick receiver-side team info.
export { attackDir };
