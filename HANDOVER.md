# HANDOVER — Kortex (Room OS + Studio Micro-SaaS 48h)

Ce document permet de reprendre le projet **immédiatement** en local dans **VS Code + Claude** sans perte de contexte.

---

## 1. Objectif du projet & Fonctionnalités prévues

**Kortex** est une plateforme personnelle hybride composée de deux piliers :

1. **Studio Micro-SaaS 48h (Venture Studio)** :
   - Radar automatique d'opportunités business & micro-SaaS (scoring sur 100, pricing, niche, signaux web).
   - Forge d'idées IA : transforme une idée brute en dossier complet 48h + Master Prompt.
   - Auto-scaffolding en 1 clic (`POST /api/ideas/scaffold`) : génère un dossier projet prêt à coder sur disque (`MASTER-PROMPT.md`, `BRIEF-48H.md`, `SCRIPTS-TIKTOK.md`, `landing-page.html`).
   - Suivi fondateur MRR (objectif mensuel en €, clients payants par projet).
   - Top 3 idées déjà prêtes à lancer à 0 € : **AvisPilote** (49 €/mois), **DevisVoix BTP** (49 €/mois), **PostFlow FR** (29 €/mois — dossier déjà généré dans `scratch/saas-postflow-fr`).

2. **Console Chambre Connectée + Écran Mural iPad + Assistant IA** :
   - Console web moderne (style matériel matte Braun / Teenage Engineering) synchronisée en temps réel via **SSE** entre PC, iPad mural et téléphone.
   - Interface dédiée **iPad mini 1 / iOS 9.3.5** (`/ipad`, 100 % ES5 pur sans dépendance, thème HUD Iron Man J.A.R.V.I.S. avec mode Ultra-Éco Batterie).
   - Assistant IA autonome Gemini (`jarvisBrain.mjs`) avec 13 outils réels (contrôle PC Windows, Google Nest Cast `Chambre de Gheda`, panneau porte, minuteurs Deep Work & Sleep, météo Open-Meteo 6h, musique YouTube/Spotify/Radio, imprimante Windows `EPSON L386 Series`, Studio SaaS, notes chambre).
   - Pont **Aura Coach** relié à l'application en ligne : `https://aura-coach-gamma.vercel.app/`.
   - Passerelle Webhook universelle `/api/ok-google?cmd=...` pour déclencher des actions depuis des routines Google Home / IFTTT / raccourcis téléphone / tags NFC.

---

## 2. Stack technique exacte

### Frontend
- **React 19.3** + **TypeScript 7** + **Vite 8.3**
- **Icônes** : `lucide-react`
- **QR Codes** : `qrcode`
- **Linting** : `oxlint` (`npm run lint` — 0 erreur, 0 warning)
- **Interface iPad Legacy** : HTML/CSS/Canvas ES5 pur généré côté serveur dans `ipadLegacyView.mjs` (zéro bundler requis, compatible Safari iOS 9.3.5)

