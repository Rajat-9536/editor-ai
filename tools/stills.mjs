// Check stills: render many frames of one reel from a single bundle.
//   node tools/stills.mjs SQ-<slug> <outDir> <scale 0.4> <sec,sec,...>
import { bundle } from "@remotion/bundler";
import { selectComposition, renderStill, openBrowser } from "@remotion/renderer";
import path from "path";
import fs from "fs";

const [, , id, outDir, scaleArg, secsArg] = process.argv;
const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
fs.mkdirSync(outDir, { recursive: true });
const serveUrl = await bundle({ entryPoint: path.resolve("src/index.ts") });
const browser = await openBrowser("chrome", { browserExecutable: CHROME, chromiumOptions: { gl: "angle" } });
const composition = await selectComposition({ serveUrl, id, puppeteerInstance: browser });
for (const s of secsArg.split(",").map(Number)) {
  const frame = Math.min(composition.durationInFrames - 1, Math.round(s * composition.fps));
  const output = path.join(outDir, `f_${s.toFixed(2).padStart(6, "0")}.jpg`);
  try {
    await renderStill({ composition, serveUrl, frame, output, scale: Number(scaleArg), imageFormat: "jpeg", jpegQuality: 82, puppeteerInstance: browser });
    process.stdout.write(".");
  } catch (e) { console.log(`\nFAIL ${s}s: ${String(e.message).split("\n")[0]}`); }
}
await browser.close({ silent: true });
fs.rmSync(serveUrl, { recursive: true, force: true }); // the bundle copies all of public/: delete it
console.log("\ndone →", outDir);
