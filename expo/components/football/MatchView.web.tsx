// Full-screen match screen (web): canvas + turn loop + drag-to-pass + tap-to-tackle + HUD.
// The 3D rendering lives in lib/football/scene.web.ts; the rules live in lib/football/engine.ts.

import { useEffect, useRef, useState, type ComponentRef } from "react";
import { Pressable, Text, View } from "react-native";

import { aimFromDrag, aimFromPoint } from "@/lib/football/aim";
import {
  advance,
  applyUserAim,
  applyUserTackle,
  createMatch,
  formatClock,
  lastEvent,
  opponentCarrier,
  previewKick,
  selectDefender,
  userCarrier,
  type Phase,
  type Turn,
} from "@/lib/football/engine";
import type { SceneLook, SceneOptions } from "@/lib/football/look";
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
};

type DragStat = { power: number; shot: boolean; active: boolean } | null;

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
  a.picked === b.picked;

/** Finger travel (px) that corresponds to a full-power pass or shot. */
const FULL_POWER_PX = 150;
/** Below this the gesture is a tap, not a drag. */
const TAP_PX = 10;

export function MatchView({
  onExit,
  onNewMatch,
  seed,
  look,
  options,
}: {
  onExit: () => void;
  onNewMatch: () => void;
  seed: number;
  look: SceneLook;
  options: SceneOptions;
}) {
  const hostRef = useRef<ComponentRef<typeof View> | null>(null);
  const [hud, setHud] = useState<Hud>(EMPTY_HUD);
  const [dragStat, setDragStat] = useState<DragStat>(null);
  const [webglFailed, setWebglFailed] = useState(false);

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
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    let elapsed = 0;
    let hudAt = 0;
    let lastHud = EMPTY_HUD;
    const fixed = 1 / 60;

    type Drag = {
      id: number;
      x0: number;
      y0: number;
      dx: number;
      dy: number;
      moved: number;
      mode: "aim" | "tap";
      /** World direction on the turf from the press point to the current point. */
      wx: number;
      wz: number;
    };
    let drag: Drag | null = null;
    let dragRef: Drag | null = null;

    const carrier = () => userCarrier(s);

    const readAim = (d: Drag) => {
      const c = carrier();
      if (!c) return null;
      const power = Math.min(1, Math.max(0.2, d.moved / FULL_POWER_PX));
      // Free line: wherever the finger sits on the turf is where the ball is played, teammate or
      // not. Above the horizon there is no ground point, so fall back to the drag direction.
      const w = scene.screenToWorld(d.x0 + d.dx, d.y0 + d.dy);
      if (w) {
        // Letting go on the man himself cancels the kick instead of firing it.
        if (Math.hypot(w.x - c.x, w.z - c.z) < 1.8) return null;
        const choice = aimFromPoint(s, c.id, w);
        if (choice) return choice;
      }
      return aimFromDrag(s, c.id, { wx: d.wx, wz: d.wz, power });
    };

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
      };
      if (!sameHud(next, lastHud)) {
        lastHud = next;
        setHud(next);
      }
    };

    /** Screen drag → direction on the pitch, so the guide follows the 3/4 camera. */
    const worldDrag = (d: Drag) => {
      const a = scene.screenToWorld(d.x0, d.y0);
      const b = scene.screenToWorld(d.x0 + d.dx, d.y0 + d.dy);
      if (a && b) {
        const wx = b.x - a.x;
        const wz = b.z - a.z;
        if (Math.hypot(wx, wz) > 0.05) {
          d.wx = wx;
          d.wz = wz;
          return;
        }
      }
      // Above the horizon there is no ground hit: fall back to screen axes.
      d.wx = d.dx;
      d.wz = d.dy * 1.6;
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
      // A tap next to the man on the ball is the tackle, once a defender is picked.
      const nearCarrier = Math.hypot(opp.x - w.x, opp.z - w.z) < 6.5;
      if (nearCarrier && s.selectedDefender != null) {
        applyUserTackle(s, s.selectedDefender);
        return;
      }
      const p = playerAt(clientX, clientY);
      if (!p) {
        // Tap on empty grass still picks the closest of my players, so the first tap is never lost.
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
        // Straight tap on the carrier: press with the closest player to him.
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

    const onDown = (e: PointerEvent) => {
      const mode = carrier() ? "aim" : opponentCarrier(s) ? "tap" : null;
      if (!mode) return;
      drag = { id: e.pointerId, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0, moved: 0, mode, wx: 0, wz: 0 };
      dragRef = drag;
      if (mode === "aim") setDragStat({ power: 0, shot: false, active: true });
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
      worldDrag(drag);
      dragRef = drag;
      if (drag.mode === "aim" && drag.moved > TAP_PX) {
        const c = readAim(drag);
        setDragStat({
          power: c ? c.power : 0,
          shot: c?.shot ?? false,
          active: true,
        });
      }
    };

    const finishDrag = (e: PointerEvent, cancelled: boolean) => {
      if (!drag || e.pointerId !== drag.id) return;
      const d = drag;
      drag = null;
      dragRef = null;
      setDragStat(null);
      try {
        host.releasePointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      if (cancelled) return;
      if (d.mode === "tap") {
        if (d.moved < TAP_PX + 8) tapDefend(e.clientX, e.clientY);
      } else if (d.moved > TAP_PX) {
        const c = readAim(d);
        if (c) applyUserAim(s, c.aim);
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

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      elapsed += dt;

      acc += dt;
      let guard = 0;
      while (acc >= fixed && guard < 5) {
        acc -= fixed;
        guard += 1;
        advance(s, fixed);
      }
      if (acc > fixed) acc = 0;

      // A drag only belongs to a live action: drop it if the ball has already gone.
      if (dragRef && dragRef.mode === "aim" && !carrier()) {
        drag = null;
        dragRef = null;
        setDragStat(null);
      }

      // The guide is only drawn while the finger is down, and it is the real ball path.
      let preview: AimPreview | null = null;
      if (dragRef && dragRef.mode === "aim") {
        const c = readAim(dragRef);
        const p = carrier();
        if (c && p) {
          preview = { points: previewKick(s, c.aim, p.id).points, targetId: c.targetId, shot: c.shot, power: c.power };
        }
      }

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
  }, [seed, look, options]);

  const over = hud.phase === "fulltime";
  const resultText = hud.red === hud.blue ? "تعادل" : hud.red > hud.blue ? "فوز الأحمر!" : "فوز الأزرق!";
  const power = dragStat?.power ?? 0;

  const hint = over
    ? ""
    : hud.hasBall
      ? "ارسم الخط لأي مكان في الملعب — الركنية، الجناح، ورا الدفاع — والكورة هتوصل هناك"
      : hud.defending
        ? hud.picked
          ? "دلوقتي اضغط على لاعب الخصم اللي معاه الكورة للافتكاك"
          : "اضغط على لاعب من فريقك الأول، وبعدين على حامل الكرة"
        : hud.turn === "press"
          ? "لاعبك بيضغط على حامل الكرة…"
          : hud.turn === "shot"
            ? "تسديدة…"
            : hud.turn === "move"
              ? "التمريرة في الطريق — الفريقين بيتحركوا ٣ ثواني…"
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

        {/* Turn chip */}
        {!over ? (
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
        ) : null}

        {/* Action prompt + power meter */}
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
              {hud.hasBall ? (
                <>
                  <Text style={{ color: "rgba(255,255,255,0.86)", fontSize: 11, marginTop: 2 }}>
                    طول السحبة = قوة الباص أو التسديدة
                    {dragStat && dragStat.active ? (dragStat.shot ? "  •  تسديدة" : "  •  تمرير") : ""}
                  </Text>
                  <View
                    style={{
                      marginTop: 6,
                      width: 190,
                      height: 7,
                      borderRadius: 999,
                      backgroundColor: "rgba(255,255,255,0.16)",
                      overflow: "hidden",
                    }}
                  >
                    <View
                      style={{
                        width: `${Math.round(Math.max(0, Math.min(1, power)) * 100)}%`,
                        height: 7,
                        borderRadius: 999,
                        backgroundColor: dragStat?.shot ? "#ff7a45" : "#35e0ff",
                      }}
                    />
                  </View>
                </>
              ) : null}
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

        {/* Full time */}
        {over ? (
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