### Backend
- **Node.js (ESM, `type: "module"`, zéro Express — `node:http` natif)** : `server.mjs`
- **IA & Multimodal** : `@google/genai` (`^3.6.1`) via `client.interactions.create` (`gemini-3.1-flash-lite` + `gemini-3.5-flash-lite`, API `v1beta` pour l'audio)
- **Voix neuronale TTS** : `msedge-tts` (`fr-FR-HenriNeural` en MP3 24kHz) + fallback local Windows `System.Speech` (désactivé proprement sur Linux Cloud)
- **Google Home / Nest Cast** : `castv2-client` (`castBridge.mjs`)

### Base de données / Persistance
- **Stockage JSON local sur disque** : `data/kortex-store-v3.json` (état complet : idées SaaS, MRR, notes, routines, logs, appareils, paramètres d'affichage)
- **Secrets locaux (gitignored)** : `data/kortex-secrets.json` (clé `GEMINI_API_KEY` + préférence `speakOnGoogleHome`)
- **Cloud / Déploiement prêt** : `render.yaml` (`plan: free`, `buildCommand: npm install && npm run build`, `startCommand: node server.mjs`) et `Dockerfile`

---

## 3. Installation & Lancement en local

### Prérequis
- **Node.js 20+** (testé avec Node v24.16)
- Une clé API **Google Gemini** (gratuite sur AI Studio)

### Commandes exactes

```bash
# 1. Aller dans le dossier du projet
cd C:\Users\CYBERIO\.gemini\antigravity\scratch\jarvis-room-os

# 2. Installer les dépendances
npm install

# 3. Configurer les variables d'environnement
copy .env.example .env
# Puis renseigner GEMINI_API_KEY dans .env (ou via l'UI dans Réglages Jarvis)

# 4. Lancer en mode développement (2 terminaux)
# Terminal 1 — Backend API + SSE + /ipad (port 5175)
node server.mjs

# Terminal 2 — Frontend Vite avec Hot Reload (port 5174)
npm run dev
```

### Mode Production unifié (1 seul serveur, identique à Render Cloud)
```bash
npm run build
npm start
# Ouvre http://localhost:5175/ (console) et http://localhost:5175/ipad (HUD iPad)
```

### Qualité & Vérification
```bash
npm run lint     # oxlint (0 warning, 0 error)
npm run build    # tsc -b && vite build
node --check server.mjs jarvisBrain.mjs castBridge.mjs serverMic.mjs ipadLegacyView.mjs
```

---

## 4. Variables d'environnement (`.env.example`)

| Variable | Obligatoire | Défaut | Description |
| :--- | :---: | :---: | :--- |
| `GEMINI_API_KEY` | Oui (pour l'IA) | *(vide)* | Clé API Google Gemini. Peut aussi être enregistrée via l'interface web (stockée dans `data/kortex-secrets.json`). |
| `PORT` | Non | `5175` | Port d'écoute du serveur Node unifié (`server.mjs`). Injecté automatiquement par Render/Railway. |
| `NODE_ENV` | Non | `development` | `production` en déploiement Cloud. |

---

## 5. Ce qui fonctionne déjà à 100 %

- **Backend unifié `server.mjs`** : API REST complète, flux temps réel SSE (`/api/events`), service des fichiers statiques `dist/` en production, 100 % compatible Linux Cloud (gardes `process.platform === 'win32'` sur le worker TTS Windows).
- **Studio Micro-SaaS 48h** : liste des 18+ idées scorées, radar de veille, forge d'idées, suivi MRR fondateur, et génération automatique de dossiers projets sur disque (`/api/ideas/scaffold`).
- **Assistant IA Gemini (`jarvisBrain.mjs`)** : fonctionnement autonome avec 13 outils réels + chemin rapide 45 ms pour les commandes directes (`ouvre le SaaS`, `reviens à Jarvis`, `ouvre le PC`, `stop`, etc.) + passerelle webhook `GET/POST /api/ok-google?cmd=...`.
- **Google Nest Cast (`castBridge.mjs`)** : détection `Chambre de Gheda` (`192.168.0.211`), sélection correcte du sous-réseau LAN (`192.168.0.42`, ignorant le hotspot iPad `192.168.137.1`), voix neuronale française `fr-FR-HenriNeural` MP3, session Cast maintenue à chaud (~200 ms), radio live et bruit brun/pluie.
- **Écran mural iPad mini 1 (`/ipad`)** : interface ES5 plein écran (Web Clip configuré par USB), 4 onglets (`JARVIS`, `CHAMBRE`, `SAAS`, `ÉCRAN`), mode Ultra-Éco Batterie, luminosité synchronisée (actuellement 100 %).
- **Pont Aura Coach** : toutes les cartes, raccourcis et QR codes pointent vers `https://aura-coach-gamma.vercel.app/` (l'ancien bloc Samsung ADB a été retiré de l'interface).
- **Qualité & Git** : 0 erreur `oxlint`, 0 erreur `tsc`/`vite build`, zéro placeholder dans le code, dépôt Git propre initialisé (`main`) avec `.gitignore` protégeant `data/kortex-secrets.json` et les outils locaux.

---

## 6. Ce qui est incomplet, limité ou bloqué actuellement

1. **Déploiement Cloud Render Free (en attente de push GitHub)** :
   - Le dépôt Git local et `render.yaml` (`plan: free`) sont prêts, mais aucun compte GitHub/Render CLI n'était connecté sur la machine.
   - **Action requise** : créer un dépôt GitHub vide, faire `git remote add origin <URL> && git push -u origin main`, connecter sur `render.com` (Blueprint) + ajouter un ping gratuit UptimeRobot toutes les 5 min pour éviter la mise en veille Render Free.
   - **Note stockage Cloud** : sur Render Free, le système de fichiers est éphémère (les changements dans `data/kortex-store-v3.json` sont réinitialisés à chaque redéploiement). Pour une persistance durable en production SaaS, migrer le store JSON vers **Supabase (PostgreSQL gratuit)** ou **Neon / Upstash Redis**.

2. **Micro vocal & Google Nest sans PC** :
   - Le micro PC (`serverMic.mjs`, manette PS5 DualSense Edge) a été **volontairement désactivé au démarrage** car l'objectif est que Kortex fonctionne indépendamment du PC.
   - Google verrouille matériellement le micro interne du Google Nest sur ses serveurs cloud : il est techniquement impossible de récupérer le flux audio brut du Nest pour une IA libre. Pour déclencher des commandes fixes via « OK Google » PC éteint, il faut passer par un pont **IFTTT / Home Assistant** appelant `https://<ton-url-render>/api/ok-google?cmd=...`.

3. **Radiateur Bluetooth Xiaomi** :
   - Le PC fixe n'a pas de carte Bluetooth intégrée. La route `/api/heater/config` et l'outil `control_heater` sont prêts en mode webhook / Home Assistant, mais nécessitent un relais externe (Home Assistant, ESP32 ou smartphone dédié) pour piloter le radiateur physiquement.

4. **Lancement commercial d'un Micro-SaaS dédié** :
   - Kortex est la console/studio ; le prochain vrai SaaS commercial (ex. **AvisPilote**, **DevisVoix BTP** ou **PostFlow FR**) devra être développé dans son propre dépôt séparé avec authentification (Supabase Auth) et paiements (**Stripe**).

---

## 7. Arborescence principale

```text
jarvis-room-os/
├── HANDOVER.md                 # Ce guide complet de reprise
├── .env.example                # Modèle des variables d'environnement
├── package.json                # Scripts npm (dev, build, start, lint)
├── render.yaml                 # Config déploiement gratuit 1-clic Render
├── Dockerfile                  # Conteneurisation production
├── server.mjs                  # Backend unifié HTTP + SSE + API + dist/
├── jarvisBrain.mjs             # Cerveau IA autonome Gemini + 13 outils
├── castBridge.mjs              # Pont Google Nest Cast + voix HenriNeural MP3
├── ipadLegacyView.mjs          # HUD mural ES5 plein écran pour iPad iOS 9.3.5
├── serverMic.mjs               # Moteur micro Windows (désactivé par défaut)
├── adbBridge.mjs               # Pont ADB optionnel (retiré de l'UI)
├── data/
│   ├── kortex-store-v3.json    # État & idées SaaS persistés localement
│   └── cast-audio/             # Ambiances WAV (brown_focus, night_rain)
└── src/
    ├── App.tsx                 # Console principale Kortex
    ├── types.ts                # Types TypeScript partagés
    ├── index.css               # Design system matte hardware
    └── components/
        ├── BusinessRadarPanel.tsx
        ├── RoomHubPanel.tsx
        ├── EcosystemMeshView.tsx
        ├── StandbyIpadView.tsx
        ├── AutomationsAndLogsView.tsx
        └── ModalDialog.tsx
```
