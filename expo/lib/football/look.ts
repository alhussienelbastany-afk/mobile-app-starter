// How the player and the match look — chosen in the main menu and handed to the 3D scene.
// Plain data only (no three/react), so the menu and the scene can share it.

export type SceneLook = {
  /** Index into SKIN_TONES. */
  skin: number;
  /** Index into HAIR_TONES. */
  hair: number;
  /** Index into KIT_PRESETS. */
  kit: number;
};

export type SceneOptions = {
  /** Draw the pass-option rings and lanes. */
  guides: boolean;
  /** Camera distance multiplier: 1 = wide (default), < 1 = closer. */
  zoom: number;
};

export const KIT_PRESETS = [
  { name: "أحمر", shirt: 0xe11d2e, shorts: 0xffffff, socks: 0xe11d2e, boot: 0x141414 },
  { name: "أبيض", shirt: 0xf7f7f7, shorts: 0x1b1b1b, socks: 0xf7f7f7, boot: 0x141414 },
  { name: "أسود", shirt: 0x15181f, shorts: 0xf7f7f7, socks: 0x15181f, boot: 0x141414 },
  { name: "أخضر", shirt: 0x18a84b, shorts: 0xffffff, socks: 0x18a84b, boot: 0x141414 },
  { name: "أصفر", shirt: 0xf5b400, shorts: 0x1b1b1b, socks: 0xf5b400, boot: 0x141414 },
];

export const SKIN_TONES = [0xf2c9a0, 0xe0a97a, 0xb9784a, 0x8a5732, 0x5e3a22];
export const HAIR_TONES = [0x16100d, 0x2f1e14, 0x0b0b0b, 0x6b4423];

export const DEFAULT_LOOK: SceneLook = { skin: 1, hair: 0, kit: 0 };
export const DEFAULT_OPTIONS: SceneOptions = { guides: true, zoom: 1 };
