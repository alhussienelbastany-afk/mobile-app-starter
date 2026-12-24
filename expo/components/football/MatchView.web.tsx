// Full-screen match screen (web): canvas + simulation loop + drag-to-aim + HUD.
// The 3D rendering lives in lib/football/scene.web.ts; the rules live in lib/football/engine.ts.

import { useEffect, useRef, useState, type ComponentRef } from "react";
import { Pressable, Text, View } from "react-native";

import { aimFromDrag } from "@/lib/football/aim";
import {
  advance,
  applyUserAim,
  applyUserTackle,
  autoAct,
  chooseAim,
  createMatch,
  formatClock,
  lastEvent,
  previewKick,
  type Aim,
  type Phase,
} from "@/lib/football/engine";
import { createMatchScene, type AimPreview } from "@/lib/football/scene.web";

type Hud = {
  red: number;
  blue: number;
  clock: string;
  half: 1 | 2;
  phase: Phase;
  banner: string;
  eventText: string;
  deciding: boolean;
  defending: boolean;
  penalty: boolean;
};

type DragStat = { power: number; shot: boolean; active: boolean } | null;

const EMPTY_HUD: Hud = {
  red: 0,
  blue: 0,
  clock: "00:00",
  half: 1,
  phase: "kickoff",
  banner: "",
  eventText: "",
  deciding: false,
  defending: false,
  penalty: false,
};

const sameHud = (a: Hud, b: Hud) =>
  a.red === b.red &&
  a.blue === b.blue &&
  a.clock === b.clock &&
  a.half === b.half &&
  a.phase === b.phase &&
  a.banner === b.banner &&
  a.eventText === b.eventText &&
  a.deciding === b.deciding &&
  a.defending === b.defending &&
  a.penalty === b.penalty;

