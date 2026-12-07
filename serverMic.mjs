import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { GoogleGenAI } from '@google/genai';

const execFileAsync = promisify(execFile);

function encodePcm16ToWav(pcmBuffer, sampleRate = 16000, channels = 1) {
  const dataSize = pcmBuffer.length;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + dataSize, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * channels * 2, 28);
  header.writeUInt16LE(channels * 2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(dataSize, 40);
  return Buffer.concat([header, pcmBuffer]);
}

export class ServerRoomMicEngine {
  constructor({ getApiKey, onPhaseChange, onCommandDetected, onAudioCaptured, onLog }) {
    this.getApiKey = getApiKey;
    this.onPhaseChange = onPhaseChange;
    this.onCommandDetected = onCommandDetected;
    this.onAudioCaptured = onAudioCaptured;
    this.onLog = onLog;

    this.ffmpegPath = 'ffmpeg';
    this.deviceName = null;
    this.proc = null;
    this.running = false;
    this.mutedUntil = 0;
    this.armedUntil = 0; // Active window where no "Jarvis" wake-word is required
    this.micLevelPct = 0;
    this.lastHeardText = '';
    this.transcribing = false;

    // VAD state (16kHz 16-bit mono = 32000 bytes/sec, boosted +14dB voice band)
    this.noiseFloor = 950;
    this.preRollChunks = [];
    this.speechChunks = [];
    this.inSpeech = false;
    this.speechStartAt = 0;
    this.lastVoiceAt = 0;
  }

  getStatus() {
    return {
      running: this.running,
      deviceName: this.deviceName,
      micLevelPct: this.micLevelPct,
      armed: Date.now() < this.armedUntil,
      transcribing: this.transcribing,
      lastHeardText: this.lastHeardText,
    };
  }

  muteForMs(ms) {
    this.mutedUntil = Math.max(this.mutedUntil, Date.now() + ms);
    this.inSpeech = false;
    this.speechChunks = [];
  }

  armFollowUpAfter(muteMs, windowMs = 9500) {
    this.muteForMs(muteMs);
    this.armedUntil = Date.now() + muteMs + windowMs;
  }

  async detectMicrophone() {
    try {
      const { stdout: whereOut } = await execFileAsync('where.exe', ['ffmpeg'], { timeout: 3000 }).catch(() => ({ stdout: '' }));
      const foundBin = whereOut.split(/\r?\n/).map((l) => l.trim()).find(Boolean);
      if (foundBin) this.ffmpegPath = foundBin;
    } catch {
      // use PATH ffmpeg
    }

    try {
      const out = await new Promise((resolve) => {
        execFile(
          this.ffmpegPath,
          ['-hide_banner', '-list_devices', 'true', '-f', 'dshow', '-i', 'dummy'],
          { timeout: 4000 },
          (_err, stdout, stderr) => resolve(`${stdout || ''}\n${stderr || ''}`)
        );
      });
      const matches = [...out.matchAll(/"([^"]+)"\s*\(audio\)/g)].map((m) => m[1]);
      if (matches.length > 0) {
        this.deviceName = matches[0];
        return this.deviceName;
      }
    } catch {
      // ignore
    }
    this.deviceName = null;
    return null;
  }

  async start() {
    if (this.running && this.proc) return this.getStatus();
    if (!this.deviceName) {
      await this.detectMicrophone();
    }
    if (!this.deviceName) {
      this.onLog?.('system', 'Aucun microphone DirectShow Windows détecté pour Jarvis.');
      return this.getStatus();
    }

    this.running = true;
    this.spawnFfmpegStream();
    this.onLog?.('room', `Micro chambre Jarvis activé en continu : ${this.deviceName}`);
    return this.getStatus();
  }

  stop() {
    this.running = false;
    this.armedUntil = 0;
    this.inSpeech = false;
    this.speechChunks = [];
    this.micLevelPct = 0;
    if (this.proc) {
      try {
        this.proc.kill('SIGKILL');
      } catch {
        // ignore
      }
      this.proc = null;
    }
    this.onPhaseChange?.({ phase: 'idle', transcript: '' });
    return this.getStatus();
  }

