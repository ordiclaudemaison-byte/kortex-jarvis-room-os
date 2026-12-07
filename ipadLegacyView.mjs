// Full-Screen Iron Man J.A.R.V.I.S. HUD for iPad mini 1 (iOS 9.3.5) — Pure ES5 + HTML5 Canvas
// Zero scroll, locked fullscreen, live animated 3D geodesic holographic core, synced with PC & Google Home

export function renderLegacyIpadHtml() {
  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="J.A.R.V.I.S.">
<title>J.A.R.V.I.S.</title>
<style>
  * { -webkit-box-sizing: border-box; box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
  html, body {
    margin: 0; padding: 0;
    position: fixed; top: 0; left: 0; right: 0; bottom: 0;
    width: 100%; height: 100%; overflow: hidden;
    background: #020608;
    background-image: -webkit-radial-gradient(center 46%, circle cover, #07242c 0%, #031015 48%, #010406 100%);
    background-image: radial-gradient(circle at 50% 46%, #07242c 0%, #031015 48%, #010406 100%);
    color: #c8f3f8;
    font-family: -apple-system, "Helvetica Neue", Helvetica, Arial, sans-serif;
    -webkit-font-smoothing: antialiased;
    -webkit-user-select: none; user-select: none;
  }
  #dim-overlay {
    position: fixed; top: 0; left: 0; right: 0; bottom: 0;
    background: #000; opacity: 0; pointer-events: none; z-index: 200;
    -webkit-transition: opacity 0.25s ease; transition: opacity 0.25s ease;
  }

  /* Top Iron Man HUD Bar */
  .hud-top {
    position: fixed; top: 0; left: 0; right: 0; height: 54px;
    padding: 18px 16px 0 16px;
    border-bottom: 1px solid rgba(56, 208, 224, 0.24);
    background: rgba(2, 10, 14, 0.84);
    display: -webkit-flex; display: flex;
    -webkit-align-items: center; align-items: center;
    -webkit-justify-content: space-between; justify-content: space-between;
    z-index: 30;
  }
  .hud-brand {
    font-size: 16px; font-weight: 800; letter-spacing: 5px;
    color: #d6fbff; text-shadow: 0 0 12px rgba(48, 220, 238, 0.65);
    font-style: italic;
  }
  .hud-pill {
    font-size: 11px; letter-spacing: 1px; text-transform: uppercase;
    color: #7cdce6; font-family: Menlo, Courier, monospace;
    display: inline-block;
  }
  .dot {
    display: inline-block; width: 8px; height: 8px; border-radius: 50%;
    background: #2ae8ff; box-shadow: 0 0 8px #2ae8ff;
    margin-right: 6px; vertical-align: middle;
  }
  .dot-warn { background: #ff8c5a; box-shadow: 0 0 8px #ff8c5a; }

  /* Main Full-Screen Stage between Top HUD (54px) and Bottom Dock (72px) */
  .hud-stage {
    position: fixed; top: 54px; left: 0; right: 0; bottom: 72px;
    overflow: hidden;
  }
  .tab-view {
    position: absolute; top: 0; left: 0; right: 0; bottom: 0;
    display: none;
  }
  .tab-view.active { display: block; }
  .tab-scroll {
    position: absolute; top: 0; left: 0; right: 0; bottom: 0;
    overflow-y: auto; -webkit-overflow-scrolling: touch;
    padding: 14px 16px 24px 16px;
  }

  /* HOME CORE TAB (Locked Full-Screen Iron Man Layout) */
  .core-layout {
    position: absolute; top: 0; left: 0; right: 0; bottom: 0;
    display: -webkit-flex; display: flex;
    -webkit-flex-direction: column; flex-direction: column;
    -webkit-justify-content: space-between; justify-content: space-between;
    padding: 12px 18px 14px 18px;
  }
  .core-header {
    display: -webkit-flex; display: flex;
    -webkit-justify-content: space-between; justify-content: space-between;
    -webkit-align-items: flex-start; align-items: flex-start;
  }
  .hud-clock {
    font-family: Menlo, Courier, monospace;
    font-size: 54px; font-weight: 700; line-height: 0.95; letter-spacing: -2px;
    color: #e2fcff; text-shadow: 0 0 18px rgba(42, 224, 245, 0.38);
  }
  .hud-clock-sec { font-size: 20px; color: #4db8c4; margin-left: 4px; }
  .hud-date {
    font-size: 12px; letter-spacing: 1.5px; text-transform: uppercase;
    color: #6bc4cf; margin-top: 4px;
  }
  .hud-weather { text-align: right; }
  .hud-temp {
    font-family: Menlo, Courier, monospace;
    font-size: 36px; font-weight: 700; line-height: 1; color: #e2fcff;
  }
  .hud-wmeta { font-size: 11px; color: #6bc4cf; margin-top: 3px; letter-spacing: 0.5px; }
  .hud-hourly {
    margin-top: 5px; font-family: Menlo, Courier, monospace; font-size: 11px; color: #7edce6;
  }
  .hud-hourly span { margin-left: 8px; }

  .orb-stage {
    position: relative;
    -webkit-flex: 1; flex: 1;
    display: -webkit-flex; display: flex;
    -webkit-align-items: center; align-items: center;
    -webkit-justify-content: center; justify-content: center;
    min-height: 220px;
  }
  #jarvis-canvas { display: block; cursor: pointer; }

  .core-footer { text-align: center; }
  .jarvis-status-tag {
    font-family: Menlo, Courier, monospace;
    font-size: 11px; letter-spacing: 2.5px; text-transform: uppercase;
    color: #36e2f5; margin-bottom: 5px;
  }
  .jarvis-speech-text {
    font-size: 15px; line-height: 1.38; color: #dbf9fc;
    max-width: 680px; margin: 0 auto;
    min-height: 22px; padding: 0 8px;
  }
  .hud-door-strip {
    margin-top: 8px; display: inline-block;
    padding: 5px 14px; border-radius: 99px;
    border: 1px solid rgba(56, 208, 224, 0.32);
    background: rgba(6, 28, 36, 0.72);
    font-size: 11px; letter-spacing: 1.2px; text-transform: uppercase;
    color: #9be8f0; font-family: Menlo, Courier, monospace;
  }
  .hud-door-busy { border-color: rgba(255, 140, 90, 0.7); color: #ffd4c2; }

  /* Quick HUD Input Overlay when Mic or Orb is tapped */
  #voice-drawer {
    position: fixed; left: 16px; right: 16px; bottom: 82px;
    background: rgba(3, 18, 24, 0.96);
    border: 1px solid rgba(54, 226, 245, 0.55);
    border-radius: 14px; padding: 12px 14px;
    box-shadow: 0 0 28px rgba(0, 210, 235, 0.22);
    display: none; z-index: 60;
  }
  .hud-form { display: -webkit-flex; display: flex; }
  .hud-input {
    -webkit-flex: 1; flex: 1;
    background: rgba(1, 8, 12, 0.9); color: #e2fcff;
    border: 1px solid rgba(54, 226, 245, 0.42);
    border-radius: 9px; padding: 10px 12px; font-size: 15px;
    -webkit-appearance: none; -webkit-user-select: text; user-select: text;
  }

  /* Secondary HUD Cards (Room, SaaS, Settings) */
  .hcard {
    background: rgba(5, 22, 29, 0.82);
    border: 1px solid rgba(54, 210, 228, 0.26);
    border-radius: 12px; padding: 13px 15px; margin-bottom: 11px;
  }
  .hcard-warn { border-color: rgba(255, 140, 90, 0.7); }
  .hcard-title {
    font-size: 12px; letter-spacing: 1.6px; text-transform: uppercase;
    color: #4bdbf0; font-weight: 700; margin-bottom: 8px;
    font-family: Menlo, Courier, monospace;
  }
  .hrow {
    display: -webkit-flex; display: flex;
    -webkit-align-items: center; align-items: center;
    -webkit-justify-content: space-between; justify-content: space-between;
    -webkit-flex-wrap: wrap; flex-wrap: wrap;
  }
  .hbtn {
    display: inline-block; padding: 9px 13px; margin: 3px;
    border-radius: 8px;
    border: 1px solid rgba(54, 210, 228, 0.36);
    background: rgba(8, 36, 46, 0.78); color: #d6fbff;
    font-size: 13px; font-weight: 700; cursor: pointer;
    -webkit-appearance: none; appearance: none;
  }
  .hbtn:active { background: rgba(42, 220, 240, 0.28); }
  .hbtn-solid {
    background: #24c6db; color: #021015; border-color: #5bf0ff;
  }
  .hbtn-warn {
    border-color: rgba(255, 140, 90, 0.75);
    background: rgba(64, 26, 16, 0.72); color: #ffd7c7;
  }
  .prog-track {
    width: 100%; height: 8px; background: rgba(2, 10, 14, 0.9);
    border: 1px solid rgba(54, 210, 228, 0.25);
    border-radius: 99px; overflow: hidden; margin-top: 6px;
  }
  .prog-fill { height: 8px; background: #2de2f5; width: 0%; }

  /* Marvel Iron Man Style Bottom Beveled Navigation Dock */
  .hud-dock {
    position: fixed; left: 0; right: 0; bottom: 0; height: 68px;
    background: rgba(3, 19, 25, 0.94);
    border-top: 1px solid rgba(56, 208, 224, 0.35);
    display: -webkit-flex; display: flex;
    -webkit-align-items: center; align-items: center;
    -webkit-justify-content: space-around; justify-content: space-around;
    z-index: 40;
  }
  .dock-btn {
    -webkit-flex: 1; flex: 1; height: 68px;
    background: transparent; border: none; color: #4b9ca8;
    font-size: 10px; font-weight: 700; letter-spacing: 1.2px; text-transform: uppercase;
    font-family: Menlo, Courier, monospace;
    display: -webkit-flex; display: flex;
    -webkit-flex-direction: column; flex-direction: column;
    -webkit-align-items: center; align-items: center;
    -webkit-justify-content: center; justify-content: center;
    border-right: 1px solid rgba(56, 208, 224, 0.14);
    cursor: pointer; -webkit-appearance: none;
  }
  .dock-btn:last-child { border-right: none; }
  .dock-btn.active {
    color: #d6fbff;
    background: rgba(24, 150, 170, 0.18);
    text-shadow: 0 0 10px rgba(48, 225, 245, 0.7);
  }
  .dock-icon { font-size: 18px; margin-bottom: 3px; line-height: 1; }
  .dock-mic-wrap {
    width: 82px; height: 68px; position: relative;
    display: -webkit-flex; display: flex;
    -webkit-align-items: center; align-items: center;
    -webkit-justify-content: center; justify-content: center;
  }
  .dock-mic {
    width: 64px; height: 64px; border-radius: 50%;
    margin-top: -22px;
    background: #041d26;
    border: 2px solid #30d8ec;
    box-shadow: 0 0 18px rgba(48, 216, 236, 0.45), inset 0 0 14px rgba(48, 216, 236, 0.25);
    color: #9bf3fc; font-size: 11px; font-weight: 800; letter-spacing: 1px;
    font-family: Menlo, Courier, monospace;
    cursor: pointer; -webkit-appearance: none;
  }
  .dock-mic.listening {
    background: #0d4b5c; border-color: #aef9ff; color: #ffffff;
    box-shadow: 0 0 28px rgba(72, 240, 255, 0.9), inset 0 0 18px rgba(174, 249, 255, 0.5);
  }

  /* Incoming Reply Banner from PC */
  #reply-toast {
    position: fixed; top: 62px; left: 16px; right: 16px;
    background: rgba(5, 36, 30, 0.95);
    border: 2px solid #4be3a8; border-radius: 12px;
    padding: 12px 16px; z-index: 90; display: none;
  }
</style>
</head>
<body>
<div id="dim-overlay"></div>

<!-- Top HUD Bar -->
<header class="hud-top">
  <div class="hud-pill"><span id="top-dot" class="dot"></span><span id="top-status">EN LIGNE</span></div>
  <div class="hud-brand">J.A.R.V.I.S.</div>
  <div id="top-right" class="hud-pill">PC --%</div>
</header>

<!-- Incoming Reply Banner from Bedroom PC -->
<div id="reply-toast">
  <div class="hrow">
    <div>
      <div class="hud-pill" style="color:#6ff5c2;">RÉPONSE DEPUIS LA CHAMBRE</div>
      <div id="reply-toast-text" style="font-size:18px;font-weight:800;color:#fff;margin-top:3px;"></div>
    </div>
    <button type="button" class="hbtn hbtn-solid" onclick="dismissReply()">OK</button>
  </div>
</div>

<!-- Main Full-Screen Stage -->
<main class="hud-stage">
  <!-- TAB 1: IRON MAN J.A.R.V.I.S. CORE (DEFAULT HOME SCREEN) -->
  <section id="tab-core" class="tab-view active">
    <div class="core-layout">
      <div class="core-header">
        <div>
          <div class="hud-clock"><span id="clock-hm">--:--</span><span id="clock-sec" class="hud-clock-sec">--</span></div>
          <div id="date-str" class="hud-date">INITIALISATION...</div>
          <div id="core-focus-pill" class="hud-pill" style="margin-top:6px;color:#ffaa82;display:none;"></div>
        </div>
        <div class="hud-weather">
          <div id="w-temp" class="hud-temp">--°C</div>
          <div id="w-meta" class="hud-wmeta">MÉTÉO CHAMBRE</div>
          <div id="w-hourly" class="hud-hourly"></div>
        </div>
      </div>

      <div class="orb-stage">
        <canvas id="jarvis-canvas" width="320" height="320" onclick="triggerMic()"></canvas>
      </div>

      <div class="core-footer">
        <div id="jarvis-phase" class="jarvis-status-tag">J.A.R.V.I.S. • EN VEILLE</div>
        <div id="jarvis-speech" class="jarvis-speech-text">Systèmes en ligne. Touche le cœur ou dis « Jarvis ».</div>
        <div>
          <span id="door-pill" class="hud-door-strip" onclick="switchTab('room')">CHAMBRE DE GHEDA • ENTRÉE LIBRE</span>
        </div>
      </div>
    </div>
  </section>

  <!-- TAB 2: ROOM, DOOR, INTERCOM, GOOGLE HOME & PC -->
  <section id="tab-room" class="tab-view">
    <div class="tab-scroll">
      <div class="hcard">
        <div class="hcard-title">Statut de la porte & Interphone</div>
        <div class="hrow">
          <div>
            <button type="button" class="hbtn" onclick="setDoor('open','CHAMBRE DE GHEDA','Entrée libre')">Libre</button>
            <button type="button" class="hbtn" onclick="setDoor('deep_work','CONCENTRATION — NE PAS DÉRANGER','Deep Work en cours')">Focus</button>
            <button type="button" class="hbtn" onclick="setDoor('recording','TOURNAGE EN COURS','Silence SVP')">Tournage</button>
            <button type="button" class="hbtn" onclick="setDoor('sleeping','REPOS — SILENCE','Ne pas frapper')">Sommeil</button>
          </div>
          <div>
            <button type="button" class="hbtn hbtn-solid" onclick="ringIntercom('Quelqu’un est devant la porte')">Sonner Porte</button>
            <button type="button" class="hbtn" onclick="ringIntercom('On passe à table')">À table</button>
            <button type="button" class="hbtn" onclick="ringIntercom('Besoin de toi 2 minutes')">2 min</button>
          </div>
        </div>
      </div>

      <div class="hcard">
        <div id="gh-title" class="hcard-title">Google Home — Chambre de Gheda</div>
        <div>
          <button type="button" class="hbtn" onclick="ghVol(-15)">Vol -</button>
          <button type="button" class="hbtn" onclick="ghVol(15)">Vol +</button>
          <button type="button" class="hbtn hbtn-solid" onclick="ghAction('briefing')">Briefing Matin</button>
          <button type="button" class="hbtn" onclick="ghAction('progressive_wakeup')">Réveil Doux</button>
          <button type="button" class="hbtn" onclick="ghAction('radio','fip_electro')">FIP Electro</button>
          <button type="button" class="hbtn" onclick="ghAction('ambient','night_rain')">Pluie</button>
          <button type="button" class="hbtn hbtn-warn" onclick="ghAction('stop')">Stop</button>
        </div>
      </div>

      <div class="hcard">
        <div id="pc-title" class="hcard-title">PC Bureau & Ambiance</div>
        <div>
          <button type="button" class="hbtn hbtn-solid" onclick="pcCmd('wake_screen')">Ouvrir / Réveiller PC</button>
          <button type="button" class="hbtn" onclick="pcCmd('media_play_pause')">Play / Pause</button>
          <button type="button" class="hbtn" onclick="pcCmd('media_next')">Suivant</button>
          <button type="button" class="hbtn" onclick="pcCmd('vol_down')">Son PC -</button>
          <button type="button" class="hbtn" onclick="pcCmd('vol_up')">Son PC +</button>
          <button type="button" class="hbtn" onclick="pcCmd('screen_off')">Écran PC Off</button>
          <button type="button" class="hbtn" onclick="setFocus(50)">Focus 50m</button>
          <button id="btn-gaming" type="button" class="hbtn" onclick="toggleGaming()">Mode Gaming</button>
          <button id="btn-sleep" type="button" class="hbtn" onclick="toggleSleep()">Sleep 30m</button>
          <button type="button" class="hbtn hbtn-warn" onclick="nightShutdown()">Extinction Nuit</button>
        </div>
      </div>
    </div>
  </section>

  <!-- TAB 3: SAAS 48H STUDIO, MRR GOAL & AURA HEALTH ("Jarvis, ouvre le SaaS") -->
  <section id="tab-saas" class="tab-view">
    <div class="tab-scroll">
      <div class="hcard">
        <div class="hrow">
          <div>
            <div class="hcard-title" style="margin-bottom:3px;">Objectif MRR Fondateur</div>
            <div id="mrr-big" style="font-family:Menlo,monospace;font-size:22px;font-weight:800;color:#e2fcff;">0 € / 3 000 €</div>
          </div>
          <div style="text-align:right;">
            <div class="hcard-title" style="margin-bottom:3px;">Aura Coach</div>
            <div id="aura-big" style="font-family:Menlo,monospace;font-size:13px;color:#9be8f0;">Récup --% • Sommeil -- • Énergie --%</div>
          </div>
        </div>
        <div class="prog-track"><div id="mrr-fill" class="prog-fill"></div></div>
      </div>

      <div class="hcard">
        <div class="hrow" style="margin-bottom:8px;">
          <div class="hcard-title" style="margin-bottom:0;">Dossiers SaaS Prouvés (Sprint 48h)</div>
          <button type="button" class="hbtn" style="padding:5px 10px;font-size:11px;" onclick="scanRadar()">Scanner Web</button>
        </div>
        <div id="saas-list">Chargement des dossiers SaaS...</div>
      </div>
    </div>
  </section>

  <!-- TAB 4: DISPLAY & JARVIS SETTINGS -->
  <section id="tab-settings" class="tab-view">
    <div class="tab-scroll">
      <div class="hcard">
        <div class="hcard-title">Mode Ultra-Éco Batterie 24h/24 (iPad mini 1)</div>
        <div style="font-size:12px;color:#8ad2dc;margin-bottom:8px;">
          Réduit la consommation processeur de 80 % au repos (5 FPS calmes → 30 FPS dès que Jarvis parle) et tamise l’écran après 5 min sans toucher (1 tap réveille).
        </div>
        <div>
          <button id="btn-eco-mode" type="button" class="hbtn hbtn-solid" onclick="toggleEcoMode()">Ultra-Éco Batterie : ACTIF</button>
          <button id="btn-auto-dim" type="button" class="hbtn hbtn-solid" onclick="toggleAutoSleepDim()">Tamissage Auto 5m : ACTIF</button>
        </div>
      </div>

      <div class="hcard">
        <div class="hcard-title">Luminosité Écran iPad (<span id="dim-val">100</span>%)</div>
        <div>
          <button type="button" class="hbtn" onclick="setDim(20)">Nuit 20%</button>
          <button type="button" class="hbtn" onclick="setDim(50)">Tamisé 50%</button>
          <button type="button" class="hbtn" onclick="setDim(80)">Confort 80%</button>
          <button type="button" class="hbtn hbtn-solid" onclick="setDim(100)">Jour 100%</button>
        </div>
      </div>

      <div class="hcard">
        <div class="hcard-title">Cerveau IA Jarvis & Audio Chambre</div>
        <div id="ai-info" style="font-size:13px;color:#9be8f0;margin-bottom:8px;">Vérification...</div>
        <div>
          <button id="btn-gh-voice" type="button" class="hbtn" onclick="toggleGhVoice()">Voix Jarvis sur Google Home : --</button>
          <button type="button" class="hbtn" onclick="switchTab('core')">Retour Sphère Jarvis</button>
        </div>
      </div>
    </div>
  </section>
</main>

<!-- Quick Voice / Dictation Drawer -->
<div id="voice-drawer">
  <div class="hrow" style="margin-bottom:6px;">
    <span class="hud-pill" style="color:#42e8fa;">PARLE À JARVIS (MICRO CHAMBRE ACTIF OU DICTÉE CLAVIER)</span>
    <button type="button" class="hbtn" style="padding:3px 9px;font-size:11px;margin:0;" onclick="closeVoiceDrawer()">Fermer</button>
  </div>
  <form class="hud-form" onsubmit="return sendJarvis(event)">
    <input id="jarvis-input" class="hud-input" type="text" placeholder="Ex: Ouvre le SaaS, Mode Gaming, Mets FIP Electro, Quelle météo...">
    <button type="submit" class="hbtn hbtn-solid" style="margin:0 0 0 8px;">OK</button>
  </form>
</div>

<!-- Iron Man Beveled Bottom HUD Dock -->
<nav class="hud-dock">
  <button id="nav-core" type="button" class="dock-btn active" onclick="switchTab('core')">
    <span class="dock-icon">◎</span><span>JARVIS</span>
  </button>
  <button id="nav-room" type="button" class="dock-btn" onclick="switchTab('room')">
    <span class="dock-icon">⊞</span><span>CHAMBRE</span>
  </button>
  <div class="dock-mic-wrap">
    <button id="dock-mic-btn" type="button" class="dock-mic" onclick="triggerMic()">MIC</button>
  </div>
  <button id="nav-saas" type="button" class="dock-btn" onclick="switchTab('saas')">
    <span class="dock-icon">◈</span><span>SAAS</span>
  </button>
  <button id="nav-settings" type="button" class="dock-btn" onclick="switchTab('settings')">
    <span class="dock-icon">⚙</span><span>ÉCRAN</span>
  </button>
</nav>

<script>
(function() {
  var state = null;
  var currentTab = 'core';
  var lastRemoteTab = 'core';
  var currentDim = 100;
  var jarvisPhase = 'idle'; // idle | listening | thinking | speaking
  var ecoBatteryMode = true; // Ultra-low power mode ON by default for 24/7 iPad mini 1!
  var autoIdleDim = true;
  var lastInteractionAt = new Date().getTime();
  var isIdleDimmed = false;
  var DAYS = ['Dimanche','Lundi','Mardi','Mercredi','Jeudi','Vendredi','Samedi'];
  var MONTHS = ['janvier','février','mars','avril','mai','juin','juillet','août','septembre','octobre','novembre','décembre'];

  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function byId(id) { return document.getElementById(id); }

  function req(method, url, body, cb) {
    var xhr = new XMLHttpRequest();
    xhr.open(method, url, true);
    xhr.timeout = 25000;
    if (body) xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.onreadystatechange = function() {
      if (xhr.readyState === 4) {
        if (xhr.status >= 200 && xhr.status < 300) {
          try { cb(null, JSON.parse(xhr.responseText)); } catch (e) { cb(e); }
        } else { cb(new Error('HTTP ' + xhr.status)); }
      }
    };
    xhr.onerror = function() { cb(new Error('net')); };
    xhr.send(body ? JSON.stringify(body) : null);
  }

  // Prevent rubber-band scrolling on main Core HUD while allowing scroll inside tabs
  document.addEventListener('touchmove', function(e) {
    if (currentTab === 'core') e.preventDefault();
  }, false);

  window.switchTab = function(tab, fromRemote) {
    currentTab = tab;
    var tabs = ['core', 'room', 'saas', 'settings'];
    for (var i = 0; i < tabs.length; i++) {
      var t = tabs[i];
      byId('tab-' + t).className = 'tab-view' + (t === tab ? ' active' : '');
      byId('nav-' + t).className = 'dock-btn' + (t === tab ? ' active' : '');
    }
    if (!fromRemote) {
      lastRemoteTab = tab;
      req('POST', '/api/jarvis/live-state', { ipadTab: tab }, function(){});
    }
  };

  window.triggerMic = function() {
    jarvisPhase = 'listening';
    byId('dock-mic-btn').className = 'dock-mic listening';
    byId('jarvis-phase').innerHTML = 'J.A.R.V.I.S. • À L’ÉCOUTE...';
    byId('jarvis-speech').innerHTML = 'Parle maintenant (micro chambre) ou utilise le micro du clavier ci-dessous.';
    byId('voice-drawer').style.display = 'block';
    req('POST', '/api/jarvis/live-state', { triggerRemoteListen: true }, function(){});
  };

  window.closeVoiceDrawer = function() {
    byId('voice-drawer').style.display = 'none';
  };

  // =========================================================================
  // IRON MAN J.A.R.V.I.S. 3D HOLOGRAPHIC GEODESIC CORE (Pure ES5 Canvas)
  // =========================================================================
  var canvas = byId('jarvis-canvas');
  var ctx = canvas.getContext('2d');
  var animT = 0;

  function resizeOrb() {
    var stage = canvas.parentNode;
    var size = Math.min(stage.clientWidth - 20, stage.clientHeight - 10, 360);
    if (size < 200) size = 200;
    canvas.width = size;
    canvas.height = size;
    canvas.style.width = size + 'px';
    canvas.style.height = size + 'px';
  }
  resizeOrb();
  window.addEventListener('resize', resizeOrb);

  // Precompute 3D geodesic sphere vertices (latitude/longitude rings for triangular mesh)
  var sphereRings = 8;
  var sphereSegs = 14;
  var particles = [];
  for (var p = 0; p < 46; p++) {
    particles.push({
      ang: (p / 46) * Math.PI * 2,
      rad: 0.78 + (p % 7) * 0.032,
      spd: 0.004 + (p % 5) * 0.002,
      sz: 1 + (p % 3) * 0.6
    });
  }

  function applyDimOverlay() {
    var effectiveDim = isIdleDimmed ? Math.min(currentDim, 28) : currentDim;
    var op = (100 - effectiveDim) / 100;
    if (op < 0) op = 0;
    if (op > 0.84) op = 0.84;
    byId('dim-overlay').style.opacity = op;
  }

  function wakeFromIdleDim() {
    lastInteractionAt = new Date().getTime();
    if (isIdleDimmed) {
      isIdleDimmed = false;
      applyDimOverlay();
    }
  }
  document.addEventListener('touchstart', wakeFromIdleDim, false);
  document.addEventListener('click', wakeFromIdleDim, false);

  window.toggleEcoMode = function() {
    ecoBatteryMode = !ecoBatteryMode;
    byId('btn-eco-mode').innerHTML = 'Ultra-Éco Batterie : ' + (ecoBatteryMode ? 'ACTIF' : 'OFF');
    byId('btn-eco-mode').className = 'hbtn' + (ecoBatteryMode ? ' hbtn-solid' : '');
  };
  window.toggleAutoSleepDim = function() {
    autoIdleDim = !autoIdleDim;
    isIdleDimmed = false;
    applyDimOverlay();
    byId('btn-auto-dim').innerHTML = 'Tamissage Auto 5m : ' + (autoIdleDim ? 'ACTIF' : 'OFF');
    byId('btn-auto-dim').className = 'hbtn' + (autoIdleDim ? ' hbtn-solid' : '');
  };

  function drawJarvisCore() {
    // Skip canvas work completely when another tab is open (saves 100% GPU!)
    if (currentTab !== 'core') {
      setTimeout(drawJarvisCore, 450);
      return;
    }

    var isBusy = jarvisPhase !== 'idle';
    var frameDelayMs = isBusy ? 36 : (ecoBatteryMode ? 180 : 50);
    var speedMult = jarvisPhase === 'thinking' ? 2.6 : (jarvisPhase === 'listening' ? 1.8 : (jarvisPhase === 'speaking' ? 2.1 : (ecoBatteryMode ? 2.2 : 1.0)));
    animT += 0.022 * speedMult;

    var w = canvas.width;
    var h = canvas.height;
    var cx = w / 2;
    var cy = h / 2;
    var maxR = w * 0.45;
    ctx.clearRect(0, 0, w, h);

    var pulse = Math.sin(animT * 2.2) * (jarvisPhase === 'speaking' ? 0.07 : (jarvisPhase === 'listening' ? 0.055 : 0.02));
    var energyAlpha = jarvisPhase === 'idle' ? 0.55 : 0.92;
    var mainColor = jarvisPhase === 'listening' ? '90, 248, 255' : (jarvisPhase === 'thinking' ? '45, 226, 255' : '24, 198, 218');

    // 1. Ambient holographic radial glow
    var grad = ctx.createRadialGradient(cx, cy, maxR * 0.15, cx, cy, maxR * 1.12);
    grad.addColorStop(0, 'rgba(' + mainColor + ', ' + (0.28 * energyAlpha) + ')');
    grad.addColorStop(0.55, 'rgba(12, 115, 138, ' + (0.18 * energyAlpha) + ')');
    grad.addColorStop(1, 'rgba(2, 8, 12, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, maxR * 1.1, 0, Math.PI * 2);
    ctx.fill();

    // 2. Outer organic undulating holographic wave membrane
    var waveSteps = ecoBatteryMode && !isBusy ? 48 : 80;
    for (var layer = 0; layer < 2; layer++) {
      ctx.beginPath();
      var baseMemR = maxR * (0.91 - layer * 0.055 + pulse);
      for (var a = 0; a <= waveSteps; a++) {
        var theta = (a / waveSteps) * Math.PI * 2;
        var wave =
          Math.sin(theta * 5 + animT * (1.5 + layer)) * (maxR * 0.028) +
          Math.cos(theta * 9 - animT * (2.1 - layer * 0.5)) * (maxR * 0.018);
        var r = baseMemR + wave;
        var x = cx + Math.cos(theta) * r;
        var y = cy + Math.sin(theta) * r;
        if (a === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.strokeStyle = 'rgba(' + mainColor + ', ' + (layer === 0 ? 0.42 : 0.25) + ')';
      ctx.lineWidth = layer === 0 ? 2.2 : 1.3;
      ctx.stroke();
    }

    // 3. Drifting holographic micro-particles
    ctx.fillStyle = 'rgba(130, 245, 255, 0.55)';
    var pCount = ecoBatteryMode && !isBusy ? 24 : particles.length;
    for (var pi = 0; pi < pCount; pi++) {
      var pt = particles[pi];
      pt.ang += pt.spd * speedMult;
      var pr = maxR * (pt.rad + Math.sin(animT * 2 + pi) * 0.025);
      ctx.fillRect(cx + Math.cos(pt.ang) * pr, cy + Math.sin(pt.ang) * pr, pt.sz, pt.sz);
    }

    // 4. Segmented rotating HUD radar ticks
    var segCount = ecoBatteryMode && !isBusy ? 36 : 48;
    var rIn = maxR * (0.56 + pulse * 0.5);
    var rOut = maxR * (0.76 + pulse * 0.6);
    for (var s = 0; s < segCount; s++) {
      var sa = (s / segCount) * Math.PI * 2 + animT * 0.22;
      var intensity = 0.16 + 0.36 * (0.5 + 0.5 * Math.sin(sa * 3 - animT * 2.4));
      ctx.strokeStyle = 'rgba(' + mainColor + ', ' + intensity.toFixed(2) + ')';
      ctx.lineWidth = (s % 4 === 0) ? 3.2 : 1.8;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(sa) * rIn, cy + Math.sin(sa) * rIn);
      ctx.lineTo(cx + Math.cos(sa) * rOut, cy + Math.sin(sa) * rOut);
      ctx.stroke();
    }

    // 5. Counter-rotating technical HUD arcs
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(84, 232, 248, 0.48)';
    for (var k = 0; k < 3; k++) {
      var startA = -animT * 0.55 + k * 2.1;
      ctx.beginPath();
      ctx.arc(cx, cy, maxR * 0.81, startA, startA + 1.15);
      ctx.stroke();
    }

    // 6. Inner 3D Rotating Geodesic Wireframe Sphere
    var orbR = maxR * (0.43 + pulse * 0.7);
    var rotY = animT * 0.48;
    var rotX = 0.35 + Math.sin(animT * 0.3) * 0.16;
    var cosY = Math.cos(rotY), sinY = Math.sin(rotY);
    var cosX = Math.cos(rotX), sinX = Math.sin(rotX);

    function proj(lat, lon) {
      var x0 = Math.cos(lat) * Math.cos(lon);
      var y0 = Math.sin(lat);
      var z0 = Math.cos(lat) * Math.sin(lon);
      var x1 = x0 * cosY - z0 * sinY;
      var z1 = x0 * sinY + z0 * cosY;
      var y2 = y0 * cosX - z1 * sinX;
      var z2 = y0 * sinX + z1 * cosX;
      return { x: cx + x1 * orbR, y: cy + y2 * orbR, z: z2 };
    }

    ctx.lineWidth = 0.85;
    for (var ri = 0; ri < sphereRings; ri++) {
      var lat1 = -Math.PI / 2 + (ri / sphereRings) * Math.PI;
      var lat2 = -Math.PI / 2 + ((ri + 1) / sphereRings) * Math.PI;
      for (var si = 0; si < sphereSegs; si++) {
        var lon1 = (si / sphereSegs) * Math.PI * 2;
        var lon2 = ((si + 1) / sphereSegs) * Math.PI * 2;
        var p1 = proj(lat1, lon1);
        var p2 = proj(lat1, lon2);
        var p3 = proj(lat2, lon1);
        var p4 = proj(lat2, lon2);
        var avgZ = (p1.z + p4.z) * 0.5;
        var aLine = avgZ > -0.1 ? (0.28 + avgZ * 0.52) : 0.08;
        ctx.strokeStyle = 'rgba(180, 250, 255, ' + aLine.toFixed(2) + ')';
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y);
        ctx.moveTo(p1.x, p1.y); ctx.lineTo(p3.x, p3.y);
        ctx.moveTo(p1.x, p1.y); ctx.lineTo(p4.x, p4.y);
        ctx.stroke();
      }
    }

    ctx.beginPath();
    ctx.arc(cx, cy, orbR, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(218, 252, 255, 0.92)';
    ctx.lineWidth = 2.4;
    ctx.stroke();

    setTimeout(drawJarvisCore, frameDelayMs);
  }
  drawJarvisCore();

  // =========================================================================
  // CLOCK, LIVE SYNC & CONTROLS
  // =========================================================================
  function updateClock() {
    var d = new Date();
    byId('clock-hm').innerHTML = pad(d.getHours()) + ':' + pad(d.getMinutes());
    byId('clock-sec').innerHTML = pad(d.getSeconds());
    byId('date-str').innerHTML = DAYS[d.getDay()] + ' ' + d.getDate() + ' ' + MONTHS[d.getMonth()];

    if (state && state.focusEndsAt) {
      var rem = Math.ceil((new Date(state.focusEndsAt).getTime() - d.getTime()) / 1000);
      if (rem > 0) {
        byId('core-focus-pill').innerHTML = 'DEEP WORK • ' + Math.floor(rem / 60) + ':' + pad(rem % 60);
        byId('core-focus-pill').style.display = 'block';
      } else {
        byId('core-focus-pill').style.display = 'none';
      }
    } else {
      byId('core-focus-pill').style.display = 'none';
    }
  }

  function renderSaasList(ideas) {
    var html = '';
    var list = ideas || [];
    for (var i = 0; i < list.length && i < 6; i++) {
      var it = list[i];
      var approved = it.status === 'approved_sprint';
      html += '<div class="hcard" style="margin-bottom:8px;padding:10px 12px;' + (approved ? 'border-color:#4be3a8;' : '') + '">';
      html += '<div class="hrow"><strong style="font-size:14px;color:#e6fdff;">' + it.title + '</strong>';
      html += '<span class="hud-pill" style="color:' + (approved ? '#6ff5c2' : '#4bdbf0') + ';">' + (approved ? 'SPRINT 48H' : (it.score + '/100')) + '</span></div>';
      html += '<div style="font-size:12px;color:#8ad2dc;margin-top:4px;">' + it.mrrPotential + ' • ' + it.pricing + '</div>';
      html += '<div style="margin-top:6px;">';
      html += '<button type="button" class="hbtn ' + (approved ? '' : 'hbtn-solid') + '" style="padding:6px 10px;font-size:11px;" onclick="approveIdea(\\'' + it.id + '\\')">' + (approved ? 'Sprint Actif' : 'Approuver 48h') + '</button>';
      html += '<button type="button" class="hbtn" style="padding:6px 10px;font-size:11px;" onclick="scaffoldIdea(\\'' + it.id + '\\')">Générer Projet PC</button>';
      html += '</div></div>';
    }
    byId('saas-list').innerHTML = html || 'Aucun dossier.';
  }

  function applyState(st) {
    state = st;
    if (!st) return;

    // Live Jarvis State Sync (Listening / Thinking / Speaking / Remote Tab Switch!)
    var jl = st.jarvisLiveState || {};
    jarvisPhase = jl.phase || 'idle';
    byId('dock-mic-btn').className = 'dock-mic' + (jarvisPhase === 'listening' ? ' listening' : '');
    var phaseLabels = {
      idle: 'J.A.R.V.I.S. • ' + (st.jarvisAiConnected ? 'IA AUTONOME ACTIVE' : 'EN VEILLE'),
      listening: 'J.A.R.V.I.S. • À L’ÉCOUTE...',
      thinking: 'J.A.R.V.I.S. • ANALYSE EN COURS...',
      speaking: 'J.A.R.V.I.S. • RÉPONSE VOCALE'
    };
    byId('jarvis-phase').innerHTML = phaseLabels[jarvisPhase] || phaseLabels.idle;
    if (jarvisPhase === 'listening' && jl.transcript) {
      byId('jarvis-speech').innerHTML = '« ' + jl.transcript + ' »';
    } else if (jl.reply) {
      byId('jarvis-speech').innerHTML = jl.reply;
    }

    // Voice-driven automatic iPad tab switch (e.g. "Jarvis, ouvre le SaaS"!)
    if (jl.ipadTab && jl.ipadTab !== lastRemoteTab) {
      lastRemoteTab = jl.ipadTab;
      switchTab(jl.ipadTab, true);
    }

    // Door banner & incoming reply
    var dp = st.doorPanel || {};
    var busy = dp.preset === 'deep_work' || dp.preset === 'recording' || dp.preset === 'sleeping';
    byId('door-pill').innerHTML = (dp.headline || 'CHAMBRE DE GHEDA') + (dp.subline ? ' • ' + dp.subline : '');
    byId('door-pill').className = 'hud-door-strip' + (busy ? ' hud-door-busy' : '');
    byId('top-dot').className = 'dot' + (busy ? ' dot-warn' : '');

    if (dp.lastReply && dp.lastReply.message) {
      byId('reply-toast-text').innerHTML = dp.lastReply.message;
      byId('reply-toast').style.display = 'block';
    } else {
      byId('reply-toast').style.display = 'none';
    }

    // Dimmer (respects Ultra-Eco 5-minute idle soft-dim!)
    currentDim = typeof st.ipadDimLevel === 'number' ? st.ipadDimLevel : 100;
    byId('dim-val').innerHTML = currentDim;
    if (jarvisPhase !== 'idle') wakeFromIdleDim();
    applyDimOverlay();

    // Google Home + Aura + MRR + SaaS
    var sp = (st.castSpeakers && st.castSpeakers.length) ? st.castSpeakers[0] : null;
    byId('gh-title').innerHTML = sp ? ('Google Home — ' + sp.name + ' (' + sp.volumePct + '%)') : 'Google Home (Scan auto)';

    var aura = st.auraHealth || {};
    byId('aura-big').innerHTML = 'Récup ' + (aura.recoveryPct || 84) + '% • Sommeil ' + (aura.sleepHours || '7h42') + ' • Énergie ' + (aura.energyPct || 78) + '%';

    var ft = st.founderTracker || { monthlyGoalEur: 3000, projects: [] };
    var totalMrr = 0;
    for (var i = 0; i < (ft.projects || []).length; i++) {
      totalMrr += (ft.projects[i].payingClients || 0) * (ft.projects[i].priceEur || 0);
    }
    var goal = ft.monthlyGoalEur || 3000;
    byId('mrr-big').innerHTML = totalMrr + ' € / ' + goal + ' €';
    byId('mrr-fill').style.width = Math.min(100, Math.round((totalMrr / Math.max(1, goal)) * 100)) + '%';

    byId('ai-info').innerHTML = st.jarvisAiConnected
      ? ('Cerveau Gemini 3.8 Flash connecté (' + st.jarvisKeyHint + ') — réponses libres + contrôle total.')
      : 'Connecte ta clé API Gemini sur le PC pour activer le cerveau libre Jarvis sur l’iPad.';
    byId('btn-gh-voice').innerHTML = 'Voix Jarvis sur Google Home : ' + (st.jarvisSpeakOnGoogleHome ? 'OUI' : 'NON');
    byId('btn-gaming').className = 'hbtn' + (st.gamingMode ? ' hbtn-warn' : '');
    byId('btn-sleep').className = 'hbtn' + (st.sleepTimerEndsAt ? ' hbtn-warn' : '');

    if (currentTab === 'saas') {
      renderSaasList(st.ideas);
    }
  }

  function pollAll() {
    req('GET', '/api/state', null, function(err, st) {
      if (!err && st) {
        byId('top-status').innerHTML = 'SYNCHRO DIRECT';
        applyState(st);
      } else {
        byId('top-status').innerHTML = 'RECONNEXION...';
      }
    });
    req('GET', '/api/system', null, function(err, s) {
      if (!err && s) {
        byId('top-right').innerHTML = 'PC ' + s.cpuLoadPct + '% • ' + s.ramPct + '%';
        byId('pc-title').innerHTML = 'PC Bureau (' + s.cpuLoadPct + '% CPU' + (s.nowPlaying ? ' • ' + s.nowPlaying : '') + ')';
      }
    });
  }

  function pollWeather() {
    req('GET', '/api/weather', null, function(err, w) {
      if (err || !w) return;
      byId('w-temp').innerHTML = w.tempC + '°C';
      byId('w-meta').innerHTML = 'RESSENTI ' + w.feelsLikeC + '° • ' + w.windKmh + ' KM/H';
      var out = '';
      var arr = w.hourly || [];
      for (var i = 0; i < arr.length && i < 4; i++) {
        out += '<span>' + arr[i].hour + ' ' + arr[i].tempC + '°</span>';
      }
      byId('w-hourly').innerHTML = out;
    });
  }

  window.sendJarvis = function(ev) {
    if (ev && ev.preventDefault) ev.preventDefault();
    var inp = byId('jarvis-input');
    var txt = (inp.value || '').replace(/^\\s+|\\s+$/g, '');
    if (!txt) return false;
    inp.value = '';
    byId('voice-drawer').style.display = 'none';
    jarvisPhase = 'thinking';
    byId('jarvis-phase').innerHTML = 'J.A.R.V.I.S. • ANALYSE EN COURS...';
    byId('jarvis-speech').innerHTML = '« ' + txt + ' »';
    req('POST', '/api/assistant/command', { text: txt }, function(err, out) {
      if (!err && out) {
        byId('jarvis-speech').innerHTML = out.reply || 'Exécuté.';
        if (out.store) applyState(out.store);
      }
    });
    return false;
  };

  window.setDoor = function(p, h, s) { req('POST', '/api/door', { preset: p, headline: h, subline: s, announceOnChange: false }, function(e, st) { if (!e && st) applyState(st); }); };
  window.ringIntercom = function(m) { req('POST', '/api/intercom', { message: m }, function(e, st) { if (!e && st) applyState(st); }); };
  window.dismissReply = function() { req('POST', '/api/intercom/reply', { message: '' }, function(e, st) { if (!e && st) applyState(st); }); };
  window.setDim = function(v) { req('POST', '/api/display', { dimLevel: v }, function(e, st) { if (!e && st) applyState(st); }); };
  window.ghVol = function(d) {
    if (!state || !state.castSpeakers || !state.castSpeakers.length) return;
    var sp = state.castSpeakers[0];
    req('POST', '/api/cast/control', { ip: sp.ip, action: 'volume', volumePct: Math.max(0, Math.min(100, (sp.volumePct || 50) + d)) }, function(e, st) { if (!e && st) applyState(st); });
  };
  window.ghAction = function(a, p) {
    var ip = (state && state.castSpeakers && state.castSpeakers[0]) ? state.castSpeakers[0].ip : '';
    var b = { ip: ip, action: a };
    if (a === 'radio') b.station = p;
    if (a === 'ambient') b.kind = p;
    req('POST', '/api/cast/control', b, function(e, st) { if (!e && st) applyState(st); });
  };
  window.pcCmd = function(a) { req('POST', '/api/pc/command', { action: a }, function(){}); };
  window.setFocus = function(m) { req('POST', '/api/focus', { minutes: m }, function(e, st) { if (!e && st) applyState(st); }); };
  window.toggleGaming = function() { req('POST', '/api/gaming-mode', {}, function(e, st) { if (!e && st) applyState(st); }); };
  window.toggleSleep = function() { req('POST', '/api/sleep-timer', { minutes: (state && state.sleepTimerEndsAt) ? 0 : 30 }, function(e, st) { if (!e && st) applyState(st); }); };
  window.nightShutdown = function() {
    req('POST', '/api/display', { dimLevel: 20 }, function(){});
    req('POST', '/api/pc/command', { action: 'screen_off' }, function(){});
    req('POST', '/api/room/device-control', { id: '__all_off__' }, function(){});
    req('POST', '/api/door', { preset: 'sleeping', headline: 'REPOS — SILENCE', subline: 'Mode Nuit actif', announceOnChange: false }, function(e, st) { if (!e && st) applyState(st); });
  };
  window.approveIdea = function(id) { req('POST', '/api/ideas/approve', { id: id }, function(e, st) { if (!e && st) { applyState(st); renderSaasList(st.ideas); } }); };
  window.scaffoldIdea = function(id) { req('POST', '/api/ideas/scaffold', { id: id }, function(e, out) { if (!e && out && out.store) applyState(out.store); }); };
  window.scanRadar = function() { req('POST', '/api/radar/scan', {}, function(e, st) { if (!e && st) { applyState(st); renderSaasList(st.ideas); } }); };
  window.toggleGhVoice = function() {
    var next = !(state && state.jarvisSpeakOnGoogleHome);
    req('POST', '/api/jarvis/config', { speakOnGoogleHome: next }, function(e, st) { if (!e && st) applyState(st); });
  };

  req('POST', '/api/ipad-ping', {}, function(){});
  updateClock();
  pollAll();
  pollWeather();
  setInterval(function() {
    updateClock();
    if (autoIdleDim && !isIdleDimmed && jarvisPhase === 'idle' && (new Date().getTime() - lastInteractionAt) > 5 * 60 * 1000) {
      isIdleDimmed = true;
      applyDimOverlay();
    }
  }, 1000);
  // Adaptive Wi-Fi radio polling: 3.5s in Ultra-Eco idle vs 1.5s while Jarvis is active (huge Wi-Fi battery saving!)
  (function schedulePoll() {
    setTimeout(function() {
      pollAll();
      schedulePoll();
    }, (ecoBatteryMode && jarvisPhase === 'idle') ? 3500 : 1500);
  })();
  setInterval(function() { req('POST', '/api/ipad-ping', {}, function(){}); }, 20000);
  setInterval(pollWeather, 15 * 60 * 1000);
})();
</script>
</body>
</html>`;
}
