# Progress

## Fonctionne (vérifié 2026-12-07)
- Build frontend (Vite+TS), lint (oxlint), syntaxe backend (6 fichiers .mjs).
- Serveur unifié `server.mjs` démarre et sert `dist/` + `/ipad` sur port 5175.
- Toute la stack listée dans HANDOVER.md §5 (Studio SaaS, assistant Gemini, Cast, iPad mural, pont Aura) — non re-testée fonctionnellement (nécessite clé Gemini + matériel réel), mais code intact et sans erreur statique.

## Reste à faire (depuis HANDOVER.md §6, non traité — hors scope logiciel pur)
1. Déploiement Render Free : créer repo GitHub, push, connecter Render Blueprint, ping UptimeRobot.
2. Micro vocal / Nest sans PC : limite matérielle Google, nécessite pont IFTTT/Home Assistant externe.
3. Radiateur Bluetooth Xiaomi : nécessite relais externe (Home Assistant/ESP32), PC sans carte Bluetooth.
4. SaaS commercial dédié (AvisPilote/DevisVoix/PostFlow) : à développer dans un repo séparé avec Supabase Auth + Stripe.

## Non modifié ce passage
Aucun fichier de code applicatif modifié — seulement `.env` (créé) et `memory-bank/` (créé). Le projet était déjà stable.
