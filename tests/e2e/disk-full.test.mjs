import test from 'node:test';
import assert from 'node:assert/strict';
import { launch, startRecording, stopRecording, recordings, inspect, openEditor, exportIt, sleep } from '../helpers/browser.mjs';

// Each writer (one worker per file) runs out of space on its 4th write
const worker = `{ const P = FileSystemSyncAccessHandle.prototype, w = P.write; let n = 0; P.write = function (...a) { if (++n > 3) throw new DOMException('full', 'QuotaExceededError'); return w.apply(this, a); }; }`;

test('a full disk stops the recording, says why and keeps what was saved', async t => {
  const b = await launch(t, { worker }), p = await b.recorder();
  await startRecording(p);
  await p.until(`$('#ctl').hidden`, 'recording to stop by itself', 25000);
  assert.match(await p.text('#msg'), /stopped early.*full/);
  const [m] = await recordings(p);
  assert.equal(m.status, 'done');
  assert.ok((await inspect(p, m.tracks.main)).dur > 1, 'the saved part plays');
  await startRecording(p); await sleep(1000); await stopRecording(p);   // the recorder is usable again
  assert.deepEqual(b.errors, []);
});
