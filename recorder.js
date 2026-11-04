import { writer, mp4, meta, fmt, hold, removeFiles, micAudio, audioOut, fit } from './shared.js';
import { initLibrary } from './library.js';
const $ = s => document.querySelector(s), say = t => $('#msg').textContent = t;
const PRE = { 'Clear voice': [-2, 3, 2, 90], Podcast: [3, 2, 1, 80], 'Reduce room': [-5, 1, 0, 120], Flat: [0, 0, 0, 60] };
const BANDS = ['low', 'mid', 'high'];
let filt, testChain = null, hpHz = 90, S = null, starting = false;

const setFav = rec => {   // tab icon swaps to the recording version while recording
  const l = document.querySelector('link[rel=icon]') || document.head.appendChild(Object.assign(document.createElement('link'), { rel: 'icon' }));
  l.href = (rec ? 'icons/rec-32.png' : 'icons/icon-32.png') + '?v=3';
};
setFav(false);

$('#preset').innerHTML = Object.keys(PRE).map(k => `<option>${k}</option>`).join('');
const eq = () => [filt, testChain].forEach(f => f && BANDS.forEach(k => { f[k].gain.value = +$('#' + k).value; }));
$('#preset').onchange = () => {
  const p = PRE[$('#preset').value]; BANDS.forEach((k, i) => $('#' + k).value = p[i]);
  hpHz = p[3]; [filt, testChain].forEach(f => f && (f.hp.frequency.value = hpHz)); eq();
};
BANDS.forEach(k => $('#' + k).oninput = eq);
$('#preset').onchange();

