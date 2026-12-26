import { LinearGradient } from "expo-linear-gradient";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";

import { MatchView } from "@/components/football/MatchView";
import { LEVELS, isUnlocked, type Level } from "@/lib/football/levels";
import {
  DEFAULT_LOOK,
  DEFAULT_OPTIONS,
  HAIR_TONES,
  KIT_PRESETS,
  SKIN_TONES,
  type SceneLook,
  type SceneOptions,
} from "@/lib/football/look";
import { loadProgress, saveStars, totalStars, type Progress } from "@/lib/football/progress";

type Screen = "home" | "play" | "player" | "skins" | "settings" | "levels";

const HOW_TO = [
  "الكرة معاك؟ اللعب بيقف خالص لحد ما ترسم.",
  "ارسم مسار الكرة بإصبعك على العشب — خط منقط بيوريك المسار بالظبط، والكورة بتمشي عليه.",
  "لو رفعت إيدك والخط رايح للمرمى، اللاعب بيسدد. غير كده باص لأقرب زميل عند آخر الخط.",
  "بعد كل حركة الفريقين بيتحركوا ٣ ثواني — المهاجمين بيطلعوا والمدافعين بينزلوا — وبعدها الكل بيقف.",
  "لو الخصم قطع الكورة: اضغط على لاعب من فريقك، وبعدين اضغط على لاعب الخصم اللي معاه الكورة للافتكاك.",
  "النجوم: كل ما تخلص المرحلة بحركات أقل، تاخد نجوم أكتر وتفتح المرحلة اللي بعدها.",
];

