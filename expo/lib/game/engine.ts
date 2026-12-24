// Pure rules of Line Goal: no react-native imports, so `bun test` can run them.

export type Pt = { x: number; y: number };
export type Player = Pt & { n: number };

/** The pitch in its own units; the goal is on the top edge (y = 0). */
export const FIELD = { w: 100, h: 140, goalL: 34, goalR: 66, keeperY: 4 } as const;

export const RULES = {
  ballSpeed: 95,
  defenderSpeed: 18,
  defenderReach: 4.5,
  defenderReaction: 0.1,
  keeperSpeed: 22,
  keeperReach: 5,
  catchRadius: 5,
  /** How close to the ball carrier a line has to start. */
  grabRadius: 11,
  minLength: 6,
  maxLength: 170,
  /** The ball rolls on this far past the end of the line. */
  followThrough: 14,
  fps: 60,
} as const;

export type Board = { players: Player[]; holder: number; defenders: Pt[]; keeperX: number };
export type Outcome = "pass" | "goal" | "saved" | "intercepted" | "lost";

export type Play = {
  outcome: Outcome;
  /** The teammate who received the ball, on a pass. */
  receiver: number;
  frames: number;
  ballX: number[];
  ballY: number[];
  /** Defender positions, flat: frame * defenders * 2. */
  def: number[];
  keeper: number[];
  /** The board after the play. */
  next: Board;
};

const dist = (ax: number, ay: number, bx: number, by: number) => Math.hypot(ax - bx, ay - by);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Where the keeper stands before a play: shaded toward the ball carrier's side. */
export function keeperRest(holder: Pt): number {
  return 50 + clamp((holder.x - 50) * 0.25, -8, 8);
}

/** Whether a line starting at `p` picks up the ball. */
export function canStart(board: Board, p: Pt): boolean {
  const h = board.players[board.holder];
  return dist(p.x, p.y, h.x, h.y) <= RULES.grabRadius;
}

/** Length of a line of flat [x0, y0, x1, y1, ...] points. */
export function pathLength(flat: readonly number[]): number {
  let len = 0;
  for (let i = 2; i < flat.length; i += 2) len += dist(flat[i], flat[i + 1], flat[i - 2], flat[i - 1]);
  return len;
}

/** The drawn line from the ball carrier, resampled one unit apart, capped, then rolled on in its last direction. */
export function preparePath(start: Pt, flat: readonly number[]): Pt[] {
  const raw: Pt[] = [{ x: start.x, y: start.y }];
  for (let i = 2; i < flat.length; i += 2) raw.push({ x: flat[i], y: flat[i + 1] });
  const out: Pt[] = [raw[0]];
  let carried = 0;
  let total = 0;
  for (let i = 1; i < raw.length && total < RULES.maxLength; i++) {
    const a = raw[i - 1];
    const b = raw[i];
    const seg = dist(a.x, a.y, b.x, b.y);
    if (seg === 0) continue;
    let at = 1 - carried;
    while (at <= seg && total < RULES.maxLength) {
      out.push({ x: a.x + ((b.x - a.x) * at) / seg, y: a.y + ((b.y - a.y) * at) / seg });
      total += 1;
      at += 1;
    }
    carried = seg - (at - 1);
  }
  if (out.length < 2) return out;
  const last = out[out.length - 1];
  const back = out[Math.max(0, out.length - 7)];
  const d = dist(last.x, last.y, back.x, back.y) || 1;
  const ux = (last.x - back.x) / d;
  const uy = (last.y - back.y) / d;
  for (let i = 1; i <= RULES.followThrough; i++) out.push({ x: last.x + ux * i, y: last.y + uy * i });
  return out;
}

/** Plays one drawn line on a board and returns every frame of it with its result. */
export function simulate(board: Board, flat: readonly number[]): Play {
  const start = board.players[board.holder];
  const path = preparePath(start, flat);
  const total = path.length - 1;
  const step = RULES.ballSpeed / RULES.fps;
  const defs = board.defenders.map((d) => ({ x: d.x, y: d.y }));
  let keeperX = board.keeperX;
  const ballX: number[] = [];
  const ballY: number[] = [];
  const def: number[] = [];
  const keeper: number[] = [];
  let outcome: Outcome = "lost";
  let receiver = -1;

  for (let k = 0; k < 2000; k++) {
    const t = k / RULES.fps;
    const d = Math.min(k * step, total);
    const i = Math.min(Math.floor(d), total - 1 < 0 ? 0 : total - 1);
    const f = d - i;
    const a = path[i];
    const b = path[Math.min(i + 1, total)];
    const bx = a.x + (b.x - a.x) * f;
    const by = a.y + (b.y - a.y) * f;

    if (t > RULES.defenderReaction) {
      const move = RULES.defenderSpeed / RULES.fps;
      for (const dfd of defs) {
        // Each defender runs for the nearest point of the line the ball has not reached yet.
        let best = bx;
        let bestY = by;
        let bestD = dist(dfd.x, dfd.y, bx, by);
        for (let j = i + 1; j <= total; j++) {
          const dd = dist(dfd.x, dfd.y, path[j].x, path[j].y);
          if (dd < bestD) {
            bestD = dd;
            best = path[j].x;
            bestY = path[j].y;
          }
        }
        if (bestD > 0.001) {
          const m = Math.min(move, bestD);
          dfd.x += ((best - dfd.x) / bestD) * m;
          dfd.y += ((bestY - dfd.y) / bestD) * m;
        }
      }
      // The keeper reads the line: he goes where it will cross his line, or follows the ball until it does.
      let aim = bx;
      for (let j = i + 1; j <= total; j++) {
        if (path[j].y <= FIELD.keeperY) {
          aim = path[j].x;
          break;
        }
      }
      const kTarget = clamp(aim, FIELD.goalL + 3, FIELD.goalR - 3);
      const km = RULES.keeperSpeed / RULES.fps;
      keeperX += clamp(kTarget - keeperX, -km, km);
    }

    ballX.push(bx);
    ballY.push(by);
    for (const dfd of defs) def.push(dfd.x, dfd.y);
    keeper.push(keeperX);

    if (defs.some((dfd) => dist(dfd.x, dfd.y, bx, by) < RULES.defenderReach)) {
      outcome = "intercepted";
      break;
    }
    if (by < 7 && Math.abs(bx - keeperX) < RULES.keeperReach) {
      outcome = "saved";
      break;
    }
    if (by <= 0) {
      outcome = bx > FIELD.goalL && bx < FIELD.goalR ? "goal" : "lost";
      break;
    }
    if (bx < 0 || bx > FIELD.w || by > FIELD.h) break;
    if (d > RULES.minLength) {
      receiver = board.players.findIndex(
        (p, idx) => idx !== board.holder && dist(p.x, p.y, bx, by) < RULES.catchRadius,
      );
      if (receiver >= 0) {
        outcome = "pass";
        break;
      }
    }
    if (d >= total) break;
  }

  const next: Board =
    outcome === "pass"
      ? { players: board.players, holder: receiver, defenders: defs, keeperX }
      : { ...board, defenders: defs, keeperX };
  return { outcome, receiver, frames: ballX.length, ballX, ballY, def, keeper, next };
}
