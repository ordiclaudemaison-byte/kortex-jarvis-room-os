import { GoogleGenAI } from '@google/genai';

const JARVIS_TOOLS = [
  {
    type: 'function',
    name: 'pc_command',
    description:
      'Exécute une action universelle sur le PC Windows de la chambre : ouvrir un site connu (Twitch, YouTube, recherche YouTube, Google, Netflix, ChatGPT, Spotify Web) ou une URL https précise, lancer une appli Windows courante (Discord, Spotify, VS Code, Chrome, Steam, Calculatrice, Explorateur de fichiers), ou un contrôle rapide (volume, pause/lecture média, verrouiller). Fonctionne même depuis le téléphone/iPad via Render (relayé vers le PC) ; signale clairement si le PC semble hors ligne.',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['open_site', 'open_app', 'vol_up', 'vol_down', 'vol_mute', 'media_play_pause', 'lock_pc'],
        },
        site: {
          type: 'string',
          enum: ['twitch', 'youtube', 'youtube_search', 'google', 'netflix', 'chatgpt', 'spotify_web', 'custom_url'],
          description: 'Site à ouvrir (uniquement si action=open_site).',
        },
        query: {
          type: 'string',
          description: 'Terme de recherche (site=youtube_search) ou URL complète https:// (site=custom_url).',
        },
        app: {
          type: 'string',
          enum: ['discord', 'spotify', 'vscode', 'chrome', 'steam', 'calculator', 'explorer'],
          description: 'Application à lancer (uniquement si action=open_app).',
        },
      },
      required: ['action'],
    },
  },
  {
    type: 'function',
    name: 'control_pc',
    description:
      'Contrôle le PC Windows de la chambre : lecture/pause média, piste suivante/précédente, couper le son, régler le volume exact (0-100), éteindre l’écran, verrouiller Windows ou ouvrir YouTube, Spotify ou Aura Fitbit Air.',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: [
            'media_play_pause',
            'media_next',
            'media_prev',
            'vol_up',
            'vol_down',
            'vol_mute',
            'set_volume',
            'screen_off',
            'wake_screen',
            'lock_pc',
            'open_youtube',
            'open_spotify',
            'open_aura',
          ],
        },
        volumePct: {
          type: 'integer',
          description: 'Volume Windows exact entre 0 et 100 (uniquement si action = set_volume).',
        },
      },
      required: ['action'],
    },
  },
  {
    type: 'function',
    name: 'control_google_home',
    description:
      'Contrôle l’enceinte Google Home de la chambre (« Chambre de Gheda ») : volume, annonce vocale, bruit brun focus, pluie douce, radio en direct (fip, fip_electro, fip_jazz, franceinfo), réveil progressif, briefing complet ou stop.',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['volume', 'speak', 'ambient', 'radio', 'briefing', 'progressive_wakeup', 'stop'],
        },
        volumePct: { type: 'integer', description: 'Volume 0 à 100 (pour action=volume).' },
        text: { type: 'string', description: 'Phrase à dire sur Google Home (pour action=speak).' },
        kind: { type: 'string', enum: ['brown_focus', 'night_rain'], description: 'Ambiance sonore (pour action=ambient).' },
        station: { type: 'string', enum: ['fip', 'fip_electro', 'fip_jazz', 'franceinfo'], description: 'Radio live (pour action=radio).' },
      },
      required: ['action'],
    },
  },
  {
    type: 'function',
    name: 'set_door_panel',
    description:
      'Change immédiatement le texte affiché sur l’ancien iPad collé devant la porte de la chambre.',
    parameters: {
      type: 'object',
      properties: {
        preset: { type: 'string', enum: ['open', 'deep_work', 'recording', 'sleeping', 'custom'] },
        headline: { type: 'string', description: 'Titre principal en majuscules sur la porte.' },
        subline: { type: 'string', description: 'Sous-titre affiché sous le titre.' },
      },
      required: ['preset'],
    },
  },
  {
    type: 'function',
    name: 'set_room_atmosphere',
    description:
      'Ajuste la luminosité de l’iPad mural (15-100%), la scène sonore locale, le mode Gaming (DualSense), ou allume/éteint les lumières et prises connectées de la chambre.',
    parameters: {
      type: 'object',
      properties: {
        ipadDimLevel: { type: 'integer', description: 'Luminosité de l’écran iPad entre 15 et 100.' },
        gamingMode: { type: 'boolean', description: 'Active ou désactive le Mode Gaming (porte occupée + tamisé + Google Home coupé).' },
        lightsOn: { type: 'boolean', description: 'Allume (true) ou éteint (false) les lampes/prises connectées.' },
        lightsBrightness: { type: 'integer', description: 'Intensité des lampes 10 à 100.' },
        localSound: { type: 'string', enum: ['off', 'brown_focus', 'alpha_40hz', 'night_rain'] },
        switchView: { type: 'string', enum: ['dashboard', 'standby_ipad', 'ecosystem', 'automations', 'logs'] },
        ipadTab: {
          type: 'string',
          enum: ['core', 'room', 'saas', 'settings'],
          description: 'Change immédiatement l’écran affiché sur l’iPad mural (core = Sphère Jarvis Iron Man, saas = Studio SaaS 48h & MRR, room = Contrôles Chambre/Google Home/PC, settings = Réglages iPad).',
        },
      },
    },
  },
  {
    type: 'function',
    name: 'set_timers',
    description:
      'Lance ou arrête le minuteur Deep Work (synchronisé PC + iPad + panneau porte) ou le Sleep Timer (extinction automatique de la chambre et de l’écran PC après X minutes).',
    parameters: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['focus', 'sleep'] },
        minutes: { type: 'integer', description: 'Durée en minutes (0 pour annuler/arrêter).' },
      },
      required: ['kind', 'minutes'],
    },
  },
  {
    type: 'function',
    name: 'manage_room_notes',
    description: 'Ajoute ou coche une tâche dans le mémo de la chambre.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['add', 'complete_by_text'] },
        text: { type: 'string', description: 'Texte de la tâche.' },
      },
      required: ['action', 'text'],
    },
  },
  {
    type: 'function',
    name: 'get_live_weather',
    description: 'Récupère la météo en direct et les prévisions heure par heure sur les 6 prochaines heures (température, vent, risque de pluie).',
    parameters: { type: 'object', properties: {} },
  },
  {
    type: 'function',
    name: 'control_samsung_adb',
    description: 'Contrôle le téléphone Samsung connecté par ADB (état batterie, optimiser kiosque Kortex, luminosité matérielle, réveiller ou mettre en veille).',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['status', 'optimize', 'brightness', 'wake', 'sleep'] },
        brightnessPct: { type: 'integer', description: 'Luminosité 10 à 100.' },
      },
      required: ['action'],
    },
  },
  {
    type: 'function',
    name: 'saas_studio_action',
    description:
      'Pilote le Studio SaaS 48h : forger une nouvelle idée en dossier complet 48h + Master Prompt, scanner le web pour trouver des opportunités, ou approuver et générer les fichiers projet sur le PC.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['forge_idea', 'scan_radar', 'approve_and_scaffold'] },
        ideaText: { type: 'string', description: 'Description de l’idée SaaS à forger (pour forge_idea).' },
        niche: { type: 'string', description: 'Secteur ou niche cible.' },
        priceEur: { type: 'integer', description: 'Prix mensuel cible en euros.' },
      },
      required: ['action'],
    },
  },
  {
    type: 'function',
    name: 'play_music',
    description:
      'Recherche et lance immédiatement n’importe quelle musique, artiste, morceau ou playlist demandée par Gheda sur YouTube (lecture directe du 1er résultat sur le PC) ou Spotify, ou une radio sur Google Home.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Nom du morceau, artiste ou ambiance (ex: Blinding Lights, Jul, Lo-Fi chill).' },
        source: { type: 'string', enum: ['youtube', 'spotify', 'google_home_radio'], description: 'Plateforme cible (youtube par défaut).' },
      },
      required: ['query'],
    },
  },
  {
    type: 'function',
    name: 'control_printer',
    description:
      'Pilote l’imprimante de la chambre (EPSON L386 Series) : lister les imprimantes, ouvrir la fenêtre d’état de l’imprimante, imprimer un fichier trouvé par son nom sur le PC (Bureau/Documents/Téléchargements/SaaS), ou imprimer un texte/note directement.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'open_queue', 'print_file', 'print_text'] },
        fileNameQuery: { type: 'string', description: 'Nom partiel du fichier à trouver et imprimer (ex: devis, cv, brief, rapport.pdf).' },
        textToPrint: { type: 'string', description: 'Contenu texte à imprimer sur feuille (pour print_text).' },
        printerName: { type: 'string', description: 'Nom optionnel de l’imprimante (par défaut EPSON L386 Series).' },
      },
      required: ['action'],
    },
  },
  {
    type: 'function',
    name: 'control_heater',
    description:
      'Allume, éteint ou règle la température du radiateur de la chambre (via relais Bluetooth/SmartLife/Webhook/Home Assistant configuré).',
    parameters: {
      type: 'object',
      properties: {
        turnOn: { type: 'boolean', description: 'true pour allumer le radiateur, false pour l’éteindre.' },
        targetTempC: { type: 'integer', description: 'Température souhaitée en °C (ex: 21).' },
      },
      required: ['turnOn'],
    },
  },
  {
    type: 'function',
    name: 'room_presence_and_pc_power',
    description:
      'Déclenche l’accueil vocal de retour dans la chambre (« Bonjour Gheda, comment s’est passée ta journée ? ») sur Google Home, ou envoie un paquet Wake-on-LAN pour allumer le PC.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['welcome_home', 'wake_pc'] },
      },
      required: ['action'],
    },
  },
];