// Settings are remembered between visits
const saved = (await chrome.storage.local.get('settings')).settings || {};
const FIELDS = ['mic', 'cam', 'preset', ...BANDS, 'ns', 'ovl'], DEVICES = { micDev: 'audioinput', camDev: 'videoinput' };
for (const k of ['preset', ...FIELDS]) if (k in saved) {   // preset first: it also moves the sliders, which are then restored
  const e = $('#' + k); if (e.type === 'checkbox') e.checked = saved[k]; else e.value = saved[k];
  if (k === 'preset') { if (!PRE[e.value]) e.value = Object.keys(PRE)[0]; e.onchange(); }
}
eq();
const saveSettings = () => {
  for (const k of FIELDS) { const e = $('#' + k); saved[k] = e.type === 'checkbox' ? e.checked : e.value; }
  return chrome.storage.local.set({ settings: saved });
};
FIELDS.forEach(k => $('#' + k).addEventListener('change', saveSettings));
// Chrome only names devices after you've allowed the mic or camera, so the lists fill in after the first use
async function listDevices() {
  const all = await navigator.mediaDevices.enumerateDevices().catch(() => []);
  for (const [id, kind] of Object.entries(DEVICES)) {
    const found = all.filter(d => d.kind === kind && d.label && d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications');
    $('#' + id).replaceChildren(new Option('System default', ''), ...found.map(d => new Option(d.label, d.deviceId)));
    $('#' + id).value = found.some(d => d.deviceId === saved[id]) ? saved[id] : '';
  }
}
for (const id in DEVICES) $('#' + id).onchange = () => { saved[id] = $('#' + id).value; saveSettings(); };
navigator.mediaDevices.addEventListener('devicechange', listDevices);
listDevices();

// The mic processing chain (EQ + compressor). Used for recording and for the mic test, so they sound the same.
function makeChain(ctx) {
  const c = {
    hp: new BiquadFilterNode(ctx, { type: 'highpass', frequency: hpHz, Q: .7 }),
    low: new BiquadFilterNode(ctx, { type: 'lowshelf', frequency: 120 }),
    mid: new BiquadFilterNode(ctx, { type: 'peaking', frequency: 2500, Q: 1 }),
    high: new BiquadFilterNode(ctx, { type: 'highshelf', frequency: 8000 }),
    comp: new DynamicsCompressorNode(ctx, { threshold: -24, ratio: 3, attack: .01, release: .25 })
  };
  c.hp.connect(c.low).connect(c.mid).connect(c.high).connect(c.comp);
  BANDS.forEach(k => { c[k].gain.value = +$('#' + k).value; });
  return c;
}

function buildAudio(ctx, mic, sysTracks) {
  const mix = audioOut(ctx), out = { mix };
  if (mic) {
    const src = ctx.createMediaStreamSource(mic);
    filt = makeChain(ctx);
    out.an = new AnalyserNode(ctx, { fftSize: 1024 });
    src.connect(filt.hp); filt.comp.connect(out.an);
    out.an.connect(mix); out.mic = audioOut(ctx); out.an.connect(out.mic);
    eq();
  }
  if (sysTracks.length) {
    const s = ctx.createMediaStreamSource(new MediaStream(sysTracks));
    s.connect(mix); out.sys = audioOut(ctx); s.connect(out.sys);
  }
  return out;
}

// Elapsed time excludes paused time
const elapsed = () => S.accum + (S.paused ? 0 : (Date.now() - S.last) / 1000);

$('#rec').onclick = start;
$('#pause').onclick = () => pause(!S.paused);
$('#stop').onclick = () => stop();
$('#cancel').onclick = () => confirm('Discard this recording? It can’t be recovered.') && cancel();
$('#restart').onclick = () => confirm('Discard this take and start over?') && restart();
const run = cmd => S && ({ pause: () => pause(true), resume: () => pause(false), toggle: () => pause(!S.paused), stop: () => stop(), cancel, restart })[cmd]?.();
chrome.runtime.onMessage.addListener(m => { if (m.cmd) run(m.cmd); });   // keyboard shortcuts
chrome.runtime.sendMessage({ rec: false }).catch(() => {});   // clears the red icon if this tab was reloaded mid-recording
onbeforeunload = e => { if (S || starting) e.preventDefault(); };
const refreshLib = initLibrary($('#lib'));
const lock = v => document.querySelectorAll('.opt').forEach(e => { e.disabled = v; });   // options can't change mid-recording

// Sidebar navigation: Record / Settings
const panes = { navRec: '#viewRec', navSet: '#viewSet' };
for (const id in panes) $('#' + id).onclick = () => {
  for (const k in panes) {
    const on = k === id; $(panes[k]).hidden = !on; $('#' + k).classList.toggle('on', on);
    if (on) $('#' + k).setAttribute('aria-current', 'page'); else $('#' + k).removeAttribute('aria-current');
  }
};
// Top-right ⋯ menu (shortcuts)
$('#topMore').onclick = e => { e.stopPropagation(); const m = $('#topMenu'); m.hidden = !m.hidden; $('#topMore').setAttribute('aria-expanded', String(!m.hidden)); };
addEventListener('click', () => { $('#topMenu').hidden = true; $('#topMore').setAttribute('aria-expanded', 'false'); });

// ---- Test your mic: record 5 seconds, then play it back through the current settings (so you hear your own voice)
let testBuf = null, testCtx = null, testSrc = null, testAn = null, testIv = 0;
const tmsg = t => { $('#testMsg').textContent = t; };
const level = an => {
  const b = new Float32Array(1024); an.getFloatTimeDomainData(b); let sq = 0; for (const x of b) sq += x * x;
  $('#testLvl').style.width = Math.min(100, Math.sqrt(sq / b.length) * 300) + '%';
};
function stopTest() {
  clearInterval(testIv);
  if (testSrc) { testSrc.onended = null; try { testSrc.stop(); } catch {} testSrc.disconnect(); testSrc = null; }
  $('#testPlay').textContent = 'Play back'; $('#testLvl').style.width = 0;
}
function playTest() {
  stopTest();
  testCtx ??= new AudioContext({ sampleRate: 48000 });
  if (!testChain) {
    testChain = makeChain(testCtx); testAn = new AnalyserNode(testCtx, { fftSize: 1024 });
    testChain.comp.connect(testCtx.destination); testChain.comp.connect(testAn);
  }
  testCtx.resume();
  testSrc = testCtx.createBufferSource(); testSrc.buffer = testBuf; testSrc.connect(testChain.hp);
  testSrc.onended = () => { stopTest(); tmsg('Press Play back to hear it again, or record a new test.'); };
  testSrc.start(); $('#testPlay').textContent = 'Stop';
  tmsg('Playing back with your current settings. Move the sliders to hear the difference.');
  testIv = setInterval(() => level(testAn), 80);
}
$('#testPlay').onclick = () => testSrc ? stopTest() : playTest();
$('#testRec').onclick = async () => {
  if (S || starting) return tmsg('Stop your recording before testing the mic.');
  if (!$('#mic').value || $('#mic').value === 'off') return tmsg('The microphone is turned off. Turn it on above first.');
  stopTest();
  let mic;
  try { mic = await navigator.mediaDevices.getUserMedia({ audio: micAudio($('#ns').checked, $('#micDev').value) }); }
  catch (e) { return tmsg('Couldn’t use the microphone: ' + e.message); }
  listDevices();
  const ctx = new AudioContext(), an = new AnalyserNode(ctx, { fftSize: 1024 }); ctx.createMediaStreamSource(mic).connect(an);
  const r = new MediaRecorder(mic, { mimeType: mp4(true), audioBitsPerSecond: 192000 }), ch = [];
  r.ondataavailable = e => ch.push(e.data);
  const done = new Promise(res => { r.onstop = res; });
  $('#testRec').disabled = true; $('#testPlay').disabled = true; r.start();
  let left = 5; tmsg(`Recording… speak now (${left}s)`);
  testIv = setInterval(() => level(an), 80);
  const tick = setInterval(() => { left--; if (left <= 0) { clearInterval(tick); r.stop(); } else tmsg(`Recording… speak now (${left}s)`); }, 1000);
  await done; clearInterval(tick); clearInterval(testIv);
  mic.getTracks().forEach(t => t.stop()); ctx.close(); $('#testRec').disabled = false; $('#testLvl').style.width = 0;
  try {
    const d = new AudioContext(); testBuf = await d.decodeAudioData(await new Blob(ch, { type: 'audio/mp4' }).arrayBuffer()); d.close();
  } catch { return tmsg('Couldn’t read the test recording. Try again.'); }
  $('#testPlay').disabled = false;
  if (!S && !starting) playTest();
};

// ---- Floating controls: a Chrome Picture-in-Picture window. It stays on top of every window and app
// and needs no access to websites. Chrome only opens it from a click, so start() opens it first, before the share picker.
const IC = {
  pause: '<svg viewBox="0 0 24 24"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/></svg>',
  play: '<svg viewBox="0 0 24 24"><path d="M8 5l11 7-11 7z"/></svg>',
  restart: '<svg viewBox="0 0 24 24"><path d="M12 5V2L7 6l5 4V7a5 5 0 1 1-5 5H5a7 7 0 1 0 7-7z"/></svg>',
  cancel: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>',
  stop: '<svg viewBox="0 0 24 24"><rect x="6.5" y="6.5" width="11" height="11" rx="1.5"/></svg>'
};
const PIP_CSS = `
*{box-sizing:border-box}
html,body{margin:0;height:100%;background:#000;color:#fff;font:600 14px/1 system-ui,sans-serif}
body{display:flex;align-items:center;justify-content:center;overflow:hidden}
[hidden]{display:none!important}
.bar{display:flex;flex-direction:column;align-items:center;gap:4px;padding:10px}
.cambox{width:150px;height:150px;border-radius:50%;overflow:hidden;margin-bottom:10px;box-shadow:0 0 0 2px rgba(255,255,255,.4)}
.cambox video{display:block;width:100%;height:100%;object-fit:cover;transform:scaleX(-1)}
.st{display:flex;align-items:center;gap:6px;margin-top:6px;font-size:11px;letter-spacing:.08em}
.dot{width:8px;height:8px;border-radius:50%;background:#fff;animation:b 1.2s infinite}
.paused .dot{background:none;border:1.5px solid #fff;animation:none}
@keyframes b{50%{opacity:.2}}
@media(prefers-reduced-motion:reduce){.dot{animation:none}}
.time{font:700 18px ui-monospace,monospace;font-variant-numeric:tabular-nums;margin:2px 0 8px}
button{all:unset;box-sizing:border-box;width:44px;height:44px;display:grid;place-items:center;border-radius:13px;cursor:pointer;color:#fff;font:600 11px system-ui,sans-serif;overflow:hidden}
button:hover,button.armed{background:#fff;color:#000}
button:focus-visible{outline:2px solid #fff;outline-offset:2px}
button.stop{width:56px;height:56px;border-radius:16px;background:#fff;color:#000}
button.stop:hover{background:#000;color:#fff;box-shadow:inset 0 0 0 2px #fff}
svg{width:22px;height:22px;fill:currentColor}`;

async function openPip() {
  if (!window.documentPictureInPicture) return null;
  try {
    const w = await documentPictureInPicture.requestWindow({ width: 200, height: $('#cam').value === 'on' ? 470 : 310 });
    const st = w.document.createElement('style'); st.textContent = PIP_CSS; w.document.head.append(st);
    w.document.title = 'Recording controls';
    w.document.body.innerHTML = `<div class="bar" role="toolbar" aria-label="Recording controls">
      <div class="cambox" id="pcamBox" hidden><video id="pcam" autoplay muted playsinline></video></div>
      <button class="stop" data-c="stop" title="Stop and save" aria-label="Stop and save">${IC.stop}</button>
      <div class="st"><span class="dot"></span><span id="pst">REC</span></div>
      <div class="time" id="ptime">0:00</div>
      <button data-c="pause" title="Pause" aria-label="Pause">${IC.pause}</button>
      <button data-c="restart" title="Restart" aria-label="Restart">${IC.restart}</button>
      <button data-c="cancel" title="Cancel recording" aria-label="Cancel recording">${IC.cancel}</button></div>`;
    w.document.body.onclick = pipClick;
    w.addEventListener('pagehide', () => { if (S?.pip === w) S.pip = null; });
    return w;
  } catch { return null; }
}
function attachCam() {   // show your camera in the floating window (the stream is already open on this page)
  if (!S?.pip || S.pip.closed) return;
  const box = S.pip.document.getElementById('pcamBox'), v = S.pip.document.getElementById('pcam');
  box.hidden = !S.cam; if (S.cam) { v.srcObject = S.cam; v.play().catch(() => {}); }
}
let armed = null, armT;
function disarm() {
  clearTimeout(armT);
  try { if (armed && S?.pip) { const b = S.pip.document.querySelector(`[data-c="${armed}"]`); b.classList.remove('armed'); b.innerHTML = IC[armed]; } } catch {}
  armed = null;
}
function pipClick(e) {
  const b = e.target.closest('button'); if (!b || !S) return; const c = b.dataset.c;
  if (c === 'stop') return stop();
  if (c === 'pause') return pause(!S.paused);
  if (armed === c) { disarm(); return c === 'cancel' ? cancel() : restart(); }   // these throw the take away: second click needed
  disarm(); armed = c; b.classList.add('armed'); b.textContent = 'Sure?'; armT = setTimeout(disarm, 3000);
}
$('#pipBtn').onclick = async () => {
  if (!S || (S.pip && !S.pip.closed)) return;
  const w = await openPip();
  if (!w) return say('Couldn’t open the floating controls in this browser.');
  S.pip = w; S.pipShown = undefined; attachCam(); tickUI();
};

async function start() {
  if (S || starting) return;
  if (!mp4()) return say('This browser can’t record MP4. Update Chrome, Brave or Edge.');
  starting = true; stopTest();
  let pip = null, screen, mic = null, cam = null, ctx, ticker;
  try {
    pip = $('#ovl').checked ? await openPip() : null;   // first await: opening it needs this click's user activation
    screen = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: true });
    if ($('#mic').value === 'on') mic = await navigator.mediaDevices.getUserMedia({ audio: micAudio($('#ns').checked, $('#micDev').value) });
    if ($('#cam').value === 'on') cam = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, ...($('#camDev').value ? { deviceId: $('#camDev').value } : {}) } });

    // Video: screen + face cam bubble drawn on a canvas, ticked by a worker so it keeps running in a hidden tab
    const vt = screen.getVideoTracks()[0], set = vt.getSettings();
    const vid = s => { const v = document.createElement('video'); v.srcObject = s; v.muted = true; v.play().catch(() => {}); return v; };
    const sv = vid(screen), cv = cam && vid(cam);
    // Use the size of the first real frame: the reported size can differ from it
    if (!sv.videoWidth) await Promise.race([new Promise(r => { sv.onloadedmetadata = r; }), new Promise(r => setTimeout(r, 3000))]);
    if (vt.readyState === 'ended') throw new Error('screen sharing was stopped');
    const even = n => Math.max(2, n - n % 2);   // H.264 needs even sizes
    const W = even(sv.videoWidth || set.width || 1920), H = even(sv.videoHeight || set.height || 1080);
    const cvs = Object.assign(document.createElement('canvas'), { width: W, height: H }), g = cvs.getContext('2d');
    ticker = new Worker('worker.js');
    let n = 0;
    ticker.onmessage = () => {
      if (++n % 8 === 0 && S) tickUI();   // worker-driven, so the timer keeps updating while this tab is in the background
      if (sv.videoWidth) {   // the shared window can change size, but the video can't
        const [x, y, w, h] = fit(sv.videoWidth, sv.videoHeight, W, H);
        if (w < W - 1 || h < H - 1) { g.fillStyle = '#000'; g.fillRect(0, 0, W, H); }
        g.drawImage(sv, x, y, w, h);
      }
      if (cv?.videoWidth && !(S?.surface === 'monitor' && S.pip && !S.pip.closed)) {
        const d = Math.round(H * .24), x = 24, y = H - d - 24, s = Math.min(cv.videoWidth, cv.videoHeight);
        g.save(); g.beginPath(); g.arc(x + d / 2, y + d / 2, d / 2, 0, 7); g.clip();
        g.drawImage(cv, (cv.videoWidth - s) / 2, (cv.videoHeight - s) / 2, s, s, x, y, d, d); g.restore();
      }
    };
    ticker.postMessage({ t: 'tick' });
    ctx = new AudioContext({ sampleRate: 48000, latencyHint: 'playback' });
    const A = buildAudio(ctx, mic, screen.getAudioTracks());
    S = { screen, mic, cam, ctx, A, ticker, vtrack: cvs.captureStream(30).getVideoTracks()[0], pip, pipShown: undefined, surface: set.displaySurface, rs: [], m: null, release: null, accum: 0, last: Date.now(), paused: false, busy: true, stopWhy: null };
    vt.onended = () => stop(); attachCam();
    await begin();
  } catch (e) {
    if (S) { await discard().catch(() => {}); teardown(); }
    else { [screen, mic, cam].forEach(s => s?.getTracks().forEach(t => t.stop())); ticker?.terminate(); ctx?.close(); pip?.close(); }
    starting = false; return say('Couldn’t start: ' + e.message);
  }
  starting = false; listDevices();
  $('#hero').hidden = true; $('#ctl').hidden = false; lock(true);
  $('#meter').hidden = false; tickUI();
  say(pip || !$('#ovl').checked ? 'Recording. Switch to what you want to show. Use the floating controls, the shortcuts, or this tab.'
    : 'Recording. The floating controls couldn’t open, so use Alt+Shift+P to pause, Alt+Shift+S to stop, or this tab.');
  chrome.runtime.sendMessage({ rec: true }).catch(() => {}); setFav(true); ready();
}

