import { describe, expect, test } from "bun:test";

import { advance, createMatch, startDrawnKick, userCarrier } from "./engine";
import { applyScenario, isUnlocked, LEVELS, starsFor } from "./levels";
import { buildDrawnKick, pathLength } from "./path";

describe("drawn line", () => {
  test("a tap is not a line", () => {
    expect(buildDrawnKick([{ x: 0, z: 0 }, { x: 0.4, z: 0.2 }])).toBeNull();
  });

  test("length is measured along the drawn line", () => {
    const pts = [
      { x: 0, z: 0 },
      { x: 0, z: 10 },
      { x: 10, z: 10 },
    ];
    expect(pathLength(pts)).toBeCloseTo(20, 5);
    const kick = buildDrawnKick(pts)!;
    expect(kick.length).toBeCloseTo(20, 5);
    expect(kick.shot).toBe(false);
  });

  test("the ball follows the polyline, not the straight chord", () => {
    const s = createMatch(41);
    const c = userCarrier(s)!;
    // Clear the lanes: this test is about the geometry, not about a defender cutting it out.
    for (const q of s.players) {
      if (q.team !== 1 || q.isKeeper) continue;
      q.x = -45;
      q.z = q.z >= 0 ? 26 : -26;
    }
    const corner = { x: c.x + 14, z: c.z + 12 };
    const pts = [
      { x: c.x + 2, z: c.z + 10 },
      corner,
      { x: c.x + 14, z: c.z - 8 },
    ];
    expect(startDrawnKick(s, c.id, pts)).toBe(true);
    expect(s.turn).toBe("move");

    let closestToCorner = Infinity;
    for (let i = 0; i < 240; i += 1) {
      advance(s, 1 / 60);
      closestToCorner = Math.min(closestToCorner, Math.hypot(s.ball.x - corner.x, s.ball.z - corner.z));
    }
    // The straight chord from the ball to the end never comes near that vertex.
    expect(closestToCorner).toBeLessThan(1.6);
    // And the ball finishes on the last drawn point.
    const end = pts[pts.length - 1];
    expect(Math.hypot(s.ball.x - end.x, s.ball.z - end.z)).toBeLessThan(9);
  });
});

describe("levels", () => {
  test("the corner level starts with the taker and the ball in the corner", () => {
    const s = createMatch(3);
    applyScenario(s, "corner");
    expect(userCarrier(s)).not.toBeNull();
    expect(s.ball.x).toBeGreaterThan(46);
    expect(Math.abs(s.ball.z)).toBeGreaterThan(28);
  });

  test("every scenario hands the user the ball", () => {
    for (const level of LEVELS) {
      const s = createMatch(5);
      applyScenario(s, level.scenario);
      expect(userCarrier(s)).not.toBeNull();
      expect(s.turn).toBe("hold");
    }
  });

  test("stars reward fewer moves and levels unlock in order", () => {
    const l = LEVELS[0];
    expect(starsFor(l, l.par)).toBe(3);
    expect(starsFor(l, l.par + 1)).toBe(2);
    expect(starsFor(l, l.par + 9)).toBe(1);
    expect(isUnlocked({}, 0)).toBe(true);
    expect(isUnlocked({}, 1)).toBe(false);
    expect(isUnlocked({ [String(LEVELS[0].id)]: 2 }, 1)).toBe(true);
  });
});
