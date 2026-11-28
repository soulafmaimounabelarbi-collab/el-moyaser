const path = require('path');
const fs = require('fs');
const { execSync } = require('child_process');
const QRCode = require('qrcode');

let Client, LocalAuth;
try {
  const wwebjs = require('whatsapp-web.js');
  Client = wwebjs.Client;
  LocalAuth = wwebjs.LocalAuth;
} catch (e) {
  // loaded dynamically when initialize() is called
}

/**
 * Returns the folder where Electron keeps per-user writable data.
 * Using userData avoids writing inside app.asar, which is read-only
 * in packaged builds. Falls back to APPDATA when Electron is unavailable.
 */
function getUserDataDir() {
  try {
    const { app } = require('electron');
    if (app && typeof app.getPath === 'function') {
      return app.getPath('userData');
    }
  } catch (_) {
    // not running inside Electron
  }
  return process.env.APPDATA
    ? path.join(process.env.APPDATA, 'el-moyaser')
    : path.join(__dirname, '..', '..');
}

/**
 * Finds an installed Chrome or Edge so the packaged app does not depend
 * on Puppeteer's downloaded browser, which is not bundled with the build.
 */
function findInstalledBrowser() {
  if (process.platform !== 'win32') return undefined;

  const candidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ];

  const found = candidates.find(p => p && fs.existsSync(p));
  if (found) {
    console.log(`[WhatsApp] Using system browser: ${found}`);
  } else {
    console.warn('[WhatsApp] No system Chrome/Edge found, falling back to bundled Chromium.');
  }
  return found;
}

class WhatsAppService {
  constructor() {
    this.client = null;
    this.status = 'disconnected';
    this.qrDataUrl = null;
    this.connectedInfo = null;
    this.lastError = null;
    this._initializing = false;
    this._retryTimer = null;

    // Release the browser when the app exits
    const cleanup = () => this._forceDestroy();
    process.on('exit', cleanup);
    process.on('SIGINT', cleanup);
    process.on('SIGTERM', cleanup);
  }

  // ─── Helpers ────────────────────────────────────────────────────────────────

  _authPath() {
    const authDir = path.join(getUserDataDir(), 'wwebjs_auth');
    if (!fs.existsSync(authDir)) {
      fs.mkdirSync(authDir, { recursive: true });
    }
    return authDir;
  }

  _cachePath() {
    const cacheDir = path.join(getUserDataDir(), 'wwebjs_cache');
    if (!fs.existsSync(cacheDir)) {
      fs.mkdirSync(cacheDir, { recursive: true });
    }
    return cacheDir;
  }

