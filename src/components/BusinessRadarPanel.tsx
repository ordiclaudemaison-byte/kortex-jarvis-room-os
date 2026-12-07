import { useState } from 'react';
import {
  Bookmark,
  Calculator,
  Check,
  CheckCircle2,
  CheckSquare,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  FolderOpen,
  Play,
  Plus,
  RefreshCw,
  Square,
  Trash2,
} from 'lucide-react';
import type { FounderTrackerState, ProvenVenture, RawSignal } from '../types';
import { ModalDialog } from './ModalDialog';

interface BusinessRadarPanelProps {
  ideas: ProvenVenture[];
  rawSignals: RawSignal[];
  founderTracker: FounderTrackerState;
  lastScanAt: string | null;
  scanCount: number;
  scanning: boolean;
  onTriggerScan: (nicheFocus: string) => void;
  onForgeIdea: (ideaText: string, niche: string, priceEur: number) => Promise<void>;
  onApproveSprint: (id: string) => void;
  onScaffoldIdea: (id: string) => Promise<void>;
  onOpenFolder: (folderPath: string) => Promise<void>;
  onFounderTracker: (payload: {
    action?: 'add' | 'update' | 'delete';
    id?: string;
    name?: string;
    tiktokViews?: number;
    signups?: number;
    payingClients?: number;
    priceEur?: number;
    monthlyGoalEur?: number;
  }) => Promise<void>;
  onToggleSprintTask: (ideaId: string, taskId: string) => void;
  onToggleSave: (id: string) => void;
}

