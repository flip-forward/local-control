const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
if (process.env.NODE_ENV !== 'production') {
  // useFsEvents: false — chokidar's native macOS fsevents watcher deadlocks in
  // Node's environment teardown (fse_instance_destroy), so with it the process
  // hangs after 'quit' and has to be force-quit. fs.watch shuts down cleanly.
  try { require('electron-reload')(__dirname, { useFsEvents: false }); } catch (_) {}
}
const path = require('path');
const http = require('http');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');
const { parseManifest, listReleases, parseSemver } = require('./firmware-releases');
const { isTimezone, posixTimezone } = require('./timezone');
const { effectsForced, effectsShown, supportsEffects, isContentCommand } = require('./effects');
const QRCode = require('qrcode');
const { Bonjour } = require('bonjour-service');

let mainWindow;
let bonjour;
let discoveryTimer = null;
const displays = new Map();

let firmwareServer = null;
let currentFirmwarePath = null;
let currentFirmwareMd5 = null;

// ── Log store ─────────────────────────────────────────────────

const MAX_LOG_ENTRIES = 500;
const logEntries = [];
let logIdCounter = 0;

function addLogEntry(entry) {
  entry.id = ++logIdCounter;
  entry.ts = Date.now();
  logEntries.push(entry);
  if (logEntries.length > MAX_LOG_ENTRIES) logEntries.shift();
  mainWindow?.webContents.send('log:entry', entry);
}

// ── Window ────────────────────────────────────────────────────

function createWindow() {
  const iconPath = path.join(__dirname, '..', 'build', 'icon.png');

  mainWindow = new BrowserWindow({
    width: 1100,
    height: 680,
    titleBarStyle: 'hiddenInset',
    icon: iconPath,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
    title: 'flip forward',
  });

  if (process.platform === 'darwin' && !app.isPackaged) app.dock.setIcon(iconPath);

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// ── mDNS discovery ────────────────────────────────────────────

// TXT fields are optional; old firmware advertises none.
function buildDisplay(service, extra = {}) {
  const txt = service.txt ?? {};
  const pick = (key) => (txt[key] != null && txt[key] !== '' ? String(txt[key]) : undefined);
  const txtName = pick('name');
  const txtId = pick('id');
  const txtFw = pick('fw');
  const txtDisc = pick('disc');
  const txtVer = pick('ver');
  const txtFlavor = pick('flavor');
  const txtSetup = pick('setup');
  return {
    id: `${service.name}@${service.host}`,
    name: txtName ?? service.name,
    host: service.host,
    port: service.port,
    addresses: service.addresses,
    ...(txtId && { deviceId: txtId }),
    ...(txtFw && { fw: txtFw }),
    ...(txtVer && { ver: txtVer }),
    ...(txtFlavor && { flavor: txtFlavor }),
    ...(txtDisc && { disc: txtDisc }),
    ...(txtSetup && { setup: true }),
    ...extra,
  };
}

// bonjour-service queries only once, when a browser starts. On first launch
// macOS drops that query while its local network prompt is open, and there is
// no event for the user's answer, so keep asking: with a fresh socket until
// anything on the network answers, then just by repeating the query.
const DISCOVERY_RETRY_MS = 5000;
const DISCOVERY_REFRESH_MS = 15000;

function startDiscovery() {
  bonjour = new Bonjour();
  let answered = false;

  const browser = bonjour.find({ type: 'splitflap' }, (service) => {
    answered = true;
    const display = buildDisplay(service);
    // A setup-mode entry found via _http._tcp for the same host is superseded.
    for (const [key, d] of displays) {
      if (d.setup && d.host === service.host && key !== display.id) {
        displays.delete(key);
        mainWindow?.webContents.send('display:lost', key);
      }
    }
    displays.set(display.id, display);
    mainWindow?.webContents.send('display:found', display);
  });

  browser.on('down', (service) => {
    const id = `${service.name}@${service.host}`;
    displays.delete(id);
    mainWindow?.webContents.send('display:lost', id);
  });

  // AP / setup-mode displays advertise a plain _http._tcp service named splitflap*.
  const httpBrowser = bonjour.find({ type: 'http' }, (service) => {
    answered = true;
    const isSplitflap = /^splitflap/i.test(service.name ?? '') || /^splitflap/i.test(service.host ?? '');
    if (!isSplitflap) return;
    if ([...displays.values()].some((d) => d.host === service.host)) return;
    const display = buildDisplay(service, { setup: true });
    displays.set(display.id, display);
    mainWindow?.webContents.send('display:found', display);
  });

  httpBrowser.on('down', (service) => {
    const id = `${service.name}@${service.host}`;
    if (!displays.get(id)?.setup) return;
    displays.delete(id);
    mainWindow?.webContents.send('display:lost', id);
  });

  const tick = () => {
    if (!answered) {
      bonjour.destroy();
      startDiscovery();
      return;
    }
    browser.update();
    httpBrowser.update();
    discoveryTimer = setTimeout(tick, DISCOVERY_REFRESH_MS);
  };
  discoveryTimer = setTimeout(tick, DISCOVERY_RETRY_MS);
}

// ── Shared HTTP helper ────────────────────────────────────────

async function postCommand(display, commandStr) {
  const ip = display.addresses?.[0] ?? display.host;
  const url = `http://${ip}/command`;
  const body = new URLSearchParams({ command: commandStr });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Connection': 'close' },
      body: body.toString(),
      signal: controller.signal,
    });
    if (!res.ok) {
      addLogEntry({ direction: 'out', target: display.name, url, command: commandStr, ok: false, status: res.status, error: `HTTP ${res.status}` });
      return { ok: false, error: `HTTP ${res.status}` };
    }
    addLogEntry({ direction: 'out', target: display.name, url, command: commandStr, ok: true, status: res.status });
    return { ok: true };
  } catch (err) {
    const error = err.name === 'AbortError' ? 'Request timed out' : err.message;
    addLogEntry({ direction: 'out', target: display.name, url, command: commandStr, ok: false, error });
    return { ok: false, error };
  } finally {
    clearTimeout(timer);
  }
}