// Start a fresh take on the streams we already have (used by start and restart)
async function begin() {
  const id = Date.now().toString(36);
  S.release = await hold(id);
  const m = { id, title: 'Recording ' + new Date().toLocaleString(), created: Date.now(), dur: 0, status: 'recording', tracks: {} };
  S.m = m; S.rs = [];
  const mk = (kind, stream, audio) => {
    const name = `${id}.${kind}.mp4`, s = S; let w;
    const r = new MediaRecorder(stream, { mimeType: mp4(audio), audioBitsPerSecond: 192000, ...(audio ? {} : { videoBitsPerSecond: 8e6, videoKeyFrameIntervalDuration: 2000 }) });
    r.ondataavailable = e => e.data.size && w.write(e.data);
    r.onerror = e => stop(e.error?.message || 'the recorder failed');
    const done = new Promise(res => r.onstop = res);
    r.start(2000);   // saved to disk every 2 seconds, so a crash loses only the last few
    w = writer(name, why => { if (S === s) stop(why); });
    m.tracks[kind] = name; S.rs.push({ r, w, done });
  };
  mk('main', new MediaStream([S.vtrack, ...S.A.mix.stream.getAudioTracks()]), false);
  if (S.A.mic) mk('mic', S.A.mic.stream, true);   // processed mic on its own track, for the editor
  if (S.A.sys) mk('sys', S.A.sys.stream, true);   // system audio on its own track
  S.accum = 0; S.last = Date.now(); S.paused = false;
  await meta.set(m);
}

