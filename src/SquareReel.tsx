import type React from "react";
import { AbsoluteFill, Audio, Sequence, staticFile, useVideoConfig } from "remotion";
import * as Sq from "./SqBlocks";
import { Glitch } from "./Glitch";
import { ReelContext, type FaceTrack } from "./context";
import { localizeProps } from "./timing";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const BLOCKS: Record<string, React.FC<any>> = Sq as any;

export type Overlay = { component: string; layer?: string; start: number; end: number; props?: Record<string, unknown>; transitionIn?: { type: string; dur?: number } };
export type Plan = {
  meta: { slug: string; fps: number; durationSec: number; video: string; voice?: string; sqStage?: string; sqCam?: string; sqGrid?: boolean; aspect?: "9:16" | "1:1" };
  segments: { id: string; start: number; end: number; overlays: Overlay[] }[];
};

/** one reel = a list of shots; every shot's overlays play as Sequences. Overlay[0] of a shot is its main block
 *  (SqFace or a page/graphic); later ones (SqKeyword, SqCenterWord) sit on top. Audio here is only for preview:
 *  the final render is muted and the mixer lays the SFX over the untouched camera audio. */
export const SquareReel: React.FC<{ plan: Plan; face: FaceTrack; withAudio?: boolean }> = ({ plan, face, withAudio = true }) => {
  const { fps } = useVideoConfig();
  const m = plan.meta;
  const overlays = plan.segments.flatMap((s) => s.overlays.map((o) => ({ ...o, seg: s.id })));
  return (
    <AbsoluteFill style={{ backgroundColor: "#000" }}>
      {overlays.map((o, i) => {
        const Comp = BLOCKS[o.component];
        if (!Comp) throw new Error(`unknown block "${o.component}" in shot ${o.seg}`);
        const from = Math.round(o.start * fps);
        const dur = Math.max(1, Math.round((o.end - o.start) * fps));
        const props = { durationSec: o.end - o.start, ...localizeProps(o.props, o.start) };
        const body = <Comp {...props} />;
        return (
          <Sequence key={i} from={from} durationInFrames={dur} name={`${o.seg} · ${o.component}`}>
            <ReelContext.Provider value={{ video: m.video, face, offsetSec: from / fps, durSec: dur / fps, stage: m.sqStage, grid: m.sqGrid, cam: m.sqCam, aspect: m.aspect ?? "9:16" }}>
              {o.transitionIn?.type === "glitch" ? <Glitch dur={o.transitionIn.dur}>{body}</Glitch> : body}
            </ReelContext.Provider>
          </Sequence>
        );
      })}
      {withAudio && m.voice ? <Audio src={staticFile(m.voice)} /> : null}
    </AbsoluteFill>
  );
};
