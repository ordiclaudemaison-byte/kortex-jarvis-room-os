@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "C:\Users\CYBERIO\Documents\kortex-jarvis-room-os\kortex-jarvis-room-os\tools\Start-JarvisHotspot.ps1" >nul 2>&1
:loop
netstat -ano | findstr ":5175 " | findstr "LISTENING" >nul
if errorlevel 1 (
  start /b "" cmd /c "cd /d C:\Users\CYBERIO\Documents\kortex-jarvis-room-os\kortex-jarvis-room-os && node --env-file=.env server.mjs"
)
netstat -ano | findstr ":5174 " | findstr "LISTENING" >nul
if errorlevel 1 (
  start /b "" cmd /c "cd /d C:\Users\CYBERIO\Documents\kortex-jarvis-room-os\kortex-jarvis-room-os && npx.cmd vite --host 0.0.0.0 --port 5174"
)
netstat -ano | findstr ":5173 " | findstr "LISTENING" >nul
if errorlevel 1 (
  start /b "" cmd /c "cd /d C:\Users\CYBERIO\.gemini\antigravity\scratch\aura-fitbit-air && npx.cmd vite --host 0.0.0.0 --port 5173"
)
timeout /t 8 /nobreak >nul
goto loop