// ── Device log parsing ────────────────────────────────────────

const LOG_ENTRY_SIZE = 64;
const EVENT_NAMES = {
  0x01: 'EVT_BOOT',
  0x02: 'EVT_OTA_START',
  0x03: 'EVT_OTA_OK',
  0x04: 'EVT_OTA_FAIL',
  0x05: 'EVT_HOMING_OK',
  0x07: 'EVT_ROTATION',
  0x08: 'EVT_WIFI_CONNECT',
  0x09: 'EVT_WIFI_DROP',
  0x0A: 'EVT_OTA_BAD_CONFIG',
  0x0B: 'EVT_OTA_WIFI_FAIL',
  0x0C: 'EVT_OTA_NO_UPDATE',
  // debug-mode firmware (DEBUGMODE:1) and always-on homing results
  0x10: 'EVT_DEBUG_MODE',
  0x11: 'EVT_DEBUG_CONFIG',
  0x12: 'EVT_DEBUG_ALPHABET',
  0x13: 'EVT_DEBUG_HALL_EDGE',
  0x14: 'EVT_DEBUG_MOVE',
  0x15: 'EVT_DEBUG_DISPLAY',
  0x16: 'EVT_DEBUG_LIMIT',
  0x17: 'EVT_HOMING_NO_RESULT',
  0x18: 'EVT_HOMING_DETAIL',
  0x19: 'EVT_HALL_LOOP',
  0x1A: 'EVT_DEBUG_STALL',
};

// value is an int32 in the firmware for these (positions, step counts, offsets)
const SIGNED_VALUE_EVENTS = new Set([0x05, 0x11, 0x13, 0x14, 0x15]);
// continuation chunk (value = byte offset > 0) -> events whose text it continues
const CONTINUES = { 0x12: [0x12], 0x18: [0x05, 0x17] };

