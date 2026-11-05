import { getFile, meta, save, mp4, writer, fmt, hold, removeFiles, micAudio, audioOut, syncTo } from './shared.js';
import { fastExport } from './fast-export.js';
const $ = s => document.querySelector(s), v = $('#v');
const safe = s => s.replace(/[^\w -]+/g, '_');
const CLS = { 'Record over': 'b-orange', 'Re-record': 'b-orange', Remove: 'b-pink' };
const svg = d => '<svg class="i" viewBox="0 0 24 24">' + d + '</svg>';
const ICONS = { 'Record over': svg('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>'), 'Re-record': svg('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>'), Remove: svg('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>') };
const btn = (t, f) => {
  const b = Object.assign(document.createElement('button'), { onclick: f, className: (CLS[t] || '') + ' ib' });
  b.innerHTML = (ICONS[t] || '') + '<span></span>'; b.lastChild.textContent = t; return b;
};
let E = null, muteStart = null;

function closeEditor() {
  if (!E) return; clearInterval(E.iv); v.pause(); Object.values(E.aud).forEach(a => a.pause());
  Object.values(E.urls).forEach(URL.revokeObjectURL); E = null; $('#editor').hidden = true;
}
async function edit(m) {
  closeEditor();
  const urls = {}; for (const [k, n] of Object.entries(m.tracks)) urls[k] = URL.createObjectURL(await getFile(n));
  E = { m, urls, dur: m.dur || 1, trim: [0, m.dur || 1], mutes: [], aud: {}, vol: +$('#volume').value };
  // Copies exported before 0.2.0 only have the mixed track, so use its sound as it is
  if (!urls.mic && !urls.sys) urls.mix = urls.main;
  $('#novoice').hidden = !!urls.mic;
  for (const k of ['mic', 'sys', 'mix']) if (urls[k]) E.aud[k] = new Audio(urls[k]);
  v.src = urls.main; v.muted = true; $('#editor').hidden = false; muteStart = null;
  $('#title').textContent = m.title; document.title = 'Edit · ' + m.title;
  $('#micdl').hidden = !m.tracks.mic; $('#micdl').onclick = async () => save(await getFile(m.tracks.mic), safe(m.title) + ' mic.m4a');
  v.onloadedmetadata = () => { if (isFinite(v.duration) && v.duration > 0) { E.dur = v.duration; E.trim = [0, E.dur]; } render(); };
  E.iv = setInterval(tick, 80); render(); $('#editor').scrollIntoView();
}

const inMute = (t, mutes = E.mutes) => mutes.some(m => t >= m.s && t < m.e);
const voStep = (t, play, mu, el, vol = 1) => {
  el.volume = vol;
  const on = play && t >= mu.s && t < mu.e;
  if (on && el.paused) { el.currentTime = t - mu.s; el.play(); } else if (!on && !el.paused) el.pause();
};
const ICON = {
  play: '<svg viewBox="0 0 24 24"><path d="M8 5l11 7-11 7z"/></svg>',
  pause: '<svg viewBox="0 0 24 24"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/></svg>',
  vol: '<svg viewBox="0 0 24 24"><path d="M3 9v6h4l5 4V5L7 9z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  mute: '<svg viewBox="0 0 24 24"><path d="M3 9v6h4l5 4V5L7 9z"/><path d="M16 9.5l5 5M21 9.5l-5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>'
};
// The video element stays silent (the editor plays the separate mic/system tracks), so it has no native controls.
// Our own play and volume controls drive those tracks instead.
const setPlay = () => { $('#play').innerHTML = v.paused ? ICON.play : ICON.pause; $('#play').setAttribute('aria-label', v.paused ? 'Play' : 'Pause'); };
$('#play').onclick = v.onclick = () => v.paused ? v.play() : v.pause();
let lastVol = 1;
$('#volume').oninput = () => { const x = +$('#volume').value; if (E) E.vol = x; $('#vol').innerHTML = x ? ICON.vol : ICON.mute; };
$('#vol').onclick = () => { const i = $('#volume'); if (+i.value) { lastVol = +i.value; i.value = 0; } else i.value = lastVol; i.oninput(); };
setPlay(); $('#volume').oninput();
v.onplay = () => { setPlay(); E && Object.values(E.aud).forEach(a => a.play()); };
v.onpause = () => { setPlay(); E && Object.values(E.aud).forEach(a => a.pause()); };
v.onseeked = () => E && Object.values(E.aud).forEach(a => a.currentTime = v.currentTime);

