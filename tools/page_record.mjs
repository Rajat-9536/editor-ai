// usage: node page_record.mjs <spec.json> <outDir>
// Records a REAL page as a smooth, deterministic screen recording (30 fps, frame-by-frame in installed
// Chrome): eased scrolls between "holds", so every hold is still and its phrase rects are exact.
// Writes <outDir>/<name>.mp4 and <outDir>/<name>_timeline.json (hold times + phrase rects in video px).
//
// spec: { name, url, viewport: {width, height, deviceScaleFactor}, dark?: true, fps?: 30, cursor?: [x, y] | true,
//         steps: [ { hold: sec, phrases?: [..] }  |  { scrollTo: "phrase" | yPx, offset?: px, dur?: sec }
//                | { moveTo: "phrase" | [x, y], dur?: sec, phrases?: [..] }
//                | { click: true, hold?: sec, real?: bool, settle?: ms, freeze?: bool, phrases?: [..] } ] }
//                | { waitFor: "phrase", timeout?: ms, settle?: ms, freeze?: true }   (no frames; waits, then freezes)
// freeze (spec-level, on a real click, or after waitFor): stops the page's timers/animations so carousels and marquees hold still.
// cursor: draws a macOS-style pointer (starting at [x, y] viewport px) so the take reads as a real screen recording.
// moveTo glides it (eased) onto a phrase centre while the page stays still; click plays a press + ripple there.
// moveTo/click frames are still pages, so their phrase rects are recorded like a hold's.
import puppeteer from "puppeteer-core";
import fs from "fs";
import { spawn } from "child_process";

const [specPath, out] = process.argv.slice(2);
const spec = JSON.parse(fs.readFileSync(specPath, "utf8"));
const fps = spec.fps ?? 30;
const vp = spec.viewport ?? { width: 1280, height: 840, deviceScaleFactor: 2 };
const k = vp.deviceScaleFactor ?? 1;
fs.mkdirSync(out, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: "new",
  args: ["--hide-scrollbars"],
  // optional: a dedicated, already-logged-in Chrome profile (never the user's main profile)
  ...(spec.userDataDir ? { userDataDir: spec.userDataDir.replace(/^~/, process.env.HOME) } : {}),
});
const page = await browser.newPage();
await page.setViewport(vp);
if (spec.dark !== false) await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "dark" }]);
await page.goto(spec.url, { waitUntil: spec.waitUntil ?? "networkidle2", timeout: 90000 }); // spec.waitUntil: "domcontentloaded" for ad-heavy news pages that never go idle
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await sleep(3000);
// hide cookie banners / large fixed overlays, and make scrolling instant (we drive it per frame)
await page.evaluate(() => {
  document.documentElement.style.scrollBehavior = "auto";
  for (const el of document.querySelectorAll("body *")) {
    const s = getComputedStyle(el);
    if (s.position === "fixed" || s.position === "sticky") {
      const r = el.getBoundingClientRect();
      if (r.height > 40 && r.top > window.innerHeight * 0.5) el.style.display = "none";
    }
  }
});
// optional clean-up for news pages: ads, consent banners, anything matching spec.hide
if (spec.hide?.length || spec.hideIframes) {
  await page.evaluate((sels, iframes) => {
    if (iframes) for (const f of document.querySelectorAll("iframe")) f.style.visibility = "hidden";
    for (const sel of sels ?? []) for (const el of document.querySelectorAll(sel)) el.style.display = "none";
    for (const el of document.querySelectorAll("body *")) {
      const s = getComputedStyle(el);
      if (s.position === "fixed" || s.position === "sticky") {
        const t = (el.textContent || "").toLowerCase();
        if (/cookie|consent|privacy|accept/.test(t) && t.length < 1500) el.style.display = "none";
      }
    }
  }, spec.hide, spec.hideIframes);
}
// optional redaction (spec.redact: words): blur every occurrence in text, plus images whose alt/src mention it.
// Done with a transparent fill + soft glow so line layout and phrase rects stay exactly the same.
if (spec.redact?.length) {
  await page.evaluate((words) => {
    const re = new RegExp(`(${words.join("|")})`, "i"); // no "g": .test() must not carry lastIndex between nodes
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const nodes = [];
    let n;
    while ((n = walker.nextNode())) if (re.test(n.textContent)) nodes.push(n);
    for (const node of nodes) {
      const color = getComputedStyle(node.parentElement).color;
      const frag = document.createDocumentFragment();
      for (const part of node.textContent.split(re)) {
        if (!part) continue;
        if (new RegExp(`^(${words.join("|")})$`, "i").test(part)) {
          const span = document.createElement("span");
          span.textContent = part;
          // solid frosted smudge: no letter shapes survive, line layout unchanged
          span.style.color = "transparent";
          span.style.textShadow = "none";
          span.style.background = color.replace("rgb(", "rgba(").replace(")", ", 0.5)");
          span.style.borderRadius = "6px";
          span.style.filter = "blur(7px)";
          span.style.boxShadow = `0 0 14px 4px ${color.replace("rgb(", "rgba(").replace(")", ", 0.35)")}`;
          frag.appendChild(span);
        } else frag.appendChild(document.createTextNode(part));
      }
      node.parentNode.replaceChild(frag, node);
    }
    for (const img of document.querySelectorAll("img"))
      if (re.test((img.alt || "") + " " + (img.src || ""))) img.style.filter = "blur(18px)";
  }, spec.redact);
}
// warm lazy images
const H = await page.evaluate(() => document.documentElement.scrollHeight);
for (let y = 0; y < H; y += vp.height * 0.7) {
  await page.evaluate((yy) => window.scrollTo(0, yy), y);
  await sleep(200);
}
await page.evaluate(() => window.scrollTo(0, 0));
await sleep(1500);
// spec.killFloating: popups that only appear after scrolling (newsletter boxes, "upgrade" bars,
// floating video players). Hides every fixed/sticky box except a thin top header, now and later.
if (spec.killFloating) {
  await page.evaluate(() => {
    const kill = () => {
      for (const el of document.querySelectorAll("body *")) {
        const s = getComputedStyle(el);
        if (s.position !== "fixed" && s.position !== "sticky") continue;
        const r = el.getBoundingClientRect();
        if (r.top <= 2 && r.height < 120 && r.width > window.innerWidth * 0.8) continue;
        el.style.setProperty("display", "none", "important");
      }
    };
    kill();
    let pending = false;
    new MutationObserver(() => { if (pending) return; pending = true; setTimeout(() => { pending = false; kill(); }, 250); })
      .observe(document.body, { childList: true, subtree: true });
  });
}

