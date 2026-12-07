import { useEffect, useState } from 'react';
import {
  Bluetooth,
  CheckSquare,
  CloudSun,
  Cpu,
  Gamepad2,
  HardDrive,
  Lightbulb,
  Lock,
  MonitorOff,
  Moon,
  Pause,
  Play,
  Plus,
  Power,
  RefreshCw,
  SkipForward,
  Square,
  Timer,
  Trash2,
  Volume1,
  Volume2,
  VolumeX,
  Wifi,
} from 'lucide-react';
import type {
  DeviceProtocol,
  HomeAssistantSettings,
  RoomDevice,
  RoomNote,
  RoomSceneId,
  SoundscapeMode,
  SystemTelemetry,
  WeatherData,
} from '../types';
import { soundEngine } from '../utils/soundEngine';
import { ModalDialog } from './ModalDialog';

interface RoomHubPanelProps {
  telemetry: SystemTelemetry | null;
  weather: WeatherData | null;
  roomDevices: RoomDevice[];
  homeAssistant: HomeAssistantSettings;
  notes: RoomNote[];
  activeScene: RoomSceneId;
  soundMode: SoundscapeMode;
  dimLevel: number;
  gamingMode: boolean;
  controllerDetected: boolean;
  focusRemainingSec: number;
  sleepRemainingSec: number;
  onStartFocusTimer: (minutes: number) => void;
  onSetSleepTimer: (minutes: number) => void;
  onToggleGamingMode: () => void;
  onSetPcVolume: (vol: number) => void;
  onChangeDimLevel: (val: number) => void;
  onSelectScene: (scene: RoomSceneId, sound: SoundscapeMode) => void;
  onScanRoomDevices: () => Promise<void>;
  onAddSmartDevice: (payload: {
    name: string;
    ip: string;
    category: RoomDevice['category'];
    protocol: DeviceProtocol;
    webhookOn?: string;
    webhookOff?: string;
    haEntityId?: string;
    haBaseUrl?: string;
    haToken?: string;
  }) => Promise<void>;
  onToggleSmartDevice: (id: string, powerOn?: boolean, brightness?: number) => Promise<void>;
  onPcCommand: (action: string) => Promise<void>;
  onNoteAction: (action: 'add' | 'toggle' | 'delete', payload: { id?: string; text?: string }) => void;
}

interface WebBluetoothNav {
  bluetooth?: {
    requestDevice: (opts: { acceptAllDevices?: boolean; optionalServices?: string[] }) => Promise<{
      id: string;
      name?: string;
    }>;
  };
}

function describeWeather(code: number): string {
  if (code === 0) return 'Dégagé';
  if (code <= 3) return 'Nuageux';
  if (code <= 48) return 'Brume';
  if (code <= 67) return 'Pluie';
  return 'Variable';
}

