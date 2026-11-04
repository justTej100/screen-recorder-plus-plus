import test from 'node:test';
import assert from 'node:assert/strict';
import { launch, startRecording, stopRecording, recordings, inspect, sleep } from '../helpers/browser.mjs';

// A silent "window" of 800x600 with a 200x200 red square, resized to 800x300 by __resize()
const before = `if (navigator.mediaDevices) navigator.mediaDevices.getDisplayMedia = async () => {
  const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = 800; c.height = 600;
  const draw = () => { g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#f00'; g.fillRect(50, 50, 200, 200); };
  draw(); setInterval(draw, 40); window.__resize = () => { c.height = 300; draw(); }; return c.captureStream(30); };`;

test('resizing the shared window does not stretch the picture, and silent recordings keep their length', async t => {
  const b = await launch(t, { before }), p = await b.recorder();
  await p.run(`$('#mic').value = 'off'`);
  await startRecording(p); await sleep(2500); await p.run(`__resize()`); await sleep(3500); await stopRecording(p);
  const [m] = await recordings(p), info = await inspect(p, m.tracks.main);
  assert.ok(info.dur > 4.5, 'length ' + info.dur); assert.deepEqual([info.w, info.h], [800, 600]);
  const square = at => p.run(`
    const f = await (await (await navigator.storage.getDirectory()).getFileHandle('${m.tracks.main}')).getFile(), v = document.createElement('video');
    v.muted = true; v.src = URL.createObjectURL(f); await new Promise(r => v.onloadeddata = r); v.currentTime = ${at}; await new Promise(r => v.onseeked = r);
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; const g = c.getContext('2d'); g.drawImage(v, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data; let l = 1e9, r = 0, t = 1e9, b = 0;
    for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) { const i = (y * c.width + x) * 4; if (d[i] > 180 && d[i + 1] < 90 && d[i + 2] < 90) { l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y); } }
    return [r - l + 1, b - t + 1];`);
  for (const at of [1, info.dur - .5]) for (const side of await square(at)) assert.ok(Math.abs(side - 200) < 12, `square side is ${side} at ${at}s`);
});