// Work is done with a take: accept commands again, and act on a stop that arrived while busy
function ready() { S.busy = false; if (S.stopWhy !== null) stop(S.stopWhy); }
// Resolves to the first write error, if any
const finishRecorders = async () => (await Promise.all(S.rs.map(async x => { if (x.r.state !== 'inactive') x.r.stop(); await x.done; return x.w.close(); }))).find(Boolean);
async function discard() {
  await finishRecorders(); S.stopWhy = null;   // problems with a take that's being thrown away don't matter
  if (S.m) { await removeFiles(Object.values(S.m.tracks)); await meta.del(S.m.id); }
  S.release?.(); S.release = null;
}
function teardown() {
  S.ticker.terminate(); disarm(); S.pip?.close(); S.release?.();
  [S.screen, S.mic, S.cam].forEach(st => st?.getTracks().forEach(t => t.stop())); S.ctx.close();
  chrome.runtime.sendMessage({ rec: false }).catch(() => {});
  setFav(false); document.title = 'Screen Recorder Plus Plus';
  $('#hero').hidden = false; $('#ctl').hidden = true; lock(false);
  $('#lvl').style.width = 0; $('#lvl').className = ''; $('#clip').hidden = true; $('#meter').hidden = true; S = null; refreshLib();
}

function pause(on) {
  if (!S || S.busy || on === S.paused) return;
  S.accum = elapsed(); S.last = Date.now(); S.paused = on;
  S.rs.forEach(x => on ? x.r.pause() : x.r.resume());
  tickUI();
}
// why: set when something went wrong, and shown with what was saved
async function stop(why = '') {
  if (!S) return;
  if (S.busy) { S.stopWhy ||= why; return; }
  S.busy = true;
  const s = S, dur = elapsed(); let error = why;
  try {
    error = await finishRecorders() || why;
    s.m.dur = dur; s.m.status = 'done'; await meta.set(s.m);
  } catch (e) { error ||= e.message; }
  teardown();
  say(error ? `Recording stopped early: ${error}. Everything saved up to that point is in your library.`
    : `Saved (${fmt(dur)}). It’s in your library. It isn’t on your disk until you download it.`);
}
async function cancel() {
  if (!S || S.busy) return; S.busy = true;
  await discard().catch(() => {}); teardown(); say('Recording discarded.');
}
async function restart() {
  if (!S || S.busy) return; S.busy = true;
  try { await discard(); if (S.screen.getVideoTracks()[0].readyState === 'ended') throw new Error('screen sharing was stopped'); await begin(); }
  catch (e) { await discard().catch(() => {}); teardown(); return say('Couldn’t start over: ' + e.message); }
  refreshLib(); tickUI(); say('Started over.'); ready();
}