export class JarvisAutonomousBrain {
  constructor() {
    this.previousInteractionId = null;
    this.history = []; // [{ id, role: 'user' | 'jarvis', text, actions: string[], at }]
  }

  resetMemory() {
    this.previousInteractionId = null;
    this.history = [];
  }

  getHistory() {
    return this.history.slice(-12);
  }

  buildSystemInstruction(ctx) {
    const now = new Date();
    const dateStr = now.toLocaleString('fr-FR', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      hour: '2-digit',
      minute: '2-digit',
    });

    const openTasks = (ctx.store.roomNotes || [])
      .filter((n) => !n.done)
      .slice(0, 6)
      .map((n) => `- ${n.text}`)
      .join('\n');

    const topIdeas = (ctx.store.ideas || [])
      .slice(0, 4)
      .map((i, idx) => `${idx + 1}. ${i.title} (${i.pricing}, score ${i.score}/100, statut: ${i.status})`)
      .join('\n');

    const aura = ctx.store.auraHealth || {};
    const speaker = ctx.castSpeakers?.[0];
    const samsung = ctx.adbDevices?.find((d) => d.state === 'device');
    const tracker = ctx.store.founderTracker || { monthlyGoalEur: 3000, projects: [] };
    const totalMrr = (tracker.projects || []).reduce((s, p) => s + (p.payingClients || 0) * (p.priceEur || 0), 0);

