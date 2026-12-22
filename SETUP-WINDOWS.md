# Running this kit on Windows

The kit's README assumes a Mac. It works on Windows, but **run it inside WSL2 (Ubuntu)**,
not PowerShell and not Git Bash. Two reasons:

1. `tools/prepare.sh` and `tools/capture.sh` are **zsh** scripts and use zsh-only path
   expansions (`${1:A}`, `${0:A:h:h}`). Bash errors on them
   (`syntax error in expression (error token is ":h")`) and silently fails to turn a
   relative video path into an absolute one.
2. `whisper-cli` has no reliable prebuilt Windows x64 binary on recent whisper.cpp
   releases; in WSL it is a three-command build.

Two Mac-only features fall back automatically, no action needed:

| Mac-only | What happens on Windows/WSL |
|---|---|
| `tools/hdr_to_sdr.swift` (Apple HDR tone-mapper) | `prepare.sh` uses ffmpeg `zscale` + `tonemap=hable` instead |
| `tools/face_track.swift` (Apple Vision face track) | `prepare.sh` writes a fixed face centre (`cx 0.5, cy 0.42`) — fine for a framed selfie, so keep your face centred while filming |

---

## 1. Install WSL2 + Ubuntu (once)

In PowerShell as Administrator:

```powershell
wsl --install -d Ubuntu
```

Reboot if it asks, then open **Ubuntu** from the Start menu and set your username/password.

## 2. Install the tools inside Ubuntu

```bash
sudo apt update
sudo apt install -y zsh ffmpeg python3-pip python3-numpy cmake build-essential git curl unzip

# Node.js 20+
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs

# Google Chrome (used to render the comp and to capture real pages)
curl -fsSL -o /tmp/chrome.deb https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb
sudo apt install -y /tmp/chrome.deb

# whisper.cpp -> whisper-cli
cd ~
git clone https://github.com/ggml-org/whisper.cpp
cd whisper.cpp
cmake -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build -j --config Release
sudo cp build/bin/whisper-cli /usr/local/bin/

# the speech model (1.6 GB, once)
mkdir -p ~/.cache/whisper
curl -L -o ~/.cache/whisper/ggml-large-v3-turbo.bin \
  https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo.bin

# optional: only to read YouTube titles/dates
sudo apt install -y yt-dlp
```

Check: `node -v`, `ffmpeg -version`, `whisper-cli -h`, `google-chrome --version` should all answer.

## 3. Copy the kit into the WSL filesystem

Do **not** run `npm install` on `/mnt/e/...`. `node_modules` is ~570 MB across ~24,000
files, and Windows-drive access from WSL is slow enough that the install crawls (the same
thing over Claude's file bridge managed about 12 files a second — half an hour and still
unfinished). Inside WSL's own filesystem it takes about 7 seconds.

```bash
cp -r /mnt/e/pdf-skill/square_fastcut_kit ~/square_fastcut_kit
cd ~/square_fastcut_kit
npm install
npx tsc -p .            # must print nothing
echo 'export CHROME=/usr/bin/google-chrome' >> ~/.bashrc
source ~/.bashrc
```

Keep `E:\pdf-skill\square_fastcut_kit` as your master copy; the WSL copy is the working one.

## 4. Make a reel

```bash
cd ~/square_fastcut_kit
claude
```

Then say:

> Edit "/mnt/c/Users/Refpay Media/Downloads/VID_20261209_211311_437_bsl2553758699075603659.mp4" as a square explainer fast cut reel. Slug: reel1. The speech is Hinglish.

The quotes matter — your Downloads path has a space in it. Claude then follows
`.claude/skills/square-explainer-fastcut/SKILL.md`: prepare → beat table → page captures →
plan → stills check → render → checks. The finished file is `out/reel1_final.mp4`.

Copy it back to Windows when it's done:

```bash
cp out/reel1_final.mp4 /mnt/e/pdf-skill/
```

---

## What's already verified in this copy

- All 46 kit files unpacked from the PDF's embedded zip (not retyped from the printed listing).
- `npx tsc -p .` is clean, both with no reels registered and with one registered.
- `examples/build_example.py` runs and produces a valid plan: 11 shots, 42 sound cues,
  face 30 %, a cut every 1.46 s — matching the pace the skill specifies.
- `tools/register.py` generates `src/reels/index.ts` correctly.
- All 17 `public/sfx/*.wav` are present, so `tools/make_sfx.py` does not need to run.

## One change from upstream

`tools/page_record.mjs` hardcoded the macOS Chrome path. It now reads `$CHROME` first:

```js
executablePath: process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
```

`render.sh`, `stills.mjs` and `repair_frames.py` already honoured `$CHROME`.

## Headroom

Rendering needs about **20 GB free disk** while it runs (every Remotion bundle copies all of
`public/`), and 5–15 minutes for a 60 s reel. `render.sh` and `stills.mjs` clean up their own
bundles; if a run dies, delete any leftover `remotion-webpack-bundle-*` in `/tmp`.
