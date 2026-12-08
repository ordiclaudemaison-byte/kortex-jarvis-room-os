import http from 'node:http';
import dgram from 'node:dgram';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { GoogleHomeBridge } from './castBridge.mjs';
import { AndroidAdbBridge } from './adbBridge.mjs';
import { JarvisAutonomousBrain } from './jarvisBrain.mjs';
import { renderLegacyIpadHtml } from './ipadLegacyView.mjs';
import { ServerRoomMicEngine } from './serverMic.mjs';
import { createGoogleSmartHomeAuth, handleSmartHomeFulfillment } from './googleSmartHome.mjs';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, 'data');
const AUDIO_CAST_DIR = path.join(DATA_DIR, 'cast-audio');
const STORE_PATH = path.join(DATA_DIR, 'kortex-store-v3.json');
const SECRETS_PATH = path.join(DATA_DIR, 'kortex-secrets.json');
const DIST_DIR = path.join(__dirname, 'dist');
const PORT = Number(process.env.PORT) || 5175;
const GOOGLE_SMARTHOME_CLIENT_ID = process.env.GOOGLE_SMARTHOME_CLIENT_ID || 'kortex-jarvis-client';
const GOOGLE_SMARTHOME_CLIENT_SECRET = process.env.GOOGLE_SMARTHOME_CLIENT_SECRET || '';
const googleSmartHomeAuth = GOOGLE_SMARTHOME_CLIENT_SECRET
  ? createGoogleSmartHomeAuth(GOOGLE_SMARTHOME_CLIENT_ID, GOOGLE_SMARTHOME_CLIENT_SECRET)
  : null;
const castBridge = new GoogleHomeBridge(AUDIO_CAST_DIR);
const adbBridge = new AndroidAdbBridge(__dirname);
const jarvisBrain = new JarvisAutonomousBrain();
const roomMic = new ServerRoomMicEngine({
  getApiKey: () => getEffectiveGeminiKey(),
  onPhaseChange: (patch) => updateJarvisLiveState(patch),
  onAudioCaptured: async (wavBase64, wasArmed) => {
    const apiKey = getEffectiveGeminiKey();
    if (!apiKey) return { ignored: true };
    const t0 = Date.now();
    try {
      const res = await jarvisBrain.thinkFromAudio({
        apiKey,
        wavBase64,
        requireWakeWord: !wasArmed,
        ctx: {
          store,
          cpuPct: currentCpuPct,
          diskFreeGb: currentDiskFreeGb,
          nowPlaying: currentNowPlaying,
          controllerDetected: currentControllerDetected,
          castSpeakers: castBridge.devices || [],
          adbDevices: adbBridge.devices || [],
        },
        executeTool: executeJarvisToolCall,
      });
      if (res.ignored) return { ignored: true };

      const thinkMs = Date.now() - t0;
      pushLog('room', `Voix IA (${thinkMs} ms) : « ${res.reply.slice(0, 90)} »`);
      updateJarvisLiveState({ phase: 'speaking', transcript: 'Vocal en direct', reply: res.reply });
      broadcastSseUpdate();

      const cleanReply = res.reply.slice(0, 260);
      roomMic.muteForMs(4500);
      await castBridge.ensureDiscovered(store.knownCastIps || []);
      const sp = castBridge.devices[0];
      const nestOnline = Boolean(sp && sp.online !== false);
      let spoke = false;
      if (secrets.speakOnGoogleHome && nestOnline && !res.actions.includes('control_google_home')) {
        spoke = await castBridge.speakOnGoogleHome(sp.ip, getLanIp(sp.ip), PORT, cleanReply);
      }
      if (!spoke) {
        // Secours : Nest injoignable/désactivé -> voix neuronale sur les haut-parleurs PC (jamais les deux à la fois).
        spoke = await castBridge.speakOnPcSpeakersNeural(cleanReply);
      }
      const exactMuteMs = Math.min(14000, Math.max(3000, (castBridge.lastSpokenDurationMs || 2800) + 1800));
      // Conversation continue : réarme ~8s après la réponse pour parler sans redire "Jarvis",
      // sauf si la phrase entendue clôt la discussion.
      const closingWords = /^(merci|stop|arr[êe]te|silence|tais.?toi|c.?est bon|ça ira)\b/i;
      if (closingWords.test(res.heardText || '')) {
        roomMic.muteForMs(exactMuteMs);
        roomMic.armedUntil = 0;
      } else {
        roomMic.armFollowUpAfter(exactMuteMs, 8000);
      }
      setTimeout(() => {
        if (liveJarvisState.phase === 'speaking') updateJarvisLiveState({ phase: 'idle' });
      }, 6500);
      return res;
    } catch (err) {
      pushLog('system', `Audio IA direct : ${String(err?.message || '').slice(0, 90)}`);
      return { ignored: true };
    }
  },
  onCommandDetected: async (spokenText, isWakeOnly) => {
    pushLog('room', `Micro chambre entendu : « ${spokenText} »`);
    if (isWakeOnly) {
      const wakeReply = 'Oui Gheda, je t’écoute ?';
      updateJarvisLiveState({ phase: 'listening', transcript: 'Jarvis', reply: wakeReply });
      broadcastSseUpdate();
      roomMic.muteForMs(2200);
      await castBridge.ensureDiscovered(store.knownCastIps || []);
      const sp = castBridge.devices[0];
      const nestOnline = Boolean(sp && sp.online !== false);
      let spoke = false;
      if (secrets.speakOnGoogleHome && nestOnline) {
        spoke = await castBridge.speakOnGoogleHome(sp.ip, getLanIp(), PORT, wakeReply);
      }
      if (!spoke) void castBridge.speakOnPcSpeakersNeural(wakeReply);
      return;
    }
    await handleAssistantCommand(spokenText);
  },
  onLog: (cat, msg) => {
    pushLog(cat, msg);
    saveStore(store);
  },
});

function loadSecrets() {
  try {
    if (fs.existsSync(SECRETS_PATH)) {
      return JSON.parse(fs.readFileSync(SECRETS_PATH, 'utf8'));
    }
  } catch {
    // ignore
  }
  return { geminiApiKey: '', speakOnGoogleHome: false };
}

let secrets = loadSecrets();

function saveSecrets(next) {
  secrets = { ...secrets, ...next };
  fs.writeFileSync(SECRETS_PATH, JSON.stringify(secrets, null, 2), 'utf8');
}

function getEffectiveGeminiKey(clientProvidedKey = '') {
  return String(clientProvidedKey || secrets.geminiApiKey || process.env.GEMINI_API_KEY || '').trim();
}

process.on('uncaughtException', (err) => {
  console.error('[Kortex Guard] Exception interceptée:', err?.message || err);
});
process.on('unhandledRejection', (reason) => {
  console.error('[Kortex Guard] Promesse rejetée interceptée:', reason);
});

const STARTUP_VBS_PATH = path.join(
  process.env.APPDATA || '',
  'Microsoft',
  'Windows',
  'Start Menu',
  'Programs',
  'Startup',
  'Kortex-Room-AutoStart.vbs'
);

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const MAC_VENDORS = [
  { prefixes: ['44-07-0b', 'f4-f5-d8', '54-60-09', 'd8-eb-46', '3c-5a-b4'], vendor: 'Google / Nest / Cast', cat: 'speaker' },
  { prefixes: ['fc-3f-fc', 'dc-00-b0', '78-94-b4', '14-0c-76'], vendor: 'Box Fibre / Routeur Wi-Fi', cat: 'network' },
  { prefixes: ['d8-a0-11', 'a8-bb-50', 'c4-4f-33', '24-6f-28', '30-ae-a4'], vendor: 'Module LED / Prise Wi-Fi (ESP)', cat: 'light' },
  { prefixes: ['a4-c1-38', 'd4-a6-51', '7c-f6-66'], vendor: 'Govee / Tuya Smart Light', cat: 'light' },
  { prefixes: ['6c-29-90', 'cc-40-85', 'd8-ed-1c'], vendor: 'Philips WiZ / Hue', cat: 'light' },
  { prefixes: ['f0-ef-86', '98-01-a7', 'bc-d0-74', 'ac-bc-32', '28-cf-e9'], vendor: 'Apple (iPhone / iPad / AirPods)', cat: 'screen' },
  { prefixes: ['50-c7-bf', 'b0-be-76', '60-32-b1'], vendor: 'TP-Link Tapo / Kasa', cat: 'plug' },
];

function buildDefaultSprintTasks(title) {
  return [
    {
      id: 'd1-1',
      day: 1,
      title: 'Architecture, Schéma de données & Auth rapide',
      detail: `Initialiser le projet full-stack "${title}", tables SQLite/Postgres et connexion Google en 1 clic.`,
      done: false,
    },
    {
      id: 'd1-2',
      day: 1,
      title: 'Action Cœur ("Résultat en moins de 15 secondes")',
      detail: 'Implémenter le moteur principal sans friction pour démontrer la valeur immédiatement en vidéo.',
      done: false,
    },
    {
      id: 'd1-3',
      day: 1,
      title: 'Interface Matérielle Sobre & Export Propre',
      detail: 'Écran principal ultra-lisible sur mobile et PC, export PDF/lien et gestion des erreurs.',
      done: false,
    },
    {
      id: 'd2-1',
      day: 2,
      title: 'Paywall Souple & Abonnement Stripe',
      detail: '1 essai gratuit immédiat puis déblocage par abonnement mensuel ou annuel avec Apple Pay.',
      done: false,
    },
    {
      id: 'd2-2',
      day: 2,
      title: 'Landing Page alignée sur le Hook TikTok',
      detail: 'Promesse directe en haut de page + démo interactive en direct sans créer de compte.',
      done: false,
    },
    {
      id: 'd2-3',
      day: 2,
      title: 'Mise en ligne & Tournage des 3 vidéos courtes',
      detail: 'Déployer en production et filmer les 3 scripts TikTok/Reels inclus dans le dossier.',
      done: false,
    },
  ];
}

const PROVEN_VENTURES = [
  {
    id: 'vetted-1',
    title: 'PostFlow FR — Distribution Multi-Réseaux en 1 Clic pour Créateurs & Solopreneurs',
    category: 'SaaS Créateurs & PME',
    score: 97,
    status: 'ready_for_review',
    approvedAt: null,
    provenBenchmark: 'Modèle validé par Post Bridge (~48 900 $/mois MRR en solo, vérifié Stripe)',
    mrrPotential: '4 000 € – 15 000 € / mois',
    priceEur: 19,
    pricing: '19 € / mois (Solo) • 39 € / mois (Pro)',
    problem:
      'Publier chaque vidéo courte séparément sur TikTok, Instagram Reels, YouTube Shorts et LinkedIn prend 35 min/jour, et les suites classiques coûtent plus de 99 €/mois.',
    solution:
      'Un studio sobre à 19 €/mois : 1 seul upload vertical, adaptation automatique des légendes au ton de chaque réseau et planification partout en 8 secondes.',
    whyItWorks:
      'Usage quotidien donc très forte rétention. Produit naturellement viral en se filmant en train de poster ses propres vidéos.',
    tiktokScripts: [
      {
        angle: 'Anti-logiciel cher (15s écran filmé)',
        script:
          '0-3s : « Arrête de payer 99€/mois juste pour poster tes vidéos partout ». 3-10s : Glisser-déposer d’une vidéo -> cochage TikTok + Reels + Shorts -> clic Planifier. 10-15s : « J’ai codé l’outil le plus simple de France pour 19€/mois, lien en bio. »',
      },
      {
        angle: 'Démonstration muette 12s',
        script:
          'Filmer l’écran depuis ton bureau : 1 vidéo déposée à gauche, 4 aperçus mobiles générés instantanément à droite et calendrier rempli.',
      },
      {
        angle: 'Build in public depuis la chambre',
        script:
          '« Jour 1 : Je galérais à republier mes TikToks partout, voici l’outil que j’ai codé en 48h dans ma chambre. »',
      },
    ],
    sprintTasks: buildDefaultSprintTasks('PostFlow FR'),
    masterPrompt: `Tu es un architecte SaaS senior. Construis le MVP complet prêt pour la production de "PostFlow FR", un SaaS minimaliste francophone de multi-publication vidéo courte (TikTok, Instagram Reels, YouTube Shorts, LinkedIn).

1. DESIGN & ERGONOMIE (ZÉRO SLOP IA) :
- Palette sobre matérielle : pierre chaude (#EBE7DF) / ardoise mate (#111317), typographie nette, aucun emoji ni couleur fluo.
- Écran unique centré sur l'action : Zone d'upload vidéo 9:16 à gauche + aperçu simultané des 4 plateformes à droite + calendrier hebdomadaire visuel.

2. FONCTIONNALITÉS COMPLÈTES À CODER :
- Upload vidéo glisser-déposer avec lecteur mobile 9:16 en direct, contrôle ratio/durée et choix de miniature.
- Adaptation intelligente de la description et des mots-clés par plateforme (TikTok punchy, Reels lifestyle, Shorts SEO, LinkedIn pro) via Gemini 3.8 Flash + édition directe.
- Calendrier de planification hebdomadaire avec statuts Brouillon / Planifié / Publié et créneaux optimaux.
- Gestion multi-espaces (pour gérer plusieurs comptes TikTok/Insta) + statistiques de régularité.
- Freemium (3 vidéos offertes) -> Paywall Stripe 19€/mois + Landing page orientée conversion directe.

3. LIVRABLE :
Application React + TypeScript + Backend Node/REST persistante, compilée avec 0 erreur et 0 warning.`,
    sourceLabel: 'Benchmark Stripe Vérifié (Post Bridge $48.9k MRR)',
    sourceUrl: 'https://www.trustmrr.com',
    detectedAt: new Date().toISOString(),
    saved: true,
  },
  {
    id: 'vetted-2',
    title: 'AvisPilote — Collecte QR & Réponse Automatique aux Avis Google pour Commerces Locaux',
    category: 'Micro-SaaS B2B Local',
    score: 95,
    status: 'ready_for_review',
    approvedAt: null,
    provenBenchmark: 'Modèle B2B Local haute rétention (49 €–79 €/mois par commerce)',
    mrrPotential: '3 900 € – 9 800 € / mois (80 à 200 commerçants)',
    priceEur: 49,
    pricing: '49 € / mois par établissement',
    problem:
      'Passer de 4.2 à 4.8 étoiles sur Google Maps fait bondir le chiffre d’affaires d’un restaurant, coiffeur ou garage de +30 %, mais les clients satisfaits oublient toujours de laisser un avis.',
    solution:
      'Plaque QR comptoir : les clients 4-5 étoiles sont envoyés en 1 tap sur Google Maps ; les mécontents écrivent en privé au gérant + réponses IA SEO automatiques à tous les avis.',
    whyItWorks:
      '1 seul client gagné rembourse les 49 €/mois. Tu peux signer tes 5 premiers clients dans ta propre ville dès ce week-end.',
    tiktokScripts: [
      {
        angle: 'Preuve terrain commerçant',
        script:
          '0-3s : « Pourquoi ce barber a 410 avis 5 étoiles alors que son voisin en a 25 ? ». 3-12s : Scan du QR code sur comptoir -> avis posté en 6 secondes.',
      },
      {
        angle: 'Défi prospection locale',
        script:
          '« Je crée une démo personnalisée en 30s pour 5 restaurants de ma ville et je vais leur présenter en vrai. »',
      },
    ],
    sprintTasks: buildDefaultSprintTasks('AvisPilote'),
    masterPrompt: `Tu es un architecte SaaS B2B senior. Construis "AvisPilote", plateforme clé-en-main permettant aux commerces locaux francophones de multiplier leurs avis Google 5 étoiles et d'y répondre automatiquement.

1. EXPÉRIENCE :
- Page client mobile instantanée (<0.4s) personnalisée au nom/logo du commerce, zéro compte requis pour le client.
- Dashboard commerçant sobre, lisible et rassurant.

2. FONCTIONNALITÉS COMPLÈTES :
- Création d'établissement en 30 secondes (Nom, Ville, Métier, Lien Google Maps Review, offre cadeau optionnelle).
- Générateur d'affiche comptoir PDF/SVG prête à imprimer avec QR Code haute définition intégré.
- Routage intelligent selon satisfaction : 4-5 étoiles -> ouverture directe Google Avis ; 1-3 étoiles -> retour privé interne constructif pour protéger la réputation publique.
- Générateur de réponses SEO locales aux avis Google (intégrant naturellement le métier et la ville) via Gemini 3.8 Flash.
- Analytics (scans, clics Google, retours privés résolus) + Abonnement Stripe 49€/mois.`,
    sourceLabel: 'Modèle B2B Local Rentable',
    sourceUrl: 'https://www.reddit.com/r/SaaS/',
    detectedAt: new Date().toISOString(),
    saved: true,
  },
  {
    id: 'vetted-3',
    title: 'DevisVoix BTP — Du Vocal Camion au Devis PDF Conforme en 25 Secondes',
    category: 'SaaS Vertical Artisans',
    score: 94,
    status: 'ready_for_review',
    approvedAt: null,
    provenBenchmark: 'Vertical AI B2B Europe (panier moyen élevé, très faible désabonnement)',
    mrrPotential: '4 900 € – 12 000 € / mois (100 à 250 artisans)',
    priceEur: 49,
    pricing: '49 € / mois',
    problem:
      'Les artisans (plombiers, électriciens, peintres, paysagistes) rentrent épuisés à 19h30 et perdent leurs soirées et dimanches à rédiger leurs devis sur ordinateur.',
    solution:
      'En sortant du chantier dans son camion, l’artisan dicte en 25 secondes les travaux et prix au micro ; l’application génère un devis PDF propre (SIRET, TVA 10%/20%, acompte 30%, bon pour accord) prêt à envoyer sur WhatsApp ou email.',
    whyItWorks:
      'Fait gagner 5 heures par semaine à une cible qui a du budget et déteste l’administratif.',
    tiktokScripts: [
      {
        angle: 'Démonstration vocale en direct (15s)',
        script:
          '0-3s : « Mon cousin est plombier et passait ses dimanches sur ses devis ». 3-11s : Dictée au téléphone « Pose chauffe-eau 200L 850€, main d’œuvre 320€ TVA 10% » -> PDF pro généré à l’écran en 4 secondes.',
      },
    ],
    sprintTasks: buildDefaultSprintTasks('DevisVoix BTP'),
    masterPrompt: `Tu es un architecte SaaS vertical B2B. Construis "DevisVoix BTP", une application mobile-first permettant aux artisans français de générer un devis PDF légal complet par simple dictée vocale.

1. DESIGN :
- Contraste élevé, boutons larges utilisables sur chantier d'une seule main, esthétique sobre professionnelle.

2. FONCTIONNALITÉS COMPLÈTES :
- Profil entreprise artisan (Raison sociale, SIRET, décennale, logo, taux TVA favoris 0% / 10% / 20%, conditions d'acompte).
- Enregistreur vocal + transcription structurée automatique en lignes de devis (Désignation, Quantité, Unité m²/h/forfait, Prix unitaire HT, TVA) via Gemini 3.8 Flash + mode hors-clé intelligent.
- Éditeur rapide ligne par ligne avec recalcul instantané Total HT / TVA / TTC / Acompte 30%.
- Aperçu A4 impeccable et export/impression PDF natif + partage WhatsApp/Email en 1 clic + suivi statut (Envoyé, Signé, Refusé).`,
    sourceLabel: 'Opportunité Vertical SaaS France',
    sourceUrl: 'https://news.ycombinator.com/show',
    detectedAt: new Date().toISOString(),
    saved: true,
  },
  {
    id: 'vetted-4',
    title: 'ClipFiche — Convertit les TikToks / Reels Sauvegardés en Fiches Recettes, Sport & Adresses',
    category: 'App Mobile Consumer',
    score: 93,
    status: 'ready_for_review',
    approvedAt: null,
    provenBenchmark: 'Modèle Consumer Utility viral TikTok (7,99 €/mois ou 39,99 €/an)',
    mrrPotential: '5 000 € – 18 000 € / mois',
    priceEur: 8,
    pricing: '7,99 € / mois • 39,99 € / an',
    problem:
      'Tout le monde accumule des centaines de TikToks et Reels enregistrés (recettes, séances muscu, restos, outils) sans jamais réussir à les retrouver ni à avoir les quantités écrites.',
    solution:
      'Tu colles un lien vidéo ou sa description : ClipFiche extrait automatiquement une fiche propre classée (Recette avec portions ajustables + liste de courses, Séance avec séries/repos, ou Lieu à tester).',
    whyItWorks:
      'Aligné à 100 % avec tes propres idées initiales (recettes TikTok/Insta/YT) et ultra-visuel à démontrer en vidéo de 10 secondes.',
    tiktokScripts: [
      {
        angle: 'Les 800 TikToks oubliés',
        script:
          '0-3s : « Avoue t’as 800 recettes enregistrées sur TikTok que t’as jamais cuisinées ». 3-12s : Lien collé -> fiche recette propre avec calories, portions ajustables et liste de courses cochable.',
      },
    ],
    sprintTasks: buildDefaultSprintTasks('ClipFiche'),
    masterPrompt: `Tu es un architecte d'applications grand public mobile-first. Construis "ClipFiche", la Web App PWA qui transforme les vidéos courtes sauvegardées (TikTok, Instagram Reels, YouTube Shorts) en fiches actionnables structurées.

1. DESIGN :
- Esthétique carnet éditorial épuré (pierre claire / ardoise sombre, zéro surcharge visuelle).

2. FONCTIONNALITÉS COMPLÈTES :
- Import instantané par URL vidéo, collage de description ou dictée vocale, avec classement automatique (Recette Cuisine, Programme Sport, Spot/Adresse, Astuce/Outil).
- Vue Recette : ajustement dynamique du nombre de personnes, macros/calories par portion, mode cuisine étape par étape et ajout en 1 clic à la Liste de Courses unifiée.
- Vue Sport : liste des exercices, séries, répétitions et chronomètre de repos intégré.
- Recherche instantanée par ingrédient ou tag ("poulet", "15 min", "haut du corps") + modèle Freemium (5 fiches offertes puis Pro).`,
    sourceLabel: 'Synergie Recettes Sociales & Consumer AI',
    sourceUrl: 'https://www.tiktok.com',
    detectedAt: new Date().toISOString(),
    saved: false,
  },
  {
    id: 'vetted-5',
    title: 'HookLab — Audit des 3 Premières Secondes & Réécriture de Hooks Viraux pour E-com / Créateurs',
    category: 'Micro-SaaS E-Commerce & Créateurs',
    score: 91,
    status: 'ready_for_review',
    approvedAt: null,
    provenBenchmark: 'Outil ROI direct pour vendeurs Shopify & créateurs UGC (29 €/mois)',
    mrrPotential: '3 500 € – 11 000 € / mois',
    priceEur: 29,
    pricing: '29 € / mois',
    problem:
      '80 % des vidéos TikTok Shop et pubs e-commerce échouent dans les 3 premières secondes à cause d’une accroche molle, faisant perdre des centaines d’euros en tests.',
    solution:
      'Le créateur colle son script ou décrit son produit : HookLab note la rétention des 3 premières secondes sur 100 et génère 8 variantes d’accroches visuelles + texte basées sur les structures qui convertissent le mieux.',
    whyItWorks:
      'Les e-commerçants paient volontiers 29 €/mois pour un outil qui améliore directement leur taux de clic et leurs ventes.',
    tiktokScripts: [
      {
        angle: 'Avant / Après sur une vraie vidéo qui a floppé',
        script:
          '0-3s : « Voici pourquoi ta vidéo bloque à 250 vues ». 3-12s : Passage du hook dans HookLab -> score passe de 34/100 à 91/100 avec cadrage exact des 3 premières secondes.',
      },
    ],
    sprintTasks: buildDefaultSprintTasks('HookLab'),
    masterPrompt: `Construis "HookLab", un SaaS d'analyse de rétention et de génération d'accroches vidéo courtes (TikTok, Reels, Shorts, UGC E-commerce) pour créateurs et marques francophones.
Inclure : Audit du hook actuel sur 100 (clarté, curiosité, rythme visuel), génération de 8 hooks structurés (Controverse, Preuve visuelle, Anti-erreur, Chiffre choc) avec indication précise de ce qu'on montre à l'image de 0 à 3 secondes, bibliothèque de sauvegarde par produit et paywall Stripe 29€/mois.`,
    sourceLabel: 'Modèle Creator Economy / E-com',
    sourceUrl: 'https://www.trustmrr.com',
    detectedAt: new Date().toISOString(),
    saved: false,
  },
  {
    id: 'vetted-6',
    title: 'CVPass ATS — Adaptation Instantanée CV + Lettre au Mot-Clé Exact d’une Offre d’Emploi',
    category: 'SaaS Prosumer Emploi',
    score: 90,
    status: 'ready_for_review',
    approvedAt: null,
    provenBenchmark: 'Modèle Prosumer Carrière validé (Dataford ~$38 100/mois MRR)',
    mrrPotential: '3 000 € – 10 000 € / mois',
    priceEur: 15,
    pricing: '14,90 € / mois (sans engagement)',
    problem:
      'En 2026, 75 % des candidatures sont éliminées automatiquement par les logiciels RH (ATS) parce que le CV ne reprend pas les mots-clés exacts de la fiche de poste.',
    solution:
      'Le candidat colle son CV une fois puis colle l’annonce visée : en 10 secondes il obtient son score de compatibilité ATS, les mots-clés manquants intégrés honnêtement dans son CV PDF sobre, et 3 questions pièges d’entretien corrigées.',
    whyItWorks:
      'Énorme volume de recherche sur TikTok France (étudiants, alternances, cadres en reconversion) et achat impulsif immédiat pour décrocher un poste.',
    tiktokScripts: [
      {
        angle: 'Révélation filtre RH automatique',
        script:
          '0-3s : « Si tu envoies le même CV à 40 offres sur Indeed, aucun humain ne le lit ». 3-12s : Comparaison offre vs CV -> score ATS passe de 42% à 94% -> export PDF propre.',
      },
    ],
    sprintTasks: buildDefaultSprintTasks('CVPass ATS'),
    masterPrompt: `Construis "CVPass ATS", une application web sobre et rapide qui analyse un CV face à une offre d'emploi précise, calcule le score de correspondance ATS (mots-clés techniques, verbes d'action, structure), réécrit les expériences sans inventer de faux diplômes, génère un CV PDF A4 minimaliste irréprochable + message d'accroche recruteur LinkedIn, avec 1 analyse gratuite puis pass illimité 14,90€/mois.`,
    sourceLabel: 'Benchmark Carrière (Dataford $38.1k MRR)',
    sourceUrl: 'https://www.trustmrr.com',
    detectedAt: new Date().toISOString(),
    saved: false,
  },
  {
    id: 'vetted-7',
    title: 'RappelSMS Pro — Réponse SMS Instantanée sur Appel Manqué pour Dépannage & Artisans',
    category: 'Micro-SaaS B2B Urgences',
    score: 96,
    status: 'ready_for_review',
    approvedAt: null,
    provenBenchmark: 'Modèle Missed-Call Text-Back US (~65 clients = 4 500 €/mois MRR stable)',
    mrrPotential: '4 500 € – 12 000 € / mois',
    priceEur: 69,
    pricing: '69 € / mois par professionnel',
    problem:
      'Quand un serrurier, plombier, dépanneur ou esthéticienne est les mains prises et rate un appel, le prospect appelle immédiatement le concurrent suivant sur Google : chaque appel manqué coûte 150 à 600 €.',
    solution:
      'Dès qu’un appel n’est pas décroché, un SMS personnalisé part en 2 secondes (« Bonjour, je suis en intervention ! Indiquez votre besoin/adresse par SMS, je vous rappelle sous 10 min ») et qualifie la demande dans une boîte unique.',
    whyItWorks:
      'Ultra-simple à maintenir en solo (pas de latence vocale complexe), mise en place en 5 minutes par renvoi d’appel sur numéro dédié, et ROI immédiat dès le premier chantier sauvé.',
    tiktokScripts: [
      {
        angle: 'Démonstration à 2 téléphones sur le bureau (14s)',
        script:
          '0-3s : « Chaque appel manqué coûte 300€ à un artisan : regarde comment ce micro-outil règle ça ». 3-11s : Téléphone A appelle Téléphone B -> appel refusé -> SMS de prise en charge reçu en 1 seconde sur Téléphone A -> chantier qualifié.',
      },
      {
        angle: 'Calcul mathématique simple',
        script:
          '« Pas besoin de 10 000 utilisateurs : 65 artisans à 69€/mois qui sauvent chacun 4 chantiers par mois = 4 485€/mois récurrents. »',
      },
    ],
    sprintTasks: buildDefaultSprintTasks('RappelSMS Pro'),
    masterPrompt: `Tu es un architecte SaaS B2B senior. Construis "RappelSMS Pro", un SaaS ultra-simple de rattrapage automatique d'appels manqués par SMS intelligent pour artisans, cabinets et services à domicile francophones.

1. DESIGN SOBRE :
- Interface mobile-first ultra-claire pensée pour un artisan sur le terrain (boîte de réception unifiée des urgences qualifiées, zéro jargon CRM lourd).

2. FONCTIONNALITÉS COMPLÈTES :
- Configuration en 3 minutes : message d'accueil personnalisé par métier, horaires ouvrés vs urgences nuit/week-end, lien de prise de RDV optionnel.
- Simulateur/Webhook Twilio & Vonage d'appel manqué déclenchant instantanément le fil SMS conversationnel qui demande : 1) Nature du problème, 2) Code postal, 3) Photo optionnelle.
- Tableau de bord "Chantiers Sauvés" chiffrant en euros le CA récupéré ce mois-ci (preuve de valeur anti-désabonnement).
- Abonnement Stripe 69€/mois avec essai 7 jours.`,
    sourceLabel: 'Modèle Missed-Call Text-Back US ($49–$99/mo)',
    sourceUrl: 'https://www.reddit.com/r/SaaS/',
    detectedAt: new Date().toISOString(),
    saved: true,
  },
  {
    id: 'vetted-8',
    title: 'AffiliFlow Shop — Suivi d’Échantillons & Relance Créateurs TikTok Shop France',
    category: 'SaaS E-Commerce & TikTok Shop',
    score: 92,
    status: 'ready_for_review',
    approvedAt: null,
    provenBenchmark: 'Écosystème TikTok Shop Marques (39 €–79 €/mois)',
    mrrPotential: '3 900 € – 11 500 € / mois',
    priceEur: 39,
    pricing: '39 € / mois (Marque) • 79 € / mois (Scale)',
    problem:
      'Les marques e-commerce envoient des dizaines de produits gratuits aux affiliés TikTok Shop, mais 60 % des créateurs oublient de poster leur vidéo faute de suivi structuré et de brief clair.',
    solution:
      'Un pipeline visuel ultra-rapide : suivi colis livré -> envoi automatique du brief créatif + 3 hooks gagnants dès réception du colis -> relance douce à J+3 et J+6 jusqu’à détection du lien vidéo.',
    whyItWorks:
      'Fait doubler le taux de vidéos publiées par échantillon envoyé, ce qui rapporte directement des milliers d’euros aux boutiques TikTok Shop.',
    tiktokScripts: [
      {
        angle: 'Douleur e-commerçant TikTok Shop',
        script:
          '0-3s : « Tu envoies 50 colis gratuits à des affiliés TikTok et seulement 12 postent une vidéo ? ». 3-12s : Pipeline AffiliFlow montrant le brief envoyé à la minute où Colissimo livre le colis.',
      },
    ],
    sprintTasks: buildDefaultSprintTasks('AffiliFlow Shop'),
    masterPrompt: `Construis "AffiliFlow Shop", un micro-SaaS dédié aux marques vendant sur TikTok Shop France pour gérer l'envoi d'échantillons créateurs, générer une fiche brief mobile par produit (avec 3 hooks vidéo prêts à tourner) et automatiser les séquences de relance post-livraison jusqu'à publication de la vidéo affiliée. Design matériel sobre, Kanban 4 colonnes (Envoyé, Livré, Relancé, Vidéo Publiée), calcul du ROI par créateur et paywall Stripe 39€/mois.`,
    sourceLabel: 'Croissance TikTok Shop Europe 2026',
    sourceUrl: 'https://www.trustmrr.com',
    detectedAt: new Date().toISOString(),
    saved: false,
  },
];

