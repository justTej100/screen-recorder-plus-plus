import test from 'node:test';
import assert from 'node:assert/strict';
import { launch, startRecording, stopRecording, recordings, inspect, openEditor, exportIt, sleep } from '../helpers/browser.mjs';

test('record, export, then edit the export again without losing sound, tracks or length', async t => {
  const b = await launch(t), p = await b.recorder();
  await startRecording(p); await sleep(5000); await stopRecording(p);
  assert.match(await p.text('#msg'), /^Saved/);
  let [m] = await recordings(p);
  assert.equal(m.status, 'done');
  for (const pass of ['first export', 'export of the export']) {
    const src = await inspect(p, m.tracks.main);
    assert.ok(src.dur > 3 && src.peak > .05, 'source is playable with sound: ' + JSON.stringify(src));
    const e = await openEditor(b, m.id);
    assert.match(await exportIt(e), /^Done/, pass);
    assert.equal(await e.run(`return $('#prog').dataset.how`), 'fast', pass);
    const [x] = await recordings(p);
    assert.notEqual(x.id, m.id);
    assert.deepEqual(Object.keys(x.tracks).sort(), ['main', 'mic', 'sys'], pass);
    for (const f of Object.values(x.tracks)) {
      const got = await inspect(p, f);
      assert.ok(got.peak > .05, `${pass}: ${f} has sound`);
      assert.ok(Math.abs(got.dur - src.dur) < .15, `${pass}: ${f} is ${got.dur}s, expected ${src.dur}s`);
    }
    m = x; await e.close();
  }
  assert.deepEqual(b.errors, []);
});
