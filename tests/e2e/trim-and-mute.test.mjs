import test from 'node:test';
import assert from 'node:assert/strict';
import { launch, startRecording, stopRecording, recordings, inspect, openEditor, exportIt, sleep } from '../helpers/browser.mjs';

test('trim and mute are applied to the export', async t => {
  const b = await launch(t), p = await b.recorder();
  await startRecording(p); await sleep(5000); await stopRecording(p);
  const [m] = await recordings(p);
  const e = await openEditor(b, m.id);
  const seek = s => e.run(`const v = $('#v'); await new Promise(r => { v.onseeking = r; v.currentTime = ${s}; }); while (v.seeking) await new Promise(r => setTimeout(r, 30));`);
  await seek(1); await e.click('#setIn'); await e.click('#muteBtn');
  await seek(3); await e.click('#setOut'); await e.click('#muteBtn');
  assert.match(await exportIt(e), /^Done/);
  const [x] = await recordings(p), main = await inspect(p, x.tracks.main), mic = await inspect(p, x.tracks.mic), sys = await inspect(p, x.tracks.sys);
  assert.ok(Math.abs(main.dur - 2) < .8, 'trimmed to 2s, got ' + main.dur);
  assert.ok(sys.peak > .05, 'system sound kept'); assert.ok(mic.peak < .02, 'voice muted, peak ' + mic.peak);
  assert.deepEqual(b.errors, []);
});