const DEFAULT_ROUTINES = [
  {
    id: 'rt-morning',
    name: 'Briefing & Réveil Chambre',
    timeHHMM: '07:30',
    enabled: true,
    actionsSummary: 'Lance un scan SaaS frais + allume les équipements chambre + plein éclairage iPad',
    presetType: 'morning_wakeup',
    lastTriggeredDate: null,
  },
  {
    id: 'rt-night',
    name: 'Extinction Nuit Automatique',
    timeHHMM: '23:45',
    enabled: false,
    actionsSummary: 'Éteint l’écran du PC + coupe les lumières connectées + passe la chambre en veille',
    presetType: 'night_shutdown',
    lastTriggeredDate: null,
  },
  {
    id: 'rt-radar',
    name: 'Scan Opportunités Soirée US',
    timeHHMM: '20:00',
    enabled: true,
    actionsSummary: 'Analyse les lancements US de l’après-midi (Show HN / Reddit / GitHub)',
    presetType: 'radar_brief',
    lastTriggeredDate: null,
  },
];

function createLog(category, message) {
  return {
    id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    category,
    message,
  };
}

function loadStore() {
  try {
    if (fs.existsSync(STORE_PATH)) {
      const existing = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8'));
      // Auto-merge any newly added PROVEN_VENTURES from overnight upgrades
      const existingIds = new Set((existing.ideas || []).map((i) => i.id));
      let addedCount = 0;
      for (const pv of PROVEN_VENTURES) {
        if (!existingIds.has(pv.id)) {
          existing.ideas.push(pv);
          addedCount++;
        }
      }
      if (addedCount > 0) {
        existing.ideas.sort((a, b) => {
          if (a.status === 'approved_sprint' && b.status !== 'approved_sprint') return -1;
          if (b.status === 'approved_sprint' && a.status !== 'approved_sprint') return 1;
          return (b.score || 0) - (a.score || 0);
        });
        existing.agentLogs = [
          createLog(
            'upgrade',
            `Cycle nocturne 1/10 : +${addedCount} nouveaux dossiers SaaS prouvés (RappelSMS Pro 69€/m & AffiliFlow Shop), Wake-on-LAN réseau, Ping Wi-Fi temps réel et Générateur de Landing Page HTML 48h.`
          ),
          ...(existing.agentLogs || []),
        ].slice(0, 40);
        fs.writeFileSync(STORE_PATH, JSON.stringify(existing, null, 2), 'utf8');
      }
      return existing;
    }
  } catch {
    // ignore
  }
  const initial = {
    ideas: PROVEN_VENTURES,
    rawSignals: [],
    roomDevices: [],
    routines: DEFAULT_ROUTINES,
    agentLogs: [
      createLog(
        'upgrade',
        'Kortex v3.0 initialisé : Mode StandBy vieux iPad, Passerelle Siri/NFC, Routines horaires, Simulateur MRR et 6 Dossiers SaaS prouvés pré-chargés.'
      ),
    ],
    homeAssistant: { baseUrl: '', token: '' },
    lastScanAt: null,
    scanCount: 0,
    roomNotes: [
      { id: 'n-1', text: 'Connecter le vieil iPad en mode StandBy sur le bureau', done: false },
      { id: 'n-2', text: 'Recevoir et jumeler la Fitbit Air vendredi', done: false },
      { id: 'n-3', text: 'Choisir et approuver 1 dossier SaaS pour lancer le Sprint 48h', done: false },
    ],
    activeScene: 'deep_work',
  };
  fs.writeFileSync(STORE_PATH, JSON.stringify(initial, null, 2), 'utf8');
  return initial;
}

const DEFAULT_DOOR_PANEL = {
  preset: 'open',
  headline: 'CHAMBRE DE GHEDA',
  subline: 'Systèmes synchronisés • Entrée libre',
  announceOnChange: false,
};

const sseClients = new Map(); // clientId -> { res, role, label, connectedAt }
let lastLegacyIpadPingAt = 0;

function getConnectedPeersList() {
  const peers = Array.from(sseClients.entries()).map(([id, info]) => ({
    id,
    role: info.role,
    label: info.label,
    connectedAt: info.connectedAt,
  }));
  if (Date.now() - lastLegacyIpadPingAt < 45000 && !peers.some((p) => p.role === 'ipad_wall')) {
    peers.push({
      id: 'ipad-legacy-ios9',
      role: 'ipad_wall',
      label: 'iPad de Ghe (iOS 9.3.5 Mural)',
      connectedAt: new Date(lastLegacyIpadPingAt).toISOString(),
    });
  }
  return peers;
}

const DEFAULT_AURA_HEALTH = {
  recoveryPct: 84,
  sleepPct: 86,
  sleepHours: '7h42',
  energyPct: 78,
  hrvMs: 68,
  rhrBpm: 56,
  updatedAt: new Date().toISOString(),
};

const DEFAULT_FOUNDER_TRACKER = {
  monthlyGoalEur: 3000,
  projects: [
    {
      id: 'fp-1',
      name: 'PostFlow FR (Préparation)',
      status: 'sprint_48h',
      tiktokViews: 0,
      signups: 0,
      payingClients: 0,
      priceEur: 19,
    },
  ],
};

function getHydratedStore() {
  const effectiveKey = getEffectiveGeminiKey();
  return {
    ...store,
    castSpeakers: castBridge.devices || [],
    adbDevices: adbBridge.devices || [],
    adbInstalled: adbBridge.isInstalled(),
    connectedPeers: getConnectedPeersList(),
    doorPanel: store.doorPanel || DEFAULT_DOOR_PANEL,
    activeScene: store.activeScene || 'stealth',
    focusEndsAt: store.focusEndsAt || null,
    sleepTimerEndsAt: store.sleepTimerEndsAt || null,
    gamingMode: Boolean(store.gamingMode),
    controllerDetected: currentControllerDetected,
    auraHealth: store.auraHealth || DEFAULT_AURA_HEALTH,
    founderTracker: store.founderTracker || DEFAULT_FOUNDER_TRACKER,
    ipadDimLevel: typeof store.ipadDimLevel === 'number' ? store.ipadDimLevel : 100,
    autoNightDimmer: store.autoNightDimmer !== false,
    jarvisAiConnected: Boolean(effectiveKey),
    jarvisKeyHint: effectiveKey ? `${effectiveKey.slice(0, 6)}...${effectiveKey.slice(-4)}` : '',
    jarvisSpeakOnGoogleHome: Boolean(secrets.speakOnGoogleHome),
    jarvisHistory: jarvisBrain.getHistory(),
    jarvisLiveState: liveJarvisState,
    serverMicStatus: roomMic.getStatus(),
    presenceConfig: store.presenceConfig || { enabled: true, trackedPhoneIp: '', lastSeenAt: null, awayMinutesThreshold: 10 },
    heaterConfig: store.heaterConfig || {
      name: 'Radiateur Xiaomi Chambre (Bluetooth)',
      mode: 'bluetooth_pending', // 'bluetooth_pending' | 'webhook' | 'home_assistant'
      powerOn: false,
      targetTempC: 21,
      webhookOn: '',
      webhookOff: '',
      haEntityId: '',
    },
    pcWolMac: store.pcWolMac || '88-76-B9-B1-DF-D8',
  };
}

let liveJarvisState = {
  phase: 'idle', // 'idle' | 'listening' | 'thinking' | 'speaking'
  transcript: '',
  reply: 'Systèmes en ligne. Dis « Jarvis » pour me parler.',
  ipadTab: 'core', // 'core' | 'room' | 'saas' | 'settings'
  remoteListenSeq: 0,
  updatedAt: new Date().toISOString(),
};

function updateJarvisLiveState(patch) {
  liveJarvisState = {
    ...liveJarvisState,
    ...patch,
    updatedAt: new Date().toISOString(),
  };
  broadcastSseUpdate();
}

function broadcastSseUpdate() {
  const payload = `data: ${JSON.stringify(getHydratedStore())}\n\n`;
  for (const [id, client] of sseClients.entries()) {
    try {
      client.res.write(payload);
    } catch {
      sseClients.delete(id);
    }
  }
}

function saveStore(nextStore) {
  nextStore.agentLogs = (nextStore.agentLogs || []).slice(0, 40);
  if (!nextStore.doorPanel) nextStore.doorPanel = DEFAULT_DOOR_PANEL;
  fs.writeFileSync(STORE_PATH, JSON.stringify(nextStore, null, 2), 'utf8');
  broadcastSseUpdate();
}

let store = loadStore();
let isScanning = false;

function pushLog(category, message) {
  store.agentLogs = [createLog(category, message), ...(store.agentLogs || [])].slice(0, 40);
}

// CPU load sampler
function snapshotCpu() {
  const cpus = os.cpus();
  let idle = 0;
  let total = 0;
  for (const cpu of cpus) {
    for (const type of Object.keys(cpu.times)) {
      total += cpu.times[type];
    }
    idle += cpu.times.idle;
  }
  return { idle, total };
}

let prevCpu = snapshotCpu();
let currentCpuPct = 10;
const cpuHistory = [10, 12, 11, 14, 13, 12, 10, 11, 13, 12];
let currentPingMs = null;
let currentNowPlaying = null;
let currentDiskFreeGb = null;
let currentDiskTotalGb = null;
let currentControllerDetected = false;
let currentPcVolumePct = 50;

setInterval(() => {
  const next = snapshotCpu();
  const idleDiff = next.idle - prevCpu.idle;
  const totalDiff = next.total - prevCpu.total;
  if (totalDiff > 0) {
    currentCpuPct = Math.max(1, Math.min(100, Math.round((1 - idleDiff / totalDiff) * 100)));
    cpuHistory.push(currentCpuPct);
    if (cpuHistory.length > 24) cpuHistory.shift();
  }
  prevCpu = next;
}, 2500);

async function refreshPingAndMedia() {
  try {
    const start = Date.now();
    await fetch('https://1.1.1.1/cdn-cgi/trace', { signal: AbortSignal.timeout(2500) });
    currentPingMs = Date.now() - start;
  } catch {
    currentPingMs = null;
  }

  try {
    const psDiag =
      "$m = Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle -and ($_.ProcessName -match '^(Spotify|vlc|Music\\.UI)$' -or $_.MainWindowTitle -match 'YouTube|Twitch|Netflix|Spotify') } | Select-Object -First 1 -ExpandProperty MainWindowTitle; " +
      "$d = Get-PSDrive C -ErrorAction SilentlyContinue; " +
      "$pad = (Get-PnpDevice -PresentOnly -ErrorAction SilentlyContinue | Where-Object { $_.FriendlyName -match 'DualSense|Xbox|Controller|Manette' -or $_.InstanceId -match 'VID_054C' } | Measure-Object).Count; " +
      "Write-Output ('MEDIA=' + $m); Write-Output ('DISKFREE=' + [math]::Round($d.Free/1GB, 1)); Write-Output ('DISKTOTAL=' + [math]::Round(($d.Free + $d.Used)/1GB, 1)); Write-Output ('PAD=' + ($pad -gt 0))";
    const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-Command', psDiag], { timeout: 3500 });
    const mediaLine = stdout.match(/MEDIA=(.*)/)?.[1] || '';
    const title = mediaLine.replace(/\s*[-—]\s*(Google Chrome|Microsoft Edge|Mozilla Firefox)$/i, '').trim();
    currentNowPlaying = title && title !== 'Spotify Free' && title !== 'Spotify Premium' ? title.slice(0, 72) : null;
    const df = Number(stdout.match(/DISKFREE=([0-9.,]+)/)?.[1]?.replace(',', '.'));
    const dt = Number(stdout.match(/DISKTOTAL=([0-9.,]+)/)?.[1]?.replace(',', '.'));
    if (!Number.isNaN(df)) currentDiskFreeGb = df;
    if (!Number.isNaN(dt)) currentDiskTotalGb = dt;
    currentControllerDetected = /PAD=True/i.test(stdout);
  } catch {
    currentNowPlaying = null;
  }

  void adbBridge.refreshDevices();
}

void refreshPingAndMedia();
setInterval(() => {
  void refreshPingAndMedia();
}, 15000);

function sendWakeOnLanMagicPacket(macAddress) {
  return new Promise((resolve) => {
    const hex = (macAddress || '').replace(/[^0-9a-fA-F]/g, '');
    if (hex.length !== 12) return resolve(false);
    const macBuf = Buffer.from(hex, 'hex');
    const magic = Buffer.alloc(6 + 16 * 6, 0xff);
    for (let i = 0; i < 16; i++) {
      macBuf.copy(magic, 6 + i * 6);
    }
    const sock = dgram.createSocket('udp4');
    sock.once('listening', () => {
      sock.setBroadcast(true);
      sock.send(magic, 0, magic.length, 9, '255.255.255.255', () => {
        sock.close();
        resolve(true);
      });
    });
    sock.bind();
  });
}