export function BusinessRadarPanel({
  ideas,
  rawSignals,
  founderTracker,
  lastScanAt,
  scanCount,
  scanning,
  onTriggerScan,
  onForgeIdea,
  onApproveSprint,
  onScaffoldIdea,
  onOpenFolder,
  onFounderTracker,
  onToggleSprintTask,
  onToggleSave,
}: BusinessRadarPanelProps) {
  const [filterTab, setFilterTab] = useState<'all' | 'sprints' | 'saved' | 'signals'>('all');
  const [nicheFocus, setNicheFocus] = useState('');
  const [forgeOpen, setForgeOpen] = useState(false);
  const [trackerOpen, setTrackerOpen] = useState(false);
  const [newProjName, setNewProjName] = useState('');
  const [newProjPrice, setNewProjPrice] = useState(19);
  const [forgeText, setForgeText] = useState('');
  const [forgeNiche, setForgeNiche] = useState('Micro-SaaS FR');
  const [forgePrice, setForgePrice] = useState(29);
  const [forging, setForging] = useState(false);
  const [selectedVenture, setSelectedVenture] = useState<ProvenVenture | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [simClients, setSimClients] = useState(120);

  const activeSprints = ideas.filter((i) => i.status === 'approved_sprint');
  const savedIdeas = ideas.filter((i) => i.saved);

  const displayedIdeas =
    filterTab === 'sprints'
      ? activeSprints
      : filterTab === 'saved'
        ? savedIdeas
        : ideas;

  async function copyMasterPrompt(idea: ProvenVenture) {
    try {
      await navigator.clipboard.writeText(idea.masterPrompt);
      setCopiedId(idea.id);
      window.setTimeout(() => setCopiedId(null), 2400);
    } catch {
      // ignore
    }
  }

  function downloadCompletePack(idea: ProvenVenture) {
    const md = `# Dossier d'Exécution 48h — ${idea.title}

- **Catégorie** : ${idea.category}
- **Score de validation** : ${idea.score}/100
- **Benchmark prouvé** : ${idea.provenBenchmark}
- **Potentiel MRR** : ${idea.mrrPotential}
- **Tarification cible** : ${idea.pricing}

## 1. Problème & Solution
**Problème :** ${idea.problem}

**Solution 48h :** ${idea.solution}

**Pourquoi ça convertit :** ${idea.whyItWorks}

## 2. Feuille de Route 2 Jours
${(idea.sprintTasks || []).map((t) => `- [Jour ${t.day}] **${t.title}** — ${t.detail}`).join('\n')}

## 3. Scripts TikTok / Reels Organiques
${idea.tiktokScripts.map((s, i) => `### Script ${i + 1} (${s.angle})\n${s.script}`).join('\n\n')}

## 4. Master Prompt Architecte (À coller dans Antigravity / Claude)
\`\`\`text
${idea.masterPrompt}
\`\`\`
`;
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pack-48h-${idea.id}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function downloadLandingPageHtml(idea: ProvenVenture) {
    const cleanBrand = idea.title.split('—')[0].trim();
    const html = `<!doctype html>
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
    <a class="cta" href="#essai">Essayer gratuitement — puis ${idea.pricing}</a>
    <section class="grid">
      <div class="card"><strong>Le problème résolu</strong><p>${idea.problem}</p></div>
      <div class="card"><strong>Résultat immédiat</strong><p>${idea.whyItWorks}</p></div>
      <div class="card"><strong>Tarif transparent</strong><p>${idea.pricing} — sans engagement.</p></div>
    </section>
  </main>
</body>
</html>`;
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `landing-${idea.id}.html`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const formattedLastScan = lastScanAt
    ? new Date(lastScanAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
    : 'Actif';

  const unitPrice = selectedVenture?.priceEur || 29;
  const grossMrr = simClients * unitPrice;
  const netMrr = Math.round(grossMrr * 0.94); // after Stripe & AI API costs
  const clientsFor3k = Math.ceil(3000 / Math.max(1, unitPrice));
  const estViewsNeeded = Math.round((simClients / 0.0015) / 30); // daily views at 0.15% conversion over 30d

  const liveMrrTotal = (founderTracker?.projects || []).reduce(
    (sum, p) => sum + (p.payingClients || 0) * (p.priceEur || 0),
    0
  );
  const monthlyGoal = Math.max(100, founderTracker?.monthlyGoalEur || 3000);
  const goalPct = Math.min(100, Math.round((liveMrrTotal / monthlyGoal) * 100));

  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }} aria-label="Studio SaaS et Sprints 48h">
      {/* Founder Live MRR & Launch Goal Tracker */}
      <div className="panel" style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
          <div>
            <span className="eyebrow">Tableau Fondateur (Synchronisé sur l’iPad Mural)</span>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.6rem', marginTop: '0.15rem', flexWrap: 'wrap' }}>
              <strong className="mono" style={{ fontSize: '1.35rem' }}>
                {liveMrrTotal.toLocaleString('fr-FR')} € / mois
              </strong>
              <span className="mono" style={{ fontSize: '0.78rem', color: 'var(--text-dim)' }}>
                Objectif {monthlyGoal.toLocaleString('fr-FR')} € ({goalPct}%)
              </span>
            </div>
          </div>

          <button
            type="button"
            className="btn-outline"
            aria-pressed={trackerOpen}
            onClick={() => setTrackerOpen((v) => !v)}
            style={{ fontSize: '0.76rem', padding: '0.35rem 0.7rem' }}
          >
            {trackerOpen ? 'Masquer mes projets' : `Suivi Projets (${founderTracker?.projects?.length || 0})`}
          </button>
        </div>

        <progress
          value={Math.min(liveMrrTotal, monthlyGoal)}
          max={monthlyGoal}
          aria-label="Avancement de ton objectif MRR"
          style={{ inlineSize: '100%', blockSize: '8px', display: 'block' }}
        />

        {trackerOpen && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', paddingTop: '0.3rem' }}>
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.78rem', fontWeight: 600 }}>
                Objectif mensuel (€) :
                <input
                  type="number"
                  className="field-input mono"
                  min={100}
                  step={500}
                  value={monthlyGoal}
                  onChange={(e) => void onFounderTracker({ monthlyGoalEur: Number(e.target.value) })}
                  style={{ inlineSize: '96px', padding: '0.3rem 0.5rem' }}
                />
              </label>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!newProjName.trim()) return;
                  void onFounderTracker({ action: 'add', name: newProjName, priceEur: newProjPrice });
                  setNewProjName('');
                }}
                style={{ display: 'flex', gap: '0.35rem', flex: '1 1 240px' }}
              >
                <input
                  type="text"
                  className="field-input"
                  aria-label="Nom du SaaS lancé"
                  placeholder="Ajouter un SaaS lancé..."
                  value={newProjName}
                  onChange={(e) => setNewProjName(e.target.value)}
                  style={{ padding: '0.32rem 0.6rem', fontSize: '0.8rem' }}
                />
                <input
                  type="number"
                  className="field-input mono"
                  aria-label="Prix mensuel en euros"
                  value={newProjPrice}
                  onChange={(e) => setNewProjPrice(Number(e.target.value) || 19)}
                  style={{ inlineSize: '68px', padding: '0.32rem 0.45rem', fontSize: '0.8rem' }}
                />
                <button type="submit" className="btn-solid" style={{ paddingInline: '0.65rem' }} aria-label="Ajouter ce projet">
                  <Plus size={14} aria-hidden="true" />
                </button>
              </form>
            </div>

            {(founderTracker?.projects || []).map((proj) => (
              <div
                key={proj.id}
                className="subcard"
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}
              >
                <div>
                  <strong style={{ fontSize: '0.85rem' }}>{proj.name}</strong>
                  <div className="mono" style={{ fontSize: '0.73rem', color: 'var(--text-dim)' }}>
                    {proj.payingClients} clients × {proj.priceEur} € ={' '}
                    <strong style={{ color: 'var(--text-main)' }}>{proj.payingClients * proj.priceEur} €/m</strong> • {proj.signups} inscrits • {proj.tiktokViews.toLocaleString('fr-FR')} vues
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '0.3rem', flexWrap: 'wrap', alignItems: 'center' }}>
                  <button
                    type="button"
                    className="btn-outline"
                    onClick={() => void onFounderTracker({ action: 'update', id: proj.id, tiktokViews: proj.tiktokViews + 1000 })}
                    style={{ fontSize: '0.72rem', padding: '0.25rem 0.5rem', minBlockSize: '28px' }}
                  >
                    +1k vues
                  </button>
                  <button
                    type="button"
                    className="btn-outline"
                    onClick={() => void onFounderTracker({ action: 'update', id: proj.id, signups: proj.signups + 1 })}
                    style={{ fontSize: '0.72rem', padding: '0.25rem 0.5rem', minBlockSize: '28px' }}
                  >
                    +1 inscrit
                  </button>
                  <button
                    type="button"
                    className="btn-solid"
                    onClick={() => void onFounderTracker({ action: 'update', id: proj.id, payingClients: proj.payingClients + 1 })}
                    style={{ fontSize: '0.72rem', padding: '0.25rem 0.55rem', minBlockSize: '28px' }}
                  >
                    +1 client
                  </button>
                  <button
                    type="button"
                    className="btn-outline"
                    aria-label={`Supprimer ${proj.name}`}
                    onClick={() => void onFounderTracker({ action: 'delete', id: proj.id })}
                    style={{ padding: '0.25rem 0.45rem', minBlockSize: '28px' }}
                  >
                    <Trash2 size={12} aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Studio Control Header */}
      <div className="panel">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.8rem', flexWrap: 'wrap' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              <span className="led-dot-green" aria-hidden="true" />
              <span className="eyebrow">
                Veille 24/7 • Dernier cycle {formattedLastScan} ({scanCount} analyses)
              </span>
            </div>
            <h2 style={{ fontSize: 'clamp(1.22rem, 1.05rem + 1vw, 1.55rem)', fontWeight: 800, marginTop: '0.25rem' }}>
              Dossiers SaaS Prouvés — Prêts à Lancer en 48h
            </h2>
            <p style={{ fontSize: '0.84rem', color: 'var(--text-dim)', marginTop: '0.2rem', maxInlineSize: '65ch' }}>
              Chaque dossier inclut sa preuve de revenus réels, son simulateur de rentabilité, ses scripts TikTok et son Master Prompt complet pour tout former et mettre en ligne 2 jours après ton approbation.
            </p>
          </div>

          <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn-outline"
              aria-pressed={forgeOpen}
              onClick={() => setForgeOpen((v) => !v)}
            >
              <FileCode2 size={14} aria-hidden="true" />
              Forger mon idée 48h
            </button>
            <button
              type="button"
              className="btn-solid"
              disabled={scanning}
              onClick={() => onTriggerScan(nicheFocus)}
            >
              <RefreshCw size={14} aria-hidden="true" />
              {scanning ? 'Analyse en cours...' : 'Scanner le web'}
            </button>
          </div>
        </div>

        {forgeOpen && (
          <form
            className="subcard"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!forgeText.trim()) return;
              setForging(true);
              try {
                await onForgeIdea(forgeText, forgeNiche, forgePrice);
                setForgeText('');
                setForgeOpen(false);
              } finally {
                setForging(false);
              }
            }}
            style={{ marginTop: '0.85rem', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}
          >
            <span className="eyebrow">Transformer une de tes idées brutes en Dossier 48h + Master Prompt</span>
            <input
              type="text"
              className="field-input"
              required
              placeholder="Décris ton idée (ex: App qui extrait les recettes TikTok et adapte les macros automatiquement)..."
              value={forgeText}
              onChange={(e) => setForgeText(e.target.value)}
            />
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
              <input
                type="text"
                className="field-input"
                style={{ flex: '1 1 160px' }}
                placeholder="Secteur (ex: Nutrition / Sport)"
                value={forgeNiche}
                onChange={(e) => setForgeNiche(e.target.value)}
              />
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.8rem', fontWeight: 600 }}>
                Prix €/mois :
                <input
                  type="number"
                  className="field-input mono"
                  min={5}
                  max={299}
                  value={forgePrice}
                  onChange={(e) => setForgePrice(Number(e.target.value) || 29)}
                  style={{ inlineSize: '82px' }}
                />
              </label>
              <button type="submit" className="btn-solid" disabled={forging}>
                {forging ? 'Création du dossier...' : 'Générer Dossier & Master Prompt'}
              </button>
            </div>
          </form>
        )}

        <div
          style={{
            display: 'flex',
            gap: '0.55rem',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginTop: '0.9rem',
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              onTriggerScan(nicheFocus);
            }}
            style={{ display: 'flex', gap: '0.45rem', flex: '1 1 250px' }}
          >
            <input
              type="text"
              className="field-input"
              placeholder="Cibler un secteur (ex: e-commerce, immobilier, artisans, fitness)..."
              value={nicheFocus}
              onChange={(e) => setNicheFocus(e.target.value)}
              aria-label="Cibler un secteur"
            />
          </form>

          <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn-outline"
              aria-pressed={filterTab === 'all'}
              onClick={() => setFilterTab('all')}
            >
              Dossiers ({ideas.length})
            </button>
            <button
              type="button"
              className="btn-outline"
              aria-pressed={filterTab === 'sprints'}
              onClick={() => setFilterTab('sprints')}
            >
              Sprints 48h ({activeSprints.length})
            </button>
            <button
              type="button"
              className="btn-outline"
              aria-pressed={filterTab === 'saved'}
              onClick={() => setFilterTab('saved')}
            >
              Gardés ({savedIdeas.length})
            </button>
            <button
              type="button"
              className="btn-outline"
              aria-pressed={filterTab === 'signals'}
              onClick={() => setFilterTab('signals')}
            >
              Signaux Web ({rawSignals.length})
            </button>
          </div>
        </div>
      </div>

      {/* Raw Web Signals */}
      {filterTab === 'signals' ? (
        <div className="panel" style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
          <span className="eyebrow">Flux bruts captés sur Show HN, GitHub, r/SaaS et r/microsaas</span>
          {rawSignals.map((sig, idx) => (
            <a
              key={idx}
              href={sig.url}
              target="_blank"
              rel="noreferrer"
              className="subcard"
              style={{
                textDecoration: 'none',
                color: 'inherit',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '0.75rem',
              }}
            >
              <div style={{ minInlineSize: 0 }}>
                <span className="mono" style={{ fontSize: '0.72rem', color: 'var(--text-faint)' }}>
                  {sig.source} • {sig.points} pts
                </span>
                <div style={{ fontWeight: 600, fontSize: '0.88rem', marginTop: '0.1rem' }}>{sig.title}</div>
              </div>
              <ExternalLink size={15} style={{ flexShrink: 0 }} aria-hidden="true" />
            </a>
          ))}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          {displayedIdeas.map((idea) => {
            const isApproved = idea.status === 'approved_sprint';
            const tasks = idea.sprintTasks || [];
            const doneCount = tasks.filter((t) => t.done).length;

            return (
              <article
                key={idea.id}
                className="panel"
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.85rem',
                  borderColor: isApproved ? 'var(--led-sage)' : undefined,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <span className={isApproved ? 'led-dot-green' : 'led-dot'} aria-hidden="true" />
                    <span className="mono" style={{ fontSize: '0.75rem', fontWeight: 700 }}>
                      {isApproved ? `SPRINT 48H ACTIF (${doneCount}/${tasks.length})` : `VALIDATION ${idea.score}/100`}
                    </span>
                    <span className="eyebrow">• {idea.category}</span>
                  </div>

                  <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn-outline"
                      aria-pressed={idea.saved}
                      onClick={() => onToggleSave(idea.id)}
                      style={{ padding: '0.35rem 0.7rem', fontSize: '0.76rem' }}
                    >
                      <Bookmark size={13} aria-hidden="true" />
                      {idea.saved ? 'Gardé' : 'Garder'}
                    </button>

                    <button
                      type="button"
                      className={isApproved ? 'btn-outline' : 'btn-solid'}
                      onClick={() => onApproveSprint(idea.id)}
                      style={{ padding: '0.38rem 0.85rem', fontSize: '0.78rem' }}
                    >
                      {isApproved ? (
                        <>
                          <CheckCircle2 size={14} aria-hidden="true" /> Sprint en cours
                        </>
                      ) : (
                        <>
                          <Play size={13} aria-hidden="true" /> Approuver (Sprint 48h)
                        </>
                      )}
                    </button>
                  </div>
                </div>

                <div>
                  <h3 style={{ fontSize: 'clamp(1.05rem, 0.96rem + 0.5vw, 1.22rem)', fontWeight: 800 }}>
                    {idea.title}
                  </h3>
                  <div style={{ fontSize: '0.79rem', color: 'var(--accent-readable)', fontWeight: 600, marginTop: '0.2rem' }}>
                    {idea.provenBenchmark}
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.6rem' }}>
                  <div className="subcard">
                    <div className="eyebrow">Problème identifié</div>
                    <p style={{ fontSize: '0.83rem', marginTop: '0.25rem', color: 'var(--text-dim)' }}>{idea.problem}</p>
                  </div>
                  <div className="subcard">
                    <div className="eyebrow">Exécution 48h</div>
                    <p style={{ fontSize: '0.83rem', marginTop: '0.25rem', color: 'var(--text-dim)' }}>{idea.solution}</p>
                  </div>
                </div>

                {isApproved && tasks.length > 0 && (
                  <div className="subcard" style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span className="eyebrow" style={{ color: 'var(--text-main)' }}>
                        Plan de Formation & Livraison 48h
                      </span>
                      <span className="mono" style={{ fontSize: '0.74rem', color: 'var(--text-dim)' }}>
                        {Math.round((doneCount / tasks.length) * 100)}% complété
                      </span>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '0.6rem' }}>
                      {[1, 2].map((dayNum) => (
                        <div key={dayNum} style={{ display: 'flex', flexDirection: 'column', gap: '0.38rem' }}>
                          <strong style={{ fontSize: '0.78rem' }}>
                            Jour {dayNum} {dayNum === 1 ? '— Produit & Moteur' : '— Stripe, Landing & TikTok'}
                          </strong>
                          {tasks
                            .filter((t) => t.day === dayNum)
                            .map((t) => (
                              <button
                                key={t.id}
                                type="button"
                                onClick={() => onToggleSprintTask(idea.id, t.id)}
                                style={{
                                  display: 'flex',
                                  alignItems: 'flex-start',
                                  gap: '0.45rem',
                                  textAlign: 'left',
                                  padding: '0.45rem 0.55rem',
                                  borderRadius: '8px',
                                  background: 'var(--bg-surface)',
                                  border: '1px solid var(--border-line)',
                                  opacity: t.done ? 0.55 : 1,
                                  textDecoration: t.done ? 'line-through' : 'none',
                                }}
                              >
                                {t.done ? (
                                  <CheckSquare size={15} style={{ marginTop: 2, flexShrink: 0 }} aria-hidden="true" />
                                ) : (
                                  <Square size={15} style={{ marginTop: 2, flexShrink: 0 }} aria-hidden="true" />
                                )}
                                <div style={{ fontSize: '0.78rem' }}>
                                  <div style={{ fontWeight: 700 }}>{t.title}</div>
                                  <div style={{ fontSize: '0.72rem', color: 'var(--text-dim)', marginTop: 2 }}>
                                    {t.detail}
                                  </div>
                                </div>
                              </button>
                            ))}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '0.6rem',
                    flexWrap: 'wrap',
                    paddingTop: '0.45rem',
                    borderTop: '1px solid var(--border-line)',
                  }}
                >
                  <div className="mono" style={{ fontSize: '0.78rem', color: 'var(--text-dim)' }}>
                    Potentiel : <strong style={{ color: 'var(--text-main)' }}>{idea.mrrPotential}</strong> • {idea.pricing}
                  </div>

                  <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                    {idea.scaffoldPath ? (
                      <button
                        type="button"
                        className="btn-outline"
                        onClick={() => void onOpenFolder(idea.scaffoldPath!)}
                        style={{ fontSize: '0.76rem', padding: '0.4rem 0.7rem' }}
                      >
                        <FolderOpen size={13} aria-hidden="true" />
                        Ouvrir Dossier PC
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn-outline"
                        onClick={() => void onScaffoldIdea(idea.id)}
                        style={{ fontSize: '0.76rem', padding: '0.4rem 0.7rem' }}
                      >
                        <FolderOpen size={13} aria-hidden="true" />
                        Générer Projet PC
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn-outline"
                      onClick={() => downloadCompletePack(idea)}
                      style={{ fontSize: '0.76rem', padding: '0.4rem 0.7rem' }}
                    >
                      <Download size={13} aria-hidden="true" />
                      Pack .md
                    </button>
                    <button
                      type="button"
                      className="btn-outline"
                      onClick={() => void copyMasterPrompt(idea)}
                      style={{ fontSize: '0.76rem', padding: '0.4rem 0.75rem' }}
                    >
                      {copiedId === idea.id ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                      {copiedId === idea.id ? 'Copié' : 'Master Prompt'}
                    </button>
                    <button
                      type="button"
                      className="btn-solid"
                      onClick={() => setSelectedVenture(idea)}
                      style={{ fontSize: '0.76rem', padding: '0.42rem 0.85rem' }}
                    >
                      <FileCode2 size={14} aria-hidden="true" />
                      Ouvrir Dossier & Simulateur
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Complete Dossier + MRR Financial Simulator Modal */}
      <ModalDialog
        open={selectedVenture !== null}
        onClose={() => setSelectedVenture(null)}
        title={selectedVenture?.title || 'Dossier Complet'}
        subtitle={selectedVenture?.provenBenchmark}
      >
        {selectedVenture && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem', maxBlockSize: '68dvh', overflowY: 'auto' }}>
            {/* Interactive Unit Economics & MRR Calculator */}
            <div className="subcard" style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span className="eyebrow" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <Calculator size={13} aria-hidden="true" /> Simulateur de Revenus Net ({unitPrice} €/mois)
                </span>
                <span className="mono" style={{ fontSize: '0.74rem', color: 'var(--text-dim)' }}>
                  Seuil 3 000 €/mois = {clientsFor3k} abonnés
                </span>
              </div>

              <label style={{ fontSize: '0.8rem', fontWeight: 600 }}>
                <span className="tabular">Nombre d’abonnés actifs : {simClients} clients</span>
                <input
                  type="range"
                  min={10}
                  max={500}
                  step={10}
                  value={simClients}
                  onChange={(e) => setSimClients(Number(e.target.value))}
                  style={{ inlineSize: '100%', marginTop: '0.25rem' }}
                />
              </label>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '0.5rem' }}>
                <div>
                  <div style={{ fontSize: '0.71rem', color: 'var(--text-faint)' }}>Net Mensuel</div>
                  <div className="mono" style={{ fontWeight: 800, fontSize: '1.05rem' }}>
                    {netMrr.toLocaleString('fr-FR')} €
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: '0.71rem', color: 'var(--text-faint)' }}>Net Annuel (ARR)</div>
                  <div className="mono" style={{ fontWeight: 800, fontSize: '1.05rem' }}>
                    {(netMrr * 12).toLocaleString('fr-FR')} €
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: '0.71rem', color: 'var(--text-faint)' }}>Vues TikTok/jour</div>
                  <div className="mono" style={{ fontWeight: 800, fontSize: '1.05rem' }}>
                    ~{estViewsNeeded.toLocaleString('fr-FR')}
                  </div>
                </div>
              </div>
            </div>

            <div className="subcard" style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <div className="eyebrow">Scripts TikTok / Reels prêts à tourner</div>
              {selectedVenture.tiktokScripts.map((s, idx) => (
                <div key={idx} style={{ paddingTop: idx ? '0.45rem' : 0, borderTop: idx ? '1px solid var(--border-line)' : 'none' }}>
                  <strong style={{ fontSize: '0.8rem' }}>{s.angle}</strong>
                  <p style={{ fontSize: '0.81rem', color: 'var(--text-dim)', marginTop: '0.15rem' }}>{s.script}</p>
                </div>
              ))}
            </div>

            <div className="subcard">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem' }}>
                <span className="eyebrow">Master Prompt Architecte Complet</span>
                <button
                  type="button"
                  className="btn-outline"
                  onClick={() => void copyMasterPrompt(selectedVenture)}
                  style={{ padding: '0.3rem 0.65rem', fontSize: '0.74rem' }}
                >
                  {copiedId === selectedVenture.id ? 'Copié' : 'Copier'}
                </button>
              </div>
              <pre
                className="mono"
                style={{
                  margin: 0,
                  whiteSpace: 'pre-wrap',
                  fontSize: '0.76rem',
                  lineHeight: 1.48,
                  color: 'var(--text-main)',
                }}
              >
                {selectedVenture.masterPrompt}
              </pre>
            </div>

            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn-outline"
                onClick={() => downloadCompletePack(selectedVenture)}
              >
                <Download size={14} aria-hidden="true" />
                Pack .md
              </button>
              <button
                type="button"
                className="btn-outline"
                onClick={() => downloadLandingPageHtml(selectedVenture)}
              >
                <Download size={14} aria-hidden="true" />
                Landing .html
              </button>
              <button
                type="button"
                className="btn-solid"
                style={{ flex: 1 }}
                onClick={() => {
                  onApproveSprint(selectedVenture.id);
                  void copyMasterPrompt(selectedVenture);
                  setSelectedVenture(null);
                }}
              >
                <Play size={14} aria-hidden="true" />
                Approuver le Sprint 48h & Copier le Master Prompt
              </button>
            </div>
          </div>
        )}
      </ModalDialog>
    </section>
  );
}
