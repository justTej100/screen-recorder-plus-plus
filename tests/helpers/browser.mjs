// Drives the extension in a real, headless Chrome with a throwaway profile and fake screen, camera and mic.
// No dependencies: it talks to Chrome over the DevTools pipe.
// CHROME_PATH picks another browser. EXT_DIR tests another copy of the extension.
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = process.env.EXT_DIR || fileURLToPath(new URL('../..', import.meta.url));
export const sleep = ms => new Promise(r => setTimeout(r, ms));
const CHROME = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome'].find(p => p && existsSync(p));

// Notes how far starting a recording got, so a failure on another machine explains itself
const TRACE = `{ window.__steps = []; for (const [c, k] of [['DocumentPictureInPicture', 'requestWindow'], ['MediaDevices', 'getDisplayMedia'], ['MediaDevices', 'getUserMedia'], ['LockManager', 'request']]) {
  const P = window[c]?.prototype, f = P?.[k]; if (!f) continue; const add = x => __steps.push(k + ' ' + x + ' ' + Math.round(performance.now()));
  P[k] = function (...a) { add('asked'); const r = f.apply(this, a); r.then(() => add('ok'), e => add('failed: ' + e.message)); return r; }; } }`;

// before: script run in every extension page before its own code. worker: code put in front of worker.js.
export async function launch(t, { before = '', worker = '' } = {}) {
  if (!CHROME) throw new Error('Chrome not found. Set CHROME_PATH.');
  const tmp = mkdtempSync(join(tmpdir(), 'srpp-')), dir = join(tmp, 'ext');
  cpSync(ROOT, dir, { recursive: true, filter: s => !['.git', '.github', 'node_modules', 'tests'].includes(basename(s)) });
  if (worker) writeFileSync(join(dir, 'worker.js'), worker + '\n' + readFileSync(join(dir, 'worker.js'), 'utf8'));
  const proc = spawn(CHROME, ['--headless=new', '--remote-debugging-pipe', '--enable-unsafe-extension-debugging', '--user-data-dir=' + join(tmp, 'profile'),
    '--no-first-run', '--no-default-browser-check', '--mute-audio', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
    '--autoplay-policy=no-user-gesture-required', '--window-size=1280,900', 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  const exited = new Promise(r => proc.once('exit', r));
  let n = 0, buf = ''; const waiting = new Map(), errors = [];
  const send = (method, params = {}, sessionId) => new Promise((ok, no) => { waiting.set(++n, [ok, no]); proc.stdio[3].write(JSON.stringify({ id: n, method, params, sessionId }) + '\0'); });
  proc.stdio[3].on('error', () => {});
  proc.stdio[4].setEncoding('utf8').on('data', d => {
    buf += d; let i;
    while ((i = buf.indexOf('\0')) >= 0) {
      const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1);
      if (m.id) { const [ok, no] = waiting.get(m.id); waiting.delete(m.id); m.error ? no(new Error(m.error.message)) : ok(m.result); }
      else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
      else if (m.method === 'Page.javascriptDialogOpening') send('Page.handleJavaScriptDialog', { accept: true }, m.sessionId).catch(() => {});
    }
  });
  t.after(async () => {
    send('Browser.close').catch(() => {});
    if (await Promise.race([exited.then(() => false), sleep(5000).then(() => true)])) { proc.kill(); await exited; }
    try { rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch {}   // Windows can hold files briefly
  });
  const { id } = await send('Extensions.loadUnpacked', { path: dir });

  async function open(file) {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const cmd = (m, p) => send(m, p, sessionId);
    await cmd('Runtime.enable'); await cmd('Page.enable');
    await cmd('Page.addScriptToEvaluateOnNewDocument', { source: TRACE + '\n' + before });
    const page = {
      cmd,
      // Runs code in the page as if from a click. `$` finds an element.
      async run(code) {
        const r = await cmd('Runtime.evaluate', { expression: `(async () => { const $ = s => document.querySelector(s); ${code} })()`, awaitPromise: true, returnByValue: true, userGesture: true });
        if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
        return r.result.value;
      },
      async until(code, what = code, ms = 20000) {
        for (const end = Date.now() + ms; ;) {
          const v = await page.run(`return ${code}`).catch(() => null); if (v) return v;   // the page may be reloading
          if (Date.now() > end) throw new Error('Timed out waiting for: ' + what);
          await sleep(150);
        }
      },
      click: s => page.run(`$('${s}').click()`),
      text: s => page.run(`return $('${s}').textContent`),
      front: () => send('Target.activateTarget', { targetId }),
      close: () => send('Target.closeTarget', { targetId })
    };
    await cmd('Page.navigate', { url: `chrome-extension://${id}/${file}` });
    await page.until(`document.readyState === 'complete' && location.protocol === 'chrome-extension:'`);
    await sleep(500);
    return page;
  }
  const recorder = async () => { const p = await open('recorder.html'); await p.until(`$('#preset').options.length > 0`); return p; };
  return { open, recorder, errors };
}

// A cold CI machine can take far longer than a normal computer, hence the long limit
export const startRecording = async p => {
  await p.run(`$('#msg').textContent = ''; $('#rec').click()`);
  const state = await p.until(`!$('#ctl').hidden ? 'started' : $('#msg').textContent`, 'recording to start', 60000).catch(async e => {
    const seen = await p.run(`return JSON.stringify({ floating: !!documentPictureInPicture.window, visible: document.visibilityState, steps: window.__steps })`);
    throw new Error(e.message + ' ' + seen);
  });
  if (state !== 'started') throw new Error('Recording did not start: ' + state);
};
export const stopRecording = async p => { await p.click('#stop'); await p.until(`!$('#hero').hidden && $('#ctl').hidden`, 'recording to stop'); };
export const recordings = p => p.run(`return Object.entries(await chrome.storage.local.get(null)).filter(([k]) => k.startsWith('rec_')).map(x => x[1]).sort((a, b) => b.created - a.created)`);
export const files = p => p.run(`const o = {}; for await (const [n, h] of (await navigator.storage.getDirectory()).entries()) o[n] = (await h.getFile()).size; return o`);
// Length, size and loudest sample of a saved file. peak is null when the file has no readable sound.
export const inspect = (p, name) => p.run(`
  const f = await (await (await navigator.storage.getDirectory()).getFileHandle('${name}')).getFile(), v = document.createElement('video');
  v.src = URL.createObjectURL(f); await new Promise((ok, no) => { v.onloadedmetadata = ok; v.onerror = () => no(new Error('${name} is not playable')); });
  const d = await new OfflineAudioContext(1, 48000, 48000).decodeAudioData(await f.arrayBuffer()).catch(() => null);
  return { dur: v.duration, w: v.videoWidth, h: v.videoHeight, audioDur: d?.duration ?? 0, peak: d ? d.getChannelData(0).reduce((a, x) => Math.max(a, Math.abs(x)), 0) : null };`);
export async function openEditor(b, id) {
  const e = await b.open('editor.html?id=' + id); await e.front();
  await e.until(`!$('#editor').hidden && $('#v').readyState > 0`, 'the editor to load'); return e;
}
export async function exportIt(e) {
  await e.click('#export'); await e.until(`/^(Done|Export failed)/.test($('#prog').textContent)`, 'the export to finish', 30000);
  return e.text('#prog');
}