function parseLogEntries(buf) {
  const entries = [];
  let head = null; // last entry a continuation chunk may belong to
  for (let i = 0; i + LOG_ENTRY_SIZE <= buf.length; i += LOG_ENTRY_SIZE) {
    if (buf[i] !== 0xAB) continue;
    const event = buf[i + 1];
    const eventNumber = buf.readUInt32LE(i + 2);
    const timestamp = buf.readUInt32LE(i + 6);
    const value = SIGNED_VALUE_EVENTS.has(event) ? buf.readInt32LE(i + 10) : buf.readUInt32LE(i + 10);
    const strLen = Math.min(buf[i + 14], 48);
    const raw = strLen > 0 ? buf.slice(i + 15, i + 15 + strLen) : Buffer.alloc(0);

    // Long strings (alphabet, smart-homing samples) are split over several entries:
    // join the bytes onto the first one (bytes, so split UTF-8 characters survive).
    const isContinuation = CONTINUES[event] && value > 0;
    if (isContinuation && head && CONTINUES[event].includes(head.event)) {
      head._raw = Buffer.concat([head._raw, raw]);
      head.str = head._raw.toString('utf8').replace(/\0/g, '');
      continue;
    }
    const entry = {
      event,
      name: EVENT_NAMES[event] ?? `0x${event.toString(16).padStart(2, '0')}`,
      eventNumber,
      timestamp,
      value,
      str: raw.toString('utf8').replace(/\0/g, ''),
      _raw: raw,
    };
    entries.push(entry);
    if (!isContinuation) head = entry;
  }
  for (const e of entries) delete e._raw;
  return entries;
}

// ── Firmware server ───────────────────────────────────────────

function getLocalIP() {
  const { createSocket } = require('dgram');
  return new Promise((resolve) => {
    const socket = createSocket('udp4');
    socket.connect(80, '8.8.8.8', () => {
      const addr = socket.address().address;
      socket.close();
      resolve(addr);
    });
    socket.on('error', () => {
      socket.close();
      resolve('127.0.0.1');
    });
  });
}

const FIRMWARE_PORT = 18456;