function getLanIp(targetIp = '') {
  const nets = os.networkInterfaces();
  const candidates = [];
  for (const name of Object.keys(nets)) {
    if (/nord|vpn|tun|tap|tailscale|wireguard|wsl|vethernet/i.test(name)) continue;
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal && !net.address.startsWith('169.254.')) {
        candidates.push({ name, address: net.address });
      }
    }
  }
  // 1. If a target device IP is known (e.g. Google Nest 192.168.0.211), pick the exact same /24 subnet first!
  if (targetIp && targetIp.includes('.')) {
    const prefix = targetIp.split('.').slice(0, 3).join('.') + '.';
    const sameSubnet = candidates.find((c) => c.address.startsWith(prefix));
    if (sameSubnet) return sameSubnet.address;
  }
  // 2. Prefer main router LAN (192.168.x.x) EXCLUDING Windows Mobile Hotspot (192.168.137.x)
  const mainLan = candidates.find(
    (c) => c.address.startsWith('192.168.') && !c.address.startsWith('192.168.137.')
  );
  if (mainLan) return mainLan.address;
  // 3. Fallback to any non-hotspot LAN IP, then any candidate
  const nonHotspot = candidates.find((c) => !c.address.startsWith('192.168.137.'));
  return nonHotspot?.address || candidates[0]?.address || '127.0.0.1';
}

function lookupVendor(mac) {
  const clean = mac.toLowerCase();
  for (const entry of MAC_VENDORS) {
    if (entry.prefixes.some((p) => clean.startsWith(p))) {
      return { vendor: entry.vendor, category: entry.cat };
    }
  }
  return { vendor: 'Équipement Wi-Fi Chambre', category: 'screen' };
}

async function scanRoomHardware() {
  const discovered = [];
  try {
    const { stdout: arpOut } = await execFileAsync('arp', ['-a'], { timeout: 4000 });
    for (const line of arpOut.split(/\r?\n/)) {
      const m = line.match(/(\d+\.\d+\.\d+\.\d+)\s+([0-9a-f]{2}(?:-[0-9a-f]{2}){5})\s+(dynamique|dynamic)/i);
      if (!m) continue;
      const ip = m[1];
      const mac = m[2].toLowerCase();
      if (ip.endsWith('.255') || ip.startsWith('224.') || ip.startsWith('239.')) continue;
      const info = lookupVendor(mac);
      discovered.push({
        id: `lan-${mac}`,
        name: info.vendor === 'Équipement Wi-Fi Chambre' ? `Appareil Wi-Fi (${ip})` : info.vendor,
        ip,
        mac,
        vendor: info.vendor,
        category: info.category,
        protocol: 'lan_discovered',
        online: true,
        powerOn: true,
        brightness: 80,
      });
    }
  } catch {
    // ignore
  }

  try {
    const psCmd =
      "Get-PnpDevice -Class Bluetooth -ErrorAction SilentlyContinue | Where-Object { $_.FriendlyName -and $_.Status -eq 'OK' -and $_.FriendlyName -notmatch 'Enumerator|Adapter|Radio|Service|Transport|Protocol' } | Select-Object -First 8 FriendlyName | ConvertTo-Json -Compress";
    const { stdout: btOut } = await execFileAsync('powershell.exe', ['-NoProfile', '-Command', psCmd], {
      timeout: 5000,
    });
    if (btOut && btOut.trim()) {
      const parsed = JSON.parse(btOut.trim());
      const list = Array.isArray(parsed) ? parsed : [parsed];
      for (const item of list) {
        if (!item?.FriendlyName) continue;
        const id = `bt-${Buffer.from(item.FriendlyName).toString('hex').slice(0, 12)}`;
        discovered.push({
          id,
          name: item.FriendlyName,
          vendor: 'Bluetooth PC Hôte',
          category: item.FriendlyName.toLowerCase().includes('led') ? 'light' : 'speaker',
          protocol: 'bluetooth_host',
          online: true,
          powerOn: true,
        });
      }
    }
  } catch {
    // ignore
  }

  const manualDevices = (store.roomDevices || []).filter(
    (d) => d.protocol !== 'lan_discovered' && d.protocol !== 'bluetooth_host'
  );
  const merged = [...manualDevices];
  for (const d of discovered) {
    if (!merged.some((existing) => existing.id === d.id || (existing.ip && existing.ip === d.ip))) {
      merged.push(d);
    }
  }

  store.roomDevices = merged;
  const candidateIps = [
    ...(store.knownCastIps || []),
    ...merged.map((d) => d.ip).filter(Boolean),
  ];
  await castBridge.discoverCastDevices(candidateIps);
  if (castBridge.devices.length > 0) {
    store.knownCastIps = Array.from(
      new Set([...(store.knownCastIps || []), ...castBridge.devices.map((d) => d.ip)])
    );
  }
  pushLog(
    'room',
    `Scan écosystème terminé (${merged.length} équipements réseau, ${castBridge.devices.length} Google Home Cast actif).`
  );
  saveStore(store);
  return merged;
}

async function executeHostPcCommand(action) {
  const keyMap = {
    vol_up: '175',
    vol_down: '174',
    vol_mute: '173',
    media_play_pause: '179',
    media_next: '176',
    media_prev: '177',
  };

  if (keyMap[action]) {
    const code = keyMap[action];
    const repeat = action === 'vol_up' || action === 'vol_down' ? 3 : 1;
    const ps = `$w = New-Object -ComObject WScript.Shell; 1..${repeat} | ForEach-Object { $w.SendKeys([char]${code}) }`;
    await execFileAsync('powershell.exe', ['-NoProfile', '-Command', ps], { timeout: 3500 });
    pushLog('room', `Action PC exécutée à distance : ${action}`);
    saveStore(store);
    return { ok: true, message: `Commande PC exécutée : ${action}` };
  }

  if (action === 'screen_off') {
    const ps = `Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class P { [DllImport("user32.dll")] public static extern int SendMessage(int hWnd, int hMsg, int wParam, int lParam); }'; [P]::SendMessage(0xffff, 0x0112, 0xF170, 2)`;
    await execFileAsync('powershell.exe', ['-NoProfile', '-Command', ps], { timeout: 3500 });
    pushLog('room', 'Écran du PC mis en veille (serveur 24/7 toujours actif).');
    saveStore(store);
    return { ok: true, message: 'Écran du PC mis en veille.' };
  }

  if (action === 'wake_screen') {
    const ps = `Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class WakeMon { [DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint esFlags); [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, int dx, int dy, uint dwData, int dwExtraInfo); }'; [WakeMon]::SetThreadExecutionState(0x00000002 -bor 0x00000001); [WakeMon]::mouse_event(0x0001, 2, 0, 0, 0); Start-Sleep -Milliseconds 40; [WakeMon]::mouse_event(0x0001, -2, 0, 0, 0)`;
    await execFileAsync('powershell.exe', ['-NoProfile', '-Command', ps], { timeout: 3500 });
    pushLog('room', 'Écran du PC réveillé à distance (« Ouvre le PC »).');
    saveStore(store);
    return { ok: true, message: 'PC et écran réveillés.' };
  }

  if (action === 'lock_pc') {
    await execFileAsync('rundll32.exe', ['user32.dll,LockWorkStation'], { timeout: 3500 });
    pushLog('room', 'Session Windows verrouillée.');
    saveStore(store);
    return { ok: true, message: 'PC verrouillé.' };
  }

  const launchUrls = {
    open_youtube: 'https://www.youtube.com',
    open_spotify: 'spotify:',
    open_aura: 'https://aura-coach-gamma.vercel.app/',
  };
  if (launchUrls[action]) {
    await execFileAsync('powershell.exe', ['-NoProfile', '-Command', `Start-Process '${launchUrls[action]}'`], {
      timeout: 3500,
    });
    pushLog('room', `Lancement rapide PC : ${action}`);
    saveStore(store);
    return { ok: true, message: `Ouvert sur le PC (${action.replace('open_', '')}).` };
  }

  return { ok: false, message: 'Commande inconnue.' };
}

const PC_COMMAND_SITE_URLS = {
  twitch: 'https://www.twitch.tv',
  youtube: 'https://www.youtube.com',
  google: 'https://www.google.com',
  netflix: 'https://www.netflix.com',
  chatgpt: 'https://chat.openai.com',
  spotify_web: 'https://open.spotify.com',
};

// shortcut: chemins/alias les plus courants par install Windows, pas de détection dynamique — à ajuster si une appli n'est pas au bon endroit
const PC_COMMAND_APP_LAUNCHERS = {
  discord: { filePath: '$env:LOCALAPPDATA\\Discord\\Update.exe', argumentList: '--processStart Discord.exe' },
  spotify: { filePath: 'spotify:' },
  vscode: { filePath: 'code' },
  steam: { filePath: 'steam://open/main' },
  calculator: { filePath: 'calc.exe' },
  explorer: { filePath: 'explorer.exe' },
};

function isSafeHttpsUrl(value) {
  return /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(\/[^\s'"`]*)?$/i.test(String(value || '').trim());
}

// shortcut: chemins standards Chrome, pas de lecture du registre App Paths — à ajuster si Chrome est ailleurs
function resolveChromePath() {
  const candidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    process.env.LOCALAPPDATA ? `${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe` : '',
  ];
  for (const c of candidates) {
    if (c && fs.existsSync(c)) return c;
  }
  return 'chrome';
}

// Valeurs passées via variables d'environnement du process enfant, jamais interpolées dans le script PowerShell -> zéro injection shell.
async function startProcessSafe(filePath, argumentList) {
  const script = argumentList
    ? 'Start-Process -FilePath $env:KORTEX_PC_ARG0 -ArgumentList $env:KORTEX_PC_ARG1'
    : 'Start-Process -FilePath $env:KORTEX_PC_ARG0';
  const env = { ...process.env, KORTEX_PC_ARG0: filePath, KORTEX_PC_ARG1: argumentList || '' };
  await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { timeout: 5000, env });
}

async function executeUniversalPcCommand(args) {
  const action = args?.action || '';
  if (['vol_up', 'vol_down', 'vol_mute', 'media_play_pause', 'lock_pc'].includes(action)) {
    return executeHostPcCommand(action);
  }

  if (action === 'open_site') {
    let url = '';
    let label = args.site || '';
    if (args.site === 'youtube_search') {
      const q = String(args.query || '').trim();
      if (!q) return { ok: false, message: 'Terme de recherche YouTube manquant.' };
      url = `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
      label = `recherche « ${q} » sur YouTube`;
    } else if (args.site === 'custom_url') {
      if (!isSafeHttpsUrl(args.query)) return { ok: false, message: 'URL invalide ou non sécurisée (https:// uniquement).' };
      url = String(args.query).trim();
      label = url;
    } else if (PC_COMMAND_SITE_URLS[args.site]) {
      url = PC_COMMAND_SITE_URLS[args.site];
    } else {
      return { ok: false, message: 'Site inconnu.' };
    }
    await startProcessSafe(resolveChromePath(), url);
    pushLog('room', `Site ouvert sur le PC (Chrome) : ${label}`);
    saveStore(store);
    return { ok: true, message: `Site ouvert sur le PC : ${label}.` };
  }

  if (action === 'open_app') {
    if (args.app === 'chrome') {
      await startProcessSafe(resolveChromePath());
      pushLog('room', 'Application lancée sur le PC : chrome');
      saveStore(store);
      return { ok: true, message: 'chrome lancé sur le PC.' };
    }
    const launcher = PC_COMMAND_APP_LAUNCHERS[args.app];
    if (!launcher) return { ok: false, message: 'Application inconnue.' };
    await startProcessSafe(launcher.filePath, launcher.argumentList);
    pushLog('room', `Application lancée sur le PC : ${args.app}`);
    saveStore(store);
    return { ok: true, message: `${args.app} lancé sur le PC.` };
  }

  return { ok: false, message: 'Commande PC inconnue.' };
}

function isPcRelayConnected() {
  return Array.from(sseClients.values()).some((c) => c.role === 'pc_relay');
}

async function setWindowsExactVolume(volumePct) {
  const pct = Math.max(0, Math.min(100, Math.round(Number(volumePct) || 0)));
  const scalar = (pct / 100).toFixed(2);
  const ps = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
  int f(); int g(); int h(); int i();
  int SetMasterVolumeLevelScalar(float fLevel, Guid pguidEventContext);
  int j();
  int GetMasterVolumeLevelScalar(out float pfLevel);
  int k(); int l(); int m(); int n();
  int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, Guid pguidEventContext);
}
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice { int Activate(ref Guid id, int clsCtx, int activationParams, out IAudioEndpointVolume aev); }
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator { int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice endpoint); }
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumeratorComObject {}
public class KortexVol {
  public static void Set(float level) {
    var enumerator = (IMMDeviceEnumerator)(new MMDeviceEnumeratorComObject());
    IMMDevice dev; enumerator.GetDefaultAudioEndpoint(0, 1, out dev);
    var iid = typeof(IAudioEndpointVolume).GUID;
    IAudioEndpointVolume vol; dev.Activate(ref iid, 23, 0, out vol);
    vol.SetMute(false, Guid.Empty);
    vol.SetMasterVolumeLevelScalar(level, Guid.Empty);
  }
}
"@
[KortexVol]::Set(${scalar}f)
`;
  await execFileAsync('powershell.exe', ['-NoProfile', '-Command', ps], { timeout: 5000 });
  currentPcVolumePct = pct;
  pushLog('room', `Volume Windows réglé exactement à ${pct} %.`);
  saveStore(store);
  return { ok: true, volumePct: pct };
}

async function playMusicRequest(query, source = 'youtube') {
  const cleanQ = String(query || '').trim();
  if (!cleanQ) return { ok: false, error: 'Précise le titre ou l’artiste.' };

  if (source === 'spotify') {
    const uri = `spotify:search:${encodeURIComponent(cleanQ)}`;
    await execFileAsync('powershell.exe', ['-NoProfile', '-Command', `Start-Process '${uri}'`], { timeout: 4000 }).catch(() => {});
    pushLog('room', `Musique lancée sur Spotify : ${cleanQ}`);
    saveStore(store);
    return { ok: true, source: 'spotify', query: cleanQ };
  }

  if (source === 'google_home_radio') {
    await castBridge.ensureDiscovered(store.knownCastIps || []);
    const sp = castBridge.devices[0];
    if (!sp) return { ok: false, error: 'Google Home non détecté.' };
    const lower = cleanQ.toLowerCase();
    const chosen = lower.includes('jazz')
      ? { url: 'https://icecast.radiofrance.fr/fipjazz-midfi.mp3', label: 'FIP Jazz' }
      : lower.includes('electro')
        ? { url: 'https://icecast.radiofrance.fr/fipelectro-midfi.mp3', label: 'FIP Electro' }
        : lower.includes('info')
          ? { url: 'https://icecast.radiofrance.fr/franceinfo-midfi.mp3', label: 'France Info' }
          : { url: 'https://icecast.radiofrance.fr/fip-midfi.mp3', label: 'FIP Direct' };
    await castBridge.castAudioUrl(sp.ip, chosen.url, chosen.label, 'audio/mpeg', 'LIVE');
    return { ok: true, source: 'google_home', radio: chosen.label };
  }

  // Default: Resolve top YouTube video ID and auto-play directly on the PC!
  let targetUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(cleanQ)}`;
  let foundVideoId = null;
  try {
    const res = await fetch(targetUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
      signal: AbortSignal.timeout(5000),
    });
    if (res.ok) {
      const html = await res.text();
      const m = html.match(/"videoId":"([a-zA-Z0-9_-]{11})"/);
      if (m?.[1]) {
        foundVideoId = m[1];
        targetUrl = `https://www.youtube.com/watch?v=${foundVideoId}`;
      }
    }
  } catch {
    // fallback to search results page
  }

  await execFileAsync('powershell.exe', ['-NoProfile', '-Command', `Start-Process '${targetUrl}'`], { timeout: 4000 });
  pushLog('room', `Musique lancée sur YouTube : ${cleanQ}${foundVideoId ? ` (${foundVideoId})` : ''}`);
  saveStore(store);
  return { ok: true, source: 'youtube', query: cleanQ, url: targetUrl, directPlay: Boolean(foundVideoId) };
}

async function listWindowsPrinters() {
  try {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-Command', 'Get-Printer | Select-Object Name, PortName, PrinterStatus | ConvertTo-Json -Compress'],
      { timeout: 4500 }
    );
    if (!stdout.trim()) return [];
    const parsed = JSON.parse(stdout.trim());
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    return [];
  }
}

async function controlPrinterTool({ action, fileNameQuery, textToPrint, printerName }) {
  const printers = await listWindowsPrinters();
  const preferred =
    printers.find((p) => printerName && p.Name.toLowerCase().includes(printerName.toLowerCase())) ||
    printers.find((p) => /epson|hp|canon|brother|samsung/i.test(p.Name)) ||
    printers[0];

  if (action === 'list') {
    return { ok: true, printers: printers.map((p) => ({ name: p.Name, port: p.PortName, status: p.PrinterStatus })) };
  }

  if (!preferred) {
    return { ok: false, error: 'Aucune imprimante installée détectée sur le PC.' };
  }

  if (action === 'open_queue') {
    await execFileAsync('rundll32.exe', ['printui.dll,PrintUIEntry', '/o', '/n', preferred.Name], { timeout: 4000 }).catch(() => {});
    pushLog('room', `Fenêtre imprimante ouverte : ${preferred.Name}`);
    saveStore(store);
    return { ok: true, printer: preferred.Name, opened: true };
  }

  if (action === 'print_text' && textToPrint) {
    const safeName = preferred.Name.replace(/'/g, "''");
    const safeText = String(textToPrint).slice(0, 4000).replace(/'/g, "''");
    await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-Command', `'${safeText}' | Out-Printer -Name '${safeName}'`],
      { timeout: 6000 }
    );
    pushLog('room', `Document texte envoyé à l’imprimante ${preferred.Name}.`);
    saveStore(store);
    return { ok: true, printer: preferred.Name, printedChars: safeText.length };
  }

  if (action === 'print_file' && fileNameQuery) {
    const userHome = os.homedir();
    const searchDirs = [
      path.join(userHome, 'Desktop'),
      path.join(userHome, 'Documents'),
      path.join(userHome, 'Downloads'),
      path.dirname(__dirname),
    ].filter((d) => fs.existsSync(d));

    const needle = String(fileNameQuery).toLowerCase().replace(/[^a-z0-9àâçéèêëîïôûùüÿñæœ._-]/gi, '');
    let matchedFile = null;
    for (const dir of searchDirs) {
      try {
        for (const entry of fs.readdirSync(dir)) {
          const full = path.join(dir, entry);
          if (entry.toLowerCase().includes(needle) && fs.statSync(full).isFile()) {
            matchedFile = full;
            break;
          }
        }
      } catch {
        // ignore unreadable dir
      }
      if (matchedFile) break;
    }

    if (!matchedFile) {
      return { ok: false, error: `Aucun fichier correspondant à « ${fileNameQuery} » trouvé sur Bureau, Documents ou Téléchargements.` };
    }

    const safeFile = matchedFile.replace(/'/g, "''");
    const safePrinter = preferred.Name.replace(/'/g, "''");
    await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-Command', `Start-Process -FilePath '${safeFile}' -Verb PrintTo -ArgumentList '"${safePrinter}"' -WindowStyle Hidden`],
      { timeout: 6000 }
    );
    pushLog('room', `Impression lancée sur ${preferred.Name} : ${path.basename(matchedFile)}`);
    saveStore(store);
    return { ok: true, printer: preferred.Name, file: matchedFile };
  }

  return { ok: false, error: 'Action imprimante incomplète.' };
}

async function controlHeaterDevice(turnOn, targetTempC) {
  const hc = store.heaterConfig || {
    name: 'Radiateur Chambre (Bluetooth)',
    mode: 'bluetooth_pending',
    powerOn: false,
    targetTempC: 21,
    webhookOn: '',
    webhookOff: '',
    haEntityId: '',
  };

  const nextTemp = typeof targetTempC === 'number' ? Math.max(15, Math.min(28, Math.round(targetTempC))) : hc.targetTempC;
  hc.powerOn = Boolean(turnOn);
  hc.targetTempC = nextTemp;
  store.heaterConfig = hc;

  if (hc.mode === 'webhook') {
    const url = turnOn ? hc.webhookOn : hc.webhookOff || hc.webhookOn;
    if (url) {
      await fetch(url, { signal: AbortSignal.timeout(4000) }).catch(() => {});
      pushLog('room', `Radiateur (${hc.name}) -> ${turnOn ? `ALLUMÉ (${nextTemp}°C)` : 'ÉTEINT'} via Webhook.`);
      saveStore(store);
      return { ok: true, connected: true, powerOn: turnOn, targetTempC: nextTemp };
    }
  } else if (hc.mode === 'home_assistant' && store.homeAssistant?.baseUrl && hc.haEntityId) {
    const base = store.homeAssistant.baseUrl.replace(/\/$/, '');
    const domain = hc.haEntityId.split('.')[0] || 'climate';
    await fetch(`${base}/api/services/${domain}/${turnOn ? 'turn_on' : 'turn_off'}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${store.homeAssistant.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ entity_id: hc.haEntityId }),
      signal: AbortSignal.timeout(4000),
    }).catch(() => {});
    pushLog('room', `Radiateur (${hc.name}) -> ${turnOn ? `ALLUMÉ (${nextTemp}°C)` : 'ÉTEINT'} via Home Assistant.`);
    saveStore(store);
    return { ok: true, connected: true, powerOn: turnOn, targetTempC: nextTemp };
  }

  pushLog('room', `Commande radiateur enregistrée (${turnOn ? `ON ${nextTemp}°C` : 'OFF'}) — en attente du pont Bluetooth Samsung ou dongle USB.`);
  saveStore(store);
  return {
    ok: false,
    needsBluetoothBridge: true,
    powerOn: turnOn,
    targetTempC: nextTemp,
    message:
      'Le PC n’a pas de puce Bluetooth intégrée. Connecte ton Samsung (Bluetooth intégré) ou indique-moi la marque/appli du radiateur (SmartLife/Tuya/SwitchBot) pour le piloter en direct.',
  };
}

async function triggerWelcomeHomeGreeting() {
  const hh = new Date().getHours();
  const salutation = hh < 18 ? 'Bonjour Gheda' : 'Bonsoir Gheda';
  const w = await fetchFullWeather();
  let greetingText = `${salutation}, content de te revoir dans ta chambre ! Il fait ${w.tempC} degrés dehors. Comment s’est passée ta journée ?`;

  const effectiveKey = getEffectiveGeminiKey();
  if (effectiveKey) {
    try {
      const { GoogleGenAI } = await import('@google/genai');
      const client = new GoogleGenAI({ apiKey: effectiveKey });
      const res = await client.interactions.create({
        model: 'gemini-3.8-flash',
        input: `Gheda vient tout juste de rentrer dans sa chambre (${hh}h, météo ${w.tempC}°C). En tant que Jarvis, accueille-le chaleureusement en 2 phrases courtes naturelles en français (sans emoji) et demande-lui comment s'est passée sa journée.`,
        store: false,
      });
      if (res.output_text?.trim()) greetingText = res.output_text.trim();
    } catch {
      // use warm default greeting
    }
  }

  updateJarvisLiveState({
    phase: 'speaking',
    ipadTab: 'core',
    transcript: 'Arrivée détectée dans la chambre',
    reply: greetingText,
  });

  await castBridge.ensureDiscovered(store.knownCastIps || []);
  const sp = castBridge.devices[0];
  if (sp) {
    await castBridge.speakOnGoogleHome(sp.ip, getLanIp(), PORT, greetingText);
  }
  pushLog('room', `Accueil automatique arrivée chambre : « ${greetingText} »`);
  saveStore(store);

  // Open remote listening right after greeting so Gheda can answer Jarvis about their day!
  setTimeout(() => {
    updateJarvisLiveState({
      remoteListenSeq: (liveJarvisState.remoteListenSeq || 0) + 1,
      phase: 'listening',
      transcript: 'Raconte ta journée à Jarvis...',
    });
  }, 5500);

  return { ok: true, greeting: greetingText };
}