// page-y of a phrase (first visible match), tight rect via Range
// inView: only matches fully inside the current viewport (holds); otherwise first match on the page
const findRects = (phrases, inView = false) =>
  page.evaluate((phrases, inView) => {
    const ok = (r) => r.width > 0 && r.height > 0 && (!inView || (r.top >= 0 && r.bottom <= innerHeight));
    // the document plus every open shadow root (sites that mount their marketing UI in a shadow DOM)
    const roots = [document.body];
    for (let i = 0; i < roots.length; i++)
      for (const e of roots[i].querySelectorAll("*")) if (e.shadowRoot) roots.push(e.shadowRoot);
    const res = {};
    for (const p of phrases) {
      const want = p.toLowerCase();
      let best = null;
      // an element whose whole text IS the phrase (a chip, tile, button) beats the phrase inside a sentence
      for (const root of roots) {
        for (const e of root.querySelectorAll("*")) {
          if ((e.textContent || "").replace(/\s+/g, " ").trim().toLowerCase() !== want) continue;
          const r = e.getBoundingClientRect();
          if (ok(r)) {
            best = r;
            break;
          }
        }
        if (best) break;
      }
      for (const root of roots) {
        if (best) break;
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let n;
        while ((n = walker.nextNode()) && !best) {
          const t = n.textContent;
          const i = t.toLowerCase().indexOf(want);
          if (i < 0) continue;
          const range = document.createRange();
          range.setStart(n, i);
          range.setEnd(n, i + p.length);
          const r = range.getBoundingClientRect();
          if (ok(r)) best = r;
        }
        if (best) break;
      }
      if (!best) {
        // phrase spans several nodes: deepest element whose text contains it
        let el = null;
        for (const root of roots)
          for (const e of root.querySelectorAll("*")) {
            if ((e.textContent || "").replace(/\s+/g, " ").toLowerCase().includes(want)) {
              const r = e.getBoundingClientRect();
              if (ok(r)) el = e;
            }
          }
        if (el) best = el.getBoundingClientRect();
      }
      if (best) res[p] = { x: best.left, y: best.top + scrollY, w: best.width, h: best.height };
    }
    return res;
  }, phrases, inView);

