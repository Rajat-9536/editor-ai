import type React from "react";
import { Easing, Img, interpolate, OffthreadVideo, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { loadFont as loadSerif } from "@remotion/google-fonts/InstrumentSerif";
import { loadFont as loadAnton } from "@remotion/google-fonts/Anton";
import { wimsFonts } from "./fonts";
import { useReel } from "./context";

/**
 * Square Explainer (fast cut) building blocks (Sq*). Everything lives in a centred 1080×1080 square on a black 1080×1920
 * canvas (comp y 420→1500). Stages are flat #4B4B4B. Hard cuts between shots; motion only inside a shot.
 * Timing props named <lowercase>At are localised by the plan loader (plain numbers only).
 */
const SERIF = loadSerif("italic", { weights: ["400"], subsets: ["latin"] }).fontFamily;
const ANTON = loadAnton("normal", { weights: ["400"], subsets: ["latin"] }).fontFamily;
export const SQ = { top: 420, size: 1080, grey: "#000000" }; // v3: black & white stages (creator, 2026-12-01)
const ease = Easing.bezier(0.16, 1, 0.3, 1);
const p01 = (t: number, a: number, d: number, e = ease) =>
  interpolate(t, [a, a + d], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: e });
const useT = () => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  return f / fps;
};

/** black canvas + stage; in 9:16 mode fills full 1080×1920 (non-fullBleed blocks are centered in a 1080×1080 safe box);
 *  in 1:1 mode renders in the centred 1080×1080 square (y 420→1500). */
const Square: React.FC<{ bg?: string; children?: React.ReactNode; grid?: boolean; push?: boolean; cam?: boolean; fullBleed?: boolean }> = ({ bg, children, grid, push = true, cam = true, fullBleed = false }) => {
  const t = useT();
  const ctx = useReel();
  const is916 = (ctx.aspect ?? "9:16") === "9:16";
  const stage = ctx.stage ?? SQ.grey;                 // per reel: meta.sqStage (v3 black, trials grey #4B4B4B)
  const isStage = bg === undefined || bg === SQ.grey;
  const fill = isStage ? stage : bg;
  const g = grid ?? (isStage && (ctx.grid ?? stage === "#000000"));
  const z = push ? 1 + Math.min(0.04, 0.012 * t) : 1; // slow camera push inside every stage
  // meta.sqCam "push": one continuous camera — every shot arrives out of a zoom and leaves by pushing through (bang-motion)
  const D = ctx.durSec ?? 99;
  const camIn = cam && ctx.cam === "push" && ctx.offsetSec > 0.01 ? 1 - p01(t, 0, 0.3, Easing.out(Easing.cubic)) : 0; // never blur frame 0
  const camOut = cam && ctx.cam === "push" ? p01(t, D - 0.24, 0.24, Easing.inOut(Easing.cubic)) : 0;
  const camS = 1 + 0.11 * camIn + 0.22 * camOut;   // creator v6: 50% less, smoother
  const camB = 5 * camIn + 7 * camOut;
  const boxStyle: React.CSSProperties = is916
    ? { position: "absolute", left: 0, top: 0, width: 1080, height: 1920, background: fill, overflow: "hidden" }
    : { position: "absolute", left: 0, top: SQ.top, width: SQ.size, height: SQ.size, background: fill, overflow: "hidden" };
  const inner = is916 && !fullBleed
    ? <div style={{ position: "absolute", left: 0, top: 420, width: 1080, height: 1080 }}>{children}</div>
    : children;
  return (
    <div style={{ position: "absolute", inset: 0, background: "#000" }}>
      <div style={boxStyle}>
       <div style={{ position: "absolute", inset: 0, transform: camS !== 1 ? `scale(${camS})` : undefined, filter: camB > 0.05 ? `blur(${camB}px)` : undefined }}>
        {ctx.cam === "push" && isStage ? <div style={{ position: "absolute", inset: 0, background: "radial-gradient(circle at 50% 42%, rgba(255,255,255,0.13), transparent 62%)" }} /> : null}
        {g ? (
          <div style={{ position: "absolute", inset: -120, opacity: 0.9, transform: `translateY(${(t * 18) % 60}px)`,
            backgroundImage: "linear-gradient(rgba(255,255,255,0.055) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.055) 1px, transparent 1px)",
            backgroundSize: "60px 60px", maskImage: "radial-gradient(circle at 50% 45%, #000 0%, rgba(0,0,0,0.25) 70%)", WebkitMaskImage: "radial-gradient(circle at 50% 45%, #000 0%, rgba(0,0,0,0.25) 70%)" }} />
        ) : null}
        <div style={{ position: "absolute", inset: 0, transform: `scale(${z})` }}>{inner}</div>
       </div>
      </div>
    </div>
  );
};

/** blur-in entrance for one piece of text */
const blurIn = (t: number, at: number, d = 0.3) => {
  const p = p01(t, at, d);
  return { opacity: p, filter: `blur(${(1 - p) * 12}px)`, transform: `translateY(${(1 - p) * 10}px)` };
};

// ---------------------------------------------------------------------------------------------------------- face
/** his camera footage cropped to the square. wide = 1.0, punch = ~1.13 centred on the face. Framing fixed per shot. */
export const SqFace: React.FC<{ durationSec: number; punch?: number; from?: number; zoomDur?: number; drift?: number; anchor?: number }> = ({
  durationSec, punch = 1.0, from, zoomDur = 0.55, drift = 0.015, anchor = 0.53,
}) => {
  const { video, face, offsetSec, aspect } = useReel();
  const { fps, width } = useVideoConfig();
  const t = useCurrentFrame() / fps;
  const is916 = (aspect ?? "9:16") === "9:16";
  // face centre at the shot's start (nearest sample)
  const s = face.samples.reduce((b, x) => (Math.abs(x.t - offsetSec) < Math.abs(b.t - offsetSec) ? x : b), face.samples[0]);
  const H = width * (16 / 9); // video drawn at canvas width → 1920 tall
  const cy = (s.cy ?? 0.5) * H;
  const top = is916 ? 0 : Math.max(0, Math.min(H - SQ.size, cy - anchor * SQ.size));
  const fx = (s.cx ?? 0.5) * width;
  // keyframed zoom: ease-out expo (fast start, slow settle), then a gentle drift for the rest of the shot
  const z0 = from ?? punch;
  const k = interpolate(t, [0, zoomDur], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.out(Easing.exp) });
  const scale = z0 + (punch - z0) * k + drift * interpolate(t, [0, Math.max(0.1, durationSec)], [0, 1], { extrapolateRight: "clamp" });
  return (
    <Square bg="#000" push={false} fullBleed>
      <div style={{ position: "absolute", left: 0, top: -top, width, height: H, transformOrigin: `${fx}px ${cy}px`, transform: `scale(${scale})` }}>
        <OffthreadVideo src={staticFile(video)} muted startFrom={Math.round(offsetSec * fps)} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
      </div>
    </Square>
  );
};

/** hook: his shot with a big title BEHIND him; his cutout (same crop) slides up a little over it */
export const SqHookCutout: React.FC<{ durationSec: number; subject?: string; title: string; sub: string; titleAt: number; subAt: number; anchor?: number; textFront?: boolean; loop?: boolean; slamAt?: number; titleSize?: number; subSize?: number }> = ({
  subject, title, sub, titleAt, subAt, anchor = 0.68, textFront = false, loop = false, slamAt, titleSize = 150, subSize = 78,
}) => {
  const { video, face, offsetSec, aspect } = useReel();
  const { fps, width } = useVideoConfig();
  const t = useCurrentFrame() / fps;
  const is916 = (aspect ?? "9:16") === "9:16";
  const s = face.samples.reduce((b, x) => (Math.abs(x.t - offsetSec) < Math.abs(b.t - offsetSec) ? x : b), face.samples[0]);
  const H = width * (16 / 9);
  const cy = (s.cy ?? 0.5) * H;
  const top = is916 ? 0 : Math.max(0, Math.min(H - SQ.size, cy - anchor * SQ.size));
  const rise = loop ? 0 : interpolate(t, [0, 0.7], [70, 0], { extrapolateRight: "clamp", easing: Easing.out(Easing.exp) });
  const layer = (child: React.ReactNode, dy = 0) => (
    <div style={{ position: "absolute", left: 0, top: -top + dy, width, height: H }}>{child}</div>
  );
  // slam: both lines travel fast (slightly accelerating) and stop dead at slamAt, recoil a few px, square shakes once
  const slam = slamAt !== undefined;
  const hit = slam ? slamAt : 0;
  const travel = slam ? interpolate(t, [hit - 0.29, hit], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.in(Easing.quad) }) : 0;
  const after = slam ? Math.max(0, t - hit) : 99;
  const recoil = slam && after < 0.25 ? Math.sin(after * 38) * 14 * Math.exp(-after * 16) : 0;
  const squash = slam && after < 0.12 ? 1 - 0.07 * Math.sin((after / 0.12) * Math.PI) : 1;
  const shake = slam && after < 0.18 ? Math.sin(after * 120) * 9 * (1 - after / 0.18) : 0;
  return (
    <Square bg="#000" push={false} cam={!loop} fullBleed>
      {layer(<OffthreadVideo src={staticFile(video)} muted startFrom={Math.round(offsetSec * fps)} style={{ width: "100%", height: "100%", objectFit: "cover" }} />)}
      {!textFront && subject ? layer(<OffthreadVideo src={staticFile(subject)} muted transparent style={{ width: "100%", height: "100%", objectFit: "cover" }} />, rise) : null}
      {/* "part 1/100" small on top, the big title under it */}
      <div style={{ position: "absolute", left: 0, right: 0, top: is916 ? 180 : 34, zIndex: textFront ? 2 : 0, display: "flex", flexDirection: "column", alignItems: "center", whiteSpace: "nowrap",
        transform: `translate(${shake}px, ${shake * 0.5}px)` }}>
        <div style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: subSize, letterSpacing: "-0.02em", lineHeight: 1, color: "#FFFFFF", textShadow: "0 3px 24px rgba(0,0,0,0.55)",
          ...(slam ? { transform: `translateX(${travel * 1100 + recoil}px) scaleX(${squash})`, filter: `blur(${travel * 6}px)` } : blurIn(t, subAt, 0.35)) }}>{sub}</div>
        <div style={{ marginTop: 2, fontFamily: wimsFonts.sans, fontWeight: 800, fontSize: titleSize, letterSpacing: "-0.05em", lineHeight: 0.95, color: "#FFFFFF", textShadow: "0 3px 24px rgba(0,0,0,0.45)",
          ...(slam ? { transform: `translateX(${-travel * 1300 - recoil}px) scaleX(${squash})`, filter: `blur(${travel * 6}px)` } : blurIn(t, titleAt, 0.35)) }}>{title}</div>
      </div>
    </Square>
  );
};

