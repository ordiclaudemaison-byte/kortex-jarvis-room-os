import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export class AndroidAdbBridge {
  constructor(projectDir) {
    this.projectDir = projectDir;
    this.localAdb = path.join(projectDir, 'tools', 'platform-tools', 'adb.exe');
    this.devices = []; // [{ serial, state, model, androidVersion, batteryPct, charging, brightnessPct, screenOn, ip }]
  }

  getAdbBinary() {
    if (fs.existsSync(this.localAdb)) return this.localAdb;
    return 'adb';
  }

  isInstalled() {
    return fs.existsSync(this.localAdb);
  }

  async runAdb(args, timeout = 5000) {
    const bin = this.getAdbBinary();
    const { stdout } = await execFileAsync(bin, args, { timeout });
    return (stdout || '').trim();
  }

  async refreshDevices() {
    if (!this.isInstalled()) {
      this.devices = [];
      return this.devices;
    }
    try {
      const out = await this.runAdb(['devices', '-l'], 4000);
      const rawLines = out.split(/\r?\n/).map((l) => l.trim());
      const headerIdx = rawLines.findIndex((l) => l.startsWith('List of devices'));
      const lines = (headerIdx >= 0 ? rawLines.slice(headerIdx + 1) : rawLines).filter(
        (l) => l && !l.startsWith('*')
      );
      const parsed = [];

      for (const line of lines) {
        const parts = line.split(/\s+/);
        const serial = parts[0];
        const state = parts[1];
        if (!serial || !state) continue;

        const modelMatch = line.match(/model:([^\s]+)/);
        let model = modelMatch ? modelMatch[1].replace(/_/g, ' ') : 'Android Samsung';
        let androidVersion = '';
        let batteryPct = null;
        let charging = false;
        let brightnessPct = null;
        let screenOn = true;
        let ip = serial.includes(':') ? serial.split(':')[0] : null;

        if (state === 'device') {
          try {
            const infoCmd =
              'echo MODEL=$(getprop ro.product.model); echo VER=$(getprop ro.build.version.release); echo BRI=$(settings get system screen_brightness); dumpsys battery | grep -E "level:|AC powered:|USB powered:"; ip -f inet addr show wlan0 2>/dev/null | grep -oE "inet [0-9.]+" | head -n 1';
            const raw = await this.runAdb(['-s', serial, 'shell', infoCmd], 4000);
            const mModel = raw.match(/MODEL=(.+)/);
            if (mModel?.[1]?.trim()) model = mModel[1].trim();
            const mVer = raw.match(/VER=(.+)/);
            if (mVer?.[1]?.trim()) androidVersion = mVer[1].trim();
            const mBri = raw.match(/BRI=(\d+)/);
            if (mBri) brightnessPct = Math.round((Number(mBri[1]) / 255) * 100);
            const mBat = raw.match(/level:\s*(\d+)/);
            if (mBat) batteryPct = Number(mBat[1]);
            charging = /AC powered:\s*true|USB powered:\s*true/i.test(raw);
            const mIp = raw.match(/inet\s+([0-9.]+)/);
            if (mIp?.[1]) ip = mIp[1];
          } catch {
            // partial telemetry ok
          }
        }

        parsed.push({
          serial,
          state, // 'device' | 'unauthorized' | 'offline'
          model,
          androidVersion,
          batteryPct,
          charging,
          brightnessPct,
          screenOn,
          ip,
        });
      }

      this.devices = parsed;
      return this.devices;
    } catch {
      this.devices = [];
      return this.devices;
    }
  }

  async optimizeForKortexKiosk(serial, kortexUrl) {
    if (!serial) return { ok: false, message: 'Aucun appareil Android connecté.' };
    try {
      // 1. Ultra-snappy animations (0.5x) + Stay Awake while charging + DND Priority + Disable auto-brightness conflict
      const setupScript = [
        'settings put global window_animation_scale 0.5',
        'settings put global transition_animation_scale 0.5',
        'settings put global animator_duration_scale 0.5',
        'settings put global stay_on_while_plugged_in 3',
        'settings put system screen_off_timeout 1800000',
        'settings put global zen_mode 1',
        'input keyevent KEYCODE_WAKEUP',
        `am start -a android.intent.action.VIEW -d "${kortexUrl}"`,
      ].join(' && ');
      await this.runAdb(['-s', serial, 'shell', setupScript], 7000);

      // 2. Enable wireless ADB (tcpip 5555) so Kortex keeps controlling it after USB unplug!
      let wifiConnected = null;
      const dev = this.devices.find((d) => d.serial === serial);
      if (dev?.ip && !serial.includes(':')) {
        try {
          await this.runAdb(['-s', serial, 'tcpip', '5555'], 4000);
          await new Promise((r) => setTimeout(r, 1200));
          await this.runAdb(['connect', `${dev.ip}:5555`], 4000);
          wifiConnected = `${dev.ip}:5555`;
        } catch {
          // USB stays active even if Wi-Fi ADB fails
        }
      }

      await this.refreshDevices();
      return {
        ok: true,
        wifiConnected,
        message: `Samsung optimisé (animations 0.5x, anti-veille, Ne Pas Déranger, Kortex lancé${wifiConnected ? `, pont Wi-Fi ${wifiConnected} actif` : ''}).`,
      };
    } catch (err) {
      return { ok: false, message: `Erreur ADB : ${err?.message || 'vérifie l’autorisation sur le téléphone'}` };
    }
  }

  async controlDevice(serial, { action, brightnessPct, url }) {
    const target = serial || this.devices.find((d) => d.state === 'device')?.serial;
    if (!target) return { ok: false, message: 'Aucun téléphone Samsung connecté.' };
    try {
      if (action === 'brightness' && typeof brightnessPct === 'number') {
        const val = Math.max(10, Math.min(255, Math.round((brightnessPct / 100) * 255)));
        await this.runAdb(['-s', target, 'shell', `settings put system screen_brightness_mode 0 && settings put system screen_brightness ${val}`], 4000);
      } else if (action === 'wake') {
        await this.runAdb(['-s', target, 'shell', 'input keyevent KEYCODE_WAKEUP'], 4000);
      } else if (action === 'sleep') {
        await this.runAdb(['-s', target, 'shell', 'input keyevent KEYCODE_SLEEP'], 4000);
      } else if (action === 'open_url' && url) {
        await this.runAdb(['-s', target, 'shell', `input keyevent KEYCODE_WAKEUP && am start -a android.intent.action.VIEW -d "${url}"`], 4500);
      } else if (action === 'dnd_on') {
        await this.runAdb(['-s', target, 'shell', 'settings put global zen_mode 1'], 4000);
      } else if (action === 'dnd_off') {
        await this.runAdb(['-s', target, 'shell', 'settings put global zen_mode 0'], 4000);
      }
      await this.refreshDevices();
      return { ok: true, message: `Commande Samsung (${action}) exécutée.` };
    } catch (err) {
      return { ok: false, message: `Erreur Samsung ADB : ${err?.message || 'appareil occupé'}` };
    }
  }
}
