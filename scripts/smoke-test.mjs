// Launches the packaged app from dist/ and fails unless the page renders and
// the main process starts without unhandled errors. Catches problems that only
// exist in packaged builds, such as files missing from the asar.
// Usage: node scripts/smoke-test.mjs [path/to/executable]
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PORT = 9341;
const TIMEOUT_MS = 60000;

const candidates = {
  darwin: [`dist/mac-${process.arch}/flip forward.app/Contents/MacOS/flip forward`, 'dist/mac/flip forward.app/Contents/MacOS/flip forward'],
  win32: ['dist/win-unpacked/flip forward.exe'],
  linux: ['dist/linux-unpacked/flip-forward', 'dist/linux-unpacked/flip forward'],
}[process.platform];
const exe = process.argv[2] ?? candidates.find((file) => existsSync(file));
if (!exe) {
  console.error('No packaged app found, looked for:', candidates);
  process.exit(1);
}

const args = [
  `--user-data-dir=${mkdtempSync(join(tmpdir(), 'ff-smoke-'))}`,
  `--remote-debugging-port=${PORT}`,
  '--enable-logging',
];
// CI runners lack the setuid sandbox helper.
if (process.platform === 'linux') args.push('--no-sandbox');

console.log('Launching', exe);
const child = spawn(exe, args);
let log = '';
let exited = null;
child.stdout.on('data', (d) => { log += d; });
child.stderr.on('data', (d) => { log += d; });
child.on('error', (err) => { exited = err.message; });
child.on('exit', (code, signal) => { exited = `exited early (code ${code}, signal ${signal})`; });

function inspect(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    // A window that never loaded a page does not answer at all.
    const timer = setTimeout(() => { ws.close(); reject(new Error('no reply')); }, 2000);
    ws.onopen = () => ws.send(JSON.stringify({
      id: 1,
      method: 'Runtime.evaluate',
      params: {
        returnByValue: true,
        expression: '({ url: location.href, state: document.readyState, text: document.body.innerText.trim() })',
      },
    }));
    ws.onmessage = (m) => { clearTimeout(timer); ws.close(); resolve(JSON.parse(m.data).result?.result?.value); };
    ws.onerror = () => { clearTimeout(timer); reject(new Error('connection failed')); };
  });
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const failed = () => exited ?? log.match(/UnhandledPromiseRejection|Uncaught .*/)?.[0];

let page;
let rendered = false;
const deadline = Date.now() + TIMEOUT_MS;
while (!rendered && !failed() && Date.now() < deadline) {
  try {
    const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`, { signal: AbortSignal.timeout(2000) })).json();
    const target = targets.find((t) => t.type === 'page');
    if (target) page = await inspect(target.webSocketDebuggerUrl);
    rendered = page?.url.endsWith('/index.html') && page.state === 'complete' && page.text.length > 0;
  } catch { /* not up yet */ }
  if (!rendered) await sleep(250);
}
if (rendered) await sleep(1000); // let late startup errors surface

const error = failed() ?? (rendered ? null : 'page did not render');
child.kill('SIGKILL');
console.log('Page:', page);
console.log('App output:\n' + log);
console.log(error ? `FAIL: ${error}` : 'PASS');
process.exit(error ? 1 : 0);
