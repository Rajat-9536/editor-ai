# Native Windows PowerShell renderer (no WSL / bash required).
# Usage: powershell -ExecutionPolicy Bypass -File tools\render_win.ps1 <slug> <raw_video>
param(
    [Parameter(Mandatory=$true)][string]$Slug,
    [Parameter(Mandatory=$true)][string]$RawVideo
)

$ErrorActionPreference = "Stop"
$Kit = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
Set-Location $Kit

$Py = if (Test-Path ".venv\Scripts\python.exe") { ".venv\Scripts\python.exe" } else { "python" }
$Chrome = if ($env:CHROME) { $env:CHROME } else { "C:\Program Files\Google\Chrome\Application\chrome.exe" }
$Id = "SQ-" + ($Slug -replace "_", "-")

$PlanJson = Get-Content "src\reels\$Slug\editPlan.json" -Raw | ConvertFrom-Json
$Fps = [double]$PlanJson.meta.fps
$Dur = [double]$PlanJson.meta.durationSec
$Last = [math]::Round($Dur * $Fps) - 1

$W = [double](& ffprobe -v error -select_streams v:0 -show_entries stream=width -of csv=p=0 "public\reels\$Slug\master.mp4").Trim()
$Scale = [string]($W / 1080.0)

New-Item -ItemType Directory -Force -Path "out", "work\$Slug" | Out-Null
& $Py tools\register.py

$PartsFile = "out\.$Slug`_parts.txt"
"" | Set-Content $PartsFile

for ($a = 0; $a -le $Last; $a += 1800) {
    $b = [math]::Min($a + 1799, $Last)
    $partOut = "out\.$Slug`_$a.mp4"
    $ok = $false
    for ($try = 1; $try -le 2; $try++) {
        & npx.cmd remotion render $Id $partOut "--frames=$a-$b" --muted "--scale=$Scale" --jpeg-quality=100 "--browser-executable=$Chrome" --gl=angle --codec=h264 --crf=10 --pixel-format=yuv420p --concurrency=3 --timeout=60000 *> "work\$Slug\render_$a.log"
        if ($LASTEXITCODE -eq 0) { $ok = $true; break }
    }
    if (-not $ok) { throw "Render failed at frame $a (see work\$Slug\render_$a.log)" }
    Add-Content $PartsFile "file '.$Slug`_$a.mp4'"
    Write-Host "Rendered frames $a-$b"
}

& ffmpeg -v error -y -f concat -safe 0 -i $PartsFile -c copy "out\.$Slug`_raw.mp4"
& $Py tools\sfx_mix.py $Slug "out\.$Slug`_raw.mp4" $RawVideo "work\$Slug\sfx.json" "out\.$Slug`_sfx.mp4"
& npx.cmd remotion bundle "--out-dir=work\$Slug\bundle" *> "work\$Slug\bundle.log"
& $Py tools\repair_frames.py $Id "work\$Slug\bundle" "out\.$Slug`_raw.mp4" "out\.$Slug`_sfx.mp4" "out\${Slug}_final.mp4" ""

Remove-Item -Recurse -Force -ErrorAction SilentlyContinue "work\$Slug\bundle"
Remove-Item -Force -ErrorAction SilentlyContinue "out\.$Slug`_[0-9]*.mp4"
Write-Host "DONE -> out\${Slug}_final.mp4"