export function MatchView({ onExit, onNewMatch, seed }: { onExit: () => void; onNewMatch: () => void; seed: number }) {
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

    const scene = createMatchScene(canvas);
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
      mode: "aim" | "tackle";
      defenderId: number | null;
    };
    let drag: Drag | null = null;
    let dragRef: Drag | null = null;

    const userDeciding = () => s.phase === "decide" && !!s.decide && s.players[s.decide.taker].team === 0;
    const userDefending = () => {
      const owner = s.ball.owner == null ? null : s.players[s.ball.owner];
      return s.phase === "play" && owner != null && owner.team !== s.userTeam;
    };

    const readAim = (d: Drag) => {
      if (!s.decide) return null;
      return aimFromDrag(s, s.decide.taker, { wx: d.dx, wz: d.dy * 1.75 });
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
        banner,
        eventText: ev ? ev.text : "",
        deciding: userDeciding(),
        defending: userDefending(),
        penalty: !!s.decide?.penalty,
      };
      if (!sameHud(next, lastHud)) {
        lastHud = next;
        setHud(next);
      }
    };

    const onDown = (e: PointerEvent) => {
      const mode = userDeciding() ? "aim" : userDefending() ? "tackle" : null;
      if (!mode) return;
      let defenderId: number | null = null;
      if (mode === "tackle") {
        const start = scene.screenToWorld(e.clientX, e.clientY);
        let bestDistance = Infinity;
        for (const p of s.players) {
          if (p.team !== s.userTeam || p.isKeeper) continue;
          const distance = start ? Math.hypot(p.x - start.x, p.z - start.z) : 0;
          if (distance < bestDistance) {
            bestDistance = distance;
            defenderId = p.id;
          }
        }
      }
      drag = { id: e.pointerId, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0, moved: 0, mode, defenderId };
      dragRef = drag;
      setDragStat({ power: 0, shot: false, active: true });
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
      dragRef = drag;
      if (drag.mode === "aim") {
        const c = readAim(drag);
        setDragStat({
          power: c ? c.power : Math.min(1, Math.hypot(drag.dx, drag.dy * 1.75) / 150),
          shot: c?.shot ?? false,
          active: true,
        });
      } else {
        setDragStat({ power: Math.min(1, drag.moved / 150), shot: false, active: true });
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
      if (d.mode === "tackle") {
        if (d.moved > 10 && d.defenderId != null && userDefending()) {
          const start = scene.screenToWorld(d.x0, d.y0);
          const end = scene.screenToWorld(e.clientX, e.clientY);
          const dx = end && start ? end.x - start.x : d.dx;
          const dz = end && start ? end.z - start.z : d.dy * 1.75;
          applyUserTackle(s, d.defenderId, dx, dz);
        }
      } else if (userDeciding()) {
        const c = d.moved > 12 ? readAim(d) : null;
        if (c) applyUserAim(s, c.aim);
        else autoAct(s);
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

      // A drag only belongs to a live user decision.
      if (dragRef && !userDeciding() && !userDefending()) {
        drag = null;
        dragRef = null;
        setDragStat(null);
      }

      let preview: AimPreview | null = null;
      if (userDeciding() && s.decide) {
        const taker = s.decide.taker;
        let aim: Aim | null = null;
        let targetId: number | null = null;
        let shot = false;
        let power = 0.45;
        const c = dragRef ? readAim(dragRef) : null;
        if (c) {
          aim = c.aim;
          targetId = c.targetId;
          shot = c.shot;
          power = c.power;
        } else {
          // No drag yet: show the smart suggested option so a path is always visible.
          const a = chooseAim(s, taker, s.decide.penalty);
          aim = a;
          targetId = a.targetId;
          shot = a.targetId == null && !a.hold;
          power = a.power;
        }
        preview = { points: previewKick(s, aim).points, targetId, shot, power };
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
  }, [seed]);

  const over = hud.phase === "fulltime";
  const resultText = hud.red === hud.blue ? "تعادل" : hud.red > hud.blue ? "فوز الأحمر!" : "فوز الأزرق!";
  const power = dragStat?.power ?? 0;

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
        <View pointerEvents="box-none" style={{ position: "absolute", top: 10, left: 0, right: 0, alignItems: "center" }}>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              backgroundColor: "rgba(8,18,28,0.82)",
              borderRadius: 14,
              paddingHorizontal: 14,
              paddingVertical: 7,
              borderWidth: 1,
              borderColor: "rgba(255,255,255,0.16)",
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
              <View style={{ width: 14, height: 14, borderRadius: 4, backgroundColor: "#e11d2e" }} />
              <Text style={{ color: "#fff", fontWeight: "900", fontSize: 19 }}>الأحمر</Text>
            </View>
            <Text style={{ color: "#ffe33a", fontWeight: "900", fontSize: 23, marginHorizontal: 10 }}>
              {hud.red} - {hud.blue}
            </Text>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
              <Text style={{ color: "#fff", fontWeight: "900", fontSize: 19 }}>الأزرق</Text>
              <View style={{ width: 14, height: 14, borderRadius: 4, backgroundColor: "#1f4fd8" }} />
            </View>
            <View style={{ width: 1, height: 20, backgroundColor: "rgba(255,255,255,0.25)", marginHorizontal: 12 }} />
            <Text style={{ color: "#fff", fontWeight: "800", fontSize: 17, minWidth: 48, textAlign: "center" }}>{hud.clock}</Text>
            <Text style={{ color: "rgba(255,255,255,0.72)", fontSize: 12, marginLeft: 8 }}>
              {hud.half === 1 ? "الشوط 1" : "الشوط 2"}
            </Text>
          </View>
          {hud.eventText ? (
            <Text style={{ color: "rgba(255,255,255,0.9)", fontSize: 12, marginTop: 5, fontWeight: "600" }}>{hud.eventText}</Text>
          ) : null}
        </View>

        {/* Menu */}
        <Pressable
          onPress={onExit}
          style={{
            position: "absolute",
            top: 14,
            right: 12,
            backgroundColor: "rgba(8,18,28,0.8)",
            borderWidth: 1,
            borderColor: "rgba(255,255,255,0.2)",
            borderRadius: 12,
            paddingHorizontal: 12,
            paddingVertical: 8,
          }}
        >
          <Text style={{ color: "#fff", fontWeight: "800", fontSize: 13 }}>☰ القائمة</Text>
        </Pressable>

        {/* Decide mode prompt + power meter */}
        {(hud.deciding || hud.defending) && !over ? (
          <View pointerEvents="box-none" style={{ position: "absolute", bottom: 26, left: 0, right: 0, alignItems: "center" }}>
            <View
              style={{
                backgroundColor: "rgba(8,18,28,0.72)",
                borderRadius: 14,
                paddingHorizontal: 16,
                paddingVertical: 10,
                alignItems: "center",
                borderWidth: 1,
                borderColor: "rgba(255,227,58,0.5)",
              }}
            >
              <Text style={{ color: hud.defending ? "#ff9d62" : "#ffe33a", fontWeight: "900", fontSize: 16 }}>
                {hud.defending ? "اسحب من المدافع ناحية حامل الكورة للافتكاك" : hud.penalty ? "ركلة جزاء: اسحب في اتجاه الركن اللي عايزه" : "اسحب في اتجاه اللاعب أو المرمى"}
              </Text>
              <Text style={{ color: "rgba(255,255,255,0.86)", fontSize: 12, marginTop: 3 }}>
                {hud.defending ? "المسافة والتوقيت بيحددوا نجاح الافتكاك" : "طول السحبة = قوة الباص، اضغط ضغطة خفيفة = باص ذكي"}
                {dragStat && dragStat.active && !hud.defending ? (dragStat.shot ? "  •  تسديدة" : "  •  تمرير") : ""}
              </Text>
              <View
                style={{
                  marginTop: 7,
                  width: 210,
                  height: 8,
                  borderRadius: 999,
                  backgroundColor: "rgba(255,255,255,0.16)",
                  overflow: "hidden",
                }}
              >
                <View
                  style={{
                    width: `${Math.round(Math.max(0, Math.min(1, power)) * 100)}%`,
                    height: 8,
                    borderRadius: 999,
                    backgroundColor: hud.defending ? "#ff9d62" : dragStat?.shot ? "#ff7a45" : "#35e0ff",
                  }}
                />
              </View>
            </View>
          </View>
        ) : null}

        {/* Goal / half banners */}
        {hud.banner && !over ? (
          <View pointerEvents="box-none" style={{ position: "absolute", top: "36%", left: 0, right: 0, alignItems: "center" }}>
            <Text
              style={{
                color: "#ffe33a",
                fontWeight: "900",
                fontSize: 40,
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
            <Text style={{ color: "#fff", fontWeight: "900", fontSize: 34 }}>نهاية الماتش</Text>
            <Text style={{ color: "#ffe33a", fontWeight: "900", fontSize: 46, marginTop: 10 }}>
              {hud.red} - {hud.blue}
            </Text>
            <Text style={{ color: "#fff", fontWeight: "800", fontSize: 20, marginTop: 6 }}>{resultText}</Text>
            <View style={{ flexDirection: "row", gap: 12, marginTop: 24 }}>
              <Pressable
                onPress={onNewMatch}
                style={{ backgroundColor: "#e11d2e", paddingHorizontal: 24, paddingVertical: 13, borderRadius: 999 }}
              >
                <Text style={{ color: "#fff", fontWeight: "900", fontSize: 16 }}>مباراة جديدة</Text>
              </Pressable>
              <Pressable
                onPress={onExit}
                style={{ backgroundColor: "rgba(255,255,255,0.14)", paddingHorizontal: 24, paddingVertical: 13, borderRadius: 999 }}
              >
                <Text style={{ color: "#fff", fontWeight: "900", fontSize: 16 }}>القائمة الرئيسية</Text>
              </Pressable>
            </View>
          </View>
        ) : null}
      </View>
    </View>
  );
}
