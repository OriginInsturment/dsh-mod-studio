@echo off
setlocal
node "%~dp0daemon.mjs"
if errorlevel 1 (
  echo AI Bridge failed to start or stopped unexpectedly. Check the message above.
  pause
  exit /b 1
)