const TEST_PAGE_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>flip forward — connection test</title>
  <style>
    body{font-family:sans-serif;display:flex;flex-direction:column;align-items:center;
         justify-content:center;min-height:100vh;margin:0;background:#111;color:#fff;gap:.75rem}
    .ok{font-size:3rem}
    h1{font-size:1.5rem;margin:0}
    p{color:#888;margin:0;font-size:.9rem}
  </style>
</head>
<body>
  <div class="ok">&#10003;</div>
  <h1>flip forward</h1>
  <p>Connection successful — your device can reach this machine.</p>
</body>
</html>`;

async function startFirmwareServer() {
  if (firmwareServer) return;

  await new Promise((resolve, reject) => {
    firmwareServer = http.createServer((req, res) => {
      const parsed = new URL(req.url, 'http://localhost');
      const index = parsed.searchParams.get('index');

      if (req.method === 'GET') {
        if (parsed.pathname === '/test') {
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(TEST_PAGE_HTML);
          addLogEntry({ direction: 'in', method: 'GET', path: '/test', status: 200, ok: true });
          return;
        }
        if (!currentFirmwarePath) {
          res.writeHead(503);
          res.end();
          addLogEntry({ direction: 'in', method: 'GET', path: req.url, status: 503, ok: false, error: 'No firmware loaded' });
          return;
        }
        console.log(`[firmware] GET ${req.url} — serving file`);
        if (index !== null) {
          mainWindow?.webContents.send('firmware:requested', { index: parseInt(index, 10) });
        }
        const servePath = currentFirmwarePath;
        const serveMd5 = currentFirmwareMd5;
        fs.stat(servePath, (err, stat) => {
          if (err) {
            res.writeHead(404);
            res.end();
            addLogEntry({ direction: 'in', method: 'GET', path: req.url, status: 404, ok: false, error: 'File not found' });
            return;
          }
          res.writeHead(200, {
            'Content-Type': 'application/octet-stream',
            'Content-Length': stat.size,
            ...(serveMd5 && { 'x-MD5': serveMd5 }),
          });
          fs.createReadStream(servePath).pipe(res);
          addLogEntry({ direction: 'in', method: 'GET', path: req.url, status: 200, ok: true });
        });
      } else if (req.method === 'POST') {
        if (parsed.pathname === '/log') {
          const displayId = parsed.searchParams.get('id') ?? '';
          const modStr = parsed.searchParams.get('module');
          const modIdx = modStr !== null ? parseInt(modStr, 10) : 0;
          const chunks = [];
          req.on('data', chunk => chunks.push(chunk));
          req.on('end', () => {
            const buf = Buffer.concat(chunks);
            const entries = parseLogEntries(buf);
            mainWindow?.webContents.send('device-log:entries', { id: displayId, module: modIdx, entries });
            res.writeHead(200);
            res.end();
            addLogEntry({ direction: 'in', method: 'POST', path: '/log', status: 200, ok: true, target: displayId });
          });
          return;
        }
        req.resume();
        req.on('end', () => {
          res.writeHead(200);
          res.end();
          if (index !== null) {
            console.log(`[firmware] POST ack received for module ${index}`);
            mainWindow?.webContents.send('firmware:ack', { index: parseInt(index, 10) });
          }
          addLogEntry({ direction: 'in', method: 'POST', path: req.url, status: 200, ok: true });
        });
      } else {
        res.writeHead(405);
        res.end();
        addLogEntry({ direction: 'in', method: req.method, path: req.url, status: 405, ok: false, error: 'Method not allowed' });
      }
    });

    firmwareServer.listen(FIRMWARE_PORT, '0.0.0.0', resolve);
    firmwareServer.on('error', reject);
  });

  console.log(`[firmware] server listening on port ${FIRMWARE_PORT}`);
}

async function getFirmwareServerInfo() {
  const ip = await getLocalIP();
  const port = FIRMWARE_PORT;
  const testUrl = `http://${ip}:${port}/test`;
  const qrDataUrl = await QRCode.toDataURL(testUrl, { width: 160, margin: 1 });
  return { ip, port, testUrl, qrDataUrl };
}

function stopFirmwareServer() {
  if (firmwareServer) {
    firmwareServer.close();
    // Also drop keep-alive / in-flight sockets (modules, browsers on /test).
    firmwareServer.closeAllConnections?.();
    firmwareServer = null;
  }
}

// ── IPC handlers ──────────────────────────────────────────────

ipcMain.handle('log:get', () => logEntries);

ipcMain.handle('open-external', (_event, url) => shell.openExternal(url));

ipcMain.handle('display:add-manual', (_event, display) => {
  displays.set(display.id, display);
  return { ok: true };
});

ipcMain.handle('display:remove-manual', (_event, id) => {
  displays.delete(id);
  return { ok: true };
});

ipcMain.handle('displays:list', () => Array.from(displays.values()));

ipcMain.handle('display:send-raw', async (_event, { id, command }) => {
  const display = displays.get(id);
  if (!display) return { ok: false, error: 'Display not found' };
  if (isContentCommand(command) && !effectsShown()) return { ok: false, error: 'Effects are not available yet.' };
  return postCommand(display, command);
});

// Boards always offer effects, so unlike send-raw this one doesn't ask the flag
ipcMain.handle('display:send-board', async (_event, { id, command }) => {
  const display = displays.get(id);
  if (!display) return { ok: false, error: 'Display not found' };
  return postCommand(display, command);
});

// What is on a display's drums, from GET /settings. null if it can't be read.
ipcMain.handle('display:get-flaps', async (_event, id) => {
  const display = displays.get(id);
  if (!display) return null;
  try {
    const ip = display.addresses?.[0] ?? display.host;
    const res = await fetchWithTimeout(`http://${ip}/settings`, 5000);
    if (!res.ok) return null;
    const { alphabet, flavor } = await res.json();
    return {
      alphabet: typeof alphabet === 'string' && alphabet ? alphabet : null,
      flavor: typeof flavor === 'string' && flavor ? flavor : (display.flavor ?? null),
    };
  } catch (_) {
    return null;
  }
});

ipcMain.handle('display:offers-effects', async (_event, id) => {
  const display = displays.get(id);
  if (!display || !effectsShown()) return false;
  return effectsForced() || supportsEffects((await getDisplayVersion(display)).version);
});

// Reads the clock rule from GET /settings. Firmware up to 1.1.2 has no "timezone" there and
// always shows UTC. A rule fits several zones, so the first matching candidate names it.
ipcMain.handle('display:get-timezone', async (_event, { id, candidates }) => {
  const display = displays.get(id);
  if (!display) return { ok: false, error: 'Display not found' };
  try {
    const ip = display.addresses?.[0] ?? display.host;
    const res = await fetchWithTimeout(`http://${ip}/settings`, 5000);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const rule = (await res.json()).timezone;
    if (typeof rule !== 'string') return { ok: true, supported: false };
    const zone = rule ? candidates.filter(isTimezone).find((z) => posixTimezone(z) === rule) : null;
    return { ok: true, supported: true, isSet: !!rule, zone: zone ?? null };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('display:set-timezone', async (_event, { id, zone }) => {
  const display = displays.get(id);
  if (!display) return { ok: false, error: 'Display not found' };
  if (!isTimezone(zone)) return { ok: false, error: 'Unknown time zone' };
  return postCommand(display, `@:TIMEZONE:${posixTimezone(zone)}`);
});

ipcMain.handle('module:command', async (_event, { id, module, command, content }) => {
  const display = displays.get(id);
  if (!display) return { ok: false, error: 'Display not found' };
  const cmdStr = content ? `${module}:${command}:${content}` : `${module}:${command}`;
  return postCommand(display, cmdStr);
});

ipcMain.handle('firmware:pick', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    filters: [{ name: 'Firmware', extensions: ['bin'] }],
    properties: ['openFile'],
  });
  return result.canceled ? null : result.filePaths[0];
});

// MD5 is computed once here (stream hash) and sent as x-MD5 on every request.
function md5File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('md5');
    const stream = fs.createReadStream(filePath);
    stream.on('error', reject);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

async function setCurrentFirmware(filePath) {
  currentFirmwareMd5 = null;
  currentFirmwarePath = filePath;
  currentFirmwareMd5 = await md5File(filePath);
  return currentFirmwareMd5;
}

ipcMain.handle('firmware:start', async (_event, { filePath }) => {
  try {
    const md5 = await setCurrentFirmware(filePath);
    return { ok: true, md5 };
  } catch (err) {
    currentFirmwarePath = null;
    currentFirmwareMd5 = null;
    return { ok: false, error: err.message };
  }
});

// ── Firmware releases ─────────────────────────────────────────

const MANIFEST_URL = 'https://www.flipforward.de/firmware/manifest.json';
const MANIFEST_TTL_MS = 60 * 1000;
let manifestCache = null; // { at, releases }

async function fetchWithTimeout(url, ms) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { signal: controller.signal, headers: { 'Cache-Control': 'no-cache' } });
  } catch (err) {
    throw new Error(err.name === 'AbortError' ? 'Request timed out' : err.message);
  } finally {
    clearTimeout(timer);
  }
}