  async armOneShot(durationMs = 10000) {
    if (!this.running) {
      await this.start();
    }
    this.mutedUntil = 0;
    this.armedUntil = Date.now() + durationMs;
    this.onPhaseChange?.({ phase: 'listening', transcript: 'Parle maintenant, je t’écoute...' });
    return this.getStatus();
  }

  spawnFfmpegStream() {
    if (!this.running || !this.deviceName) return;
    if (this.proc) {
      try {
        this.proc.kill('SIGKILL');
      } catch {
        // ignore
      }
    }

    const args = [
      '-hide_banner',
      '-loglevel',
      'error',
      '-f',
      'dshow',
      '-audio_buffer_size',
      '60',
      '-i',
      `audio=${this.deviceName}`,
      '-af',
      'highpass=f=100,lowpass=f=4500,volume=14dB,alimiter=limit=0.92',
      '-ar',
      '16000',
      '-ac',
      '1',
      '-f',
      's16le',
      'pipe:1',
    ];

    const proc = spawn(this.ffmpegPath, args, { windowsHide: true });
    this.proc = proc;

    let pending = Buffer.alloc(0);
    const FRAME_BYTES = 3200; // 100ms at 16kHz 16-bit mono

    proc.stdout.on('data', (chunk) => {
      pending = Buffer.concat([pending, chunk]);
      while (pending.length >= FRAME_BYTES) {
        const frame = pending.subarray(0, FRAME_BYTES);
        pending = pending.subarray(FRAME_BYTES);
        this.processAudioFrame(frame);
      }
    });

    proc.on('close', () => {
      if (this.proc === proc) this.proc = null;
      if (this.running) {
        setTimeout(() => {
          if (this.running && !this.proc) this.spawnFfmpegStream();
        }, 2500);
      }
    });
  }

  processAudioFrame(frame) {
    const now = Date.now();
    if (now < this.mutedUntil || this.transcribing) {
      this.micLevelPct = 0;
      return;
    }

    // Compute RMS & peak of this 100ms PCM frame
    let sumSq = 0;
    const samples = frame.length / 2;
    for (let i = 0; i < frame.length; i += 2) {
      const s = frame.readInt16LE(i);
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / Math.max(1, samples));
    this.micLevelPct = Math.min(100, Math.round((rms / 9000) * 100));

    // Adaptive ambient noise floor when not speaking (voice-band boosted +14dB)
    if (!this.inSpeech) {
      this.noiseFloor = this.noiseFloor * 0.93 + Math.min(rms, 2600) * 0.07;
      this.preRollChunks.push(Buffer.from(frame));
      if (this.preRollChunks.length > 5) this.preRollChunks.shift(); // 500ms pre-roll
    }

    const triggerThreshold = Math.max(1900, this.noiseFloor * 2.2);
    const keepThreshold = Math.max(1250, this.noiseFloor * 1.45);

    if (!this.inSpeech) {
      if (rms > triggerThreshold) {
        this.inSpeech = true;
        this.speechStartAt = now;
        this.lastVoiceAt = now;
        this.speechChunks = [...this.preRollChunks, Buffer.from(frame)];
        if (now < this.armedUntil) {
          this.onPhaseChange?.({ phase: 'listening', transcript: 'Voix détectée...' });
        }
      }
      return;
    }

    // Currently recording an utterance
    this.speechChunks.push(Buffer.from(frame));
    if (rms > keepThreshold) {
      this.lastVoiceAt = now;
    }

    const utteranceMs = now - this.speechStartAt;
    const silenceMs = now - this.lastVoiceAt;

    if (silenceMs >= 450 || utteranceMs >= 5000) {
      const captured = Buffer.concat(this.speechChunks);
      this.inSpeech = false;
      this.speechChunks = [];
      this.preRollChunks = [];

      // Ignore tiny clicks/coughs under 0.35s
      if (utteranceMs >= 350 && captured.length > 11000) {
        void this.handleCapturedUtterance(captured);
      }
    }
  }

