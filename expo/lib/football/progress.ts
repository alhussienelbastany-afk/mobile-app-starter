// Level progress: how many stars the player earned on each level. Stored on the device
// (AsyncStorage — localStorage on web), so progress survives a reload.

import AsyncStorage from "@react-native-async-storage/async-storage";

const KEY = "line-goal.progress.v1";

export type Progress = Record<string, number>;

export async function loadProgress(): Promise<Progress> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as Progress) : {};
  } catch {
    return {};
  }
}

/** Records the best result for a level and returns the whole progress map. */
export async function saveStars(levelId: number, stars: number): Promise<Progress> {
  const all = await loadProgress();
  const key = String(levelId);
  if (stars > (all[key] ?? 0)) {
    all[key] = stars;
    try {
      await AsyncStorage.setItem(KEY, JSON.stringify(all));
    } catch {
      // The session still shows the result; only the save failed.
    }
  }
  return all;
}

export function totalStars(progress: Progress): number {
  return Object.values(progress).reduce((sum, n) => sum + (Number(n) || 0), 0);
}
