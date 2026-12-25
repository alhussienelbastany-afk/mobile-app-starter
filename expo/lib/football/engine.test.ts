import { describe, expect, test } from "bun:test";

import {
  advance,
  applyUserAim,
  chooseAim,
  createMatch,
  formatClock,
  PITCH,
  userCarrier,
  type MatchState,
} from "./engine";

/** Runs the match, letting the user's team act through a simple auto policy. */
function simulate(seed: number, userAuto = true) {
  const s = createMatch(seed);
  let simT = 0;
  const dt = 1 / 60;
  let sawGoalPhase = false;
  let sawPenalty = false;
  let sawTackle = false;
  let sawSetPiece = false;
  let maxBallSpeed = 0;
  let maxBallStep = 0;
  let userActions = 0;
  while (simT < 1200 && s.phase !== "fulltime") {
    const carrier = userCarrier(s);
    if (carrier && userAuto && s.actLockT <= 0) {
      userActions++;
      const aim = chooseAim(s, carrier.id, s.phase === "penalty");
      expect(applyUserAim(s, aim)).toBe(true);
    }
    const bx = s.ball.x;
    const bz = s.ball.z;
    const phaseBefore = s.phase;
    advance(s, dt);
    simT += dt;
    // Restarts (kick-off, set pieces, penalties) legitimately place the ball; only open play
    // must never teleport it.
    if (phaseBefore === "play" && s.phase === "play") {
      const step = Math.hypot(s.ball.x - bx, s.ball.z - bz);
      if (step > maxBallStep) maxBallStep = step;
    }
    if (s.phase === "goal") sawGoalPhase = true;
    if (s.penalty) sawPenalty = true;
    if (s.setPiece) sawSetPiece = true;
    if (s.events.some((e) => e.kind === "tackle")) sawTackle = true;
    const sp = Math.hypot(s.ball.vx, s.ball.vz);
    if (sp > maxBallSpeed && Number.isFinite(sp)) maxBallSpeed = sp;
  }
  return { s, simT, sawGoalPhase, sawPenalty, sawTackle, sawSetPiece, maxBallSpeed, maxBallStep, userActions };
}

