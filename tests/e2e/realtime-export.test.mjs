import test from 'node:test';
import assert from 'node:assert/strict';
import { launch, startRecording, stopRecording, recordings, inspect, openEditor, exportIt, sleep } from '../helpers/browser.mjs';

// Without a sound encoder the fast export can't run, so the editor has to fall back to playing the recording.
// Also keeps the audio elements the editor makes, so their timing can be compared with the video
const before = `{ const A = Audio; delete window.AudioEncoder; window.__aud = []; window.Audio = function (u) { const a = new A(u); __aud.push(a); return a; }; }`;

test('when the fast export is not possible, it falls back to real time, in sync', async t => {
  const b = await launch(t, { before }), p = await b.recorder();
  await startRecording(p); await sleep(5000); await stopRecording(p);
  assert.match(await p.text('#msg'), /^Saved/);
  let [m] = await recordings(p);
  assert.equal(m.status, 'done');
  for (const pass of ['fallback']) {
    const src = await inspect(p, m.tracks.main);
    assert.ok(src.dur > 3 && src.peak > .05, 'source is playable with sound: ' + JSON.stringify(src));
    const e = await openEditor(b, m.id);
    await e.click('#export'); await e.until(`$('#prog').textContent.startsWith('Exporting 0:02')`);
    const drift = await e.run(`const x = $('#xv'); return Math.max(...__aud.filter(a => !a.paused).map(a => Math.abs(a.currentTime - x.currentTime)))`);
    assert.ok(drift < .15, `${pass}: sound is ${drift}s away from the video`);
    await e.until(`$('#prog').textContent.startsWith('Done')`, pass);
    assert.equal(await e.run(`return $('#prog').dataset.how`), 'realtime');
    const [x] = await recordings(p);
    assert.notEqual(x.id, m.id);
    assert.deepEqual(Object.keys(x.tracks).sort(), ['main', 'mic', 'sys'], pass);
    for (const f of Object.values(x.tracks)) {
      const got = await inspect(p, f);
      assert.ok(got.peak > .05, `${pass}: ${f} has sound`);
      assert.ok(Math.abs(got.dur - src.dur) < .8, `${pass}: ${f} is ${got.dur}s, expected ${src.dur}s`);
    }
    m = x; await e.close();
  }
  assert.deepEqual(b.errors, []);
});