// ---------------------------------------------------------------------------------------------------------- keyword
type Line = { text: string; role?: "serif" | "sans" | "mono"; size?: number; tint?: string };
/** one keyword / short phrase over his chest (no square bg: sits on top of SqFace). Serif lines come in word by word. */
export const SqKeyword: React.FC<{ durationSec: number; lines: Line[]; inAt: number; y?: number; x?: number; stagger?: number }> = ({
  lines, inAt, y, x = 540, stagger = 0.08,
}) => {
  const t = useT();
  const is916 = (useReel().aspect ?? "9:16") === "9:16";
  const posY = y ?? (is916 ? 1460 : 930);
  let k = 0;
  return (
    <div style={{ position: "absolute", left: 0, top: is916 ? 0 : SQ.top, width: SQ.size, height: is916 ? 1920 : SQ.size, overflow: "hidden", pointerEvents: "none" }}>
      <div style={{ position: "absolute", left: x, top: posY, transform: "translate(-50%, -50%)", display: "flex", flexDirection: "column", alignItems: "center", whiteSpace: "nowrap" }}>
        {lines.map((l, i) => {
          const role = l.role ?? "serif";
          const font =
            role === "serif"
              ? { fontFamily: SERIF, fontStyle: "italic" as const, fontWeight: 400, fontSize: l.size ?? 84, letterSpacing: "-0.03em", lineHeight: 0.92 }
              : role === "sans"
                ? { fontFamily: wimsFonts.sans, fontWeight: 700, fontSize: l.size ?? 64, letterSpacing: "-0.02em", lineHeight: 1.0 }
                : { fontFamily: wimsFonts.mono, fontWeight: 500, fontSize: l.size ?? 40, lineHeight: 1.2 };
          const words = role === "serif" ? l.text.split(" ") : [l.text];
          return (
            <div key={i} style={{ ...font, color: l.tint ?? "#FFFFFF", textShadow: "0 2px 18px rgba(0,0,0,0.35)", display: "flex", gap: "0.22em", marginBottom: role === "sans" ? 10 : 0 }}>
              {words.map((w, j) => {
                const at = inAt + (k++) * stagger;
                return <span key={j} style={{ display: "inline-block", ...blurIn(t, at) }}>{w}</span>;
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------------------------------------- logo tag
/** brand mark + wordmark, white, top-left of the square over his face */
export const SqLogoTag: React.FC<{ durationSec: number; label: string; inAt: number; logo: string }> = ({ label, inAt, logo }) => {
  const t = useT();
  const is916 = (useReel().aspect ?? "9:16") === "9:16";
  return (
    <div style={{ position: "absolute", left: 0, top: is916 ? 0 : SQ.top, width: SQ.size, height: is916 ? 1920 : SQ.size, overflow: "hidden" }}>
      <div style={{ position: "absolute", left: 70, top: is916 ? 140 : 70, display: "flex", alignItems: "center", gap: 22, ...blurIn(t, inAt, 0.35),
        filter: `${blurIn(t, inAt, 0.35).filter} drop-shadow(0 2px 14px rgba(0,0,0,0.35))` }}>
        <Img src={staticFile(logo)} style={{ width: 96, height: 96 }} />
        <div style={{ fontFamily: wimsFonts.sans, fontWeight: 700, fontSize: 104, letterSpacing: "-0.04em", color: "#FFFFFF" }}>{label}</div>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------------------------------------- window
type Crop = [number, number, number, number];
/** a rounded window showing a crop of a recorded page (video) */
const PageWindow: React.FC<{ src: string; sourceSize: [number, number]; crop: Crop; w: number; dark?: boolean }> = ({ src, sourceSize, crop, w }) => {
  const k = w / crop[2];
  const h = crop[3] * k;
  return (
    <div style={{ width: w, height: h, borderRadius: 14, overflow: "hidden", position: "relative", boxShadow: "0 0 0 1.5px rgba(255,255,255,0.18), 0 24px 70px rgba(255,255,255,0.06)" }}>
      <div style={{ position: "absolute", left: -crop[0] * k, top: -crop[1] * k, width: sourceSize[0] * k, height: sourceSize[1] * k }}>
        {/\.(png|jpe?g)$/i.test(src) ? <Img src={staticFile(src)} style={{ width: "100%", height: "100%" }} />
          : <OffthreadVideo src={staticFile(src)} muted startFrom={12} style={{ width: "100%", height: "100%" }} />}
      </div>
      <Sweep />
    </div>
  );
};

/** one soft light sweep across a window right after it lands */
const Sweep: React.FC = () => {
  const t = useT();
  const x = interpolate(t, [0.15, 0.85], [-60, 160], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.inOut(Easing.cubic) });
  return <div style={{ position: "absolute", inset: 0, pointerEvents: "none", background: `linear-gradient(105deg, transparent ${x - 18}%, rgba(255,255,255,0.22) ${x}%, transparent ${x + 18}%)` }} />;
};

// ---------------------------------------------------------------------------------------------------------- counter
const fmt = (n: number, d = 0) => (d > 0 ? n.toFixed(d) : Math.round(n).toLocaleString("en-US"));
/** grey stage: page window rises in and steps bigger; a big number counts up in jumps; a faded serif unit beside it */
export const SqCounterStage: React.FC<{
  durationSec: number; src: string; sourceSize: [number, number]; crop: Crop; values: number[];
  firstAt: number; secondAt: number; thirdAt: number; unit?: string; stamp?: string; stampAt?: number; unitAfterStop?: boolean; decimals?: number;
}> = ({ src, sourceSize, crop, values, firstAt, secondAt, thirdAt, unit, stamp, stampAt = 99, unitAfterStop = false, decimals = 0 }) => {
  const t = useT();
  const rise = p01(t, 0, 0.35);
  const end = thirdAt + 0.25;
  const roll = interpolate(t, [firstAt, end], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.out(Easing.cubic) });
  const shown = values[values.length - 1] * roll;
  const grow = 0.62 + 0.18 * interpolate(t, [firstAt, end], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.inOut(Easing.cubic) });
  void secondAt;
  const num = unitAfterStop ? blurIn(t, -1, 0.25) : blurIn(t, firstAt - 0.05, 0.25);
  const st = p01(t, stampAt, 0.18, Easing.out(Easing.cubic));
  const shake = t > stampAt + 0.12 && t < stampAt + 0.3 ? Math.sin((t - stampAt) * 140) * 7 * (1 - (t - stampAt - 0.12) / 0.18) : 0;
  return (
    <Square>
     <div style={{ position: "absolute", inset: 0, transform: `translate(${shake}px, ${shake * 0.6}px)` }}>
      <div style={{ position: "absolute", left: "50%", top: 470, transform: `translate(-50%, ${(1 - rise) * 160}px) scale(${grow})`, transformOrigin: "50% 30%", opacity: unitAfterStop ? 0.5 + 0.5 * rise : rise }}>
        <PageWindow src={src} sourceSize={sourceSize} crop={crop} w={980} />
      </div>
      <div style={{ position: "absolute", left: 0, right: 0, top: 250, display: "flex", justifyContent: "center", alignItems: "baseline", gap: 22, ...num }}>
        <div style={{ fontFamily: wimsFonts.sans, fontWeight: 700, fontSize: 150, letterSpacing: "-0.04em", color: "#FFFFFF", fontVariantNumeric: "tabular-nums",
          transform: `scale(${1 + 0.06 * Math.sin(Math.PI * p01(t, end - 0.05, 0.35, Easing.linear))})`, textShadow: `0 0 ${40 * p01(t, end - 0.05, 0.3)}px rgba(255,255,255,0.35)` }}>
          {fmt(shown, decimals)}
        </div>
        {unit ? <div style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 92, color: "rgba(255,255,255,0.4)", letterSpacing: "-0.03em", ...(unitAfterStop ? blurIn(t, end, 0.3) : {}) }}>{unit}</div> : null}
      </div>
      {stamp ? (
        <div style={{ position: "absolute", left: 0, right: 0, top: 640, display: "flex", justifyContent: "center", opacity: Math.min(1, st * 3) }}>
          <div style={{ transform: `rotate(-8deg) scale(${2.2 - 1.2 * st})`, border: "7px solid #fff", borderRadius: 14, padding: "10px 34px", background: "rgba(0,0,0,0.55)",
            fontFamily: wimsFonts.sans, fontWeight: 900, fontSize: 86, letterSpacing: "0.02em", color: "#fff", whiteSpace: "nowrap" }}>{stamp}</div>
        </div>
      ) : null}
     </div>
    </Square>
  );
};

// ---------------------------------------------------------------------------------------------------------- type file
const FolderIcon: React.FC<{ s: number }> = ({ s }) => (
  <svg width={s} height={s * 0.78} viewBox="0 0 220 170">
    <path d="M10 30 Q10 18 22 18 H82 L100 36 H198 Q210 36 210 48 V150 Q210 162 198 162 H22 Q10 162 10 150 Z" fill="#FFFFFF" />
  </svg>
);
const DocIcon: React.FC<{ s: number }> = ({ s }) => (
  <svg width={s * 0.8} height={s} viewBox="0 0 160 200">
    <path d="M14 10 H104 L150 56 V186 Q150 192 144 192 H14 Q8 192 8 186 V16 Q8 10 14 10 Z" fill="#FFFFFF" />
    <path d="M104 10 V56 H150" fill="#C9C9C9" />
    {[92, 116, 140].map((y) => <rect key={y} x={34} y={y} width={92} height={9} rx={4} fill="#4B4B4B" opacity={0.55} />)}
  </svg>
);
const typed = (t: number, at: number, text: string, cps = 25) => {
  const raw = Math.floor((t - at) * cps);
  const n = Math.max(0, Math.min(text.length, raw));
  if (raw >= text.length + 2) return { done: text, tail: "" }; // finished: crisp
  return { done: text.slice(0, Math.max(0, n - 2)), tail: text.slice(Math.max(0, n - 2), n) };
};
/** grey stage: folder pops + its name types on; at fileAt it becomes a document icon + the file name typing on */
export const SqTypeFile: React.FC<{ durationSec: number; folderAt: number; fileAt: number; folder: string; file: string }> = ({ folderAt, fileAt, folder, file }) => {
  const t = useT();
  const isFile = t >= fileAt;
  const at = isFile ? fileAt : folderAt;
  const pop = p01(t, at, 0.22, Easing.out(Easing.back(2)));
  const tx = typed(t, at + 0.12, isFile ? file : folder);
  return (
    <Square>
      <div style={{ position: "absolute", left: 0, right: 0, top: 330, display: "flex", justifyContent: "center", opacity: Math.min(1, pop * 1.4), transform: `scale(${0.6 + 0.4 * pop})` }}>
        {isFile ? <DocIcon s={210} /> : <FolderIcon s={230} />}
      </div>
      <div style={{ position: "absolute", left: 0, right: 0, top: 640, textAlign: "center", fontFamily: wimsFonts.mono, fontSize: 56, color: "#FFFFFF", whiteSpace: "pre" }}>
        {tx.done}
        <span style={{ filter: "blur(3px)", opacity: 0.7 }}>{tx.tail}</span>
      </div>
    </Square>
  );
};

// ---------------------------------------------------------------------------------------------------------- UI insert
type Mark = { in: number; rect: Crop; style?: "marker" | "underline" | "circle" };
type ZoomKey = { at: number; x: number; y: number; s: number };
type PointerKey = { at: number; x: number; y: number; click?: boolean };
/** grey stage with a rounded window of a real page, slow push 1.0→1.05; optional mouse pointer gliding to points
 *  (source px) with a click ripple, and yellow marker / underline sweeps on phrases (source px rects) */
export const SqUIInsert: React.FC<{
  durationSec: number; src: string; sourceSize: [number, number]; crop: Crop; w?: number; caption?: string; captionAt?: number;
  marks?: Mark[]; pointer?: PointerKey[]; pushTo?: number; zoom?: ZoomKey[]; clipping?: boolean; captionTop?: boolean; tilt?: number;
}> = ({ durationSec, src, sourceSize, crop, w = 960, caption, captionAt = 0, marks = [], pointer = [], pushTo = 1.05, zoom = [], clipping = false, captionTop = false, tilt = -1.4 }) => {
  const t = useT();
  const { fps } = useVideoConfig();
  // marks / pointer / zoom keys ("in" / "at") are already made shot-local by the plan loader (localizeProps)
  const lt = (x: number) => x;
  const push = interpolate(t, [0, durationSec], [1, pushTo]);
  const k = w / crop[2];
  const h = crop[3] * k;
  const P = (x: number, y: number) => [(x - crop[0]) * k, (y - crop[1]) * k];
  // pointer position: eased glide between keys
  let px = 0, py = 0, show = 0, clickP = 0;
  if (pointer.length) {
    const keys = pointer.map((q) => ({ ...q, at: lt(q.at) }));
    show = p01(t, keys[0].at - 0.3, 0.25);
    [px, py] = P(keys[0].x, keys[0].y);
    for (let i = 1; i < keys.length; i++) {
      const g = p01(t, keys[i].at - 0.45, 0.45, Easing.inOut(Easing.cubic));
      const [ax, ay] = [px, py];
      const [bx, by] = P(keys[i].x, keys[i].y);
      px = ax + (bx - ax) * g; py = ay + (by - ay) * g;
    }
    for (const q of keys) if (q.click && t >= q.at && t < q.at + 0.4) clickP = (t - q.at) / 0.4;
  }
  // camera that lands on what is being said (explainroo / bang-motion): eased moves between focus keys (source px)
  let fx = w / 2, fy = h / 2, zs = 1;
  for (const z of zoom) {
    const g = p01(t, lt(z.at) - 0.2, 1.2, Easing.inOut(Easing.cubic)); // creator v6: slower into the screens
    const [zx, zy] = P(z.x, z.y);
    fx += (zx - fx) * g; fy += (zy - fy) * g; zs += (z.s - zs) * g;
  }
  const cam = `translate(${w / 2 - fx}px, ${h / 2 - fy}px) scale(${zs})`;
  // torn paper edge (vox collage), deterministic
  const torn = (() => {
    const pts: string[] = []; const n = 36; let k = 7;
    const r = () => { k = (k * 9301 + 49297) % 233280; return k / 233280; };
    for (let i = 0; i <= n; i++) pts.push(`${(i / n) * 100}% ${r() * 1.6}%`);
    for (let i = 0; i <= n; i++) pts.push(`${100 - r() * 0.9}% ${(i / n) * 100}%`);
    for (let i = n; i >= 0; i--) pts.push(`${(i / n) * 100}% ${100 - r() * 1.8}%`);
    for (let i = n; i >= 0; i--) pts.push(`${r() * 0.9}% ${(i / n) * 100}%`);
    return `polygon(${pts.join(",")})`;
  })();
  return (
    <Square>
      <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", perspective: 1400,
        transform: `scale(${push * (0.94 + 0.06 * p01(t, 0, 0.45))}) translateY(${(1 - p01(t, 0, 0.45)) * 70}px)` }}>
        <div style={{ position: "relative", width: w, height: h, transformOrigin: clipping ? `${fx}px ${fy}px` : "50% 100%",
          transform: clipping ? `${cam} rotate(${tilt}deg)` : `rotateX(${(1 - p01(t, 0, 0.55)) * 14}deg)` }}>
         {clipping ? <div style={{ position: "absolute", left: 14, top: 18, width: w, height: h, clipPath: torn, background: "rgba(0,0,0,0.38)", filter: "blur(8px)" }} /> : null}
         <div style={{ position: "absolute", inset: 0, transformOrigin: `${fx}px ${fy}px`, transform: clipping ? undefined : cam, clipPath: clipping ? torn : undefined }}>
          <PageWindow src={src} sourceSize={sourceSize} crop={crop} w={w} />
          {marks.map((m, i) => {
            const d = p01(t, lt(m.in), 0.4, Easing.out(Easing.exp));
            const [x, y] = P(m.rect[0], m.rect[1]);
            const ww = m.rect[2] * k, hh = m.rect[3] * k;
            if (m.style === "circle") {
              const dd = p01(t, lt(m.in), 0.45, Easing.out(Easing.cubic));
              const rx = ww / 2 + 26, ry = hh / 2 + 22, cx = x + ww / 2, cy = y + hh / 2, len = 2 * Math.PI * Math.max(rx, ry) * 1.25;
              // a felt-pen loop that overshoots instead of closing (claude-drawing notebook / cinematic pen circle)
              const path = `M ${cx - rx * 0.2} ${cy - ry} C ${cx + rx * 1.1} ${cy - ry * 1.15}, ${cx + rx * 1.05} ${cy + ry * 1.1}, ${cx} ${cy + ry} S ${cx - rx * 1.12} ${cy + ry * 0.2}, ${cx - rx * 0.95} ${cy - ry * 0.35} S ${cx + rx * 0.1} ${cy - ry * 1.3}, ${cx + rx * 0.45} ${cy - ry * 0.98}`;
              return (
                <svg key={i} style={{ position: "absolute", left: 0, top: 0, overflow: "visible" }} width={w} height={h}>
                  <path d={path} fill="none" stroke="#F5C518" strokeWidth={5} strokeLinecap="round" strokeDasharray={len} strokeDashoffset={len * (1 - dd)} />
                </svg>
              );
            }
            return m.style === "underline" ? (
              <div key={i} style={{ position: "absolute", left: x, top: y + hh + 1, width: ww * d, height: 4, borderRadius: 2, background: "#F5C518" }} />
            ) : (
              <div key={i} style={{ position: "absolute", left: x - 3, top: y - 1, width: (ww + 6) * d, height: hh + 2, borderRadius: 4, background: "rgba(253,224,71,0.9)", mixBlendMode: "multiply", boxShadow: "0 0 18px rgba(253,224,71,0.35)" }} />
            );
          })}
          {pointer.length ? (
            <div style={{ position: "absolute", left: px, top: py, opacity: show, transform: `scale(${1 - 0.12 * Math.sin(Math.PI * clickP)})`, transformOrigin: "0 0" }}>
              {clickP > 0 ? <div style={{ position: "absolute", left: -26, top: -26, width: 52, height: 52, borderRadius: 99, border: "3px solid rgba(40,40,40,0.55)", opacity: 1 - clickP, transform: `scale(${0.4 + clickP})` }} /> : null}
              <svg width="34" height="44" viewBox="0 0 17 22" style={{ filter: "drop-shadow(0 2px 4px rgba(0,0,0,0.35))" }}>
                <path d="M1 1 L1 17 L5 13 L8 20 L11 19 L8 12 L14 12 Z" fill="#000" stroke="#fff" strokeWidth="1.3" strokeLinejoin="round" />
              </svg>
            </div>
          ) : null}
         </div>
         {clipping ? <>
           <div style={{ position: "absolute", left: 40, top: -22, width: 170, height: 48, background: "#E8E5DA", transform: "rotate(-7deg)", boxShadow: "0 1px 3px rgba(0,0,0,0.28)" }} />
           <div style={{ position: "absolute", right: 34, top: -18, width: 150, height: 46, background: "#E8E5DA", transform: "rotate(5deg)", boxShadow: "0 1px 3px rgba(0,0,0,0.28)" }} />
         </> : null}
        </div>
      </div>
      {caption ? (
        <div style={{ position: "absolute", left: 0, right: 0, ...(captionTop ? { top: 50 } : { bottom: 60 }), textAlign: "center", fontFamily: SERIF, fontStyle: "italic", fontSize: 80, color: "#FFFFFF", letterSpacing: "-0.03em", textShadow: "0 2px 18px rgba(0,0,0,0.35)", ...blurIn(t, captionAt) }}>
          {caption}
        </div>
      ) : null}
      <div data-fps={fps} />
    </Square>
  );
};

// ---------------------------------------------------------------------------------------------------------- tiles
/** grey stage: header on top; light tiles with big digits, one centred at a time with its mono label typing under it;
 *  on each item the row slides left to centre it; zoomOutAt shows all tiles in a row */
export const SqTileCarousel: React.FC<{
  durationSec: number; header: string; labels: string[]; headerAt: number; firstAt: number; secondAt: number;
  thirdAt?: number; fourthAt?: number; fifthAt?: number; sixthAt?: number; seventhAt?: number; eighthAt?: number; zoomOutAt?: number; labelSize?: number;
}> = ({ header, labels, headerAt, firstAt, secondAt, thirdAt = 99, fourthAt = 99, fifthAt = 99, sixthAt = 99, seventhAt = 99, eighthAt = 99, zoomOutAt = 99, labelSize = 48 }) => {
  const t = useT();
  const at = [firstAt, secondAt, thirdAt, fourthAt, fifthAt, sixthAt, seventhAt, eighthAt].slice(0, labels.length);
  const TILE = 230, GAP = 560;
  let pos = 0;
  at.forEach((a, i) => { if (i > 0) pos += p01(t, a - 0.05, 0.3, Easing.out(Easing.cubic)); });
  const zo = p01(t, zoomOutAt, 0.4);
  const fit = Math.min(1, 1000 / ((labels.length - 1) * GAP + TILE + 200));
  const scale = 1 - (1 - fit) * zo;
  const centre = pos * (1 - zo) + ((labels.length - 1) / 2) * zo;
  return (
    <Square>
      <div style={{ position: "absolute", left: 0, right: 0, top: 230, textAlign: "center", fontFamily: wimsFonts.sans, fontWeight: 700, fontSize: 86, letterSpacing: "-0.03em", color: "#FFFFFF", ...blurIn(t, headerAt) }}>
        {header}
      </div>
      <div style={{ position: "absolute", left: 540, top: 470, transform: `scale(${scale})`, transformOrigin: "0 100px" }}>
        {labels.map((l, i) => {
          const show = p01(t, at[i] - 0.08, 0.22, Easing.out(Easing.back(1.8)));
          const x = (i - centre) * GAP - TILE / 2;
          const tx = typed(t, at[i] + 0.05, l);
          return (
            <div key={i} style={{ position: "absolute", left: x, top: 0, width: TILE, display: "flex", flexDirection: "column", alignItems: "center", opacity: Math.min(1, show * 1.3) }}>
              <div style={{ width: TILE, height: TILE, borderRadius: 26, background: "#B5B5B5", display: "flex", alignItems: "center", justifyContent: "center",
                fontFamily: wimsFonts.sans, fontWeight: 700, fontSize: 150, color: "#000", transform: `scale(${0.7 + 0.3 * show})` }}>{i + 1}</div>
              <div style={{ marginTop: 26, fontFamily: wimsFonts.mono, fontSize: labelSize, color: "#FFFFFF", whiteSpace: "pre" }}>
                {tx.done}<span style={{ filter: "blur(3px)", opacity: 0.7 }}>{tx.tail}</span>
              </div>
            </div>
          );
        })}
      </div>
    </Square>
  );
};

// ---------------------------------------------------------------------------------------------------------- doc card
/** grey stage (or an image) with a dark doc card sliding up into the lower half; brand wordmark above */
export const SqDocInsert: React.FC<{ durationSec: number; brand: string; title: string; quote: string; source: string; inAt: number; image?: string }> = ({
  brand, title, quote, source, inAt, image,
}) => {
  const t = useT();
  const up = p01(t, inAt, 0.4);
  return (
    <Square>
      {image ? <Img src={staticFile(image)} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} /> : null}
      <div style={{ position: "absolute", left: 0, right: 0, top: 190, textAlign: "center", fontFamily: wimsFonts.sans, fontWeight: 700, fontSize: 76, letterSpacing: "-0.03em", color: "#FFFFFF", ...blurIn(t, 0) }}>
        {brand}
      </div>
      <div style={{ position: "absolute", left: 70, right: 70, top: 380, transform: `translateY(${(1 - up) * 300}px)`, opacity: up,
        background: "#161B22", borderRadius: 22, padding: "38px 44px", boxShadow: "0 20px 60px rgba(0,0,0,0.4)" }}>
        <div style={{ fontFamily: wimsFonts.sans, fontWeight: 700, fontSize: 40, color: "#FFFFFF" }}>{title}</div>
        <div style={{ marginTop: 10, fontFamily: wimsFonts.sans, fontSize: 24, color: "#8B949E" }}>{source}</div>
        <div style={{ marginTop: 26, paddingLeft: 24, borderLeft: "4px solid #3D444D", fontFamily: wimsFonts.sans, fontSize: 40, lineHeight: 1.35, color: "#C9D1D9" }}>
          {quote}
        </div>
      </div>
    </Square>
  );
};

// ---------------------------------------------------------------------------------------------------------- montage
/** 0.6 s square stock clips, a new one every `every` seconds, under ONE fixed text overlay */
export const SqMontage: React.FC<{ durationSec: number; clips: string[]; every?: number; top: string; bottom: string; textAt: number }> = ({
  clips, every = 0.1, top, bottom, textAt,
}) => {
  const t = useT();
  const { fps } = useVideoConfig();
  const i = Math.floor(t / every) % clips.length;
  return (
    <Square bg="#000" fullBleed>
      {clips.map((c, k) => (
        <div key={c} style={{ position: "absolute", inset: 0, opacity: k === i ? 1 : 0 }}>
          <OffthreadVideo src={staticFile(c)} muted startFrom={Math.round(0.05 * fps)} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
        </div>
      ))}
      <div style={{ position: "absolute", left: 0, right: 0, top: 430, display: "flex", flexDirection: "column", alignItems: "center", textShadow: "0 2px 22px rgba(0,0,0,0.55)" }}>
        <div style={{ fontFamily: wimsFonts.sans, fontWeight: 700, fontSize: 78, letterSpacing: "-0.03em", color: "#FFFFFF", ...blurIn(t, textAt) }}>{top}</div>
        <div style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 96, letterSpacing: "-0.03em", color: "#FFFFFF", lineHeight: 0.95, ...blurIn(t, textAt + 0.1) }}>{bottom}</div>
      </div>
    </Square>
  );
};

// ---------------------------------------------------------------------------------------------------------- tree
/** grey stage: a folder name, then up to three child entries typing on under it (├── / └──) */
export const SqTree: React.FC<{ durationSec: number; root: string; items: string[]; rootAt: number; firstAt: number; secondAt: number; thirdAt: number }> = ({
  root, items, rootAt, firstAt, secondAt, thirdAt,
}) => {
  const t = useT();
  const at = [firstAt, secondAt, thirdAt];
  const pop = p01(t, rootAt, 0.22, Easing.out(Easing.back(2)));
  return (
    <Square>
      <div style={{ position: "absolute", left: 230, top: 250 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 26, opacity: Math.min(1, pop * 1.4), transform: `scale(${0.7 + 0.3 * pop})`, transformOrigin: "0 50%" }}>
          <FolderIcon s={110} />
          <div style={{ fontFamily: wimsFonts.mono, fontSize: 58, color: "#FFFFFF" }}>{root}</div>
        </div>
        {items.map((it, i) => {
          const last = i === items.length - 1;
          const tx = typed(t, at[i], (last ? "└── " : "├── ") + it, 30);
          return (
            <div key={i} style={{ marginTop: 34, marginLeft: 36, fontFamily: wimsFonts.mono, fontSize: 56, color: "#FFFFFF", whiteSpace: "pre", height: 70 }}>
              {tx.done}<span style={{ filter: "blur(3px)", opacity: 0.7 }}>{tx.tail}</span>
            </div>
          );
        })}
      </div>
    </Square>
  );
};

// ====================================================================================================== list designs
// Each list in a reel gets its own design (creator, 2026-12-01: "same motion graphics everywhere looks monotonous").

/** checklist card: rows tick on their words (✓ draws, text types) */
export const SqChecklist: React.FC<{ durationSec: number; title: string; items: string[]; titleAt: number; firstAt: number; secondAt: number; thirdAt: number }> = ({
  title, items, titleAt, firstAt, secondAt, thirdAt,
}) => {
  const t = useT();
  const at = [firstAt, secondAt, thirdAt];
  const card = p01(t, 0, 0.35);
  return (
    <Square>
      <div style={{ position: "absolute", left: 110, right: 110, top: 210, borderRadius: 34, background: "#F4F4F2", padding: "54px 60px", boxShadow: "0 30px 80px rgba(0,0,0,0.35)",
        opacity: 0.45 + 0.55 * card, transform: `translateY(${(1 - card) * 60}px)` }}>
        <div style={{ fontFamily: wimsFonts.mono, fontSize: 34, color: "#8A8A8A", ...blurIn(t, titleAt) }}>{title}</div>
        {items.map((it, i) => {
          const p = p01(t, at[i] - 0.05, 0.3);
          const tick = p01(t, at[i] + 0.05, 0.3, Easing.out(Easing.cubic));
          const tx = typed(t, at[i], it, 30);
          return (
            <div key={i} style={{ display: "flex", alignItems: "center", gap: 34, marginTop: 44, opacity: 0.25 + 0.75 * p }}>
              <div style={{ width: 74, height: 74, borderRadius: 20, background: tick > 0 ? "#111" : "transparent", border: "4px solid #111", display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }}>
                <svg width="46" height="46" viewBox="0 0 24 24"><path d="M4 12.5 L9.5 18 L20 6" fill="none" stroke="#fff" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="30" strokeDashoffset={30 * (1 - tick)} /></svg>
              </div>
              <div style={{ fontFamily: wimsFonts.sans, fontWeight: 700, fontSize: 64, letterSpacing: "-0.02em", color: "#111", whiteSpace: "pre" }}>
                {tx.done}<span style={{ filter: "blur(3px)", opacity: 0.6 }}>{tx.tail}</span>
              </div>
            </div>
          );
        })}
      </div>
    </Square>
  );
};

/** chip wall: pills pop into a flowing wall, the newest one bright, the older ones settle to grey */
export const SqChipWall: React.FC<{
  durationSec: number; header: string; items: string[]; headerAt: number; firstAt: number; secondAt: number; thirdAt: number; fourthAt: number;
  fifthAt: number; sixthAt: number; seventhAt: number; eighthAt: number;
}> = ({ header, items, headerAt, firstAt, secondAt, thirdAt, fourthAt, fifthAt, sixthAt, seventhAt, eighthAt }) => {
  const t = useT();
  const at = [firstAt, secondAt, thirdAt, fourthAt, fifthAt, sixthAt, seventhAt, eighthAt];
  const latest = at.reduce((b, a, i) => (t >= a - 0.05 ? i : b), -1);
  return (
    <Square>
      <div style={{ position: "absolute", left: 0, right: 0, top: 150, textAlign: "center", fontFamily: SERIF, fontStyle: "italic", fontSize: 104, letterSpacing: "-0.03em", color: "#FFFFFF", ...blurIn(t, headerAt) }}>{header}</div>
      <div style={{ position: "absolute", left: 70, right: 70, top: 340, display: "flex", flexWrap: "wrap", justifyContent: "center", gap: "30px 26px" }}>
        {items.map((it, i) => {
          const p = p01(t, at[i] - 0.06, 0.32, Easing.out(Easing.back(1.7)));
          const on = i === latest;
          return (
            <div key={i} style={{ padding: "26px 46px", borderRadius: 999, fontFamily: wimsFonts.sans, fontWeight: 700, fontSize: 56, letterSpacing: "-0.02em",
              background: on ? "#FFFFFF" : "rgba(255,255,255,0.10)", color: on ? "#111" : "rgba(255,255,255,0.85)",
              border: on ? "2px solid #fff" : "2px solid rgba(255,255,255,0.22)",
              opacity: Math.min(1, p * 1.3), transform: `scale(${0.6 + 0.4 * p})` }}>{it}</div>
          );
        })}
      </div>
    </Square>
  );
};

/** "same task, 3 runs": three output cards drop in, each a different shape (inconsistent), each tagged ✕ <word> */
export const SqRuns: React.FC<{ durationSec: number; title: string; words: string[]; titleAt: number; firstAt: number; secondAt: number; thirdAt: number }> = ({
  title, words, titleAt, firstAt, secondAt, thirdAt,
}) => {
  const t = useT();
  const at = [firstAt, secondAt, thirdAt];
  const looks = [
    { rot: -4, bars: [0.9, 0.6, 0.75], head: "#E8E8E8", h: 300 },
    { rot: 3, bars: [0.5, 0.95, 0.4, 0.7], head: "#CFCFCF", h: 360 },
    { rot: -2, bars: [0.7, 0.3], head: "#F2F2F2", h: 250 },
  ];
  const sum = p01(t, thirdAt + 0.25, 0.35);
  return (
    <Square>
      <div style={{ position: "absolute", left: 0, right: 0, top: 860, textAlign: "center", fontFamily: SERIF, fontStyle: "italic", fontSize: 84, letterSpacing: "-0.03em", color: "#fff", opacity: sum, filter: `blur(${(1 - sum) * 10}px)` }}>har baar alag output</div>
      <div style={{ position: "absolute", left: 0, right: 0, top: 120, textAlign: "center", ...blurIn(t, titleAt) }}>
        <div style={{ fontFamily: wimsFonts.sans, fontWeight: 700, fontSize: 78, letterSpacing: "-0.03em", color: "#fff" }}>{title}</div>
        <div style={{ fontFamily: wimsFonts.mono, fontSize: 32, color: "rgba(255,255,255,0.6)", marginTop: 8 }}>same task · run 1 · run 2 · run 3</div>
      </div>
      {looks.map((l, i) => {
        const p = p01(t, at[i] - 0.08, 0.4, Easing.out(Easing.back(1.4)));
        const x = 70 + i * 320;
        return (
          <div key={i} style={{ position: "absolute", left: x, top: 300, width: 300, height: 520, opacity: Math.min(1, p * 1.4), transform: `translateY(${(1 - p) * -120}px)` }}>
            <div style={{ height: l.h, borderRadius: 22, background: "#FAFAFA", padding: 26, transform: `rotate(${l.rot}deg)`, boxShadow: "0 18px 40px rgba(0,0,0,0.3)" }}>
              <div style={{ height: 34, borderRadius: 8, background: l.head }} />
              {l.bars.map((b, j) => <div key={j} style={{ height: 16, width: `${b * 100}%`, borderRadius: 8, background: "#D5D5D5", marginTop: 20 }} />)}
            </div>
            <div style={{ position: "absolute", top: 440, left: 0, right: 0, display: "flex", justifyContent: "center" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 24px", borderRadius: 999, background: "#FFFFFF", border: "2px solid #FFFFFF",
                fontFamily: wimsFonts.sans, fontWeight: 700, fontSize: 34, color: "#000", whiteSpace: "nowrap" }}>✕ {words[i]}</div>
            </div>
          </div>
        );
      })}
    </Square>
  );
};

/** an editor timeline: one lane per item (label left), coloured clips slide in on each word */
export const SqTimeline: React.FC<{ durationSec: number; title: string; lanes: string[]; titleAt: number; firstAt: number; secondAt: number; thirdAt: number; fourthAt: number; fifthAt: number }> = ({
  title, lanes, titleAt, firstAt, secondAt, thirdAt, fourthAt, fifthAt,
}) => {
  const t = useT();
  const at = [firstAt, secondAt, thirdAt, fourthAt, fifthAt];
  const cols = ["#FFFFFF", "#D9D9D9", "#BDBDBD", "#E8E8E8", "#A8A8A8"];
  const clips = [[[0.02, 0.3], [0.38, 0.22], [0.66, 0.3]], [[0.1, 0.35], [0.55, 0.3]], [[0.3, 0.06], [0.62, 0.06], [0.86, 0.06]], [[0.05, 0.04], [0.29, 0.04], [0.47, 0.04], [0.7, 0.04]], [[0.02, 0.2], [0.25, 0.25], [0.53, 0.2], [0.76, 0.2]]];
  const play = interpolate(t, [0, 4], [0.05, 0.95], { extrapolateRight: "clamp" });
  return (
    <Square>
      <div style={{ position: "absolute", left: 0, right: 0, top: 120, textAlign: "center", fontFamily: SERIF, fontStyle: "italic", fontSize: 96, letterSpacing: "-0.03em", color: "#fff", ...blurIn(t, titleAt) }}>{title}</div>
      <div style={{ position: "absolute", left: 60, right: 60, top: 300, borderRadius: 26, background: "#0B0B0B", border: "1.5px solid rgba(255,255,255,0.16)", padding: "34px 30px", boxShadow: "0 30px 70px rgba(0,0,0,0.35)" }}>
        {lanes.map((ln, i) => {
          const p = p01(t, at[i] - 0.06, 0.3);
          return (
            <div key={i} style={{ display: "flex", alignItems: "center", height: 104, borderBottom: i < lanes.length - 1 ? "1px solid #2E2E2E" : "none" }}>
              <div style={{ width: 300, fontFamily: wimsFonts.mono, fontSize: 32, color: p > 0.5 ? "#fff" : "#666", whiteSpace: "nowrap" }}>{ln}</div>
              <div style={{ position: "relative", flex: 1, height: 64 }}>
                {clips[i % clips.length].map(([x, w], j) => {
                  const q = p01(t, at[i] + j * 0.06 - 0.06, 0.3, Easing.out(Easing.cubic));
                  return <div key={j} style={{ position: "absolute", left: `${x * 100}%`, top: 6, height: 52, width: `${w * 100 * q}%`, borderRadius: 10, background: cols[i % cols.length], opacity: q }} />;
                })}
              </div>
            </div>
          );
        })}
        <div style={{ position: "absolute", top: 20, bottom: 20, left: `calc(330px + (100% - 390px) * ${play})`, width: 3, background: "#fff", opacity: 0.85 }} />
      </div>
    </Square>
  );
};

/** wall of real YouTube thumbnails popping in quick succession, a count chip on top */
export const SqThumbWall: React.FC<{ durationSec: number; thumbs: string[]; label: string; inAt: number; step?: number }> = ({ thumbs, label, inAt, step = 0.16 }) => {
  const t = useT();
  return (
    <Square bg="#000" grid>
      <div style={{ position: "absolute", left: 30, top: 150, right: 30, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 22 }}>
        {thumbs.map((th, i) => {
          const p = p01(t, inAt + i * step, 0.3, Easing.out(Easing.back(1.5)));
          return (
            <div key={i} style={{ aspectRatio: "16 / 9", borderRadius: 16, overflow: "hidden", opacity: Math.min(1, p * 1.3), transform: `scale(${0.7 + 0.3 * p})`, boxShadow: "0 12px 30px rgba(0,0,0,0.45)" }}>
              <Img src={staticFile(th)} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
            </div>
          );
        })}
      </div>
      <div style={{ position: "absolute", left: 0, right: 0, top: 46, display: "flex", justifyContent: "center", ...blurIn(t, inAt) }}>
        <div style={{ display: "flex", alignItems: "center", gap: 16, padding: "14px 30px", borderRadius: 999, background: "#FFFFFF", fontFamily: wimsFonts.sans, fontWeight: 700, fontSize: 40, color: "#000" }}>
          <svg width="40" height="28" viewBox="0 0 40 28"><rect width="40" height="28" rx="8" fill="#000" /><path d="M16 8 L26 14 L16 20 Z" fill="#fff" /></svg>
          {label}
        </div>
      </div>
    </Square>
  );
};

// ====================================================================================================== v3 blocks
/** a real photo of a person, slow Ken Burns push, name + role lower-left, an optional second photo cut in at swapAt; tiny licence credit */
export const SqPhotoCard: React.FC<{ durationSec: number; photos: string[]; name: string; role: string; inAt: number; swapAt?: number; credit?: string; logo?: string; logoLabel?: string; focus?: string; bigLogoAt?: number }> = ({
  durationSec, photos, name, role, inAt, swapAt = 99, credit, logo, logoLabel = "", focus = "50% 35%", bigLogoAt = 99,
}) => {
  const t = useT();
  const i = t >= swapAt && photos.length > 1 ? 1 : 0;
  const z = 1.04 + 0.04 * interpolate(t, [0, Math.max(0.3, durationSec)], [0, 1]);
  return (
    <Square bg="#000" push={false} fullBleed>
      <Img src={staticFile(photos[i])} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", objectPosition: focus, transform: `scale(${z})` }} />
      <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 420, background: "linear-gradient(180deg, transparent, rgba(0,0,0,0.85))" }} />
      <div style={{ position: "absolute", left: 64, bottom: 78 }}>
        {logo ? <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 14, ...blurIn(t, inAt + 0.12) }}>
          <Img src={staticFile(logo)} style={{ width: 52, height: 52, transform: `rotate(${interpolate(t, [inAt + 0.1, inAt + 0.55], [-140, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.out(Easing.back(1.6)) })}deg) scale(${1 + 0.06 * Math.sin(t * 9)})` }} />
          <div style={{ fontFamily: wimsFonts.sans, fontWeight: 700, fontSize: 46, color: "#fff", letterSpacing: "-0.03em" }}>{logoLabel}</div>
        </div> : null}
        <div style={{ fontFamily: wimsFonts.sans, fontWeight: 700, fontSize: 76, letterSpacing: "-0.03em", color: "#fff", lineHeight: 1, ...blurIn(t, inAt) }}>{name}</div>
        <div style={{ marginTop: 10, fontFamily: SERIF, fontStyle: "italic", fontSize: 58, color: "rgba(255,255,255,0.8)", letterSpacing: "-0.02em", ...blurIn(t, inAt + 0.08) }}>{role}</div>
      </div>
      {credit ? <div style={{ position: "absolute", right: 22, bottom: 16, fontFamily: wimsFonts.sans, fontSize: 18, color: "rgba(255,255,255,0.55)" }}>{credit}</div> : null}
      {logo && bigLogoAt < 90 ? (() => {
        const q = p01(t, bigLogoAt - 0.05, 0.32, Easing.out(Easing.back(1.8)));
        return (
          <div style={{ position: "absolute", right: 70, top: 70, opacity: Math.min(1, q * 2) }}>
            <Img src={staticFile(logo)} style={{ width: 260, height: 260, filter: "drop-shadow(0 10px 40px rgba(0,0,0,0.55))",
              transform: `scale(${0.3 + 0.7 * q}) rotate(${(1 - q) * -160}deg)` }} />
          </div>
        );
      })() : null}
    </Square>
  );
};

