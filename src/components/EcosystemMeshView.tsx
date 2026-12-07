import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Activity,
  CheckCircle2,
  Laptop,
  Power,
  Radio,
  RefreshCw,
  Send,
  Smartphone,
  Speaker,
  Sun,
  Tablet,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  AdbAndroidDevice,
  AuraHealthSnapshot,
  CastSpeakerDevice,
  ConnectedScreenPeer,
  DoorBannerPreset,
  DoorPanelState,
  RoomSceneId,
  SystemTelemetry,
} from '../types';

interface EcosystemMeshViewProps {
  telemetry: SystemTelemetry | null;
  castSpeakers: CastSpeakerDevice[];
  adbDevices: AdbAndroidDevice[];
  adbInstalled: boolean;
  auraHealth: AuraHealthSnapshot;
  connectedPeers: ConnectedScreenPeer[];
  doorPanel: DoorPanelState;
  ipadDimLevel: number;
  autoNightDimmer: boolean;
  onUpdateDisplay: (payload: {
    dimLevel?: number;
    activeScene?: RoomSceneId;
    autoNightDimmer?: boolean;
  }) => Promise<void>;
  onUpdateAuraHealth: (patch: Partial<AuraHealthSnapshot>) => Promise<void>;
  onAdbRefresh: () => Promise<void>;
  onAdbOptimize: (serial?: string) => Promise<void>;
  onAdbControl: (payload: {
    serial?: string;
    action: 'brightness' | 'wake' | 'sleep' | 'open_url' | 'dnd_on' | 'dnd_off';
    brightnessPct?: number;
    url?: string;
  }) => Promise<void>;
  onScanRoomDevices: () => Promise<void>;
  onUpdateDoorPanel: (next: DoorPanelState) => Promise<void>;
  onCastControl: (payload: {
    ip: string;
    action: 'volume' | 'speak' | 'ambient' | 'radio' | 'briefing' | 'progressive_wakeup' | 'stop';
    volumePct?: number;
    muted?: boolean;
    text?: string;
    kind?: 'brown_focus' | 'night_rain';
    station?: 'fip' | 'fip_electro' | 'fip_jazz' | 'franceinfo';
  }) => Promise<void>;
  onToggleAutoStart: () => Promise<void>;
}

const DOOR_PRESETS: Array<{
  preset: DoorBannerPreset;
  label: string;
  headline: string;
  subline: string;
}> = [
  {
    preset: 'open',
    label: 'Chambre Libre',
    headline: 'CHAMBRE DE GHEDA',
    subline: 'Systèmes synchronisés • Entrée libre',
  },
  {
    preset: 'deep_work',
    label: 'Deep Work (Ne pas déranger)',
    headline: 'CONCENTRATION — NE PAS DÉRANGER',
    subline: 'Session de travail en cours • Merci de repasser plus tard',
  },
  {
    preset: 'recording',
    label: 'Tournage / Appel',
    headline: 'ENREGISTREMENT EN COURS',
    subline: 'Micro ouvert — Silence devant la porte SVP',
  },
  {
    preset: 'sleeping',
    label: 'Mode Sommeil',
    headline: 'REPOS EN COURS — SILENCE',
    subline: 'Réveil programmé • Ne pas frapper',
  },
];

