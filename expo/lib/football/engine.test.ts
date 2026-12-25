import { describe, expect, test } from "bun:test";

import {
  advance,
  applyUserAim,
  applyUserTackle,
  createMatch,
  opponentCarrier,
  PITCH,
  selectDefender,
  TIMING,
  userCarrier,
  type MatchState,
} from "./engine";

function run(s: MatchState, seconds: number) {
  const frames = Math.round(seconds * 60);
  for (let i = 0; i < frames; i += 1) advance(s, 1 / 60);
}

function mateOf(s: MatchState, pid: number) {
  const p = s.players[pid];
  const mate = s.players.find((q) => q.team === p.team && q.id !== pid && !q.isKeeper);
  if (!mate) throw new Error("no teammate");
  return mate;
}

describe("turn based play", () => {
  test("everyone stands still while the user holds the ball", () => {
    const s = createMatch(7);
    expect(userCarrier(s)).not.toBeNull();
    expect(s.turn).toBe("hold");
    const before = s.players.map((p) => ({ x: p.x, z: p.z }));
    run(s, 3);
    s.players.forEach((p, i) => {
      expect(p.x).toBeCloseTo(before[i].x, 3);
      expect(p.z).toBeCloseTo(before[i].z, 3);
    });
    expect(s.turn).toBe("hold");
    // The clock does not run while the user is thinking.
    expect(s.clock).toBe(0);
  });

  test("a pass travels, the receiver runs onto it, then the pitch freezes again", () => {
    const s = createMatch(9);
    const carrier = userCarrier(s)!;
    const mate = mateOf(s, carrier.id);
    const ballStart = { x: s.ball.x, z: s.ball.z };
    const mateStart = { x: mate.x, z: mate.z };

    const ok = applyUserAim(s, {
      dirX: mate.x - s.ball.x,
      dirZ: mate.z - s.ball.z,
      power: 0.6,
      targetId: mate.id,
    });
    expect(ok).toBe(true);
    expect(s.turn).toBe("move");
    expect(s.flight).not.toBeNull();
    // A pass never takes longer than ~3 s.
    expect(s.flight!.T).toBeLessThanOrEqual(3);

    run(s, 0.5);
    expect(Math.hypot(s.ball.x - ballStart.x, s.ball.z - ballStart.z)).toBeGreaterThan(1);
    expect(Math.hypot(mate.x - mateStart.x, mate.z - mateStart.z)).toBeGreaterThan(0.2);

    run(s, 4);
    expect(s.ball.owner).not.toBeNull();
    const owner = s.players[s.ball.owner!];
    expect(["hold", "settle"]).toContain(s.turn);
    expect(owner.team).toBe(0);

    // Frozen again: nobody moves on the next second.
    const still = s.players.map((p) => ({ x: p.x, z: p.z }));
    run(s, 1);
    s.players.forEach((p, i) => {
      expect(p.x).toBeCloseTo(still[i].x, 3);
      expect(p.z).toBeCloseTo(still[i].z, 3);
    });
  });

  test("both teams run for three seconds after a pass, then everything stops", () => {
    const s = createMatch(21);
    const carrier = userCarrier(s)!;
    const mate = mateOf(s, carrier.id);
    const before = s.players.map((p) => ({ x: p.x, z: p.z }));
    applyUserAim(s, { dirX: mate.x - s.ball.x, dirZ: mate.z - s.ball.z, power: 0.6, targetId: mate.id });

    run(s, 1.2);
    const moved = (team: 0 | 1) =>
      s.players.filter((p, i) => p.team === team && Math.hypot(p.x - before[i].x, p.z - before[i].z) > 0.5).length;
    expect(moved(0)).toBeGreaterThan(2);
    expect(moved(1)).toBeGreaterThan(2);
    expect(s.turn).toBe("move");

    run(s, 3);
    const frozen = s.players.map((p) => ({ x: p.x, z: p.z }));
    run(s, 1);
    s.players.forEach((p, i) => {
      expect(p.x).toBeCloseTo(frozen[i].x, 3);
      expect(p.z).toBeCloseTo(frozen[i].z, 3);
    });
  });

  test("the blue team waits its own turn, then plays its kick by itself", () => {
    const s = createMatch(23);
    const blue = s.players.find((p) => p.team === 1 && p.role === "MF")!;
    s.phase = "play";
    s.ball.owner = blue.id;
    s.turn = "hold";
    s.turnT = 0;
    s.aiT = TIMING.aiHold;

    // While it picks its pass, nobody moves — the same freeze the user's turn gets.
    const before = s.players.map((p) => ({ x: p.x, z: p.z }));
    run(s, 1);
    expect(s.ball.owner).toBe(blue.id);
    s.players.forEach((p, i) => {
      expect(p.x).toBeCloseTo(before[i].x, 3);
      expect(p.z).toBeCloseTo(before[i].z, 3);
    });

    // Then it kicks without any input and the movement window opens.
    let kicked = false;
    for (let i = 0; i < 300 && !kicked; i += 1) {
      advance(s, 1 / 60);
      kicked = s.turn === "move";
    }
    expect(kicked).toBe(true);
    expect(s.ball.owner).not.toBe(blue.id);
  });

  test("the drawn line can end anywhere — the corner included", () => {
    const s = createMatch(31);
    const c = userCarrier(s)!;
    // Clear the lane: this test is about the drawn line, not about a defender cutting it out.
    for (const q of s.players) {
      if (q.team !== 1) continue;
      q.x = -44;
      q.z = q.z >= 0 ? 20 : -20;
    }
    const cornerX = PITCH.halfL - 3;
    const cornerZ = PITCH.halfW - 4;
    const ok = applyUserAim(s, {
      dirX: 0.9,
      dirZ: 0.4,
      power: 0.6,
      targetId: null,
      shot: false,
      point: { x: cornerX, z: cornerZ },
    });
    expect(ok).toBe(true);
    expect(s.turn).toBe("move");
    // The ball is played exactly to the point under the finger, nobody standing there.
    expect(s.flight).not.toBeNull();
    expect(s.flight!.toX).toBeCloseTo(cornerX, 5);
    expect(s.flight!.toZ).toBeCloseTo(cornerZ, 5);
    expect(s.flight!.receiver).toBeGreaterThanOrEqual(-1);

    run(s, 2.7);
    expect(Math.hypot(s.ball.x - cornerX, s.ball.z - cornerZ)).toBeLessThan(5);
  });

  test("runs are role-shaped: defenders hold back, the attack spreads to the flanks", () => {
    const s = createMatch(33);
    const carrier = userCarrier(s)!;
    // Pass to a midfielder so both forwards get their own channel run.
    const mate = s.players.find((p) => p.team === 0 && p.role === "MF" && p.id !== carrier.id)!;
    applyUserAim(s, { dirX: mate.x - s.ball.x, dirZ: mate.z - s.ball.z, power: 0.5, targetId: mate.id });
    const runs = s.runs!;
    const landing = s.flight!.toX;

    // The back line of the team in possession never pushes past the ball.
    const backs = s.players.filter((p) => p.team === 0 && p.role === "DF");
    expect(backs.length).toBe(4);
    for (const p of backs) expect(runs[p.id].x).toBeLessThan(landing);

    // The two forwards split wide to opposite flanks instead of queueing up front.
    const fw = s.players.filter((p) => p.team === 0 && p.role === "FW");
    expect(fw.length).toBe(2);
    expect(Math.abs(runs[fw[0].id].z)).toBeGreaterThan(18);
    expect(Math.abs(runs[fw[1].id].z)).toBeGreaterThan(18);
    expect(Math.sign(runs[fw[0].id].z)).not.toBe(Math.sign(runs[fw[1].id].z));

    // The defending team drops men between the ball and their own goal (team 1 defends +x).
    const theirGoal = PITCH.halfL;
    for (const p of s.players.filter((q) => q.team === 1 && q.role === "DF")) {
      expect(runs[p.id].x).toBeGreaterThan(landing);
      expect(runs[p.id].x).toBeLessThan(theirGoal);
    }
  });

  test("an opponent standing in the lane cuts the pass out", () => {
    const s = createMatch(11);
    const carrier = userCarrier(s)!;
    const mate = mateOf(s, carrier.id);
    mate.x = 0;
    mate.z = -20;
    const opp = s.players.find((p) => p.team === 1 && !p.isKeeper)!;
    opp.x = (s.ball.x + mate.x) / 2;
    opp.z = (s.ball.z + mate.z) / 2;

    applyUserAim(s, {
      dirX: mate.x - s.ball.x,
      dirZ: mate.z - s.ball.z,
      power: 0.5,
      targetId: mate.id,
    });
    run(s, 4);
    expect(s.ball.owner).not.toBeNull();
    expect(s.players[s.ball.owner!].team).toBe(1);
    expect(opponentCarrier(s)).not.toBeNull();
  });

  test("pick a player then tap the carrier to win the ball back", () => {
    const s = createMatch(13);
    const opp = s.players.find((p) => p.team === 1 && p.role === "MF")!;
    s.ball.owner = opp.id;
    s.turn = "hold";
    s.phase = "play";
    opp.x = 6;
    opp.z = 0;

    const defender = s.players.find((p) => p.team === 0 && p.role === "DF")!;
    defender.x = 0;
    defender.z = 0;

    expect(selectDefender(s, defender.id)).toBe(true);
    expect(s.selectedDefender).toBe(defender.id);
    expect(applyUserTackle(s, defender.id)).toBe(true);
    expect(s.turn).toBe("press");

    const startDist = Math.hypot(defender.x - opp.x, defender.z - opp.z);
    run(s, 3);
    expect(["hold", "settle"]).toContain(s.turn);
    // The defender ran at the carrier.
    expect(Math.hypot(defender.x - opp.x, defender.z - opp.z)).toBeLessThan(startDist);
    // Either he won it or the opponent kept it — never a stuck press.
    expect(s.press).toBeNull();
    expect(s.ball.owner).not.toBeNull();
  });

  test("a shot at goal either scores or is stopped by the keeper", () => {
    const s = createMatch(17);
    const carrier = userCarrier(s)!;
    carrier.x = 34;
    carrier.z = 0;
    s.ball.x = carrier.x + 0.42;
    s.ball.z = 0;
    s.score = [0, 0];
    const before = s.score.slice();
    applyUserAim(s, { dirX: 1, dirZ: 0.15, power: 0.9, targetId: null });
    expect(s.turn).toBe("shot");
    run(s, 3);
    const scored = s.score[0] > before[0];
    const saved = s.saves[1] > 0;
    expect(scored || saved || s.phase === "goal").toBe(true);
  });
});