// Automatic Wi-Fi Phone Presence Watcher (greets Gheda automatically when returning to the bedroom!)
let trackedPhoneWasAwaySince = null;
setInterval(async () => {
  const pc = store.presenceConfig;
  if (!pc?.enabled || !pc.trackedPhoneIp) return;
  try {
    const { stdout } = await execFileAsync('ping', ['-n', '1', '-w', '600', pc.trackedPhoneIp], { timeout: 2000 }).catch(() => ({ stdout: '' }));
    const isPresent = /TTL=/i.test(stdout);
    if (isPresent) {
      if (trackedPhoneWasAwaySince) {
        const awayMin = (Date.now() - trackedPhoneWasAwaySince) / 60000;
        trackedPhoneWasAwaySince = null;
        if (awayMin >= (pc.awayMinutesThreshold || 10)) {
          await triggerWelcomeHomeGreeting();
        }
      }
      store.presenceConfig.lastSeenAt = new Date().toISOString();
    } else if (!trackedPhoneWasAwaySince) {
      trackedPhoneWasAwaySince = Date.now();
    }
  } catch {
    // ignore ping error
  }
}, 25 * 1000);

function sendUdpPacket(ip, port, payloadObj) {
  return new Promise((resolve) => {
    const client = dgram.createSocket('udp4');
    const buf = Buffer.from(JSON.stringify(payloadObj));
    client.send(buf, port, ip, () => {
      client.close();
      resolve(true);
    });
    setTimeout(() => {
      try {
        client.close();
      } catch {
        // ignore
      }
      resolve(false);
    }, 800);
  });
}

async function controlSmartDevice(device, { powerOn, brightness }) {
  const nextPower = typeof powerOn === 'boolean' ? powerOn : !device.powerOn;
  const nextBri = typeof brightness === 'number' ? brightness : device.brightness ?? 80;

  try {
    if (device.protocol === 'wiz_udp' && device.ip) {
      await sendUdpPacket(device.ip, 38899, {
        method: 'setPilot',
        params: { state: nextPower, dimming: Math.max(10, nextBri) },
      });
    } else if (device.protocol === 'govee_udp' && device.ip) {
      await sendUdpPacket(device.ip, 4003, {
        msg: { cmd: 'turn', data: { value: nextPower ? 1 : 0 } },
      });
      if (nextPower) {
        await sendUdpPacket(device.ip, 4003, {
          msg: { cmd: 'brightness', data: { value: Math.max(1, nextBri) } },
        });
      }
    } else if (device.protocol === 'wled_http' && device.ip) {
      await fetch(`http://${device.ip}/json/state`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ on: nextPower, bri: Math.round((nextBri / 100) * 255) }),
        signal: AbortSignal.timeout(2500),
      });
    } else if (device.protocol === 'shelly_http' && device.ip) {
      await fetch(`http://${device.ip}/rpc/Switch.Set?id=0&on=${nextPower}`, {
        signal: AbortSignal.timeout(2500),
      });
    } else if (device.protocol === 'home_assistant' && store.homeAssistant?.baseUrl && device.haEntityId) {
      const base = store.homeAssistant.baseUrl.replace(/\/$/, '');
      const domain = device.haEntityId.split('.')[0] || 'homeassistant';
      const service = nextPower ? 'turn_on' : 'turn_off';
      await fetch(`${base}/api/services/${domain}/${service}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${store.homeAssistant.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ entity_id: device.haEntityId }),
        signal: AbortSignal.timeout(3500),
      });
    } else if (device.protocol === 'webhook') {
      const targetUrl = nextPower ? device.webhookOn : device.webhookOff || device.webhookOn;
      if (targetUrl) await fetch(targetUrl, { signal: AbortSignal.timeout(3500) });
    }
  } catch {
    // keep local state updated
  }

  store.roomDevices = store.roomDevices.map((d) =>
    d.id === device.id ? { ...d, powerOn: nextPower, brightness: nextBri } : d
  );
  pushLog('room', `${device.name} -> ${nextPower ? `ON (${nextBri}%)` : 'OFF'}`);
  saveStore(store);
}

async function fetchLiveWebSignals() {
  const signals = [];
  const [hnRes, ghRes, redditRes, redditEntRes] = await Promise.allSettled([
    fetch('https://hn.algolia.com/api/v1/search_by_date?tags=show_hn&hitsPerPage=8', {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(7000),
    }),
    fetch(
      'https://api.github.com/search/repositories?q=topic:micro-saas+OR+topic:ai-agent&sort=updated&order=desc&per_page=6',
      {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Kortex-Room-Agent/3.0' },
        signal: AbortSignal.timeout(7000),
      }
    ),
    fetch('https://www.reddit.com/r/SaaS/hot.json?limit=5', {
      headers: { 'User-Agent': 'KortexRoomOS/3.0' },
      signal: AbortSignal.timeout(7000),
    }),
    fetch('https://www.reddit.com/r/microsaas/hot.json?limit=5', {
      headers: { 'User-Agent': 'KortexRoomOS/3.0' },
      signal: AbortSignal.timeout(7000),
    }),
  ]);

  if (hnRes.status === 'fulfilled' && hnRes.value.ok) {
    const data = await hnRes.value.json();
    for (const hit of (data.hits || []).slice(0, 5)) {
      if (!hit.title) continue;
      signals.push({
        source: 'Show HN',
        title: hit.title.replace(/^Show HN:\s*/i, '').trim(),
        url: hit.url || `https://news.ycombinator.com/item?id=${hit.objectID}`,
        points: hit.points || 1,
        createdAt: hit.created_at,
      });
    }
  }

  if (ghRes.status === 'fulfilled' && ghRes.value.ok) {
    const data = await ghRes.value.json();
    for (const repo of (data.items || []).slice(0, 4)) {
      signals.push({
        source: 'GitHub',
        title: `${repo.name} — ${repo.description || 'Outil open-source récent'}`,
        url: repo.html_url,
        points: repo.stargazers_count || 10,
        createdAt: repo.updated_at,
      });
    }
  }

  for (const [label, rRes] of [
    ['Reddit r/SaaS', redditRes],
    ['Reddit r/microsaas', redditEntRes],
  ]) {
    if (rRes.status === 'fulfilled' && rRes.value.ok) {
      const data = await rRes.value.json();
      for (const item of (data?.data?.children || []).slice(0, 3)) {
        const post = item?.data;
        if (!post?.title || post.stickied) continue;
        signals.push({
          source: label,
          title: post.title,
          url: `https://www.reddit.com${post.permalink}`,
          points: post.ups || 1,
          createdAt: new Date((post.created_utc || Date.now() / 1000) * 1000).toISOString(),
        });
      }
    }
  }

  return signals;
}

function buildCompleteMasterPromptFromSignal(cleanTitle, nicheFocus, sourceUrl) {
  const focusLine = nicheFocus ? `spécialisé sur la niche "${nicheFocus}"` : 'adapté au marché francophone';
  return `Tu es un architecte SaaS full-stack senior. Construis le MVP complet prêt pour la production en 48h inspiré du signal validé "${cleanTitle}" (${sourceUrl}), ${focusLine}.

1. DESIGN MATÉRIEL SOBRE (ZÉRO SLOP IA) :
- Palette ardoise mate (#111317) / pierre chaude (#EBE7DF), typographie nette, aucun emoji ni bouton criard.
- Interface centrée sur UNE action principale délivrant un résultat concret en moins de 15 secondes dès l'arrivée.

2. ARCHITECTURE TECHNIQUE COMPLÈTE (SPRINT 48H) :
- Frontend React + TypeScript + Backend Node/REST avec persistance locale/SQLite.
- Essai immédiat sans carte bancaire (1 utilisation offerte) suivi d'un Paywall Stripe clair à 29€/mois.
- Export propre des livrables (PDF / Lien partageable / CSV) et historique client.
- Landing page haute conversion alignée sur l'accroche vidéo TikTok.

3. QUALITÉ :
- Zéro bouton factice, 0 erreur TypeScript et 0 warning au lint.`;
}

function synthesizeCompleteVenture(sig, idx, nicheFocus) {
  const cleanTitle = sig.title.slice(0, 80);
  const title = nicheFocus ? `SaaS ${nicheFocus.toUpperCase()} — ${cleanTitle}` : ` Opportunité Web — ${cleanTitle}`.trim();

  return {
    id: `live-${Date.now()}-${idx}`,
    title,
    category: nicheFocus ? `Verticale ${nicheFocus}` : 'Détection Live Web',
    score: Math.min(89, 80 + ((sig.points || 4) % 9)),
    status: 'ready_for_review',
    approvedAt: null,
    provenBenchmark: `Signal actif sur ${sig.source} (${sig.points} interactions)`,
    mrrPotential: '2 500 € – 7 500 € / mois',
    priceEur: 29,
    pricing: '29 € / mois',
    problem: `Ce besoin émerge aujourd'hui côté anglophone (« ${cleanTitle} »), sans équivalent francophone simple.`,
    solution: `Construire en 48h un micro-outil focalisé sur la fonctionnalité principale et distribué via TikTok organique.`,
    whyItWorks: `Demande prouvée en temps réel sans budget publicitaire.`,
    tiktokScripts: [
      {
        angle: 'Démonstration écran 12s',
        script: `0-3s : « Cet outil vient de sortir aux US, j'ai codé la version française en 48h ». 3-12s : Résolution du problème en direct à l'écran.`,
      },
    ],
    sprintTasks: buildDefaultSprintTasks(title),
    masterPrompt: buildCompleteMasterPromptFromSignal(cleanTitle, nicheFocus, sig.url),
    sourceLabel: `${sig.source} (${sig.points} pts)`,
    sourceUrl: sig.url,
    detectedAt: new Date().toISOString(),
    saved: false,
  };
}

async function runBusinessRadarScan({ geminiApiKey = '', nicheFocus = '' } = {}) {
  if (isScanning) return store;
  isScanning = true;
  try {
    const signals = await fetchLiveWebSignals();
    let newVentures = [];

    const apiKey = (geminiApiKey || process.env.GEMINI_API_KEY || '').trim();
    if (apiKey && signals.length > 0) {
      try {
        const { GoogleGenAI } = await import('@google/genai');
        const client = new GoogleGenAI({ apiKey });
        const rawList = signals
          .slice(0, 8)
          .map((s, i) => `${i + 1}. [${s.source}] ${s.title} (${s.url})`)
          .join('\n');

        const interaction = await client.interactions.create({
          model: 'gemini-3.8-flash',
          input: `Chasseur de Micro-SaaS rentables (benchmarks Stripe vérifiés + TikTok organic).
Signaux web en direct :
${rawList}
${nicheFocus ? `Secteur ciblé : ${nicheFocus}` : ''}

Prépare 2 dossiers complets PRÊTS À LANCER EN 48H avec priceEur entier (ex: 29), scripts TikTok et masterPrompt complet (>120 mots).`,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                ventures: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      title: { type: 'string' },
                      category: { type: 'string' },
                      score: { type: 'integer' },
                      provenBenchmark: { type: 'string' },
                      mrrPotential: { type: 'string' },
                      priceEur: { type: 'integer' },
                      pricing: { type: 'string' },
                      problem: { type: 'string' },
                      solution: { type: 'string' },
                      whyItWorks: { type: 'string' },
                      tiktokHook1: { type: 'string' },
                      tiktokHook2: { type: 'string' },
                      masterPrompt: { type: 'string' },
                      sourceLabel: { type: 'string' },
                      sourceUrl: { type: 'string' },
                    },
                    required: [
                      'title',
                      'category',
                      'score',
                      'provenBenchmark',
                      'mrrPotential',
                      'priceEur',
                      'pricing',
                      'problem',
                      'solution',
                      'whyItWorks',
                      'tiktokHook1',
                      'tiktokHook2',
                      'masterPrompt',
                      'sourceLabel',
                      'sourceUrl',
                    ],
                  },
                },
              },
              required: ['ventures'],
            },
          },
          store: false,
        });

        if (interaction.output_text) {
          const parsed = JSON.parse(interaction.output_text);
          if (Array.isArray(parsed.ventures)) {
            newVentures = parsed.ventures.map((v, idx) => ({
              id: `ai-${Date.now()}-${idx}`,
              title: v.title,
              category: v.category,
              score: v.score,
              status: 'ready_for_review',
              approvedAt: null,
              provenBenchmark: v.provenBenchmark,
              mrrPotential: v.mrrPotential,
              priceEur: v.priceEur || 29,
              pricing: v.pricing,
              problem: v.problem,
              solution: v.solution,
              whyItWorks: v.whyItWorks,
              tiktokScripts: [
                { angle: 'Format TikTok #1', script: v.tiktokHook1 },
                { angle: 'Format TikTok #2', script: v.tiktokHook2 },
              ],
              sprintTasks: buildDefaultSprintTasks(v.title),
              masterPrompt: v.masterPrompt,
              sourceLabel: v.sourceLabel,
              sourceUrl: v.sourceUrl,
              detectedAt: new Date().toISOString(),
              saved: false,
            }));
          }
        }
      } catch {
        // fallback local synthesis
      }
    }

    if (newVentures.length === 0 && signals.length > 0) {
      newVentures = signals.slice(0, 2).map((sig, idx) => synthesizeCompleteVenture(sig, idx, nicheFocus));
    }

    const approved = store.ideas.filter((i) => i.status === 'approved_sprint');
    const rest = [...newVentures, ...store.ideas.filter((i) => i.status !== 'approved_sprint')];

    const seen = new Set();
    const deduped = [];
    for (const item of [...approved, ...rest]) {
      if (!seen.has(item.title)) {
        seen.add(item.title);
        deduped.push(item);
      }
    }

    deduped.sort((a, b) => {
      if (a.status === 'approved_sprint' && b.status !== 'approved_sprint') return -1;
      if (b.status === 'approved_sprint' && a.status !== 'approved_sprint') return 1;
      return (b.score || 0) - (a.score || 0);
    });

    store = {
      ...store,
      ideas: deduped.slice(0, 18),
      rawSignals: signals.slice(0, 14),
      lastScanAt: new Date().toISOString(),
      scanCount: (store.scanCount || 0) + 1,
    };
    pushLog(
      'radar',
      `Cycle de veille #${store.scanCount} terminé : ${signals.length} signaux web analysés${nicheFocus ? ` (focus: ${nicheFocus})` : ''}.`
    );
    saveStore(store);
    return store;
  } finally {
    isScanning = false;
  }
}

