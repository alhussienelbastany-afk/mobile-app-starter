import { describe, expect, test } from "bun:test";

import { simulate, type Board } from "./engine";
import { LEVELS, starsFor, startBoard } from "./levels";

const line = (ax: number, ay: number, bx: number, by: number) => [ax, ay, bx, by];
/** A curve from a to b bowed sideways by `bow` units. */
function curve(ax: number, ay: number, bx: number, by: number, bow: number): number[] {
  const len = Math.hypot(bx - ax, by - ay) || 1;
  const cx = (ax + bx) / 2 + (-(by - ay) / len) * bow * 2;
  const cy = (ay + by) / 2 + ((bx - ax) / len) * bow * 2;
  const out: number[] = [];
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    out.push((1 - t) ** 2 * ax + 2 * (1 - t) * t * cx + t * t * bx, (1 - t) ** 2 * ay + 2 * (1 - t) * t * cy + t * t * by);
  }
  return out;
}

const BOWS = [0, 10, -10, 20, -20, 30, -30];
/** Fewest lines that score from this board, or -1. */
function solve(board: Board, depth: number): number {
  const h = board.players[board.holder];
  for (const gx of [37, 42, 50, 58, 63])
    for (const bow of BOWS) if (simulate(board, curve(h.x, h.y, gx, -3, bow)).outcome === "goal") return 1;
  if (depth <= 1) return -1;
  let best = -1;
  board.players.forEach((p, i) => {
    if (i === board.holder) return;
    for (const bow of BOWS) {
      const play = simulate(board, curve(h.x, h.y, p.x, p.y, bow));
      if (play.outcome !== "pass" || play.receiver !== i) continue;
      const rest = solve(play.next, depth - 1);
      if (rest > 0 && (best < 0 || rest + 1 < best)) best = rest + 1;
    }
  });
  return best;
}

describe("rules", () => {
  const open: Board = { players: [{ n: 8, x: 50, y: 110 }, { n: 9, x: 50, y: 40 }], holder: 0, defenders: [], keeperX: 50 };

  test("a line to a free teammate is a completed pass", () => {
    const play = simulate(open, line(50, 110, 50, 40));
    expect(play.outcome).toBe("pass");
    expect(play.next.holder).toBe(1);
  });

  test("a defender standing on the line cuts the pass out", () => {
    const play = simulate({ ...open, defenders: [{ x: 50, y: 75 }] }, line(50, 110, 50, 40));
    expect(play.outcome).toBe("intercepted");
  });

  test("a close shot to the corner is a goal", () => {
    const close: Board = { ...open, players: [open.players[0], { n: 9, x: 50, y: 28 }], holder: 1 };
    expect(simulate(close, line(50, 28, 37, -3)).outcome).toBe("goal");
  });

  test("a shot from far out is saved", () => {
    expect(simulate(open, line(50, 110, 40, -3)).outcome).toBe("saved");
  });

  test("a line that ends on nobody loses the ball", () => {
    expect(simulate(open, line(50, 110, 90, 90)).outcome).toBe("lost");
  });

  test("stars: three on the first try, two on the second, one after", () => {
    expect([starsFor(1), starsFor(2), starsFor(3), starsFor(9)]).toEqual([3, 2, 1, 1]);
  });
});

describe("attacks", () => {
  for (const level of LEVELS) {
    test(`attack ${level.id} can be scored, but not with one shot from the start`, () => {
      const lines = solve(startBoard(level), 4);
      expect(lines).toBeGreaterThan(1);
    }, 60000);
  }
});