/** quick B-roll: a free stock clip filling the square, slight push, optional one-line label (serif / mono) */
export const SqBRoll: React.FC<{ durationSec: number; src: string; label?: string; role?: "serif" | "mono"; labelAt?: number; startSec?: number; mono?: boolean }> = ({
  durationSec, src, label, role = "serif", labelAt = 0, startSec = 0, mono = false,
}) => {
  const t = useT();
  const { fps } = useVideoConfig();
  const is916 = (useReel().aspect ?? "9:16") === "9:16";
  const z = 1.0 + 0.03 * interpolate(t, [0, Math.max(0.3, durationSec)], [0, 1], { easing: Easing.inOut(Easing.quad) });
  const font = role === "serif" ? { fontFamily: SERIF, fontStyle: "italic" as const, fontSize: 96, letterSpacing: "-0.03em" } : { fontFamily: wimsFonts.mono, fontSize: 52 };
  return (
    <Square bg="#000" push={false} fullBleed>
      <div style={{ position: "absolute", inset: 0, transform: `scale(${z})` }}>
        <OffthreadVideo src={staticFile(src)} muted startFrom={Math.round(startSec * fps)} style={{ width: "100%", height: "100%", objectFit: "cover", filter: mono ? "grayscale(1)" : undefined }} />
      </div>
      {label ? <div style={{ position: "absolute", left: 0, right: 0, bottom: is916 ? 260 : 90, textAlign: "center", color: "#fff", textShadow: "0 2px 24px rgba(0,0,0,0.7)", ...font, ...blurIn(t, labelAt) }}>{label}</div> : null}
    </Square>
  );
};