const maxY = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
const ff = spawn("ffmpeg", ["-v", "error", "-y", "-f", "image2pipe", "-framerate", String(fps), "-c:v", "mjpeg", "-i", "-",
  "-c:v", "libx264", "-crf", "14", "-preset", "slow", "-pix_fmt", "yuv420p", "-r", String(fps), `${out}/${spec.name}.mp4`], { stdio: ["pipe", "inherit", "inherit"] });
// freeze: stop the page's own clock (JS timers, rAF loops, CSS/Web animations) so auto-advancing carousels,
// marquees and typewriter headlines hold still and phrase rects stay exact. spec.freeze applies it before the
// first frame; a real click's `freeze: true` applies it once that click has set the state you want.
const freeze = () =>
  page.evaluate(() => {
    const last = setTimeout(() => {}, 0);
    for (let i = 0; i <= last; i++) {
      clearTimeout(i);
      clearInterval(i);
    }
    const raf = requestAnimationFrame(() => {});
    for (let i = 0; i <= raf; i++) cancelAnimationFrame(i);
    for (const a of document.getAnimations()) a.pause();
  });
if (spec.freeze) await freeze();
// optional pointer, drawn in-page (fixed position, never part of phrase search)
let cur = spec.cursor ? (Array.isArray(spec.cursor) ? [...spec.cursor] : [vp.width * 0.62, vp.height * 0.7]) : null;
let press = 0; // 0..1 click animation phase
if (cur) {
  await page.evaluate(() => {
    const c = document.createElement("div");
    c.id = "__wims_cursor";
    c.style.cssText = "position:fixed;left:0;top:0;width:26px;height:34px;z-index:2147483647;pointer-events:none;will-change:transform;";
    c.innerHTML =
      '<div id="__wims_ripple" style="position:absolute;left:-22px;top:-22px;width:44px;height:44px;border-radius:50%;background:rgba(56,189,248,0.35);opacity:0"></div>' +
      '<svg width="26" height="34" viewBox="0 0 26 34" style="position:absolute;left:-3px;top:-2px;filter:drop-shadow(0 2px 3px rgba(0,0,0,0.35))"><path d="M3 2 L3 26 L9 20.5 L13.2 30.5 L17.4 28.7 L13.3 19 L21.5 19 Z" fill="#111" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></svg>';
    document.body.appendChild(c);
  });
}
const shoot = async (y) => {
  await page.evaluate((yy) => window.scrollTo(0, yy), y);
  if (cur)
    await page.evaluate(
      (x, yy, pr) => {
        const c = document.getElementById("__wims_cursor");
        c.style.transform = `translate(${x}px, ${yy}px) scale(${1 - 0.14 * Math.sin(Math.PI * Math.min(1, pr * 2.5))})`;
        const r = document.getElementById("__wims_ripple");
        r.style.opacity = pr > 0 ? String(0.9 * (1 - pr)) : "0";
        r.style.transform = `scale(${0.4 + 1.4 * pr})`;
      },
      cur[0], cur[1], press,
    );
  const buf = await page.screenshot({ type: "jpeg", quality: 92 });
  if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once("drain", r));
};
const easeInOut = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

let y = 0;
let frame = 0;
const timeline = [];
// still steps (hold / moveTo / click): page does not move, so phrase rects are exact for the whole step
const stillRects = async (list) => {
  await page.evaluate((yy) => window.scrollTo(0, yy), y);
  const rects = list?.length ? await findRects(list, true) : {};
  const phrases = {};
  for (const [p, r] of Object.entries(rects)) phrases[p] = [r.x * k, (r.y - y) * k, r.w * k, r.h * k].map(Math.round);
  return phrases;
};
const pushStill = (kind, n, phrases) =>
  timeline.push({ kind, start: +(frame / fps).toFixed(3), end: +((frame + n) / fps).toFixed(3), scrollY: Math.round(y), phrases, ...(cur ? { cursor: cur.map((v) => Math.round(v * k)) } : {}) });
