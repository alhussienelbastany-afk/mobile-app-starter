import { Pressable, Text, View } from "react-native";

// Native fallback: the 3D match runs in the browser build.
export function MatchView({
  onExit,
}: {
  onExit: () => void;
  onNewMatch: () => void;
  seed: number;
  look?: unknown;
  options?: unknown;
  level?: unknown;
  onResult?: (levelId: number, stars: number) => void;
  onRetry?: () => void;
  onNext?: () => void;
}) {
  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: "#0b1c10", padding: 24 }}>
      <Text style={{ color: "#fff", fontSize: 20, fontWeight: "800", textAlign: "center" }}>
        الماتش ثلاثي الأبعاد متاح على نسخة الويب
      </Text>
      <Text style={{ color: "rgba(255,255,255,0.7)", fontSize: 14, textAlign: "center", marginTop: 8 }}>
        افتح اللعبة على المتصفح من الموبايل أو الكمبيوتر.
      </Text>
      <Pressable
        onPress={onExit}
        style={{ marginTop: 18, backgroundColor: "#e11d2e", paddingHorizontal: 26, paddingVertical: 12, borderRadius: 999 }}
      >
        <Text style={{ color: "#fff", fontWeight: "800", fontSize: 16 }}>رجوع</Text>
      </Pressable>
    </View>
  );
}
