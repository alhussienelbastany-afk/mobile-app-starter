// Pure geometry for the drawn-path kick: the finger's world points become the exact polyline the
// ball will travel, so the dotted guide under the finger and the ball's real flight are the same
// curve. No react-native/three imports — bun-testable.

import { PITCH } from "./engine";

export type Pt = { x: number; z: number };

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
export function simplifyPath(pts: Pt[], eps = 0.5): Pt[] {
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
  const out: Pt[] = [];
  for (let i = 0; i < pts.length; i += 1) if (keep[i]) out.push(pts[i]);
  return out;
}

/** Merges points closer than `minDist`, preserving order and endpoints. */
export function mergeClose(pts: Pt[], minDist = 1.2): Pt[] {
  if (pts.length < 3) return pts.slice();
  const out: Pt[] = [pts[0]];
  for (let i = 1; i < pts.length - 1; i += 1) {
    const last = out[out.length - 1];
    if (Math.hypot(pts[i].x - last.x, pts[i].z - last.z) >= minDist) out.push(pts[i]);
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/** Total drawn length in metres — this is what sets the power of the kick. */
export function pathLength(pts: Pt[]): number {
  let d = 0;
  for (let i = 1; i < pts.length; i += 1) d += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
  return d;
}

/** Clamps every point inside the pitch with a small margin. */
export function clampPath(pts: Pt[]): Pt[] {
  const mx = PITCH.halfL - 1.2;
  const mz = PITCH.halfW - 1.2;
  return pts.map((p) => ({ x: Math.max(-mx, Math.min(mx, p.x)), z: Math.max(-mz, Math.min(mz, p.z)) }));
}

/** Signed curl of the path: positive = bends left, negative = right. Drives the visual spin. */
export function pathCurl(pts: Pt[]): number {
  if (pts.length < 3) return 0;
  const ax = pts[pts.length - 1].x - pts[0].x;
  const az = pts[pts.length - 1].z - pts[0].z;
  const chord = Math.hypot(ax, az) || 1;
  let bow = 0;
  for (let i = 1; i < pts.length - 1; i += 1) {
    const dx = pts[i].x - pts[0].x;
    const dz = pts[i].z - pts[0].z;
    bow += (ax * dz - az * dx) / chord;
  }
  bow /= pts.length - 2;
  return Math.max(-1, Math.min(1, bow / 6));
}

/** Cumulative arc length of every vertex, so a flight can be sampled by distance travelled. */
export function cumulative(pts: Pt[]): number[] {
  const cum = [0];
  for (let i = 1; i < pts.length; i += 1) {
    cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
  }
  return cum;
}

/** Evenly spaced points along the polyline — the dots of the on-screen guide. */
export function samplePath(pts: Pt[], step = 1.3, max = 70): Pt[] {
  if (pts.length < 2) return pts.slice();
  const out: Pt[] = [pts[0]];
  let carry = 0;
  for (let i = 1; i < pts.length; i += 1) {
    const a = pts[i - 1];
    const b = pts[i];
    const seg = Math.hypot(b.x - a.x, b.z - a.z);
    if (seg < 1e-6) continue;
    let t = step - carry;
    while (t <= seg) {
      out.push({ x: a.x + ((b.x - a.x) * t) / seg, z: a.z + ((b.z - a.z) * t) / seg });
      t += step;
      if (out.length >= max) return out;
    }
    carry = seg - (t - step);
  }
  const end = pts[pts.length - 1];
  const last = out[out.length - 1];
  if (Math.hypot(end.x - last.x, end.z - last.z) > step * 0.5 && out.length < max) out.push(end);
  return out;
}

/**
 * How hard the kick is: how long the drawn line is and how fast the finger flicked it.
 * A short slow drag rolls the ball; a long fast flick hammers it.
 */
export function kickPower(length: number, pixelsPerSecond: number): number {
  const len = Math.min(1, Math.max(0, length / 45));
  const flick = Math.min(1, Math.max(0, pixelsPerSecond / 900));
  return Math.min(1, Math.max(0.2, 0.3 + len * 0.4 + flick * 0.45));
}

export type DrawnKick = {
  /** Polyline the ball follows, world space. */
  pts: Pt[];
  /** Path length in metres — the power of the kick. */
  length: number;
  /** -1..1 lateral bend, for the visual spin. */
  curl: number;
  /** True when the path ends inside the goal mouth (a shot, not a pass). */
  shot: boolean;
};

/**
 * Builds the kick from the raw finger points: simplifies, merges, clamps and measures.
 * Returns null for a tap (too short to be a drawn line).
 */
export function buildDrawnKick(rawPts: Pt[], minLen = 2.5): DrawnKick | null {
  if (rawPts.length < 2) return null;
  const pts = clampPath(mergeClose(simplifyPath(rawPts), 1.2));
  const len = pathLength(pts);
  if (len < minLen) return null;
  const end = pts[pts.length - 1];
  const inGoal = Math.abs(end.z) < PITCH.goalHalf && Math.abs(end.x) > PITCH.halfL - 2.2;
  return { pts, length: len, curl: pathCurl(pts), shot: inGoal };
}
