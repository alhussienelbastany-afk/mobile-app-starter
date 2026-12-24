import { describe, expect, test } from "bun:test";

import { aimFromDrag } from "./aim";
import { createMatch, type MatchState } from "./engine";

function setup(): { s: MatchState; takerId: number; mateId: number } {
  const s = createMatch(5);
  const taker = s.players.find((p) => p.team === 0 && p.role === "MF")!;
  const mate = s.players.find((p) => p.team === 0 && p.role === "FW")!;
  s.phase = "play";
  taker.x = 0;
  taker.z = 0;
  s.ball.owner = taker.id;
  s.ball.x = 0.5;
  s.ball.z = 0;
  return { s, takerId: taker.id, mateId: mate.id };
}

describe("drag aim", () => {
  test("pointing at a teammate picks him for the pass", () => {
    const { s, takerId, mateId } = setup();
    const mate = s.players[mateId];
    mate.x = 18;
    mate.z = 0;
    const c = aimFromDrag(s, takerId, { wx: 1, wz: 0, power: 0.4 });
    expect(c).not.toBeNull();
    expect(c!.targetId).toBe(mateId);
    expect(c!.shot).toBe(false);
    expect(c!.power).toBeCloseTo(0.4, 5);
  });

  test("pulling toward the goal with power shoots instead of passing", () => {
    const { s, takerId, mateId } = setup();
    const mate = s.players[mateId];
    mate.x = 4;
    mate.z = 20;
    const taker = s.players[takerId];
    taker.x = 30;
    taker.z = 0;
    s.ball.x = 30.5;
    s.ball.z = 0;
    const c = aimFromDrag(s, takerId, { wx: 1, wz: 0, power: 0.9 });
    expect(c).not.toBeNull();
    expect(c!.shot).toBe(true);
    expect(c!.targetId).toBeNull();
    expect(c!.aim.dirX).toBeGreaterThan(0.5);
  });

  test("a small power pointing at goal is a pass/through ball, not a shot", () => {
    const { s, takerId } = setup();
    const taker = s.players[takerId];
    taker.x = 30;
    taker.z = 0;
    s.ball.x = 30.5;
    s.ball.z = 0;
    for (const p of s.players) if (p.team === 0 && p.id !== takerId) { p.x = 20; p.z = 30; }
    const c = aimFromDrag(s, takerId, { wx: 1, wz: 0, power: 0.2 });
    expect(c).not.toBeNull();
    expect(c!.shot).toBe(false);
  });

  test("a tiny drag produces no aim at all", () => {
    const { s, takerId } = setup();
    expect(aimFromDrag(s, takerId, { wx: 0.1, wz: 0.1, power: 0.2 })).toBeNull();
  });
});