/** Advances until a red player is on the ball and the user can act. */
function untilUserBall(s: MatchState, frames = 900) {
  for (let i = 0; i < frames; i += 1) {
    const c = userCarrier(s);
    if (c && s.actLockT <= 0) return c;
    advance(s, 1 / 60);
  }
  return null;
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

  test("the game waits for the user's kick, then both teams move for 3 seconds and it waits again", () => {
    const s = createMatch(11);
    const carrier = untilUserBall(s);
    expect(carrier).not.toBeNull();
    expect(s.turn).toBe("wait");

    // Waiting: nothing moves and the match clock stands still, however long the user takes.
    const frozen = { clock: s.clock, pos: s.players.map((p) => [p.x, p.z]) };
    for (let i = 0; i < 240; i += 1) advance(s, 1 / 60);
    expect(s.clock).toBe(frozen.clock);
    s.players.forEach((p, i) => {
      expect(p.x).toBe(frozen.pos[i][0]);
      expect(p.z).toBe(frozen.pos[i][1]);
    });

    // The kick starts the movement window.
    expect(applyUserAim(s, chooseAim(s, carrier!.id, false))).toBe(true);
    expect(s.turn).toBe("move");
    let moveTime = 0;
    let frames = 0;
    while (s.phase === "play" && s.turn === "move" && frames < 1200) {
      advance(s, 1 / 60);
      moveTime += 1 / 60;
      frames += 1;
    }
    if (s.phase === "play") {
      expect(s.turn).toBe("wait");
      expect(moveTime).toBeGreaterThanOrEqual(3 - 1e-6);
      expect(s.ball.owner).not.toBeNull();
    }
    for (const team of [0, 1]) {
      const moved = s.players.filter(
        (p, i) => p.team === team && Math.hypot(p.x - frozen.pos[i][0], p.z - frozen.pos[i][1]) > 1,
      );
      expect(moved.length).toBeGreaterThan(3);
    }
  });

  test("the blue team also waits, then plays its own kick", () => {
    const s = createMatch(11);
    let waited = false;
    for (let i = 0; i < 6000 && !waited; i += 1) {
      const c = userCarrier(s);
      if (c && s.actLockT <= 0) applyUserAim(s, chooseAim(s, c.id, false));
      advance(s, 1 / 60);
      const owner = s.ball.owner == null ? null : s.players[s.ball.owner];
      waited = s.phase === "play" && s.turn === "wait" && owner != null && owner.team === 1;
    }
    expect(waited).toBe(true);
    // Blue stands still while it picks, then kicks without any input from the user.
    const before = s.players.map((p) => [p.x, p.z]);
    for (let i = 0; i < 30; i += 1) advance(s, 1 / 60);
    expect(s.turn).toBe("wait");
    s.players.forEach((p, i) => expect(Math.hypot(p.x - before[i][0], p.z - before[i][1])).toBe(0));
    for (let i = 0; i < 60; i += 1) advance(s, 1 / 60);
    expect(s.turn).toBe("move");
  });

  test("a pass travels to the teammate, who runs onto it and takes possession", () => {
    const s = createMatch(5);
    const taker = untilUserBall(s);
    expect(taker).not.toBeNull();
    const mate = s.players
      .filter((p) => p.team === 0 && !p.isKeeper && p.id !== taker!.id)
      .sort((a, b) => Math.hypot(b.x - taker!.x, b.z - taker!.z) - Math.hypot(a.x - taker!.x, a.z - taker!.z))[0];
    const startBall = { x: s.ball.x, z: s.ball.z };
    const mateStart = { x: mate.x, z: mate.z };
    const dist0 = Math.hypot(mate.x - startBall.x, mate.z - startBall.z);
    expect(dist0).toBeGreaterThan(12);
    const dx = mate.x - s.ball.x;
    const dz = mate.z - s.ball.z;
    const d = Math.hypot(dx, dz);
    expect(applyUserAim(s, { dirX: dx / d, dirZ: dz / d, power: 0.6, targetId: mate.id })).toBe(true);
    // The ball leaves the passer at once.
    expect(s.ball.owner).toBeNull();
    expect(s.ball.passTo).toBe(mate.id);
    expect(Math.hypot(s.ball.vx, s.ball.vz)).toBeGreaterThan(6);

    let bestDist = dist0;
    let maxStep = 0;
    let receivedBy = -1;
    let steps = 0;
    for (let i = 0; i < 240; i += 1) {
      const bx = s.ball.x;
      const bz = s.ball.z;
      advance(s, 1 / 60);
      steps += 1;
      maxStep = Math.max(maxStep, Math.hypot(s.ball.x - bx, s.ball.z - bz));
      bestDist = Math.min(bestDist, Math.hypot(s.ball.x - mate.x, s.ball.z - mate.z));
      if (s.ball.owner != null) {
        receivedBy = s.ball.owner;
        break;
      }
    }
    const mateRun = Math.hypot(mate.x - mateStart.x, mate.z - mateStart.z);
    // The ball never teleports: at 1/60 s it can only move a fraction of a metre per step.
    expect(maxStep).toBeLessThan(1.2);
    // The ball actually reached the receiver's area instead of stopping at the passer's feet.
    expect(bestDist).toBeLessThan(2);
    // The receiver moved to meet it.
    expect(mateRun).toBeGreaterThan(1);
    // Possession is with a red player again (the intended receiver or the man next to him).
    expect(receivedBy).toBeGreaterThanOrEqual(0);
    expect(s.players[receivedBy].team).toBe(0);
    expect(steps).toBeLessThan(240);
  });

  test("the carrier keeps the ball while running with it", () => {
    const s = createMatch(13);
    const carrier = untilUserBall(s);
    expect(carrier).not.toBeNull();
    let lost = false;
    for (let i = 0; i < 90; i += 1) {
      advance(s, 1 / 60);
      if (s.ball.owner != null && s.ball.owner !== carrier!.id && s.players[s.ball.owner].team === 0) {
        // Only a tackle or a pass may change possession, never a dropped ball.
        const ev = s.events[s.events.length - 1];
        if (!ev || ev.kind !== "tackle") lost = true;
      }
      if (s.ball.owner == null && s.ball.lockT <= 0 && s.ball.passTo < 0) {
        // A loose ball after a while with nobody having kicked it means it was dropped.
        const ev = s.events[s.events.length - 1];
        if (!ev || ev.kind !== "tackle") lost = true;
      }
    }
    expect(lost).toBe(false);
    expect(Math.hypot(s.ball.x - carrier!.x, s.ball.z - carrier!.z)).toBeLessThan(2.2);
  });

  test("an opponent standing in the lane cuts the pass out", () => {
    const s = createMatch(5);
    const taker = untilUserBall(s);
    expect(taker).not.toBeNull();
    const mate = s.players
      .filter((p) => p.team === 0 && !p.isKeeper && p.id !== taker!.id)
      .sort((a, b) => Math.hypot(b.x - taker!.x, b.z - taker!.z) - Math.hypot(a.x - taker!.x, a.z - taker!.z))[0];
    // Park a blue defender right on the passing line, ten metres from the receiver.
    const blue = s.players.find((p) => p.team === 1 && !p.isKeeper)!;
    const bx = s.ball.x;
    const bz = s.ball.z;
    const t = 0.62;
    blue.x = bx + (mate.x - bx) * t;
    blue.z = bz + (mate.z - bz) * t;
    blue.vx = 0;
    blue.vz = 0;
    const dx = mate.x - bx;
    const dz = mate.z - bz;
    const d = Math.hypot(dx, dz);
    expect(applyUserAim(s, { dirX: dx / d, dirZ: dz / d, power: 0.6, targetId: mate.id })).toBe(true);
    let owner = -1;
    for (let i = 0; i < 240 && owner < 0; i += 1) {
      advance(s, 1 / 60);
      if (s.ball.owner != null) owner = s.ball.owner;
    }
    expect(owner).toBeGreaterThanOrEqual(0);
    expect(s.players[owner].team).toBe(1);
  });

  test("a shot at goal can score or be saved", () => {
    const s = createMatch(8);
    const striker = s.players.find((p) => p.team === 0 && p.role === "FW")!;
    striker.x = 44;
    striker.z = 2;
    striker.yaw = 0;
    s.phase = "play";
    s.ball.owner = striker.id;
    s.ball.x = 44.5;
    s.ball.z = 2;
    s.ball.y = PITCH.ballR;
    s.ball.vx = 0;
    s.ball.vz = 0;
    s.controlledId = striker.id;
    s.turn = "wait";
    const dx = PITCH.halfL - s.ball.x;
    const dz = 2.6 - s.ball.z;
    const d = Math.hypot(dx, dz);
    expect(applyUserAim(s, { dirX: dx / d, dirZ: dz / d, power: 0.95, targetId: null })).toBe(true);
    let outcome: string | null = null;
    for (let i = 0; i < 240; i += 1) {
      advance(s, 1 / 60);
      if (s.phase === "goal") {
        outcome = "goal";
        break;
      }
      if (s.phase === "setpiece" || s.phase === "penalty") {
        outcome = s.events.length ? s.events[s.events.length - 1].kind : "stop";
        break;
      }
      if (s.ball.owner != null) {
        outcome = s.events.length ? s.events[s.events.length - 1].kind : "save";
        break;
      }
    }
    expect(outcome).not.toBeNull();
    expect(["goal", "save", "goalkick", "penalty", "info", "tackle", "stop"]).toContain(outcome!);
  });

  test("plays a complete match to full time with goals", () => {
    let goals = 0;
    let actions = 0;
    for (const seed of [3, 17, 42, 99, 1234]) {
      const r = simulate(seed);
      expect(r.s.phase).toBe("fulltime");
      expect(formatClock(r.s)).toBe("90:00");
      goals += r.s.score[0] + r.s.score[1];
      actions += r.userActions;
      for (const p of r.s.players) {
        expect(Number.isFinite(p.x) && Number.isFinite(p.z)).toBe(true);
        expect(Math.abs(p.z)).toBeLessThanOrEqual(PITCH.halfW + 2);
      }
      expect(r.s.players.some((p) => p.run > 1)).toBe(true);
      expect(r.maxBallSpeed).toBeGreaterThan(8);
      expect(r.maxBallSpeed).toBeLessThan(45);
      // No frame where the ball jumps across the pitch.
      expect(r.maxBallStep).toBeLessThan(1.2);
    }
    expect(actions).toBeGreaterThan(20);
    expect(goals).toBeGreaterThan(0);
  });

  test("penalties can be taken by the user", () => {
    const s = createMatch(21);
    s.phase = "penalty";
    s.penalty = { team: 0, x: PITCH.halfL - PITCH.penSpot, z: 0, taker: 9 };
    s.ball.owner = 9;
    s.players[9].x = PITCH.halfL - PITCH.penSpot - 1.15;
    s.players[9].z = 0;
    s.ball.x = PITCH.halfL - PITCH.penSpot;
    s.ball.z = 0;
    s.actLockT = 0;
    expect(applyUserAim(s, { dirX: 1, dirZ: 0.12, power: 0.85, targetId: null })).toBe(true);
    expect(s.ball.owner).toBeNull();
    expect(s.phase).toBe("play");
    for (let i = 0; i < 300; i += 1) advance(s, 1 / 60);
    expect(s.phase).not.toBe("fulltime");
  });
});
