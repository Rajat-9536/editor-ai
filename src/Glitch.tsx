import type React from "react";
import { AbsoluteFill, Easing, interpolate, useCurrentFrame, useVideoConfig } from "remotion";

/** glitch cut: a few frames of horizontal tearing + scanlines as the shot comes in (seeded by frame → deterministic) */
export const Glitch: React.FC<{ dur?: number; children: React.ReactNode }> = ({ dur = 0.22, children }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  const g = 1 - interpolate(t, [0, dur], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.in(Easing.cubic) });
  const id = `sq-glitch-${frame}`;
  const on = g > 0.01;
  return (
    <AbsoluteFill>
      {on ? (
        <svg width={0} height={0} style={{ position: "absolute" }}>
          <filter id={id} x="0" y="0" width="100%" height="100%">
            <feTurbulence type="fractalNoise" baseFrequency={`0.0001 ${0.03 + (frame % 5) * 0.012}`} numOctaves={1} seed={frame % 97} result="n" />
            <feDisplacementMap in="SourceGraphic" in2="n" scale={140 * g} xChannelSelector="R" yChannelSelector="G" />
          </filter>
        </svg>
      ) : null}
      <AbsoluteFill style={on ? { filter: `url(#${id}) contrast(${1 + 0.6 * g}) grayscale(${0.7 * g})`, transform: `translateX(${((frame * 37) % 7 - 3) * 6 * g}px)` } : undefined}>
        {children}
      </AbsoluteFill>
      {on ? <AbsoluteFill style={{ pointerEvents: "none", opacity: 0.5 * g, background: "repeating-linear-gradient(0deg, rgba(255,255,255,0.10) 0px, rgba(255,255,255,0.10) 2px, transparent 2px, transparent 6px)", mixBlendMode: "screen" }} /> : null}
    </AbsoluteFill>
  );
};
