@echo off
title KORTEX - Serveur Chambre & Studio 48h
cd /d "C:\Users\CYBERIO\Documents\kortex-jarvis-room-os\kortex-jarvis-room-os"
start "Kortex Backend 24/7" cmd /k "node --env-file=.env server.mjs"
start "Kortex Interface Web" cmd /k "npx.cmd vite --host 0.0.0.0 --port 5174"
echo Kortex est lance sur http://localhost:5174
