# Tech Context

## Frontend
React 19.3 + TypeScript 7 + Vite 8.3, `lucide-react`, `qrcode`, lint `oxlint`.
Interface iPad legacy : ES5 pur généré serveur dans `ipadLegacyView.mjs` (zéro bundler, Safari iOS 9.3.5 only).

## Backend
Node.js ESM natif (`node:http`, zéro Express) : `server.mjs` (3582 lignes).
IA : `@google/genai` (gemini-3.1-flash-lite / 3.5-flash-lite, API v1beta pour audio) dans `jarvisBrain.mjs`.
TTS : `msedge-tts` (fr-FR-HenriNeural) + fallback `System.Speech` Windows.
Cast : `castv2-client` dans `castBridge.mjs` (Google Nest "Chambre de Gheda", IP 192.168.0.211).

## Persistance
JSON disque : `data/kortex-store-v3.json`. Secrets locaux gitignorés : `data/kortex-secrets.json` (GEMINI_API_KEY).

## Pourquoi Gemini et pas Ollama local
`jarvisBrain.mjs` utilise l'API audio multimodale de Gemini (`client.interactions.create` avec input audio, function-calling multi-rounds, wake-word gate "OK Google/Jarvis"). Ollama ne supporte pas l'input audio ni ce format d'interaction — remplacer casserait toute la détection vocale et les 13 outils. Gemini reste **0€** via la clé gratuite AI Studio (https://aistudio.google.com/apikey), donc aucun swap nécessaire pour respecter la contrainte 0€.

## Commandes
```
npm install
npm run build   # tsc -b && vite build — OK, 0 erreur
npm run lint     # oxlint — OK, 0 erreur/warning
npm start        # node server.mjs -> http://localhost:5175 (+ /ipad)
npm run dev      # vite dev (frontend seul, port 5174)
```
