// Full-screen match screen (web): canvas + turn loop + draw-the-line control + tap-to-tackle.
// The 3D rendering lives in lib/football/scene.web.ts; the rules live in lib/football/engine.ts.

import { useEffect, useRef, useState, type ComponentRef } from "react";
import { Pressable, Text, View } from "react-native";

import {
  advance,
  applyUserAim,
  applyUserTackle,
  createMatch,
  formatClock,
  lastEvent,
  opponentCarrier,
  selectDefender,
  startDrawnKick,
  userCarrier,
  PITCH,
  type Phase,
  type Turn,
} from "@/lib/football/engine";
import { applyScenario, starsFor, type Level } from "@/lib/football/levels";
import type { SceneLook, SceneOptions } from "@/lib/football/look";
import { buildDrawnKick, kickPower, samplePath } from "@/lib/football/path";
import { createMatchScene, type AimPreview } from "@/lib/football/scene.web";

type Hud = {
  red: number;
  blue: number;
  clock: string;
  half: 1 | 2;
  phase: Phase;
  turn: Turn;
  banner: string;
  eventText: string;
  hasBall: boolean;
  defending: boolean;
  picked: boolean;
  kicks: number;
};

type LevelResult = { won: boolean; stars: number; kicks: number };

const EMPTY_HUD: Hud = {
  red: 0,
  blue: 0,
  clock: "00:00",
  half: 1,
  phase: "play",
  turn: "hold",
  banner: "",
  eventText: "",
  hasBall: false,
  defending: false,
  picked: false,
  kicks: 0,
};

const sameHud = (a: Hud, b: Hud) =>
  a.red === b.red &&
  a.blue === b.blue &&
  a.clock === b.clock &&
  a.half === b.half &&
  a.phase === b.phase &&
  a.turn === b.turn &&
  a.banner === b.banner &&
  a.eventText === b.eventText &&
  a.hasBall === b.hasBall &&
  a.defending === b.defending &&
  a.picked === b.picked &&
  a.kicks === b.kicks;

/** Below this the gesture is a tap, not a drawn line. */
const TAP_PX = 10;
/** Two recorded finger points closer than this are the same point. */
const POINT_GAP = 0.7;

