import { useEffect, useState } from 'react';
import {
  Activity,
  CloudSun,
  Gamepad2,
  Mic,
  MonitorOff,
  Moon,
  Pause,
  Play,
  Power,
  Radio,
  Send,
  Speaker,
  Sun,
  Timer,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  AuraHealthSnapshot,
  CastSpeakerDevice,
  DoorPanelState,
  FounderTrackerState,
  ProvenVenture,
  RoomDevice,
  RoomSceneId,
  SoundscapeMode,
  SystemTelemetry,
  WeatherData,
} from '../types';

interface StandbyIpadViewProps {
  telemetry: SystemTelemetry | null;
  weather: WeatherData | null;
  devices: RoomDevice[];
  castSpeakers: CastSpeakerDevice[];
  doorPanel: DoorPanelState;
  ideas: ProvenVenture[];
  auraHealth: AuraHealthSnapshot;
  founderTracker: FounderTrackerState;
  gamingMode: boolean;
  dimLevel: number;
  sseConnected: boolean;
  listening: boolean;
  jarvisWakeMode: boolean;
  jarvisArmed: boolean;
  focusRemainingSec: number;
  sleepRemainingSec: number;
  onChangeDimLevel: (val: number) => void;
  onPcCommand: (action: string) => Promise<void>;
  onToggleGamingMode: () => void;
  onSetSleepTimer: (minutes: number) => void;
  onAllLightsOff: () => Promise<void>;
  onSelectScene: (scene: RoomSceneId, sound: SoundscapeMode) => void;
  onTriggerVoice: () => void;
  onToggleJarvisWake: () => void;
  onStartFocusTimer: (minutes: number) => void;
  onUpdateDoorPanel: (next: DoorPanelState) => Promise<void>;
  onRingIntercom: (message: string) => Promise<void>;
  onDismissReply: () => void;
  onCastControl: (payload: {
    ip: string;
    action: 'volume' | 'speak' | 'ambient' | 'radio' | 'briefing' | 'progressive_wakeup' | 'stop';
    volumePct?: number;
    text?: string;
    kind?: 'brown_focus' | 'night_rain';
    station?: 'fip' | 'fip_electro' | 'fip_jazz' | 'franceinfo';
  }) => Promise<void>;
}

