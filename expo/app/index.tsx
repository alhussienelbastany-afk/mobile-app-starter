import { LinearGradient } from "expo-linear-gradient";
import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";

import { MatchView } from "@/components/football/MatchView";

export default function HomeScreen() {
  const [screen, setScreen] = useState<"menu" | "play">("menu");
  const [howTo, setHowTo] = useState(false);
  const [matchKey, setMatchKey] = useState(1);
  const [seed, setSeed] = useState(20261224);

  if (screen === "play") {
    return (
      <MatchView
        key={`${matchKey}-${seed}`}
        seed={seed}
        onExit={() => setScreen("menu")}
        onNewMatch={() => {
          const next = Math.floor(Math.random() * 1_000_000_000) + 1;
          setSeed(next);
          setMatchKey((k) => k + 1);
        }}
      />
    );
  }

  const startMatch = () => {
    setSeed(Math.floor(Math.random() * 1_000_000_000) + 1);
    setMatchKey((k) => k + 1);
    setScreen("play");
  };

  return (
    <LinearGradient colors={["#06251a", "#0d4a2a", "#15803d", "#0b3b22"]} style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ flexGrow: 1, alignItems: "center", justifyContent: "center", padding: 24 }}>
        <View style={{ alignItems: "center", marginBottom: 22 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 10 }}>
            <View style={{ width: 22, height: 22, borderRadius: 6, backgroundColor: "#e11d2e", borderWidth: 2, borderColor: "#fff" }} />
            <Text style={{ color: "rgba(255,255,255,0.85)", fontWeight: "900", fontSize: 16, letterSpacing: 2 }}>VS</Text>
            <View style={{ width: 22, height: 22, borderRadius: 6, backgroundColor: "#1f4fd8", borderWidth: 2, borderColor: "#fff" }} />
          </View>
          <Text
            style={{
              color: "#fff",
              fontWeight: "900",
              fontSize: 44,
              textAlign: "center",
              textShadowColor: "rgba(0,0,0,0.4)",
              textShadowOffset: { width: 0, height: 4 },
              textShadowRadius: 10,
            }}
          >
            ستاد ماتش 3D
          </Text>
          <Text style={{ color: "#d8f5e0", fontSize: 16, fontWeight: "700", marginTop: 8, textAlign: "center" }}>
            كرة قدم 11 ضد 11 • جرافيك ثلاثي الأبعاد • باللمس زي Score! Match
          </Text>
        </View>

        <Pressable
          onPress={startMatch}
          style={({ pressed }) => ({
            backgroundColor: pressed ? "#b31425" : "#e11d2e",
            paddingHorizontal: 46,
            paddingVertical: 17,
            borderRadius: 999,
            borderWidth: 3,
            borderColor: "rgba(255,255,255,0.85)",
            shadowColor: "#000",
            shadowOpacity: 0.35,
            shadowRadius: 12,
            shadowOffset: { width: 0, height: 6 },
            marginBottom: 14,
          })}
        >
          <Text style={{ color: "#fff", fontWeight: "900", fontSize: 24, textAlign: "center" }}>ابدأ الماتش ⚽</Text>
        </Pressable>

        <Pressable
          onPress={() => setHowTo((v) => !v)}
          style={{
            backgroundColor: "rgba(255,255,255,0.12)",
            paddingHorizontal: 28,
            paddingVertical: 12,
            borderRadius: 999,
            borderWidth: 1,
            borderColor: "rgba(255,255,255,0.35)",
          }}
        >
          <Text style={{ color: "#fff", fontWeight: "800", fontSize: 16 }}>طريقة اللعب</Text>
        </Pressable>

        {howTo ? (
          <View
            style={{
              marginTop: 18,
              maxWidth: 520,
              backgroundColor: "rgba(0,0,0,0.35)",
              borderRadius: 18,
              padding: 18,
              borderWidth: 1,
              borderColor: "rgba(255,255,255,0.18)",
              gap: 8,
            }}
          >
            {[
              "فريقك بالأحمر والخصم بالأزرق — 11 لاعب لكل فريق، الحارس والدفاع والهجوم كلهم بيتحركوا لوحدهم.",
              "اللعب مستمر: لاعبك بجري بالكورة لحد ما تقرر، والوقت مابيقفش.",
              "اسحب بإصبعك في اتجاه زميلك للتمرير له — طول السحبة = قوة الباص، واللاعب بيستقبل الكورة بجري.",
              "اسحب بقوة ناحية المرمى للتسديد، والنقاط الصفرا بتوريك مسار الكورة الحقيقي قبل ما تلعبها.",
              "الحلقات السماوية حوالين زمايلك بتوريك مين متاح للتمرير، والخطوط بتوريك خط التمرير.",
              "الكاميرا ثلاثية الأبعاد من فوق وخلف فريقك، بتتابع الكورة وبتقرّب وقت التسديد.",
              "لما الخصم ياخد الكورة، اسحب من أقرب مدافع ناحية حامل الكورة للافتكاك.",
              "الماتش شوطين، وكل شوط 45 دقيقة بمعدل وقت سريع، وفي نهايته النتيجة النهائية وأزرار مباراة جديدة.",
            ].map((line, i) => (
              <Text key={i} style={{ color: "#eafaf0", fontSize: 14, fontWeight: "600", lineHeight: 22 }}>
                • {line}
              </Text>
            ))}
          </View>
        ) : null}

        <Text style={{ color: "rgba(255,255,255,0.55)", fontSize: 12, marginTop: 20, textAlign: "center" }}>
          أفضل تجربة على الموبايل بالوضع الأفقي أو الكمبيوتر
        </Text>
      </ScrollView>
    </LinearGradient>
  );
}
