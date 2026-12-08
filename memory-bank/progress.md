# Progress

## Fonctionne (vérifié 2026-12-08)
- Build frontend (Vite+TS), lint (oxlint), syntaxe backend (6 fichiers .mjs) : 0 erreur.
- Serveur unifié `server.mjs` démarre via le Watchdog officiel (Documents), port 5175.
- Smart Home Google (OAuth + EXECUTE + relais cloud Render→local) : validé de bout en bout.
- Micro PC détecté et actif en continu (`running:true`, device DualSense Edge headset mic).
- Voix locale PC (`speakOnPcSpeakers`) et bip de réveil (`playWakeBeep`) : workers PowerShell lancés sans erreur, fichier `wake_beep.wav` généré.

## Reste à faire (depuis HANDOVER.md §6, non traité — hors scope logiciel pur)
1. Déploiement Render Free : déjà fait entre-temps (kortex-jarvis-studio.onrender.com répond 200) — à reconfirmer si besoin.
2. Radiateur Bluetooth Xiaomi : nécessite relais externe (Home Assistant/ESP32), PC sans carte Bluetooth.
3. SaaS commercial dédié (AvisPilote/DevisVoix/PostFlow) : à développer dans un repo séparé avec Supabase Auth + Stripe.

## Fonctionne (vérifié 2026-12-08, après push)
- Commit `c59fb7d` pushé sur GitHub `main`, déploiement Render auto-déclenché et confirmé live (`/api/jarvis/transcribe` et `/` répondent).
- Raccourci fantôme scratch supprimé du dossier Démarrage, seul le bon Watchdog reste.

## Non vérifié (nécessite test audio réel, pas possible en session headless)
- Latence réelle bout-en-bout "dire Jarvis" → réponse audible (estimée ~1,3-2s d'après les timeouts configurés, non mesurée au micro réel).
- Qualité/volume du bip et de la voix SAPI sur les haut-parleurs physiques.
- Enchaînement réel de la fenêtre de conversation continue (8s) avec plusieurs phrases à la suite.
