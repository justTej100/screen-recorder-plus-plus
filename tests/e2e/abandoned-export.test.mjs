import test from 'node:test';
import assert from 'node:assert/strict';
import { launch, startRecording, stopRecording, recordings, files, openEditor, sleep } from '../helpers/browser.mjs';

// Uses the real-time export (no sound encoder), because the fast one is over too soon to interrupt
test('closing the editor mid-export leaves no files behind, and Clear All removes everything', async t => {
  const b = await launch(t, { before: 'delete window.AudioEncoder' }), p = await b.recorder();
  await startRecording(p); await sleep(6000); await stopRecording(p);
  const [m] = await recordings(p), mine = Object.values(m.tracks).sort(), names = async () => Object.keys(await files(p)).sort();
  assert.deepEqual(await names(), mine);

  const e = await openEditor(b, m.id);
  await e.click('#export'); await e.until(`$('#prog').textContent.startsWith('Exporting 0:01')`);
  await e.close(); await sleep(1500);
  await p.cmd('Page.reload'); await sleep(2500);
  assert.deepEqual(await names(), mine, 'after closing the editor mid-export');
  assert.equal((await recordings(p)).length, 1);

  await p.run(`window.confirm = () => true; $('#clearAll').click()`); await sleep(1000);
  assert.deepEqual(await names(), [], 'after Clear All');
});