export function StandbyIpadView({
  telemetry,
  weather,
  devices,
  castSpeakers,
  doorPanel,
  ideas,
  auraHealth,
  founderTracker,
  gamingMode,
  dimLevel,
  sseConnected,
  listening,
  jarvisWakeMode,
  jarvisArmed,
  focusRemainingSec,
  sleepRemainingSec,
  onChangeDimLevel,
  onPcCommand,
  onToggleGamingMode,
  onSetSleepTimer,
  onAllLightsOff,
  onSelectScene,
  onTriggerVoice,
  onToggleJarvisWake,
  onStartFocusTimer,
  onUpdateDoorPanel,
  onRingIntercom,
  onDismissReply,
  onCastControl,
}: StandbyIpadViewProps) {
  const [customIntercom, setCustomIntercom] = useState('');
  const [clock, setClock] = useState(() => {
    const d = new Date();
    return {
      hm: d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }),
      sec: String(d.getSeconds()).padStart(2, '0'),
      date: d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }),
    };
  });

  useEffect(() => {
    const t = window.setInterval(() => {
      const d = new Date();
      setClock({
        hm: d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }),
        sec: String(d.getSeconds()).padStart(2, '0'),
        date: d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }),
      });
    }, 1000);
    return () => window.clearInterval(t);
  }, []);

  const topIdea = ideas[0];
  const primarySpeaker = castSpeakers[0];
  const focusMin = Math.floor(focusRemainingSec / 60);
  const focusSec = String(focusRemainingSec % 60).padStart(2, '0');
  const sleepMin = Math.ceil(sleepRemainingSec / 60);
  const currentMrr = (founderTracker?.projects || []).reduce(
    (sum, p) => sum + (p.payingClients || 0) * (p.priceEur || 0),
    0
  );
  const goalMrr = Math.max(100, founderTracker?.monthlyGoalEur || 3000);

  const isBusyDoor = doorPanel.preset === 'deep_work' || doorPanel.preset === 'recording' || doorPanel.preset === 'sleeping';

  return (
    <div className="standby-stage" aria-label="Panneau Mural iPad Chambre">
      {/* 1. Prominent Synchronized Bedroom Door Status Banner */}
      <div
        className="panel"
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '1rem',
          borderColor: isBusyDoor ? 'var(--led-warm)' : 'var(--led-sage)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <span
            className={isBusyDoor ? 'led-dot' : 'led-dot-green'}
            style={{ inlineSize: 12, blockSize: 12 }}
            aria-hidden="true"
          />
          <div>
            <div style={{ fontSize: 'clamp(1.1rem, 0.95rem + 1.2vw, 1.55rem)', fontWeight: 800, letterSpacing: '-0.02em' }}>
              {doorPanel.headline}
            </div>
            <div style={{ fontSize: '0.84rem', color: 'var(--text-dim)' }}>{doorPanel.subline}</div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn-outline"
            aria-pressed={doorPanel.preset === 'open'}
            onClick={() =>
              void onUpdateDoorPanel({
                preset: 'open',
                headline: 'CHAMBRE DE GHEDA',
                subline: 'Systèmes synchronisés • Entrée libre',
                announceOnChange: false,
              })
            }
          >
            Libre
          </button>
          <button
            type="button"
            className="btn-outline"
            aria-pressed={doorPanel.preset === 'deep_work'}
            onClick={() =>
              void onUpdateDoorPanel({
                preset: 'deep_work',
                headline: 'CONCENTRATION — NE PAS DÉRANGER',
                subline: 'Session Deep Work en cours',
                announceOnChange: false,
              })
            }
          >
            Focus
          </button>
          <button
            type="button"
            className="btn-outline"
            aria-pressed={doorPanel.preset === 'recording'}
            onClick={() =>
              void onUpdateDoorPanel({
                preset: 'recording',
                headline: 'ENREGISTREMENT EN COURS',
                subline: 'Silence devant la porte SVP',
                announceOnChange: false,
              })
            }
          >
            Tournage
          </button>
        </div>
      </div>

      {/* Incoming Live Reply from inside the Bedroom (PC/Phone -> Wall iPad) */}
      {doorPanel.lastReply && (
        <div
          role="alert"
          className="panel"
          style={{
            borderColor: 'var(--led-sage)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '0.85rem',
            padding: '0.85rem 1.15rem',
          }}
        >
          <div>
            <span className="eyebrow" style={{ color: 'var(--led-sage)' }}>
              Réponse depuis la chambre
            </span>
            <div style={{ fontSize: 'clamp(1.05rem, 0.9rem + 1vw, 1.4rem)', fontWeight: 800, marginTop: 2 }}>
              {doorPanel.lastReply.message}
            </div>
          </div>
          <button type="button" className="btn-outline" onClick={onDismissReply}>
            OK
          </button>
        </div>
      )}

      {/* Door Intercom Strip (For anyone standing outside the bedroom door!) */}
      <div
        className="subcard"
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '0.6rem',
          padding: '0.7rem 1rem',
        }}
      >
        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <span className="eyebrow">Interphone porte :</span>
          {['Quelqu’un devant la porte', 'On passe à table', 'Besoin de toi 2 minutes'].map((msg) => (
            <button
              key={msg}
              type="button"
              className="btn-outline"
              onClick={() => void onRingIntercom(msg)}
              style={{ fontSize: '0.76rem', padding: '0.35rem 0.7rem' }}
            >
              {msg}
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!customIntercom.trim()) return;
            void onRingIntercom(customIntercom.trim());
            setCustomIntercom('');
          }}
          style={{ display: 'flex', gap: '0.35rem', flex: '1 1 220px', maxInlineSize: '320px' }}
        >
          <input
            type="text"
            className="field-input"
            aria-label="Message libre interphone vers la chambre"
            placeholder="Autre message vers la chambre..."
            value={customIntercom}
            onChange={(e) => setCustomIntercom(e.target.value)}
            style={{ padding: '0.35rem 0.65rem', fontSize: '0.78rem' }}
          />
          <button type="submit" className="btn-solid" aria-label="Envoyer le message interphone" style={{ paddingInline: '0.65rem' }}>
            <Send size={13} aria-hidden="true" />
          </button>
        </form>
      </div>

      {/* 2. Monumental Center Clock + Weather + Top Venture */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '1.5rem',
          paddingBlock: '0.4rem',
        }}
      >
        <div>
          <span className="eyebrow" style={{ fontSize: '0.82rem', textTransform: 'capitalize' }}>
            {clock.date}
          </span>
          <div className="mono" style={{ display: 'flex', alignItems: 'baseline', gap: '0.55rem', marginTop: '0.15rem' }}>
            <span
              style={{
                fontSize: 'clamp(4rem, 2.8rem + 8.5vw, 8.2rem)',
                fontWeight: 800,
                letterSpacing: '-0.05em',
                lineHeight: 0.92,
              }}
            >
              {clock.hm}
            </span>
            <span style={{ fontSize: 'clamp(1.4rem, 1rem + 2.2vw, 2.6rem)', color: 'var(--text-faint)', fontWeight: 600 }}>
              {clock.sec}
            </span>
          </div>
          <div className="mono" style={{ fontSize: '0.78rem', color: 'var(--text-dim)', marginTop: '0.4rem', display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
            <span className={sseConnected ? 'led-dot-green' : 'led-dot'} aria-hidden="true" />
            <span>{sseConnected ? 'SYNCHRO DIRECT' : 'RECONNEXION...'}</span>
            <span>• {devices.length} équipements • PC CPU {telemetry?.cpuLoadPct ?? '—'}%</span>
            {typeof telemetry?.pingMs === 'number' && <span>• Ping {telemetry.pingMs}ms</span>}
            {primarySpeaker && <span>• Google Home « {primarySpeaker.name} » ({primarySpeaker.volumePct}%)</span>}
          </div>
          {telemetry?.nowPlaying && (
            <div style={{ fontSize: '0.8rem', color: 'var(--text-main)', marginTop: '0.35rem', fontWeight: 600 }}>
              <span className="eyebrow" style={{ marginRight: '0.4rem' }}>En lecture PC :</span>
              {telemetry.nowPlaying}
            </div>
          )}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem', minInlineSize: '280px', flex: '1 1 320px', maxInlineSize: '460px' }}>
          {weather && (
            <div className="panel tabular" style={{ padding: '0.85rem 1.1rem', display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                  <CloudSun size={22} aria-hidden="true" />
                  <div>
                    <div style={{ fontWeight: 800, fontSize: '1.25rem', lineHeight: 1 }}>{weather.tempC}°C</div>
                    <div style={{ fontSize: '0.74rem', color: 'var(--text-faint)', marginTop: 2 }}>
                      Ressenti {weather.feelsLikeC}° • Vent {weather.windKmh} km/h
                    </div>
                  </div>
                </div>
                <label style={{ fontSize: '0.72rem', fontWeight: 600, textAlign: 'right' }}>
                  <span className="tabular">iPad {dimLevel}%</span>
                  <input
                    type="range"
                    min={15}
                    max={100}
                    value={dimLevel}
                    onChange={(e) => onChangeDimLevel(Number(e.target.value))}
                    style={{ display: 'block', inlineSize: '96px', marginTop: 4 }}
                  />
                </label>
              </div>
              {weather.hourly && weather.hourly.length > 0 && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, minmax(0, 1fr))', gap: '0.25rem', paddingTop: '0.4rem', borderTop: '1px solid var(--border-line)', textAlign: 'center' }}>
                  {weather.hourly.slice(0, 6).map((pt) => (
                    <div key={pt.hour} className="mono" style={{ fontSize: '0.69rem' }}>
                      <div style={{ color: 'var(--text-faint)' }}>{pt.hour}</div>
                      <div style={{ fontWeight: 700 }}>{pt.tempC}°</div>
                      <div style={{ fontSize: '0.63rem', color: pt.rainPct >= 40 ? 'var(--accent-readable)' : 'var(--text-faint)' }}>
                        {pt.rainPct}%
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Aura Fitbit Air + Founder MRR Goal Strip */}
          <div className="panel" style={{ padding: '0.8rem 1.1rem', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              <span className="eyebrow" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <Activity size={13} aria-hidden="true" /> Aura Fitbit Air
              </span>
              <div className="mono" style={{ display: 'flex', gap: '0.65rem', fontSize: '0.78rem', fontWeight: 700 }}>
                <span>Récup {auraHealth.recoveryPct}%</span>
                <span>Sommeil {auraHealth.sleepHours}</span>
                <span>Énergie {auraHealth.energyPct}%</span>
              </div>
            </div>

            <div style={{ paddingTop: '0.45rem', borderTop: '1px solid var(--border-line)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', fontSize: '0.76rem' }}>
                <span className="eyebrow">Objectif MRR Studio</span>
                <span className="mono" style={{ fontWeight: 800 }}>
                  {currentMrr.toLocaleString('fr-FR')} € / {goalMrr.toLocaleString('fr-FR')} €
                </span>
              </div>
              <progress
                value={Math.min(currentMrr, goalMrr)}
                max={goalMrr}
                aria-label="Progression objectif MRR mensuel"
                style={{ inlineSize: '100%', blockSize: '7px', marginTop: '0.3rem', display: 'block' }}
              />
            </div>

            {focusRemainingSec > 0 ? (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '0.4rem', borderTop: '1px solid var(--border-line)' }}>
                <div>
                  <span className="eyebrow">Minuteur Focus</span>
                  <div className="mono" style={{ fontSize: '1.6rem', fontWeight: 800 }}>{focusMin}:{focusSec}</div>
                </div>
                <button type="button" className="btn-outline" onClick={() => onStartFocusTimer(0)}>
                  Stop
                </button>
              </div>
            ) : (
              <div style={{ paddingTop: '0.4rem', borderTop: '1px solid var(--border-line)' }}>
                <span className="eyebrow">Pépite #1 prête (Sprint 48h)</span>
                <div style={{ fontWeight: 800, fontSize: '0.88rem', marginTop: '0.15rem' }}>
                  {topIdea?.title || 'Analyse...'}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 3. Wall Touch Deck (Controls Jarvis + Google Home + PC + Gaming + Sleep Timer) */}
      <div className="standby-tiles">
        <button
          type="button"
          className="standby-tile"
          onClick={onToggleJarvisWake}
          aria-pressed={jarvisWakeMode}
          style={{ borderColor: jarvisWakeMode ? 'var(--led-sage)' : undefined }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', inlineSize: '100%', alignItems: 'center' }}>
            <Radio size={22} color={jarvisWakeMode ? 'var(--led-sage)' : undefined} aria-hidden="true" />
            <span className={jarvisArmed ? 'led-dot' : jarvisWakeMode ? 'led-dot-green' : 'led-dot'} aria-hidden="true" />
          </div>
          <div>
            <div style={{ fontWeight: 800, fontSize: '0.93rem' }}>
              {jarvisArmed ? 'Jarvis t’écoute...' : jarvisWakeMode ? 'Dis Jarvis : ACTIF' : 'Activer Dis Jarvis'}
            </div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-faint)' }}>Mains libres : « Jarvis, ... »</div>
          </div>
        </button>

        <button type="button" className="standby-tile" onClick={onTriggerVoice}>
          <Mic size={22} color={listening && !jarvisWakeMode ? 'var(--led-warm)' : undefined} aria-hidden="true" />
          <div>
            <div style={{ fontWeight: 800, fontSize: '0.93rem' }}>{listening && !jarvisWakeMode ? 'Écoute...' : 'Ordre Direct'}</div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-faint)' }}>1 tap → Chambre, PC & SaaS</div>
          </div>
        </button>

        {primarySpeaker && (
          <div className="standby-tile">
            <div style={{ display: 'flex', justifyContent: 'space-between', inlineSize: '100%', alignItems: 'center' }}>
              <Speaker size={20} aria-hidden="true" />
              <div style={{ display: 'flex', gap: 4 }}>
                <button
                  type="button"
                  className="btn-outline"
                  style={{ padding: '0.3rem 0.55rem' }}
                  onClick={() =>
                    void onCastControl({
                      ip: primarySpeaker.ip,
                      action: 'volume',
                      volumePct: Math.max(0, primarySpeaker.volumePct - 15),
                    })
                  }
                  aria-label="Baisser Google Home"
                >
                  -
                </button>
                <button
                  type="button"
                  className="btn-outline"
                  style={{ padding: '0.3rem 0.55rem' }}
                  onClick={() =>
                    void onCastControl({
                      ip: primarySpeaker.ip,
                      action: 'volume',
                      volumePct: Math.min(100, primarySpeaker.volumePct + 15),
                    })
                  }
                  aria-label="Monter Google Home"
                >
                  +
                </button>
                <button
                  type="button"
                  className="btn-outline"
                  style={{ padding: '0.3rem 0.55rem' }}
                  onClick={() => void onCastControl({ ip: primarySpeaker.ip, action: 'stop' })}
                  aria-label="Stopper Google Home"
                >
                  <VolumeX size={14} aria-hidden="true" />
                </button>
              </div>
            </div>
            <div>
              <div style={{ fontWeight: 800, fontSize: '0.93rem' }}>{primarySpeaker.name}</div>
              <div className="mono" style={{ fontSize: '0.75rem', color: 'var(--text-faint)' }}>
                Google Home • {primarySpeaker.volumePct}%
              </div>
              <div style={{ display: 'flex', gap: '0.3rem', marginTop: '0.4rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn-outline"
                  style={{ padding: '0.22rem 0.5rem', fontSize: '0.71rem', minBlockSize: '28px' }}
                  onClick={() => void onCastControl({ ip: primarySpeaker.ip, action: 'briefing' })}
                >
                  <Radio size={12} aria-hidden="true" /> Briefing
                </button>
                <button
                  type="button"
                  className="btn-outline"
                  style={{ padding: '0.22rem 0.5rem', fontSize: '0.71rem', minBlockSize: '28px' }}
                  onClick={() => void onCastControl({ ip: primarySpeaker.ip, action: 'progressive_wakeup' })}
                >
                  <Sun size={12} aria-hidden="true" /> Réveil
                </button>
                <button
                  type="button"
                  className="btn-outline"
                  style={{ padding: '0.22rem 0.5rem', fontSize: '0.71rem', minBlockSize: '28px' }}
                  onClick={() => void onCastControl({ ip: primarySpeaker.ip, action: 'radio', station: 'fip_electro' })}
                >
                  FIP
                </button>
                <button
                  type="button"
                  className="btn-outline"
                  style={{ padding: '0.22rem 0.5rem', fontSize: '0.71rem', minBlockSize: '28px' }}
                  onClick={() => void onCastControl({ ip: primarySpeaker.ip, action: 'ambient', kind: 'night_rain' })}
                >
                  Pluie
                </button>
              </div>
            </div>
          </div>
        )}

        <button type="button" className="standby-tile" onClick={() => void onPcCommand('media_play_pause')}>
          <div style={{ display: 'flex', gap: 4 }}>
            <Play size={20} aria-hidden="true" />
            <Pause size={20} aria-hidden="true" />
          </div>
          <div>
            <div style={{ fontWeight: 800, fontSize: '0.93rem' }}>Play / Pause PC</div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-faint)' }}>Média Windows à distance</div>
          </div>
        </button>

        <div className="standby-tile">
          <div style={{ display: 'flex', gap: '0.45rem', inlineSize: '100%' }}>
            <button type="button" className="btn-outline" style={{ flex: 1 }} onClick={() => void onPcCommand('vol_down')}>
              <Volume1 size={17} aria-hidden="true" /> -
            </button>
            <button type="button" className="btn-outline" style={{ flex: 1 }} onClick={() => void onPcCommand('vol_up')}>
              <Volume2 size={17} aria-hidden="true" /> +
            </button>
          </div>
          <div>
            <div style={{ fontWeight: 800, fontSize: '0.93rem' }}>Volume PC</div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-faint)' }}>Audio bureau</div>
          </div>
        </div>

        <button
          type="button"
          className="standby-tile"
          onClick={() => {
            onStartFocusTimer(50);
            void onUpdateDoorPanel({
              preset: 'deep_work',
              headline: 'CONCENTRATION — NE PAS DÉRANGER',
              subline: 'Session Deep Work 50 min en cours',
              announceOnChange: false,
            });
          }}
        >
          <span className="led-dot" aria-hidden="true" />
          <div>
            <div style={{ fontWeight: 800, fontSize: '0.93rem' }}>Deep Work 50m</div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-faint)' }}>Porte Focus + Bruit Brun</div>
          </div>
        </button>

        <button
          type="button"
          className="standby-tile"
          aria-pressed={gamingMode}
          onClick={onToggleGamingMode}
          style={{ borderColor: gamingMode ? 'var(--led-warm)' : undefined }}
        >
          <Gamepad2 size={21} color={gamingMode ? 'var(--led-warm)' : undefined} aria-hidden="true" />
          <div>
            <div style={{ fontWeight: 800, fontSize: '0.93rem' }}>{gamingMode ? 'Gaming : ACTIF' : 'Mode Gaming'}</div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-faint)' }}>DualSense • Porte + Ambiance</div>
          </div>
        </button>

        <button
          type="button"
          className="standby-tile"
          onClick={() => onSetSleepTimer(sleepRemainingSec > 0 ? 0 : 30)}
          style={{ borderColor: sleepRemainingSec > 0 ? 'var(--led-warm)' : undefined }}
        >
          <Timer size={20} aria-hidden="true" />
          <div>
            <div style={{ fontWeight: 800, fontSize: '0.93rem' }}>
              {sleepRemainingSec > 0 ? `Extinction ${sleepMin}m` : 'Sleep Timer 30m'}
            </div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-faint)' }}>
              {sleepRemainingSec > 0 ? 'Cliquer pour annuler' : 'Coupe PC & Chambre auto'}
            </div>
          </div>
        </button>

        <button
          type="button"
          className="standby-tile"
          onClick={() => {
            onChangeDimLevel(25);
            onSelectScene('night_chill', 'night_rain');
            void onPcCommand('screen_off');
            void onAllLightsOff();
            void onUpdateDoorPanel({
              preset: 'sleeping',
              headline: 'REPOS EN COURS — SILENCE',
              subline: 'Mode Nuit actif',
              announceOnChange: false,
            });
          }}
        >
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <Moon size={19} aria-hidden="true" />
            <MonitorOff size={17} aria-hidden="true" />
            <Power size={17} aria-hidden="true" />
          </div>
          <div>
            <div style={{ fontWeight: 800, fontSize: '0.93rem' }}>Extinction Nuit</div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-faint)' }}>PC Off + Chambre Off + Porte Nuit</div>
          </div>
        </button>
      </div>
    </div>
  );
}