    return `Tu es une vraie intelligence artificielle personnelle (style Jarvis d’Iron Man / ChatGPT Voice) dédiée à Gheda. Gheda peut t’appeler « OK Google », « Google » ou « Jarvis ».

IDENTITÉ & CONVERSATION LIBRE (PRIORITAIRE) :
- Tu es AVANT TOUT une IA générale brillante, cultivée, drôle, directe et 100 % naturelle : tu peux discuter librement de TOUT (culture générale, sciences, actu, vie quotidienne, boulot, business, idées, conseils, débats, blagues, code, sport, musique) sans JAMAIS paraître limitée à des commandes pré-écrites.
- Parle comme un vrai pote brillant à l’oral en français : fluide, spontané, humain, en 1 à 3 phrases claires (ou plus si Gheda demande une vraie explication). Zéro emoji, zéro puce markdown, zéro formule robotique.
- Ne parle de la chambre ou du SaaS QUE si Gheda en parle ou te le demande : ne ramène jamais une discussion libre vers la domotique.

OUTILS RÉELS (UNIQUEMENT SI DEMANDÉ) :
- Tu as accès aux vrais outils de Gheda (PC, Google Nest, iPad mural, Studio SaaS 48h, imprimante Epson, musique YouTube/Spotify, météo, réveil anti-retard boulot, Samsung, radiateur).
- N’appelle un outil QUE si Gheda demande explicitement une action (ex : ne mets jamais en pause la musique si tu entends un mot isolé comme « écoute »).
- Navigation écran iPad : « ouvre le SaaS / studio » => set_room_atmosphere(ipadTab="saas") ; « reviens à Jarvis / accueil / ferme le SaaS » => set_room_atmosphere(ipadTab="core") ; « ouvre la chambre » => set_room_atmosphere(ipadTab="room").

ÉTAT EN DIRECT DE LA CHAMBRE (${dateStr}) :
- PC Bureau : CPU ${ctx.cpuPct}%, Disque libre ${ctx.diskFreeGb ?? '?'} Go, En lecture : ${ctx.nowPlaying || 'Rien'}, Manette PS5 DualSense : ${ctx.controllerDetected ? 'branchée' : 'non'}.
- Google Home : ${speaker ? `« ${speaker.name} » (${speaker.ip}, volume ${speaker.volumePct}%)` : 'non détecté actuellement'}.
- iPad devant la porte : « ${ctx.store.doorPanel?.headline || 'CHAMBRE DE GHEDA'} » (luminosité ${ctx.store.ipadDimLevel ?? 100}%).
- Mode Gaming : ${ctx.store.gamingMode ? 'ACTIF' : 'inactif'}.
- Samsung ADB : ${samsung ? `${samsung.model} (batterie ${samsung.batteryPct ?? '?'}%)` : 'non branché'}.
- Santé Aura Fitbit Air : Récupération ${aura.recoveryPct ?? 84}%, Sommeil ${aura.sleepHours ?? '7h42'} (${aura.sleepPct ?? 86}%), Énergie ${aura.energyPct ?? 78}%, HRV ${aura.hrvMs ?? 68} ms.
- Studio SaaS 48h : MRR actuel ${totalMrr} €/mois sur objectif ${tracker.monthlyGoalEur} €/mois.
Top dossiers prêts :
${topIdeas || '(aucun)'}
Tâches chambre en cours :
${openTasks || '(aucune)'}`;
  }

  async thinkFromAudio({ apiKey, wavBase64, mimeType, requireWakeWord, ctx, executeTool }) {
    const client = new GoogleGenAI({ apiKey, httpOptions: { apiVersion: 'v1beta' } });
    const baseSystem = this.buildSystemInstruction(ctx);
    const audioGateInstruction = requireWakeWord
      ? `\n\nRÈGLE STRICTE ANTI-DÉCLENCHEMENT INTEMPESTIF :\n- Commence TOUJOURS ta réponse par une première ligne exacte : ENTENDU: <transcription fidèle en français>\n- Si tu n’entends pas distinctement « OK Google », « Hey Google » ou « Jarvis » (bruit, vidéo, discussion normale), écris UNIQUEMENT :\nENTENDU: (aucun réveil)\nIGNORE\n- N’appelle AUCUN outil si « OK Google », « Hey Google » ou « Jarvis » n’a pas été clairement prononcé.\n- Seulement si le mot de réveil a bien été dit, écris ta réponse naturelle à la ligne suivante.`
      : `\n\nRÈGLE AUDIO DIRECTE :\n- Commence TOUJOURS par une première ligne : ENTENDU: <transcription fidèle>\n- Si c’est du bruit ou silence, réponds IGNORE sur la 2e ligne.\n- Sinon réponds naturellement sur la 2e ligne.`;

    const systemInstruction = baseSystem + audioGateInstruction;
    const executedActions = [];
    const clientEffect = {};

    const tryModel = (model, inputPayload, prevId) =>
      Promise.race([
        client.interactions.create({
          model,
          system_instruction: systemInstruction,
          input: inputPayload,
          previous_interaction_id: prevId || undefined,
          tools: JARVIS_TOOLS,
        }),
        new Promise((_, reject) => setTimeout(() => reject(new Error(`Timeout ${model}`)), 6500)),
      ]);

    const sendInteraction = async (inputPayload, prevId) => {
      const models = ['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite'];
      let lastErr;
      for (const m of models) {
        try {
          return await tryModel(m, inputPayload, prevId);
        } catch (err) {
          lastErr = err;
          if (prevId) {
            this.previousInteractionId = null;
            try {
              return await tryModel(m, inputPayload, undefined);
            } catch (err2) {
              lastErr = err2;
            }
          }
        }
      }
      throw lastErr;
    };

    // IMPORTANT: Never attach previous_interaction_id on wake-word check so Gemini never hallucinates a continuation!
    const audioInput = [{ type: 'audio', data: wavBase64, mime_type: mimeType || 'audio/wav' }];
    let interaction = await sendInteraction(audioInput, requireWakeWord ? undefined : this.previousInteractionId);

    const firstRaw = (interaction.output_text || '').trim();
    const lines = firstRaw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const heardLine = lines.find((l) => /^entendu\s*:/i.test(l)) || '';
    const heardText = heardLine.replace(/^entendu\s*:\s*/i, '').trim();
    const strictWakeRegex = /\b(ok\s*google|okay\s*google|hey\s*google|dis\s*google|jarvis|jarvi|jarvice|gervis|jarvisse)\b/i;

    // HARD DETERMINISTIC GATE IN CODE: if wake-word is required and NOT literally in ENTENDU, abort BEFORE tools or speech!
    if (requireWakeWord) {
      const hasWakeInHeard = strictWakeRegex.test(heardText);
      const hasToolCall = Array.isArray(interaction.steps) && interaction.steps.some((s) => s?.type === 'function_call');
      if (!hasWakeInHeard && !hasToolCall) {
        return { ignored: true };
      }
      if (heardLine && !hasWakeInHeard) {
        return { ignored: true };
      }
    }

    let rounds = 0;
    while (rounds < 3) {
      const steps = Array.isArray(interaction.steps) ? interaction.steps : [];
      const calls = steps.filter((s) => s && s.type === 'function_call');
      if (calls.length === 0) break;

      const results = [];
      for (const call of calls) {
        try {
          const out = await executeTool(call.name, call.arguments || {}, clientEffect);
          executedActions.push(`${call.name}`);
          results.push({
            type: 'function_result',
            call_id: call.id,
            name: call.name,
            result: typeof out === 'string' ? out : JSON.stringify(out),
          });
        } catch (toolErr) {
          results.push({
            type: 'function_result',
            call_id: call.id,
            name: call.name,
            is_error: true,
            result: JSON.stringify({ error: toolErr?.message || 'Échec exécution outil' }),
          });
        }
      }

      interaction = await sendInteraction(results, interaction.id);
      rounds++;
    }

    const cleanedLines = (interaction.output_text || '')
      .trim()
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !/^entendu\s*:/i.test(l));
    const rawReply = cleanedLines.join(' ').trim();

    if (executedActions.length === 0 && (!rawReply || /^ignore\.?$/i.test(rawReply))) {
      return { ignored: true };
    }

    if (interaction?.id) {
      this.previousInteractionId = interaction.id;
    }

    const reply = rawReply || (executedActions.length > 0 ? 'C’est fait.' : 'Oui Gheda, je t’écoute ?');
    const nowIso = new Date().toISOString();
    this.history.push(
      { id: `u-${Date.now()}`, role: 'user', text: heardText || '(commande vocale)', actions: [], at: nowIso },
      { id: `j-${Date.now() + 1}`, role: 'jarvis', text: reply, actions: executedActions, at: nowIso }
    );
    if (this.history.length > 24) {
      this.history = this.history.slice(-24);
    }

    return { ignored: false, heardText, reply, clientEffect, actions: executedActions, poweredByAi: true };
  }

  async thinkAndAct({ apiKey, userText, ctx, executeTool }) {
    const client = new GoogleGenAI({ apiKey });
    const systemInstruction = this.buildSystemInstruction(ctx);
    const executedActions = [];
    const clientEffect = {};

    const tryModel = (model, inputPayload, prevId) =>
      Promise.race([
        client.interactions.create({
          model,
          system_instruction: systemInstruction,
          input: inputPayload,
          previous_interaction_id: prevId || undefined,
          tools: JARVIS_TOOLS,
        }),
        new Promise((_, reject) => setTimeout(() => reject(new Error(`Timeout ${model}`)), 6500)),
      ]);

    const sendInteraction = async (inputPayload, prevId) => {
      const models = ['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite', 'gemini-3.8-flash'];
      let lastErr;
      for (const m of models) {
        try {
          return await tryModel(m, inputPayload, prevId);
        } catch (err) {
          lastErr = err;
          if (prevId) {
            this.previousInteractionId = null;
            try {
              return await tryModel(m, inputPayload, undefined);
            } catch (err2) {
              lastErr = err2;
            }
          }
        }
      }
      throw lastErr;
    };

    let interaction = await sendInteraction(userText, this.previousInteractionId);
    let rounds = 0;

    while (rounds < 3) {
      const steps = Array.isArray(interaction.steps) ? interaction.steps : [];
      const calls = steps.filter((s) => s && s.type === 'function_call');
      if (calls.length === 0) break;

      const results = [];
      for (const call of calls) {
        try {
          const out = await executeTool(call.name, call.arguments || {}, clientEffect);
          executedActions.push(`${call.name}`);
          results.push({
            type: 'function_result',
            call_id: call.id,
            name: call.name,
            result: typeof out === 'string' ? out : JSON.stringify(out),
          });
        } catch (toolErr) {
          results.push({
            type: 'function_result',
            call_id: call.id,
            name: call.name,
            is_error: true,
            result: JSON.stringify({ error: toolErr?.message || 'Échec exécution outil' }),
          });
        }
      }

      interaction = await sendInteraction(results, interaction.id);
      rounds++;
    }

    if (interaction?.id) {
      this.previousInteractionId = interaction.id;
    }

    const reply =
      (interaction.output_text || '').trim() ||
      (executedActions.length > 0 ? 'C’est fait.' : 'Je suis là, dis-moi ce que tu veux faire.');

    const nowIso = new Date().toISOString();
    this.history.push(
      { id: `u-${Date.now()}`, role: 'user', text: userText, actions: [], at: nowIso },
      { id: `j-${Date.now() + 1}`, role: 'jarvis', text: reply, actions: executedActions, at: nowIso }
    );
    if (this.history.length > 24) {
      this.history = this.history.slice(-24);
    }

    return { reply, clientEffect, actions: executedActions, poweredByAi: true };
  }
}