const buf = new Float32Array(1024);
function tickUI() {
  if (!S) return;
  const e = fmt(elapsed());
  $('#big').textContent = e; $('#state').textContent = S.paused ? 'Paused' : 'Recording';
  $('#pause').textContent = S.paused ? 'Resume' : 'Pause';
  document.title = (S.paused ? '❚❚ Paused ' : '● Recording ') + e;
  if (S.pip && !S.pip.closed) {
    const d = S.pip.document; d.getElementById('ptime').textContent = e;
    if (S.pipShown !== S.paused) {
      S.pipShown = S.paused; const p = d.querySelector('[data-c="pause"]');
      p.innerHTML = S.paused ? IC.play : IC.pause; p.title = S.paused ? 'Resume' : 'Pause';
      d.getElementById('pst').textContent = S.paused ? 'PAUSED' : 'REC'; d.querySelector('.bar').classList.toggle('paused', S.paused);
    }
  }
  $('#pipBtn').hidden = !!(S.pip && !S.pip.closed);
  if (!S.A.an) return;
  S.A.an.getFloatTimeDomainData(buf);
  let pk = 0, sq = 0; for (const x of buf) { pk = Math.max(pk, Math.abs(x)); sq += x * x; }
  $('#lvl').style.width = Math.min(100, Math.sqrt(sq / buf.length) * 300) + '%';
  $('#lvl').className = pk > .98 ? 'clip' : ''; $('#clip').hidden = pk <= .98;
}