async function fetchFullWeather(lat = '48.8566', lon = '2.3522') {
  try {
    const wRes = await fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m&hourly=temperature_2m,precipitation_probability,weather_code&forecast_days=2&timezone=auto`,
      { signal: AbortSignal.timeout(5000) }
    );
    const wData = await wRes.json();
    const nowHourIso = new Date().toISOString().slice(0, 13);
    const times = wData?.hourly?.time || [];
    const temps = wData?.hourly?.temperature_2m || [];
    const rains = wData?.hourly?.precipitation_probability || [];
    const codes = wData?.hourly?.weather_code || [];

    const nowLocalHour = new Date().getHours();
    let startIdx = times.findIndex((t) => {
      const hh = Number(String(t).slice(11, 13));
      return hh >= nowLocalHour;
    });
    if (startIdx < 0) startIdx = 0;

    const hourly = [];
    for (let i = startIdx; i < Math.min(times.length, startIdx + 6); i++) {
      hourly.push({
        hour: `${String(times[i]).slice(11, 13)}h`,
        tempC: Math.round(temps[i] ?? 14),
        rainPct: Math.round(rains[i] ?? 0),
        weatherCode: codes[i] ?? 1,
      });
    }

    return {
      tempC: Math.round(wData?.current?.temperature_2m ?? 14),
      feelsLikeC: Math.round(wData?.current?.apparent_temperature ?? 13),
      windKmh: Math.round(wData?.current?.wind_speed_10m ?? 10),
      weatherCode: wData?.current?.weather_code ?? 1,
      hourly,
      fetchedAt: nowHourIso,
    };
  } catch {
    return {
      tempC: 14,
      feelsLikeC: 13,
      windKmh: 9,
      weatherCode: 1,
      hourly: [
        { hour: '08h', tempC: 12, rainPct: 10, weatherCode: 1 },
        { hour: '10h', tempC: 14, rainPct: 15, weatherCode: 2 },
        { hour: '12h', tempC: 16, rainPct: 20, weatherCode: 2 },
        { hour: '14h', tempC: 17, rainPct: 10, weatherCode: 1 },
        { hour: '16h', tempC: 16, rainPct: 15, weatherCode: 2 },
        { hour: '18h', tempC: 14, rainPct: 25, weatherCode: 3 },
      ],
    };
  }
}

async function speakBriefingOnGoogleHome(explicitIp) {
  await castBridge.ensureDiscovered(store.knownCastIps || []);
  const targetIp = explicitIp || castBridge.devices[0]?.ip;
  if (!targetIp) return false;
  const now = new Date();
  const hh = now.getHours();
  const mm = String(now.getMinutes()).padStart(2, '0');
  const greet = hh < 18 ? 'Bonjour Gheda' : 'Bonsoir Gheda';
  const openTasks = (store.roomNotes || []).filter((n) => !n.done).length;
  const topIdea = store.ideas?.[0]?.title?.split('—')[0]?.trim() || 'ton prochain projet';
  const aura = store.auraHealth || DEFAULT_AURA_HEALTH;
  const weather = await fetchFullWeather();
  const maxRain = Math.max(0, ...(weather.hourly || []).map((h) => h.rainPct || 0));
  const rainNote = maxRain >= 40 ? `Attention, ${maxRain} pour cent de risque de pluie dans les prochaines heures. ` : '';
  const speech = `${greet}. Il est ${hh} heures ${mm}. Il fait ${weather.tempC} degrés dehors. ${rainNote}Côté Aura Fitbit, ta récupération est à ${aura.recoveryPct} pour cent, sommeil ${aura.sleepHours} et énergie ${aura.energyPct} pour cent. Tu as ${openTasks} tâches en cours et ton dossier numéro un prêt en 48 heures est ${topIdea}.`;
  await castBridge.speakOnGoogleHome(targetIp, getLanIp(), PORT, speech);
  pushLog('room', 'Briefing vocal complet (Météo + Aura Fitbit + SaaS) diffusé sur Google Home.');
  return true;
}

async function runProgressiveWakeupOnGoogleHome(explicitIp) {
  await castBridge.ensureDiscovered(store.knownCastIps || []);
  const targetIp = explicitIp || castBridge.devices[0]?.ip;
  if (!targetIp) return false;
  pushLog('room', 'Réveil progressif Google Home lancé (montée douce 15% -> 55% + briefing).');
  saveStore(store);

  void (async () => {
    try {
      await castBridge.setVolume(targetIp, 15, false);
      await castBridge.castAudioUrl(targetIp, 'https://icecast.radiofrance.fr/fip-midfi.mp3', 'Réveil Progressif FIP', 'audio/mpeg', 'LIVE');
      for (const vol of [25, 38, 52]) {
        await new Promise((r) => setTimeout(r, 4000));
        await castBridge.setVolume(targetIp, vol, false);
        broadcastSseUpdate();
      }
      await new Promise((r) => setTimeout(r, 2500));
      await speakBriefingOnGoogleHome(targetIp);
    } catch {
      // ignore background wakeup error
    }
  })();
  return true;
}

async function toggleGamingMode(forceState) {
  const next = typeof forceState === 'boolean' ? forceState : !store.gamingMode;
  store.gamingMode = next;
  if (next) {
    store.ipadDimLevel = 45;
    store.activeScene = 'stealth';
    store.doorPanel = {
      preset: 'recording',
      headline: 'EN PARTIE GAMING — NE PAS DÉRANGER',
      subline: 'Manette DualSense active • Session en cours',
      announceOnChange: false,
      lastIntercomAlert: null,
      lastReply: null,
    };
    for (const d of store.roomDevices.filter((x) => x.category === 'light')) {
      await controlSmartDevice(d, { powerOn: true, brightness: 25 });
    }
    if (castBridge.devices[0]?.ip) {
      await castBridge.stopPlayback(castBridge.devices[0].ip).catch(() => {});
    }
    pushLog('room', 'Mode Gaming activé : panneau porte occupé, iPad tamisé à 45 % et Google Home coupé.');
  } else {
    store.ipadDimLevel = 100;
    store.doorPanel = { ...DEFAULT_DOOR_PANEL };
    pushLog('room', 'Mode Gaming terminé : chambre remise en mode normal.');
  }
  saveStore(store);
  return next;
}

function setSleepTimer(minutes) {
  const mins = Number(minutes) || 0;
  if (mins <= 0) {
    store.sleepTimerEndsAt = null;
    pushLog('room', 'Minuterie d’extinction (Sleep Timer) annulée.');
    saveStore(store);
    return;
  }
  store.sleepTimerEndsAt = new Date(Date.now() + mins * 60 * 1000).toISOString();
  pushLog('room', `Sleep Timer armé : extinction automatique de la chambre dans ${mins} min.`);
  saveStore(store);
}

function scaffoldVentureProject(idea) {
  if (!idea) return null;
  const slug = String(idea.title || idea.id)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .split('—')[0]
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 34) || idea.id;

  const targetDir = path.join(path.dirname(__dirname), `saas-${slug}`);
  if (!fs.existsSync(targetDir)) {
    fs.mkdirSync(targetDir, { recursive: true });
  }

  const briefMd = `# ${idea.title}

- **Catégorie** : ${idea.category}
- **Score** : ${idea.score}/100
- **Benchmark prouvé** : ${idea.provenBenchmark}
- **Potentiel MRR** : ${idea.mrrPotential}
- **Tarification** : ${idea.pricing}

## Problème
${idea.problem}

## Solution 48h
${idea.solution}

## Pourquoi ça convertit
${idea.whyItWorks}

## Plan Sprint 48h
${(idea.sprintTasks || []).map((t) => `- [${t.done ? 'x' : ' '}] **Jour ${t.day} — ${t.title}** : ${t.detail}`).join('\n')}
`;

  const scriptsMd = `# Scripts TikTok / Reels — ${idea.title}\n\n${(idea.tiktokScripts || [])
    .map((s, idx) => `## Script ${idx + 1} — ${s.angle}\n\n${s.script}`)
    .join('\n\n')}\n`;

  const cleanBrand = String(idea.title).split('—')[0].trim();
  const landingHtml = `<!doctype html>
<html lang="fr">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${cleanBrand} — ${idea.category}</title>
<style>
  :root { color-scheme: light dark; font-family: -apple-system, BlinkMacSystemFont, Inter, sans-serif; line-height: 1.5; }
  body { margin: 0; background: #111317; color: #e8e4dc; }
  .wrap { max-width: 860px; margin: 0 auto; padding: 4rem 1.5rem; }
  .tag { font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.08em; color: #9ea4b0; }
  h1 { font-size: clamp(2rem, 1.4rem + 3vw, 3.2rem); line-height: 1.1; letter-spacing: -0.03em; margin: 0.8rem 0 1rem; }
  p.lead { font-size: 1.12rem; color: #9ea4b0; max-width: 60ch; }
  .cta { display: inline-block; margin-top: 1.5rem; background: #e8e4dc; color: #111317; padding: 0.85rem 1.5rem; border-radius: 10px; font-weight: 700; text-decoration: none; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 1rem; margin-top: 3rem; }
  .card { background: #171a20; border: 1px solid rgba(232,228,220,0.1); border-radius: 16px; padding: 1.4rem; }
</style>
</head>
<body>
  <main class="wrap">
    <div class="tag">${idea.category}</div>
    <h1>${idea.title}</h1>
    <p class="lead">${idea.solution}</p>
    <a class="cta" href="#start">Essayer gratuitement — puis ${idea.pricing}</a>
    <section class="grid">
      <div class="card"><strong>Le problème résolu</strong><p>${idea.problem}</p></div>
      <div class="card"><strong>Pourquoi ça marche</strong><p>${idea.whyItWorks}</p></div>
      <div class="card"><strong>Tarif clair</strong><p>${idea.pricing}</p></div>
    </section>
  </main>
</body>
</html>`;

  fs.writeFileSync(path.join(targetDir, 'MASTER-PROMPT.md'), `${idea.masterPrompt}\n`, 'utf8');
  fs.writeFileSync(path.join(targetDir, 'BRIEF-48H.md'), briefMd, 'utf8');
  fs.writeFileSync(path.join(targetDir, 'SCRIPTS-TIKTOK.md'), scriptsMd, 'utf8');
  fs.writeFileSync(path.join(targetDir, 'landing-page.html'), landingHtml, 'utf8');

  store.ideas = store.ideas.map((item) =>
    item.id === idea.id ? { ...item, scaffoldPath: targetDir } : item
  );
  pushLog('radar', `Dossier projet 48h généré sur disque : ${targetDir}`);
  saveStore(store);
  return targetDir;
}

async function forgeVentureIdea(rawIdea, niche = 'SaaS Sur-Mesure', priceEurInput = 29, geminiApiKey = '') {
  const cleanIdea = String(rawIdea || '').trim();
  const priceEur = Math.max(5, Math.min(299, Number(priceEurInput) || 29));

  let forged = {
    id: `forged-${Date.now()}`,
    title: cleanIdea.length > 78 ? `${cleanIdea.slice(0, 75)}...` : cleanIdea,
    category: niche,
    score: 95,
    status: 'ready_for_review',
    approvedAt: null,
    provenBenchmark: `Dossier forgé sur-mesure (${priceEur} €/mois • Seuil 3k€/m = ${Math.ceil(3000 / priceEur)} clients)`,
    mrrPotential: `${(priceEur * 80).toLocaleString('fr-FR')} € – ${(priceEur * 250).toLocaleString('fr-FR')} € / mois`,
    priceEur,
    pricing: `${priceEur} € / mois`,
    problem: `Les utilisateurs dans « ${niche} » perdent du temps sur ce point précis : ${cleanIdea}, faute d'un outil simple et rapide en français.`,
    solution: `Construire un MVP ultra-focalisé délivrant le résultat principal de « ${cleanIdea} » en moins de 15 secondes, avec interface matérielle sobre et abonnement Stripe.`,
    whyItWorks: `Positionnement clair, démonstration visuelle immédiate en vidéo courte TikTok/Reels et marges >90 %.`,
    tiktokScripts: [
      {
        angle: 'Démo 12 secondes avant/après',
        script: `0-3s : « Regarde l'outil que j'ai codé en 48h pour ${cleanIdea} ». 3-12s : Démonstration directe à l'écran sans blabla + résultat instantané.`,
      },
      {
        angle: 'Build in public depuis ma chambre',
        script: `« Jour 1/2 : Je transforme cette idée (${cleanIdea}) en vrai SaaS fonctionnel depuis mon bureau. Lien en bio pour tester gratuitement. »`,
      },
    ],
    sprintTasks: buildDefaultSprintTasks(cleanIdea.slice(0, 40)),
    masterPrompt: buildCompleteMasterPromptFromSignal(cleanIdea, niche, 'Capture Vocale / Studio Kortex'),
    sourceLabel: 'Forgé depuis Kortex / Jarvis',
    sourceUrl: 'http://localhost:5174',
    detectedAt: new Date().toISOString(),
    saved: true,
  };

  const apiKey = (geminiApiKey || process.env.GEMINI_API_KEY || '').trim();
  if (apiKey) {
    try {
      const { GoogleGenAI } = await import('@google/genai');
      const client = new GoogleGenAI({ apiKey });
      const interaction = await client.interactions.create({
        model: 'gemini-3.8-flash',
        input: `Transforme cette idée brute de fondateur en dossier SaaS 48h ultra-complet et actionnable : "${cleanIdea}" (Secteur: ${niche}, Prix cible: ${priceEur}€/mois). Génère un titre accrocheur, problème, solution 48h, 2 scripts TikTok concrets et un Master Prompt architecte complet (>140 mots).`,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              problem: { type: 'string' },
              solution: { type: 'string' },
              whyItWorks: { type: 'string' },
              tiktok1: { type: 'string' },
              tiktok2: { type: 'string' },
              masterPrompt: { type: 'string' },
            },
            required: ['title', 'problem', 'solution', 'whyItWorks', 'tiktok1', 'tiktok2', 'masterPrompt'],
          },
        },
        store: false,
      });
      if (interaction.output_text) {
        const p = JSON.parse(interaction.output_text);
        forged = {
          ...forged,
          title: p.title,
          problem: p.problem,
          solution: p.solution,
          whyItWorks: p.whyItWorks,
          tiktokScripts: [
            { angle: 'Hook TikTok #1', script: p.tiktok1 },
            { angle: 'Hook TikTok #2', script: p.tiktok2 },
          ],
          masterPrompt: p.masterPrompt,
        };
      }
    } catch {
      // use structured local forged dossier
    }
  }

  store.ideas = [forged, ...store.ideas].slice(0, 22);
  pushLog('radar', `Nouveau dossier 48h forgé : ${forged.title}`);
  saveStore(store);
  return forged;
}

function setSynchronizedFocusTimer(minutes) {
  const mins = Number(minutes) || 0;
  if (mins <= 0) {
    store.focusEndsAt = null;
    if (store.doorPanel?.preset === 'deep_work') {
      store.doorPanel = { ...DEFAULT_DOOR_PANEL };
    }
    pushLog('room', 'Minuteur Deep Work arrêté sur tous les écrans.');
    saveStore(store);
    return;
  }
  store.focusEndsAt = new Date(Date.now() + mins * 60 * 1000).toISOString();
  store.activeScene = 'deep_work';
  store.doorPanel = {
    preset: 'deep_work',
    headline: 'CONCENTRATION — NE PAS DÉRANGER',
    subline: `Session Deep Work ${mins} min en cours`,
    announceOnChange: false,
    lastIntercomAlert: store.doorPanel?.lastIntercomAlert || null,
    lastReply: null,
  };
  pushLog('room', `Deep Work synchronisé (${mins} min) sur PC, iPad mural et porte.`);
  saveStore(store);
}

async function executeRoutine(rt) {
  pushLog('room', `Routine exécutée : ${rt.name}`);
  if (rt.presetType === 'morning_wakeup') {
    store.ipadDimLevel = 100;
    store.activeScene = 'morning_launch';
    store.doorPanel = { ...DEFAULT_DOOR_PANEL };
    void runBusinessRadarScan();
    for (const d of store.roomDevices.filter((x) => x.category === 'light')) {
      await controlSmartDevice(d, { powerOn: true, brightness: 90 });
    }
    void speakBriefingOnGoogleHome();
  } else if (rt.presetType === 'night_shutdown') {
    store.ipadDimLevel = 22;
    store.activeScene = 'night_chill';
    store.focusEndsAt = null;
    store.doorPanel = {
      preset: 'sleeping',
      headline: 'REPOS EN COURS — SILENCE',
      subline: 'Extinction nuit activée • Ne pas frapper',
      announceOnChange: false,
    };
    await executeHostPcCommand('screen_off').catch(() => {});
    for (const d of store.roomDevices.filter((x) => x.category === 'light' || x.category === 'plug')) {
      await controlSmartDevice(d, { powerOn: false });
    }
    if (castBridge.devices[0]?.ip) {
      await castBridge.stopPlayback(castBridge.devices[0].ip).catch(() => {});
    }
  } else if (rt.presetType === 'radar_brief') {
    void runBusinessRadarScan();
  }
  saveStore(store);
}

// Synchronized Focus Timer + Sleep Timer Expiration Watcher + Intercom Reply Auto-Clear
setInterval(() => {
  let dirty = false;
  if (store.focusEndsAt && Date.now() >= new Date(store.focusEndsAt).getTime()) {
    store.focusEndsAt = null;
    if (store.doorPanel?.preset === 'deep_work') {
      store.doorPanel = { ...DEFAULT_DOOR_PANEL };
    }
    pushLog('room', 'Session Deep Work terminée — panneau porte remis en Entrée libre.');
    if (castBridge.devices[0]?.ip) {
      void castBridge.speakOnGoogleHome(
        castBridge.devices[0].ip,
        getLanIp(),
        PORT,
        'Session Deep Work terminée. Bravo, tu peux faire une pause.'
      );
    }
    dirty = true;
  }
  if (store.sleepTimerEndsAt && Date.now() >= new Date(store.sleepTimerEndsAt).getTime()) {
    store.sleepTimerEndsAt = null;
    const nightRt = (store.routines || []).find((r) => r.presetType === 'night_shutdown') || {
      name: 'Extinction Sleep Timer',
      presetType: 'night_shutdown',
    };
    void executeRoutine(nightRt);
    dirty = true;
  }
  if (store.doorPanel?.lastReply?.at) {
    const ageMs = Date.now() - new Date(store.doorPanel.lastReply.at).getTime();
    if (ageMs > 90 * 1000) {
      store.doorPanel = { ...store.doorPanel, lastReply: null };
      dirty = true;
    }
  }
  if (dirty) saveStore(store);
}, 5 * 1000);

// Minute-by-minute Room Automation Routine Scheduler + Automatic iPad Day/Night Dimmer!
setInterval(async () => {
  const now = new Date();
  const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const todayStr = now.toISOString().slice(0, 10);

  if (store.autoNightDimmer !== false) {
    if (hhmm === '23:00' && store.lastAutoDimSlot !== `${todayStr}-night`) {
      store.lastAutoDimSlot = `${todayStr}-night`;
      store.ipadDimLevel = 25;
      pushLog('room', 'Variateur auto nuit : luminosité iPad mural baissée à 25 %.');
      saveStore(store);
    } else if (hhmm === '07:00' && store.lastAutoDimSlot !== `${todayStr}-day`) {
      store.lastAutoDimSlot = `${todayStr}-day`;
      store.ipadDimLevel = 100;
      pushLog('room', 'Variateur auto jour : luminosité iPad mural rétablie à 100 %.');
      saveStore(store);
    }
  }

  for (const rt of store.routines || []) {
    if (!rt.enabled || rt.timeHHMM !== hhmm || rt.lastTriggeredDate === todayStr) continue;
    rt.lastTriggeredDate = todayStr;
    await executeRoutine(rt);
  }
}, 30 * 1000);

async function executeJarvisToolCall(name, args, clientEffect) {
  if (name === 'pc_command') {
    if (process.env.RENDER) {
      if (!isPcRelayConnected()) {
        return { ok: false, message: 'Le PC de la chambre semble hors ligne (éteint ou Watchdog arrêté) : commande impossible à relayer.' };
      }
      updateJarvisLiveState({ pendingPcCommand: { ...args, requestedAt: Date.now() } });
      return { ok: true, message: 'Commande relayée vers le PC de la chambre.' };
    }
    return await executeUniversalPcCommand(args);
  }

  if (name === 'control_pc') {
    if (args.action === 'set_volume' && typeof args.volumePct === 'number') {
      return await setWindowsExactVolume(args.volumePct);
    }
    return await executeHostPcCommand(args.action);
  }

  if (name === 'control_google_home') {
    await castBridge.ensureDiscovered(store.knownCastIps || []);
    const speaker = castBridge.devices[0];
    if (!speaker) return { ok: false, error: 'Enceinte Google Home non détectée sur le Wi-Fi.' };
    if (args.action === 'volume' && typeof args.volumePct === 'number') {
      await castBridge.setVolume(speaker.ip, args.volumePct);
      broadcastSseUpdate();
      return { ok: true, speaker: speaker.name, volumePct: args.volumePct };
    }
    if (args.action === 'speak' && args.text) {
      await castBridge.speakOnGoogleHome(speaker.ip, getLanIp(), PORT, args.text);
      return { ok: true, spoken: args.text };
    }
    if (args.action === 'ambient') {
      const wavName = args.kind === 'night_rain' ? 'night_rain.wav' : 'brown_focus.wav';
      await castBridge.castAudioUrl(speaker.ip, `http://${getLanIp()}:${PORT}/api/cast-audio/${wavName}`, wavName);
      return { ok: true, ambient: wavName };
    }
    if (args.action === 'radio') {
      const radios = {
        fip: { url: 'https://icecast.radiofrance.fr/fip-midfi.mp3', label: 'FIP Direct' },
        fip_electro: { url: 'https://icecast.radiofrance.fr/fipelectro-midfi.mp3', label: 'FIP Electro' },
        fip_jazz: { url: 'https://icecast.radiofrance.fr/fipjazz-midfi.mp3', label: 'FIP Jazz' },
        franceinfo: { url: 'https://icecast.radiofrance.fr/franceinfo-midfi.mp3', label: 'France Info' },
      };
      const chosen = radios[args.station] || radios.fip;
      await castBridge.castAudioUrl(speaker.ip, chosen.url, chosen.label, 'audio/mpeg', 'LIVE');
      return { ok: true, radio: chosen.label };
    }
    if (args.action === 'briefing') {
      await speakBriefingOnGoogleHome(speaker.ip);
      return { ok: true, briefing: true };
    }
    if (args.action === 'progressive_wakeup') {
      await runProgressiveWakeupOnGoogleHome(speaker.ip);
      return { ok: true, progressiveWakeup: true };
    }
    if (args.action === 'stop') {
      await castBridge.stopPlayback(speaker.ip);
      return { ok: true, stopped: true };
    }
    return { ok: false };
  }

  if (name === 'set_door_panel') {
    const defaultsByPreset = {
      open: { headline: 'CHAMBRE DE GHEDA', subline: 'Systèmes synchronisés • Entrée libre' },
      deep_work: { headline: 'CONCENTRATION — NE PAS DÉRANGER', subline: 'Session Deep Work en cours' },
      recording: { headline: 'ENREGISTREMENT EN COURS', subline: 'Silence devant la porte SVP' },
      sleeping: { headline: 'REPOS EN COURS — SILENCE', subline: 'Ne pas frapper' },
      custom: { headline: 'MESSAGE CHAMBRE', subline: 'Mis à jour par Jarvis' },
    };
    const base = defaultsByPreset[args.preset] || defaultsByPreset.open;
    store.doorPanel = {
      preset: args.preset || 'open',
      headline: (args.headline || base.headline).toUpperCase(),
      subline: args.subline || base.subline,
      announceOnChange: false,
      lastIntercomAlert: store.doorPanel?.lastIntercomAlert || null,
      lastReply: null,
    };
    pushLog('room', `Jarvis a mis à jour la porte : ${store.doorPanel.headline}`);
    saveStore(store);
    return { ok: true, doorPanel: store.doorPanel };
  }

  if (name === 'set_room_atmosphere') {
    if (typeof args.gamingMode === 'boolean') {
      await toggleGamingMode(args.gamingMode);
    }
    if (typeof args.ipadDimLevel === 'number') {
      store.ipadDimLevel = Math.max(15, Math.min(100, Math.round(args.ipadDimLevel)));
    }
    if (typeof args.lightsOn === 'boolean') {
      const targets = store.roomDevices.filter((d) => d.category === 'light' || d.category === 'plug');
      for (const dev of targets) {
        await controlSmartDevice(dev, { powerOn: args.lightsOn, brightness: args.lightsBrightness });
      }
    }
    if (args.localSound) clientEffect.sound = args.localSound;
    if (args.switchView) clientEffect.view = args.switchView;
    if (args.ipadTab) {
      updateJarvisLiveState({ ipadTab: args.ipadTab });
    }
    saveStore(store);
    return { ok: true, ipadDimLevel: store.ipadDimLevel, gamingMode: store.gamingMode, ipadTab: liveJarvisState.ipadTab };
  }

  if (name === 'set_timers') {
    if (args.kind === 'sleep') {
      setSleepTimer(args.minutes);
      return { ok: true, sleepTimerMinutes: args.minutes };
    }
    setSynchronizedFocusTimer(args.minutes);
    if (args.minutes > 0) clientEffect.sound = 'brown_focus';
    else clientEffect.sound = 'off';
    return { ok: true, focusMinutes: args.minutes };
  }

  if (name === 'manage_room_notes') {
    if (args.action === 'add' && args.text?.trim()) {
      store.roomNotes.unshift({ id: `n-${Date.now()}`, text: args.text.trim(), done: false });
      saveStore(store);
      return { ok: true, added: args.text.trim() };
    }
    if (args.action === 'complete_by_text' && args.text?.trim()) {
      const needle = args.text.toLowerCase();
      store.roomNotes = store.roomNotes.map((n) =>
        n.text.toLowerCase().includes(needle) ? { ...n, done: true } : n
      );
      saveStore(store);
      return { ok: true, completed: args.text.trim() };
    }
    return { ok: false };
  }

  if (name === 'get_live_weather') {
    return await fetchFullWeather();
  }

  if (name === 'control_samsung_adb') {
    await adbBridge.refreshDevices();
    const dev = adbBridge.devices.find((d) => d.state === 'device');
    if (!dev) return { ok: false, error: 'Aucun Samsung branché en ADB.' };
    if (args.action === 'status') return dev;
    if (args.action === 'optimize') {
      return await adbBridge.optimizeForKortexKiosk(dev.serial, `http://${getLanIp()}:5174/?ipad=1`);
    }
    return await adbBridge.controlDevice(dev.serial, { action: args.action, brightnessPct: args.brightnessPct });
  }

  if (name === 'saas_studio_action') {
    if (args.action === 'forge_idea' && args.ideaText) {
      const created = await forgeVentureIdea(args.ideaText, args.niche || 'Idée Jarvis', args.priceEur || 29, getEffectiveGeminiKey());
      return { ok: true, title: created.title, pricing: created.pricing, mrrPotential: created.mrrPotential };
    }
    if (args.action === 'scan_radar') {
      await runBusinessRadarScan({ geminiApiKey: getEffectiveGeminiKey(), nicheFocus: args.niche || '' });
      return { ok: true, topIdea: store.ideas[0]?.title, totalIdeas: store.ideas.length };
    }
    if (args.action === 'approve_and_scaffold') {
      const target = store.ideas.find((i) => i.status === 'ready_for_review') || store.ideas[0];
      if (!target) return { ok: false, error: 'Aucun dossier prêt.' };
      store.ideas = store.ideas.map((i) =>
        i.id === target.id ? { ...i, status: 'approved_sprint', approvedAt: new Date().toISOString(), saved: true } : i
      );
      const dir = scaffoldVentureProject(target);
      saveStore(store);
      return { ok: true, approved: target.title, folder: dir };
    }
  }

  if (name === 'play_music') {
    return await playMusicRequest(args.query, args.source || 'youtube');
  }

  if (name === 'control_printer') {
    return await controlPrinterTool(args);
  }

  if (name === 'control_heater') {
    return await controlHeaterDevice(Boolean(args.turnOn), args.targetTempC);
  }

  if (name === 'room_presence_and_pc_power') {
    if (args.action === 'welcome_home') {
      return await triggerWelcomeHomeGreeting();
    }
    if (args.action === 'wake_pc') {
      const mac = store.pcWolMac || '88-76-B9-B1-DF-D8';
      await executeHostPcCommand('wake_screen').catch(() => {});
      const sent = await sendWakeOnLanMagicPacket(mac);
      pushLog('room', `Réveil PC exécuté (écran + paquet Wake-on-LAN ${mac}).`);
      saveStore(store);
      return { ok: true, screenWoken: true, wolSent: sent, mac };
    }
  }

  return { ok: false, error: `Outil inconnu : ${name}` };
}

async function handleAssistantCommand(rawText, geminiApiKey = '') {
  const strippedRaw = String(rawText || '')
    .replace(/^(dis|hey|ok|okay|salut)?\s*(google|jarvis|jarvi|jarvice|gervis|jarvisse|charvis|darvis|kortex|cortex)\s*[,:!?.-]?\s*/i, '')
    .trim();
  const q = strippedRaw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  const clientEffect = {};
  let reply = '';

  if (!q) {
    if (/(google|jarvis|jarvi|jarvice|gervis|jarvisse|kortex|cortex)/i.test(String(rawText || ''))) {
      const wakeMsg = 'Oui Gheda, je t’écoute.';
      updateJarvisLiveState({ phase: 'speaking', transcript: 'OK Google', reply: wakeMsg });
      broadcastSseUpdate();
      if (secrets.speakOnGoogleHome) {
        await castBridge.ensureDiscovered(store.knownCastIps || []);
        const sp = castBridge.devices[0];
        if (sp) {
          roomMic.muteForMs(2400);
          void castBridge.speakOnGoogleHome(sp.ip, getLanIp(sp.ip), PORT, wakeMsg);
        }
      }
      return { reply: wakeMsg, clientEffect, store: getHydratedStore() };
    }
    return { reply: 'Prêt.', clientEffect, store: getHydratedStore() };
  }

  // INSTANT 5ms FAST-PATH for direct UI/room commands (avoids 2 LLM round-trips = 5s saved!)
  const instantRespond = async (msg, ipadTabPatch = null) => {
    const patch = { phase: 'speaking', transcript: strippedRaw, reply: msg };
    if (ipadTabPatch) patch.ipadTab = ipadTabPatch;
    updateJarvisLiveState(patch);
    broadcastSseUpdate();
    if (secrets.speakOnGoogleHome) {
      await castBridge.ensureDiscovered(store.knownCastIps || []);
      const sp = castBridge.devices[0];
      if (sp) {
        roomMic.muteForMs(Math.min(6000, Math.max(2200, msg.length * 55)));
        void castBridge.speakOnGoogleHome(sp.ip, getLanIp(sp.ip), PORT, msg);
      }
    }
    setTimeout(() => {
      if (liveJarvisState.phase === 'speaking') updateJarvisLiveState({ phase: 'idle' });
    }, 4500);
    return { reply: msg, clientEffect, poweredByAi: true, fastPath: true, store: getHydratedStore() };
  };

  if (/^(ouvre|affiche|montre|mets)\s+(le\s+)?(saas|sas|studio|mes dossiers)\.?$/i.test(q)) {
    clientEffect.view = 'dashboard';
    return instantRespond('Studio SaaS ouvert sur ton iPad, Gheda.', 'saas');
  }
  if (/^(reviens|retour|retourne)\s+(a|sur)\s+(jarvis|l.?accueil|la sphere)\.?$|^(ferme|quitte)\s+(le\s+)?(saas|sas|studio)\.?$/i.test(q)) {
    return instantRespond('Retour sur Jarvis, Gheda.', 'core');
  }
  if (/^(ouvre|affiche)\s+(la\s+)?chambre\.?$/i.test(q)) {
    return instantRespond('Contrôles de la chambre ouverts sur l’iPad.', 'room');
  }
  if (/^(ouvre|allume|reveille)\s+(le\s+)?pc\.?$/i.test(q)) {
    await executePcControl('wake_screen').catch(() => {});
    return instantRespond('PC réveillé, Gheda.');
  }
  if (/^(eteins|coupe)\s+(l.?ecran|le pc)\.?$/i.test(q)) {
    await executePcControl('screen_off').catch(() => {});
    return instantRespond('Écran du PC mis en veille.');
  }
  if (/^(stop|arrete|silence|tais.?toi)\.?$/i.test(q)) {
    await castBridge.ensureDiscovered(store.knownCastIps || []);
    if (castBridge.devices[0]?.ip) await castBridge.stopPlayback(castBridge.devices[0].ip).catch(() => {});
    updateJarvisLiveState({ phase: 'idle', transcript: strippedRaw, reply: 'Arrêté.' });
    broadcastSseUpdate();
    return { reply: 'Arrêté.', clientEffect, poweredByAi: true, fastPath: true, store: getHydratedStore() };
  }

  updateJarvisLiveState({ phase: 'thinking', transcript: strippedRaw });

  // PRIMARY AUTONOMOUS AI BRAIN: When a Gemini API key is configured, Jarvis thinks freely with Gemini 3.8 Flash + full Function Calling!
  const effectiveKey = getEffectiveGeminiKey(geminiApiKey);
  if (effectiveKey) {
    try {
      const brainResult = await jarvisBrain.thinkAndAct({
        apiKey: effectiveKey,
        userText: strippedRaw,
        ctx: {
          store,
          cpuPct: currentCpuPct,
          diskFreeGb: currentDiskFreeGb,
          nowPlaying: currentNowPlaying,
          controllerDetected: currentControllerDetected,
          castSpeakers: castBridge.devices || [],
          adbDevices: adbBridge.devices || [],
        },
        executeTool: executeJarvisToolCall,
      });

      updateJarvisLiveState({ phase: 'speaking', reply: brainResult.reply });
      setTimeout(() => {
        if (liveJarvisState.phase === 'speaking') updateJarvisLiveState({ phase: 'idle' });
      }, 6500);

      if (secrets.speakOnGoogleHome && !brainResult.actions.includes('control_google_home')) {
        await castBridge.ensureDiscovered(store.knownCastIps || []);
        const sp = castBridge.devices[0];
        if (sp) {
          roomMic.muteForMs(Math.min(12000, Math.max(3500, brainResult.reply.length * 65)));
          void castBridge.speakOnGoogleHome(sp.ip, getLanIp(), PORT, brainResult.reply.slice(0, 240));
        }
      }

      broadcastSseUpdate();
      return {
        reply: brainResult.reply,
        clientEffect: brainResult.clientEffect,
        poweredByAi: true,
        actions: brainResult.actions,
        store: getHydratedStore(),
      };
    } catch (aiErr) {
      const msg = String(aiErr?.message || '');
      if (/API_KEY_INVALID|401|403|PERMISSION_DENIED/i.test(msg)) {
        updateJarvisLiveState({ phase: 'idle', reply: 'Clé API Gemini invalide. Vérifie-la dans les réglages.' });
        return {
          reply: 'Ta clé API Gemini semble invalide ou refusée. Vérifie-la dans les réglages Jarvis.',
          clientEffect,
          poweredByAi: false,
          store: getHydratedStore(),
        };
      }
      pushLog('system', `Repli local Jarvis (API Gemini temporairement indisponible : ${msg.slice(0, 80)})`);
    }
  }

  if (q.includes('ouvre le saas') || q.includes('affiche le saas') || q.includes('ouvre le studio') || q.includes('mes dossiers')) {
    updateJarvisLiveState({ ipadTab: 'saas', phase: 'speaking', reply: 'Ouverture du Studio SaaS 48h sur ton écran.' });
    clientEffect.view = 'dashboard';
    reply = 'Ouverture du Studio SaaS 48h sur ton écran.';
  } else if (q.includes('reviens a jarvis') || q.includes('ecran jarvis') || q.includes('accueil jarvis') || q.includes('ferme le saas')) {
    updateJarvisLiveState({ ipadTab: 'core', phase: 'speaking', reply: 'Retour sur l’interface principale Jarvis.' });
    reply = 'Retour sur l’interface principale Jarvis.';
  } else if (q.includes('ouvre la chambre') || q.includes('controles chambre') || q.includes('tableau chambre')) {
    updateJarvisLiveState({ ipadTab: 'room', phase: 'speaking', reply: 'Affichage des contrôles de la chambre.' });
    reply = 'Affichage des contrôles de la chambre.';
  } else if (q.startsWith('nouvelle idee') || q.startsWith('idee saas') || q.startsWith('forge une idee') || q.startsWith("j'ai une idee") || q.startsWith('j’ai une idee')) {
    const ideaText = strippedRaw.replace(/^(nouvelle id[ée]e|id[ée]e saas|forge une id[ée]e|j['’]ai une id[ée]e)\s*:?\s*(de\s+|d['’])?/i, '').trim();
    if (ideaText.length >= 4) {
      const created = await forgeVentureIdea(ideaText, 'Idée Vocale Jarvis', 29, geminiApiKey);
      reply = `Idée capturée et forgée en dossier 48h : ${created.title}. Master Prompt prêt dans ton Studio.`;
    } else {
      reply = 'Dis-moi ton idée juste après « Nouvelle idée », je crée tout le dossier 48h.';
    }
  } else if (q.includes('mode gaming') || q.includes('je joue') || q.includes('playstation') || q.includes('manette')) {
    const turnOff = q.includes('arrete') || q.includes('coupe') || q.includes('off') || q.includes('fin');
    const active = await toggleGamingMode(!turnOff);
    reply = active
      ? 'Mode Gaming activé : panneau porte occupé, iPad tamisé à 45 % et Google Home coupé.'
      : 'Mode Gaming désactivé : chambre remise en mode normal.';
  } else if (q.includes('sleep timer') || q.includes('minuterie') || (q.includes('eteins') && q.includes('dans'))) {
    if (q.includes('annule') || q.includes('stop')) {
      setSleepTimer(0);
      reply = 'Minuterie d’extinction annulée.';
    } else {
      const m = q.match(/(\d{1,3})/);
      const mins = m ? Math.max(1, Math.min(240, Number(m[1]))) : 30;
      setSleepTimer(mins);
      reply = `Sleep Timer réglé sur ${mins} minutes : j’éteindrai la chambre et l’écran PC automatiquement.`;
    }
  } else if (q.includes('reveil progressif') || q.includes('lance le reveil')) {
    const ok = await runProgressiveWakeupOnGoogleHome();
    reply = ok ? 'Réveil progressif lancé sur ton Google Home.' : 'Enceinte Google Home non détectée.';
  } else if ((q.includes('volume pc') || q.includes('son pc')) && /\d{1,3}/.test(q)) {
    const m = q.match(/(\d{1,3})/);
    const vol = Math.min(100, Number(m[1]));
    await setWindowsExactVolume(vol).catch(() => {});
    reply = `Volume Windows réglé exactement à ${vol} %.`;
  } else if (q.includes('sante') || q.includes('recuperation') || q.includes('sommeil') || q.includes('energie') || q.includes('fitbit') || q.includes('aura')) {
    const a = store.auraHealth || DEFAULT_AURA_HEALTH;
    reply = `Scores Aura Fitbit Air : Récupération ${a.recoveryPct} %, Sommeil ${a.sleepHours} (${a.sleepPct} %), Énergie ${a.energyPct} %, HRV ${a.hrvMs} ms.`;
  } else if (q.includes('meteo') || q.includes('quel temps') || q.includes('il pleut')) {
    const w = await fetchFullWeather();
    const maxRain = Math.max(0, ...(w.hourly || []).map((h) => h.rainPct || 0));
    reply = `Il fait actuellement ${w.tempC} degrés (ressenti ${w.feelsLikeC}°), vent ${w.windKmh} km/h. Risque de pluie max sur 6 heures : ${maxRain} %.`;
  } else if (q.includes('samsung') || q.includes('batterie telephone')) {
    await adbBridge.refreshDevices();
    const dev = adbBridge.devices.find((d) => d.state === 'device');
    if (!dev) {
      reply = 'Aucun Samsung connecté en ADB pour le moment. Branche-le en USB avec Débogage USB.';
    } else if (q.includes('optimise')) {
      const res = await adbBridge.optimizeForKortexKiosk(dev.serial, `http://${getLanIp()}:5174/?ipad=1`);
      reply = res.message;
    } else if (q.includes('luminosite')) {
      const m = q.match(/(\d{1,3})/);
      const bri = m ? Number(m[1]) : 60;
      await adbBridge.controlDevice(dev.serial, { action: 'brightness', brightnessPct: bri });
      reply = `Luminosité matérielle du ${dev.model} réglée à ${bri} %.`;
    } else if (q.includes('eteins') || q.includes('veille')) {
      await adbBridge.controlDevice(dev.serial, { action: 'sleep' });
      reply = `Écran du ${dev.model} mis en veille.`;
    } else if (q.includes('allume') || q.includes('reveille')) {
      await adbBridge.controlDevice(dev.serial, { action: 'wake' });
      reply = `${dev.model} réveillé.`;
    } else {
      reply = `${dev.model} connecté : batterie ${dev.batteryPct ?? '—'} %${dev.charging ? ' (en charge)' : ''}, luminosité ${dev.brightnessPct ?? '—'} %.`;
    }
  } else if (q.includes('objectif mrr') || q.includes('mes revenus')) {
    const ft = store.founderTracker || DEFAULT_FOUNDER_TRACKER;
    const totalMrr = (ft.projects || []).reduce((acc, p) => acc + (p.payingClients || 0) * (p.priceEur || 0), 0);
    reply = `Ton MRR actuel est de ${totalMrr} euros sur un objectif mensuel de ${ft.monthlyGoalEur} euros (${ft.projects.length} projet suivi).`;
  } else if (q.includes('genere le projet') || q.includes('cree le dossier')) {
    const target = store.ideas.find((i) => i.status === 'approved_sprint') || store.ideas[0];
    const dir = scaffoldVentureProject(target);
    reply = dir ? `Dossier projet 48h généré sur ton PC pour ${target.title.split('—')[0].trim()}.` : 'Aucun dossier disponible.';
  } else if (q.includes('standby') || q.includes('horloge') || q.includes('plein ecran ipad')) {
    clientEffect.view = 'standby_ipad';
    clientEffect.kioskMode = true;
    reply = 'Mode StandBy grand affichage activé pour ton iPad.';
  } else if (q.includes('briefing') || q === 'bonjour' || q === 'bonsoir') {
    const ok = await speakBriefingOnGoogleHome();
    reply = ok ? 'Briefing vocal diffusé sur ton Google Home.' : 'Enceinte Google Home non détectée pour le briefing.';
  } else if (q.includes('radio') || q.includes('fip') || q.includes('france info')) {
    await castBridge.ensureDiscovered(store.knownCastIps || []);
    const speaker = castBridge.devices[0];
    if (!speaker) {
      reply = 'Aucune enceinte Google Home détectée pour lancer la radio.';
    } else {
      const station = q.includes('electro')
        ? { url: 'https://icecast.radiofrance.fr/fipelectro-midfi.mp3', label: 'FIP Electro' }
        : q.includes('jazz')
          ? { url: 'https://icecast.radiofrance.fr/fipjazz-midfi.mp3', label: 'FIP Jazz' }
          : q.includes('france')
            ? { url: 'https://icecast.radiofrance.fr/franceinfo-midfi.mp3', label: 'France Info' }
            : { url: 'https://icecast.radiofrance.fr/fip-midfi.mp3', label: 'FIP Direct' };
      await castBridge.castAudioUrl(speaker.ip, station.url, station.label, 'audio/mpeg', 'LIVE');
      pushLog('room', `Radio vocale lancée sur ${speaker.name} : ${station.label}`);
      saveStore(store);
      reply = `${station.label} lancé sur ${speaker.name}.`;
    }
  } else if (q.includes('luminosite') || q.includes('tamise')) {
    const m = q.match(/(\d{1,3})/);
    const nextDim = Math.max(15, Math.min(100, m ? Number(m[1]) : 30));
    store.ipadDimLevel = nextDim;
    saveStore(store);
    clientEffect.dimLevel = nextDim;
    reply = `Luminosité de l’iPad mural réglée à ${nextDim} %.`;
  } else if (q.includes('stop focus') || q.includes('arrete le minuteur')) {
    setSynchronizedFocusTimer(0);
    clientEffect.sound = 'off';
    reply = 'Minuteur Deep Work arrêté sur tous les écrans.';
  } else if (q.includes('google home') || q.includes('enceinte') || q.startsWith('annonce ')) {
    await castBridge.ensureDiscovered(store.knownCastIps || []);
    const speaker = castBridge.devices[0];
    if (!speaker) {
      reply = 'Aucune enceinte Google Home détectée pour le moment.';
    } else if (q.includes('stop') || q.includes('coupe')) {
      await castBridge.stopPlayback(speaker.ip);
      reply = `Lecture coupée sur ${speaker.name}.`;
    } else if (q.includes('pluie') || q.includes('bruit brun')) {
      const wavName = q.includes('pluie') ? 'night_rain.wav' : 'brown_focus.wav';
      const mediaUrl = `http://${getLanIp()}:${PORT}/api/cast-audio/${wavName}`;
      await castBridge.castAudioUrl(speaker.ip, mediaUrl, q.includes('pluie') ? 'Pluie Nocturne' : 'Bruit Brun Focus');
      reply = `${q.includes('pluie') ? 'Pluie douce' : 'Bruit brun'} lancé sur ${speaker.name}.`;
    } else if (q.includes('volume')) {
      const m = q.match(/(\d{1,3})/);
      const vol = m ? Math.min(100, Number(m[1])) : 50;
      await castBridge.setVolume(speaker.ip, vol);
      broadcastSseUpdate();
      reply = `Volume de ${speaker.name} réglé à ${vol} %.`;
    } else {
      const msg = rawText.replace(/^(dis sur( le)? google home|annonce( dans la chambre)?)\s*:?\s*/i, '').trim() || 'Système Kortex connecté.';
      await castBridge.speakOnGoogleHome(speaker.ip, getLanIp(), PORT, msg);
      reply = `Annoncé sur ${speaker.name} : ${msg}`;
    }
  } else if (q.includes('ne pas deranger') || q.includes('porte ') || q.includes('tournage') || q.includes('chambre ouverte')) {
    if (q.includes('tournage')) {
      store.doorPanel = { preset: 'recording', headline: 'TOURNAGE EN COURS', subline: 'Silence devant la porte SVP', announceOnChange: false };
      reply = 'Panneau iPad devant la chambre passé en mode Tournage.';
    } else if (q.includes('ne pas deranger')) {
      store.doorPanel = { preset: 'deep_work', headline: 'CONCENTRATION — NE PAS DÉRANGER', subline: 'Session de travail en cours', announceOnChange: false };
      reply = 'Panneau iPad passé en Ne Pas Déranger.';
    } else {
      store.doorPanel = DEFAULT_DOOR_PANEL;
      reply = 'Panneau iPad remis en Chambre Disponible.';
    }
    saveStore(store);
  } else if (q.includes('pause') || q.includes('lecture') || q.includes('musique') || q.includes('play')) {
    await executeHostPcCommand('media_play_pause');
    reply = 'Lecture média du PC basculée.';
  } else if (q.includes('suivant') || q.includes('skip')) {
    await executeHostPcCommand('media_next');
    reply = 'Piste suivante lancée.';
  } else if (q.includes('monte le son') || q.includes('plus fort')) {
    await executeHostPcCommand('vol_up');
    reply = 'Volume du PC monté.';
  } else if (q.includes('baisse le son') || q.includes('moins fort')) {
    await executeHostPcCommand('vol_down');
    reply = 'Volume du PC baissé.';
  } else if (q.includes('coupe le son') || q.includes('muet') || q.includes('mute') || q.includes('silence')) {
    await executeHostPcCommand('vol_mute');
    clientEffect.sound = 'off';
    reply = 'Son coupé.';
  } else if (q.includes('eteins l’ecran') || q.includes("eteins l'ecran") || q.includes('ecran pc')) {
    await executeHostPcCommand('screen_off');
    reply = 'Écran du PC mis en veille.';
  } else if (q.includes('verrouille')) {
    await executeHostPcCommand('lock_pc');
    reply = 'PC verrouillé.';
  } else if (q.includes('allume') || q.includes('eteins') || q.includes('lumiere') || q.includes('lampe') || q.includes('led')) {
    const turnOn = !q.includes('eteins') && !q.includes('off');
    const targets = store.roomDevices.filter((d) => d.category === 'light' || d.category === 'plug');
    for (const dev of targets) {
      await controlSmartDevice(dev, { powerOn: turnOn });
    }
    clientEffect.dimLevel = turnOn ? 100 : 25;
    reply =
      targets.length > 0
        ? `${targets.length} équipement(s) de la chambre ${turnOn ? 'allumé(s)' : 'éteint(s)'}.`
        : `Luminosité réglée à ${turnOn ? '100%' : '25%'}.`;
  } else if (q.includes('nuit') || q.includes('pluie') || q.includes('dormir')) {
    clientEffect.scene = 'night_chill';
    clientEffect.sound = 'night_rain';
    clientEffect.dimLevel = 30;
    reply = 'Mode nuit activé : écran tamisé à 30 % et pluie douce.';
  } else if (q.includes('deep work') || q.includes('focus') || q.includes('concentration') || q.includes('minuteur')) {
    const m = q.match(/(\d{1,3})/);
    const mins = m ? Math.max(5, Math.min(180, Number(m[1]))) : 50;
    setSynchronizedFocusTimer(mins);
    clientEffect.scene = 'deep_work';
    clientEffect.sound = 'brown_focus';
    clientEffect.dimLevel = 100;
    reply = `Mode Deep Work ${mins} minutes synchronisé sur PC, iPad et panneau porte.`;
  } else if (q.includes('appareil') || q.includes('reseau') || q.includes('bluetooth') || q.includes('chambre')) {
    const found = await scanRoomHardware();
    reply = `Scan terminé : ${found.length} appareils détectés dans ta chambre.`;
  } else if (q.startsWith('ajoute') || q.startsWith('note') || q.includes('rappelle-moi de ')) {
    const cleaned = strippedRaw.replace(/^(ajoute(r)?(\s+une\s+t[âa]che)?|note|rappelle-moi de)\s*:?\s*/i, '').trim();
    if (cleaned) {
      store.roomNotes.unshift({ id: `n-${Date.now()}`, text: cleaned, done: false });
      pushLog('room', `Tâche vocale ajoutée : ${cleaned}`);
      saveStore(store);
      reply = `Tâche ajoutée : ${cleaned}.`;
    }
  } else if (q.includes('approuve') || q.includes('lance le sprint') || q.includes('valide')) {
    const candidate = store.ideas.find((i) => i.status === 'ready_for_review') || store.ideas[0];
    if (candidate) {
      store.ideas = store.ideas.map((i) =>
        i.id === candidate.id ? { ...i, status: 'approved_sprint', approvedAt: new Date().toISOString(), saved: true } : i
      );
      scaffoldVentureProject(candidate);
      pushLog('radar', `Sprint 48h approuvé vocalement : ${candidate.title}`);
      saveStore(store);
      reply = `Dossier approuvé et généré sur ton PC : ${candidate.title}. Sprint de 48 heures lancé.`;
    }
  } else if (q.includes('scan') || q.includes('cherche') || q.includes('business') || q.includes('saas') || q.includes('idee')) {
    const nicheMatch = q.match(/(?:dans|sur|pour)\s+(?:le\s+|la\s+|l['’]|les\s+)?([a-zàâçéèêëîïôûùüÿñæœ0-9\s-]{3,25})$/i);
    const niche = nicheMatch ? nicheMatch[1].trim() : '';
    await runBusinessRadarScan({ geminiApiKey, nicheFocus: niche });
    const top = store.ideas[0];
    reply = top ? `Meilleur dossier prêt : ${top.title}, potentiel ${top.mrrPotential}.` : 'Scan terminé.';
  } else {
    const apiKey = (geminiApiKey || process.env.GEMINI_API_KEY || '').trim();
    if (apiKey) {
      try {
        const { GoogleGenAI } = await import('@google/genai');
        const client = new GoogleGenAI({ apiKey });
        const interaction = await Promise.race([
          client.interactions.create({
            model: 'gemini-3.5-flash-lite',
            system_instruction:
              'Tu es Kortex, l’assistant vocal sobre et ultra-efficace de la chambre et du studio SaaS. Réponds en 1 ou 2 phrases courtes, directes.',
            input: rawText,
            store: false,
          }),
          new Promise((_, reject) => setTimeout(() => reject(new Error('timeout chat')), 4500)),
        ]);
        reply = interaction.output_text || 'Bien reçu.';
      } catch {
        reply = `Système actif : CPU ${currentCpuPct}%, ${store.roomDevices.length} équipements détectés, ${store.ideas.length} dossiers SaaS prêts.`;
      }
    } else {
      reply = `Système actif : CPU ${currentCpuPct}%, ${store.roomDevices.length} équipements détectés, ${store.ideas.length} dossiers SaaS prêts.`;
    }
  }

  updateJarvisLiveState({ phase: 'speaking', reply });
  setTimeout(() => {
    if (liveJarvisState.phase === 'speaking') updateJarvisLiveState({ phase: 'idle' });
  }, 5500);
  let spokenOnNest = false;
  if (secrets.speakOnGoogleHome && reply) {
    await castBridge.ensureDiscovered(store.knownCastIps || []);
    const sp = castBridge.devices[0];
    if (sp && sp.online !== false) {
      spokenOnNest = true;
      void castBridge.speakOnGoogleHome(sp.ip, getLanIp(), PORT, reply.slice(0, 240));
    }
  }
  return { reply, clientEffect, spokenOnNest, store: getHydratedStore() };
}

// Relais cloud -> local : les commandes Google Smart Home/webhook arrivent sur Render (toujours allumé),
// mais seul le PC local a accès au Google Nest sur le réseau de la chambre. Le PC écoute donc le flux SSE
// de l'instance Render et prononce lui-même la réponse sur l'enceinte quand une commande cloud arrive.
const CLOUD_RELAY_URL = process.env.KORTEX_CLOUD_RELAY_URL || '';
let lastRelaySpokenAt = '';
let lastRelayCommandAt = 0;
async function connectCloudRelay() {
  if (!CLOUD_RELAY_URL) return;
  // Si Render est protégé par KORTEX_SITE_TOKEN, ce PC doit avoir la même valeur en local
  // pour s'authentifier sur le flux SSE (sinon 401 -> plus aucune réponse vocale via le relais).
  const relayAuthKey = (process.env.KORTEX_SITE_TOKEN || '').trim();
  const relayParams = [`role=pc_relay`, relayAuthKey ? `key=${encodeURIComponent(relayAuthKey)}` : ''].filter(Boolean).join('&');
  const relayUrl = `${CLOUD_RELAY_URL}${CLOUD_RELAY_URL.includes('?') ? '&' : '?'}${relayParams}`;
  try {
    const resp = await fetch(relayUrl, { headers: { Accept: 'text/event-stream' } });
    if (!resp.ok || !resp.body) throw new Error(`relay http ${resp.status}`);
    pushLog('system', 'Relais cloud Kortex connecté (Render -> enceinte locale).');
    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split('\n\n');
      buffer = parts.pop() || '';
      for (const part of parts) {
        const dataLine = part.split('\n').find((l) => l.startsWith('data: '));
        if (!dataLine) continue;
        try {
          const payload = JSON.parse(dataLine.slice(6));
          const live = payload.jarvisLiveState;
          if (live?.phase === 'speaking' && live.reply && live.updatedAt !== lastRelaySpokenAt) {
            lastRelaySpokenAt = live.updatedAt;
            if (secrets.speakOnGoogleHome) {
              await castBridge.ensureDiscovered(store.knownCastIps || []);
              const sp = castBridge.devices[0];
              if (sp) void castBridge.speakOnGoogleHome(sp.ip, getLanIp(sp.ip), PORT, String(live.reply).slice(0, 260));
            }
          }
          const pending = live?.pendingPcCommand;
          if (pending && pending.requestedAt && pending.requestedAt !== lastRelayCommandAt) {
            lastRelayCommandAt = pending.requestedAt;
            void executeUniversalPcCommand(pending).catch(() => {});
          }
        } catch {
          // chunk SSE incomplet/malformé, on ignore
        }
      }
    }
  } catch (err) {
    pushLog('system', `Relais cloud Kortex coupé : ${String(err?.message || '').slice(0, 80)}`);
  } finally {
    setTimeout(connectCloudRelay, 5000);
  }
}
void connectCloudRelay();

// Initial boot, cold-boot Wi-Fi retry recovery for Google Home, & 24/7 recurring scans
void scanRoomHardware();
void runBusinessRadarScan();
void roomMic.start(); // Écoute continue "Jarvis" sur le micro PC
setTimeout(() => {
  if (castBridge.devices.length === 0) void scanRoomHardware();
}, 6000);
setTimeout(() => {
  if (castBridge.devices.length === 0) void scanRoomHardware();
}, 18000);
setInterval(() => {
  if (castBridge.devices.length === 0) {
    void castBridge.discoverCastDevices(store.knownCastIps || []).then((found) => {
      if (found.length > 0) {
        pushLog('room', `Google Home reconnecté automatiquement : ${found[0].name} (${found[0].ip})`);
        saveStore(store);
      }
    });
  }
}, 45 * 1000);
setInterval(() => {
  void runBusinessRadarScan();
  void scanRoomHardware();
}, 20 * 60 * 1000);

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  });
  res.end(JSON.stringify(payload));
}

