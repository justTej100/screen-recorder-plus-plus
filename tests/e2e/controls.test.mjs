import test from 'node:test';
import assert from 'node:assert/strict';
import { launch, startRecording, recordings, files, sleep } from '../helpers/browser.mjs';

const pip = `documentPictureInPicture.window?.document`;

test('floating controls pause, resume, restart, cancel and stop', async t => {
  const b = await launch(t), p = await b.recorder();
  const press = c => p.run(`${pip}.querySelector('[data-c="${c}"]').click()`), st = `${pip}?.getElementById('pst').textContent`;
  assert.equal(await p.run(`return (await chrome.tabs.query({ url: location.href })).length`), 1, 'the toolbar button can find the recorder tab');
  await startRecording(p); await p.until(st + ` === 'REC'`);
  await press('pause'); await p.until(st + ` === 'PAUSED'`);
  const at = await p.text('#big'); await sleep(1500); assert.equal(await p.text('#big'), at, 'timer stands still while paused');
  await press('pause'); await p.until(st + ` === 'REC'`);
  const [first] = await recordings(p);
  await press('restart'); assert.equal((await recordings(p))[0].id, first.id, 'restart needs a second click');
  await press('restart'); await p.until(`$('#msg').textContent === 'Started over.'`);
  const list = await recordings(p); assert.equal(list.length, 1); assert.notEqual(list[0].id, first.id);
  await sleep(1000); await press('stop'); await p.until(`$('#ctl').hidden`);
  assert.equal(await p.run(`return !!${pip}`), false, 'floating window closes');
  await startRecording(p); await press('cancel'); await press('cancel'); await p.until(`$('#msg').textContent === 'Recording discarded.'`);
  assert.deepEqual(Object.keys(await files(p)).sort(), Object.values(list[0].tracks).sort(), 'only the kept take has files');
  assert.deepEqual(b.errors, []);
});
