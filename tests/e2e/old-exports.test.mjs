import test from 'node:test';
import assert from 'node:assert/strict';
import { launch, startRecording, stopRecording, recordings, inspect, openEditor, exportIt, sleep } from '../helpers/browser.mjs';

test('copies exported by 0.1.0, which have only a mixed track, keep their sound', async t => {
  const b = await launch(t), p = await b.recorder();
  await startRecording(p); await sleep(4000); await stopRecording(p);
  const [m] = await recordings(p);
  await p.run(`await chrome.storage.local.set({ rec_old: { ...${JSON.stringify(m)}, id: 'old', created: 1, tracks: { main: '${m.tracks.main}' } } })`);
  const e = await openEditor(b, 'old');
  assert.match(await exportIt(e), /^Done/);
  assert.ok((await inspect(p, (await recordings(p))[0].tracks.main)).peak > .05, 'old copy keeps its sound');
  assert.deepEqual(b.errors, []);
});