async function getManifest(force = false) {
  if (!force && manifestCache && Date.now() - manifestCache.at < MANIFEST_TTL_MS) return manifestCache.releases;
  const res = await fetchWithTimeout(MANIFEST_URL, 8000);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const releases = parseManifest(await res.json());
  manifestCache = { at: Date.now(), releases };
  return releases;
}

// Version/flavor of a display: mDNS TXT first, otherwise GET /info (firmware >= 1.0.0).
async function getDisplayVersion(display) {
  if (display.ver) return { version: display.ver, flavor: display.flavor ?? null };
  try {
    const ip = display.addresses?.[0] ?? display.host;
    const res = await fetchWithTimeout(`http://${ip}/info`, 3000);
    if (!res.ok) return { version: null, flavor: display.flavor ?? null };
    const info = await res.json();
    const version = parseSemver(info.version) ? String(info.version) : null;
    const flavor = typeof info.flavor === 'string' && info.flavor ? info.flavor : (display.flavor ?? null);
    return { version, flavor };
  } catch (_) {
    return { version: null, flavor: display.flavor ?? null };
  }
}

ipcMain.handle('firmware:releases', async (_event, { id, force }) => {
  const display = displays.get(id);
  if (!display) return { ok: false, error: 'Display not found' };
  const current = await getDisplayVersion(display);
  try {
    const all = await getManifest(!!force);
    return { ok: true, current, releases: listReleases(all, current.flavor, current.version) };
  } catch (err) {
    return { ok: false, current, error: `Could not load firmware list: ${err.message}` };
  }
});

