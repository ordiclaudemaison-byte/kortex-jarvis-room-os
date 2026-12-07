# Active Context

Dernière session : audit + stabilisation de bout en bout (2026-12-07).

## Fait
- `npm install` OK.
- `.env` local créé depuis `.env.example` (GEMINI_API_KEY à renseigner — clé gratuite AI Studio).
- `npm run build` → 0 erreur (`tsc -b && vite build`).
- `npx oxlint` → 0 erreur/warning.
- `node --check` sur les 6 fichiers `.mjs` → syntaxe OK.
- Serveur démarré, répond `200` sur `http://localhost:5175/` (une instance tournait déjà via le watchdog — guard anti-doublon vérifié fonctionnel).
- Audit UI : déjà responsive (media queries présentes dans `App.css`/`index.css`) et respecte `prefers-reduced-motion` — pas de bug ni de feature cassée trouvée, aucune refonte visuelle déclenchée pour éviter un risque non justifié.

## Pas touché (décision volontaire)
- Pas de swap Gemini → Ollama : casserait l'audio/function-calling, Gemini est déjà gratuit (voir techContext.md).
- Pas de déploiement Render/GitHub : action externe visible (push public, création compte) nécessitant l'accord explicite de Gheda.
- Pas de pont Bluetooth radiateur / capture audio Nest : bloqués côté matériel/Google, pas un bug logiciel.

## Mise à jour — unification des 2 copies (même session)
- Découverte : la copie LIVE réelle (relancée par `Watchdog-Kortex.cmd`) tournait depuis l'ancien chemin `C:\Users\CYBERIO\.gemini\antigravity\scratch\jarvis-room-os`, pas depuis cette copie Documents. Elle n'avait pas de `.env` du tout.
- `GEMINI_API_KEY` renseignée dans `.env` de cette copie (Documents) + `.env` ajouté à `.gitignore` (il manquait, faille sécu potentielle au prochain `git push`).
- `server.mjs` ne charge pas `.env` automatiquement (pas de `dotenv`, Node ne le fait pas par défaut) : `Lancer-Kortex.bat` et `Watchdog-Kortex.cmd` mis à jour pour lancer `node --env-file=.env server.mjs` depuis **cette copie Documents** (au lieu de l'ancien chemin scratch).
- Anciens process (ancien watchdog PID 9128, ancien serveur/vite) arrêtés proprement ; nouveau Watchdog relancé depuis Documents, confirmé actif (PID serveur avec `--env-file=.env`), `http://localhost:5175` répond `200`.
- La ligne du Watchdog pour le port 5173 (`aura-fitbit-air`) n'a pas été touchée — projet différent, hors scope.
- Ancien dossier scratch laissé intact (non supprimé, juste plus utilisé par les launchers).

## Prochaine étape suggérée
Tester Jarvis en vrai (micro/vocal ou UI) sur `http://localhost:5175` — la clé Gemini est chargée et prête.
