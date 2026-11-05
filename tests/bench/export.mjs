// Times exports of long recordings through the real editor: npm run bench -- 20 120
// A 30-second recording of a busy 1080p screen is repeated to reach each length. Add "realtime" to time the fallback,
// or "hidden" to export with the editor in a background tab. Needs about 8 GB of free disk space per hour of video.
import os from 'node:os';
import { launch, startRecording, stopRecording, recordings, files, inspect, openEditor, sleep } from '../helpers/browser.mjs';

const args = process.argv.slice(2), realtime = args.includes('realtime'), hidden = args.includes('hidden'), lengths = args.map(Number).filter(Boolean);
const before = `${realtime ? 'delete window.AudioEncoder;' : ''} if (navigator.mediaDevices) { const real = navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices); navigator.mediaDevices.getDisplayMedia = async x => {
  const c = document.createElement('canvas'), g = c.getContext('2d', { alpha: false }), n = document.createElement('canvas'); c.width = 1920; c.height = 1080; n.width = 480; n.height = 270;
  const ng = n.getContext('2d'), px = ng.createImageData(480, 270); for (let i = 0; i < px.data.length; i++) px.data[i] = i % 4 === 3 ? 255 : Math.random() * 255; ng.putImageData(px, 0, 0);
  setInterval(() => { const t = performance.now() / 20; for (let y = 0; y < 5; y++) for (let x = 0; x < 5; x++) g.drawImage(n, x * 480 - t * (y + 1) % 480, y * 270 - t % 270); }, 30);
  return new MediaStream([...c.captureStream(30).getVideoTracks(), ...(await real(x)).getAudioTracks()]); }; }`;

const cleanup = [], t = { after: f => cleanup.push(f) };
try {
  const b = await launch(t, { before }), p = await b.recorder();
  await startRecording(p); await sleep(31000); await stopRecording(p);
  const [clip] = await recordings(p);
  console.log(`${os.cpus()[0].model.trim()}, ${Math.round(os.totalmem() / 2 ** 30)} GB memory, ${await p.run(`return navigator.userAgent.match(/Chrome\\/[\\d]+/)[0]`)}`);
  for (const minutes of lengths.length ? lengths : [20]) {
    await p.run(`
      const MB = await import('./vendor/mediabunny.js'), { getFile, writer, meta } = await import('./shared.js'), clip = ${JSON.stringify(clip)}, tracks = {};
      let seg;
      for (const [kind, file] of Object.entries(clip.tracks)) {
        const input = new MB.Input({ source: new MB.BlobSource(await getFile(file)), formats: [MB.MP4] }), v = kind === 'main' ? await input.getPrimaryVideoTrack() : null, a = await input.getPrimaryAudioTrack();
        const read = async tr => { const o = []; if (tr) for await (const x of new MB.EncodedPacketSink(tr).packets()) o.push(x); return o; };
        const vp = await read(v), ap = await read(a); if (v) seg = vp.filter(x => x.type === 'key').at(-1).timestamp;
        const w = writer(tracks[kind] = 'bench${minutes}.' + kind + '.mp4'), out = new MB.Output({ format: new MB.Mp4OutputFormat({ fastStart: false }), target: new MB.StreamTarget(new WritableStream({ write: c => w.writeAt(c.data.slice().buffer, c.position) }), { chunked: true, chunkSize: 4 << 20 }) });
        const vs = v && new MB.EncodedVideoPacketSource('avc'), as = new MB.EncodedAudioPacketSource(a.codec); if (v) out.addVideoTrack(vs); out.addAudioTrack(as); await out.start();
        const vc = v && { decoderConfig: await v.getDecoderConfig() }, ac = { decoderConfig: await a.getDecoderConfig() };
        for (let at = 0; at < ${minutes * 60}; at += seg) {
          for (const x of vp) if (x.timestamp < seg) await vs.add(x.clone({ timestamp: x.timestamp + at }), vc);
          for (const x of ap) if (x.timestamp < seg) await as.add(x.clone({ timestamp: Math.max(0, x.timestamp) + at }), ac);
        }
        await out.finalize(); const bad = await w.close(); if (bad) throw new Error(bad); input.dispose();
      }
      await meta.set({ ...clip, id: 'bench${minutes}', title: 'Bench', tracks });`);
    const e = await openEditor(b, 'bench' + minutes), size = (await files(p))[`bench${minutes}.main.mp4`];
    // Trim both ends off a key frame and mute one minute-long section (or less)
    const seek = s => e.run(`const v = $('#v'); v.currentTime = ${s}; await new Promise(r => v.addEventListener('seeked', r, { once: true }));`), end = minutes * 60;
    await seek(end * .3); await e.click('#muteBtn'); await seek(end * .3 + Math.min(60, end * .2)); await e.click('#muteBtn');
    await seek(1.3); await e.click('#setIn'); await seek(end - 1.3); await e.click('#setOut');
    const start = performance.now(); await e.click('#export'); if (hidden) await p.front();
    const seen = await e.run(`return document.visibilityState`);
    await e.until(`/^(Done|Export failed)/.test($('#prog').textContent)`, 'the export', 3 * 3600e3);
    const took = (performance.now() - start) / 1000, how = await e.run(`return $('#prog').dataset.how`), [x] = (await recordings(p)), out = (await files(p))[x.tracks.main];
    const played = await p.run(`const { getFile } = await import('./shared.js'), v = document.createElement('video'); v.src = URL.createObjectURL(await getFile('${x.tracks.main}')); await new Promise((ok, no) => { v.onloadedmetadata = ok; v.onerror = no; }); v.currentTime = v.duration * .9; await new Promise(r => v.onseeked = r); return v.duration;`);
    console.log(`${minutes} min, ${(size / 1e9).toFixed(2)} GB in, ${(out / 1e9).toFixed(2)} GB out: ${how} export (${seen} tab) took ${took.toFixed(1)}s, ${((end - 2.6) / took).toFixed(1)}x real time, result plays for ${played.toFixed(1)}s. ${await e.text('#prog')}`);
    await e.close(); await p.run(`window.confirm = () => true; const { removeFiles, meta } = await import('./shared.js'); for (const m of [${JSON.stringify(x)}, { id: 'bench${minutes}', tracks: { a: 'bench${minutes}.main.mp4', b: 'bench${minutes}.mic.mp4', c: 'bench${minutes}.sys.mp4' } }]) { await removeFiles(Object.values(m.tracks)); await meta.del(m.id); }`);
  }
} finally { for (const f of cleanup) await f(); }
process.exit();