/** a drawn clip (claude-drawing line art on black) over the grid stage, slow push, mono label typing on (ends crisp) */
export const SqDrawClip: React.FC<{ durationSec: number; src: string; label: string; labelAt: number; sub?: string; subAt?: number }> = ({ durationSec, src, label, labelAt, sub, subAt = 99 }) => {
  const t = useT();
  const z = 1.0 + 0.14 * interpolate(t, [0, Math.max(0.3, durationSec)], [0, 1], { easing: Easing.inOut(Easing.quad) });
  const tx = typed(t, labelAt, label, 28);
  return (
    <Square>
      <div style={{ position: "absolute", inset: 0, transform: `scale(${z})`, mixBlendMode: "screen" }}>
        <OffthreadVideo src={staticFile(src)} muted style={{ width: "100%", height: "100%" }} />
      </div>
      {sub ? <div style={{ position: "absolute", left: 300, top: 850, fontFamily: wimsFonts.mono, fontSize: 34, color: "rgba(255,255,255,0.6)", ...blurIn(t, subAt, 0.25) }}>{sub}</div> : null}
      <div style={{ position: "absolute", left: 0, right: 0, top: 930, textAlign: "center", fontFamily: wimsFonts.mono, fontSize: 64, color: "#FFFFFF", whiteSpace: "pre" }}>
        {tx.done}<span style={{ filter: "blur(3px)", opacity: 0.7 }}>{tx.tail}</span>
      </div>
    </Square>
  );
};

