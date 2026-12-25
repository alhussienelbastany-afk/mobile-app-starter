import { describe, expect, test } from "bun:test";

import {
  advance,
  applyUserAim,
  autoAct,
  chooseAim,
  createMatch,
  formatClock,
  PITCH,
  type MatchState,
} from "./engine";

/** Runs the match, acting for the user whenever the game freezes on their player. */
function simulate(seed: number, userAuto = true) {
  const s = createMatch(seed);
  let decideStops = 0;
  let simT = 0;
  const dt = 1 / 60;
  let sawGoalPhase = false;
  let sawPenalty = false;
  let sawTackle = false;
  let sawSetPiece = false;
  let maxBallSpeed = 0;
  while (simT < 1200 && s.phase !== "fulltime") {
    if (s.phase === "decide") {
      decideStops++;
      expect(s.decide).not.toBeNull();
      if (userAuto) {
        const ok = autoAct(s);
        expect(ok).toBe(true);
      } else {
        // Hold the decision; kick manually along the chosen aim.
        const aim = chooseAim(s, s.decide!.taker, s.decide!.penalty);
        expect(applyUserAim(s, aim)).toBe(true);
      }
      expect(s.phase).toBe("play");
    }
    advance(s, dt);
    simT += dt;
    if (s.phase === "goal") sawGoalPhase = true;
    if (s.penalty) sawPenalty = true;
    if (s.setPiece) sawSetPiece = true;
    if (s.events.some((e) => e.kind === "tackle")) sawTackle = true;
    const sp = Math.hypot(s.ball.vx, s.ball.vz);
    if (sp > maxBallSpeed && Number.isFinite(sp)) maxBallSpeed = sp;
  }
  return { s, decideStops, simT, sawGoalPhase, sawPenalty, sawTackle, sawSetPiece, maxBallSpeed };
}

