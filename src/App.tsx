import { useCallback, useEffect, useRef, useState } from 'react';
import { Clock, LayoutGrid, Maximize2, Mic, MicOff, Network, Radio, Send, Settings2, Tablet, Terminal } from 'lucide-react';
import type {
  AssistantActionResponse,
  AuraHealthSnapshot,
  DeviceProtocol,
  DoorPanelState,
  KortexStoreState,
  RoomDevice,
  RoomSceneId,
  SoundscapeMode,
  SystemTelemetry,
  WeatherData,
  WorkspaceView,
} from './types';
import { soundEngine } from './utils/soundEngine';
import { kioskWakeLock } from './utils/wakeLock';
import { RoomHubPanel } from './components/RoomHubPanel';
import { BusinessRadarPanel } from './components/BusinessRadarPanel';
import { StandbyIpadView } from './components/StandbyIpadView';
import { EcosystemMeshView } from './components/EcosystemMeshView';
import { AutomationsAndLogsView } from './components/AutomationsAndLogsView';
import { ModalDialog } from './components/ModalDialog';

interface SpeechRecResultItem {
  isFinal?: boolean;
  0?: { transcript: string };
}

interface SpeechRecInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: { resultIndex: number; results: ArrayLike<SpeechRecResultItem> }) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

const KEY_STORAGE = 'kortex_gemini_api_key_v1';
type SchemeChoice = 'light dark' | 'dark' | 'light';

// Detect automatically whether this device is the Old iPad, a Phone, or the PC!
function detectDeviceRole(): { role: 'ipad_wall' | 'phone' | 'pc_console'; autoIpadView: boolean } {
  if (typeof window === 'undefined') return { role: 'pc_console', autoIpadView: false };
  const params = new URLSearchParams(window.location.search);
  const ua = navigator.userAgent || '';
  const isIpadUa = /iPad/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
  if (params.get('ipad') === '1' || isIpadUa) {
    return { role: 'ipad_wall', autoIpadView: true };
  }
  if (/iPhone|Android.*Mobile/i.test(ua)) {
    return { role: 'phone', autoIpadView: false };
  }
  return { role: 'pc_console', autoIpadView: false };
}