export function RoomHubPanel({
  telemetry,
  weather,
  roomDevices,
  homeAssistant,
  notes,
  activeScene,
  soundMode,
  dimLevel,
  gamingMode,
  controllerDetected,
  focusRemainingSec,
  sleepRemainingSec,
  onStartFocusTimer,
  onSetSleepTimer,
  onToggleGamingMode,
  onSetPcVolume,
  onChangeDimLevel,
  onSelectScene,
  onScanRoomDevices,
  onAddSmartDevice,
  onToggleSmartDevice,
  onPcCommand,
  onNoteAction,
}: RoomHubPanelProps) {
  const [clock, setClock] = useState(() => ({
    time: new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
    date: new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }),
  }));

  const [scanningRoom, setScanningRoom] = useState(false);
  const [addDeviceOpen, setAddDeviceOpen] = useState(false);
  const [audioVolume, setAudioVolume] = useState(28);
  const [newNote, setNewNote] = useState('');

  const [devName, setDevName] = useState('');
  const [devProtocol, setDevProtocol] = useState<DeviceProtocol>('wiz_udp');
  const [devCategory, setDevCategory] = useState<RoomDevice['category']>('light');
  const [devIp, setDevIp] = useState('');
  const [webhookOn, setWebhookOn] = useState('');
  const [webhookOff, setWebhookOff] = useState('');
  const [haBaseUrl, setHaBaseUrl] = useState(homeAssistant.baseUrl || 'http://homeassistant.local:8123');
  const [haToken, setHaToken] = useState(homeAssistant.token || '');
  const [haEntityId, setHaEntityId] = useState('');

  useEffect(() => {
    const timer = window.setInterval(() => {
      const now = new Date();
      setClock({
        time: now.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
        date: now.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }),
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  async function handleRunScan() {
    setScanningRoom(true);
    try {
      await onScanRoomDevices();
      const nav = navigator as unknown as WebBluetoothNav;
      if (nav.bluetooth) {
        try {
          const bt = await nav.bluetooth.requestDevice({ acceptAllDevices: true });
          if (bt.name) {
            await onAddSmartDevice({
              name: bt.name,
              ip: '',
              category: 'speaker',
              protocol: 'bluetooth_host',
            });
          }
        } catch {
          // optional desktop browser picker skipped
        }
      }
    } finally {
      setScanningRoom(false);
    }
  }

  async function handleSaveCustomDevice(e: React.FormEvent) {
    e.preventDefault();
    if (!devName.trim()) return;
    await onAddSmartDevice({
      name: devName,
      ip: devIp,
      category: devCategory,
      protocol: devProtocol,
      webhookOn,
      webhookOff,
      haEntityId,
      haBaseUrl,
      haToken,
    });
    setDevName('');
    setDevIp('');
    setAddDeviceOpen(false);
  }

  const lanUrl = telemetry?.lanIp ? `http://${telemetry.lanIp}:5174` : 'http://localhost:5174';
  const focusMin = Math.floor(focusRemainingSec / 60);
  const focusSec = String(focusRemainingSec % 60).padStart(2, '0');

  return (
    <aside style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }} aria-label="Console Chambre">
      {/* 1. Clock, Weather, Focus Pomodoro & Soundscapes */}
      <section className="panel">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.75rem' }}>
          <div>
            <span className="eyebrow" style={{ textTransform: 'capitalize' }}>
              {clock.date}
            </span>
            <div
              className="mono"
              style={{
                fontSize: 'clamp(2.15rem, 1.75rem + 2vw, 2.9rem)',
                fontWeight: 700,
                letterSpacing: '-0.04em',
                lineHeight: 1.05,
                marginTop: '0.25rem',
              }}
            >
              {clock.time}
            </div>
          </div>

          {weather && (
            <div className="subcard tabular" style={{ textAlign: 'right', padding: '0.55rem 0.78rem' }}>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontWeight: 700, fontSize: '1.08rem' }}>
                <CloudSun size={16} aria-hidden="true" />
                {weather.tempC}°C
              </div>
              <div style={{ fontSize: '0.73rem', color: 'var(--text-dim)' }}>{describeWeather(weather.weatherCode)}</div>
              <div style={{ fontSize: '0.68rem', color: 'var(--text-faint)' }}>
                Ressenti {weather.feelsLikeC}° • {weather.windKmh} km/h
              </div>
            </div>
          )}
        </div>

        {/* Pomodoro Focus Timer Bar */}
        <div
          className="subcard"
          style={{
            marginTop: '0.85rem',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '0.5rem',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
            <Timer size={15} aria-hidden="true" />
            <span className="mono" style={{ fontSize: '0.82rem', fontWeight: 700 }}>
              {focusRemainingSec > 0 ? `Focus : ${focusMin}:${focusSec}` : 'Minuteur Deep Work'}
            </span>
          </div>
          <div style={{ display: 'flex', gap: '0.3rem' }}>
            {[25, 50, 90].map((m) => (
              <button
                key={m}
                type="button"
                className="btn-outline"
                onClick={() => onStartFocusTimer(m)}
                style={{ padding: '0.28rem 0.55rem', fontSize: '0.73rem', minBlockSize: '30px' }}
              >
                {m}m
              </button>
            ))}
            {focusRemainingSec > 0 && (
              <button
                type="button"
                className="btn-outline"
                onClick={() => onStartFocusTimer(0)}
                style={{ padding: '0.28rem 0.55rem', fontSize: '0.73rem', minBlockSize: '30px' }}
              >
                Stop
              </button>
            )}
          </div>
        </div>

        {/* Sleep Timer Bar (Auto PC & Room Shutdown) */}
        <div
          className="subcard"
          style={{
            marginTop: '0.5rem',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '0.5rem',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
            <Moon size={14} aria-hidden="true" />
            <span className="mono" style={{ fontSize: '0.8rem', fontWeight: 700 }}>
              {sleepRemainingSec > 0 ? `Extinction auto : ${Math.ceil(sleepRemainingSec / 60)}m` : 'Sleep Timer Nuit'}
            </span>
          </div>
          <div style={{ display: 'flex', gap: '0.3rem' }}>
            {[15, 30, 45, 60].map((m) => (
              <button
                key={m}
                type="button"
                className="btn-outline"
                onClick={() => onSetSleepTimer(m)}
                style={{ padding: '0.26rem 0.5rem', fontSize: '0.72rem', minBlockSize: '28px' }}
              >
                {m}m
              </button>
            ))}
            {sleepRemainingSec > 0 && (
              <button
                type="button"
                className="btn-outline"
                onClick={() => onSetSleepTimer(0)}
                style={{ padding: '0.26rem 0.5rem', fontSize: '0.72rem', minBlockSize: '28px' }}
              >
                Stop
              </button>
            )}
          </div>
        </div>

        {weather?.hourly && weather.hourly.length > 0 && (
          <div
            className="subcard"
            style={{
              marginTop: '0.5rem',
              display: 'grid',
              gridTemplateColumns: 'repeat(6, minmax(0, 1fr))',
              gap: '0.25rem',
              padding: '0.5rem',
              textAlign: 'center',
            }}
          >
            {weather.hourly.slice(0, 6).map((pt) => (
              <div key={pt.hour} className="mono" style={{ fontSize: '0.7rem' }}>
                <div style={{ color: 'var(--text-faint)' }}>{pt.hour}</div>
                <div style={{ fontWeight: 700 }}>{pt.tempC}°</div>
                <div style={{ fontSize: '0.64rem', color: pt.rainPct >= 40 ? 'var(--accent-readable)' : 'var(--text-faint)' }}>
                  {pt.rainPct}%
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Room Atmosphere & iPad Screen Dimmer */}
        <div style={{ marginTop: '0.85rem' }}>
          <span className="eyebrow">Scènes d’ambiance & Son</span>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '0.45rem', marginTop: '0.45rem' }}>
            {(
              [
                { id: 'deep_work', label: 'Deep Work', sub: 'Bruit Brun', sound: 'brown_focus', dim: 100 },
                { id: 'morning_launch', label: 'Onde 40 Hz', sub: 'Concentration', sound: 'alpha_40hz', dim: 100 },
                { id: 'night_chill', label: 'Veille Nuit', sub: 'Pluie + Tamisé', sound: 'night_rain', dim: 35 },
                { id: 'stealth', label: 'Silence', sub: 'Audio coupé', sound: 'off', dim: 85 },
              ] as const
            ).map((sc) => {
              const active = activeScene === sc.id;
              return (
                <button
                  key={sc.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    onChangeDimLevel(sc.dim);
                    onSelectScene(sc.id, sc.sound);
                  }}
                  className="subcard"
                  style={{
                    textAlign: 'left',
                    borderColor: active ? 'var(--led-warm)' : undefined,
                  }}
                >
                  <div style={{ fontWeight: 700, fontSize: '0.84rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                    {active && <span className="led-dot" aria-hidden="true" />}
                    <span>{sc.label}</span>
                  </div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-faint)', marginTop: '0.1rem' }}>{sc.sub}</div>
                </button>
              );
            })}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginTop: '0.8rem' }}>
            <label style={{ fontSize: '0.74rem', fontWeight: 600, color: 'var(--text-dim)' }}>
              <span className="tabular">Luminosité écran iPad : {dimLevel}%</span>
              <input
                type="range"
                min={15}
                max={100}
                value={dimLevel}
                onChange={(e) => onChangeDimLevel(Number(e.target.value))}
                style={{ inlineSize: '100%', marginTop: '0.2rem' }}
              />
            </label>
            <label style={{ fontSize: '0.74rem', fontWeight: 600, color: 'var(--text-dim)' }}>
              <span className="tabular">Volume ambiance ({soundMode === 'off' ? 'Off' : 'Actif'}) : {audioVolume}%</span>
              <input
                type="range"
                min={0}
                max={80}
                value={audioVolume}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setAudioVolume(v);
                  soundEngine.setVolume(v / 100);
                }}
                style={{ inlineSize: '100%', marginTop: '0.2rem' }}
              />
            </label>
          </div>
        </div>
      </section>

      {/* 2. Remote PC Controller */}
      <section className="panel" aria-label="Télécommande du PC de la chambre">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          <div>
            <span className="eyebrow">Pont PC Chambre</span>
            <h2 style={{ fontSize: '0.98rem', fontWeight: 700, marginTop: '0.1rem' }}>
              Télécommande {telemetry?.hostname || 'PC Principal'}
            </h2>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              className={gamingMode ? 'btn-solid' : 'btn-outline'}
              aria-pressed={gamingMode}
              onClick={onToggleGamingMode}
              style={{ fontSize: '0.73rem', padding: '0.3rem 0.6rem', minBlockSize: '30px' }}
            >
              <Gamepad2 size={13} aria-hidden="true" />
              {gamingMode ? 'Gaming : ON' : controllerDetected ? 'Mode Gaming (DualSense)' : 'Mode Gaming'}
            </button>
            <span className="mono" style={{ fontSize: '0.73rem', color: 'var(--text-faint)' }}>
              CPU {telemetry?.cpuLoadPct ?? '—'}% • RAM {telemetry?.ramPct ?? '—'}%
              {typeof telemetry?.diskFreeGb === 'number' ? ` • C: ${telemetry.diskFreeGb} Go libres` : ''}
            </span>
          </div>
        </div>

        {/* Live Hardware CPU Oscilloscope Sparkline */}
        {telemetry?.cpuHistory && telemetry.cpuHistory.length > 2 && (
          <svg
            viewBox="0 0 240 28"
            style={{ inlineSize: '100%', blockSize: '26px', display: 'block', marginTop: '0.45rem' }}
            role="img"
            aria-label="Courbe charge processeur temps réel"
          >
            <polyline
              fill="none"
              stroke="var(--led-warm)"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              points={telemetry.cpuHistory
                .map((v, idx, arr) => {
                  const x = (idx / Math.max(1, arr.length - 1)) * 240;
                  const y = 25 - (Math.min(100, Math.max(0, v)) / 100) * 22;
                  return `${x.toFixed(1)},${y.toFixed(1)}`;
                })
                .join(' ')}
            />
          </svg>
        )}

        {telemetry?.nowPlaying && (
          <div className="subcard" style={{ marginTop: '0.5rem', padding: '0.5rem 0.75rem', fontSize: '0.78rem' }}>
            <span className="eyebrow">En lecture sur PC : </span>
            <strong>{telemetry.nowPlaying}</strong>
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '0.45rem', marginTop: '0.75rem' }}>
          <button type="button" className="btn-outline" onClick={() => void onPcCommand('media_play_pause')}>
            <Play size={14} aria-hidden="true" />
            <Pause size={14} aria-hidden="true" />
            Play/Pause
          </button>
          <button type="button" className="btn-outline" onClick={() => void onPcCommand('media_next')}>
            <SkipForward size={14} aria-hidden="true" />
            Suivant
          </button>
          <button type="button" className="btn-outline" onClick={() => void onPcCommand('vol_mute')}>
            <VolumeX size={14} aria-hidden="true" />
            Muet
          </button>
          <button type="button" className="btn-outline" onClick={() => void onPcCommand('vol_down')}>
            <Volume1 size={14} aria-hidden="true" />
            Son -
          </button>
          <button type="button" className="btn-outline" onClick={() => void onPcCommand('vol_up')}>
            <Volume2 size={14} aria-hidden="true" />
            Son +
          </button>
          <button type="button" className="btn-outline" onClick={() => void onPcCommand('screen_off')}>
            <MonitorOff size={14} aria-hidden="true" />
            Écran Off
          </button>
        </div>

        <label style={{ display: 'block', marginTop: '0.6rem', fontSize: '0.74rem', fontWeight: 600, color: 'var(--text-dim)' }}>
          <span className="tabular">Volume exact Windows : {telemetry?.pcVolumePct ?? 50}%</span>
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={telemetry?.pcVolumePct ?? 50}
            onChange={(e) => onSetPcVolume(Number(e.target.value))}
            style={{ inlineSize: '100%', marginTop: '0.2rem' }}
          />
        </label>

        <div style={{ display: 'flex', gap: '0.35rem', marginTop: '0.55rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <span className="eyebrow" style={{ marginRight: 2 }}>Ouvrir sur PC :</span>
          <button
            type="button"
            className="btn-outline"
            onClick={() => void onPcCommand('open_youtube')}
            style={{ fontSize: '0.73rem', padding: '0.3rem 0.6rem' }}
          >
            YouTube
          </button>
          <button
            type="button"
            className="btn-outline"
            onClick={() => void onPcCommand('open_spotify')}
            style={{ fontSize: '0.73rem', padding: '0.3rem 0.6rem' }}
          >
            Spotify
          </button>
          <button
            type="button"
            className="btn-outline"
            onClick={() => void onPcCommand('open_aura')}
            style={{ fontSize: '0.73rem', padding: '0.3rem 0.6rem' }}
          >
            Aura Fitbit Air
          </button>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.65rem', gap: '0.5rem', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.75rem', color: 'var(--text-dim)' }}>
            <Wifi size={14} aria-hidden="true" />
            <span>Lien iPad :</span>
            <code className="mono" style={{ fontWeight: 700, color: 'var(--text-main)' }}>{lanUrl}</code>
          </div>
          <button
            type="button"
            className="btn-outline"
            style={{ fontSize: '0.74rem', padding: '0.35rem 0.65rem' }}
            onClick={() => void onPcCommand('lock_pc')}
          >
            <Lock size={13} aria-hidden="true" /> Verrouiller PC
          </button>
        </div>
      </section>

      {/* 3. Universal Room Devices */}
      <section className="panel" aria-label="Objets connectés de la chambre">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          <div>
            <span className="eyebrow">Domotique & Réseau Local</span>
            <h2 style={{ fontSize: '0.98rem', fontWeight: 700, marginTop: '0.1rem' }}>
              Objets de la chambre ({roomDevices.length})
            </h2>
          </div>
          <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn-outline"
              onClick={() => void onToggleSmartDevice('__all_off__')}
              style={{ fontSize: '0.75rem', padding: '0.4rem 0.65rem' }}
            >
              Tout Off
            </button>
            <button
              type="button"
              className="btn-outline"
              disabled={scanningRoom}
              onClick={() => void handleRunScan()}
              style={{ fontSize: '0.75rem', padding: '0.4rem 0.65rem' }}
            >
              <RefreshCw size={13} aria-hidden="true" />
              {scanningRoom ? 'Scan...' : 'Scanner'}
            </button>
            <button
              type="button"
              className="btn-solid"
              onClick={() => setAddDeviceOpen(true)}
              style={{ fontSize: '0.75rem', padding: '0.4rem 0.75rem' }}
            >
              <Plus size={13} aria-hidden="true" />
              Connecter
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', marginTop: '0.75rem' }}>
          {roomDevices.map((dev) => {
            const controllable = dev.protocol !== 'lan_discovered' && dev.protocol !== 'bluetooth_host';
            return (
              <div
                key={dev.id}
                className="subcard"
                style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', padding: '0.7rem 0.85rem' }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', minInlineSize: 0 }}>
                    <span className={dev.powerOn ? 'led-dot-green' : 'led-dot'} aria-hidden="true" />
                    <div style={{ minInlineSize: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: '0.84rem' }}>{dev.name}</div>
                      <div className="mono" style={{ fontSize: '0.7rem', color: 'var(--text-faint)' }}>
                        {dev.ip ? `${dev.ip} • ` : ''}
                        {dev.vendor || dev.protocol}
                      </div>
                    </div>
                  </div>

                  {controllable ? (
                    <button
                      type="button"
                      className="btn-outline"
                      aria-pressed={dev.powerOn}
                      onClick={() => void onToggleSmartDevice(dev.id, !dev.powerOn, dev.brightness)}
                      style={{ padding: '0.35rem 0.7rem', fontSize: '0.75rem' }}
                    >
                      <Power size={13} aria-hidden="true" />
                      {dev.powerOn ? 'On' : 'Off'}
                    </button>
                  ) : dev.mac ? (
                    <button
                      type="button"
                      className="btn-outline"
                      onClick={() =>
                        void fetch('/api/room/wol', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ mac: dev.mac }),
                        })
                      }
                      style={{ padding: '0.3rem 0.6rem', fontSize: '0.72rem' }}
                    >
                      Réveil WoL
                    </button>
                  ) : (
                    <span className="mono" style={{ fontSize: '0.7rem', color: 'var(--text-faint)' }}>
                      EN LIGNE
                    </span>
                  )}
                </div>

                {controllable && dev.category === 'light' && dev.powerOn && (
                  <input
                    type="range"
                    min={10}
                    max={100}
                    value={dev.brightness ?? 80}
                    aria-label={`Intensité de ${dev.name}`}
                    onChange={(e) => void onToggleSmartDevice(dev.id, true, Number(e.target.value))}
                  />
                )}
              </div>
            );
          })}
        </div>

        <div
          style={{
            marginTop: '0.75rem',
            paddingTop: '0.65rem',
            borderTop: '1px solid var(--border-line)',
            display: 'flex',
            justifyContent: 'space-between',
            fontSize: '0.74rem',
            color: 'var(--text-faint)',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <Cpu size={13} aria-hidden="true" /> {telemetry?.cpuCores ?? '—'} cœurs
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <HardDrive size={13} aria-hidden="true" /> {telemetry ? `${telemetry.ramUsedGb}/${telemetry.ramTotalGb} Go` : '—'}
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <Bluetooth size={13} aria-hidden="true" /> Pont actif
          </span>
        </div>
      </section>

      {/* 4. Room Tasks */}
      <section className="panel" aria-label="Mémo Chambre">
        <span className="eyebrow">Mémo Chambre</span>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!newNote.trim()) return;
            onNoteAction('add', { text: newNote });
            setNewNote('');
          }}
          style={{ display: 'flex', gap: '0.4rem', marginTop: '0.55rem' }}
        >
          <input
            type="text"
            className="field-input"
            placeholder="Ajouter une tâche..."
            value={newNote}
            onChange={(e) => setNewNote(e.target.value)}
            aria-label="Nouvelle tâche"
          />
          <button type="submit" className="btn-solid" aria-label="Ajouter" style={{ paddingInline: '0.8rem' }}>
            <Plus size={16} aria-hidden="true" />
          </button>
        </form>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', marginTop: '0.65rem' }}>
          {notes.map((n) => (
            <div
              key={n.id}
              className="subcard"
              style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.55rem 0.75rem' }}
            >
              <button
                type="button"
                onClick={() => onNoteAction('toggle', { id: n.id })}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.5rem',
                  textAlign: 'left',
                  flex: 1,
                  textDecoration: n.done ? 'line-through' : 'none',
                  opacity: n.done ? 0.55 : 1,
                  fontSize: '0.83rem',
                }}
              >
                {n.done ? <CheckSquare size={15} aria-hidden="true" /> : <Square size={15} aria-hidden="true" />}
                <span>{n.text}</span>
              </button>
              <button
                type="button"
                onClick={() => onNoteAction('delete', { id: n.id })}
                aria-label="Supprimer"
                style={{ padding: '0.25rem', color: 'var(--text-faint)' }}
              >
                <Trash2 size={14} aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      </section>

      <ModalDialog
        open={addDeviceOpen}
        onClose={() => setAddDeviceOpen(false)}
        title="Connecter un équipement de ta chambre"
        subtitle="Pilotable ensuite depuis ton vieil iPad, les routines horaires, Siri et l'assistant vocal"
      >
        <form onSubmit={(e) => void handleSaveCustomDevice(e)} style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <label style={{ fontSize: '0.8rem', fontWeight: 600, display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
            Nom dans la chambre
            <input
              type="text"
              className="field-input"
              required
              placeholder="Ruban LED Bureau"
              value={devName}
              onChange={(e) => setDevName(e.target.value)}
            />
          </label>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.6rem' }}>
            <label style={{ fontSize: '0.8rem', fontWeight: 600, display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
              Protocole
              <select
                className="field-input"
                value={devProtocol}
                onChange={(e) => setDevProtocol(e.target.value as DeviceProtocol)}
              >
                <option value="wiz_udp">Philips WiZ (Wi-Fi Local UDP)</option>
                <option value="govee_udp">Govee LAN Control (UDP)</option>
                <option value="wled_http">Ruban WLED (HTTP Local)</option>
                <option value="shelly_http">Prise Shelly (HTTP Local)</option>
                <option value="home_assistant">Home Assistant (Hue, Tapo, Matter...)</option>
                <option value="webhook">Webhook URL (SmartLife / Tuya / IFTTT)</option>
              </select>
            </label>

            <label style={{ fontSize: '0.8rem', fontWeight: 600, display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
              Catégorie
              <select
                className="field-input"
                value={devCategory}
                onChange={(e) => setDevCategory(e.target.value as RoomDevice['category'])}
              >
                <option value="light">Éclairage / LED</option>
                <option value="plug">Prise connectée</option>
                <option value="speaker">Enceinte / Audio</option>
                <option value="screen">Écran / TV</option>
              </select>
            </label>
          </div>

          {(devProtocol === 'wiz_udp' || devProtocol === 'govee_udp' || devProtocol === 'wled_http' || devProtocol === 'shelly_http') && (
            <label style={{ fontSize: '0.8rem', fontWeight: 600, display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
              Adresse IP locale (ex: 192.168.0.55)
              <input
                type="text"
                className="field-input mono"
                placeholder="192.168.0.55"
                value={devIp}
                onChange={(e) => setDevIp(e.target.value)}
              />
            </label>
          )}

          {devProtocol === 'home_assistant' && (
            <>
              <label style={{ fontSize: '0.8rem', fontWeight: 600, display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                URL Home Assistant
                <input type="text" className="field-input mono" value={haBaseUrl} onChange={(e) => setHaBaseUrl(e.target.value)} />
              </label>
              <label style={{ fontSize: '0.8rem', fontWeight: 600, display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                Token d’accès longue durée
                <input type="password" className="field-input mono" value={haToken} onChange={(e) => setHaToken(e.target.value)} />
              </label>
              <label style={{ fontSize: '0.8rem', fontWeight: 600, display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                Entity ID
                <input type="text" className="field-input mono" placeholder="light.chambre_led" value={haEntityId} onChange={(e) => setHaEntityId(e.target.value)} />
              </label>
            </>
          )}

          {devProtocol === 'webhook' && (
            <>
              <label style={{ fontSize: '0.8rem', fontWeight: 600, display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                URL Webhook Allumer
                <input type="url" className="field-input mono" value={webhookOn} onChange={(e) => setWebhookOn(e.target.value)} />
              </label>
              <label style={{ fontSize: '0.8rem', fontWeight: 600, display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                URL Webhook Éteindre
                <input type="url" className="field-input mono" value={webhookOff} onChange={(e) => setWebhookOff(e.target.value)} />
              </label>
            </>
          )}

          <button type="submit" className="btn-solid">
            <Lightbulb size={15} aria-hidden="true" />
            Ajouter à ma chambre
          </button>
        </form>
      </ModalDialog>
    </aside>
  );
}