export default function HomeScreen() {
  const [screen, setScreen] = useState<Screen>("home");
  const [howTo, setHowTo] = useState(false);
  const [matchKey, setMatchKey] = useState(1);
  const [seed, setSeed] = useState(20261224);
  const [look, setLook] = useState<SceneLook>(DEFAULT_LOOK);
  const [options, setOptions] = useState<SceneOptions>(DEFAULT_OPTIONS);
  const [progress, setProgress] = useState<Progress>({});
  const [level, setLevel] = useState<Level | null>(null);

  useEffect(() => {
    void loadProgress().then(setProgress);
  }, []);

  const reroll = () => {
    setSeed(Math.floor(Math.random() * 1_000_000_000) + 1);
    setMatchKey((k) => k + 1);
  };

  const startLevel = (next: Level) => {
    setLevel(next);
    reroll();
    setScreen("play");
  };

  const startFreeMatch = () => {
    setLevel(null);
    reroll();
    setScreen("play");
  };

  if (screen === "play") {
    return (
      <MatchView
        key={`${matchKey}-${seed}`}
        seed={seed}
        look={look}
        options={options}
        level={level}
        onResult={(id, stars) => {
          void saveStars(id, stars).then(setProgress);
        }}
        onRetry={reroll}
        onNext={() => {
          const next = LEVELS.find((l) => l.id === (level?.id ?? 0) + 1);
          if (next) startLevel(next);
          else setScreen("levels");
        }}
        onExit={() => setScreen(level ? "levels" : "home")}
        onNewMatch={reroll}
      />
    );
  }

  const back = (
    <Pressable
      onPress={() => setScreen("home")}
      style={{
        marginBottom: 14,
        alignSelf: "flex-start",
        backgroundColor: "rgba(255,255,255,0.12)",
        paddingHorizontal: 16,
        paddingVertical: 8,
        borderRadius: 999,
        borderWidth: 1,
        borderColor: "rgba(255,255,255,0.28)",
      }}
    >
      <Text style={{ color: "#fff", fontWeight: "800", fontSize: 14 }}>رجوع</Text>
    </Pressable>
  );

  return (
    <LinearGradient colors={["#06251a", "#0d4a2a", "#15803d", "#0b3b22"]} style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ flexGrow: 1, alignItems: "center", justifyContent: "center", padding: 22 }}>
        {screen === "levels" ? (
          <View style={{ width: "100%", maxWidth: 520 }}>
            {back}
            <Text style={{ color: "#fff", fontWeight: "900", fontSize: 28, marginBottom: 4 }}>المراحل</Text>
            <Text style={{ color: "#cbeed8", fontSize: 14, fontWeight: "600", marginBottom: 16 }}>
              نجومك: {totalStars(progress)} / {LEVELS.length * 3}
            </Text>
            <View style={{ gap: 10 }}>
              {LEVELS.map((l, i) => {
                const stars = progress[String(l.id)] ?? 0;
                const open = isUnlocked(progress, i);
                return (
                  <Pressable
                    key={l.id}
                    disabled={!open}
                    onPress={() => startLevel(l)}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      backgroundColor: open ? "rgba(0,0,0,0.32)" : "rgba(0,0,0,0.18)",
                      borderWidth: 1,
                      borderColor: open ? "rgba(255,255,255,0.22)" : "rgba(255,255,255,0.08)",
                      borderRadius: 16,
                      paddingHorizontal: 16,
                      paddingVertical: 13,
                      opacity: open ? 1 : 0.55,
                    }}
                  >
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flex: 1 }}>
                      <View
                        style={{
                          width: 34,
                          height: 34,
                          borderRadius: 12,
                          alignItems: "center",
                          justifyContent: "center",
                          backgroundColor: stars > 0 ? "#ffe33a" : "rgba(255,255,255,0.12)",
                        }}
                      >
                        <Text style={{ color: stars > 0 ? "#0b3b22" : "#fff", fontWeight: "900", fontSize: 15 }}>
                          {open ? l.id : "🔒"}
                        </Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={{ color: "#fff", fontWeight: "900", fontSize: 16 }}>{l.name}</Text>
                        <Text style={{ color: "rgba(255,255,255,0.62)", fontSize: 11, fontWeight: "600" }} numberOfLines={1}>
                          {l.hint}
                        </Text>
                      </View>
                    </View>
                    <View style={{ flexDirection: "row", gap: 2 }}>
                      {[1, 2, 3].map((n) => (
                        <Text key={n} style={{ fontSize: 18, color: n <= stars ? "#ffe33a" : "rgba(255,255,255,0.2)" }}>
                          ★
                        </Text>
                      ))}
                    </View>
                  </Pressable>
                );
              })}
            </View>

            <Pressable
              onPress={startFreeMatch}
              style={{
                marginTop: 16,
                alignSelf: "center",
                backgroundColor: "rgba(255,255,255,0.12)",
                paddingHorizontal: 26,
                paddingVertical: 11,
                borderRadius: 999,
                borderWidth: 1,
                borderColor: "rgba(255,255,255,0.35)",
              }}
            >
              <Text style={{ color: "#fff", fontWeight: "800", fontSize: 15 }}>مباراة حرة</Text>
            </Pressable>
          </View>
        ) : screen === "player" ? (
          <View style={{ width: "100%", maxWidth: 520 }}>
            {back}
            <Text style={{ color: "#fff", fontWeight: "900", fontSize: 28, marginBottom: 4 }}>اللاعب</Text>
            <Text style={{ color: "#cbeed8", fontSize: 14, fontWeight: "600", marginBottom: 18 }}>
              شكل لاعبي فريقك على الملعب
            </Text>

            <Text style={{ color: "#fff", fontWeight: "800", fontSize: 16, marginBottom: 10 }}>لون البشرة</Text>
            <View style={{ flexDirection: "row", gap: 12, marginBottom: 22 }}>
              {SKIN_TONES.map((c, i) => (
                <Pressable
                  key={c}
                  onPress={() => setLook((l) => ({ ...l, skin: i }))}
                  style={{
                    width: 46,
                    height: 46,
                    borderRadius: 23,
                    backgroundColor: `#${c.toString(16).padStart(6, "0")}`,
                    borderWidth: look.skin === i ? 4 : 2,
                    borderColor: look.skin === i ? "#ffe33a" : "rgba(255,255,255,0.5)",
                  }}
                />
              ))}
            </View>

            <Text style={{ color: "#fff", fontWeight: "800", fontSize: 16, marginBottom: 10 }}>لون الشعر</Text>
            <View style={{ flexDirection: "row", gap: 12, marginBottom: 22 }}>
              {HAIR_TONES.map((c, i) => (
                <Pressable
                  key={c}
                  onPress={() => setLook((l) => ({ ...l, hair: i }))}
                  style={{
                    width: 46,
                    height: 46,
                    borderRadius: 23,
                    backgroundColor: `#${c.toString(16).padStart(6, "0")}`,
                    borderWidth: look.hair === i ? 4 : 2,
                    borderColor: look.hair === i ? "#ffe33a" : "rgba(255,255,255,0.5)",
                  }}
                />
              ))}
            </View>

            <View style={{ backgroundColor: "rgba(0,0,0,0.3)", borderRadius: 14, padding: 14 }}>
              <Text style={{ color: "#eafaf0", fontSize: 13, fontWeight: "600", lineHeight: 21 }}>
                القميص الحالي: {KIT_PRESETS[look.kit]?.name ?? "أحمر"} — تقدر تغيّره من «السكنات».
              </Text>
            </View>
          </View>
        ) : screen === "skins" ? (
          <View style={{ width: "100%", maxWidth: 520 }}>
            {back}
            <Text style={{ color: "#fff", fontWeight: "900", fontSize: 28, marginBottom: 4 }}>السكنات</Text>
            <Text style={{ color: "#cbeed8", fontSize: 14, fontWeight: "600", marginBottom: 18 }}>
              طقم فريقك الكامل — القميص والشورت والشراب
            </Text>
            <View style={{ gap: 10 }}>
              {KIT_PRESETS.map((k, i) => {
                const hex = (c: number) => `#${c.toString(16).padStart(6, "0")}`;
                const on = look.kit === i;
                return (
                  <Pressable
                    key={k.name}
                    onPress={() => setLook((l) => ({ ...l, kit: i }))}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      backgroundColor: on ? "rgba(255,227,58,0.16)" : "rgba(0,0,0,0.3)",
                      borderWidth: on ? 2 : 1,
                      borderColor: on ? "#ffe33a" : "rgba(255,255,255,0.18)",
                      borderRadius: 14,
                      paddingHorizontal: 16,
                      paddingVertical: 12,
                    }}
                  >
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                      <View style={{ width: 26, height: 26, borderRadius: 7, backgroundColor: hex(k.shirt) }} />
                      <View style={{ width: 18, height: 26, borderRadius: 5, backgroundColor: hex(k.shorts) }} />
                      <View style={{ width: 12, height: 26, borderRadius: 4, backgroundColor: hex(k.socks) }} />
                    </View>
                    <Text style={{ color: "#fff", fontWeight: "900", fontSize: 16 }}>{k.name}</Text>
                    <Text style={{ color: on ? "#ffe33a" : "rgba(255,255,255,0.4)", fontWeight: "900", fontSize: 14 }}>
                      {on ? "مختار ✓" : "اختار"}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : screen === "settings" ? (
          <View style={{ width: "100%", maxWidth: 520 }}>
            {back}
            <Text style={{ color: "#fff", fontWeight: "900", fontSize: 28, marginBottom: 18 }}>الإعدادات</Text>

            <Pressable
              onPress={() => setOptions((o) => ({ ...o, guides: !o.guides }))}
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                backgroundColor: "rgba(0,0,0,0.3)",
                borderRadius: 14,
                paddingHorizontal: 16,
                paddingVertical: 14,
                marginBottom: 10,
              }}
            >
              <Text style={{ color: "#fff", fontWeight: "800", fontSize: 15 }}>خطوط التمرير والأهداف المتاحة</Text>
              <Text style={{ color: options.guides ? "#6ee7a0" : "rgba(255,255,255,0.45)", fontWeight: "900", fontSize: 14 }}>
                {options.guides ? "مفتوح" : "مقفول"}
              </Text>
            </Pressable>

            <View style={{ backgroundColor: "rgba(0,0,0,0.3)", borderRadius: 14, padding: 16 }}>
              <Text style={{ color: "#fff", fontWeight: "800", fontSize: 15, marginBottom: 10 }}>زاوية الكاميرا</Text>
              <View style={{ flexDirection: "row", gap: 10 }}>
                {[
                  { label: "واسعة", value: 1 },
                  { label: "قريبة", value: 0.78 },
                ].map((o) => {
                  const on = Math.abs(options.zoom - o.value) < 0.01;
                  return (
                    <Pressable
                      key={o.label}
                      onPress={() => setOptions((prev) => ({ ...prev, zoom: o.value }))}
                      style={{
                        flex: 1,
                        alignItems: "center",
                        paddingVertical: 12,
                        borderRadius: 12,
                        backgroundColor: on ? "#ffe33a" : "rgba(255,255,255,0.1)",
                        borderWidth: 1,
                        borderColor: on ? "#ffe33a" : "rgba(255,255,255,0.2)",
                      }}
                    >
                      <Text style={{ color: on ? "#0b3b22" : "#fff", fontWeight: "900", fontSize: 14 }}>{o.label}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          </View>
        ) : (
          <>
            <View style={{ alignItems: "center", marginBottom: 18 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 10 }}>
                <View style={{ width: 22, height: 22, borderRadius: 6, backgroundColor: "#e11d2e", borderWidth: 2, borderColor: "#fff" }} />
                <Text style={{ color: "rgba(255,255,255,0.85)", fontWeight: "900", fontSize: 16, letterSpacing: 2 }}>VS</Text>
                <View style={{ width: 22, height: 22, borderRadius: 6, backgroundColor: "#1f4fd8", borderWidth: 2, borderColor: "#fff" }} />
              </View>
              <Text
                style={{
                  color: "#fff",
                  fontWeight: "900",
                  fontSize: 42,
                  textAlign: "center",
                  textShadowColor: "rgba(0,0,0,0.4)",
                  textShadowOffset: { width: 0, height: 4 },
                  textShadowRadius: 10,
                }}
              >
                ستاد ماتش 3D
              </Text>
              <Text style={{ color: "#d8f5e0", fontSize: 15, fontWeight: "700", marginTop: 6, textAlign: "center" }}>
                ارسم مسار الكرة بإصبعك • ١١ ضد ١١ • مراحل ونجوم
              </Text>
            </View>

            <Pressable
              onPress={() => setScreen("levels")}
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
                marginBottom: 16,
              })}
            >
              <Text style={{ color: "#fff", fontWeight: "900", fontSize: 23, textAlign: "center" }}>العب المراحل ⚽</Text>
            </Pressable>

            <View style={{ flexDirection: "row", gap: 10, marginBottom: 14, flexWrap: "wrap", justifyContent: "center" }}>
              {[
                { key: "player" as Screen, label: "اللاعب", sub: "شكل لاعبك" },
                { key: "skins" as Screen, label: "السكنات", sub: "طقم الفريق" },
                { key: "settings" as Screen, label: "الإعدادات", sub: "كاميرا وخطوط" },
              ].map((item) => (
                <Pressable
                  key={item.key}
                  onPress={() => setScreen(item.key)}
                  style={{
                    minWidth: 104,
                    backgroundColor: "rgba(255,255,255,0.1)",
                    borderWidth: 1,
                    borderColor: "rgba(255,255,255,0.24)",
                    borderRadius: 16,
                    paddingVertical: 14,
                    paddingHorizontal: 16,
                    alignItems: "center",
                  }}
                >
                  <Text style={{ color: "#fff", fontWeight: "900", fontSize: 16 }}>{item.label}</Text>
                  <Text style={{ color: "rgba(255,255,255,0.6)", fontSize: 11, fontWeight: "600", marginTop: 3 }}>
                    {item.sub}
                  </Text>
                </Pressable>
              ))}
            </View>

            <Pressable
              onPress={() => setHowTo((v) => !v)}
              style={{
                backgroundColor: "rgba(255,255,255,0.12)",
                paddingHorizontal: 26,
                paddingVertical: 11,
                borderRadius: 999,
                borderWidth: 1,
                borderColor: "rgba(255,255,255,0.35)",
              }}
            >
              <Text style={{ color: "#fff", fontWeight: "800", fontSize: 15 }}>طريقة اللعب</Text>
            </Pressable>

            {howTo ? (
              <View
                style={{
                  marginTop: 16,
                  maxWidth: 520,
                  backgroundColor: "rgba(0,0,0,0.35)",
                  borderRadius: 18,
                  padding: 18,
                  borderWidth: 1,
                  borderColor: "rgba(255,255,255,0.18)",
                  gap: 8,
                }}
              >
                {HOW_TO.map((line, i) => (
                  <Text key={i} style={{ color: "#eafaf0", fontSize: 14, fontWeight: "600", lineHeight: 22 }}>
                    • {line}
                  </Text>
                ))}
              </View>
            ) : null}

            <Text style={{ color: "rgba(255,255,255,0.55)", fontSize: 12, marginTop: 18, textAlign: "center" }}>
              أفضل تجربة على الموبايل بالوضع الأفقي أو الكمبيوتر
            </Text>
          </>
        )}
      </ScrollView>
    </LinearGradient>
  );
}
