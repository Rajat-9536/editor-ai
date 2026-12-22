import { loadFont as loadInter } from "@remotion/google-fonts/Inter";
import { loadFont as loadMono } from "@remotion/google-fonts/JetBrainsMono";

/** the two text families used by the blocks (serif + Anton are loaded inside SqBlocks.tsx) */
export const wimsFonts = {
  sans: loadInter("normal", { weights: ["500", "600", "700", "800"], subsets: ["latin"] }).fontFamily,
  mono: loadMono("normal", { weights: ["500", "600"], subsets: ["latin"] }).fontFamily,
};