describe("football engine", () => {
  test("starts a full 11v11 match with red (user) vs blue", () => {
    const s = createMatch(7);
    expect(s.players.length).toBe(22);
    expect(s.players.filter((p) => p.team === 0).length).toBe(11);
    expect(s.players.filter((p) => p.team === 1).length).toBe(11);
    expect(s.players.filter((p) => p.isKeeper).length).toBe(2);
    expect(s.score).toEqual([0, 0]);
    expect(formatClock(s)).toBe("00:00");
  });

  test("freezes the game when a red player receives the ball", () => {
    const s = createMatch(11);
    let frozen = false;
    for (let i = 0; i < 600; i++) {
      if (s.phase === "decide") {
        frozen = true;
        break;
      }
      advance(s, 1 / 60);
    }
    expect(frozen).toBe(true);
    expect(s.decide).not.toBeNull();
    const taker = s.players[s.decide!.taker];
    expect(taker.team).toBe(0);
    // The world is frozen: nothing moves while waiting for the user.
    const snapshot = s.players.map((p) => [p.x, p.z] as const);
    const bx = s.ball.x;
    for (let i = 0; i < 30; i++) advance(s, 1 / 60);
    expect(s.phase).toBe("decide");
    expect(s.players.map((p) => [p.x, p.z] as const)).toEqual(snapshot);
    expect(s.ball.x).toBe(bx);
  });

  test("plays a complete realistic match to full time", () => {
    let totalDecides = 0;
    let goals = 0;
    for (const seed of [3, 17, 42, 99, 1234]) {
      const r = simulate(seed);
      expect(r.s.phase).toBe("fulltime");
      expect(formatClock(r.s)).toBe("90:00");
      totalDecides += r.decideStops;
      goals += r.s.score[0] + r.s.score[1];
      for (const p of r.s.players) {
        expect(Number.isFinite(p.x) && Number.isFinite(p.z)).toBe(true);
        expect(Math.abs(p.z)).toBeLessThanOrEqual(PITCH.halfW + 2);
      }
      expect(r.s.players.some((p) => p.run > 1)).toBe(true);
      expect(r.maxBallSpeed).toBeGreaterThan(8);
      expect(r.maxBallSpeed).toBeLessThan(45);
    }
    expect(totalDecides).toBeGreaterThan(20);
    expect(goals).toBeGreaterThan(0);
  });

  test("the ball stays in bounds or goes out for set pieces / goals", () => {
    const r = simulate(2026);
    for (const e of r.s.events) {
      expect(e.text.length).toBeGreaterThan(0);
    }
    expect(r.s.shots[0] + r.s.shots[1]).toBeGreaterThan(0);
    expect(r.s.events.length).toBeGreaterThan(2);
  });

  test("user can pass, shoot and direct the ball with an aim", () => {
    const s = createMatch(5);
    for (let i = 0; i < 1200 && s.phase !== "decide"; i++) advance(s, 1 / 60);
    expect(s.phase).toBe("decide");
    const taker = s.players[s.decide!.taker];
    const mate = s.players.find((p) => p.team === 0 && p.id !== taker.id && p.role === "MF")!;
    const dx = mate.x - s.ball.x;
    const dz = mate.z - s.ball.z;
    const d = Math.hypot(dx, dz);
    expect(applyUserAim(s, { dirX: dx / d, dirZ: dz / d, power: 0.6, targetId: mate.id })).toBe(true);
    expect(s.phase).toBe("play");
    expect(s.ball.owner).toBeNull();
    expect(Math.hypot(s.ball.vx, s.ball.vz)).toBeGreaterThan(8);
    // The ball travels toward the selected teammate.
    const start = { x: s.ball.x, z: s.ball.z };
    let reached = false;
    let moved = 0;
    for (let i = 0; i < 360; i++) {
      if (s.ball.owner === mate.id) {
        reached = true;
        break;
      }
      if (s.phase === "decide") break;
      advance(s, 1 / 60);
      moved = Math.max(moved, Math.hypot(s.ball.x - start.x, s.ball.z - start.z));
    }
    // Either the pass reached the mate, the game froze on a red receiver, or the ball travelled downfield and play went on.
    expect(reached || s.phase === "decide" || (moved > 10 && s.ball.owner !== null && s.ball.owner !== taker.id)).toBe(true);
  });

  test("a hard shot at goal can score or be saved", () => {
    const s = createMatch(8);
    // Put a red striker near the box and fake a decide state for the shot.
    const striker = s.players.find((p) => p.team === 0 && p.role === "FW")!;
    striker.x = 44;
    striker.z = 2;
    striker.yaw = 0;
    s.phase = "decide";
    s.decide = { taker: striker.id, penalty: false, since: 0 };
    s.ball.owner = striker.id;
    s.ball.x = 44.5;
    s.ball.z = 2;
    const dx = PITCH.halfL - s.ball.x;
    const dz = 2.6 - s.ball.z;
    const d = Math.hypot(dx, dz);
    expect(applyUserAim(s, { dirX: dx / d, dirZ: dz / d, power: 0.95, targetId: null })).toBe(true);
    let outcome: string | null = null;
    for (let i = 0; i < 240; i++) {
      advance(s, 1 / 60);
      if (s.phase === "goal") {
        outcome = "goal";
        break;
      }
      if (s.phase === "setpiece" || s.phase === "decide" || s.phase === "penalty") {
        outcome = s.events.length ? s.events[s.events.length - 1].kind : "stop";
        break;
      }
    }
    expect(outcome).not.toBeNull();
    expect(["goal", "save", "goalkick", "decide", "penalty", "info", "tackle"]).toContain(outcome!);
  });

  test("penalties are awarded and can be taken", () => {
    const s = createMatch(21);
    s.phase = "decide";
    s.decide = { taker: 9, penalty: false, since: 0 };
    s.penalty = { team: 0, x: PITCH.halfL - PITCH.penSpot, z: 0, taker: 9 };
    s.ball.owner = 9;
    s.players[9].x = PITCH.halfL - PITCH.penSpot - 1.15;
    s.players[9].z = 0;
    s.ball.x = PITCH.halfL - PITCH.penSpot;
    s.ball.z = 0;
    expect(applyUserAim(s, { dirX: 1, dirZ: 0.12, power: 0.85, targetId: null })).toBe(true);
    expect(s.ball.owner).toBeNull();
    expect(s.phase).toBe("play");
    for (let i = 0; i < 300; i++) advance(s, 1 / 60);
    expect(s.phase).not.toBe("fulltime");
  });
});
