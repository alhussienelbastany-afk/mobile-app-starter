// Turns the player's finger drag into a match aim: which teammate gets the pass, or a shot at goal.
// Pure math (no react-native/three), unit-testable.

import { attackDir, PITCH, type Aim, type MatchState } from "./engine";

export type AimDrag = {
  /** Drag direction on the pitch surface in world units: +x is the goal the team attacks. */
  wx: number;
  wz: number;
  /** 0..1 strength taken from the finger travel in pixels. */
  power: number;
};

export type AimChoice = {
  aim: Aim;
  targetId: number | null;
  shot: boolean;
  power: number;
};

function wrapAngle(a: number): number {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

/**
 * Picks the best pass target or a goal shot from the drag direction. The drag length sets power.
 * Matches Score! Match feel: point roughly at a teammate to weight the pass, pull far toward the
 * goal to shoot.
 */
export function aimFromDrag(s: MatchState, takerId: number, drag: AimDrag): AimChoice | null {
  const p = s.players[takerId];
  const len = Math.hypot(drag.wx, drag.wz);
  if (len < 0.35) return null;
  const ux = drag.wx / len;
  const uz = drag.wz / len;
  const dir = attackDir(p.team);
  const power = Math.min(1, Math.max(0.2, drag.power));

  // Penalty: direction picks the side, power stays high.
  if (s.phase === "penalty") {
    const side = uz >= 0 ? 1 : -1;
    return {
      aim: { dirX: dir, dirZ: clampAbs(side * Math.max(0.22, Math.abs(uz)), 1.1), power: Math.max(0.86, power), targetId: null, penalty: true },
      targetId: null,
      shot: true,
      power: Math.max(0.86, power),
    };
  }

  const gx = PITCH.halfL * dir;
  const gdx = gx - p.x;
  const gdz = 0 - p.z;
  const gd = Math.hypot(gdx, gdz) || 1;
  const goalAngle = Math.abs(wrapAngle(Math.atan2(gdz / gd, gdx / gd) - Math.atan2(uz, ux)));
  const goalInRange = gd < 42 && goalAngle < 0.5;
  const goalKeeper = s.players.find((q) => q.team !== p.team && q.isKeeper);
  const goalOff = goalKeeper ? Math.sign(goalKeeper.z || 1) * 0.55 : 1;

  // Nearest teammate inside the drag cone, preferring the one closest in angle. A slightly wider
  // cone is kept as a fallback so a swipe towards a teammate is never wasted on empty space.
  type Cand = { q: (typeof s.players)[number]; angle: number; score: number };
  let best: Cand | null = null;
  let wide: Cand | null = null;
  for (const q of s.players) {
    if (q.team !== p.team || q.id === takerId) continue;
    const lead = q.isKeeper ? 0 : 0.35;
    const tx = q.x + q.vx * lead;
    const tz = q.z + q.vz * lead;
    const dx = tx - p.x;
    const dz = tz - p.z;
    const d = Math.hypot(dx, dz);
    if (d < 2 || d > 48) continue;
    const ang = Math.abs(wrapAngle(Math.atan2(dz / d, dx / d) - Math.atan2(uz, ux)));
    // Keepers are only an option when the drag points back at them.
    if (q.isKeeper && (dx * dir > -2 || d > 30)) continue;
    const score = ang + d * 0.0025;
    if (ang <= 0.72 && (!best || score < best.score)) best = { q, angle: ang, score };
    if (ang <= 1.15 && d < 34 && (!wide || score < wide.score)) wide = { q, angle: ang, score };
  }

  // Shooting: the drag points at the goal, is strong, and no teammate sits right on that line.
  const mateOnLine = best && best.angle < 0.16;
  const wantsShot = goalInRange && power > 0.42 && !mateOnLine && (best ? best.angle > goalAngle + 0.08 : true);

  if (wantsShot) {
    // Aim at the open side of the goal, away from the keeper.
    const tz = clampAbs(-goalOff * 2.2 - p.z * 0.1, PITCH.goalHalf - 0.9);
    const sdx = gx - p.x;
    const sdz = tz - p.z;
    const sd = Math.hypot(sdx, sdz) || 1;
    return {
      aim: { dirX: sdx / sd, dirZ: sdz / sd, power, targetId: null },
      targetId: null,
      shot: true,
      power,
    };
  }

  const passTo = best ?? wide;
  if (passTo) {
    const q = passTo.q;
    const dx = q.x - p.x;
    const dz = q.z - p.z;
    const d = Math.hypot(dx, dz) || 1;
    return {
      aim: { dirX: dx / d, dirZ: dz / d, power, targetId: q.id },
      targetId: q.id,
      shot: false,
      power,
    };
  }

  // Through ball into space along the drag direction.
  return { aim: { dirX: ux, dirZ: uz, power, targetId: null }, targetId: null, shot: false, power };
}

function clampAbs(v: number, max: number): number {
  return Math.max(-max, Math.min(max, v));
}