function tick() {
  if (!E || E.exp) return;
  const t = v.currentTime, play = !v.paused;
  for (const a of Object.values(E.aud)) syncTo(a, t);
  if (E.aud.mic) E.aud.mic.volume = inMute(t) ? 0 : E.vol;
  for (const k of ['sys', 'mix']) if (E.aud[k]) E.aud[k].volume = E.vol;
  if (!E.rec) E.mutes.forEach(mu => mu.a && voStep(t, play, mu, mu.a, E.vol));
  if (E.rec && t >= E.rec.e) E.rec.stop(); else if (play && t >= E.trim[1]) v.pause();
  const h = $('#hd'); if (h) h.style.left = t / E.dur * 100 + '%';
  $('#clock').textContent = `${fmt(t)} / ${fmt(E.dur)}`;
}

function render() {
  const p = x => x / E.dur * 100 + '%';
  $('#tl').innerHTML = `<i class="trim" style="left:${p(E.trim[0])};width:${p(E.trim[1] - E.trim[0])}"></i>` +
    E.mutes.map(m => `<i class="mute${m.vo ? ' vo' : ''}" style="left:${p(m.s)};width:${p(m.e - m.s)}"></i>`).join('') + '<i class="head" id="hd"></i>';
  const box = $('#mutes'); box.textContent = '';
  E.mutes.forEach((mu, i) => {
    const d = document.createElement('div'), s = document.createElement('span'), a = document.createElement('div');
    d.className = 'row'; s.textContent = `Voice muted ${fmt(mu.s)} to ${fmt(mu.e)}` + (mu.vo ? ' · voiceover recorded' : '');
    a.append(btn(mu.vo ? 'Re-record' : 'Record over', () => recordOver(mu)), btn('Remove', () => { E.mutes.splice(i, 1); render(); }));
    d.append(s, a); box.append(d);
  });
  $('#trimInfo').textContent = `Keeping ${fmt(E.trim[0])} to ${fmt(E.trim[1])}`;
}
$('#tl').onclick = e => { const r = e.currentTarget.getBoundingClientRect(); v.currentTime = (e.clientX - r.left) / r.width * E.dur; };
$('#setIn').onclick = () => { E.trim[0] = Math.min(v.currentTime, E.trim[1] - .1); render(); };
$('#setOut').onclick = () => { E.trim[1] = Math.max(v.currentTime, E.trim[0] + .1); render(); };
$('#reset').onclick = () => { E.trim = [0, E.dur]; render(); };
$('#muteBtn').onclick = () => {
  const t = v.currentTime, b = $('#muteBtn');
  if (muteStart === null) { muteStart = t; b.lastElementChild.textContent = 'End mute here'; return; }
  if (t - muteStart > .2) E.mutes.push({ s: muteStart, e: t });
  E.mutes.sort((x, y) => x.s - y.s); muteStart = null; b.lastElementChild.textContent = 'Mute my voice from here'; render();
};

async function recordOver(mu) {
  if (E.rec || E.exp) return;
  const { settings } = await chrome.storage.local.get('settings');
  let mic; try { mic = await navigator.mediaDevices.getUserMedia({ audio: micAudio(true, settings?.micDev) }); }
  catch (e) { return alert('Microphone unavailable: ' + e.message); }
  const r = new MediaRecorder(mic, { mimeType: mp4(true), audioBitsPerSecond: 192000 }), ch = [];
  r.ondataavailable = e => ch.push(e.data);
  r.onstop = () => {
    mic.getTracks().forEach(t => t.stop()); v.pause();
    mu.vo = new Blob(ch, { type: 'audio/mp4' }); mu.a = new Audio(URL.createObjectURL(mu.vo));
    E.rec = null; $('#recbar').hidden = true; render();
  };
  E.rec = { e: mu.e, stop: () => r.state !== 'inactive' && r.stop() };
  $('#recbar').hidden = false; v.currentTime = mu.s; r.start(); await v.play();
}
$('#stopvo').onclick = () => E?.rec?.stop();

