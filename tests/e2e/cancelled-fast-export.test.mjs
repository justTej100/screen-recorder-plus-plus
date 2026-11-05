import test from 'node:test';
import assert from 'node:assert/strict';
import { launch, startRecording, stopRecording, recordings, files, openEditor, exportIt, sleep } from '../helpers/browser.mjs';

// Slows down the export's writes so there is time to press Cancel
const worker = `{ const send = postMessage.bind(self); self.postMessage = m => m?.t === 'ok' ? setTimeout(send, 1500, m) : send(m); }`;

test('a fast export can be cancelled, leaves nothing behind and works again', async t => {
  const b = await launch(t, { worker }), p = await b.recorder();
  await startRecording(p); await sleep(3000); await stopRecording(p);
  const [m] = await recordings(p), e = await openEditor(b, m.id);
  await e.click('#export'); await e.until(`$('#prog').textContent.startsWith('Exporting')`); await e.click('#cancelExp');
  await e.until(`$('#prog').textContent === 'Export cancelled.' && !$('#export').disabled`);
  assert.deepEqual(Object.keys(await files(p)).sort(), Object.values(m.tracks).sort());
  assert.match(await exportIt(e), /^Done/);
  assert.equal(await e.run(`return $('#prog').dataset.how`), 'fast');
  assert.deepEqual(b.errors, []);
});