export function MatchView({
  onExit,
  onNewMatch,
  seed,
  look,
  options,
  level = null,
  onResult,
  onRetry,
  onNext,
}: {
  onExit: () => void;
  onNewMatch: () => void;
  seed: number;
  look: SceneLook;
  options: SceneOptions;
  level?: Level | null;
  onResult?: (levelId: number, stars: number) => void;
  onRetry?: () => void;
  onNext?: () => void;
}) {
  const hostRef = useRef<ComponentRef<typeof View> | null>(null);
  const [hud, setHud] = useState<Hud>(EMPTY_HUD);
  const [result, setResult] = useState<LevelResult | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);
  // Kept in a ref so a parent re-render (a new inline callback) never restarts the match.
  const onResultRef = useRef(onResult);
  onResultRef.current = onResult;

  useEffect(() => {
    const host = hostRef.current as unknown as HTMLDivElement | null;
    if (!host) return;

    const canvas = document.createElement("canvas");
    canvas.style.cssText = "position:absolute;left:0;top:0;width:100%;height:100%;display:block;touch-action:none;";
    canvas.setAttribute("data-testid", "match-canvas");
    host.appendChild(canvas);

    const scene = createMatchScene(canvas, look, options);
    if (!scene) {
      setWebglFailed(true);
      canvas.remove();
      return;
    }

    const s = createMatch(seed);
    // A level drops the ball straight into its own situation (corner, free kick, counter…).
    if (level) applyScenario(s, level.scenario);
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    let elapsed = 0;
    let hudAt = 0;
    let lastHud = EMPTY_HUD;
    let finished: LevelResult | null = null;
    const fixed = 1 / 60;

    type Drag = {
      id: number;
      x0: number;
      y0: number;
      dx: number;
      dy: number;
      moved: number;
      mode: "aim" | "tap";
      /** When the finger went down, so the flick's speed sets the power of the kick. */
      t0: number;
      /** World points under the finger, in order — the line the ball will follow. */
      pts: { x: number; z: number }[];
    };
    let drag: Drag | null = null;
    let dragRef: Drag | null = null;

    const carrier = () => userCarrier(s);

    const publishHud = () => {
      const ev = lastEvent(s);
      let banner = "";
      if (s.phase === "goal") banner = s.lastGoalTeam === 0 ? "هدف! للأحمر ⚽" : "هدف! للأزرق ⚽";
      else if (s.phase === "halftime") banner = "نهاية الشوط الأول";
      else if (s.phase === "fulltime") banner = "نهاية الماتش";
      const next: Hud = {
        red: s.score[0],
        blue: s.score[1],
        clock: formatClock(s),
        half: s.half,
        phase: s.phase,
        turn: s.turn,
        banner,
        eventText: ev ? ev.text : "",
        hasBall: carrier() != null,
        defending: opponentCarrier(s) != null,
        picked: s.selectedDefender != null,
        kicks: s.userKicks,
      };
      if (!sameHud(next, lastHud)) {
        lastHud = next;
        setHud(next);
      }
    };

    /** Nearest player to a screen point (outfield only). */
    const playerAt = (clientX: number, clientY: number) => {
      const w = scene.screenToWorld(clientX, clientY);
      if (!w) return null;
      let best = null as (typeof s.players)[number] | null;
      let bestD = 4.5;
      for (const p of s.players) {
        if (p.isKeeper) continue;
        const d = Math.hypot(p.x - w.x, p.z - w.z);
        if (d < bestD) {
          bestD = d;
          best = p;
        }
      }
      return best;
    };

    /** Tap with the ball: pass to the teammate under the finger. */
    const tapPass = (clientX: number, clientY: number) => {
      const c = carrier();
      if (!c) return;
      const p = playerAt(clientX, clientY);
      if (!p || p.team !== s.userTeam || p.id === c.id) return;
      const dx = p.x - s.ball.x;
      const dz = p.z - s.ball.z;
      const d = Math.hypot(dx, dz) || 1;
      applyUserAim(s, {
        dirX: dx / d,
        dirZ: dz / d,
        power: Math.min(1, Math.max(0.35, d / 45)),
        targetId: p.id,
      });
    };

    /** Tap without the ball: pick one of my players, then tap the opponent on the ball. */
    const tapDefend = (clientX: number, clientY: number) => {
      const opp = opponentCarrier(s);
      if (!opp) return;
      const w = scene.screenToWorld(clientX, clientY);
      if (!w) return;
      const nearCarrier = Math.hypot(opp.x - w.x, opp.z - w.z) < 6.5;
      if (nearCarrier && s.selectedDefender != null) {
        applyUserTackle(s, s.selectedDefender);
        return;
      }
      const p = playerAt(clientX, clientY);
      if (!p) {
        let best = -1;
        let bd = Infinity;
        for (const q of s.players) {
          if (q.team !== s.userTeam || q.isKeeper) continue;
          const d = Math.hypot(q.x - w.x, q.z - w.z);
          if (d < bd) {
            bd = d;
            best = q.id;
          }
        }
        if (best >= 0) selectDefender(s, best);
        return;
      }
      if (p.team === s.userTeam) {
        selectDefender(s, p.id);
        return;
      }
      if (p.id !== opp.id && !nearCarrier) return;
      let defender = s.selectedDefender;
      if (defender == null) {
        let bd = Infinity;
        for (const q of s.players) {
          if (q.team !== s.userTeam || q.isKeeper) continue;
          const d = Math.hypot(q.x - opp.x, q.z - opp.z);
          if (d < bd) {
            bd = d;
            defender = q.id;
          }
        }
      }
      if (defender != null) applyUserTackle(s, defender);
    };

    /** The dotted trail under the finger: the very polyline the ball will travel. */
    const drawnPreview = (d: Drag): AimPreview | null => {
      if (d.pts.length < 2) return null;
      const kick = buildDrawnKick(d.pts, 1.2);
      if (!kick) return null;
      const end = kick.pts[kick.pts.length - 1];
      const trail = samplePath(kick.pts, 1.3, 70);
      return {
        points: [
          { x: s.ball.x, y: PITCH.ballR, z: s.ball.z },
          ...trail.map((p) => ({ x: p.x, y: PITCH.ballR, z: p.z })),
        ],
        targetId: null,
        shot: kick.shot,
        power: Math.min(1, kick.length / 40),
        focus: { x: end.x, z: end.z },
      };
    };

    const onDown = (e: PointerEvent) => {
      const mode = carrier() ? "aim" : opponentCarrier(s) ? "tap" : null;
      if (!mode) return;
      drag = {
        id: e.pointerId,
        x0: e.clientX,
        y0: e.clientY,
        dx: 0,
        dy: 0,
        moved: 0,
        mode,
        t0: performance.now(),
        pts: [],
      };
      dragRef = drag;
      try {
        host.setPointerCapture(e.pointerId);
      } catch {
        /* capture is optional */
      }
    };

    const onMove = (e: PointerEvent) => {
      if (!drag || e.pointerId !== drag.id) return;
      drag.dx = e.clientX - drag.x0;
      drag.dy = e.clientY - drag.y0;
      drag.moved = Math.max(drag.moved, Math.hypot(drag.dx, drag.dy));
      if (drag.mode === "aim") {
        const w = scene.screenToWorld(e.clientX, e.clientY);
        const lastPt = drag.pts[drag.pts.length - 1];
        if (w && (!lastPt || Math.hypot(w.x - lastPt.x, w.z - lastPt.z) > POINT_GAP)) drag.pts.push(w);
      }
      dragRef = drag;
    };

    const finishDrag = (e: PointerEvent, cancelled: boolean) => {
      if (!drag || e.pointerId !== drag.id) return;
      const d = drag;
      drag = null;
      dragRef = null;
      try {
        host.releasePointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      if (cancelled) return;
      if (d.mode === "tap") {
        if (d.moved < TAP_PX + 8) tapDefend(e.clientX, e.clientY);
      } else if (d.moved > TAP_PX && d.pts.length >= 2) {
        const c = carrier();
        const kick = buildDrawnKick(d.pts);
        if (c && kick) {
          // How fast the finger travelled decides how hard the ball is struck.
          const seconds = Math.max(0.06, (performance.now() - d.t0) / 1000);
          const flickPx = d.moved / seconds;
          startDrawnKick(s, c.id, kick.pts, kick.curl, kickPower(kick.length, flickPx));
        }
      } else {
        tapPass(e.clientX, e.clientY);
      }
      last = performance.now();
      publishHud();
    };

    const onUp = (e: PointerEvent) => finishDrag(e, false);
    const onCancel = (e: PointerEvent) => finishDrag(e, true);

    host.addEventListener("pointerdown", onDown);
    host.addEventListener("pointermove", onMove);
    host.addEventListener("pointerup", onUp);
    host.addEventListener("pointercancel", onCancel);
    host.addEventListener("pointerleave", onUp);

    const resize = () => {
      const w = host.clientWidth || 1;
      const h = host.clientHeight || 1;
      scene.resize(w, h);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(host);

    /** A level ends on the first goal (won) or the moment the opponent wins the ball (lost). */
    const checkLevel = () => {
      if (!level || finished) return;
      if (s.score[0] > 0) {
        finished = { won: true, stars: starsFor(level, s.userKicks), kicks: s.userKicks };
      } else if (s.ball.owner != null && s.players[s.ball.owner].team !== s.userTeam && s.turn === "hold") {
        finished = { won: false, stars: 0, kicks: s.userKicks };
      }
      if (finished) {
        if (finished.won) onResultRef.current?.(level.id, finished.stars);
        setResult(finished);
        publishHud();
      }
    };

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      elapsed += dt;

      if (!finished) {
        acc += dt;
        let guard = 0;
        while (acc >= fixed && guard < 5) {
          acc -= fixed;
          guard += 1;
          advance(s, fixed);
        }
        if (acc > fixed) acc = 0;
        checkLevel();
      }

      // A drag only belongs to a live action: drop it if the ball has already gone.
      if (dragRef && dragRef.mode === "aim" && !carrier()) {
        drag = null;
        dragRef = null;
      }

      // The dotted guide is only drawn while the finger is down, and it is the real ball path.
      let preview: AimPreview | null = null;
      if (dragRef && dragRef.mode === "aim") preview = drawnPreview(dragRef);

      scene.render(s, preview, dt, elapsed);

      if (now - hudAt > 100) {
        hudAt = now;
        publishHud();
      }
    };
    raf = requestAnimationFrame(frame);
    publishHud();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      host.removeEventListener("pointerdown", onDown);
      host.removeEventListener("pointermove", onMove);
      host.removeEventListener("pointerup", onUp);
      host.removeEventListener("pointercancel", onCancel);
      host.removeEventListener("pointerleave", onUp);
      scene.dispose();
      canvas.remove();
    };
  }, [seed, look, options, level]);

  const over = hud.phase === "fulltime" || result != null;
  const resultText = hud.red === hud.blue ? "تعادل" : hud.red > hud.blue ? "فوز الأحمر!" : "فوز الأزرق!";

  const hint = result
    ? ""
    : hud.hasBall
      ? "ارسم مسار الكرة بإصبعك — والكورة هتمشي عليه بالظبط"
      : hud.defending
        ? hud.picked
          ? "دلوقتي اضغط على لاعب الخصم اللي معاه الكورة للافتكاك"
          : "اضغط على لاعب من فريقك الأول، وبعدين على حامل الكرة"
        : hud.turn === "press"
          ? "لاعبك بيضغط على حامل الكرة…"
          : hud.turn === "shot"
            ? "تسديدة…"
            : hud.turn === "move"
              ? "الفريقين بيتحركوا ٣ ثواني…"
              : "";

  const accent = hud.defending ? "#ff9d62" : "#ffe33a";

  return (
    <View style={{ flex: 1, backgroundColor: "#0b1c10" }}>
      {/* 3D canvas host: takes the whole screen and owns all touch input */}
      <View ref={hostRef} style={{ flex: 1, overflow: "hidden", touchAction: "none" }} />

      {webglFailed ? (
        <View style={{ position: "absolute", inset: 0, alignItems: "center", justifyContent: "center", padding: 24 }}>
          <Text style={{ color: "#fff", fontSize: 18, fontWeight: "700", textAlign: "center" }}>
            متصفحك مش بيدعم WebGL. افتح اللعبة على Chrome أو Safari حديث.
          </Text>
          <Pressable onPress={onExit} style={{ marginTop: 18, backgroundColor: "#e11d2e", paddingHorizontal: 26, paddingVertical: 12, borderRadius: 999 }}>
            <Text style={{ color: "#fff", fontWeight: "800", fontSize: 16 }}>القائمة الرئيسية</Text>
          </Pressable>
        </View>
      ) : null}

      {/* HUD (never blocks the drag) */}
      <View pointerEvents="box-none" style={{ position: "absolute", inset: 0 }}>
        {/* Scoreboard */}
        <View pointerEvents="box-none" style={{ position: "absolute", top: 8, left: 0, right: 0, alignItems: "center" }}>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              backgroundColor: "rgba(8,18,28,0.82)",
              borderRadius: 14,
              paddingHorizontal: 12,
              paddingVertical: 6,
              borderWidth: 1,
              borderColor: "rgba(255,255,255,0.16)",
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <View style={{ width: 12, height: 12, borderRadius: 4, backgroundColor: "#e11d2e" }} />
              <Text style={{ color: "#fff", fontWeight: "900", fontSize: 16 }}>أنت</Text>
            </View>
            <Text style={{ color: "#ffe33a", fontWeight: "900", fontSize: 20, marginHorizontal: 9 }}>
              {hud.red} - {hud.blue}
            </Text>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Text style={{ color: "#fff", fontWeight: "900", fontSize: 16 }}>الخصم</Text>
              <View style={{ width: 12, height: 12, borderRadius: 4, backgroundColor: "#1f4fd8" }} />
            </View>
            <View style={{ width: 1, height: 16, backgroundColor: "rgba(255,255,255,0.25)", marginHorizontal: 9 }} />
            <Text style={{ color: "#fff", fontWeight: "800", fontSize: 15, minWidth: 42, textAlign: "center" }}>{hud.clock}</Text>
            <Text style={{ color: "rgba(255,255,255,0.72)", fontSize: 10, marginLeft: 6 }}>
              {hud.half === 1 ? "الشوط 1" : "الشوط 2"}
            </Text>
          </View>
          {hud.eventText ? (
            <Text style={{ color: "rgba(255,255,255,0.9)", fontSize: 11, marginTop: 4, fontWeight: "600" }}>{hud.eventText}</Text>
          ) : null}
        </View>

        {/* Menu */}
        <Pressable
          onPress={onExit}
          style={{
            position: "absolute",
            top: 10,
            right: 10,
            backgroundColor: "rgba(8,18,28,0.8)",
            borderWidth: 1,
            borderColor: "rgba(255,255,255,0.2)",
            borderRadius: 12,
            paddingHorizontal: 11,
            paddingVertical: 7,
          }}
        >
          <Text style={{ color: "#fff", fontWeight: "800", fontSize: 12 }}>☰ القائمة</Text>
        </Pressable>

        {/* Level objective */}
        {level ? (
          <View
            style={{
              position: "absolute",
              top: 54,
              left: 10,
              right: 62,
              backgroundColor: "rgba(8,18,28,0.72)",
              borderWidth: 1,
              borderColor: "rgba(255,255,255,0.16)",
              borderRadius: 10,
              paddingHorizontal: 10,
              paddingVertical: 6,
            }}
          >
            <Text style={{ color: "#ffe33a", fontWeight: "900", fontSize: 12 }}>
              المرحلة {level.id} • {level.name}
            </Text>
            <Text style={{ color: "rgba(255,255,255,0.82)", fontSize: 11, fontWeight: "600" }} numberOfLines={1}>
              {level.hint} — حركات: {hud.kicks}
            </Text>
          </View>
        ) : (
          <View
            style={{
              position: "absolute",
              top: 54,
              left: 10,
              backgroundColor: hud.hasBall ? "rgba(53,224,255,0.18)" : "rgba(255,157,98,0.16)",
              borderWidth: 1,
              borderColor: hud.hasBall ? "rgba(53,224,255,0.6)" : "rgba(255,157,98,0.6)",
              borderRadius: 10,
              paddingHorizontal: 10,
              paddingVertical: 5,
            }}
          >
            <Text style={{ color: hud.hasBall ? "#9becff" : "#ffc7a1", fontWeight: "800", fontSize: 11 }}>
              {hud.hasBall ? "دورك — الكرة معاك" : hud.defending ? "دور الخصم — دافع" : "الكرة في اللعب"}
            </Text>
          </View>
        )}

        {/* Action prompt */}
        {!over && hint ? (
          <View pointerEvents="box-none" style={{ position: "absolute", bottom: 14, left: 0, right: 0, alignItems: "center" }}>
            <View
              style={{
                backgroundColor: "rgba(8,18,28,0.78)",
                borderRadius: 14,
                paddingHorizontal: 14,
                paddingVertical: 8,
                alignItems: "center",
                borderWidth: 1,
                borderColor: accent,
                maxWidth: "94%",
              }}
            >
              <Text style={{ color: accent, fontWeight: "900", fontSize: 14, textAlign: "center" }}>{hint}</Text>
            </View>
          </View>
        ) : null}

        {/* Goal / half banners */}
        {hud.banner && !over ? (
          <View pointerEvents="box-none" style={{ position: "absolute", top: "34%", left: 0, right: 0, alignItems: "center" }}>
            <Text
              style={{
                color: "#ffe33a",
                fontWeight: "900",
                fontSize: 38,
                textShadowColor: "rgba(0,0,0,0.75)",
                textShadowOffset: { width: 0, height: 3 },
                textShadowRadius: 8,
              }}
            >
              {hud.banner}
            </Text>
          </View>
        ) : null}

        {/* Level result */}
        {result ? (
          <View
            style={{
              position: "absolute",
              inset: 0,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: "rgba(4,10,18,0.72)",
              padding: 24,
            }}
          >
            <Text style={{ color: "#fff", fontWeight: "900", fontSize: 28, textAlign: "center" }}>
              {result.won ? "جول! المرحلة خلصت ⚽" : "الكرة راحت للخصم"}
            </Text>
            <View style={{ flexDirection: "row", gap: 8, marginTop: 14 }}>
              {[1, 2, 3].map((n) => (
                <Text
                  key={n}
                  style={{
                    fontSize: 40,
                    color: n <= result.stars ? "#ffe33a" : "rgba(255,255,255,0.22)",
                    textShadowColor: "rgba(0,0,0,0.6)",
                    textShadowOffset: { width: 0, height: 3 },
                    textShadowRadius: 6,
                  }}
                >
                  ★
                </Text>
              ))}
            </View>
            <Text style={{ color: "rgba(255,255,255,0.82)", fontWeight: "700", fontSize: 14, marginTop: 8 }}>
              {result.won ? `سجّلت في ${result.kicks} حركة` : "حاول تاني — ارسم الخط بعيد عن المدافعين"}
            </Text>
            <View style={{ flexDirection: "row", gap: 10, marginTop: 20, flexWrap: "wrap", justifyContent: "center" }}>
              {result.won && onNext ? (
                <Pressable
                  onPress={onNext}
                  style={{ backgroundColor: "#22c55e", paddingHorizontal: 22, paddingVertical: 12, borderRadius: 999 }}
                >
                  <Text style={{ color: "#04240f", fontWeight: "900", fontSize: 15 }}>المرحلة التالية</Text>
                </Pressable>
              ) : null}
              {onRetry ? (
                <Pressable
                  onPress={onRetry}
                  style={{ backgroundColor: "#e11d2e", paddingHorizontal: 22, paddingVertical: 12, borderRadius: 999 }}
                >
                  <Text style={{ color: "#fff", fontWeight: "900", fontSize: 15 }}>إعادة المحاولة</Text>
                </Pressable>
              ) : null}
              <Pressable
                onPress={onExit}
                style={{ backgroundColor: "rgba(255,255,255,0.14)", paddingHorizontal: 22, paddingVertical: 12, borderRadius: 999 }}
              >
                <Text style={{ color: "#fff", fontWeight: "900", fontSize: 15 }}>القائمة</Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        {/* Full time (free match) */}
        {hud.phase === "fulltime" && !result ? (
          <View
            style={{
              position: "absolute",
              inset: 0,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: "rgba(4,10,18,0.74)",
              padding: 24,
            }}
          >
            <Text style={{ color: "#fff", fontWeight: "900", fontSize: 30 }}>نهاية الماتش</Text>
            <Text style={{ color: "#ffe33a", fontWeight: "900", fontSize: 42, marginTop: 8 }}>
              {hud.red} - {hud.blue}
            </Text>
            <Text style={{ color: "#fff", fontWeight: "800", fontSize: 18, marginTop: 4 }}>{resultText}</Text>
            <View style={{ flexDirection: "row", gap: 12, marginTop: 20 }}>
              <Pressable
                onPress={onNewMatch}
                style={{ backgroundColor: "#e11d2e", paddingHorizontal: 22, paddingVertical: 12, borderRadius: 999 }}
              >
                <Text style={{ color: "#fff", fontWeight: "900", fontSize: 15 }}>مباراة جديدة</Text>
              </Pressable>
              <Pressable
                onPress={onExit}
                style={{ backgroundColor: "rgba(255,255,255,0.14)", paddingHorizontal: 22, paddingVertical: 12, borderRadius: 999 }}
              >
                <Text style={{ color: "#fff", fontWeight: "900", fontSize: 15 }}>القائمة الرئيسية</Text>
              </Pressable>
            </View>
          </View>
        ) : null}
      </View>
    </View>
  );
}