// Export: trimmed video + mic (with muted ranges) + system audio + voiceovers.
// Voice and system audio are also saved as their own tracks, so an edited copy can be edited again.
const once = (el, ev, act) => new Promise((ok, no) => { el.addEventListener(ev, ok, { once: true }); el.addEventListener('error', () => no(new Error('part of the recording can’t be read')), { once: true }); act?.(); });
const trackName = (id, kind) => `${id}.${kind}.mp4`;

// The usual way: copies the picture and rebuilds the sound, much faster than playing the recording
async function exportFast({ id, m, urls, a, b, mutes, tracks, signal, progress }) {
  const files = {}, writers = []; let bad = null;
  for (const [k, n] of Object.entries(m.tracks)) files[k] = await getFile(n);
  if (urls.mix) files.mix = files.main;
  try {
    await fastExport({ files, a, b, mutes, progress, signal, open: kind => { const w = writer(tracks[kind] = trackName(id, kind), why => { bad = why; }); writers.push(w); return w; } });
  } finally { await Promise.all(writers.map(w => w.close())); if (bad) throw Object.assign(new Error(bad), { final: true }); }   // a full disk would stop the slow way too
}

// Fallback: plays the recording and records the result, so it takes as long as the video
async function exportRealtime({ id, urls, a, b, mutes, tracks, signal, progress }) {
  const xv = $('#xv'), out = [], els = [], voUrls = [];
  let ac, iv, halt; const halted = new Promise((_, no) => { halt = no; }); halted.catch(() => {});
  signal.throwIfAborted(); signal.addEventListener('abort', () => halt(signal.reason));
  // Anything that goes wrong, or Cancel, ends the wait
  const step = p => Promise.race([p, halted]);
  const finish = () => Promise.all(out.map(async x => { if (x.r.state !== 'inactive') x.r.stop(); await x.done; return x.w.close(); }));
  try {
    xv.hidden = false; xv.muted = true;
    await step(once(xv, 'loadedmetadata', () => { xv.src = urls.main; }));
    ac = new AudioContext({ sampleRate: 48000, latencyHint: 'playback' });
    const vos = mutes.filter(x => x.vo), mix = audioOut(ac), voice = urls.mic || vos.length ? audioOut(ac) : null, sys = urls.sys ? audioOut(ac) : null;
    const wire = (url, own) => { const el = new Audio(url), g = ac.createGain(); els.push(el); ac.createMediaElementSource(el).connect(g).connect(mix); if (own) g.connect(own); return [el, g]; };
    const mic = urls.mic && wire(urls.mic, voice), rest = [urls.sys && wire(urls.sys, sys), urls.mix && wire(urls.mix)].filter(Boolean);
    const synced = [mic, ...rest].filter(Boolean).map(x => x[0]);
    const vo = vos.map(mu => { const u = URL.createObjectURL(mu.vo); voUrls.push(u); return [mu, wire(u, voice)[0]]; });
    // Everything is loaded and in position before recording starts, so the tracks begin together
    await step(Promise.all(els.map(el => el.readyState > 3 || once(el, 'canplaythrough', () => { el.preload = 'auto'; el.load(); }))));
    if (a > .05) await step(Promise.all([xv, ...synced].map(el => once(el, 'seeked', () => { el.currentTime = a; }))));
    const mk = (kind, stream, audio) => {
      const name = trackName(id, kind); let w;
      const r = new MediaRecorder(stream, { mimeType: mp4(audio), audioBitsPerSecond: 192000, ...(audio ? {} : { videoBitsPerSecond: 8e6 }) });
      r.ondataavailable = e => e.data.size && w.write(e.data);
      r.onerror = e => halt(e.error || new Error('the recorder failed'));
      const done = new Promise(res => { r.onstop = res; });
      r.start(2000); w = writer(name, why => halt(new Error(why))); tracks[kind] = name; out.push({ r, w, done });
    };
    const setMute = t => { if (mic) mic[1].gain.value = inMute(t, mutes) ? 0 : 1; };
    setMute(a);   // before anything plays, so a muted start is silent from the first sample
    await step(ac.resume());
    mk('main', new MediaStream([...xv.captureStream().getVideoTracks(), ...mix.stream.getAudioTracks()]), false);
    if (voice) mk('mic', voice.stream, true);
    if (sys) mk('sys', sys.stream, true);
    await step(Promise.all([xv, ...synced].map(el => el.play())));
    await step(new Promise(end => {
      iv = setInterval(() => {
        const t = xv.currentTime;
        if (t >= b || xv.ended) return end();
        synced.forEach(el => syncTo(el, t));
        setMute(t);
        vo.forEach(([mu, el]) => voStep(t, true, mu, el));
        progress(Math.max(0, t - a));
      }, 20);
    }));
    clearInterval(iv); [xv, ...els].forEach(e => e.pause());
    const bad = (await finish()).find(Boolean); if (bad) throw new Error(bad);
  } catch (e) {
    clearInterval(iv); [xv, ...els].forEach(x => x.pause()); await finish().catch(() => {}); throw e;
  } finally { ac?.close(); voUrls.forEach(u => URL.revokeObjectURL(u)); xv.hidden = true; xv.removeAttribute('src'); xv.load(); }
}

