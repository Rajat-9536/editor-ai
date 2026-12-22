import { createContext, useContext } from "react";

export type FaceSample = { t: number; cx?: number; cy?: number; w?: number; h?: number; face?: boolean };
export type FaceTrack = { samples: FaceSample[] };

/** what a block may need beyond its own props: the camera master, the face track, where its shot starts,
 *  how long it lasts, the stage colour and the camera style (meta.sqStage / meta.sqCam) */
export type ReelCtx = { video: string; face: FaceTrack; offsetSec: number; durSec?: number; stage?: string; grid?: boolean; cam?: string; aspect?: "9:16" | "1:1" };

export const ReelContext = createContext<ReelCtx | null>(null);

export const useReel = () => {
  const c = useContext(ReelContext);
  if (!c) throw new Error("Sq blocks must be rendered inside SquareReel");
  return c;
};
