# System Patterns

- **Serveur unifié** `server.mjs` : sert l'API REST, le flux SSE (`/api/events`), les fichiers statiques `dist/`, et la vue iPad legacy (`/ipad`) générée côté serveur par `ipadLegacyView.mjs`.
- **Guard plateforme** : tout code Windows-only (`System.Speech`, impression, ADB) est protégé par `process.platform === 'win32'` pour rester compatible Linux Cloud (Render).
- **Guard anti-doublon serveur** : `server.mjs` détecte si le port 5175 est déjà occupé par une instance active et quitte proprement (voir `Watchdog-Kortex.cmd` / `Lancer-Kortex.bat` qui gèrent le cycle de vie).
- **IA function-calling** : `jarvisBrain.mjs` définit 13 tools JSON-schema (`JARVIS_TOOLS`), boucle jusqu'à 3 rounds d'appels d'outils par interaction, historique limité aux 24 derniers messages.
- **Wake-word gate** : sur le flux audio (`thinkFromAudio`), un garde déterministe en code (regex `strictWakeRegex`) bloque toute action si "OK Google/Jarvis" n'est pas détecté dans la ligne `ENTENDU:` — ne jamais retirer ce garde sans risquer des déclenchements intempestifs.
- **Ponts matériels séparés** : `castBridge.mjs` (Google Nest), `adbBridge.mjs` (Samsung, retiré de l'UI), `serverMic.mjs` (micro PC, désactivé par défaut), `ipadLegacyView.mjs` (HUD mural ES5) — ne pas fusionner, chacun a ses propres gardes de plateforme/disponibilité matérielle.
