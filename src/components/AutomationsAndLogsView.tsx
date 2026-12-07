import { useState } from 'react';
import { Check, Clock, Copy, Link2, Play, Terminal } from 'lucide-react';
import type { AgentLogEntry, RoomRoutine } from '../types';

interface AutomationsAndLogsViewProps {
  routines: RoomRoutine[];
  logs: AgentLogEntry[];
  lanIp: string;
  mode: 'automations' | 'logs';
  onToggleRoutine: (id: string) => Promise<void>;
  onUpdateRoutineTime: (id: string, timeHHMM: string) => Promise<void>;
  onRunRoutineNow: (id: string) => Promise<void>;
}

export function AutomationsAndLogsView({
  routines,
  logs,
  lanIp,
  mode,
  onToggleRoutine,
  onUpdateRoutineTime,
  onRunRoutineNow,
}: AutomationsAndLogsViewProps) {
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);

  const siriShortcuts = [
    { slug: 'welcome-home', label: 'Accueil arrivée chambre (Jarvis te dit bonjour)', desc: 'À lier dans Raccourcis Apple -> Automatisation « Quand j’arrive » ou badge NFC sur ta porte' },
    { slug: 'wake-pc', label: 'Allumer le PC à distance (Wake-on-LAN)', desc: 'Envoie le paquet magique réseau pour réveiller ton PC' },
    { slug: 'briefing', label: 'Briefing vocal complet sur Google Home', desc: 'Dit l’heure, la météo, tes tâches et ta pépite SaaS #1 sur l’enceinte' },
    { slug: 'door-focus', label: 'Activer Focus 50 min + Porte « Ne Pas Déranger »', desc: 'Synchronise le minuteur sur le PC et bascule l’iPad devant la porte' },
    { slug: 'door-open', label: 'Remettre la porte en « Entrée Libre »', desc: 'Rétablit instantanément le panneau normal de l’iPad mural' },
    { slug: 'night-mode', label: 'Extinction Nuit complète (PC + iPad 22% + Porte + Son)', desc: 'Un seul tap ou tag NFC table de nuit pour tout basculer en mode sommeil' },
    { slug: 'pc-sleep', label: 'Éteindre l’écran du PC depuis mon lit', desc: 'Met uniquement l’écran Windows en veille sans couper Kortex' },
    { slug: 'play-pause', label: 'Play / Pause média du PC', desc: 'Met en pause Spotify / YouTube sur ton PC depuis l’iPhone ou l’iPad' },
    { slug: 'room-off', label: 'Éteindre tous les équipements de la chambre', desc: 'Coupe toutes les lampes et prises WiZ / Govee / WLED / Shelly / HA' },
    { slug: 'room-on', label: 'Allumer les lumières de la chambre (90%)', desc: 'Idéal couplé à ton alarme de réveil iPhone' },
    { slug: 'scan', label: 'Forcer un scan d’idées SaaS immédiat', desc: 'Lance un cycle complet d’analyse Hacker News, GitHub et Reddit' },
  ];

  async function copyTriggerUrl(slug: string) {
    const url = `http://${lanIp || '192.168.0.42'}:5175/api/trigger/${slug}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedSlug(slug);
      window.setTimeout(() => setCopiedSlug(null), 2200);
    } catch {
      // ignore
    }
  }

  if (mode === 'logs') {
    return (
      <div style={{ padding: '1rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <section className="panel">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Terminal size={17} aria-hidden="true" />
            <h2 style={{ fontSize: '1.15rem', fontWeight: 800 }}>Journal d’Activité 24/7 (Chambre & Radar)</h2>
          </div>
          <p style={{ fontSize: '0.84rem', color: 'var(--text-dim)', marginTop: '0.25rem' }}>
            Historique temps réel des cycles de recherche, routines exécutées et actions matérielles.
          </p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', marginTop: '0.9rem' }}>
            {logs.map((entry) => (
              <div
                key={entry.id}
                className="subcard"
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '0.75rem', padding: '0.65rem 0.85rem' }}
              >
                <div style={{ fontSize: '0.84rem' }}>
                  <span className="eyebrow" style={{ marginRight: '0.55rem', color: 'var(--accent-readable)' }}>
                    [{entry.category}]
                  </span>
                  <span>{entry.message}</span>
                </div>
                <span className="mono" style={{ fontSize: '0.74rem', color: 'var(--text-faint)', flexShrink: 0 }}>
                  {new Date(entry.timestamp).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>
    );
  }

  return (
    <div style={{ padding: '1rem', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '1rem' }}>
      {/* Scheduled Room & Agent Routines */}
      <section className="panel" aria-label="Routines programmées">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <Clock size={17} aria-hidden="true" />
          <h2 style={{ fontSize: '1.12rem', fontWeight: 800 }}>Routines Automatiques 24/7</h2>
        </div>
        <p style={{ fontSize: '0.83rem', color: 'var(--text-dim)', marginTop: '0.25rem' }}>
          Exécutées automatiquement chaque jour à l’heure choisie par le serveur de ta chambre.
        </p>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', marginTop: '0.9rem' }}>
          {routines.map((rt) => (
            <div key={rt.id} className="subcard" style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <span className={rt.enabled ? 'led-dot-green' : 'led-dot'} aria-hidden="true" />
                  <strong style={{ fontSize: '0.9rem' }}>{rt.name}</strong>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                  <input
                    type="time"
                    className="field-input mono"
                    value={rt.timeHHMM}
                    onChange={(e) => void onUpdateRoutineTime(rt.id, e.target.value)}
                    aria-label={`Heure de ${rt.name}`}
                    style={{ inlineSize: '108px', padding: '0.35rem 0.55rem' }}
                  />
                  <button
                    type="button"
                    className="btn-outline"
                    onClick={() => void onRunRoutineNow(rt.id)}
                    aria-label={`Exécuter maintenant : ${rt.name}`}
                    style={{ padding: '0.35rem 0.6rem', fontSize: '0.76rem' }}
                  >
                    <Play size={13} aria-hidden="true" /> Tester
                  </button>
                  <button
                    type="button"
                    className="btn-outline"
                    aria-pressed={rt.enabled}
                    onClick={() => void onToggleRoutine(rt.id)}
                  >
                    {rt.enabled ? 'Actif' : 'Pause'}
                  </button>
                </div>
              </div>
              <p style={{ fontSize: '0.79rem', color: 'var(--text-dim)' }}>{rt.actionsSummary}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Siri Shortcuts & NFC Tag Local Bridge */}
      <section className="panel" aria-label="Passerelle Raccourcis Siri et NFC">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <Link2 size={17} aria-hidden="true" />
          <h2 style={{ fontSize: '1.12rem', fontWeight: 800 }}>Passerelle Siri, iPhone, iPad & Tags NFC</h2>
        </div>
        <p style={{ fontSize: '0.83rem', color: 'var(--text-dim)', marginTop: '0.25rem' }}>
          Dans l’application <strong>Raccourcis</strong> d’Apple, ajoute l’action <em>« Obtenir le contenu de l’URL »</em> avec l’un de ces liens pour tout commander à la voix via Siri ou avec un badge NFC collé sur ton bureau :
        </p>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem', marginTop: '0.9rem' }}>
          {siriShortcuts.map((sc) => {
            const fullUrl = `http://${lanIp || '192.168.0.42'}:5175/api/trigger/${sc.slug}`;
            return (
              <div key={sc.slug} className="subcard" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.7rem' }}>
                <div style={{ minInlineSize: 0 }}>
                  <strong style={{ fontSize: '0.86rem', display: 'block' }}>{sc.label}</strong>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-dim)', display: 'block', marginTop: 2 }}>
                    {sc.desc}
                  </span>
                  <code className="mono" style={{ fontSize: '0.71rem', color: 'var(--text-faint)', display: 'block', marginTop: 4 }}>
                    {fullUrl}
                  </code>
                </div>
                <button
                  type="button"
                  className="btn-outline"
                  onClick={() => void copyTriggerUrl(sc.slug)}
                  style={{ flexShrink: 0 }}
                >
                  {copiedSlug === sc.slug ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                  {copiedSlug === sc.slug ? 'Copié' : 'Copier'}
                </button>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