// Downloads a release (https first, then the manifest URL), verifies size + md5, and serves it.
ipcMain.handle('firmware:prepare-release', async (_event, { version, flavor }) => {
  try {
    const releases = await getManifest();
    const rel = releases.find((r) => r.version === version && r.flavor === flavor);
    if (!rel) return { ok: false, error: 'Release not found in manifest' };
    if (!/^[0-9A-Za-z.+-]+$/.test(rel.version) || !/^[0-9A-Za-z_-]+$/.test(rel.flavor)) {
      return { ok: false, error: 'Invalid release identifier' };
    }

    const dir = path.join(app.getPath('userData'), 'firmware-cache');
    await fs.promises.mkdir(dir, { recursive: true });
    const dest = path.join(dir, `${rel.flavor}-${rel.version}.bin`);
    const tmp = `${dest}.part`;

    const candidates = [rel.url.replace(/^http:\/\//i, 'https://'), rel.url];
    let lastError = 'Download failed';
    let ok = false;
    for (const url of [...new Set(candidates)]) {
      try {
        const res = await fetchWithTimeout(url, 30000);
        if (!res.ok) { lastError = `HTTP ${res.status}`; continue; }
        await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(tmp));
        ok = true;
        break;
      } catch (err) {
        lastError = err.message;
      }
    }
    if (!ok) {
      await fs.promises.rm(tmp, { force: true });
      return { ok: false, error: `Download failed: ${lastError}` };
    }

    const stat = await fs.promises.stat(tmp);
    if (rel.size != null && stat.size !== rel.size) {
      await fs.promises.rm(tmp, { force: true });
      return { ok: false, error: `Size mismatch: expected ${rel.size} bytes, got ${stat.size}` };
    }
    const md5 = await md5File(tmp);
    if (rel.md5 && md5 !== rel.md5) {
      await fs.promises.rm(tmp, { force: true });
      return { ok: false, error: `Checksum mismatch: expected ${rel.md5}, got ${md5}` };
    }
    await fs.promises.rename(tmp, dest);
    await setCurrentFirmware(dest);
    return { ok: true, size: stat.size, md5 };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('firmware:server-info', async () => {
  try {
    const info = await getFirmwareServerInfo();
    return { ok: true, ...info };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('app:platform', () => process.platform);

ipcMain.handle('firewall:open-port', async (_event, port) => {
  if (process.platform !== 'win32') return { ok: false, error: 'Not Windows' };
  const { execFile } = require('child_process');
  const ruleName = `flip forward port ${port}`;
  const cmd = `netsh advfirewall firewall add rule name="${ruleName}" dir=in action=allow protocol=TCP localport=${port}`;
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-Command', `Start-Process cmd -Verb RunAs -ArgumentList '/c ${cmd}'`], (err) => {
      resolve(err ? { ok: false, error: err.message } : { ok: true });
    });
  });
});

ipcMain.handle('firmware:stop', () => {
  currentFirmwarePath = null;
  currentFirmwareMd5 = null;
  return { ok: true };
});

// Every module, on any firmware, parses "<url>%<ssid>%<password>": always send them, so
// displays whose head is older than 1.0.0 (no credential fill-in) still update. '%' and
// line breaks would break that format, so they are refused here instead of failing
// silently on the display.
function credentialSuffix(ssid, password) {
  ssid = (ssid ?? '').trim();
  password = password ?? '';
  if (!ssid) return { ok: false, error: 'WiFi SSID is required.' };
  if (/[%\r\n]/.test(ssid) || /[%\r\n]/.test(password)) {
    return { ok: false, error: 'WiFi SSID and password cannot contain "%" or line breaks.' };
  }
  return { ok: true, suffix: `%${ssid}%${password}` };
}

ipcMain.handle('firmware:update-url', async (_event, { id, modules, url, ssid, password }) => {
  const cred = credentialSuffix(ssid, password);
  if (!cred.ok) return cred;
  const display = displays.get(id);
  if (!display) return { ok: false, error: 'Display not found' };

  const sorted = [...modules].sort((a, b) => b - a);
  for (let i = 0; i < sorted.length; i++) {
    if (i > 0) await new Promise(r => setTimeout(r, 200));
    const mod = sorted[i];
    const command = `${mod}:FIRMWAREUPDATE:${url}${cred.suffix}`;
    console.log(`[firmware] sending url update: ${command.slice(0, command.length - (password ?? "").length)}***`);
    const result = await postCommand(display, command);
    if (!result.ok) return { ok: false, error: `Module ${mod}: ${result.error}` };
  }
  return { ok: true };
});

ipcMain.handle('display:fetch-log', async (_event, { id, modules, ssid, password }) => {
  const cred = credentialSuffix(ssid, password);
  if (!cred.ok) return cred;
  const display = displays.get(id);
  if (!display) return { ok: false, error: 'Display not found' };
  const ip = await getLocalIP();
  const sorted = [...modules].sort((a, b) => b - a);
  for (let i = 0; i < sorted.length; i++) {
    if (i > 0) await new Promise(r => setTimeout(r, 200));
    const mod = sorted[i];
    const url = `http://${ip}:${FIRMWARE_PORT}/log?id=${id}&module=${mod}`;
    const result = await postCommand(display, `${mod}:UPLOADLOG:${url}${cred.suffix}`);
    if (!result.ok) return { ok: false, error: `Module ${mod}: ${result.error}` };
  }
  return { ok: true };
});

ipcMain.handle('firmware:update', async (_event, { id, modules, ip, port, ssid, password }) => {
  const cred = credentialSuffix(ssid, password);
  if (!cred.ok) return cred;
  const display = displays.get(id);
  if (!display) return { ok: false, error: 'Display not found' };

  // Send from highest module index to lowest so lower modules don't reboot first
  console.log(`[firmware] server: http://${ip}:${port}/firmware.bin`);
  const sorted = [...modules].sort((a, b) => b - a);
  for (let i = 0; i < sorted.length; i++) {
    if (i > 0) await new Promise(r => setTimeout(r, 200));
    const mod = sorted[i];
    const cmdUrl = `http://${ip}:${port}/firmware.bin?index=${mod}`;
    const command = `${mod}:FIRMWAREUPDATE:${cmdUrl}${cred.suffix}`;
    console.log(`[firmware] sending: ${command.slice(0, command.length - (password ?? "").length)}***`);
    const result = await postCommand(display, command);
    if (!result.ok) return { ok: false, error: `Module ${mod}: ${result.error}` };
  }
  return { ok: true };
});

// ── App lifecycle ─────────────────────────────────────────────

app.whenReady().then(async () => {
  try { await startFirmwareServer(); } catch (err) { console.error('[firmware] failed to start server:', err.message); }
  createWindow();
  startDiscovery();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

// On macOS the app stays in the dock after its window closes, and 'activate'
// reopens a window that still needs the server and discovery, so only tear
// them down when the app really quits ('window-all-closed' is not emitted on
// Cmd+Q / app.quit() anyway).
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('will-quit', () => {
  try { stopFirmwareServer(); } catch (err) { console.error('[quit] firmware server:', err.message); }
  clearTimeout(discoveryTimer);
  try { bonjour?.destroy(); } catch (err) { console.error('[quit] bonjour:', err.message); }
  bonjour = null;
});