  async handleCapturedUtterance(pcmBuffer) {
    const apiKey = this.getApiKey?.();
    if (!apiKey) return;

    this.transcribing = true;
    const wasArmed = Date.now() < this.armedUntil;
    try {
      const wav = encodePcm16ToWav(pcmBuffer, 16000, 1);
      // SINGLE-PASS DIRECT MULTIMODAL BRAIN (cuts latency in HALF: ~1.3s instead of 6-12s!)
      if (this.onAudioCaptured) {
        const res = await this.onAudioCaptured(wav.toString('base64'), wasArmed);
        if (res && !res.ignored) {
          this.lastHeardText = res.reply ? `Réponse : ${res.reply.slice(0, 70)}` : 'Commande vocale';
        } else if (wasArmed && Date.now() >= this.armedUntil) {
          this.onPhaseChange?.({ phase: 'idle' });
        }
        return;
      }

      const client = new GoogleGenAI({ apiKey, httpOptions: { apiVersion: 'v1beta' } });
      const transcribeOnce = (model) =>
        Promise.race([
          client.interactions.create({
            model,
            input: [
              {
                type: 'text',
                text: 'Transcris exactement la parole humaine en français. Si ce n’est que du bruit ou du silence, réponds exactement: VIDE',
              },
              { type: 'audio', data: wav.toString('base64'), mime_type: 'audio/wav' },
            ],
            store: false,
          }),
          new Promise((_, reject) => setTimeout(() => reject(new Error('timeout STT')), 4500)),
        ]);
      let res;
      try {
        // gemini-3.5-flash-lite is ~850ms and avoids gemini-3.5-transcribe's 25/day Free Tier 429!
        res = await transcribeOnce('gemini-3.5-flash-lite');
      } catch {
        res = await transcribeOnce('gemini-3.1-flash-lite');
      }

      const rawTranscript = (res.output_text || '').trim().replace(/^["«]|["»]$/g, '');
      if (
        !rawTranscript ||
        /^vide\.?$/i.test(rawTranscript) ||
        /si aucune parole|si ce n.?est que du bruit/i.test(rawTranscript) ||
        rawTranscript.length < 2
      ) {
        if (wasArmed && Date.now() >= this.armedUntil) {
          this.onPhaseChange?.({ phase: 'idle' });
        }
        return;
      }

      this.lastHeardText = rawTranscript;
      const hasWake = /\b(ok\s*google|okay\s*google|hey\s*google|dis\s*google|google|jarvis|jarvi|jarvice|gervis|jarvisse|charvis|darvis|kortex|cortex)\b/i.test(rawTranscript);

      if (!wasArmed && !hasWake) {
        // Background room speech without wake word -> ignore silently
        return;
      }

      // Immediately show what was heard on BOTH PC and the iPad Iron Man sphere!
      this.onPhaseChange?.({ phase: 'thinking', transcript: rawTranscript, reply: `Entendu : « ${rawTranscript} »` });

      let cleanedCommand = rawTranscript;
      // Strip repeated wake words like "OK Google, Jarvis." cleanly
      for (let i = 0; i < 3; i++) {
        const next = cleanedCommand
          .replace(/^.*?\b(dis\s+|hey\s+|ok\s+|okay\s+|salut\s+)?(google|jarvis|jarvi|jarvice|gervis|jarvisse|charvis|darvis|kortex|cortex)\b\s*[,:!?.-]?\s*/i, '')
          .trim();
        if (next === cleanedCommand) break;
        cleanedCommand = next;
      }
      cleanedCommand = cleanedCommand.replace(/^[,:!?.\s-]+$/, '').trim();

      if (hasWake && !cleanedCommand) {
        // User just said "OK Google" or "Jarvis" -> open 12s armed window and reply!
        this.armedUntil = Date.now() + 12000;
        this.muteForMs(2200);
        await this.onCommandDetected?.('OK Google', true);
        return;
      }

      this.armedUntil = 0;
      this.muteForMs(3200); // Tight anti-echo mute window
      await this.onCommandDetected?.(cleanedCommand || rawTranscript, false);
    } catch (err) {
      this.onLog?.('system', `Transcription audio micro : ${String(err?.message || '').slice(0, 90)}`);
    } finally {
      this.transcribing = false;
    }
  }
}
