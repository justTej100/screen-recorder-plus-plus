export const fmt = t => { t = Math.floor(t); const h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60); return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(t % 60).padStart(2, '0'); };
export const root = () => navigator.storage.getDirectory();
export const getFile = async n => (await (await root()).getFileHandle(n)).getFile();
export const mp4 = audio => (audio
  ? ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4']
  : ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4']
).find(t => MediaRecorder.isTypeSupported(t));
export const save = (blob, name) => {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
};
// onError is called once if a write fails. close() always resolves, with the error text if there was one.
export function writer(name, onError = () => {}) {
  const w = new Worker('worker.js'); let p = Promise.resolve(), error, closed; const waiting = [];
  const fail = e => { if (!error) { error = e; waiting.splice(0).forEach(([, no]) => no(new Error(e))); onError(e); } };
  const done = new Promise(r => { closed = r; });
  w.onmessage = ({ data }) => { if (data.t === 'ok') waiting.shift()?.[0](); if (data.t === 'error') fail(data.error); if (data.t === 'closed') closed(); };
  w.onerror = e => { fail(e.message || 'the file writer stopped'); closed(); };
  w.postMessage({ t: 'open', name });
  return {
    write(blob) { p = p.then(async () => { if (error) return; const buf = await blob.arrayBuffer(); w.postMessage({ t: 'w', name, buf }, [buf]); }).catch(e => fail(e.message)); },
    writeAt: (buf, at) => error ? Promise.reject(new Error(error)) : new Promise((ok, no) => { waiting.push([ok, no]); w.postMessage({ t: 'w', name, buf, at }, [buf]); }),
    async close() { await p; w.postMessage({ t: 'close', name }); await done; w.terminate(); return error; }
  };
}
// A recording or export holds a lock named after its id until its details are saved. The browser drops the lock if the tab
// closes or crashes, so other tabs can tell a file that is being written from one that was abandoned.
export const hold = id => new Promise((ok, no) => { navigator.locks.request('rec:' + id, () => new Promise(release => ok(release))).catch(no); });
export const heldIds = async () => new Set((await navigator.locks.query()).held.map(l => l.name).filter(n => n.startsWith('rec:')).map(n => n.slice(4)));
export const removeFiles = async names => { const r = await root(); for (const n of names) await r.removeEntry(n).catch(() => {}); };
// Delete files no recording points to. The order matters: files, then locks, then details, so one that is just finishing is never deleted.
export async function sweep() {
  const names = []; for await (const n of (await root()).keys()) names.push(n);
  const held = await heldIds(), used = new Set((await meta.all()).flatMap(m => Object.values(m.tracks)));
  await removeFiles(names.filter(n => !used.has(n) && !held.has(n.split('.')[0])));
}
export const micAudio = (noiseSuppression, deviceId) => ({ echoCancellation: false, noiseSuppression, autoGainControl: false, channelCount: 1, sampleRate: 48000, ...(deviceId ? { deviceId } : {}) });
// An audio destination that always carries samples. Without any input, the MP4 recorder gets no audio and cuts the video short.
export const audioOut = ctx => { const d = ctx.createMediaStreamDestination(), z = new ConstantSourceNode(ctx, { offset: 0 }); z.connect(d); z.start(); return d; };
// Largest centred box with the source's shape, so a resized window gets black bars instead of being stretched
export const fit = (sw, sh, W, H) => { const k = Math.min(W / sw, H / sh), w = sw * k, h = sh * k; return [(W - w) / 2, (H - h) / 2, w, h]; };
// Keep an audio element on the video's clock: jump if it is far off, otherwise speed up or slow down slightly
export const syncRate = drift => Math.abs(drift) > .3 ? null : Math.abs(drift) > .03 ? 1 - Math.max(-.1, Math.min(.1, drift)) : 1;
export const syncTo = (el, t) => {
  if (el.seeking) return;
  const r = syncRate(el.currentTime - t);
  if (r === null) { el.playbackRate = 1; el.currentTime = t; } else if (el.playbackRate !== r) el.playbackRate = r;
};
export const meta = {
  all: async () => Object.entries(await chrome.storage.local.get(null)).filter(([k]) => k.startsWith('rec_')).map(x => x[1]).sort((a, b) => b.created - a.created),
  set: m => chrome.storage.local.set({ ['rec_' + m.id]: m }),
  del: id => chrome.storage.local.remove('rec_' + id)
};
