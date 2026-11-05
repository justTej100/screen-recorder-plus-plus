import test from 'node:test';
import assert from 'node:assert/strict';
import { launch, startRecording, stopRecording, recordings, files, openEditor, sleep } from '../helpers/browser.mjs';

// Uses the real-time export (no sound encoder), because the fast one is over too soon to interrupt
test('cancelling an export deletes its files, and cleaning up never touches a running one', async t => {
  const b = await launch(t, { before: 'delete window.AudioEncoder' }), p = await b.recorder();
  await startRecording(p); await sleep(6000); await stopRecording(p);
  const [m] = await recordings(p), mine = Object.values(m.tracks).sort(), names = async () => Object.keys(await files(p)).sort();
  assert.deepEqual(await names(), mine);

  const e = await openEditor(b, m.id);
  await e.click('#export'); await e.until(`$('#prog').textContent.startsWith('Exporting 0:01')`);
  await p.run(`await (await import('./shared.js')).sweep()`);
  assert.ok((await names()).length > mine.length, 'cleaning up leaves a running export alone');
  await e.click('#cancelExp'); await e.until(`$('#prog').textContent === 'Export cancelled.' && !$('#export').disabled`);
  assert.deepEqual(await names(), mine, 'after Cancel');
});