/** kinetic type (bang-motion / animate-skill): lines land one per spoken word on the stage, the stack glides so the newest
 *  sits in the middle, older lines dim. lines: [{ text, at, size?, role?: "sans"|"serif"|"mono" }] (at = shot-local after the loader) */
type KLine = { text: string; at: number; size?: number; role?: "sans" | "serif" | "mono" };
export const SqKinetic: React.FC<{ durationSec: number; lines: KLine[]; bg?: string }> = ({ lines, bg }) => {
  const t = useT();
  const H = lines.map((l) => (l.size ?? 110) * 1.08);
  const centres = H.map((h, i) => H.slice(0, i).reduce((a, b) => a + b, 0) + h / 2);
  let y = centres[0] ?? 0;
  lines.forEach((l, i) => { if (i > 0) y += (centres[i] - centres[i - 1]) * p01(t, l.at - 0.04, 0.3, Easing.out(Easing.cubic)); });
  const latest = lines.reduce((b, l, i) => (t >= l.at - 0.04 ? i : b), 0);
  return (
    <Square bg={bg}>
      <div style={{ position: "absolute", left: 0, right: 0, top: 540 - y }}>
        {lines.map((l, i) => {
          const p = p01(t, l.at - 0.04, 0.26, Easing.bezier(0.23, 1, 0.32, 1));
          const role = l.role ?? "sans";
          const font = role === "serif" ? { fontFamily: SERIF, fontStyle: "italic" as const, fontWeight: 400, letterSpacing: "-0.03em" }
            : role === "mono" ? { fontFamily: wimsFonts.mono, fontWeight: 500, letterSpacing: "0" } : { fontFamily: wimsFonts.sans, fontWeight: 800, letterSpacing: "-0.045em" };
          return (
            <div key={i} style={{ height: H[i], display: "flex", alignItems: "center", justifyContent: "center", whiteSpace: "nowrap", ...font, fontSize: l.size ?? 110, lineHeight: 1,
              color: "#fff", opacity: p * (i === latest ? 1 : 0.38), filter: `blur(${(1 - p) * 10}px)`, transform: `translateY(${(1 - p) * 24}px) scale(${0.95 + 0.05 * p})` }}>{l.text}</div>
          );
        })}
      </div>
    </Square>
  );
};

/** one important word in the CENTRE of the square, in Anton. The letters are a window onto the picture behind them,
 *  shown as a monochrome X-ray / photo negative: a "saturation" layer strips the colour, a "difference" layer inverts it,
 *  so the inside of the letters changes as he moves. Must sit on the "full" layer with no transformed parent. */
export const SqCenterWord: React.FC<{ durationSec: number; text: string; inAt: number; size?: number; sub?: string; caps?: boolean }> = ({ durationSec, text, inAt, size = 210, sub, caps = true }) => {
  const t = useT();
  const is916 = (useReel().aspect ?? "9:16") === "9:16";
  const p = p01(t, inAt, 0.32, Easing.bezier(0.23, 1, 0.32, 1));
  const out = p01(t, durationSec - 0.12, 0.12, Easing.in(Easing.cubic));
  const layer = (blend: React.CSSProperties["mixBlendMode"], key: string) => (
    <div key={key} style={{ position: "absolute", left: 0, top: is916 ? 0 : SQ.top, width: SQ.size, height: is916 ? 1920 : SQ.size, overflow: "hidden", pointerEvents: "none",
      mixBlendMode: blend, opacity: p * (1 - out) }}>
      <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
        transform: `scale(${1.18 - 0.18 * p})`, filter: `blur(${(1 - p) * 8}px)` }}>
        <div style={{ fontFamily: ANTON, fontSize: size, lineHeight: 0.92, letterSpacing: `${0.02 - 0.03 * p}em`, color: "#FFFFFF", textTransform: caps ? "uppercase" : "none", whiteSpace: "nowrap", textAlign: "center" }}>{text}</div>
        {sub ? <div style={{ fontFamily: ANTON, fontSize: size * 0.5, lineHeight: 1, color: "#FFFFFF", textTransform: "uppercase", whiteSpace: "nowrap" }}>{sub}</div> : null}
      </div>
    </div>
  );
  return <>{layer("saturation", "mono")}{layer("difference", "invert")}</>;
};