export function App() {
  const [deviceInfo] = useState(detectDeviceRole);
  const [view, setView] = useState<WorkspaceView>(() =>
    deviceInfo.autoIpadView ? 'standby_ipad' : 'dashboard'
  );
  const [telemetry, setTelemetry] = useState<SystemTelemetry | null>(null);
  const [weather, setWeather] = useState<WeatherData | null>(null);
  const [store, setStore] = useState<KortexStoreState>({
    ideas: [],
    rawSignals: [],
    roomDevices: [],
    castSpeakers: [],
    adbDevices: [],
    adbInstalled: false,
    connectedPeers: [],
    doorPanel: {
      preset: 'open',
      headline: 'CHAMBRE DE GHEDA',
      subline: 'Systèmes synchronisés • Entrée libre',
      announceOnChange: false,
    },
    routines: [],
    agentLogs: [],
    homeAssistant: { baseUrl: '', token: '' },
    lastScanAt: null,
    scanCount: 0,
    roomNotes: [],
    activeScene: 'stealth',
    focusEndsAt: null,
    sleepTimerEndsAt: null,
    gamingMode: false,
    controllerDetected: false,
    auraHealth: {
      recoveryPct: 84,
      sleepPct: 86,
      sleepHours: '7h42',
      energyPct: 78,
      hrvMs: 68,
      rhrBpm: 56,
      updatedAt: '',
    },
    founderTracker: {
      monthlyGoalEur: 3000,
      projects: [],
    },
    ipadDimLevel: 100,
    autoNightDimmer: true,
  });
  const [scanning, setScanning] = useState(false);
  const [sseConnected, setSseConnected] = useState(false);

  const [soundMode, setSoundMode] = useState<SoundscapeMode>('off');
  const [keepAwake, setKeepAwake] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());

  const activeScene: RoomSceneId = store.activeScene || 'stealth';
  const dimLevel = typeof store.ipadDimLevel === 'number' ? store.ipadDimLevel : 100;
  const focusRemainingSec = store.focusEndsAt
    ? Math.max(0, Math.ceil((new Date(store.focusEndsAt).getTime() - nowTick) / 1000))
    : 0;
  const sleepRemainingSec = store.sleepTimerEndsAt
    ? Math.max(0, Math.ceil((new Date(store.sleepTimerEndsAt).getTime() - nowTick) / 1000))
    : 0;

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [geminiKey, setGeminiKey] = useState(() => localStorage.getItem(KEY_STORAGE) || '');
  const [schemeChoice, setSchemeChoice] = useState<SchemeChoice>(() => {
    const saved = localStorage.getItem('color-scheme');
    return saved === 'dark' || saved === 'light' ? saved : 'light dark';
  });

  const [commandInput, setCommandInput] = useState('');
  const [listening, setListening] = useState(false);
  const [jarvisWakeMode, setJarvisWakeMode] = useState(false);
  const [jarvisArmed, setJarvisArmed] = useState(false);
  const [jarvisThinking, setJarvisThinking] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [assistantReply, setAssistantReply] = useState<string | null>(null);
  const [apiKeyDraft, setApiKeyDraft] = useState('');
  const speechRef = useRef<SpeechRecInstance | null>(null);
  const jarvisWakeRef = useRef(false);
  const jarvisArmedUntilRef = useRef(0);
  const isSpeakingRef = useRef(false);
  const lastRemoteListenSeqRef = useRef(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const ttsAudioRef = useRef<HTMLAudioElement | null>(null);

  const syncJarvisLivePhase = useCallback((patch: { phase?: string; transcript?: string; reply?: string }) => {
    void fetch('/api/jarvis/live-state', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    }).catch(() => {});
  }, []);

  // Automatic zero-touch WakeLock activation on first touch for the Wall iPad!
  useEffect(() => {
    if (!deviceInfo.autoIpadView) return;
    const unlockAwake = () => {
      void kioskWakeLock.setEnabled(true).then(setKeepAwake);
      window.removeEventListener('touchstart', unlockAwake);
      window.removeEventListener('click', unlockAwake);
    };
    window.addEventListener('touchstart', unlockAwake, { passive: true });
    window.addEventListener('click', unlockAwake);
    return () => {
      window.removeEventListener('touchstart', unlockAwake);
      window.removeEventListener('click', unlockAwake);
    };
  }, [deviceInfo.autoIpadView]);

  // Sync color-scheme meta & cross-tab storage
  useEffect(() => {
    const applyScheme = (val: SchemeChoice) => {
      const meta = document.querySelector('meta[name="color-scheme"]');
      if (meta) meta.setAttribute('content', val);
    };
    applyScheme(schemeChoice);

    const onStorage = (ev: StorageEvent) => {
      if (ev.key === 'color-scheme') {
        const next = ev.newValue === 'dark' || ev.newValue === 'light' ? ev.newValue : 'light dark';
        setSchemeChoice(next);
        applyScheme(next);
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [schemeChoice]);

  function handleChangeScheme(next: SchemeChoice) {
    setSchemeChoice(next);
    try {
      if (next === 'light dark') {
        localStorage.removeItem('color-scheme');
      } else {
        localStorage.setItem('color-scheme', next);
      }
    } catch {
      // ignore
    }
  }

  // Real-Time Multi-Screen SSE Subscription + Auto-Recovery on Wi-Fi / Visibility + Telemetry Poll
  useEffect(() => {
    let mounted = true;
    const es = new EventSource(`/api/events?role=${deviceInfo.role}`);
    es.onopen = () => {
      if (mounted) setSseConnected(true);
    };
    es.onerror = () => {
      if (mounted) setSseConnected(false);
    };
    es.onmessage = (ev) => {
      if (!mounted) return;
      setSseConnected(true);
      try {
        const synced = JSON.parse(ev.data) as KortexStoreState;
        setStore(synced);
      } catch {
        // ignore malformed chunk
      }
    };

    async function loadSystem() {
      try {
        const [sysRes, stRes] = await Promise.all([fetch('/api/system'), fetch('/api/state')]);
        if (mounted && sysRes.ok) setTelemetry((await sysRes.json()) as SystemTelemetry);
        if (mounted && stRes.ok) setStore((await stRes.json()) as KortexStoreState);
      } catch {
        // server warming up
      }
    }

    async function loadWeather() {
      try {
        const wRes = await fetch('/api/weather');
        if (mounted && wRes.ok) setWeather((await wRes.json()) as WeatherData);
      } catch {
        // ignore
      }
    }

    const onWakeSync = () => {
      if (document.visibilityState === 'visible') {
        void loadSystem();
      }
    };
    window.addEventListener('online', loadSystem);
    document.addEventListener('visibilitychange', onWakeSync);

    void loadSystem();
    void loadWeather();
    const t = window.setInterval(() => void loadSystem(), 6000);
    return () => {
      mounted = false;
      es.close();
      window.removeEventListener('online', loadSystem);
      document.removeEventListener('visibilitychange', onWakeSync);
      window.clearInterval(t);
    };
  }, [deviceInfo.role]);

  // Global keyboard shortcuts for PC & iPad Smart Keyboard (when not typing in a field)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.altKey && e.key === '1') setView('dashboard');
      else if (e.altKey && e.key === '2') setView('ecosystem');
      else if (e.altKey && e.key === '3') setView('standby_ipad');
      else if (e.altKey && e.key === '4') setView('automations');
      else if (e.altKey && e.key === '5') setView('logs');
      else if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'f') {
        if (!document.fullscreenElement) {
          void document.documentElement.requestFullscreen?.().catch(() => {});
        } else {
          void document.exitFullscreen?.().catch(() => {});
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Synchronized Focus & Sleep Countdown Ticker (follows server focusEndsAt & sleepTimerEndsAt)
  useEffect(() => {
    if (!store.focusEndsAt && !store.sleepTimerEndsAt) return;
    const t = window.setInterval(() => {
      const now = Date.now();
      setNowTick(now);
      if (store.focusEndsAt && now >= new Date(store.focusEndsAt).getTime()) {
        soundEngine.setMode('off');
        setSoundMode('off');
      }
    }, 1000);
    return () => window.clearInterval(t);
  }, [store.focusEndsAt, store.sleepTimerEndsAt]);

  async function handleStartFocusTimer(minutes: number) {
    if (minutes <= 0) {
      soundEngine.setMode('off');
      setSoundMode('off');
    } else {
      setNowTick(Date.now());
      setSoundMode('brown_focus');
      soundEngine.setMode('brown_focus');
    }
    const res = await fetch('/api/focus', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ minutes }),
    });
    if (res.ok) setStore((await res.json()) as KortexStoreState);
  }

  async function handleUpdateDisplay(payload: {
    dimLevel?: number;
    activeScene?: RoomSceneId;
    autoNightDimmer?: boolean;
  }) {
    setStore((prev) => ({
      ...prev,
      ipadDimLevel: typeof payload.dimLevel === 'number' ? payload.dimLevel : prev.ipadDimLevel,
      activeScene: payload.activeScene ?? prev.activeScene,
      autoNightDimmer: typeof payload.autoNightDimmer === 'boolean' ? payload.autoNightDimmer : prev.autoNightDimmer,
    }));
    const res = await fetch('/api/display', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (res.ok) setStore((await res.json()) as KortexStoreState);
  }

  function speakWithBrowserFallback(text: string) {
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'fr-FR';
      u.rate = 1.04;
      u.onstart = () => {
        isSpeakingRef.current = true;
      };
      u.onend = () => {
        isSpeakingRef.current = false;
      };
      u.onerror = () => {
        isSpeakingRef.current = false;
      };
      window.speechSynthesis.speak(u);
    }
  }

  function speakOutLoud(text: string) {
    setAssistantReply(text);
    // Ne coupe la voix locale que si le Nest est vraiment joignable, sinon plus jamais de silence total.
    const nestOnline = (store.castSpeakers || []).some((d) => d.online);
    if (store.jarvisSpeakOnGoogleHome && nestOnline) return; // Déjà dit directement sur le Google Nest
    ttsAudioRef.current?.pause();
    window.speechSynthesis?.cancel();
    void fetch('/api/jarvis/tts', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    })
      .then((res) => {
        if (!res.ok) throw new Error('tts_failed');
        return res.blob();
      })
      .then((blob) => {
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        ttsAudioRef.current = audio;
        audio.onplay = () => {
          isSpeakingRef.current = true;
        };
        audio.onended = () => {
          isSpeakingRef.current = false;
          URL.revokeObjectURL(url);
        };
        audio.onerror = () => {
          isSpeakingRef.current = false;
          URL.revokeObjectURL(url);
          speakWithBrowserFallback(text);
        };
        void audio.play();
      })
      .catch(() => speakWithBrowserFallback(text));
  }

  const executeAssistantOrder = useCallback(
    async (text: string) => {
      const clean = text.trim();
      if (!clean) return;
      setJarvisThinking(true);
      setLiveTranscript('');
      try {
        const res = await fetch('/api/assistant/command', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: clean, geminiApiKey: geminiKey }),
        });
        if (!res.ok) return;
        const data = (await res.json()) as AssistantActionResponse;
        setStore(data.store);

        if (data.clientEffect?.view) setView(data.clientEffect.view);
        if (data.clientEffect?.sound) {
          setSoundMode(data.clientEffect.sound);
          soundEngine.setMode(data.clientEffect.sound);
        }
        if (data.clientEffect?.kioskMode) {
          void kioskWakeLock.setEnabled(true).then(setKeepAwake);
        }

        speakOutLoud(data.reply);
      } catch {
        setAssistantReply('Serveur local momentanément indisponible.');
      } finally {
        setJarvisThinking(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [geminiKey, store.jarvisSpeakOnGoogleHome]
  );

  function arrayBufferToBase64(buf: ArrayBuffer): string {
    let binary = '';
    const bytes = new Uint8Array(buf);
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  async function transcribeAndExecute(blob: Blob, mimeType: string) {
    setJarvisThinking(true);
    syncJarvisLivePhase({ phase: 'thinking', transcript: 'Transcription...' });
    try {
      const base64 = arrayBufferToBase64(await blob.arrayBuffer());
      const res = await fetch('/api/jarvis/transcribe', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ audioBase64: base64, mimeType, geminiApiKey: geminiKey }),
      });
      // Transcription + réflexion + outils en 1 seul appel Gemini (évite un aller-retour réseau de plus)
      const data = (await res.json()) as {
        ignored?: boolean;
        reply?: string;
        clientEffect?: AssistantActionResponse['clientEffect'];
      };
      if (data.ignored || !data.reply) {
        syncJarvisLivePhase({ phase: 'idle' });
        setAssistantReply('Rien entendu, réessaie.');
        return;
      }
      soundEngine.playJarvisChime('confirm');
      if (data.clientEffect?.view) setView(data.clientEffect.view);
      if (data.clientEffect?.sound) {
        setSoundMode(data.clientEffect.sound);
        soundEngine.setMode(data.clientEffect.sound);
      }
      if (data.clientEffect?.kioskMode) {
        void kioskWakeLock.setEnabled(true).then(setKeepAwake);
      }
      speakOutLoud(data.reply);
    } catch {
      setAssistantReply('Transcription impossible, réessaie.');
    } finally {
      setJarvisThinking(false);
    }
  }

  async function startDirectRecording(wakeWordMode: boolean) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const candidates = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'];
      const mimeType = candidates.find((t) => MediaRecorder.isTypeSupported?.(t)) || '';
      const rec = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recordedChunksRef.current = [];
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) recordedChunksRef.current.push(e.data);
      };

      // Auto-stop ~1.2s après la fin de la phrase (clic manuel toujours possible en plus).
      const AudioCtxCtor =
        window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      let audioCtx: AudioContext | null = null;
      let silenceTimer: number | null = null;
      if (AudioCtxCtor) {
        audioCtx = new AudioCtxCtor();
        const source = audioCtx.createMediaStreamSource(stream);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 512;
        source.connect(analyser);
        const levelData = new Uint8Array(analyser.frequencyBinCount);
        let hasSpoken = false;
        const checkLevel = () => {
          if (rec.state !== 'recording') return;
          analyser.getByteTimeDomainData(levelData);
          let sumSq = 0;
          for (let i = 0; i < levelData.length; i++) {
            const v = (levelData[i] - 128) / 128;
            sumSq += v * v;
          }
          const rms = Math.sqrt(sumSq / levelData.length);
          if (rms > 0.02) {
            hasSpoken = true;
            if (silenceTimer !== null) {
              window.clearTimeout(silenceTimer);
              silenceTimer = null;
            }
          } else if (hasSpoken && silenceTimer === null) {
            silenceTimer = window.setTimeout(() => {
              if (rec.state === 'recording') rec.stop();
            }, 1200);
          }
          window.setTimeout(checkLevel, 100);
        };
        checkLevel();
      }

      rec.onstop = () => {
        if (silenceTimer !== null) window.clearTimeout(silenceTimer);
        void audioCtx?.close();
        stream.getTracks().forEach((t) => t.stop());
        setListening(false);
        mediaRecorderRef.current = null;
        const blob = new Blob(recordedChunksRef.current, { type: rec.mimeType || mimeType || 'audio/webm' });
        void transcribeAndExecute(blob, rec.mimeType || mimeType || 'audio/webm');
      };
      mediaRecorderRef.current = rec;
      rec.start();
      setListening(true);
      setJarvisWakeMode(wakeWordMode);
      soundEngine.playJarvisChime('wake');
      syncJarvisLivePhase({ phase: 'listening', transcript: 'Parle maintenant...' });
      setAssistantReply(wakeWordMode ? 'Jarvis t’écoute : parle.' : 'Enregistrement... (clic pour arrêter)');
      window.setTimeout(() => {
        if (mediaRecorderRef.current === rec && rec.state === 'recording') rec.stop();
      }, 12000);
    } catch {
      setAssistantReply('Accès au micro refusé ou indisponible sur cet appareil.');
    }
  }

  function toggleVoiceMic(wakeWordMode = false) {
    // Micro direct du navigateur (iPad/téléphone/PC) -> Gemini via Render, zéro dépendance au PC local.
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
      return;
    }
    if (navigator.mediaDevices && typeof MediaRecorder !== 'undefined') {
      void startDirectRecording(wakeWordMode);
      return;
    }

    if (listening && (!wakeWordMode || jarvisWakeMode)) {
      jarvisWakeRef.current = false;
      jarvisArmedUntilRef.current = 0;
      setJarvisWakeMode(false);
      setJarvisArmed(false);
      setLiveTranscript('');
      speechRef.current?.stop();
      setListening(false);
      return;
    }

    if (listening) {
      speechRef.current?.stop();
    }

    const Win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecInstance;
      webkitSpeechRecognition?: new () => SpeechRecInstance;
    };
    const SR = Win.SpeechRecognition || Win.webkitSpeechRecognition;
    if (!SR) {
      setAssistantReply(
        'Micro vocal bloqué par ce navigateur (sur iPad/téléphone en HTTP local, utilise la dictée du clavier ou écris directement à Jarvis).'
      );
      return;
    }

    jarvisWakeRef.current = wakeWordMode;
    setJarvisWakeMode(wakeWordMode);
    setLiveTranscript('');
    if (wakeWordMode) {
      soundEngine.playJarvisChime('wake');
      setAssistantReply('Mode « Dis Jarvis » actif : parle librement en commençant par « Jarvis, ... ».');
    }

    const rec = new SR();
    rec.lang = 'fr-FR';
    rec.continuous = wakeWordMode;
    rec.interimResults = true;

    rec.onresult = (ev) => {
      if (isSpeakingRef.current) return; // Do not trigger on Jarvis's own voice
      let interim = '';
      let finalPhrase = '';
      for (let i = ev.resultIndex ?? 0; i < ev.results.length; i++) {
        const item = ev.results[i];
        const t = item?.[0]?.transcript || '';
        if (item?.isFinal) finalPhrase += ` ${t}`;
        else interim += ` ${t}`;
      }
      if (interim.trim()) {
        setLiveTranscript(interim.trim());
        if (!jarvisWakeRef.current || Date.now() < jarvisArmedUntilRef.current || /\b(jarvis|jarvice|gervis|jarvisse|kortex|cortex)\b/i.test(interim)) {
          syncJarvisLivePhase({ phase: 'listening', transcript: interim.trim() });
        }
      }
      const phrase = finalPhrase.trim();
      if (!phrase) return;
      setLiveTranscript('');

      if (!jarvisWakeRef.current) {
        soundEngine.playJarvisChime('confirm');
        void executeAssistantOrder(phrase);
        return;
      }

      const lower = phrase.toLowerCase();
      const hasWake = /\b(jarvis|jarvice|gervis|jarvisse|kortex|cortex)\b/i.test(lower);
      const isArmedNow = Date.now() < jarvisArmedUntilRef.current;

      if (hasWake) {
        const afterWake = phrase
          .replace(/^.*?\b(jarvis|jarvice|gervis|jarvisse|kortex|cortex)\b\s*[,:!?.-]?\s*/i, '')
          .trim();
        soundEngine.playJarvisChime('wake');
        if (!afterWake) {
          jarvisArmedUntilRef.current = Date.now() + 9000;
          setJarvisArmed(true);
          syncJarvisLivePhase({ phase: 'listening', transcript: 'Oui, je t’écoute...' });
          window.setTimeout(() => {
            if (Date.now() >= jarvisArmedUntilRef.current) {
              setJarvisArmed(false);
              syncJarvisLivePhase({ phase: 'idle' });
            }
          }, 9200);
          speakOutLoud('Oui, je t’écoute ?');
        } else {
          jarvisArmedUntilRef.current = 0;
          setJarvisArmed(false);
          void executeAssistantOrder(afterWake);
        }
      } else if (isArmedNow) {
        jarvisArmedUntilRef.current = 0;
        setJarvisArmed(false);
        soundEngine.playJarvisChime('confirm');
        void executeAssistantOrder(phrase);
      }
    };
    rec.onerror = (ev) => {
      const code = ev?.error || '';
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        jarvisWakeRef.current = false;
        setJarvisWakeMode(false);
        setListening(false);
        setAssistantReply('Accès au micro refusé par le navigateur : clique sur le cadenas/icône à gauche de la barre d’adresse pour autoriser le microphone.');
      } else if (code === 'audio-capture') {
        jarvisWakeRef.current = false;
        setJarvisWakeMode(false);
        setListening(false);
        setAssistantReply('Aucun microphone détecté sur cet appareil.');
      } else if (code === 'network') {
        setAssistantReply('Reconnaissance vocale momentanément coupée (vérifie la connexion ou tape ton ordre à Jarvis).');
        if (!jarvisWakeRef.current) setListening(false);
      } else if (!jarvisWakeRef.current) {
        setListening(false);
      }
    };
    rec.onend = () => {
      if (jarvisWakeRef.current) {
        window.setTimeout(() => {
          if (!jarvisWakeRef.current) return;
          try {
            rec.start();
          } catch {
            // ignore restart race
          }
        }, 400);
        return;
      }
      setListening(false);
      setLiveTranscript('');
    };

    speechRef.current = rec;
    setListening(true);
    if (!wakeWordMode) {
      syncJarvisLivePhase({ phase: 'listening', transcript: 'À l’écoute...' });
    }
    try {
      rec.start();
    } catch {
      setListening(false);
      setAssistantReply('Impossible de démarrer le micro : vérifie l’autorisation du navigateur.');
    }
  }

  // When user taps the center glowing Mic on the iPad, automatically trigger the PC room microphone!
  const remoteListenSeq = store.jarvisLiveState?.remoteListenSeq ?? 0;
  useEffect(() => {
    if (deviceInfo.role !== 'pc_console' || !remoteListenSeq) return;
    if (remoteListenSeq === lastRemoteListenSeqRef.current) return;
    lastRemoteListenSeqRef.current = remoteListenSeq;
    if (jarvisWakeRef.current) {
      jarvisArmedUntilRef.current = Date.now() + 10000;
      soundEngine.playJarvisChime('wake');
      return;
    }
    const timer = window.setTimeout(() => {
      if (!listening) toggleVoiceMic(false);
    }, 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remoteListenSeq, deviceInfo.role]);

  async function handleSaveJarvisConfig(payload: {
    geminiApiKey?: string;
    speakOnGoogleHome?: boolean;
    resetMemory?: boolean;
  }) {
    const res = await fetch('/api/jarvis/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      const next = (await res.json()) as KortexStoreState;
      setStore(next);
      if (payload.geminiApiKey !== undefined) {
        setApiKeyDraft('');
        localStorage.removeItem(KEY_STORAGE);
        setGeminiKey('');
        setAssistantReply(
          payload.geminiApiKey.trim()
            ? 'Cerveau IA autonome Jarvis (Gemini 3.8 Flash) activé et partagé sur tous tes appareils.'
            : 'Clé API retirée.'
        );
      } else if (payload.resetMemory) {
        setAssistantReply('Mémoire de conversation Jarvis réinitialisée.');
      }
    }
  }

  async function handleScanRoomDevices() {
    const res = await fetch('/api/room/scan', { method: 'POST' });
    if (res.ok) setStore((await res.json()) as KortexStoreState);
  }

  async function handleAddSmartDevice(payload: {
    name: string;
    ip: string;
    category: RoomDevice['category'];
    protocol: DeviceProtocol;
    webhookOn?: string;
    webhookOff?: string;
    haEntityId?: string;
    haBaseUrl?: string;
    haToken?: string;
  }) {
    const res = await fetch('/api/room/add-device', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (res.ok) setStore((await res.json()) as KortexStoreState);
  }

  async function handleToggleSmartDevice(id: string, powerOn?: boolean, brightness?: number) {
    const res = await fetch('/api/room/device-control', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, powerOn, brightness }),
    });
    if (res.ok) setStore((await res.json()) as KortexStoreState);
  }

  async function handlePcCommand(action: string) {
    const res = await fetch('/api/pc/command', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action }),
    });
    if (res.ok) {
      const out = (await res.json()) as { message?: string };
      if (out.message) setAssistantReply(out.message);
    }
  }

  async function handleUpdateDoorPanel(next: DoorPanelState) {
    const res = await fetch('/api/door', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(next),
    });
    if (res.ok) setStore((await res.json()) as KortexStoreState);
  }

  async function handleCastControl(payload: {
    ip: string;
    action: 'volume' | 'speak' | 'ambient' | 'radio' | 'briefing' | 'progressive_wakeup' | 'stop';
    volumePct?: number;
    muted?: boolean;
    text?: string;
    kind?: 'brown_focus' | 'night_rain';
    station?: 'fip' | 'fip_electro' | 'fip_jazz' | 'franceinfo';
  }) {
    const res = await fetch('/api/cast/control', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (res.ok) setStore((await res.json()) as KortexStoreState);
  }

  async function handleToggleGamingMode(enabled?: boolean) {
    const res = await fetch('/api/gaming-mode', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled }),
    });
    if (res.ok) {
      const next = (await res.json()) as KortexStoreState;
      setStore(next);
      setAssistantReply(next.gamingMode ? 'Mode Gaming activé (Porte occupée + iPad 45%).' : 'Mode Gaming désactivé.');
    }
  }

  async function handleSetSleepTimer(minutes: number) {
    setNowTick(Date.now());
    const res = await fetch('/api/sleep-timer', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ minutes }),
    });
    if (res.ok) {
      setStore((await res.json()) as KortexStoreState);
      setAssistantReply(minutes > 0 ? `Sleep Timer armé : extinction auto dans ${minutes} min.` : 'Sleep Timer annulé.');
    }
  }

  async function handleSetPcVolume(volumePct: number) {
    setTelemetry((prev) => (prev ? { ...prev, pcVolumePct: volumePct } : prev));
    await fetch('/api/pc/volume', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ volumePct }),
    });
  }

  async function handleUpdateAuraHealth(patch: Partial<AuraHealthSnapshot>) {
    const res = await fetch('/api/aura-health', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (res.ok) setStore((await res.json()) as KortexStoreState);
  }

  async function handleAdbRefresh() {
    await fetch('/api/adb/status');
    const stRes = await fetch('/api/state');
    if (stRes.ok) setStore((await stRes.json()) as KortexStoreState);
  }

  async function handleAdbOptimize(serial?: string) {
    const res = await fetch('/api/adb/optimize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ serial }),
    });
    if (res.ok) {
      const data = (await res.json()) as { message?: string; store: KortexStoreState };
      setStore(data.store);
      if (data.message) setAssistantReply(data.message);
    }
  }

  async function handleAdbControl(payload: {
    serial?: string;
    action: 'brightness' | 'wake' | 'sleep' | 'open_url' | 'dnd_on' | 'dnd_off';
    brightnessPct?: number;
    url?: string;
  }) {
    const res = await fetch('/api/adb/control', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      const data = (await res.json()) as { message?: string; store: KortexStoreState };
      setStore(data.store);
      if (data.message) setAssistantReply(data.message);
    }
  }

  async function handleScaffoldIdea(id: string) {
    const res = await fetch('/api/ideas/scaffold', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    });
    if (res.ok) {
      const data = (await res.json()) as { path?: string; store: KortexStoreState };
      setStore(data.store);
      if (data.path) setAssistantReply(`Dossier projet généré sur ton PC : ${data.path}`);
    }
  }

  async function handleOpenFolder(folderPath: string) {
    await fetch('/api/pc/open-folder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: folderPath }),
    });
  }

  async function handleFounderTracker(payload: {
    action?: 'add' | 'update' | 'delete';
    id?: string;
    name?: string;
    tiktokViews?: number;
    signups?: number;
    payingClients?: number;
    priceEur?: number;
    monthlyGoalEur?: number;
  }) {
    const res = await fetch('/api/founder-tracker', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (res.ok) setStore((await res.json()) as KortexStoreState);
  }

  async function handleRingIntercom(message: string) {
    const res = await fetch('/api/intercom', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message }),
    });
    if (res.ok) {
      setStore((await res.json()) as KortexStoreState);
      setAssistantReply(`Interphone envoyé dans la chambre : ${message}`);
    }
  }

  async function handleClearIntercom() {
    const res = await fetch('/api/intercom/clear', { method: 'POST' });
    if (res.ok) setStore((await res.json()) as KortexStoreState);
  }

  async function handleReplyIntercom(message: string) {
    const res = await fetch('/api/intercom/reply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message }),
    });
    if (res.ok) {
      setStore((await res.json()) as KortexStoreState);
      setAssistantReply(message ? `Réponse envoyée sur l’iPad de porte : « ${message} »` : 'Réponse effacée.');
    }
  }

  async function handleForgeIdea(ideaText: string, niche: string, priceEur: number) {
    const res = await fetch('/api/ideas/forge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ideaText, niche, priceEur, geminiApiKey: geminiKey }),
    });
    if (res.ok) {
      setStore((await res.json()) as KortexStoreState);
      setAssistantReply(`Nouveau dossier 48h forgé et ajouté en haut du Studio.`);
    }
  }

  async function handleToggleAutoStart() {
    const res = await fetch('/api/autostart', { method: 'POST' });
    if (res.ok) {
      const data = (await res.json()) as { autoStartEnabled: boolean };
      setTelemetry((prev) => (prev ? { ...prev, autoStartEnabled: data.autoStartEnabled } : prev));
    }
  }

  async function handleTriggerScan(nicheFocus: string) {
    setScanning(true);
    try {
      const res = await fetch('/api/radar/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ geminiApiKey: geminiKey, nicheFocus }),
      });
      if (res.ok) setStore((await res.json()) as KortexStoreState);
    } finally {
      setScanning(false);
    }
  }

  async function handleApproveSprint(id: string) {
    const res = await fetch('/api/ideas/approve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    });
    if (res.ok) setStore((await res.json()) as KortexStoreState);
  }

  async function handleToggleSprintTask(ideaId: string, taskId: string) {
    const res = await fetch('/api/ideas/toggle-task', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ideaId, taskId }),
    });
    if (res.ok) setStore((await res.json()) as KortexStoreState);
  }

  async function handleToggleSave(id: string) {
    const res = await fetch('/api/ideas/toggle-save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    });
    if (res.ok) setStore((await res.json()) as KortexStoreState);
  }

  async function handleNoteAction(action: 'add' | 'toggle' | 'delete', payload: { id?: string; text?: string }) {
    const res = await fetch('/api/notes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, ...payload }),
    });
    if (res.ok) setStore((await res.json()) as KortexStoreState);
  }

  async function handleToggleRoutine(id: string) {
    const res = await fetch('/api/routines', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'toggle', id }),
    });
    if (res.ok) setStore((await res.json()) as KortexStoreState);
  }

  async function handleUpdateRoutineTime(id: string, timeHHMM: string) {
    const res = await fetch('/api/routines', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'update_time', id, timeHHMM }),
    });
    if (res.ok) setStore((await res.json()) as KortexStoreState);
  }

  async function handleRunRoutineNow(id: string) {
    const res = await fetch('/api/routines', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'run_now', id }),
    });
    if (res.ok) {
      setStore((await res.json()) as KortexStoreState);
      setAssistantReply('Routine exécutée immédiatement sur la chambre.');
    }
  }

  function handleSelectScene(scene: RoomSceneId, sound: SoundscapeMode) {
    setSoundMode(sound);
    soundEngine.setMode(sound);
    void handleUpdateDisplay({ activeScene: scene });
  }

  async function activateIpadStandby() {
    const nextView: WorkspaceView = view === 'standby_ipad' ? 'dashboard' : 'standby_ipad';
    setView(nextView);
    if (nextView === 'standby_ipad') {
      const ok = await kioskWakeLock.setEnabled(true);
      setKeepAwake(ok);
      if (!document.fullscreenElement) {
        void document.documentElement.requestFullscreen?.().catch(() => {});
      }
    }
  }

  const darknessOverlayOpacity = Math.max(0, Math.min(0.84, (100 - dimLevel) / 100));

  return (
    <>
      {darknessOverlayOpacity > 0.02 && (
        <div
          aria-hidden="true"
          style={{
            position: 'fixed',
            inset: 0,
            background: `rgba(0, 0, 0, ${darknessOverlayOpacity})`,
            pointerEvents: 'none',
            zIndex: 50,
            transition: 'background 0.25s ease',
          }}
        />
      )}

      <div className="kortex-shell">
        <header className="kortex-header">
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '0.7rem',
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              <span className="led-dot-green" aria-hidden="true" />
              <h1 style={{ fontSize: '1.1rem', fontWeight: 800, letterSpacing: '-0.03em', marginRight: '0.25rem' }}>
                kortex
              </h1>

              <nav style={{ display: 'flex', gap: '0.3rem', flexWrap: 'wrap' }} aria-label="Vues Kortex">
                <button
                  type="button"
                  className="btn-outline"
                  aria-pressed={view === 'dashboard'}
                  onClick={() => setView('dashboard')}
                  style={{ padding: '0.36rem 0.68rem', fontSize: '0.75rem' }}
                >
                  <LayoutGrid size={13} aria-hidden="true" /> Console
                </button>
                <button
                  type="button"
                  className="btn-outline"
                  aria-pressed={view === 'ecosystem'}
                  onClick={() => setView('ecosystem')}
                  style={{ padding: '0.36rem 0.68rem', fontSize: '0.75rem' }}
                >
                  <Network size={13} aria-hidden="true" /> Tout Connecté ({(store.connectedPeers?.length || 1) + (store.castSpeakers?.length || 0)})
                </button>
                <button
                  type="button"
                  className="btn-outline"
                  aria-pressed={view === 'standby_ipad'}
                  onClick={() => void activateIpadStandby()}
                  style={{ padding: '0.36rem 0.68rem', fontSize: '0.75rem' }}
                >
                  <Tablet size={13} aria-hidden="true" /> Mur iPad
                </button>
                <button
                  type="button"
                  className="btn-outline"
                  aria-pressed={view === 'automations'}
                  onClick={() => setView('automations')}
                  style={{ padding: '0.36rem 0.68rem', fontSize: '0.75rem' }}
                >
                  <Clock size={13} aria-hidden="true" /> Routines & Siri
                </button>
                <button
                  type="button"
                  className="btn-outline"
                  aria-pressed={view === 'logs'}
                  onClick={() => setView('logs')}
                  style={{ padding: '0.36rem 0.68rem', fontSize: '0.75rem' }}
                >
                  <Terminal size={13} aria-hidden="true" /> Journal
                </button>
              </nav>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!commandInput.trim()) return;
                void executeAssistantOrder(commandInput);
                setCommandInput('');
              }}
              style={{ display: 'flex', gap: '0.38rem', flex: '1 1 260px', maxInlineSize: '470px' }}
            >
              <button
                type="button"
                className={store.serverMicStatus?.running || jarvisWakeMode ? 'btn-solid' : 'btn-outline'}
                aria-pressed={Boolean(store.serverMicStatus?.running || jarvisWakeMode)}
                onClick={() => toggleVoiceMic(true)}
                aria-label="Activer le mode mains libres Dis Jarvis"
                style={{ paddingInline: '0.7rem', fontSize: '0.76rem' }}
              >
                <Radio size={14} aria-hidden="true" />
                {store.serverMicStatus?.armed || jarvisArmed
                  ? 'Jarvis t’écoute...'
                  : store.serverMicStatus?.running || jarvisWakeMode
                    ? 'Dis Jarvis : ON'
                    : 'Dis Jarvis'}
              </button>

              <button
                type="button"
                className={store.serverMicStatus?.armed || (listening && !jarvisWakeMode) ? 'btn-solid' : 'btn-outline'}
                onClick={() => toggleVoiceMic(false)}
                aria-label="Parler à Jarvis"
                style={{ paddingInline: '0.6rem' }}
              >
                {store.serverMicStatus?.armed || (listening && !jarvisWakeMode) ? (
                  <MicOff size={14} aria-hidden="true" />
                ) : (
                  <Mic size={14} aria-hidden="true" />
                )}
              </button>

              <input
                type="text"
                className="field-input"
                value={commandInput}
                onChange={(e) => setCommandInput(e.target.value)}
                placeholder="Dis « Jarvis, mode gaming », « Nouvelle idée : ... », « Sleep timer 30m »..."
                aria-label="Ordre universel Jarvis"
              />

              <button type="submit" className="btn-solid" aria-label="Envoyer" style={{ paddingInline: '0.75rem' }}>
                <Send size={14} aria-hidden="true" />
              </button>
            </form>

            <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
              <button
                type="button"
                className="btn-outline"
                onClick={() => {
                  if (!document.fullscreenElement) {
                    void document.documentElement.requestFullscreen?.().catch(() => {});
                  } else {
                    void document.exitFullscreen?.().catch(() => {});
                  }
                }}
                aria-label="Plein écran"
                style={{ paddingInline: '0.6rem' }}
              >
                <Maximize2 size={14} aria-hidden="true" />
              </button>

              <button
                type="button"
                className="btn-outline"
                onClick={() => setSettingsOpen(true)}
                aria-label="Réglages"
                style={{ paddingInline: '0.6rem' }}
              >
                <Settings2 size={14} aria-hidden="true" />
              </button>
            </div>
          </div>

          {store.doorPanel?.lastIntercomAlert && (
            <div
              role="alert"
              className="subcard"
              style={{
                marginTop: '0.5rem',
                borderColor: 'var(--led-warm)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '0.6rem',
                padding: '0.55rem 0.85rem',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', fontSize: '0.84rem' }}>
                <span className="led-dot" aria-hidden="true" />
                <strong>Interphone Porte :</strong>
                <span>{store.doorPanel.lastIntercomAlert.message}</span>
              </div>
              <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                {['Tu peux entrer', 'J’arrive dans 2 min', 'Je suis en appel'].map((rep) => (
                  <button
                    key={rep}
                    type="button"
                    className="btn-outline"
                    onClick={() => void handleReplyIntercom(rep)}
                    style={{ fontSize: '0.73rem', padding: '0.28rem 0.6rem', minBlockSize: '30px' }}
                  >
                    {rep}
                  </button>
                ))}
                <button
                  type="button"
                  className="btn-solid"
                  onClick={() => void handleClearIntercom()}
                  style={{ fontSize: '0.74rem', padding: '0.3rem 0.7rem', minBlockSize: '30px' }}
                >
                  Lu
                </button>
              </div>
            </div>
          )}

          {(liveTranscript || jarvisThinking || assistantReply || store.jarvisLiveState?.reply || !store.jarvisAiConnected) && (
            <div
              aria-live="polite"
              style={{
                marginTop: '0.45rem',
                fontSize: '0.79rem',
                color: 'var(--text-dim)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '0.5rem',
              }}
            >
              <span>
                {liveTranscript ? (
                  <>
                    <strong style={{ color: 'var(--accent-readable)' }}>Micro :</strong> « {liveTranscript} »
                  </>
                ) : store.serverMicStatus?.transcribing || jarvisThinking || store.jarvisLiveState?.phase === 'thinking' ? (
                  <>
                    <strong style={{ color: 'var(--text-main)' }}>Jarvis écoute / réfléchit...</strong>
                  </>
                ) : assistantReply || store.jarvisLiveState?.reply ? (
                  <>
                    <strong style={{ color: 'var(--text-main)' }}>
                      Jarvis{store.jarvisAiConnected ? ' (IA Libre)' : ''} :
                    </strong>{' '}
                    {store.jarvisLiveState?.reply || assistantReply}
                    {store.serverMicStatus?.running && store.serverMicStatus.deviceName ? (
                      <span className="mono" style={{ marginLeft: 8, fontSize: '0.71rem', color: 'var(--led-sage)' }}>
                        • Micro actif ({store.serverMicStatus.deviceName.slice(0, 28)})
                      </span>
                    ) : null}
                  </>
                ) : (
                  <span>
                    <strong style={{ color: 'var(--text-main)' }}>Cerveau IA Jarvis :</strong> Ajoute ta clé API Gemini une seule fois pour que Jarvis réfléchisse librement (sans réponses pré-écrites) sur ton PC, ton iPad et ton Samsung.
                  </span>
                )}
              </span>
              <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                {!store.jarvisAiConnected && (
                  <button
                    type="button"
                    className="btn-solid"
                    onClick={() => setSettingsOpen(true)}
                    style={{ fontSize: '0.72rem', padding: '0.22rem 0.6rem', minBlockSize: '28px' }}
                  >
                    Connecter Clé API Gemini
                  </button>
                )}
                {store.jarvisAiConnected && (store.jarvisHistory?.length || 0) > 0 && (
                  <button
                    type="button"
                    className="btn-outline"
                    onClick={() => void handleSaveJarvisConfig({ resetMemory: true })}
                    style={{ fontSize: '0.71rem', padding: '0.2rem 0.55rem', minBlockSize: '28px' }}
                  >
                    Nouvelle discussion
                  </button>
                )}
              </div>
            </div>
          )}
        </header>

        {view === 'standby_ipad' ? (
          <StandbyIpadView
            telemetry={telemetry}
            weather={weather}
            devices={store.roomDevices}
            castSpeakers={store.castSpeakers || []}
            doorPanel={store.doorPanel}
            ideas={store.ideas}
            auraHealth={store.auraHealth}
            founderTracker={store.founderTracker}
            gamingMode={store.gamingMode}
            dimLevel={dimLevel}
            sseConnected={sseConnected}
            listening={listening}
            jarvisWakeMode={jarvisWakeMode}
            jarvisArmed={jarvisArmed}
            focusRemainingSec={focusRemainingSec}
            sleepRemainingSec={sleepRemainingSec}
            onChangeDimLevel={(val) => void handleUpdateDisplay({ dimLevel: val })}
            onPcCommand={handlePcCommand}
            onToggleGamingMode={() => void handleToggleGamingMode()}
            onSetSleepTimer={(m) => void handleSetSleepTimer(m)}
            onAllLightsOff={() => handleToggleSmartDevice('__all_off__')}
            onSelectScene={handleSelectScene}
            onTriggerVoice={() => toggleVoiceMic(false)}
            onToggleJarvisWake={() => toggleVoiceMic(true)}
            onStartFocusTimer={(m) => void handleStartFocusTimer(m)}
            onUpdateDoorPanel={handleUpdateDoorPanel}
            onRingIntercom={handleRingIntercom}
            onDismissReply={() => void handleReplyIntercom('')}
            onCastControl={handleCastControl}
          />
        ) : view === 'ecosystem' ? (
          <EcosystemMeshView
            telemetry={telemetry}
            castSpeakers={store.castSpeakers || []}
            adbDevices={store.adbDevices || []}
            adbInstalled={Boolean(store.adbInstalled)}
            auraHealth={store.auraHealth}
            connectedPeers={store.connectedPeers || []}
            doorPanel={store.doorPanel}
            ipadDimLevel={dimLevel}
            autoNightDimmer={store.autoNightDimmer}
            onUpdateDisplay={handleUpdateDisplay}
            onUpdateAuraHealth={handleUpdateAuraHealth}
            onAdbRefresh={handleAdbRefresh}
            onAdbOptimize={handleAdbOptimize}
            onAdbControl={handleAdbControl}
            onScanRoomDevices={handleScanRoomDevices}
            onUpdateDoorPanel={handleUpdateDoorPanel}
            onCastControl={handleCastControl}
            onToggleAutoStart={handleToggleAutoStart}
          />
        ) : view === 'automations' || view === 'logs' ? (
          <AutomationsAndLogsView
            routines={store.routines || []}
            logs={store.agentLogs || []}
            lanIp={telemetry?.lanIp || '192.168.0.42'}
            mode={view}
            onToggleRoutine={handleToggleRoutine}
            onUpdateRoutineTime={handleUpdateRoutineTime}
            onRunRoutineNow={handleRunRoutineNow}
          />
        ) : (
          <main className="kortex-grid">
            <RoomHubPanel
              telemetry={telemetry}
              weather={weather}
              roomDevices={store.roomDevices}
              homeAssistant={store.homeAssistant}
              notes={store.roomNotes}
              activeScene={activeScene}
              soundMode={soundMode}
              dimLevel={dimLevel}
              gamingMode={store.gamingMode}
              controllerDetected={Boolean(store.controllerDetected || telemetry?.controllerDetected)}
              focusRemainingSec={focusRemainingSec}
              sleepRemainingSec={sleepRemainingSec}
              onStartFocusTimer={(m) => void handleStartFocusTimer(m)}
              onSetSleepTimer={(m) => void handleSetSleepTimer(m)}
              onToggleGamingMode={() => void handleToggleGamingMode()}
              onSetPcVolume={(v) => void handleSetPcVolume(v)}
              onChangeDimLevel={(val) => void handleUpdateDisplay({ dimLevel: val })}
              onSelectScene={handleSelectScene}
              onScanRoomDevices={handleScanRoomDevices}
              onAddSmartDevice={handleAddSmartDevice}
              onToggleSmartDevice={handleToggleSmartDevice}
              onPcCommand={handlePcCommand}
              onNoteAction={handleNoteAction}
            />

            <BusinessRadarPanel
              ideas={store.ideas}
              rawSignals={store.rawSignals}
              founderTracker={store.founderTracker}
              lastScanAt={store.lastScanAt}
              scanCount={store.scanCount}
              scanning={scanning}
              onTriggerScan={handleTriggerScan}
              onForgeIdea={handleForgeIdea}
              onApproveSprint={handleApproveSprint}
              onScaffoldIdea={handleScaffoldIdea}
              onOpenFolder={handleOpenFolder}
              onFounderTracker={handleFounderTracker}
              onToggleSprintTask={handleToggleSprintTask}
              onToggleSave={handleToggleSave}
            />
          </main>
        )}

        <ModalDialog
          open={settingsOpen}
          onClose={() => setSettingsOpen(false)}
          title="Réglages Console & Vieil iPad"
          subtitle="Apparence matérielle, anti-veille iPad et clé IA optionnelle"
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
            <div>
              <span className="eyebrow">Thème d’affichage</span>
              <div style={{ display: 'flex', gap: '0.45rem', marginTop: '0.4rem' }}>
                {(
                  [
                    { val: 'light dark', label: 'Système Auto' },
                    { val: 'dark', label: 'Ardoise Sombre' },
                    { val: 'light', label: 'Pierre Claire' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.val}
                    type="button"
                    className="btn-outline"
                    aria-pressed={schemeChoice === opt.val}
                    onClick={() => handleChangeScheme(opt.val)}
                    style={{ flex: 1 }}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }} className="subcard">
              <div>
                <strong style={{ fontSize: '0.85rem' }}>Anti-veille écran iPad 24/7</strong>
                <div style={{ fontSize: '0.76rem', color: 'var(--text-dim)' }}>
                  Activé automatiquement au premier toucher sur l’iPad
                </div>
              </div>
              <button
                type="button"
                className="btn-outline"
                aria-pressed={keepAwake}
                onClick={() => void kioskWakeLock.setEnabled(!keepAwake).then(setKeepAwake)}
              >
                {keepAwake ? 'Actif' : 'Activer'}
              </button>
            </div>

            <div className="subcard" style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                <strong style={{ fontSize: '0.85rem' }}>
                  Cerveau IA Autonome Jarvis (Gemini 3.8 Flash)
                </strong>
                <span className="mono" style={{ fontSize: '0.73rem', color: store.jarvisAiConnected ? 'var(--led-sage)' : 'var(--accent-readable)' }}>
                  {store.jarvisAiConnected ? `ACTIF (${store.jarvisKeyHint})` : 'Non connecté'}
                </span>
              </div>
              <p style={{ fontSize: '0.76rem', color: 'var(--text-dim)' }}>
                Stockée uniquement sur ton PC et partagée automatiquement avec ton iPad mural et ton Samsung. Jarvis réfléchit librement et pilote tous les outils de ta chambre tout seul.
              </p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!apiKeyDraft.trim()) return;
                  void handleSaveJarvisConfig({ geminiApiKey: apiKeyDraft.trim() });
                }}
                style={{ display: 'flex', gap: '0.4rem' }}
              >
                <input
                  type="password"
                  className="field-input mono"
                  aria-label="Clé API Gemini"
                  placeholder={store.jarvisAiConnected ? 'Remplacer la clé API Gemini (AIzaSy...)...' : 'Colle ta clé API Gemini gratuite (AIzaSy...)...'}
                  value={apiKeyDraft}
                  onChange={(e) => setApiKeyDraft(e.target.value)}
                />
                <button type="submit" className="btn-solid">
                  Activer
                </button>
              </form>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn-outline"
                  aria-pressed={Boolean(store.jarvisSpeakOnGoogleHome)}
                  onClick={() =>
                    void handleSaveJarvisConfig({ speakOnGoogleHome: !store.jarvisSpeakOnGoogleHome })
                  }
                  style={{ fontSize: '0.74rem', padding: '0.32rem 0.65rem' }}
                >
                  Voix Jarvis sur Google Home : {store.jarvisSpeakOnGoogleHome ? 'OUI' : 'Navigateur'}
                </button>
                {store.jarvisAiConnected && (
                  <button
                    type="button"
                    className="btn-outline"
                    onClick={() => void handleSaveJarvisConfig({ geminiApiKey: '' })}
                    style={{ fontSize: '0.74rem', padding: '0.32rem 0.65rem' }}
                  >
                    Retirer la clé
                  </button>
                )}
              </div>
            </div>

            <button type="button" className="btn-solid" onClick={() => setSettingsOpen(false)}>
              Fermer
            </button>
          </div>
        </ModalDialog>
      </div>
    </>
  );
}

export default App;
