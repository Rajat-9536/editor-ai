@echo off
REM Local video prep + Whisper transcription (Windows)
REM Usage: tools\prep.bat "C:\path\to\video.mp4" reel_name [hi|en|auto]
setlocal
cd /d "%~dp0\.."
if "%~1"=="" (
  echo Usage: tools\prep.bat ^<video_path^> ^<slug^> [hi^|en^|auto]
  exit /b 1
)
if "%~2"=="" (
  echo Usage: tools\prep.bat ^<video_path^> ^<slug^> [hi^|en^|auto]
  exit /b 1
)
set LANG=%~3
if "%LANG%"=="" set LANG=hi
.venv\Scripts\python.exe tools\local_prep.py "%~1" "%~2" "%LANG%"