/** "process automation" as a digital task: an AI agent answers an email on its own — the reply types itself, Send is
 *  pressed, then 'done' chips stack up. Generic mail look (not any product's design). Local timeline from the cut. */
export const SqAgentMail: React.FC<{ durationSec: number; logo: string; label?: string; labelAt?: number }> = ({ logo, label, labelAt = 0 }) => {
  const t = useT();
  const card = p01(t, 0, 0.22, Easing.bezier(0.23, 1, 0.32, 1));
  const reply = "Hi Rahul, attached is your November invoice.";
  const tx = typed(t, 0.22, reply, 70);
  const send = p01(t, 0.88, 0.12);
  const sent = p01(t, 0.95, 0.2, Easing.out(Easing.back(1.6)));
  const chips = ["Email sent", "Invoice created", "Report summarized"];
  return (
    <Square>
      <div style={{ position: "absolute", left: 90, right: 90, top: 120, borderRadius: 26, background: "#FAFAFA", boxShadow: "0 30px 80px rgba(0,0,0,0.35)", overflow: "hidden",
        opacity: card, transform: `translateY(${(1 - card) * 50}px) scale(${0.95 + 0.05 * card})` }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "22px 30px", borderBottom: "1.5px solid #E4E4E4" }}>
          <div style={{ fontFamily: wimsFonts.sans, fontWeight: 700, fontSize: 34, color: "#111" }}>Inbox</div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 18px", borderRadius: 999, background: "#111", color: "#fff", fontFamily: wimsFonts.sans, fontWeight: 700, fontSize: 24 }}>
            <Img src={staticFile(logo)} style={{ width: 26, height: 26, transform: `rotate(${t * 90}deg)` }} /> AI agent running
          </div>
        </div>
        <div style={{ padding: "22px 30px", borderBottom: "1.5px solid #EEE", background: "#F1F1F1" }}>
          <div style={{ fontFamily: wimsFonts.sans, fontWeight: 700, fontSize: 28, color: "#111" }}>Rahul · Client</div>
          <div style={{ fontFamily: wimsFonts.sans, fontSize: 26, color: "#555", marginTop: 4 }}>Can you send the invoice for November?</div>
        </div>
        <div style={{ padding: "24px 30px", minHeight: 150 }}>
          <div style={{ fontFamily: wimsFonts.sans, fontSize: 30, color: "#111", whiteSpace: "pre-wrap" }}>{tx.done}<span style={{ opacity: 0.6 }}>{tx.tail}</span>
            {t < 0.88 ? <span style={{ display: "inline-block", width: 3, height: 32, background: "#111", marginLeft: 2, verticalAlign: "middle", opacity: Math.floor(t * 4) % 2 ? 0.2 : 1 }} /> : null}</div>
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end", padding: "0 30px 26px" }}>
          <div style={{ padding: "14px 40px", borderRadius: 999, background: sent > 0.5 ? "#111" : "#2B2B2B", color: "#fff", fontFamily: wimsFonts.sans, fontWeight: 700, fontSize: 28,
            transform: `scale(${1 - 0.08 * Math.sin(Math.PI * send)})` }}>{sent > 0.5 ? "Sent ✓" : "Send"}</div>
        </div>
      </div>
      <div style={{ position: "absolute", left: 0, right: 0, top: 690, display: "flex", justifyContent: "center", gap: 16 }}>
        {chips.map((c, i) => {
          const q = p01(t, 1.0 + i * 0.16, 0.22, Easing.out(Easing.back(1.7)));
          return <div key={c} style={{ padding: "14px 24px", borderRadius: 999, background: "#FFFFFF", color: "#111", fontFamily: wimsFonts.sans, fontWeight: 700, fontSize: 28,
            opacity: Math.min(1, q * 1.4), transform: `scale(${0.6 + 0.4 * q})`, whiteSpace: "nowrap" }}>✓ {c}</div>;
        })}
      </div>
      {label ? <div style={{ position: "absolute", left: 0, right: 0, bottom: 90, textAlign: "center", fontFamily: SERIF, fontStyle: "italic", fontSize: 92, color: "#fff", letterSpacing: "-0.03em", ...blurIn(t, labelAt) }}>{label}</div> : null}
    </Square>
  );
};

/** "na X chahiye, na Y chahiye": header, then each requirement lands as a big white line and gets struck through
 *  with a ✕ on its word (grey stage). items: [{ text, at }] (at = shot-local after the loader) */
export const SqNoNeed: React.FC<{ durationSec: number; header: string; headerAt: number; items: { text: string; at: number }[] }> = ({ header, headerAt, items }) => {
  const t = useT();
  return (
    <Square>
      <div style={{ position: "absolute", left: 0, right: 0, top: 170, textAlign: "center", fontFamily: SERIF, fontStyle: "italic", fontSize: 104, letterSpacing: "-0.03em", color: "#fff", ...blurIn(t, headerAt) }}>{header}</div>
      {items.map((it, i) => {
        const p = p01(t, it.at - 0.06, 0.28, Easing.bezier(0.23, 1, 0.32, 1));
        const s = p01(t, it.at + 0.28, 0.3, Easing.inOut(Easing.cubic));
        return (
          <div key={i} style={{ position: "absolute", left: 0, right: 0, top: 430 + i * 190, display: "flex", justifyContent: "center", alignItems: "center", gap: 28,
            opacity: p, transform: `translateY(${(1 - p) * 30}px) scale(${0.95 + 0.05 * p})` }}>
            <div style={{ width: 76, height: 76, flex: "none", borderRadius: 999, background: s > 0.5 ? "#fff" : "rgba(255,255,255,0.18)", color: "#4B4B4B", display: "flex", alignItems: "center", justifyContent: "center",
              fontFamily: wimsFonts.sans, fontWeight: 800, fontSize: 44, transform: `scale(${1 + 0.15 * Math.sin(Math.PI * s)})` }}>{s > 0.5 ? "✕" : ""}</div>
            <div style={{ position: "relative", fontFamily: wimsFonts.sans, fontWeight: 800, fontSize: 76, letterSpacing: "-0.035em", color: "#fff", whiteSpace: "nowrap", opacity: 1 - 0.4 * s }}>
              {it.text}
              <div style={{ position: "absolute", left: -8, top: "52%", height: 10, width: `calc(${s * 100}% + ${s * 16}px)`, background: "#fff", borderRadius: 5 }} />
            </div>
          </div>
        );
      })}
    </Square>
  );
};

// ====================================================================================================== ai_jobs blocks
/** two (or more) job bars that shrink on their spoken numbers: a full white bar = today, it drains to (1 − pct) and a
 *  big "−22%" lands beside it. Grey stage, header on top, tiny source line at the bottom. rows: [{ label, pct, at }] */
export const SqDeclineBars: React.FC<{ durationSec: number; header: string; headerAt: number; rows: { label: string; pct: number; at: number }[]; source?: string; footer?: string; footerAt?: number }> = ({
  header, headerAt, rows, source, footer, footerAt = 99,
}) => {
  const t = useT();
  return (
    <Square>
      <div style={{ position: "absolute", left: 0, right: 0, top: 120, textAlign: "center", fontFamily: SERIF, fontStyle: "italic", fontSize: 96, letterSpacing: "-0.03em", color: "#fff", ...blurIn(t, headerAt) }}>{header}</div>
      {rows.map((r, i) => {
        const show = p01(t, Math.min(r.at - 0.5, i === 0 ? 0 : r.at - 0.5), 0.35);
        const drain = p01(t, r.at, 0.9, Easing.out(Easing.cubic));
        const W = 640;
        const left = W * (1 - r.pct * drain);
        const num = p01(t, r.at + 0.05, 0.3, Easing.out(Easing.back(1.8)));
        return (
          <div key={i} style={{ position: "absolute", left: 90, right: 90, top: 330 + i * 250, opacity: show, transform: `translateY(${(1 - show) * 30}px)` }}>
            <div style={{ fontFamily: wimsFonts.sans, fontWeight: 700, fontSize: 52, letterSpacing: "-0.02em", color: "#fff", marginBottom: 18 }}>{r.label}</div>
            <div style={{ display: "flex", alignItems: "center", gap: 34 }}>
              <div style={{ position: "relative", width: W, height: 74, borderRadius: 14, background: "rgba(255,255,255,0.12)", overflow: "hidden" }}>
                <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: left, borderRadius: 14, background: "#FFFFFF" }} />
                {/* the lost part, striped */}
                <div style={{ position: "absolute", left, top: 0, bottom: 0, width: W - left, background: "repeating-linear-gradient(135deg, rgba(255,255,255,0.28) 0 10px, transparent 10px 20px)" }} />
              </div>
              <div style={{ fontFamily: wimsFonts.sans, fontWeight: 800, fontSize: 110, letterSpacing: "-0.05em", color: "#fff", fontVariantNumeric: "tabular-nums",
                opacity: Math.min(1, num * 1.5), transform: `scale(${0.6 + 0.4 * num})`, transformOrigin: "0 50%" }}>−{Math.round(r.pct * 100 * drain)}%</div>
            </div>
          </div>
        );
      })}
      {footer ? <div style={{ position: "absolute", left: 0, right: 0, top: 860, display: "flex", justifyContent: "center", ...blurIn(t, footerAt) }}>
        <div style={{ padding: "14px 34px", borderRadius: 999, background: "#fff", color: "#111", fontFamily: wimsFonts.sans, fontWeight: 800, fontSize: 46, letterSpacing: "-0.02em" }}>{footer}</div>
      </div> : null}
      {source ? <div style={{ position: "absolute", left: 0, right: 0, bottom: 34, textAlign: "center", fontFamily: wimsFonts.mono, fontSize: 24, color: "rgba(255,255,255,0.55)" }}>{source}</div> : null}
    </Square>
  );
};

const Person: React.FC<{ s: number; fill: string }> = ({ s, fill }) => (
  <svg width={s} height={s * 1.9} viewBox="0 0 100 190">
    <circle cx="50" cy="30" r="26" fill={fill} />
    <path d="M10 190 V100 Q10 66 44 66 H56 Q90 66 90 100 V190 Z" fill={fill} />
  </svg>
);
/** "1 in 7": seven people pop in on `crowdAt`; on `oneAt` one of them turns dark, drops back and a ring marks it;
 *  big label lands under them. */
