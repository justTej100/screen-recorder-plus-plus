import test from 'node:test';
import assert from 'node:assert/strict';
import { launch, startRecording, stopRecording, recordings, openEditor, exportIt, sleep } from '../helpers/browser.mjs';

// The "screen" shows a counter as 10 black or white squares, and beeps once a second
const before = `if (navigator.mediaDevices) navigator.mediaDevices.getDisplayMedia = async () => {
  const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = 640; c.height = 360; const t0 = performance.now();
  const draw = () => { const n = Math.floor((performance.now() - t0) / 40); g.fillStyle = '#275'; g.fillRect(0, 0, 640, 360); for (let i = 0; i < 10; i++) { g.fillStyle = n >> i & 1 ? '#fff' : '#000'; g.fillRect(i * 64, 100, 64, 100); } };
  draw(); setInterval(draw, 10);
  const ac = new AudioContext(), o = new OscillatorNode(ac, { frequency: 880 }), v = new GainNode(ac, { gain: 0 }), out = ac.createMediaStreamDestination(); o.connect(v).connect(out); o.start();
  for (let i = 0; i < 60; i++) { v.gain.setValueAtTime(.5, i + .5); v.gain.setValueAtTime(0, i + .6); }
  return new MediaStream([...c.captureStream(30).getVideoTracks(), ...out.stream.getAudioTracks()]); };`;

test('a trimmed fast export shows the right frames and stays in sync, also when trimmed twice', async t => {
  const b = await launch(t, { before }), p = await b.recorder();
  await p.run(`$('#mic').value = 'off'`);
  await startRecording(p); await sleep(9000); await stopRecording(p);
  const load = name => p.run(`
    const f = await (await (await navigator.storage.getDirectory()).getFileHandle('${name}')).getFile(), v = window.__v = document.createElement('video');
    v.muted = true; v.src = URL.createObjectURL(f); await new Promise((ok, no) => { v.onloadeddata = ok; v.onerror = () => no(new Error('not playable')); });
    const d = (await new OfflineAudioContext(1, 48000, 48000).decodeAudioData(await f.arrayBuffer())).getChannelData(0), beeps = []; let quiet = 9e9;
    for (let i = 0; i < d.length; i++) { if (Math.abs(d[i]) > .1) { if (quiet > 14400) beeps.push(i / 48000); quiet = 0; } else quiet++; }
    return { beeps, dur: v.duration };`);
  const counter = at => p.run(`
    const v = window.__v; v.currentTime = ${at}; await new Promise(r => v.onseeked = r);
    const c = document.createElement('canvas'); c.width = 640; c.height = 360; const g = c.getContext('2d'); g.drawImage(v, 0, 0);
    let n = 0; for (let i = 0; i < 10; i++) if (g.getImageData(i * 64 + 32, 150, 1, 1).data[1] > 128) n |= 1 << i; return n;`);
  let [m] = await recordings(p), offset = 0; const m0 = m, original = await load(m.tracks.main), truth = {};
  const times = [.05, .4, .9, 1.4, 2, 2.6, 3.1, 3.6];
  for (const [pass, start, end] of [['trimmed once', 1.3, 7.2], ['trimmed twice', .7, 5]]) {
    const e = await openEditor(b, m.id), seek = s => e.run(`const v = $('#v'); v.currentTime = ${s}; await new Promise(r => v.addEventListener('seeked', r, { once: true }));`);
    await seek(end); await e.click('#setOut'); await seek(start); await e.click('#setIn');
    assert.match(await exportIt(e), /^Done/); assert.equal(await e.run(`return $('#prog').dataset.how`), 'fast'); await e.close();
    offset += start;
    await load(m0.tracks.main); for (const x of times) truth[x] = await counter(offset + x);
    [m] = await recordings(p); const got = await load(m.tracks.main);
    assert.ok(Math.abs(got.dur - (end - start)) < .06, `${pass}: length ${got.dur}`);
    for (const x of times) { const n = await counter(x); assert.ok(Math.abs(n - truth[x]) <= 1, `${pass}: frame at ${x}s is ${n}, expected ${truth[x]}`); }
    const want = original.beeps.map(x => x - offset).filter(x => x > .15 && x < end - start - .15), have = got.beeps.filter(x => x > .15 && x < end - start - .15);
    assert.equal(have.length, want.length, pass + ': beeps');
    have.forEach((x, i) => assert.ok(Math.abs(x - want[i]) < .03, `${pass}: beep at ${x}s, expected ${want[i]}s`));
  }
  assert.deepEqual(b.errors, []);
});
