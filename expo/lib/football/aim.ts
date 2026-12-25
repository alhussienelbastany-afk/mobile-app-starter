// Turns the player's finger drag into a match aim: which teammate gets the pass, or a shot at goal.
// Pure math (no react-native/three), unit-testable.

import { attackDir, PITCH, PLAY, type Aim, type MatchState } from "./engine";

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
      aim: { dirX: sdx / sd, dirZ: sdz / sd, power, targetId: null, shot: true },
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
      aim: { dirX: dx / d, dirZ: dz / d, power, targetId: q.id, shot: false },
      targetId: q.id,
      shot: false,
      power,
    };
  }

  // Through ball into the space the drag points at.
  const reach = Math.min(46, Math.max(9, power * 34));
  return {
    aim: {
      dirX: ux,
      dirZ: uz,
      power,
      targetId: null,
      shot: false,
      point: { x: p.x + ux * reach, z: p.z + uz * reach },
    },
    targetId: null,
    shot: false,
    power,
  };
}

/**
 * Aim by pointing: the finger sits on the pitch where the ball should go. A teammate near the
 * finger gets the pass, the goal mouth is a shot, anywhere else is a ball into that space.
 * `stickyId` is the teammate picked on the previous frame, kept until another is clearly closer.
 */
export function aimFromPoint(
  s: MatchState,
  takerId: number,
  pt: { x: number; z: number },
  stickyId: number | null = null,
): AimChoice | null {
  const p = s.players[takerId];
  if (!p) return null;
  const dx = pt.x - p.x;
  const dz = pt.z - p.z;
  const d = Math.hypot(dx, dz);
  // Letting go on the carrier himself cancels the kick.
  if (d < 1.8) return null;
  if (s.phase === "penalty") return aimFromDrag(s, takerId, { wx: dx, wz: dz, power: 1 });

  const dir = attackDir(p.team);
  const gx = PITCH.halfL * dir;
  const goalDist = Math.hypot(gx - p.x, p.z);

  // Nearest teammate to the finger.
  let mate: (typeof s.players)[number] | null = null;
  let mateD = Infinity;
  for (const q of s.players) {
    if (q.team !== p.team || q.id === takerId) continue;
    const qd = Math.hypot(q.x - pt.x, q.z - pt.z) - (q.id === stickyId ? 1.5 : 0);
    if (qd < mateD) {
      mateD = qd;
      mate = q;
    }
  }
  const snap = Math.min(8, Math.max(3.5, 3 + d * 0.12));

  // Finger in the goal mouth: shoot at that side of the goal.
  const inGoalMouth = pt.x * dir > PITCH.halfL - 7 && Math.abs(pt.z) < PITCH.goalHalf + 3.5;
  if (inGoalMouth && goalDist < 45 && !(mate && mateD < 2)) {
    const tz = clampAbs(pt.z, PITCH.goalHalf - 0.6);
    const sdx = gx - p.x;
    const sdz = tz - p.z;
    const sd = Math.hypot(sdx, sdz) || 1;
    const power = Math.min(1, Math.max(0.62, 0.62 + goalDist / 70));
    return {
      aim: { dirX: sdx / sd, dirZ: sdz / sd, power, targetId: null, shot: true },
      targetId: null,
      shot: true,
      power,
    };
  }

  if (mate && mateD < snap) {
    const mx = mate.x - p.x;
    const mz = mate.z - p.z;
    const md = Math.hypot(mx, mz) || 1;
    // Weighted to the receiver's feet; the bar shows how long the pass is.
    return {
      aim: { dirX: mx / md, dirZ: mz / md, power: 0.6, targetId: mate.id, shot: false },
      targetId: mate.id,
      shot: false,
      power: Math.min(1, Math.max(0.2, md / 40)),
    };
  }

  // Free line into space: the ball goes exactly where the finger is, corner or not.
  const speed = Math.sqrt(2 * PLAY.rollDecel * d);
  const power = Math.min(0.9, Math.max(0.25, (speed - 9) / 22));
  return {
    aim: { dirX: dx / d, dirZ: dz / d, power, targetId: null, shot: false, point: { x: pt.x, z: pt.z } },
    targetId: null,
    shot: false,
    power: Math.min(1, d / 40),
  };
}

function clampAbs(v: number, max: number): number {
  return Math.max(-max, Math.min(max, v));
}