export function EcosystemMeshView({
  telemetry,
  castSpeakers,
  auraHealth,
  connectedPeers,
  doorPanel,
  ipadDimLevel,
  autoNightDimmer,
  onUpdateDisplay,
  onUpdateAuraHealth,
  onScanRoomDevices,
  onUpdateDoorPanel,
  onCastControl,
  onToggleAutoStart,
}: EcosystemMeshViewProps) {
  const [qrSvg, setQrSvg] = useState<string>('');
  const [qrAuraSvg, setQrAuraSvg] = useState<string>('');
  const [customDoorMsg, setCustomDoorMsg] = useState('');
  const [announceText, setAnnounceText] = useState('');
  const [castingBusy, setCastingBusy] = useState(false);
  const [rescanningCast, setRescanningCast] = useState(false);

  const lanIp = telemetry?.lanIp || '192.168.0.42';
  const kortexWallUrl = `http://${lanIp}:5174/?ipad=1`;
  const auraPhoneUrl = 'https://aura-coach-gamma.vercel.app/';

  useEffect(() => {
    void QRCode.toString(kortexWallUrl, {
      type: 'svg',
      margin: 1,
      color: { dark: '#181a1f', light: '#f4f1ea' },
    }).then(setQrSvg);

    void QRCode.toString(auraPhoneUrl, {
      type: 'svg',
      margin: 1,
      color: { dark: '#181a1f', light: '#f4f1ea' },
    }).then(setQrAuraSvg);
  }, [kortexWallUrl, auraPhoneUrl]);

  const ipadOnline = connectedPeers.some((p) => p.role === 'ipad_wall');
  const phoneOnline = connectedPeers.some((p) => p.role === 'phone');

  async function handleSpeakCast(ip: string, textToSay: string) {
    if (!textToSay.trim()) return;
    setCastingBusy(true);
    try {
      await onCastControl({ ip, action: 'speak', text: textToSay });
      setAnnounceText('');
    } finally {
      setCastingBusy(false);
    }
  }

  return (
    <div style={{ padding: '1rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      {/* 1. Live Connected Ecosystem Matrix */}
      <section className="panel" aria-label="État de tous tes appareils connectés">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.8rem', flexWrap: 'wrap' }}>
          <div>
            <span className="eyebrow">Maillage Automatique Kortex</span>
            <h2 style={{ fontSize: '1.2rem', fontWeight: 800, marginTop: '0.2rem' }}>
              Tous tes appareils reliés en temps réel
            </h2>
            <p style={{ fontSize: '0.84rem', color: 'var(--text-dim)', marginTop: '0.2rem', maxInlineSize: '65ch' }}>
              Dès que tu ouvres le lien sur ton ancien iPad ou ton téléphone, il est reconnu automatiquement et se synchronise en moins de 50 ms avec ton PC et ton enceinte Google Home.
            </p>
          </div>

          <button
            type="button"
            className={telemetry?.autoStartEnabled ? 'btn-outline' : 'btn-solid'}
            onClick={() => void onToggleAutoStart()}
          >
            <Power size={14} aria-hidden="true" />
            {telemetry?.autoStartEnabled
              ? 'Démarrage Auto Windows : ACTIF'
              : 'Activer Démarrage Auto avec le PC'}
          </button>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
            gap: '0.65rem',
            marginTop: '1rem',
          }}
        >
          {/* Node 1: PC Server */}
          <div className="subcard" style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <Laptop size={18} aria-hidden="true" />
              <span className="led-dot-green" aria-hidden="true" />
            </div>
            <strong style={{ fontSize: '0.9rem' }}>PC Serveur ({telemetry?.hostname || 'Chambre'})</strong>
            <span className="mono" style={{ fontSize: '0.73rem', color: 'var(--text-faint)' }}>
              {lanIp} • CPU {telemetry?.cpuLoadPct ?? '—'}%
            </span>
          </div>

          {/* Node 2: Google Home "Chambre de Gheda" */}
          <div className="subcard" style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <Speaker size={18} aria-hidden="true" />
              <span className={castSpeakers.length > 0 ? 'led-dot-green' : 'led-dot'} aria-hidden="true" />
            </div>
            <strong style={{ fontSize: '0.9rem' }}>
              Google Home ({castSpeakers[0]?.name || 'Recherche...'})
            </strong>
            <span className="mono" style={{ fontSize: '0.73rem', color: 'var(--text-faint)' }}>
              {castSpeakers[0]
                ? `${castSpeakers[0].ip} • Vol. ${castSpeakers[0].volumePct}%`
                : 'Scan Wi-Fi auto'}
            </span>
          </div>

          {/* Node 3: Old iPad Wall Panel */}
          <div className="subcard" style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <Tablet size={18} aria-hidden="true" />
              <span className={ipadOnline ? 'led-dot-green' : 'led-dot'} aria-hidden="true" />
            </div>
            <strong style={{ fontSize: '0.9rem' }}>Ancien iPad Mural</strong>
            <span className="mono" style={{ fontSize: '0.73rem', color: 'var(--text-faint)' }}>
              {ipadOnline ? 'CONNECTÉ EN DIRECT' : 'Prêt — scanne le QR ci-dessous'}
            </span>
          </div>

          {/* Node 4: Phone + Aura Coach App */}
          <div className="subcard" style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <Smartphone size={18} aria-hidden="true" />
              <span className={phoneOnline ? 'led-dot-green' : 'led-dot'} aria-hidden="true" />
            </div>
            <strong style={{ fontSize: '0.9rem' }}>Téléphone & Aura Coach</strong>
            <span className="mono" style={{ fontSize: '0.73rem', color: 'var(--text-faint)' }}>
              {phoneOnline ? 'TÉLÉCOMMANDE ACTIVE' : 'En ligne 24/7 (Vercel)'}
            </span>
          </div>
        </div>
      </section>

      {/* 2. Live Google Home "Chambre de Gheda" Control + Door Sign Controller */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(330px, 1fr))', gap: '1rem' }}>
        {/* Google Home Native Cast Controller */}
        <section className="panel" aria-label="Contrôle Google Home">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Radio size={17} aria-hidden="true" />
            <h2 style={{ fontSize: '1.08rem', fontWeight: 800 }}>
              Enceinte Google Home — {castSpeakers[0]?.name || 'Chambre'}
            </h2>
          </div>
          <p style={{ fontSize: '0.82rem', color: 'var(--text-dim)', marginTop: '0.2rem' }}>
            Contrôle le son, diffuse une ambiance ou fais parler l’enceinte de ta chambre en français depuis n’importe quel écran.
          </p>

          {castSpeakers.length === 0 ? (
            <div style={{ marginTop: '0.8rem', display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
              <p style={{ fontSize: '0.83rem', color: 'var(--text-faint)' }}>
                Recherche automatique de ton enceinte Google Home sur le Wi-Fi (reprise auto toutes les 45 s)...
              </p>
              <button
                type="button"
                className="btn-outline"
                disabled={rescanningCast}
                onClick={async () => {
                  setRescanningCast(true);
                  try {
                    await onScanRoomDevices();
                  } finally {
                    setRescanningCast(false);
                  }
                }}
              >
                <RefreshCw size={14} aria-hidden="true" />
                {rescanningCast ? 'Scan Wi-Fi en cours...' : 'Forcer le scan Google Home'}
              </button>
            </div>
          ) : (
            castSpeakers.map((sp) => (
              <div key={sp.id} style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem', marginTop: '0.85rem' }}>
                <div className="subcard">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: '0.8rem', fontWeight: 700 }}>Volume de « {sp.name} »</span>
                    <span className="mono" style={{ fontSize: '0.82rem', fontWeight: 800 }}>{sp.volumePct}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={sp.volumePct}
                    onChange={(e) =>
                      void onCastControl({ ip: sp.ip, action: 'volume', volumePct: Number(e.target.value) })
                    }
                    style={{ inlineSize: '100%', marginTop: '0.35rem' }}
                  />
                </div>

                <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn-solid"
                    onClick={() => void onCastControl({ ip: sp.ip, action: 'briefing' })}
                  >
                    <Radio size={14} aria-hidden="true" /> Briefing Vocal
                  </button>
                  <button
                    type="button"
                    className="btn-outline"
                    onClick={() => void onCastControl({ ip: sp.ip, action: 'progressive_wakeup' })}
                  >
                    <Sun size={14} aria-hidden="true" /> Réveil Progressif
                  </button>
                  <button
                    type="button"
                    className="btn-outline"
                    onClick={() => void onCastControl({ ip: sp.ip, action: 'ambient', kind: 'brown_focus' })}
                  >
                    <Volume2 size={14} aria-hidden="true" /> Bruit Brun
                  </button>
                  <button
                    type="button"
                    className="btn-outline"
                    onClick={() => void onCastControl({ ip: sp.ip, action: 'ambient', kind: 'night_rain' })}
                  >
                    <Volume2 size={14} aria-hidden="true" /> Pluie Douce
                  </button>
                  <button
                    type="button"
                    className="btn-outline"
                    onClick={() => void onCastControl({ ip: sp.ip, action: 'stop' })}
                  >
                    <VolumeX size={14} aria-hidden="true" /> Stop
                  </button>
                </div>

                <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', alignItems: 'center' }}>
                  <span className="eyebrow" style={{ marginRight: '0.2rem' }}>Radios Live :</span>
                  {(
                    [
                      { id: 'fip', label: 'FIP' },
                      { id: 'fip_electro', label: 'FIP Electro' },
                      { id: 'fip_jazz', label: 'FIP Jazz' },
                      { id: 'franceinfo', label: 'France Info' },
                    ] as const
                  ).map((rad) => (
                    <button
                      key={rad.id}
                      type="button"
                      className="btn-outline"
                      onClick={() => void onCastControl({ ip: sp.ip, action: 'radio', station: rad.id })}
                      style={{ padding: '0.3rem 0.65rem', fontSize: '0.75rem' }}
                    >
                      {rad.label}
                    </button>
                  ))}
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleSpeakCast(sp.ip, announceText);
                  }}
                  style={{ display: 'flex', gap: '0.4rem' }}
                >
                  <input
                    type="text"
                    className="field-input"
                    placeholder="Faire dire une phrase au Google Home dans la chambre..."
                    value={announceText}
                    onChange={(e) => setAnnounceText(e.target.value)}
                  />
                  <button type="submit" className="btn-solid" disabled={castingBusy}>
                    <Send size={14} aria-hidden="true" /> Parler
                  </button>
                </form>
              </div>
            ))
          )}
        </section>

        {/* Live Wall iPad Door Banner Controller */}
        <section className="panel" aria-label="Affichage devant la chambre sur l'ancien iPad">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Tablet size={17} aria-hidden="true" />
            <h2 style={{ fontSize: '1.08rem', fontWeight: 800 }}>
              Écran de Porte (Synchronisé en direct sur l’iPad)
            </h2>
          </div>
          <p style={{ fontSize: '0.82rem', color: 'var(--text-dim)', marginTop: '0.2rem' }}>
            Clique depuis ton téléphone ou ton PC : l’iPad collé devant ta chambre change d’affichage instantanément.
          </p>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.45rem', marginTop: '0.8rem' }}>
            {DOOR_PRESETS.map((dp) => {
              const active = doorPanel.preset === dp.preset;
              return (
                <button
                  key={dp.preset}
                  type="button"
                  aria-pressed={active}
                  onClick={() =>
                    void onUpdateDoorPanel({
                      preset: dp.preset,
                      headline: dp.headline,
                      subline: dp.subline,
                      announceOnChange: doorPanel.announceOnChange,
                    })
                  }
                  className="subcard"
                  style={{
                    textAlign: 'left',
                    borderColor: active ? 'var(--led-warm)' : undefined,
                  }}
                >
                  <div style={{ fontWeight: 700, fontSize: '0.83rem', display: 'flex', alignItems: 'center', gap: 6 }}>
                    {active && <CheckCircle2 size={14} aria-hidden="true" />}
                    <span>{dp.label}</span>
                  </div>
                </button>
              );
            })}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!customDoorMsg.trim()) return;
              void onUpdateDoorPanel({
                preset: 'custom',
                headline: customDoorMsg.trim().toUpperCase(),
                subline: 'Message affiché en direct depuis Kortex',
                announceOnChange: doorPanel.announceOnChange,
              });
              setCustomDoorMsg('');
            }}
            style={{ display: 'flex', gap: '0.4rem', marginTop: '0.75rem' }}
          >
            <input
              type="text"
              className="field-input"
              placeholder="Ou écris un message personnalisé sur la porte (ex: Je dors jusqu'à 9h)..."
              value={customDoorMsg}
              onChange={(e) => setCustomDoorMsg(e.target.value)}
            />
            <button type="submit" className="btn-solid">
              Afficher
            </button>
          </form>

          <div className="subcard" style={{ marginTop: '0.75rem', display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              <label htmlFor="eco-ipad-dim" style={{ fontSize: '0.8rem', fontWeight: 700 }}>
                Luminosité iPad Mural à distance : <span className="mono">{ipadDimLevel}%</span>
              </label>
              <button
                type="button"
                className="btn-outline"
                aria-pressed={autoNightDimmer}
                onClick={() => void onUpdateDisplay({ autoNightDimmer: !autoNightDimmer })}
                style={{ padding: '0.26rem 0.6rem', fontSize: '0.73rem', minBlockSize: '30px' }}
              >
                {autoNightDimmer ? 'Auto Nuit 23h->25% : ON' : 'Auto Nuit : OFF'}
              </button>
            </div>
            <input
              id="eco-ipad-dim"
              type="range"
              min={15}
              max={100}
              step={5}
              value={ipadDimLevel}
              onChange={(e) => void onUpdateDisplay({ dimLevel: Number(e.target.value) })}
              style={{ inlineSize: '100%' }}
            />
          </div>
        </section>
      </div>

      {/* 2B. Point Santé Aura / Oura */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '1rem' }}>
        <section className="panel" aria-label="Synchronisation Santé Aura">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Activity size={17} aria-hidden="true" />
              <h2 style={{ fontSize: '1.08rem', fontWeight: 800 }}>Point Santé — Aura Coach</h2>
            </div>
            <a href={auraPhoneUrl} target="_blank" rel="noreferrer" className="btn-outline" style={{ fontSize: '0.74rem', padding: '0.3rem 0.65rem', textDecoration: 'none' }}>
              Ouvrir Aura
            </a>
          </div>
          <p style={{ fontSize: '0.82rem', color: 'var(--text-dim)', marginTop: '0.25rem' }}>
            Affiché en direct sur ton iPad mural et lu automatiquement chaque matin dans ton Briefing Vocal Google Home.
          </p>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '0.55rem', marginTop: '0.85rem' }}>
            <label className="subcard" style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.75rem', fontWeight: 600 }}>
              Récupération (%)
              <input
                type="number"
                min={0}
                max={100}
                className="field-input mono"
                value={auraHealth.recoveryPct}
                onChange={(e) => void onUpdateAuraHealth({ recoveryPct: Number(e.target.value) })}
              />
            </label>
            <label className="subcard" style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.75rem', fontWeight: 600 }}>
              Sommeil
              <input
                type="text"
                className="field-input mono"
                value={auraHealth.sleepHours}
                onChange={(e) => void onUpdateAuraHealth({ sleepHours: e.target.value })}
              />
            </label>
            <label className="subcard" style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.75rem', fontWeight: 600 }}>
              Énergie (%)
              <input
                type="number"
                min={0}
                max={100}
                className="field-input mono"
                value={auraHealth.energyPct}
                onChange={(e) => void onUpdateAuraHealth({ energyPct: Number(e.target.value) })}
              />
            </label>
          </div>
        </section>
      </div>

      {/* 3. Zero-Touch QR Pairing Cards for Old iPad & Phone */}
      <section className="panel" aria-label="QR Codes de connexion instantanée">
        <span className="eyebrow">Connexion Sans Clavier (Zéro Configuration)</span>
        <h2 style={{ fontSize: '1.08rem', fontWeight: 800, marginTop: '0.15rem' }}>
          Scanne une seule fois avec l’iPad et ton téléphone
        </h2>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '0.9rem', marginTop: '0.85rem' }}>
          <div className="subcard" style={{ display: 'flex', gap: '0.9rem', alignItems: 'center' }}>
            {qrSvg && (
              <div
                style={{ inlineSize: 108, blockSize: 108, flexShrink: 0, borderRadius: 10, overflow: 'hidden' }}
                dangerouslySetInnerHTML={{ __html: qrSvg }}
              />
            )}
            <div>
              <strong style={{ fontSize: '0.92rem', display: 'block' }}>1. QR Ancien iPad Mural</strong>
              <p style={{ fontSize: '0.78rem', color: 'var(--text-dim)', marginTop: '0.2rem' }}>
                Ouvre directement le mode Panneau Mural plein écran, anti-veille activé et luminosité jour/nuit auto.
              </p>
              <code className="mono" style={{ fontSize: '0.72rem', display: 'block', marginTop: '0.35rem' }}>
                {kortexWallUrl}
              </code>
              <a
                href={`http://${lanIp}:5174/api/ipad-profile.mobileconfig`}
                className="btn-outline"
                style={{ marginTop: '0.45rem', fontSize: '0.73rem', padding: '0.28rem 0.6rem', textDecoration: 'none' }}
              >
                Profil Plein Écran iPad (.mobileconfig)
              </a>
            </div>
          </div>

          <div className="subcard" style={{ display: 'flex', gap: '0.9rem', alignItems: 'center' }}>
            {qrAuraSvg && (
              <div
                style={{ inlineSize: 108, blockSize: 108, flexShrink: 0, borderRadius: 10, overflow: 'hidden' }}
                dangerouslySetInnerHTML={{ __html: qrAuraSvg }}
              />
            )}
            <div>
              <strong style={{ fontSize: '0.92rem', display: 'block', alignItems: 'center' }}>
                <Activity size={14} style={{ verticalAlign: '-2px', marginRight: 4 }} aria-hidden="true" />
                2. QR Téléphone — Aura Coach
              </strong>
              <p style={{ fontSize: '0.78rem', color: 'var(--text-dim)', marginTop: '0.2rem' }}>
                Ouvre directement ton app santé Aura Coach hébergée en ligne sur ton téléphone.
              </p>
              <code className="mono" style={{ fontSize: '0.72rem', display: 'block', marginTop: '0.35rem' }}>
                {auraPhoneUrl}
              </code>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