export const SqOneInSeven: React.FC<{ durationSec: number; crowdAt: number; oneAt: number; label: string; labelAt: number; sub?: string; subAt?: number; pick?: number }> = ({
  crowdAt, oneAt, label, labelAt, sub, subAt = 99, pick = 4,
}) => {
  const t = useT();
  const N = 7, S = 104, GAP = 26;
  const x0 = 540 - (N * S + (N - 1) * GAP) / 2;
  const fall = p01(t, oneAt, 0.6, Easing.inOut(Easing.cubic));
  return (
    <Square>
      {Array.from({ length: N }).map((_, i) => {
        const p = p01(t, crowdAt + i * 0.07, 0.3, Easing.out(Easing.back(1.7)));
        const me = i === pick;
        const others = p01(t, oneAt + 0.1, 0.6, Easing.out(Easing.cubic));
        return (
          <div key={i} style={{ position: "absolute", left: x0 + i * (S + GAP), top: 300, opacity: Math.min(1, p * 1.4) * (me ? 1 - 0.55 * fall : 1),
            transform: `translateY(${(1 - p) * 60 + (me ? 70 * fall : -26 * others)}px) scale(${me ? 1 - 0.18 * fall : 1})`, filter: me ? `blur(${fall * 1.5}px)` : undefined }}>
            <Person s={S} fill={me ? (fall > 0.05 ? "#9A9A9A" : "#FFFFFF") : "#FFFFFF"} />
          </div>
        );
      })}
      {(() => {
        const r = p01(t, oneAt + 0.2, 0.45, Easing.out(Easing.cubic));
        const cx = x0 + pick * (S + GAP) + S / 2, cy = 300 + 70 + S;
        const len = 2 * Math.PI * 120;
        return <svg style={{ position: "absolute", left: 0, top: 0 }} width={1080} height={1080}>
          <ellipse cx={cx} cy={cy} rx={92} ry={150} fill="none" stroke="#F5C518" strokeWidth={6} strokeLinecap="round" strokeDasharray={len * 1.1} strokeDashoffset={len * 1.1 * (1 - r)} transform={`rotate(-8 ${cx} ${cy})`} />
        </svg>;
      })()}
      <div style={{ position: "absolute", left: 0, right: 0, top: 760, textAlign: "center", fontFamily: wimsFonts.sans, fontWeight: 800, fontSize: 120, letterSpacing: "-0.05em", color: "#fff", ...blurIn(t, labelAt) }}>{label}</div>
      {sub ? <div style={{ position: "absolute", left: 0, right: 0, top: 900, textAlign: "center", fontFamily: SERIF, fontStyle: "italic", fontSize: 76, letterSpacing: "-0.03em", color: "rgba(255,255,255,0.85)", ...blurIn(t, subAt) }}>{sub}</div> : null}
    </Square>
  );
};

/** comment → auto-DM with a PDF pack. A generic chat card (not any app's design): a reel comment types in, then the
 *  DM thread gets a bubble with a PDF attachment, then 'Delivered ✓' and the file chips. */
export const SqDMPack: React.FC<{ durationSec: number; comment: string; commentAt: number; dmAt: number; doneAt: number; file: string; pdfIcon: string; items: string[]; label?: string; labelAt?: number }> = ({
  comment, commentAt, dmAt, doneAt, file, pdfIcon, items, label, labelAt = 99,
}) => {
  const t = useT();
  const card = p01(t, 0, 0.25, Easing.bezier(0.23, 1, 0.32, 1));
  const tx = typed(t, commentAt, comment, 16);
  const dm = p01(t, dmAt, 0.4, Easing.out(Easing.back(1.4)));
  const done = p01(t, doneAt, 0.25);
  return (
    <Square>
      <div style={{ position: "absolute", left: 90, right: 90, top: 60, bottom: 90, borderRadius: 46, background: "#0E0E0E", border: "2px solid rgba(255,255,255,0.16)", overflow: "hidden",
        boxShadow: "0 30px 80px rgba(0,0,0,0.45)", opacity: card, transform: `translateY(${(1 - card) * 60}px)` }}>
        <div style={{ display: "flex", alignItems: "center", gap: 18, padding: "30px 34px", borderBottom: "1.5px solid #262626" }}>
          <div style={{ width: 76, height: 76, borderRadius: 99, background: "linear-gradient(135deg,#777,#ddd)" }} />
          <div style={{ fontFamily: wimsFonts.sans, fontWeight: 700, fontSize: 46, color: "#fff" }}>Messages</div>
        </div>
        {/* the comment */}
        <div style={{ margin: "34px 34px 0", padding: "20px 26px", borderRadius: 22, background: "#1E1E1E", fontFamily: wimsFonts.sans, fontSize: 36, color: "#bbb" }}>
          <div style={{ fontSize: 32, color: "#888", marginBottom: 10 }}>your comment on the reel</div>
          <span style={{ color: "#fff", fontWeight: 800, fontSize: 64 }}>{tx.done}<span style={{ opacity: 0.6 }}>{tx.tail}</span></span>
          {t < dmAt && t >= commentAt ? <span style={{ display: "inline-block", width: 3, height: 58, background: "#fff", marginLeft: 3, verticalAlign: "middle", opacity: Math.floor(t * 4) % 2 ? 0.2 : 1 }} /> : null}
        </div>
        {/* incoming DM */}
        <div style={{ margin: "34px 34px 0", display: "flex", justifyContent: "flex-start", opacity: Math.min(1, dm * 1.5), transform: `translateY(${(1 - dm) * 40}px) scale(${0.9 + 0.1 * dm})`, transformOrigin: "0 0" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 22, padding: "22px 28px", borderRadius: 26, background: "#FFFFFF", boxShadow: "0 12px 40px rgba(255,255,255,0.12)" }}>
            <Img src={staticFile(pdfIcon)} style={{ width: 96, height: 118 }} />
            <div>
              <div style={{ fontFamily: wimsFonts.sans, fontWeight: 800, fontSize: 52, color: "#111" }}>{file}</div>
              <div style={{ fontFamily: wimsFonts.mono, fontSize: 30, color: "#777", marginTop: 6 }}>PDF · sent automatically</div>
            </div>
          </div>
        </div>
        <div style={{ margin: "14px 40px 0", fontFamily: wimsFonts.sans, fontSize: 32, color: "#8a8a8a", opacity: done }}>Delivered ✓</div>
        <div style={{ margin: "26px 34px 0", display: "flex", flexWrap: "wrap", gap: 12 }}>
          {items.map((it, i) => {
            const q = p01(t, doneAt + 0.08 + i * 0.1, 0.25, Easing.out(Easing.back(1.7)));
            return <div key={it} style={{ padding: "14px 26px", borderRadius: 999, background: "rgba(255,255,255,0.14)", color: "#fff", fontFamily: wimsFonts.sans, fontWeight: 700, fontSize: 38,
              opacity: Math.min(1, q * 1.4), transform: `scale(${0.6 + 0.4 * q})` }}>✓ {it}</div>;
          })}
        </div>
      </div>
      {label ? <div style={{ position: "absolute", left: 0, right: 0, bottom: 40, textAlign: "center", fontFamily: SERIF, fontStyle: "italic", fontSize: 84, color: "#fff", letterSpacing: "-0.03em", ...blurIn(t, labelAt) }}>{label}</div> : null}
    </Square>
  );
};

/** a numbered roadmap of real YouTube videos: thumbnails slide up one per spoken beat along a vertical line, each with a
 *  step number and a short mono label; the newest is bright, older ones dim. steps: [{ thumb, label, at }] */
export const SqRoadmap: React.FC<{ durationSec: number; header: string; headerAt: number; steps: { thumb: string; label: string; at: number }[] }> = ({ header, headerAt, steps }) => {
  const t = useT();
  const latest = steps.reduce((b, s, i) => (t >= s.at - 0.05 ? i : b), 0);
  const ROW = 186;
  const shift = steps.reduce((acc, s, i) => acc + (i > 2 ? p01(t, s.at - 0.1, 0.35, Easing.inOut(Easing.cubic)) * ROW : 0), 0);
  return (
    <Square>
      <div style={{ position: "absolute", left: 0, right: 0, top: 60, textAlign: "center", fontFamily: SERIF, fontStyle: "italic", fontSize: 92, letterSpacing: "-0.03em", color: "#fff", zIndex: 2, ...blurIn(t, headerAt) }}>{header}</div>
      <div style={{ position: "absolute", left: 0, right: 0, top: 230, bottom: 40, overflow: "hidden", maskImage: "linear-gradient(180deg, transparent, #000 8%, #000 92%, transparent)", WebkitMaskImage: "linear-gradient(180deg, transparent, #000 8%, #000 92%, transparent)" }}>
        <div style={{ position: "absolute", left: 0, right: 0, top: 30 - shift }}>
          <div style={{ position: "absolute", left: 160, top: 40, width: 4, height: ROW * (steps.length - 1) * p01(t, steps[0].at, 2.5, Easing.linear) + 1, background: "rgba(255,255,255,0.35)" }} />
          {steps.map((s, i) => {
            const p = p01(t, s.at - 0.08, 0.32, Easing.out(Easing.back(1.5)));
            const on = i === latest;
            return (
              <div key={i} style={{ position: "absolute", left: 120, top: i * ROW, display: "flex", alignItems: "center", gap: 30, opacity: Math.min(1, p * 1.3) * (on ? 1 : 0.55), transform: `translateX(${(1 - p) * 60}px)` }}>
                <div style={{ width: 84, height: 84, borderRadius: 99, background: on ? "#fff" : "#7A7A7A", color: "#111", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: wimsFonts.sans, fontWeight: 800, fontSize: 44 }}>{i + 1}</div>
                <div style={{ width: 280, aspectRatio: "16 / 9", borderRadius: 14, overflow: "hidden", boxShadow: "0 10px 30px rgba(0,0,0,0.4)" }}>
                  <Img src={staticFile(s.thumb)} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                </div>
                <div style={{ fontFamily: wimsFonts.mono, fontSize: 44, color: "#fff", whiteSpace: "nowrap" }}>{s.label}</div>
              </div>
            );
          })}
        </div>
      </div>
    </Square>
  );
};

// ====================================================================================================== screen recording / YouTube / connect blocks
/** a real screen recording (official product demo video) inside a browser window: title bar with the site's domain,
 *  window rises in, slow push; caption on top, small source credit under the window */
export const SqScreenRec: React.FC<{ durationSec: number; src: string; srcSize: [number, number]; url: string; caption?: string; captionAt?: number; startSec?: number; w?: number; credit?: string; view?: [number, number, number, number] }> = ({
  durationSec, src, srcSize, url, caption, captionAt = 0, startSec = 0, w = 1000, credit, view,
}) => {
  const t = useT();
  const { fps } = useVideoConfig();
  const v = view ?? [0, 0, srcSize[0], srcSize[1]];   // source-px region shown in the window (crop into the UI that matters)
  const kv = w / v[2];
  const h = v[3] * kv;
  const BAR = 54;
  const inP = p01(t, 0, 0.45);
  const push = interpolate(t, [0, Math.max(0.3, durationSec)], [1, 1.05]);
  const top = caption ? 600 : 540;
  return (
    <Square>
      {caption ? <div style={{ position: "absolute", left: 0, right: 0, top: 50, textAlign: "center", fontFamily: SERIF, fontStyle: "italic", fontSize: 84, color: "#fff", letterSpacing: "-0.03em", textShadow: "0 2px 18px rgba(0,0,0,0.35)", zIndex: 3, ...blurIn(t, captionAt) }}>{caption}</div> : null}
      <div style={{ position: "absolute", left: 540 - w / 2, top: top - (h + BAR) / 2, width: w, height: h + BAR, borderRadius: 18, overflow: "hidden", background: "#1B1B1B",
        boxShadow: "0 0 0 1.5px rgba(255,255,255,0.2), 0 30px 80px rgba(0,0,0,0.45)", transformOrigin: "50% 60%",
        transform: `scale(${push * (0.94 + 0.06 * inP)}) translateY(${(1 - inP) * 70}px)` }}>
        <div style={{ height: BAR, display: "flex", alignItems: "center", gap: 12, padding: "0 20px", background: "#2A2A2A" }}>
          {["#FF5F57", "#FEBC2E", "#28C840"].map((c) => <div key={c} style={{ width: 16, height: 16, borderRadius: 99, background: c }} />)}
          <div style={{ marginLeft: 26, flex: 1, height: 32, borderRadius: 10, background: "#3A3A3A", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: wimsFonts.sans, fontSize: 22, color: "#CFCFCF" }}>{"\u{1F512}"} {url}</div>
          <div style={{ width: 60 }} />
        </div>
        <div style={{ position: "relative", width: w, height: h, overflow: "hidden" }}>
          <OffthreadVideo src={staticFile(src)} muted startFrom={Math.round(startSec * fps)} style={{ position: "absolute", left: -v[0] * kv, top: -v[1] * kv, width: srcSize[0] * kv, height: srcSize[1] * kv }} />
        </div>
        <Sweep />
      </div>
      {credit ? <div style={{ position: "absolute", right: 64, bottom: 30, fontFamily: wimsFonts.sans, fontSize: 22, color: "rgba(255,255,255,0.6)" }}>{credit}</div> : null}
    </Square>
  );
};

