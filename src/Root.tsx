import { Composition, Folder } from "remotion";
import { SquareReel } from "./SquareReel";
import { REELS } from "./reels";

/** every reel in src/reels/<slug>/ shows up as SQ-<slug> (run tools/register.py after adding one) */
export const RemotionRoot: React.FC = () => (
  <Folder name="Square">
    {Object.entries(REELS).map(([slug, r]) => (
      <Composition key={slug} id={`SQ-${slug.replace(/_/g, "-")}`} component={SquareReel}
        durationInFrames={Math.round(r.plan.meta.durationSec * r.plan.meta.fps)} fps={r.plan.meta.fps} width={1080} height={1920}
        defaultProps={{ plan: r.plan, face: r.face, withAudio: true }} />
    ))}
  </Folder>
);