$('#export').onclick = async () => {
  if (!E || E.rec || E.exp) return;
  if (!mp4()) return alert('This browser can’t record MP4.');
  const [a, b] = E.trim, { m, urls } = E, mutes = E.mutes.map(x => ({ ...x })), xb = $('#export'), prog = $('#prog'), abort = new AbortController();
  const id = Date.now().toString(36), tracks = {}; let release, note = '';
  const job = { id, m, urls, a, b, mutes, tracks, signal: abort.signal, progress: t => { prog.textContent = `Exporting ${fmt(t)} / ${fmt(b - a)}${note}`; } };
  E.exp = true; xb.disabled = true; $('#cancelExp').hidden = false; $('#cancelExp').onclick = () => abort.abort(); $('#dl').hidden = true; v.pause(); prog.textContent = 'Preparing…'; prog.dataset.how = 'fast';
  try {
    release = await hold(id);
    try { await exportFast(job); }
    catch (e) {
      if (abort.signal.aborted || e.final) throw e;
      console.warn('Fast export not possible, playing in real time instead:', e);
      await removeFiles(Object.values(tracks)); for (const k in tracks) delete tracks[k];
      note = '. This one plays in real time, so keep this tab visible.'; prog.dataset.how = 'realtime';
      await exportRealtime(job);
    }
    await meta.set({ id, title: m.title.replace(/( \(edited\))+$/, '') + ' (edited)', created: Date.now(), dur: b - a, status: 'done', tracks });
    prog.textContent = 'Done. Also saved to your library.';
    $('#dl').hidden = false; $('#dl').onclick = async () => save(await getFile(tracks.main), safe(m.title) + ' (edited).mp4');
  } catch (e) {
    await removeFiles(Object.values(tracks));
    prog.textContent = abort.signal.aborted ? 'Export cancelled.' : `Export failed: ${e.message}. Your original recording is unchanged.`;
  } finally {
    release?.(); if (E) E.exp = false; xb.disabled = false; $('#cancelExp').hidden = true;
  }
};
onbeforeunload = e => { if (E?.exp) e.preventDefault(); };

$('#back5').onclick = () => { v.currentTime = Math.max(0, v.currentTime - 5); };
$('#fwd5').onclick = () => { v.currentTime = Math.min(E?.dur || 0, v.currentTime + 5); };
addEventListener('keydown', e => {
  const tag = document.activeElement.tagName;
  if (!E || /^(INPUT|SELECT|TEXTAREA)$/.test(tag)) return;
  if (e.code === 'Space' && tag !== 'BUTTON') { e.preventDefault(); v.paused ? v.play() : v.pause(); }
  else if (e.key === 'i') $('#setIn').click(); else if (e.key === 'o') $('#setOut').click();
});
$('#close').onclick = () => window.close();
const id = new URLSearchParams(location.search).get('id');
chrome.storage.local.get('rec_' + id).then(r => r['rec_' + id] ? edit(r['rec_' + id]) : ($('#nf').hidden = false));
