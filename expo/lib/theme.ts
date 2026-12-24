import { DarkTheme, DefaultTheme, type Theme } from "expo-router";
import { colorScheme, useColorScheme } from "nativewind";
import { type ColorValue, DynamicColorIOS, Platform, StyleSheet } from "react-native";

export { innerRadius, radius } from "./radius";

// Spacing steps in pt; the same names as the Tailwind spacing tokens.
export const space = { inline: 4, stack: 8, item: 12, inset: 16, margin: 20, group: 32, pause: 48, hero: 96 } as const;

// One device pixel: the width of every separator line (`border-hairline`, `h-hairline` in classes).
export const hairline = StyleSheet.hairlineWidth;

// Hex mirror of the RGB channels in global.css — change a token in both places.
// Idea: every attack is a drawing on the coach's tactics board. Motion verb: the ball runs along the line.
export const palette = {
  light: {
    background: "#14532d",
    foreground: "#ffffff",
    card: "#1b6436",
    cardForeground: "#ffffff",
    primary: "#ffd23f",
    primaryForeground: "#1a2a12",
    secondary: "#1f6b3c",
    secondaryForeground: "#ffffff",
    muted: "#1f6b3c",
    mutedForeground: "#c9e2d2",
    destructive: "#ff6b5e",
    destructiveForeground: "#2a0a07",
    border: "#2e6a45",
    input: "#1f6b3c",
    pitch: "#23804a",
    pitchBand: "#1f7443",
    chalk: "#f3f7f1",
    net: "#cfe0d4",
    team: "#ffd23f",
    teamInk: "#1a2a12",
    rival: "#e5484d",
    rivalEdge: "#7d1d21",
    ball: "#ffffff",
    marker: "#fff3b8",
    edge: "#0e3a20",
  },
  dark: {
    background: "#0b2e1a",
    foreground: "#ffffff",
    card: "#123f25",
    cardForeground: "#ffffff",
    primary: "#ffd23f",
    primaryForeground: "#1a2a12",
    secondary: "#154a2b",
    secondaryForeground: "#ffffff",
    muted: "#154a2b",
    mutedForeground: "#b8d4c3",
    destructive: "#ff6b5e",
    destructiveForeground: "#2a0a07",
    border: "#24462f",
    input: "#154a2b",
    pitch: "#1a6238",
    pitchBand: "#175833",
    chalk: "#e6efe8",
    net: "#b4cdbd",
    team: "#ffd23f",
    teamInk: "#1a2a12",
    rival: "#e5484d",
    rivalEdge: "#7d1d21",
    ball: "#ffffff",
    marker: "#fff3b8",
    edge: "#07200f",
  },
} as const;

export type ColorScheme = keyof typeof palette;
export type ThemeColors = { [K in keyof (typeof palette)["light"]]: string };

// NativeWind's store is what `dark:` utilities read, so hook colors and utilities cannot disagree.
export function useAppColorScheme(): ColorScheme {
  return useColorScheme().colorScheme === "dark" ? "dark" : "light";
}

export function useThemeColors(): ThemeColors {
  return palette[useAppColorScheme()];
}

/**
 * A color with a light and a dark value, for style props on every platform (`DynamicColorIOS` throws on Android).
 *
 * iOS swaps it natively when the appearance changes. Android and web return the value for the scheme at the time
 * of the call, so call it while rendering a component that re-renders on a scheme change (one using `useThemeColors`).
 */
export function dynamicColor(light: string, dark: string): ColorValue {
  if (Platform.OS === "ios") return DynamicColorIOS({ light, dark });
  return colorScheme.get() === "dark" ? dark : light;
}

function navigationTheme(scheme: ColorScheme, base: Theme): Theme {
  const colors = palette[scheme];
  return {
    ...base,
    colors: {
      primary: colors.primary,
      background: colors.background,
      card: colors.card,
      text: colors.foreground,
      border: colors.border,
      notification: colors.destructive,
    },
  };
}

export const navigationThemes: Record<ColorScheme, Theme> = {
  light: navigationTheme("light", DefaultTheme),
  dark: navigationTheme("dark", DarkTheme),
};