function readBody(req) {
  return new Promise((resolve) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        resolve({});
      }
    });
  });
}

// Verrou d'accès minimal : Render expose l'app publiquement par défaut, ce token la rend privée.
const SITE_ACCESS_TOKEN = (process.env.KORTEX_SITE_TOKEN || '').trim();
const SITE_ACCESS_PUBLIC_PREFIXES = ['/oauth/', '/api/google-smarthome', '/api/trigger/', '/api/cast-audio/'];
function parseCookieHeader(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    out[part.slice(0, eq).trim()] = decodeURIComponent(part.slice(eq + 1).trim());
  }
  return out;
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') return sendJson(res, 200, { ok: true });

  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

  if (SITE_ACCESS_TOKEN && !SITE_ACCESS_PUBLIC_PREFIXES.some((p) => url.pathname.startsWith(p))) {
    const queryKey = url.searchParams.get('key');
    const cookieOk = parseCookieHeader(req.headers.cookie).kortex_token === SITE_ACCESS_TOKEN;
    if (queryKey === SITE_ACCESS_TOKEN) {
      res.setHeader('Set-Cookie', `kortex_token=${encodeURIComponent(SITE_ACCESS_TOKEN)}; Max-Age=31536000; Path=/; HttpOnly; SameSite=Lax`);
    } else if (!cookieOk) {
      res.writeHead(401, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(
        '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body style="background:#111;color:#eee;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0"><form method="GET" style="display:flex;gap:0.5rem"><input name="key" type="password" placeholder="Code d\'acces" autofocus style="padding:0.7rem;font-size:1rem;border-radius:6px;border:1px solid #444;background:#222;color:#eee"/><button type="submit" style="padding:0.7rem 1.1rem;border-radius:6px;border:none;background:#4a7;color:#fff">OK</button></form></body>'
      );
      return;
    }
  }

  // Apple Shortcuts / NFC Tag 1-Tap HTTP Triggers for iPhone & Old iPad!
  if (url.pathname.startsWith('/api/trigger/') && req.method === 'GET') {
    const slug = url.pathname.replace('/api/trigger/', '');
    if (slug === 'pc-sleep') await executeHostPcCommand('screen_off').catch(() => {});
    if (slug === 'play-pause') await executeHostPcCommand('media_play_pause').catch(() => {});
    if (slug === 'room-off') {
      for (const d of store.roomDevices.filter((x) => x.category === 'light' || x.category === 'plug')) {
        await controlSmartDevice(d, { powerOn: false });
      }
    }
    if (slug === 'room-on') {
      for (const d of store.roomDevices.filter((x) => x.category === 'light' || x.category === 'plug')) {
        await controlSmartDevice(d, { powerOn: true, brightness: 90 });
      }
    }
    if (slug === 'door-focus') setSynchronizedFocusTimer(50);
    if (slug === 'door-open') {
      store.focusEndsAt = null;
      store.doorPanel = { ...DEFAULT_DOOR_PANEL };
    }
    if (slug === 'briefing') await speakBriefingOnGoogleHome();
    if (slug === 'welcome-home') await triggerWelcomeHomeGreeting();
    if (slug === 'wake-pc') {
      await executeHostPcCommand('wake_screen').catch(() => {});
      await sendWakeOnLanMagicPacket(store.pcWolMac || '88-76-B9-B1-DF-D8');
    }
    if (slug === 'night-mode') {
      const nightRt = (store.routines || []).find((r) => r.presetType === 'night_shutdown') || {
        name: 'Extinction Nuit NFC',
        presetType: 'night_shutdown',
      };
      await executeRoutine(nightRt);
    }
    if (slug === 'scan') await runBusinessRadarScan();
    pushLog('room', `Déclencheur Raccourci Siri / NFC reçu : ${slug}`);
    saveStore(store);
    return sendJson(res, 200, { ok: true, triggered: slug });
  }

  if (url.pathname === '/api/system' && req.method === 'GET') {
    const totalMemGb = Number((os.totalmem() / 1024 ** 3).toFixed(1));
    const freeMemGb = Number((os.freemem() / 1024 ** 3).toFixed(1));
    const usedMemGb = Number((totalMemGb - freeMemGb).toFixed(1));
    const memPct = Math.round((usedMemGb / Math.max(1, totalMemGb)) * 100);

    return sendJson(res, 200, {
      hostname: os.hostname(),
      platform: `${os.type()} ${os.arch()}`,
      cpuModel: os.cpus()[0]?.model?.trim() || 'Hôte',
      cpuCores: os.cpus().length,
      cpuLoadPct: currentCpuPct,
      ramUsedGb: usedMemGb,
      ramTotalGb: totalMemGb,
      ramPct: memPct,
      diskFreeGb: currentDiskFreeGb,
      diskTotalGb: currentDiskTotalGb,
      pcVolumePct: currentPcVolumePct,
      controllerDetected: currentControllerDetected,
      uptimeHours: Number((os.uptime() / 3600).toFixed(1)),
      lanIp: getLanIp(),
      pingMs: currentPingMs,
      nowPlaying: currentNowPlaying,
      cpuHistory,
      autoStartEnabled: fs.existsSync(STARTUP_VBS_PATH),
      agentOnline: true,
      isScanning,
      lastScanAt: store.lastScanAt,
      scanCount: store.scanCount,
    });
  }

  if (url.pathname === '/api/weather' && req.method === 'GET') {
    const lat = url.searchParams.get('lat') || '48.8566';
    const lon = url.searchParams.get('lon') || '2.3522';
    const w = await fetchFullWeather(lat, lon);
    return sendJson(res, 200, w);
  }

  // Real-time Server-Sent Events (SSE) Mesh across PC, Wall iPad & Phone
  if (url.pathname === '/api/events' && req.method === 'GET') {
    const roleParam = url.searchParams.get('role');
    const role =
      roleParam === 'ipad_wall' || roleParam === 'phone' || roleParam === 'pc_relay' ? roleParam : 'pc_console';
    const label =
      role === 'ipad_wall'
        ? 'iPad Mural Chambre'
        : role === 'phone'
          ? 'Téléphone Mobile'
          : role === 'pc_relay'
            ? 'Relais Cloud -> PC'
            : 'PC Console';
    const clientId = `${role}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'Access-Control-Allow-Origin': '*',
    });

    const hadIpadBefore = Array.from(sseClients.values()).some((c) => c.role === 'ipad_wall');
    sseClients.set(clientId, {
      res,
      role,
      label,
      connectedAt: new Date().toISOString(),
    });

    // Send immediate full state + broadcast peer arrival to all other screens!
    broadcastSseUpdate();

    if (role === 'ipad_wall' && !hadIpadBefore) {
      pushLog('room', 'Ancien iPad détecté et synchronisé automatiquement en mode Panneau Mural.');
      saveStore(store);
    }

    const keepAlive = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(keepAlive);
      }
    }, 20000);

    req.on('close', () => {
      clearInterval(keepAlive);
      sseClients.delete(clientId);
      broadcastSseUpdate();
    });
    return;
  }

  // Serve WAV files for Google Home Cast ("Chambre de Gheda")
  if (url.pathname.startsWith('/api/cast-audio/') && req.method === 'GET') {
    const safeName = path.basename(url.pathname.replace('/api/cast-audio/', ''));
    const filePath = path.join(AUDIO_CAST_DIR, safeName);
    if (!fs.existsSync(filePath)) return sendJson(res, 404, { error: 'Audio introuvable' });
    const stat = fs.statSync(filePath);
    const contentType = safeName.endsWith('.mp3') ? 'audio/mpeg' : 'audio/wav';
    res.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': stat.size,
      'Access-Control-Allow-Origin': '*',
    });
    fs.createReadStream(filePath).pipe(res);
    return;
  }

  if (url.pathname === '/api/cast/control' && req.method === 'POST') {
    const body = await readBody(req);
    await castBridge.ensureDiscovered(store.knownCastIps || []);
    const targetIp = body.ip || castBridge.devices[0]?.ip;
    if (targetIp) {
      if (body.action === 'volume') {
        await castBridge.setVolume(targetIp, body.volumePct, body.muted);
      } else if (body.action === 'speak' && body.text) {
        await castBridge.speakOnGoogleHome(targetIp, getLanIp(), PORT, body.text);
        pushLog('room', `Annonce diffusée sur Google Home : « ${body.text} »`);
      } else if (body.action === 'ambient') {
        const wavName = body.kind === 'night_rain' ? 'night_rain.wav' : 'brown_focus.wav';
        const mediaUrl = `http://${getLanIp()}:${PORT}/api/cast-audio/${wavName}`;
        await castBridge.castAudioUrl(targetIp, mediaUrl, body.kind === 'night_rain' ? 'Pluie Nocturne' : 'Bruit Brun Focus');
        pushLog('room', `Ambiance diffusée sur Google Home (${wavName})`);
      } else if (body.action === 'radio') {
        const radios = {
          fip: { url: 'https://icecast.radiofrance.fr/fip-midfi.mp3', label: 'FIP Direct' },
          fip_electro: { url: 'https://icecast.radiofrance.fr/fipelectro-midfi.mp3', label: 'FIP Electro Focus' },
          fip_jazz: { url: 'https://icecast.radiofrance.fr/fipjazz-midfi.mp3', label: 'FIP Jazz Studio' },
          franceinfo: { url: 'https://icecast.radiofrance.fr/franceinfo-midfi.mp3', label: 'France Info Live' },
        };
        const chosen = radios[body.station] || radios.fip;
        await castBridge.castAudioUrl(targetIp, chosen.url, chosen.label, 'audio/mpeg', 'LIVE');
        pushLog('room', `Radio en direct lancée sur Google Home : ${chosen.label}`);
      } else if (body.action === 'briefing') {
        await speakBriefingOnGoogleHome(targetIp);
      } else if (body.action === 'progressive_wakeup') {
        await runProgressiveWakeupOnGoogleHome(targetIp);
      } else if (body.action === 'stop') {
        await castBridge.stopPlayback(targetIp);
      }
      saveStore(store);
    }
    return sendJson(res, 200, getHydratedStore());
  }

  // Aura Fitbit Air Health Sync Bridge
  if (url.pathname === '/api/aura-health' && req.method === 'POST') {
    const body = await readBody(req);
    store.auraHealth = {
      ...(store.auraHealth || DEFAULT_AURA_HEALTH),
      recoveryPct: typeof body.recoveryPct === 'number' ? Math.max(0, Math.min(100, Math.round(body.recoveryPct))) : (store.auraHealth?.recoveryPct ?? 84),
      sleepPct: typeof body.sleepPct === 'number' ? Math.max(0, Math.min(100, Math.round(body.sleepPct))) : (store.auraHealth?.sleepPct ?? 86),
      sleepHours: typeof body.sleepHours === 'string' && body.sleepHours.trim() ? body.sleepHours.trim() : (store.auraHealth?.sleepHours ?? '7h42'),
      energyPct: typeof body.energyPct === 'number' ? Math.max(0, Math.min(100, Math.round(body.energyPct))) : (store.auraHealth?.energyPct ?? 78),
      hrvMs: typeof body.hrvMs === 'number' ? Math.round(body.hrvMs) : (store.auraHealth?.hrvMs ?? 68),
      rhrBpm: typeof body.rhrBpm === 'number' ? Math.round(body.rhrBpm) : (store.auraHealth?.rhrBpm ?? 56),
      updatedAt: new Date().toISOString(),
    };
    pushLog('room', `Scores Aura Fitbit mis à jour : Récup ${store.auraHealth.recoveryPct}% • Sommeil ${store.auraHealth.sleepHours} • Énergie ${store.auraHealth.energyPct}%.`);
    saveStore(store);
    return sendJson(res, 200, getHydratedStore());
  }

  // Gaming Mode Toggle (DualSense Edge / Room Atmosphere)
  if (url.pathname === '/api/gaming-mode' && req.method === 'POST') {
    const body = await readBody(req);
    await toggleGamingMode(typeof body.enabled === 'boolean' ? body.enabled : undefined);
    return sendJson(res, 200, getHydratedStore());
  }

  // Synchronized Sleep Timer (PC + Room Shutdown)
  if (url.pathname === '/api/sleep-timer' && req.method === 'POST') {
    const body = await readBody(req);
    setSleepTimer(body.minutes);
    return sendJson(res, 200, getHydratedStore());
  }

  // Exact Windows Volume Slider (0-100%)
  if (url.pathname === '/api/pc/volume' && req.method === 'POST') {
    const body = await readBody(req);
    try {
      const out = await setWindowsExactVolume(body.volumePct);
      return sendJson(res, 200, out);
    } catch {
      return sendJson(res, 200, { ok: false, volumePct: currentPcVolumePct });
    }
  }

  // Open generated project folder on Windows Explorer
  if (url.pathname === '/api/pc/open-folder' && req.method === 'POST') {
    const body = await readBody(req);
    const targetPath = String(body.path || '');
    const allowedRoot = path.dirname(__dirname);
    if (targetPath.startsWith(allowedRoot) && fs.existsSync(targetPath)) {
      await execFileAsync('explorer.exe', [targetPath]).catch(() => {});
      return sendJson(res, 200, { ok: true });
    }
    return sendJson(res, 400, { ok: false });
  }

  // Samsung Android ADB Bridge Endpoints
  if (url.pathname === '/api/adb/status' && req.method === 'GET') {
    await adbBridge.refreshDevices();
    broadcastSseUpdate();
    return sendJson(res, 200, { installed: adbBridge.isInstalled(), devices: adbBridge.devices });
  }

  if (url.pathname === '/api/adb/optimize' && req.method === 'POST') {
    const body = await readBody(req);
    await adbBridge.refreshDevices();
    const targetSerial = body.serial || adbBridge.devices.find((d) => d.state === 'device')?.serial;
    const result = await adbBridge.optimizeForKortexKiosk(targetSerial, `http://${getLanIp()}:5174/?ipad=1`);
    pushLog('room', result.message);
    saveStore(store);
    return sendJson(res, 200, { ...result, store: getHydratedStore() });
  }

  if (url.pathname === '/api/adb/control' && req.method === 'POST') {
    const body = await readBody(req);
    const result = await adbBridge.controlDevice(body.serial, body);
    pushLog('room', result.message);
    saveStore(store);
    return sendJson(res, 200, { ...result, store: getHydratedStore() });
  }

  // Auto-Scaffold 48h SaaS Project Folder on PC
  if (url.pathname === '/api/ideas/scaffold' && req.method === 'POST') {
    const body = await readBody(req);
    const idea = store.ideas.find((i) => i.id === body.id);
    if (!idea) return sendJson(res, 404, { error: 'Dossier introuvable' });
    const dir = scaffoldVentureProject(idea);
    return sendJson(res, 200, { ok: true, path: dir, store: getHydratedStore() });
  }

  // Founder MRR & Launch Tracker
  if (url.pathname === '/api/founder-tracker' && req.method === 'POST') {
    const body = await readBody(req);
    const ft = store.founderTracker || { ...DEFAULT_FOUNDER_TRACKER };
    if (typeof body.monthlyGoalEur === 'number') {
      ft.monthlyGoalEur = Math.max(100, Math.round(body.monthlyGoalEur));
    }
    if (body.action === 'add' && body.name?.trim()) {
      ft.projects = [
        {
          id: `fp-${Date.now()}`,
          name: body.name.trim(),
          status: 'live',
          tiktokViews: Math.max(0, Number(body.tiktokViews) || 0),
          signups: Math.max(0, Number(body.signups) || 0),
          payingClients: Math.max(0, Number(body.payingClients) || 0),
          priceEur: Math.max(1, Number(body.priceEur) || 19),
        },
        ...(ft.projects || []),
      ];
    } else if (body.action === 'update' && body.id) {
      ft.projects = (ft.projects || []).map((p) =>
        p.id === body.id
          ? {
              ...p,
              tiktokViews: typeof body.tiktokViews === 'number' ? Math.max(0, body.tiktokViews) : p.tiktokViews,
              signups: typeof body.signups === 'number' ? Math.max(0, body.signups) : p.signups,
              payingClients: typeof body.payingClients === 'number' ? Math.max(0, body.payingClients) : p.payingClients,
              priceEur: typeof body.priceEur === 'number' ? Math.max(1, body.priceEur) : p.priceEur,
            }
          : p
      );
    } else if (body.action === 'delete' && body.id) {
      ft.projects = (ft.projects || []).filter((p) => p.id !== body.id);
    }
    store.founderTracker = ft;
    saveStore(store);
    return sendJson(res, 200, getHydratedStore());
  }

  // Synchronized Focus Timer across PC, Wall iPad & Door Banner
  if (url.pathname === '/api/focus' && req.method === 'POST') {
    const body = await readBody(req);
    setSynchronizedFocusTimer(body.minutes);
    return sendJson(res, 200, getHydratedStore());
  }

  // Synchronized Wall iPad Brightness, Scene & Auto Night Dimmer
  if (url.pathname === '/api/display' && req.method === 'POST') {
    const body = await readBody(req);
    if (typeof body.dimLevel === 'number') {
      store.ipadDimLevel = Math.max(15, Math.min(100, Math.round(body.dimLevel)));
    }
    if (typeof body.activeScene === 'string') {
      store.activeScene = body.activeScene;
    }
    if (typeof body.autoNightDimmer === 'boolean') {
      store.autoNightDimmer = body.autoNightDimmer;
      pushLog('room', `Variateur auto nuit iPad ${body.autoNightDimmer ? 'activé (23h -> 25%)' : 'désactivé'}.`);
    }
    saveStore(store);
    return sendJson(res, 200, getHydratedStore());
  }

  // Two-Way Intercom Reply: PC/Phone responds -> flashes immediately on the outside Wall iPad!
  if (url.pathname === '/api/intercom/reply' && req.method === 'POST') {
    const body = await readBody(req);
    const msg = String(body.message || '').trim().slice(0, 140);
    store.doorPanel = {
      ...(store.doorPanel || DEFAULT_DOOR_PANEL),
      lastIntercomAlert: null,
      lastReply: msg ? { message: msg, at: new Date().toISOString() } : null,
    };
    if (msg) {
      pushLog('room', `Réponse affichée sur l’iPad de porte : « ${msg} »`);
    }
    saveStore(store);
    return sendJson(res, 200, getHydratedStore());
  }

  // Door Intercom: Someone outside taps the Wall iPad -> Google Home speaks softly inside + PC gets instant SSE banner!
  if (url.pathname === '/api/intercom' && req.method === 'POST') {
    const body = await readBody(req);
    const msg = (body.message || 'Quelqu’un est devant la porte de ta chambre.').trim().slice(0, 140);
    store.doorPanel = {
      ...(store.doorPanel || DEFAULT_DOOR_PANEL),
      lastIntercomAlert: {
        message: msg,
        at: new Date().toISOString(),
      },
    };
    await castBridge.ensureDiscovered(store.knownCastIps || []);
    const speaker = castBridge.devices[0];
    if (speaker) {
      void castBridge.speakOnGoogleHome(speaker.ip, getLanIp(), PORT, `Message devant ta porte : ${msg}`);
    }
    pushLog('room', `Interphone porte déclenché : « ${msg} »`);
    saveStore(store);
    return sendJson(res, 200, getHydratedStore());
  }

  // Clear intercom banner on PC
  if (url.pathname === '/api/intercom/clear' && req.method === 'POST') {
    store.doorPanel = {
      ...(store.doorPanel || DEFAULT_DOOR_PANEL),
      lastIntercomAlert: null,
    };
    saveStore(store);
    return sendJson(res, 200, getHydratedStore());
  }

  // Forge ANY rough user idea into a complete 48h Venture Dossier + Master Prompt!
  if (url.pathname === '/api/ideas/forge' && req.method === 'POST') {
    const body = await readBody(req);
    const rawIdea = (body.ideaText || '').trim();
    if (!rawIdea) return sendJson(res, 400, { error: 'Idée vide' });
    await forgeVentureIdea(rawIdea, (body.niche || 'SaaS Sur-Mesure').trim(), body.priceEur, body.geminiApiKey);
    return sendJson(res, 200, getHydratedStore());
  }

  if (url.pathname === '/api/door' && req.method === 'POST') {
    const body = await readBody(req);
    store.doorPanel = {
      preset: body.preset || 'open',
      headline: body.headline || 'CHAMBRE DE GHEDA',
      subline: body.subline || 'Entrée libre',
      announceOnChange: Boolean(body.announceOnChange),
    };
    pushLog('room', `Affichage iPad Porte mis à jour : ${store.doorPanel.headline}`);
    saveStore(store);
    return sendJson(res, 200, getHydratedStore());
  }

  if (url.pathname === '/api/autostart' && req.method === 'POST') {
    const currentlyEnabled = fs.existsSync(STARTUP_VBS_PATH);
    if (currentlyEnabled) {
      try {
        fs.unlinkSync(STARTUP_VBS_PATH);
      } catch {
        // ignore
      }
      pushLog('system', 'Démarrage automatique Windows désactivé.');
      saveStore(store);
      return sendJson(res, 200, { autoStartEnabled: false });
    } else {
      const localVbs = path.join(__dirname, 'Lancer-Silencieux.vbs');
      fs.copyFileSync(localVbs, STARTUP_VBS_PATH);
      pushLog('system', 'Démarrage automatique silencieux avec Windows activé.');
      saveStore(store);
      return sendJson(res, 200, { autoStartEnabled: true });
    }
  }

  if (url.pathname === '/api/state' && req.method === 'GET') {
    return sendJson(res, 200, getHydratedStore());
  }

  if (url.pathname === '/api/room/scan' && req.method === 'POST') {
    await scanRoomHardware();
    return sendJson(res, 200, getHydratedStore());
  }

  if (url.pathname === '/api/room/wol' && req.method === 'POST') {
    const body = await readBody(req);
    const ok = await sendWakeOnLanMagicPacket(body.mac);
    if (ok) {
      pushLog('room', `Paquet magique Wake-on-LAN envoyé vers ${body.mac}`);
      saveStore(store);
    }
    return sendJson(res, 200, { ok });
  }

  if (url.pathname === '/api/room/add-device' && req.method === 'POST') {
    const body = await readBody(req);
    if (body.name?.trim()) {
      store.roomDevices.unshift({
        id: `custom-${Date.now()}`,
        name: body.name.trim(),
        ip: body.ip?.trim() || undefined,
        category: body.category || 'light',
        protocol: body.protocol || 'wiz_udp',
        online: true,
        powerOn: false,
        brightness: 80,
        webhookOn: body.webhookOn?.trim() || undefined,
        webhookOff: body.webhookOff?.trim() || undefined,
        haEntityId: body.haEntityId?.trim() || undefined,
      });
      if (body.haBaseUrl !== undefined) {
        store.homeAssistant = {
          baseUrl: body.haBaseUrl.trim(),
          token: (body.haToken || '').trim(),
        };
      }
      pushLog('room', `Nouvel équipement configuré : ${body.name.trim()} (${body.protocol})`);
      saveStore(store);
    }
    return sendJson(res, 200, getHydratedStore());
  }

  if (url.pathname === '/api/room/device-control' && req.method === 'POST') {
    const body = await readBody(req);
    if (body.id === '__all_off__') {
      for (const d of store.roomDevices.filter((x) => x.protocol !== 'lan_discovered' && x.protocol !== 'bluetooth_host')) {
        await controlSmartDevice(d, { powerOn: false });
      }
      return sendJson(res, 200, getHydratedStore());
    }
    const target = store.roomDevices.find((d) => d.id === body.id);
    if (target) {
      await controlSmartDevice(target, { powerOn: body.powerOn, brightness: body.brightness });
    }
    return sendJson(res, 200, getHydratedStore());
  }

  if (url.pathname === '/api/routines' && req.method === 'POST') {
    const body = await readBody(req);
    if (body.action === 'toggle' && body.id) {
      store.routines = (store.routines || []).map((r) =>
        r.id === body.id ? { ...r, enabled: !r.enabled } : r
      );
      saveStore(store);
    } else if (body.action === 'update_time' && body.id && body.timeHHMM) {
      store.routines = (store.routines || []).map((r) =>
        r.id === body.id ? { ...r, timeHHMM: body.timeHHMM, lastTriggeredDate: null } : r
      );
      saveStore(store);
    } else if (body.action === 'run_now' && body.id) {
      const target = (store.routines || []).find((r) => r.id === body.id);
      if (target) await executeRoutine(target);
    }
    return sendJson(res, 200, getHydratedStore());
  }

  if (url.pathname === '/api/pc/command' && req.method === 'POST') {
    const body = await readBody(req);
    const result = await executeHostPcCommand(body.action);
    return sendJson(res, 200, result);
  }

  if (url.pathname === '/api/assistant/command' && req.method === 'POST') {
    const body = await readBody(req);
    const out = await handleAssistantCommand(body.text, body.geminiApiKey);
    return sendJson(res, 200, out);
  }

  // Voix neuronale FR naturelle (fr-FR-HenriNeural) pour remplacer la voix robotique du navigateur
  if (url.pathname === '/api/jarvis/tts' && req.method === 'POST') {
    const body = await readBody(req);
    const buf = await castBridge.synthesizeNeuralMp3Buffer(body.text || '');
    if (!buf) return sendJson(res, 502, { error: 'tts_failed' });
    res.writeHead(200, {
      'Content-Type': 'audio/mpeg',
      'Content-Length': buf.length,
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
    });
    res.end(buf);
    return;
  }

  // Voix directe (iPad/téléphone -> micro navigateur -> Gemini en 1 seul appel : transcription + réflexion + outils),
  // aucune dépendance au PC — même moteur single-pass que le micro PC (évite un aller-retour réseau supplémentaire).
  if (url.pathname === '/api/jarvis/transcribe' && req.method === 'POST') {
    const body = await readBody(req);
    const apiKey = getEffectiveGeminiKey(body.geminiApiKey);
    if (!apiKey || !body.audioBase64) return sendJson(res, 200, { ignored: true });
    try {
      const out = await jarvisBrain.thinkFromAudio({
        apiKey,
        wavBase64: body.audioBase64,
        mimeType: body.mimeType || 'audio/webm',
        requireWakeWord: false,
        ctx: {
          store,
          cpuPct: currentCpuPct,
          diskFreeGb: currentDiskFreeGb,
          nowPlaying: currentNowPlaying,
          controllerDetected: currentControllerDetected,
          castSpeakers: castBridge.devices || [],
          adbDevices: adbBridge.devices || [],
        },
        executeTool: executeJarvisToolCall,
      });
      if (out.ignored || !out.reply) return sendJson(res, 200, out);

      // Diffuse l'état (relais Render -> PC si on tourne sur Render) ET tente le Nest directement si on tourne en local.
      updateJarvisLiveState({ phase: 'speaking', transcript: out.heardText || '', reply: out.reply });
      setTimeout(() => {
        if (liveJarvisState.phase === 'speaking') updateJarvisLiveState({ phase: 'idle' });
      }, 5500);
      let spokenOnNest = false;
      if (secrets.speakOnGoogleHome) {
        await castBridge.ensureDiscovered(store.knownCastIps || []);
        const sp = castBridge.devices[0];
        if (sp && sp.online !== false) {
          spokenOnNest = await castBridge.speakOnGoogleHome(sp.ip, getLanIp(), PORT, out.reply.slice(0, 240));
        }
      }
      return sendJson(res, 200, { ...out, spokenOnNest });
    } catch (err) {
      pushLog('system', `Voix directe : ${String(err?.message || '').slice(0, 90)}`);
      return sendJson(res, 200, { ignored: true });
    }
  }

  // Real-time Jarvis HUD state sync (PC mic <-> iPad Iron Man Core)
  if (url.pathname === '/api/jarvis/live-state' && req.method === 'POST') {
    const body = await readBody(req);
    const patch = {};
    if (typeof body.phase === 'string') patch.phase = body.phase;
    if (typeof body.transcript === 'string') patch.transcript = body.transcript;
    if (typeof body.reply === 'string') patch.reply = body.reply;
    if (typeof body.ipadTab === 'string') patch.ipadTab = body.ipadTab;
    if (body.triggerRemoteListen) {
      patch.remoteListenSeq = (liveJarvisState.remoteListenSeq || 0) + 1;
      patch.phase = 'listening';
      patch.transcript = 'Parle maintenant, je t’écoute...';
      void roomMic.armOneShot(10000);
    }
    updateJarvisLiveState(patch);
    return sendJson(res, 200, liveJarvisState);
  }

  // Real Windows Hardware Microphone Controller for "Dis Jarvis" & 1-Tap Listen (works on iPad + ANY browser!)
  if (url.pathname === '/api/jarvis/mic' && req.method === 'POST') {
    const body = await readBody(req);
    let status;
    if (body.action === 'start') {
      status = await roomMic.start();
    } else if (body.action === 'stop') {
      status = roomMic.stop();
    } else if (body.action === 'listen_once') {
      status = await roomMic.armOneShot(11000);
    } else {
      status = roomMic.getStatus();
    }
    broadcastSseUpdate();
    return sendJson(res, 200, { status, store: getHydratedStore() });
  }

  // Passerelle universelle « OK Google » / Routines Google Home / NFC / Raccourcis téléphone
  if (url.pathname === '/api/ok-google' && (req.method === 'GET' || req.method === 'POST')) {
    const body = req.method === 'POST' ? await readBody(req) : {};
    const cmd = String(url.searchParams.get('cmd') || body.cmd || body.text || '').trim();
    if (!cmd) {
      return sendJson(res, 200, {
        ok: true,
        usage: `http://${getLanIp()}:${PORT}/api/ok-google?cmd=ouvre+le+saas`,
        examples: ['ouvre le saas', 'reviens a jarvis', 'ouvre le pc', 'reveil boulot', 'mode gaming', 'bonjour'],
      });
    }
    const result = await handleAssistantCommand(cmd);
    return sendJson(res, 200, { ok: true, cmd, reply: result.reply, actions: result.actions || [] });
  }

  // Google Smart Home ("Hey Google, allume Jarvis Bonjour") — account linking OAuth
  if (url.pathname === '/oauth/authorize' && req.method === 'GET' && googleSmartHomeAuth) {
    return googleSmartHomeAuth.handleAuthorize(url, res);
  }
  if (url.pathname === '/oauth/token' && req.method === 'POST' && googleSmartHomeAuth) {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const params = new URLSearchParams(raw);
    return googleSmartHomeAuth.handleToken(params, res);
  }
  if (url.pathname === '/api/google-smarthome' && req.method === 'POST') {
    if (!googleSmartHomeAuth || !googleSmartHomeAuth.isValidBearer(req)) {
      return sendJson(res, 401, { error: 'unauthorized' });
    }
    const body = await readBody(req);
    const result = await handleSmartHomeFulfillment(body, (cmd) => handleAssistantCommand(cmd));
    return sendJson(res, 200, result);
  }

  // Ultra-fast pure ES5 Wall Dashboard for older iPads (iPad mini 1 / iOS 9.3.5)
  if ((url.pathname === '/ipad' || url.pathname === '/ipad/') && req.method === 'GET') {
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-cache',
    });
    res.end(renderLegacyIpadHtml());
    return;
  }

  if (url.pathname === '/api/ipad-ping' && req.method === 'POST') {
    const wasOffline = Date.now() - lastLegacyIpadPingAt >= 45000;
    lastLegacyIpadPingAt = Date.now();
    if (wasOffline) {
      pushLog('room', 'iPad de Ghe (iOS 9.3.5) connecté en direct au panneau mural Jarvis.');
      saveStore(store);
    }
    return sendJson(res, 200, { ok: true });
  }

  // Serve 1-Tap iOS / iPadOS Full-Screen Web Clip Configuration Profile (Zero iCloud touched!)
  if (url.pathname === '/api/ipad-profile.mobileconfig' && req.method === 'GET') {
    const lanIp = getLanIp();
    const targetUrl = `http://${lanIp}:${PORT}/ipad`;
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>PayloadContent</key>
  <array>
    <dict>
      <key>FullScreen</key>
      <true/>
      <key>IgnoreManifestScope</key>
      <true/>
      <key>IsRemovable</key>
      <true/>
      <key>Label</key>
      <string>Jarvis Chambre</string>
      <key>PayloadDescription</key>
      <string>Ouvre le panneau mural Kortex / Jarvis en plein écran sans barre Safari.</string>
      <key>PayloadDisplayName</key>
      <string>Jarvis Chambre (Plein Écran)</string>
      <key>PayloadIdentifier</key>
      <string>com.kortex.jarvis.webclip</string>
      <key>PayloadType</key>
      <string>com.apple.webClip.managed</string>
      <key>PayloadUUID</key>
      <string>7142133A-3A48-4CBF-A750-E8C95C745791</string>
      <key>PayloadVersion</key>
      <integer>1</integer>
      <key>Precomposed</key>
      <true/>
      <key>URL</key>
      <string>${targetUrl}</string>
    </dict>
  </array>
  <key>PayloadDescription</key>
  <string>Installe l’application plein écran Jarvis / Kortex pour la chambre connectée (aucune donnée iCloud modifiée).</string>
  <key>PayloadDisplayName</key>
  <string>Kortex Jarvis — Panneau iPad</string>
  <key>PayloadIdentifier</key>
  <string>com.kortex.jarvis.profile</string>
  <key>PayloadOrganization</key>
  <string>Kortex Room OS</string>
  <key>PayloadRemovalDisallowed</key>
  <false/>
  <key>PayloadType</key>
  <string>Configuration</string>
  <key>PayloadUUID</key>
  <string>7142133A-3A48-4CBF-A750-E8C95C745790</string>
  <key>PayloadVersion</key>
  <integer>1</integer>
</dict>
</plist>`;
    res.writeHead(200, {
      'Content-Type': 'application/x-apple-aspen-config; charset=utf-8',
      'Content-Disposition': 'attachment; filename="Kortex-Jarvis-iPad.mobileconfig"',
      'Access-Control-Allow-Origin': '*',
    });
    res.end(xml);
    return;
  }

  // Save/Clear shared Gemini API key & Jarvis voice routing (shared across PC, Wall iPad & Samsung!)
  if (url.pathname === '/api/jarvis/config' && req.method === 'POST') {
    const body = await readBody(req);
    if (typeof body.geminiApiKey === 'string') {
      saveSecrets({ geminiApiKey: body.geminiApiKey.trim() });
      jarvisBrain.resetMemory();
      pushLog('system', body.geminiApiKey.trim() ? 'Cerveau IA autonome Jarvis (Gemini 3.8 Flash) connecté et partagé sur tous tes écrans.' : 'Clé API Gemini retirée.');
    }
    if (typeof body.speakOnGoogleHome === 'boolean') {
      saveSecrets({ speakOnGoogleHome: body.speakOnGoogleHome });
      pushLog('room', `Réponses vocales Jarvis sur Google Home : ${body.speakOnGoogleHome ? 'ACTIF' : 'navigateur local'}.`);
    }
    if (body.resetMemory) {
      jarvisBrain.resetMemory();
    }
    saveStore(store);
    return sendJson(res, 200, getHydratedStore());
  }

  if (url.pathname === '/api/radar/scan' && req.method === 'POST') {
    const body = await readBody(req);
    await runBusinessRadarScan({
      geminiApiKey: body.geminiApiKey,
      nicheFocus: body.nicheFocus,
    });
    return sendJson(res, 200, getHydratedStore());
  }

  if (url.pathname === '/api/ideas/approve' && req.method === 'POST') {
    const body = await readBody(req);
    let newlyApproved = null;
    store.ideas = store.ideas.map((item) => {
      if (item.id !== body.id) return item;
      const becomingApproved = item.status !== 'approved_sprint';
      const updated = {
        ...item,
        status: becomingApproved ? 'approved_sprint' : 'ready_for_review',
        approvedAt: becomingApproved ? new Date().toISOString() : null,
        saved: true,
      };
      if (becomingApproved) newlyApproved = updated;
      return updated;
    });
    if (newlyApproved) {
      scaffoldVentureProject(newlyApproved);
    }
    pushLog('radar', `Statut Sprint 48h basculé pour : ${body.id}`);
    saveStore(store);
    return sendJson(res, 200, getHydratedStore());
  }

  if (url.pathname === '/api/ideas/toggle-task' && req.method === 'POST') {
    const body = await readBody(req);
    store.ideas = store.ideas.map((idea) => {
      if (idea.id !== body.ideaId) return idea;
      return {
        ...idea,
        sprintTasks: (idea.sprintTasks || []).map((t) =>
          t.id === body.taskId ? { ...t, done: !t.done } : t
        ),
      };
    });
    saveStore(store);
    return sendJson(res, 200, getHydratedStore());
  }

  if (url.pathname === '/api/ideas/toggle-save' && req.method === 'POST') {
    const body = await readBody(req);
    store.ideas = store.ideas.map((item) =>
      item.id === body.id ? { ...item, saved: !item.saved } : item
    );
    saveStore(store);
    return sendJson(res, 200, getHydratedStore());
  }

  if (url.pathname === '/api/notes' && req.method === 'POST') {
    const body = await readBody(req);
    if (body.action === 'add' && body.text?.trim()) {
      store.roomNotes.unshift({
        id: `n-${Date.now()}`,
        text: body.text.trim(),
        done: false,
      });
    } else if (body.action === 'toggle' && body.id) {
      store.roomNotes = store.roomNotes.map((n) => (n.id === body.id ? { ...n, done: !n.done } : n));
    } else if (body.action === 'delete' && body.id) {
      store.roomNotes = store.roomNotes.filter((n) => n.id !== body.id);
    }
    saveStore(store);
    return sendJson(res, 200, getHydratedStore());
  }

  if (url.pathname === '/api/presence/config' && req.method === 'POST') {
    const body = await readBody(req);
    store.presenceConfig = {
      ...(store.presenceConfig || { enabled: true, trackedPhoneIp: '', lastSeenAt: null, awayMinutesThreshold: 10 }),
      enabled: typeof body.enabled === 'boolean' ? body.enabled : true,
      trackedPhoneIp: typeof body.trackedPhoneIp === 'string' ? body.trackedPhoneIp.trim() : (store.presenceConfig?.trackedPhoneIp || ''),
      awayMinutesThreshold: typeof body.awayMinutesThreshold === 'number' ? Math.max(1, body.awayMinutesThreshold) : 10,
    };
    pushLog('room', `Radar présence chambre mis à jour (IP téléphone : ${store.presenceConfig.trackedPhoneIp || 'auto/NFC'}).`);
    saveStore(store);
    return sendJson(res, 200, getHydratedStore());
  }

  if (url.pathname === '/api/heater/config' && req.method === 'POST') {
    const body = await readBody(req);
    store.heaterConfig = {
      ...(store.heaterConfig || {}),
      name: body.name || 'Radiateur Chambre',
      mode: body.mode || 'bluetooth_pending',
      webhookOn: body.webhookOn || '',
      webhookOff: body.webhookOff || '',
      haEntityId: body.haEntityId || '',
      targetTempC: typeof body.targetTempC === 'number' ? body.targetTempC : 21,
    };
    saveStore(store);
    return sendJson(res, 200, getHydratedStore());
  }

  // Serve built React production bundle (dist/) directly so ONE single server works 24/7 in Cloud or Samsung Termux!
  if (req.method === 'GET' && !url.pathname.startsWith('/api/') && fs.existsSync(DIST_DIR)) {
    const relPath = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\/+/, '');
    const candidate = path.join(DIST_DIR, relPath);
    const fileToServe = fs.existsSync(candidate) && fs.statSync(candidate).isFile()
      ? candidate
      : path.join(DIST_DIR, 'index.html');
    if (fs.existsSync(fileToServe)) {
      const ext = path.extname(fileToServe).toLowerCase();
      const mimeMap = {
        '.html': 'text/html; charset=utf-8',
        '.js': 'application/javascript; charset=utf-8',
        '.css': 'text/css; charset=utf-8',
        '.svg': 'image/svg+xml',
        '.json': 'application/json; charset=utf-8',
        '.webmanifest': 'application/manifest+json',
        '.png': 'image/png',
      };
      res.writeHead(200, { 'Content-Type': mimeMap[ext] || 'application/octet-stream' });
      fs.createReadStream(fileToServe).pipe(res);
      return;
    }
  }

  return sendJson(res, 404, { error: 'Not found' });
});

server.on('error', (err) => {
  if (err?.code === 'EADDRINUSE') {
    console.log(`KORTEX port ${PORT} already bound by active instance; exiting duplicate cleanly.`);
    process.exit(0);
  }
  console.error('Server error:', err);
  process.exit(1);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`KORTEX v3.0 Room OS & Venture Studio active on http://0.0.0.0:${PORT}`);
  // PC DualSense microphone stays OFF by default (Kortex is independent of the PC mic).
});