  /**
   * Terminates Chrome/Edge processes started for this app's WhatsApp session (Windows only).
   * The script is passed as base64 UTF-16LE to avoid quoting problems on the command line.
   */
  _killOrphanPuppeteerProcesses() {
    if (process.platform !== 'win32') return;
    try {
      const authPath = this._authPath().replace(/'/g, "''");

      const psScript = `
        Get-CimInstance Win32_Process -Filter "Name = 'chrome.exe' OR Name = 'msedge.exe'" |
        Where-Object {
          $_.CommandLine -like '*${authPath}*'
        } |
        ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
      `;

      const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
      execSync(`powershell -NoProfile -NonInteractive -EncodedCommand ${encoded}`, {
        stdio: 'ignore',
        timeout: 5000,
      });
    } catch (_) {
      // Best-effort only
    }
  }

  /**
   * Deletes Chromium lock files left behind by a crashed browser session.
   */
  _removeSingletonLocks() {
    try {
      this._killOrphanPuppeteerProcesses();

      const authPath = this._authPath();
      if (!fs.existsSync(authPath)) return;

      const sessionDirs = fs.readdirSync(authPath).filter(d => d.startsWith('session'));

      const lockFiles = [
        'SingletonLock',
        'SingletonCookie',
        'SingletonSocket',
        'lockfile',
        'DevToolsActivePort',
        'parent_profile',
      ];

      for (const sessionDir of sessionDirs) {
        const profileDir = path.join(authPath, sessionDir);
        const candidates = [path.join(profileDir, 'Default'), profileDir];

        for (const dir of candidates) {
          if (!fs.existsSync(dir)) continue;
          for (const lockFile of lockFiles) {
            const fullPath = path.join(dir, lockFile);
            if (fs.existsSync(fullPath)) {
              try {
                fs.unlinkSync(fullPath);
                console.log('[WhatsApp] Removed stale lock:', fullPath);
              } catch (_) { }
            }
          }
        }
      }
    } catch (e) {
      if (e.code !== 'ENOENT') {
        console.warn('[WhatsApp] Could not remove singleton locks:', e.message);
      }
    }
  }

  /** Forcefully destroys the Puppeteer browser process tree. */
  _forceDestroy() {
    if (this._retryTimer) {
      clearTimeout(this._retryTimer);
      this._retryTimer = null;
    }

    try {
      if (this.client && this.client.pupBrowser) {
        const proc = this.client.pupBrowser.process();
        if (proc && proc.pid) {
          if (process.platform === 'win32') {
            try { execSync(`taskkill /F /T /PID ${proc.pid}`, { stdio: 'ignore' }); } catch (_) { }
          } else {
            try { proc.kill('SIGKILL'); } catch (_) { }
          }
        }
      }
    } catch (_) { }
    this.client = null;
  }

  // ─── Public API ─────────────────────────────────────────────────────────────

  async initialize() {
    if (this.status === 'ready' && this.client) {
      return { status: 'ready', info: this.connectedInfo };
    }

    if (this._initializing) {
      return { status: this.status, qr: this.qrDataUrl };
    }

    if (!Client || !LocalAuth) {
      try {
        const wwebjs = require('whatsapp-web.js');
        Client = wwebjs.Client;
        LocalAuth = wwebjs.LocalAuth;
      } catch (e) {
        this.lastError = 'حزمة whatsapp-web.js غير مثبتة.';
        return { status: 'error', error: this.lastError };
      }
    }

    if (this._retryTimer) {
      clearTimeout(this._retryTimer);
      this._retryTimer = null;
    }

    if (this.client) {
      this._forceDestroy();
    }

    this._removeSingletonLocks();

    try {
      this._initializing = true;
      this.status = 'initializing';
      this.qrDataUrl = null;
      this.lastError = null;

      const authPath = this._authPath();
      const cachePath = this._cachePath();
      const executablePath = findInstalledBrowser();

      const puppeteerOptions = {
        headless: true,
        handleSIGINT: false,
        handleSIGTERM: false,
        handleSIGHUP: false,
        args: [
          '--no-sandbox',
          '--disable-setuid-sandbox',
          '--disable-dev-shm-usage',
          '--disable-accelerated-2d-canvas',
          '--no-first-run',
          '--no-zygote',
          '--disable-gpu',
          '--disable-extensions',
        ],
      };
      if (executablePath) {
        puppeteerOptions.executablePath = executablePath;
      }

      this.client = new Client({
        authStrategy: new LocalAuth({ dataPath: authPath }),
        webVersionCache: { type: 'local', path: cachePath },
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
        puppeteer: puppeteerOptions,
      });

      this.client.on('qr', async (qr) => {
        try {
          this._initializing = false;
          this.status = 'qr_ready';
          this.qrDataUrl = await QRCode.toDataURL(qr, { margin: 2, scale: 6 });
          console.log('[WhatsApp] QR code generated — scan with your phone');
        } catch (e) {
          console.error('[WhatsApp] QR render error:', e);
        }
      });

      this.client.on('authenticated', () => {
        this.status = 'authenticated';
        console.log('[WhatsApp] Authenticated');
      });

      this.client.on('loading_screen', (percent, message) => {
        console.log(`[WhatsApp] Loading screen: ${percent}% - ${message}`);
      });

      this.client.on('ready', () => {
        this._initializing = false;
        this.status = 'ready';
        this.qrDataUrl = null;
        this.connectedInfo = {
          name: this.client.info?.pushname || 'متصل',
          phone: this.client.info?.wid?.user || '',
        };
        console.log('[WhatsApp] Client is ready! Connected as:', this.connectedInfo);
      });

      this.client.on('auth_failure', (msg) => {
        this._initializing = false;
        this.status = 'auth_failure';
        this.lastError = msg;
        console.error('[WhatsApp] Auth failure:', msg);
        this._forceDestroy();
      });

      this.client.on('disconnected', (reason) => {
        this._initializing = false;
        this.status = 'disconnected';
        this.qrDataUrl = null;
        this.connectedInfo = null;
        console.log('[WhatsApp] Disconnected:', reason);
        this._forceDestroy();
      });

      // Initialize in the background; errors are reported through lastError
      this.client.initialize().catch(err => {
        this._initializing = false;
        this.status = 'disconnected';
        this.lastError = err.message;
        console.error('[WhatsApp] Init error:', err.message);

        if (
          err.message &&
          err.message.toLowerCase().includes('already running') &&
          !this._retryTimer
        ) {
          console.log('[WhatsApp] Detected stale lock — removing and retrying in 3 s...');
          this._removeSingletonLocks();
          this._retryTimer = setTimeout(() => {
            this._retryTimer = null;
            if (this.status !== 'ready' && !this._initializing) {
              this.initialize();
            }
          }, 3000);
        }
      });

      return { status: this.status, qr: this.qrDataUrl };

    } catch (err) {
      this._initializing = false;
      this.status = 'disconnected';
      this.lastError = err.message;
      return { status: 'error', error: err.message };
    }
  }

  async getStatus() {
    return {
      status: this.status,
      qr: this.qrDataUrl,
      info: this.connectedInfo,
      error: this.lastError,
    };
  }

  /**
   * Normalizes a phone number to international format without '+'.
   * Algerian numbers are converted to the 213 country code.
   */
  normalizePhoneNumber(phone) {
    if (!phone) return '';
    let clean = phone.toString().replace(/[^\d+]/g, '').trim();
    if (clean.startsWith('+')) clean = clean.substring(1);
    if (clean.startsWith('00')) clean = clean.substring(2);

    // Already international, e.g. 213555123456
    if (clean.startsWith('213') && clean.length === 12) {
      return clean;
    }

    // Local mobile with leading 0, e.g. 0555123456
    if (clean.startsWith('0') && clean.length === 10) {
      return '213' + clean.substring(1);
    }

    // Mobile without leading 0, 9 digits starting with 5, 6 or 7
    if (clean.length === 9 && ['5', '6', '7'].includes(clean[0])) {
      return '213' + clean;
    }

    // Any other number with a local trunk prefix
    if (clean.startsWith('0')) {
      return '213' + clean.substring(1);
    }

    return clean;
  }

  async sendMessage({ phone, message }) {
    if (this.status !== 'ready' || !this.client) {
      throw new Error('خدمة WhatsApp غير متصلة. يرجى ربط الحساب أولاً من صفحة الإعدادات.');
    }

    if (!phone) throw new Error('رقم الهاتف مطلوب');
    if (!message) throw new Error('نص الرسالة مطلوب');

    const cleanPhone = this.normalizePhoneNumber(phone);
    if (!cleanPhone) throw new Error('رقم الهاتف غير صالح');

    let targetChatId = `${cleanPhone}@c.us`;

    try {
      if (typeof this.client.getNumberId === 'function') {
        const idObj = await this.client.getNumberId(cleanPhone);
        if (idObj && idObj._serialized) {
          targetChatId = idObj._serialized;
        } else {
          throw new Error('هذا الرقم غير مسجل في واتساب');
        }
      }
    } catch (err) {
      if (err.message && err.message.includes('غير مسجل')) {
        throw err;
      }
      console.warn('[WhatsApp] getNumberId lookup failed, proceeding with guessed ID:', err.message);
    }

    try {
      const response = await this.client.sendMessage(targetChatId, message);
      return {
        success: true,
        messageId: (response && response.id) ? (response.id._serialized || null) : null,
        phone: cleanPhone,
      };
    } catch (err) {
      console.error('[WhatsApp] Send error:', err.message);
      throw new Error('فشل إرسال رسالة WhatsApp: ' + err.message);
    }
  }

  async logout() {
    try {
      if (this._retryTimer) {
        clearTimeout(this._retryTimer);
        this._retryTimer = null;
      }

      if (this.client) {
        await this.client.logout().catch(() => { });
        this._forceDestroy();
      }
      this._removeSingletonLocks();
      this.status = 'disconnected';
      this.qrDataUrl = null;
      this.connectedInfo = null;
      this._initializing = false;
      return { success: true };
    } catch (err) {
      console.error('[WhatsApp] Logout error:', err);
      return { success: false, error: err.message };
    }
  }
}

const whatsappService = new WhatsAppService();
module.exports = whatsappService;