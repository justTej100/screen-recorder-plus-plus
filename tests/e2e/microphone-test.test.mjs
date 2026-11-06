import test from 'node:test';
import assert from 'node:assert/strict';
import { launchChrome } from '../helpers/chrome.mjs';
import { openRecorder } from '../helpers/extension.mjs';

test('the microphone test records, plays back and can be stopped', async (t) => {
  const chrome = await launchChrome(t);
  const recorder = await openRecorder(chrome);
  await recorder.click('#navSet');
  await recorder.click('#testRec');
  await recorder.waitUntil(`find('#testMsg').textContent.startsWith('Recording…')`);
  await recorder.waitUntil(`find('#testPlay').textContent === 'Stop'`, 'playback to start');
  await recorder.waitUntil(`parseFloat(find('#testLvl').style.width) > 0`, 'the meter to move');
  await recorder.click('#testPlay');
  assert.equal(await recorder.getText('#testPlay'), 'Play back');
  assert.deepEqual(chrome.pageErrors, []);
});
