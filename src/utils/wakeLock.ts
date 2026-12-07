/**
 * Keeps an old iPad or tablet screen awake 24/7 as a wall/desk dashboard.
 * Uses the standard Screen Wake Lock API when available, with an ultra-quiet
 * looping WebAudio keep-alive fallback for older iPadOS Safari versions.
 */
class KioskKeepAwake {
  private sentinel: WakeLockSentinel | null = null;
  private audioCtx: AudioContext | null = null;
  private osc: OscillatorNode | null = null;
  private active = false;

  public async setEnabled(enable: boolean): Promise<boolean> {
    if (!enable) {
      this.active = false;
      await this.release();
      return false;
    }

    this.active = true;
    try {
      if ('wakeLock' in navigator && navigator.wakeLock) {
        this.sentinel = await navigator.wakeLock.request('screen');
        return true;
      }
    } catch {
      // Fallback for older iPad Safari below
    }

    try {
      const AudioCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!this.audioCtx) {
        this.audioCtx = new AudioCtor();
      }
      if (this.audioCtx.state === 'suspended') {
        await this.audioCtx.resume();
      }
      const gain = this.audioCtx.createGain();
      gain.gain.value = 0.00001; // Completely inaudible
      const osc = this.audioCtx.createOscillator();
      osc.frequency.value = 30;
      osc.connect(gain);
      gain.connect(this.audioCtx.destination);
      osc.start();
      this.osc = osc;
      return true;
    } catch {
      return false;
    }
  }

  public isEnabled(): boolean {
    return this.active;
  }

  private async release() {
    if (this.sentinel) {
      try {
        await this.sentinel.release();
      } catch {
        // ignore
      }
      this.sentinel = null;
    }
    if (this.osc) {
      try {
        this.osc.stop();
        this.osc.disconnect();
      } catch {
        // ignore
      }
      this.osc = null;
    }
  }
}

export const kioskWakeLock = new KioskKeepAwake();