for (const step of spec.steps) {
  if (step.waitFor !== undefined) {
    // no frames: poll until the phrase is visible (an auto-cycling panel reaching the wanted slide), then freeze
    const t0 = Date.now();
    await page.evaluate((yy) => window.scrollTo(0, yy), y);
    while (!(await findRects([step.waitFor], true))[step.waitFor]) {
      if (Date.now() - t0 > (step.timeout ?? 30000)) throw new Error(`waitFor timed out: ${step.waitFor}`);
      await sleep(150);
    }
    await sleep(step.settle ?? 900);
    if (step.freeze !== false) await freeze();
  } else if (step.hold !== undefined && step.click === undefined) {
    const n = Math.round(step.hold * fps);
    pushStill("hold", n, await stillRects(step.phrases));
    for (let i = 0; i < n; i++, frame++) await shoot(y);
  } else if (step.type !== undefined) {
    // types text into `into` (css selector; default: the focused element) at `cps` chars/s, filming every keystroke
    if (step.into) await page.click(step.into);
    const per = Math.max(1, Math.round(fps / (step.cps ?? 14)));
    const chars = [...step.type];
    pushStill("type", chars.length * per, await stillRects(step.phrases));
    for (const ch of chars) {
      await page.keyboard.type(ch);
      for (let i = 0; i < per; i++, frame++) await shoot(y);
    }
  } else if (step.moveTo !== undefined) {
    if (!cur) throw new Error("moveTo needs spec.cursor");
    let to = step.moveTo;
    if (typeof to === "string") {
      await page.evaluate((yy) => window.scrollTo(0, yy), y);
      const r = (await findRects([to], true))[to];
      if (!r) throw new Error(`moveTo phrase not in view: ${to}`);
      to = [r.x + r.w / 2, r.y - y + r.h / 2];
    }
    const n = Math.round((step.dur ?? 0.7) * fps);
    const from = [...cur];
    const phrases = await stillRects(step.phrases);
    pushStill("move", n, phrases);
    for (let i = 1; i <= n; i++, frame++) {
      const e = easeInOut(i / n);
      // slight arc, like a hand moving a mouse
      cur = [from[0] + (to[0] - from[0]) * e, from[1] + (to[1] - from[1]) * e - Math.sin(Math.PI * e) * Math.min(40, Math.abs(to[0] - from[0]) * 0.08)];
      await shoot(y);
    }
    cur = [...to];
  } else if (step.click !== undefined) {
    if (!cur) throw new Error("click needs spec.cursor");
    const n = Math.max(Math.round(0.45 * fps), Math.round((step.hold ?? 0.45) * fps));
    // real: true also clicks the page there (tabs, toggles); phrase rects are read after the page reacts
    if (step.real) {
      await page.mouse.click(cur[0], cur[1]);
      await sleep(step.settle ?? 600);
      if (step.freeze) await freeze();
    }
    pushStill("click", n, await stillRects(step.phrases));
    const nc = Math.round(0.45 * fps);
    for (let i = 0; i < n; i++, frame++) {
      press = i < nc ? (i + 1) / nc : 0;
      await shoot(y);
    }
    press = 0;
  } else {
    let target = typeof step.scrollTo === "number" ? step.scrollTo : null;
    if (target === null) {
      const r = (await findRects([step.scrollTo]))[step.scrollTo];
      if (!r) throw new Error(`phrase not found: ${step.scrollTo}`);
      target = r.y - (step.offset ?? 60);
    }
    target = Math.max(0, Math.min(maxY, target));
    const n = Math.round((step.dur ?? 1.2) * fps);
    const y0 = y;
    for (let i = 1; i <= n; i++, frame++) await shoot(y0 + (target - y0) * easeInOut(i / n));
    y = target;
  }
}
ff.stdin.end();
await new Promise((r) => ff.on("close", r));
fs.writeFileSync(`${out}/${spec.name}_timeline.json`, JSON.stringify({ url: spec.url, sourceSize: [vp.width * k, vp.height * k], fps, duration: frame / fps, holds: timeline }, null, 1));
console.log(spec.name, "frames", frame, "holds", timeline.length);
await browser.close();
