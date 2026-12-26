// Score! Hero–style challenges: each level drops the ball into a different situation (kickoff,
// build-up, corner, free kick, counter) and asks for a goal. Pure data + a scenario applier, so
// the engine tests can build the same situations.

import { PITCH, setupKickoff, startFrom, type MatchState } from "./engine";

export type Scenario = "open" | "attack" | "corner" | "freekick" | "counter";

export type Level = {
  id: number;
  name: string;
  /** What the level asks for, shown in the match HUD. */
  hint: string;
  scenario: Scenario;
  /** Kicks allowed for three stars; two more still earn two. */
  par: number;
};

export const LEVELS: Level[] = [
  { id: 1, name: "أول تمريرة", hint: "ارسم خط لزميلك ووصل الكورة", scenario: "open", par: 2 },
  { id: 2, name: "بناء الهجمة", hint: "اطلع من نص الملعب وسجّل", scenario: "attack", par: 3 },
  { id: 3, name: "الركنية", hint: "ارسم العرضية… والمرمى قدامك فوق", scenario: "corner", par: 2 },
  { id: 4, name: "ركلة حرة", hint: "دوّر الكورة حول الحائط", scenario: "freekick", par: 2 },
  { id: 5, name: "هجمة مرتدة", hint: "السرعة هي كل حاجة", scenario: "counter", par: 3 },
  { id: 6, name: "النهائي", hint: "آخر هجمة… سجّل وخلّص", scenario: "attack", par: 2 },
];

export function starsFor(level: Level, kicks: number): number {
  if (kicks <= level.par) return 3;
  if (kicks <= level.par + 2) return 2;
  return 1;
}

/** A level is open when it is the first, or the one before it has been beaten. */
export function isUnlocked(progress: Record<string, number>, index: number): boolean {
  if (index <= 0) return true;
  const prev = LEVELS[index - 1];
  return (progress[String(prev.id)] ?? 0) > 0;
}

function place(s: MatchState, id: number, x: number, z: number, yaw?: number): void {
  const p = s.players[id];
  if (!p) return;
  p.x = x;
  p.z = z;
  p.vx = 0;
  p.vz = 0;
  p.yaw = yaw ?? (p.team === 0 ? 0 : Math.PI);
  p.stun = 0;
  p.act = 0;
  p.actT = 0;
  p.dive = 0;
  p.diveT = 0;
  p.guessT = 0;
}

const L = PITCH.halfL;

/**
 * Puts the match into the level's situation. The user's team always attacks +x, so the goal he
 * is shooting at is on the right of the pitch and, with the camera behind the taker, at the top
 * of the phone screen.
 */
export function applyScenario(s: MatchState, scenario: Scenario): void {
  setupKickoff(s, 0);
  const b = s.ball;

  if (scenario === "open") {
    startFrom(s, 10);
    return;
  }

  if (scenario === "corner") {
    // Taker in the corner, the whole box loaded, the keeper on his line.
    place(s, 10, L - 1.4, PITCH.halfW - 1.6, -Math.PI / 2);
    place(s, 9, L - 8, 1.5);
    place(s, 8, L - 11, -4);
    place(s, 6, L - 13, 6);
    place(s, 3, L - 18, -2);
    place(s, 5, L - 22, 1);
    place(s, 0, -L + 2, 0);
    place(s, 11, L - 0.5, 0.6, Math.PI);
    place(s, 12, L - 6, 2);
    place(s, 13, L - 7, -2.5);
    place(s, 14, L - 9, 5);
    place(s, 15, L - 10, -1);
    place(s, 16, L - 5.5, -0.5);
    place(s, 20, L - 24, 12);
    startFrom(s, 10);
    return;
  }

  if (scenario === "freekick") {
    const fx = L - 24;
    place(s, 10, fx, 1.2);
    place(s, 9, L - 9, -3);
    place(s, 8, L - 12, 5);
    place(s, 6, L - 15, -7);
    place(s, 3, L - 19, 3);
    place(s, 0, -L + 2, 0);
    place(s, 11, L - 0.5, 0, Math.PI);
    // The wall: 9.15 m from the ball, between it and the goal.
    place(s, 12, fx + 9.15, -1.3, Math.PI);
    place(s, 13, fx + 9.15, 0, Math.PI);
    place(s, 14, fx + 9.15, 1.3, Math.PI);
    place(s, 15, L - 12, -6);
    place(s, 16, L - 10, 4);
    place(s, 20, L - 26, 10);
    startFrom(s, 10);
    return;
  }

  if (scenario === "counter") {
    place(s, 9, -6, 6);
    place(s, 10, 8, -7);
    place(s, 8, 4, 12);
    place(s, 6, -14, -2);
    place(s, 0, -L + 2, 0);
    place(s, 11, L - 0.5, 0, Math.PI);
    place(s, 12, 18, 0);
    place(s, 13, 22, 9);
    place(s, 14, 26, -7);
    place(s, 15, 34, 3);
    place(s, 16, 30, -3);
    startFrom(s, 9);
    return;
  }

  // "attack": a midfielder on the ball at halfway, the front four already on the move.
  place(s, 6, -4, 0);
  place(s, 9, 16, -14);
  place(s, 10, 16, 14);
  place(s, 7, 8, -8);
  place(s, 8, 8, 8);
  place(s, 3, -18, -10);
  place(s, 5, -18, 10);
  place(s, 0, -L + 2, 0);
  place(s, 11, L - 0.5, 0, Math.PI);
  place(s, 12, 24, 0);
  place(s, 13, 27, 11);
  place(s, 14, 27, -11);
  place(s, 15, 34, 4);
  place(s, 16, 32, -4);
  place(s, 17, 12, -2);
  place(s, 18, 10, 6);
  place(s, 20, 20, -16);
  place(s, 21, 20, 16);
  startFrom(s, 6);
  b.lastTeam = 0;
}

/** Where a scenario starts the ball — used by the HUD and the tests. */
export function scenarioBall(s: MatchState): { x: number; z: number } {
  return { x: s.ball.x, z: s.ball.z };
}
