import { keeperRest, type Board, type Player, type Pt } from "./engine";

export type Level = { id: number; name: string; players: Player[]; holder: number; defenders: Pt[] };

const p = (n: number, x: number, y: number): Player => ({ n, x, y });
const d = (x: number, y: number): Pt => ({ x, y });

export const LEVELS: Level[] = [
  { id: 1, name: "أول لمسة", holder: 0, players: [p(8, 50, 112), p(9, 50, 32)], defenders: [] },
  { id: 2, name: "حائط الصد", holder: 0, players: [p(8, 50, 112), p(10, 24, 78), p(9, 52, 36)], defenders: [d(50, 74)] },
  {
    id: 3,
    name: "على الطرف",
    holder: 0,
    players: [p(6, 30, 115), p(7, 78, 84), p(10, 40, 52), p(9, 66, 30)],
    defenders: [d(38, 82), d(58, 56)],
  },
  {
    id: 4,
    name: "واحد اثنان",
    holder: 0,
    players: [p(8, 50, 118), p(11, 26, 88), p(10, 70, 66), p(9, 36, 40)],
    defenders: [d(50, 92), d(48, 62), d(56, 30)],
  },
  {
    id: 5,
    name: "العرضية",
    holder: 0,
    players: [p(3, 20, 112), p(11, 14, 60), p(7, 84, 70), p(9, 54, 26)],
    defenders: [d(30, 84), d(52, 60), d(42, 30), d(68, 34)],
  },
  {
    id: 6,
    name: "بين الخطوط",
    holder: 0,
    players: [p(6, 50, 120), p(8, 50, 84), p(11, 22, 58), p(7, 78, 50), p(9, 50, 30)],
    defenders: [d(38, 100), d(62, 100), d(50, 60), d(36, 36), d(64, 40)],
  },
  { id: 7, name: "المنحنى", holder: 0, players: [p(10, 50, 110), p(9, 50, 32)], defenders: [d(50, 72), d(46, 54)] },
  {
    id: 8,
    name: "الضغط العالي",
    holder: 0,
    players: [p(5, 50, 122), p(3, 18, 96), p(2, 82, 96), p(8, 34, 62), p(10, 70, 54), p(9, 52, 28)],
    defenders: [d(40, 108), d(60, 108), d(28, 78), d(72, 76), d(50, 48), d(44, 24)],
  },
  {
    id: 9,
    name: "القائم البعيد",
    holder: 0,
    players: [p(2, 80, 112), p(7, 84, 62), p(11, 22, 52), p(9, 46, 30)],
    defenders: [d(70, 86), d(60, 58), d(34, 40), d(56, 24), d(40, 70)],
  },
  {
    id: 10,
    name: "النهائي",
    holder: 0,
    players: [p(5, 50, 124), p(3, 20, 100), p(2, 82, 96), p(8, 30, 66), p(10, 72, 60), p(11, 26, 30), p(9, 62, 28)],
    defenders: [d(50, 104), d(34, 84), d(66, 80), d(50, 62), d(40, 44), d(58, 42), d(50, 20)],
  },
];

/** The board an attack starts from. */
export function startBoard(level: Level): Board {
  return {
    players: level.players,
    holder: level.holder,
    defenders: level.defenders.map((x) => ({ ...x })),
    keeperX: keeperRest(level.players[level.holder]),
  };
}

/** Stars for scoring: three on the first try, two on the second, one after that. */
export function starsFor(attempts: number): number {
  return attempts <= 1 ? 3 : attempts === 2 ? 2 : 1;
}