/** a YouTube video reference: the real thumbnail in a player frame (play button pops, red progress line creeps),
 *  title + channel + date under it */
export const SqYouTube: React.FC<{ durationSec: number; thumb: string; title: string; channel: string; date: string; inAt?: number }> = ({ durationSec, thumb, title, channel, date, inAt = 0 }) => {
  const t = useT();
  const inP = p01(t, 0, 0.45);
  const play = p01(t, inAt + 0.1, 0.35, Easing.out(Easing.back(2)));
  const prog = interpolate(t, [0, Math.max(0.3, durationSec)], [0.06, 0.2]);
  const push = interpolate(t, [0, Math.max(0.3, durationSec)], [1, 1.04]);
  return (
    <Square>
      <div style={{ position: "absolute", left: 70, right: 70, top: 120, transform: `scale(${push * (0.94 + 0.06 * inP)}) translateY(${(1 - inP) * 60}px)`, transformOrigin: "50% 40%" }}>
        <div style={{ position: "relative", width: 940, height: 529, borderRadius: 22, overflow: "hidden", boxShadow: "0 30px 80px rgba(0,0,0,0.45)" }}>
          <Img src={staticFile(thumb)} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
          <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 7, background: "rgba(255,255,255,0.35)" }}>
            <div style={{ width: `${prog * 100}%`, height: "100%", background: "#FF0033" }} />
          </div>
          <div style={{ position: "absolute", left: "50%", top: "50%", width: 136, height: 96, marginLeft: -68, marginTop: -48, borderRadius: 26, background: "#FF0033",
            display: "flex", alignItems: "center", justifyContent: "center", opacity: Math.min(1, play * 1.4) * (1 - 0.15 * p01(t, inAt + 0.9, 0.4)), transform: `scale(${0.5 + 0.5 * play})`, boxShadow: "0 8px 30px rgba(0,0,0,0.4)" }}>
            <svg width="44" height="48" viewBox="0 0 44 48"><path d="M4 2 L42 24 L4 46 Z" fill="#fff" /></svg>
          </div>
        </div>
        <div style={{ marginTop: 34, fontFamily: wimsFonts.sans, fontWeight: 700, fontSize: 46, lineHeight: 1.18, letterSpacing: "-0.02em", color: "#fff",
          display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden", ...blurIn(t, inAt + 0.15) }}>{title}</div>
        <div style={{ marginTop: 18, display: "flex", alignItems: "center", gap: 16, fontFamily: wimsFonts.sans, fontSize: 34, color: "rgba(255,255,255,0.72)", ...blurIn(t, inAt + 0.25) }}>
          <svg width="52" height="36" viewBox="0 0 52 36"><rect width="52" height="36" rx="10" fill="#FF0033" /><path d="M21 10 L34 18 L21 26 Z" fill="#fff" /></svg>
          <span style={{ color: "#fff", fontWeight: 700 }}>{channel}</span><span>· YouTube · {date}</span>
        </div>
      </div>
    </Square>
  );
};

/** apps connected to an agent: logos pop in on their words along an arc, then lines draw from each into a centre card */
export const SqConnect: React.FC<{ durationSec: number; centre: string; centreLogo?: string; centreAt: number; connectAt: number; apps: { logo: string; label: string; at: number }[]; footer?: string }> = ({
  centre, centreLogo, centreAt, connectAt, apps, footer,
}) => {
  const t = useT();
  const C = { x: 540, y: 720 };
  const pos = apps.map((_, i) => ({ x: 540 + (i - (apps.length - 1) / 2) * 320, y: 300 }));
  const cIn = p01(t, centreAt, 0.35, Easing.out(Easing.back(1.6)));
  const link = p01(t, connectAt, 0.5, Easing.inOut(Easing.cubic));
  return (
    <Square>
      <svg width={1080} height={1080} style={{ position: "absolute", left: 0, top: 0 }}>
        {pos.map((p, i) => {
          const len = Math.hypot(C.x - p.x, C.y - 70 - (p.y + 110));
          return <line key={i} x1={p.x} y1={p.y + 110} x2={C.x} y2={C.y - 70} stroke="#fff" strokeWidth={5} strokeLinecap="round" strokeDasharray={`${len}`} strokeDashoffset={len * (1 - link)} opacity={0.85} />;
        })}
        {pos.map((p, i) => link > 0.98 ? <circle key={"d" + i} cx={p.x + (C.x - p.x) * ((t * 0.9 + i * 0.3) % 1)} cy={p.y + 110 + (C.y - 70 - p.y - 110) * ((t * 0.9 + i * 0.3) % 1)} r={9} fill="#fff" /> : null)}
      </svg>
      {apps.map((a, i) => {
        const q = p01(t, a.at - 0.06, 0.32, Easing.out(Easing.back(1.8)));
        return (
          <div key={i} style={{ position: "absolute", left: pos[i].x - 110, top: pos[i].y - 110, width: 220, display: "flex", flexDirection: "column", alignItems: "center", opacity: Math.min(1, q * 1.4), transform: `scale(${0.5 + 0.5 * q})` }}>
            <div style={{ width: 170, height: 170, borderRadius: 40, background: "#fff", display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "0 14px 40px rgba(0,0,0,0.35)" }}>
              <Img src={staticFile(a.logo)} style={{ width: 118, height: 118, objectFit: "contain" }} />
            </div>
            <div style={{ marginTop: 16, fontFamily: wimsFonts.mono, fontSize: 36, color: "#fff" }}>{a.label}</div>
          </div>
        );
      })}
      <div style={{ position: "absolute", left: C.x - 330, top: C.y - 70, width: 660, height: 140, borderRadius: 34, background: "#fff", display: "flex", alignItems: "center", justifyContent: "center", gap: 22,
        opacity: Math.min(1, cIn * 1.4), transform: `scale(${0.6 + 0.4 * cIn})`, boxShadow: `0 0 ${60 * link}px rgba(255,255,255,0.45)` }}>
        {centreLogo ? <Img src={staticFile(centreLogo)} style={{ width: 70, height: 70 }} /> : null}
        <div style={{ fontFamily: wimsFonts.sans, fontWeight: 800, fontSize: 54, letterSpacing: "-0.03em", color: "#111" }}>{centre}</div>
      </div>
      {footer ? <div style={{ position: "absolute", left: 0, right: 0, top: 900, textAlign: "center", fontFamily: SERIF, fontStyle: "italic", fontSize: 84, color: "#fff", letterSpacing: "-0.03em", ...blurIn(t, connectAt + 0.1) }}>{footer}</div> : null}
    </Square>
  );
};

// ====================================================================================================== universal 9:16 image + caption blocks
/** Displays any image (full-bleed 9:16 with Ken Burns zoom, or framed card on the grid stage) + optional caption. */
export const SqImage: React.FC<{
  durationSec: number; src: string; mode?: "full" | "card"; fit?: "cover" | "contain"; zoomTo?: number;
  caption?: string; captionAt?: number; credit?: string;
}> = ({ durationSec, src, mode = "full", fit = "cover", zoomTo = 1.06, caption, captionAt = 0, credit }) => {
  const t = useT();
  const is916 = (useReel().aspect ?? "9:16") === "9:16";
  const inP = p01(t, 0, 0.35);
  const z = interpolate(t, [0, Math.max(0.3, durationSec)], [1, zoomTo]);
  if (mode === "card") {
    return (
      <Square>
        <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", padding: 50,
          transform: `scale(${z * (0.94 + 0.06 * inP)}) translateY(${(1 - inP) * 50}px)` }}>
          <div style={{ width: "100%", maxHeight: 920, borderRadius: 20, overflow: "hidden", boxShadow: "0 0 0 1.5px rgba(255,255,255,0.2), 0 30px 80px rgba(0,0,0,0.55)" }}>
            <Img src={staticFile(src)} style={{ width: "100%", height: "100%", objectFit: fit }} />
          </div>
        </div>
        {caption ? <div style={{ position: "absolute", left: 60, right: 60, bottom: 60, textAlign: "center", fontFamily: SERIF, fontStyle: "italic", fontSize: 78, color: "#fff", letterSpacing: "-0.03em", textShadow: "0 2px 20px rgba(0,0,0,0.65)", ...blurIn(t, captionAt) }}>{caption}</div> : null}
        {credit ? <div style={{ position: "absolute", right: 50, bottom: 20, fontFamily: wimsFonts.sans, fontSize: 22, color: "rgba(255,255,255,0.6)" }}>{credit}</div> : null}
      </Square>
    );
  }
  return (
    <Square bg="#000" push={false} fullBleed>
      <div style={{ position: "absolute", inset: 0, transform: `scale(${z})` }}>
        <Img src={staticFile(src)} style={{ width: "100%", height: "100%", objectFit: fit }} />
      </div>
      {caption ? (
        <div style={{ position: "absolute", left: 60, right: 60, bottom: is916 ? 260 : 80, textAlign: "center", fontFamily: wimsFonts.sans, fontWeight: 700, fontSize: 64, lineHeight: 1.15, color: "#fff", textShadow: "0 4px 24px rgba(0,0,0,0.85)", ...blurIn(t, captionAt) }}>
          {caption}
        </div>
      ) : null}
      {credit ? <div style={{ position: "absolute", right: 44, bottom: is916 ? 120 : 24, fontFamily: wimsFonts.sans, fontSize: 22, color: "rgba(255,255,255,0.65)" }}>{credit}</div> : null}
    </Square>
  );
};

/** Clean on-screen caption / subtitle pill or bold text overlay (sits in the lower third of 9:16). */
export const SqCaption: React.FC<{
  durationSec: number; text: string; inAt?: number; highlight?: string; y?: number; styleMode?: "pill" | "clean";
}> = ({ text, inAt = 0, highlight, y, styleMode = "pill" }) => {
  const t = useT();
  const is916 = (useReel().aspect ?? "9:16") === "9:16";
  const posY = y ?? (is916 ? 1520 : 920);
  const p = blurIn(t, inAt, 0.22);
  const words = text.split(" ");
  return (
    <div style={{ position: "absolute", left: 0, top: is916 ? 0 : SQ.top, width: SQ.size, height: is916 ? 1920 : SQ.size, overflow: "hidden", pointerEvents: "none" }}>
      <div style={{ position: "absolute", left: 70, right: 70, top: posY, transform: `translateY(-50%) ${p.transform}`, opacity: p.opacity, filter: p.filter,
        display: "flex", justifyContent: "center" }}>
        <div style={{
          padding: styleMode === "pill" ? "16px 32px" : "4px 12px",
          borderRadius: 20,
          background: styleMode === "pill" ? "rgba(0,0,0,0.72)" : "transparent",
          backdropFilter: styleMode === "pill" ? "blur(8px)" : undefined,
          border: styleMode === "pill" ? "1px solid rgba(255,255,255,0.16)" : undefined,
          fontFamily: wimsFonts.sans, fontWeight: 800, fontSize: 54, lineHeight: 1.2, textAlign: "center",
          color: "#FFFFFF", textShadow: "0 3px 18px rgba(0,0,0,0.75)",
        }}>
          {words.map((w, i) => {
            const isHi = highlight && w.toLowerCase().replace(/[^a-z0-9]/g, "") === highlight.toLowerCase().replace(/[^a-z0-9]/g, "");
            return <span key={i} style={{ color: isHi ? "#FDE047" : "#FFFFFF" }}>{i > 0 ? " " : ""}{w}</span>;
          })}
        </div>
      </div>
    </div>
  );
};
