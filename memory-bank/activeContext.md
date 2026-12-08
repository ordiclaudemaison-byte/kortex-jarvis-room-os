# Active Context

Dernière session : micro PC désactivé définitivement, voix directe iPad via Render, verrou d'accès (2026-12-08 soir).

## Fait (session la plus récente)
- **Micro PC coupé pour de bon** : `serverMic.mjs::detectMicrophone()` retourne à nouveau toujours `null` (plus de sonde ffmpeg DirectShow). `roomMic.start()` retiré du boot de `server.mjs`. Les endpoints `/api/jarvis/mic` et `triggerRemoteListen` restent présents mais sont des no-op sûrs (toute tentative de démarrage échoue proprement, `running:false` confirmé).
- **Bip + voix locale PC retirés** : `castBridge.mjs` nettoyé (`ensureBeepWorker`, `playWakeBeep`, `ensureLocalSpeakWorker`, `speakOnPcSpeakers`, génération `wake_beep.wav` et branche `'beep'` dans `writeProceduralWav` — tout supprimé, plus aucune trace). `onAudioCaptured`/`onCommandDetected` dans `server.mjs` revenus à la logique Nest-only d'origine (plus de double voix).
- **Voix directe iPad/téléphone via Render, sans PC** : nouvel endpoint `/api/jarvis/transcribe` (STT seul via Gemini `gemini-3.5-flash-lite`, pas de function-calling). `src/App.tsx::toggleVoiceMic` réécrit : utilise désormais en priorité `getUserMedia` + `MediaRecorder` du navigateur (fonctionne sur Safari iPad, contrairement à `webkitSpeechRecognition` qui n'existe pas sur Safari) → clic pour parler (max 12s), re-clic pour envoyer → transcription → `executeAssistantOrder` (pipeline texte existant, répond via `speechSynthesis` du navigateur = haut-parleurs de l'appareil, déjà zéro dépendance PC). Ancienne route PRIMARY (`controlServerRoomMic` → micro PC) supprimée.
- **Important — distinction à ne pas oublier** : `ipadLegacyView.mjs` (route `/ipad`) sert le **vieil iPad mini 1 / iOS 9.3.5** (Safari de 2016, **aucune API microphone possible**, ni `getUserMedia` ni `SpeechRecognition` — limite matérielle/logicielle définitive, pas un bug). Le nouveau micro direct ne fonctionne que sur la **route principale `/` (React, `StandbyIpadView.tsx` inclus)**, donc sur un appareil moderne (iPad récent, téléphone, PC). Les deux fichiers cités par Gheda ne sont PAS interchangeables.
- `data/Kortex-Jarvis-iPad.mobileconfig` et `tools/configure_ipad.py` : URL `http://192.168.137.1:5175/ipad` → `https://kortex-jarvis-studio.onrender.com/ipad`. `DATA_DIR` du script corrigé (pointait encore vers l'ancien scratch) → copie Documents.
- **Verrou d'accès ajouté** : l'app Render n'avait AUCUNE protection (vérifié — tout était public). Nouveau `KORTEX_SITE_TOKEN` (env var) : si défini, toute page/API (sauf OAuth Google, webhook Smart Home, triggers Shortcuts/NFC, et fichiers audio Cast — qui doivent rester publics pour fonctionner) exige un cookie posé via `?key=...` une fois. **Non activé en local** (volontaire, pour ne pas gêner l'usage sur le réseau de la chambre) — à définir uniquement dans Render (Dashboard > Environment > `KORTEX_SITE_TOKEN`), `render.yaml` et `.env.example` déjà préparés (`sync:false`).
- `npm run build` 0 erreur, `oxlint` 0 warning, `node --check` OK sur les 6 `.mjs`, Watchdog local redémarré et confirmé actif, micro confirmé `running:false`.

## Pas touché (décision volontaire)
- Pas de `git push` — modifications locales uniquement, en attente d'accord explicite.
- Smart Home/Render laissé intact comme secours vocal (Nest), inchangé.
- `ipadLegacyView.mjs` non modifié en profondeur : affichage seul, aucune tentative d'y ajouter un micro (impossible techniquement).

## Prochaine étape suggérée
1. Décider si `git push` maintenant (nécessaire pour que Render serve la version avec le micro iPad direct).
2. Si push accepté : définir `KORTEX_SITE_TOKEN` dans le dashboard Render avant/juste après, sinon l'app reste publique.
3. Tester sur l'iPad : ouvrir `https://kortex-jarvis-studio.onrender.com/` (PAS `/ipad` pour la voix) dans Safari, autoriser le micro, cliquer "Ordre Direct" ou "Dis Jarvis", parler, re-cliquer.
