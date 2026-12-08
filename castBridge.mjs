import fs from 'node:fs';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import castv2Client from 'castv2-client';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';

const execFileAsync = promisify(execFile);
const { Client, DefaultMediaReceiver } = castv2Client;

export class GoogleHomeBridge {
  constructor(audioDir) {
    this.audioDir = audioDir;
    if (!fs.existsSync(audioDir)) {
      fs.mkdirSync(audioDir, { recursive: true });
    }
    this.devices = []; // [{ id, name, ip, volumePct, muted, online }]
    this.warmSessions = new Map(); // ip -> { client, player, readyAt }
    this.ttsProc = null;
    this.ttsQueue = [];
    this.ttsStdoutBuf = '';
    this.speakSeq = 0;
    this.ensureAmbientWavFiles();
    this.ensureTtsWorker();
  }

  ensureTtsWorker() {
    if (process.platform !== 'win32') return null;
    if (this.ttsProc && !this.ttsProc.killed) return this.ttsProc;
    const script = [
      '[Console]::InputEncoding = [System.Text.Encoding]::UTF8;',
      '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8;',
      'Add-Type -AssemblyName System.Speech;',
      '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer;',
      "try { $s.SelectVoiceByHints([System.Speech.Synthesis.VoiceGender]::NotSet, [System.Speech.Synthesis.VoiceAge]::NotSet, 0, [System.Globalization.CultureInfo]::GetCultureInfo('fr-FR')) } catch {};",
      '$s.Rate = 1;',
      'while (($line = [Console]::In.ReadLine()) -ne $null) {',
      '  $parts = $line -split "`t", 2;',
      '  if ($parts.Length -eq 2) {',
      '    try { $s.SetOutputToWaveFile($parts[0]); $s.Speak($parts[1]); $s.SetOutputToNull(); [Console]::Out.WriteLine("OK") } catch { [Console]::Out.WriteLine("ERR") }',
      '    [Console]::Out.Flush();',
      '  }',
      '}',
    ].join(' ');
    const proc = spawn('powershell.exe', ['-NoProfile', '-Command', script], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    this.ttsProc = proc;
    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', (chunk) => {
      this.ttsStdoutBuf += chunk;
      let idx;
      while ((idx = this.ttsStdoutBuf.indexOf('\n')) >= 0) {
        const line = this.ttsStdoutBuf.slice(0, idx).trim();
        this.ttsStdoutBuf = this.ttsStdoutBuf.slice(idx + 1);
        const job = this.ttsQueue.shift();
        if (job) {
          clearTimeout(job.timer);
          job.resolve(line === 'OK');
        }
      }
    });
    proc.on('error', () => {
      if (this.ttsProc === proc) this.ttsProc = null;
    });
    proc.on('close', () => {
      if (this.ttsProc === proc) this.ttsProc = null;
      while (this.ttsQueue.length > 0) {
        const job = this.ttsQueue.shift();
        clearTimeout(job.timer);
        job.resolve(false);
      }
    });
    return proc;
  }

  synthesizeWavFast(wavPath, cleanText) {
    return new Promise((resolve) => {
      try {
        const proc = this.ensureTtsWorker();
        if (!proc) return resolve(false);
        const timer = setTimeout(() => {
          const i = this.ttsQueue.findIndex((j) => j.timer === timer);
          if (i >= 0) this.ttsQueue.splice(i, 1);
          resolve(false);
        }, 3500);
        this.ttsQueue.push({ resolve, timer });
        const safeLine = `${wavPath}\t${cleanText.replace(/[\r\n\t]+/g, ' ')}\n`;
        proc.stdin.write(safeLine, 'utf8');
      } catch {
        resolve(false);
      }
    });
  }

  dropWarmSession(ip) {
    const existing = this.warmSessions.get(ip);
    if (existing) {
      this.warmSessions.delete(ip);
      try {
        existing.client.close();
      } catch {
        // ignore
      }
    }
  }

  getWarmPlayer(ip) {
    const existing = this.warmSessions.get(ip);
    if (existing?.player) {
      return Promise.resolve(existing.player);
    }
    return new Promise((resolve) => {
      const client = new Client();
      let settled = false;
      const finish = (player) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (!player) {
          try {
            client.close();
          } catch {
            // ignore
          }
        }
        resolve(player);
      };
      const timer = setTimeout(() => finish(null), 4500);
      client.on('error', () => {
        this.dropWarmSession(ip);
        finish(null);
      });
      client.on('close', () => {
        if (this.warmSessions.get(ip)?.client === client) {
          this.warmSessions.delete(ip);
        }
      });
      client.connect(ip, () => {
        client.launch(DefaultMediaReceiver, (err, player) => {
          if (err || !player) {
            return finish(null);
          }
          player.on('close', () => {
            if (this.warmSessions.get(ip)?.player === player) {
              this.dropWarmSession(ip);
            }
          });
          this.warmSessions.set(ip, { client, player, readyAt: Date.now() });
          finish(player);
        });
      });
    });
  }

  // Generate clean loopable studio WAV files on disk so Google Home can play Brown Noise or Soft Rain natively
  ensureAmbientWavFiles() {
    const brownPath = path.join(this.audioDir, 'brown_focus.wav');
    if (!fs.existsSync(brownPath)) {
      this.writeProceduralWav(brownPath, 'brown', 12);
    }
    const rainPath = path.join(this.audioDir, 'night_rain.wav');
    if (!fs.existsSync(rainPath)) {
      this.writeProceduralWav(rainPath, 'rain', 12);
    }
  }

  writeProceduralWav(filePath, kind, durationSec) {
    const sampleRate = 22050;
    const numSamples = sampleRate * durationSec;
    const dataSize = numSamples * 2;
    const buffer = Buffer.alloc(44 + dataSize);

    buffer.write('RIFF', 0);
    buffer.writeUInt32LE(36 + dataSize, 4);
    buffer.write('WAVE', 8);
    buffer.write('fmt ', 12);
    buffer.writeUInt32LE(16, 16);
    buffer.writeUInt16LE(1, 20); // PCM
    buffer.writeUInt16LE(1, 22); // Mono
    buffer.writeUInt32LE(sampleRate, 24);
    buffer.writeUInt32LE(sampleRate * 2, 28);
    buffer.writeUInt16LE(2, 32);
    buffer.writeUInt16LE(16, 34);
    buffer.write('data', 36);
    buffer.writeUInt32LE(dataSize, 40);

    let last = 0;
    for (let i = 0; i < numSamples; i++) {
      const white = Math.random() * 2 - 1;
      if (kind === 'brown') {
        last = (last + 0.025 * white) / 1.025;
      } else {
        last = (last + 0.12 * white) / 1.12;
      }
      // Smooth fade at edges to avoid click on loop
      let env = 1;
      if (i < 2000) env = i / 2000;
      else if (i > numSamples - 2000) env = (numSamples - i) / 2000;
      const sample = Math.max(-1, Math.min(1, last * (kind === 'brown' ? 2.6 : 1.5) * env));
      buffer.writeInt16LE(Math.round(sample * 18000), 44 + i * 2);
    }

    fs.writeFileSync(filePath, buffer);
  }

  // Discover all Google Home / Nest / Chromecast devices across candidate IPs
  async discoverCastDevices(candidateIps = []) {
    const existingIps = this.devices.map((d) => d.ip).filter(Boolean);
    const ipsToCheck = Array.from(new Set(['192.168.0.211', ...existingIps, ...candidateIps]));
    const found = [];

    await Promise.allSettled(
      ipsToCheck.map(async (ip) => {
        const res = await fetch(`http://${ip}:8008/setup/eureka_info`, {
          signal: AbortSignal.timeout(2200),
        });
        if (!res.ok) return;
        const info = await res.json();
        if (!info?.name) return;
        const status = await this.readCastStatus(ip);
        found.push({
          id: `cast-${ip}`,
          name: info.name,
          ip,
          volumePct: status ? Math.round((status.volume?.level ?? 0.5) * 100) : 60,
          muted: Boolean(status?.volume?.muted),
          online: true,
        });
      })
    );

    if (found.length > 0) {
      this.devices = found;
    }
    return this.devices;
  }

  async ensureDiscovered(knownIps = []) {
    if (this.devices.length > 0) return this.devices;
    return this.discoverCastDevices(knownIps);
  }

  readCastStatus(ip) {
    return new Promise((resolve) => {
      const client = new Client();
      let settled = false;
      const finish = (val) => {
        if (settled) return;
        settled = true;
        try {
          client.close();
        } catch {
          // ignore
        }
        resolve(val);
      };
      const timer = setTimeout(() => finish(null), 2200);
      client.on('error', () => {
        clearTimeout(timer);
        finish(null);
      });
      client.connect(ip, () => {
        client.getStatus((err, st) => {
          clearTimeout(timer);
          finish(err ? null : st);
        });
      });
    });
  }

  setVolume(ip, volumePct, muted) {
    return new Promise((resolve) => {
      const client = new Client();
      let settled = false;
      const finish = (ok) => {
        if (settled) return;
        settled = true;
        try {
          client.close();
        } catch {
          // ignore
        }
        resolve(ok);
      };
      const timer = setTimeout(() => finish(false), 2800);
      client.on('error', () => {
        clearTimeout(timer);
        finish(false);
      });
      client.connect(ip, () => {
        const payload = {};
        if (typeof volumePct === 'number') {
          payload.level = Math.max(0, Math.min(1, volumePct / 100));
        }
        if (typeof muted === 'boolean') {
          payload.muted = muted;
        }
        client.setVolume(payload, (err) => {
          clearTimeout(timer);
          if (!err) {
            this.devices = this.devices.map((d) =>
              d.ip === ip
                ? {
                    ...d,
                    volumePct: typeof volumePct === 'number' ? Math.round(volumePct) : d.volumePct,
                    muted: typeof muted === 'boolean' ? muted : d.muted,
                  }
                : d
            );
          }
          finish(!err);
        });
      });
    });
  }

  stopPlayback(ip) {
    return new Promise((resolve) => {
      const client = new Client();
      let settled = false;
      const finish = (ok) => {
        if (settled) return;
        settled = true;
        try {
          client.close();
        } catch {
          // ignore
        }
        resolve(ok);
      };
      const timer = setTimeout(() => finish(false), 2800);
      client.on('error', () => {
        clearTimeout(timer);
        finish(false);
      });
      client.connect(ip, () => {
        client.getSessions((err, sessions) => {
          if (err || !sessions?.length || !sessions[0]?.sessionId) {
            clearTimeout(timer);
            return finish(true);
          }
          client.receiver.stop(sessions[0].sessionId, () => {
            clearTimeout(timer);
            finish(true);
          });
        });
      });
    });
  }

  async castAudioUrl(ip, mediaUrl, title = 'Kortex Chambre', contentType = 'audio/wav', streamType = 'BUFFERED') {
    const media = {
      contentId: mediaUrl,
      contentType,
      streamType,
      metadata: {
        type: 0,
        metadataType: 0,
        title,
      },
    };

    const loadOnPlayer = (player) =>
      new Promise((resolve) => {
        let settled = false;
        const timer = setTimeout(() => {
          if (!settled) {
            settled = true;
            resolve(false);
          }
        }, 3500);
        try {
          player.load(media, { autoplay: true }, (loadErr) => {
            clearTimeout(timer);
            if (!settled) {
              settled = true;
              resolve(!loadErr);
            }
          });
        } catch {
          clearTimeout(timer);
          if (!settled) {
            settled = true;
            resolve(false);
          }
        }
      });

    // Try warm persistent Cast session first (~250ms instead of ~3.5s!)
    let player = await this.getWarmPlayer(ip);
    if (player) {
      const ok = await loadOnPlayer(player);
      if (ok) return true;
      this.dropWarmSession(ip);
    }

    // One clean reconnect attempt if the warm session had expired
    player = await this.getWarmPlayer(ip);
    if (!player) return false;
    const ok = await loadOnPlayer(player);
    if (!ok) this.dropWarmSession(ip);
    return ok;
  }

  async synthesizeNeuralMp3Raw(cleanText, timeoutMs = 3500) {
    try {
      const buf = await Promise.race([
        (async () => {
          const tts = new MsEdgeTTS();
          await tts.setMetadata('fr-FR-HenriNeural', OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
          const { audioStream } = tts.toStream(cleanText);
          const chunks = [];
          for await (const c of audioStream) chunks.push(c);
          return Buffer.concat(chunks);
        })(),
        new Promise((_, rej) => setTimeout(() => rej(new Error('neural_tts_timeout')), timeoutMs)),
      ]);
      return buf && buf.length > 600 ? buf : null;
    } catch {
      return null;
    }
  }

  async synthesizeNeuralMp3(mp3Path, cleanText) {
    const buf = await this.synthesizeNeuralMp3Raw(cleanText, 3500);
    if (!buf) return 0;
    fs.writeFileSync(mp3Path, buf);
    // 48kbps = 6000 bytes/sec -> exact playback duration in ms!
    return Math.round((buf.length / 6000) * 1000);
  }

  // Voix neuronale FR directe pour un endpoint HTTP (pas de buffering Cast, pas d'écriture disque)
  async synthesizeNeuralMp3Buffer(text) {
    const cleanText = String(text || '')
      .replace(/[’‘]/g, "'")
      .replace(/[«»“”]/g, ' ')
      .replace(/[`$]/g, ' ')
      .replace(/\s+/g, ' ')
      .slice(0, 500)
      .trim();
    if (!cleanText) return null;
    return this.synthesizeNeuralMp3Raw(cleanText, 6000);
  }

  // Secours uniquement (Nest injoignable) : voix neuronale fr-FR-HenriNeural jouée directement sur les haut-parleurs PC via ffplay.
  async speakOnPcSpeakersNeural(text) {
    const buf = await this.synthesizeNeuralMp3Buffer(text);
    if (!buf) return false;
    this.lastSpokenDurationMs = Math.round((buf.length / 6000) * 1000);
    const filePath = path.join(this.audioDir, `local-${Date.now()}.mp3`);
    try {
      fs.writeFileSync(filePath, buf);
      const proc = spawn('ffplay', ['-nodisp', '-autoexit', '-loglevel', 'quiet', filePath], {
        windowsHide: true,
        stdio: 'ignore',
      });
      proc.on('close', () => {
        try {
          fs.unlinkSync(filePath);
        } catch {
          // ignore
        }
      });
      proc.on('error', () => {
        try {
          fs.unlinkSync(filePath);
        } catch {
          // ignore
        }
      });
      return true;
    } catch {
      try {
        fs.unlinkSync(filePath);
      } catch {
        // ignore
      }
      return false;
    }
  }

  // Synthesize natural French neural voice (fr-FR-HenriNeural MP3) with instant local fallback -> Warm Cast!
  async speakOnGoogleHome(ip, hostLanIp, port, text) {
    const cleanText = String(text || '')
      .replace(/[’‘]/g, "'")
      .replace(/[«»“”]/g, ' ')
      .replace(/[`$]/g, ' ')
      .replace(/\s+/g, ' ')
      .slice(0, 260)
      .trim();
    if (!cleanText) return false;

    const mySeq = ++this.speakSeq;
    const baseName = `tts-${Date.now()}-${mySeq}`;

    // Keep last 3 TTS files so an in-flight Cast fetch never hits 404
    try {
      const oldFiles = fs
        .readdirSync(this.audioDir)
        .filter((f) => f.startsWith('tts-'))
        .sort();
      for (const f of oldFiles.slice(0, Math.max(0, oldFiles.length - 3))) {
        fs.unlinkSync(path.join(this.audioDir, f));
      }
    } catch {
      // ignore
    }

    // 1. Try natural neural French voice (HenriNeural MP3)
    const mp3Name = `${baseName}.mp3`;
    const mp3Path = path.join(this.audioDir, mp3Name);
    const neuralDurationMs = await this.synthesizeNeuralMp3(mp3Path, cleanText);
    if (mySeq !== this.speakSeq) return false;

    if (neuralDurationMs > 0) {
      this.lastSpokenDurationMs = neuralDurationMs;
      const mediaUrl = `http://${hostLanIp}:${port}/api/cast-audio/${mp3Name}`;
      return this.castAudioUrl(ip, mediaUrl, 'Jarvis', 'audio/mpeg');
    }

    // 2. Instant offline fallback: warm Windows TTS WAV (~50ms)
    const wavName = `${baseName}.wav`;
    const wavPath = path.join(this.audioDir, wavName);
    let ok = await this.synthesizeWavFast(wavPath, cleanText);
    if (!ok || !fs.existsSync(wavPath)) {
      const ps = `Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; try { $s.SelectVoiceByHints([System.Speech.Synthesis.VoiceGender]::NotSet, [System.Speech.Synthesis.VoiceAge]::NotSet, 0, [System.Globalization.CultureInfo]::GetCultureInfo('fr-FR')) } catch {}; $s.Rate = 1; $s.SetOutputToWaveFile('${wavPath.replace(/\\/g, '\\\\')}'); $s.Speak('${cleanText.replace(/'/g, ' ')}'); $s.Dispose()`;
      await execFileAsync('powershell.exe', ['-NoProfile', '-Command', ps], { timeout: 4500 });
    }
    if (mySeq !== this.speakSeq) return false;

    try {
      const sz = fs.statSync(wavPath).size;
      this.lastSpokenDurationMs = Math.round((sz / 44100) * 1000);
    } catch {
      this.lastSpokenDurationMs = 3000;
    }

    const mediaUrl = `http://${hostLanIp}:${port}/api/cast-audio/${wavName}`;
    return this.castAudioUrl(ip, mediaUrl, 'Jarvis', 'audio/wav');
  }
}
