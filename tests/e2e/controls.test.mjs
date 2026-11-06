import test from 'node:test';
import assert from 'node:assert/strict';
import { launchChrome, sleep } from '../helpers/chrome.mjs';
import {
  getNewestRecording,
  getRecordings,
  getStoredFiles,
  getTrackFiles,
  openRecorder,
  startRecording,
  waitUntilStopped,
} from '../helpers/extension.mjs';

const CONTROLS = 'documentPictureInPicture.window.document';
const STATUS = `${CONTROLS}.getElementById('status').textContent`;

test('the floating controls pause, resume, restart, cancel and stop', async (t) => {
  const chrome = await launchChrome(t);
  const recorder = await openRecorder(chrome);

  function press(command) {
    return recorder.run(`${CONTROLS}.querySelector('[data-command="${command}"]').click()`);
  }

  // The toolbar button uses this to find the open recorder tab.
  const tabCount = await recorder.run(
    `const tabs = await chrome.tabs.query({ url: location.href }); return tabs.length;`,
  );
  assert.equal(tabCount, 1);

  await startRecording(recorder);
  await recorder.waitUntil(`${STATUS} === 'REC'`);
  await press('pause');
  await recorder.waitUntil(`${STATUS} === 'PAUSED'`);
  const timeWhenPaused = await recorder.getText('#big');
  await sleep(1500);
  assert.equal(await recorder.getText('#big'), timeWhenPaused, 'the timer stands still');
  await press('pause');
  await recorder.waitUntil(`${STATUS} === 'REC'`);

  // Restart needs a second click.
  const firstTake = await getNewestRecording(recorder);
  await press('restart');
  const afterOneClick = await getNewestRecording(recorder);
  assert.equal(afterOneClick.id, firstTake.id);
  await press('restart');
  await recorder.waitUntil(`find('#msg').textContent === 'Started over.'`);
  const recordings = await getRecordings(recorder);
  const secondTake = recordings[0];
  assert.equal(recordings.length, 1, 'the first take is gone');
  assert.notEqual(secondTake.id, firstTake.id);

  await sleep(1000);
  await press('stop');
  await waitUntilStopped(recorder);
  const isWindowOpen = await recorder.run(`return documentPictureInPicture.window !== null`);
  assert.equal(isWindowOpen, false, 'the floating window closes');

  await startRecording(recorder);
  await press('cancel');
  await press('cancel');
  await recorder.waitUntil(`find('#msg').textContent === 'Recording discarded.'`);
  assert.deepEqual(await getStoredFiles(recorder), getTrackFiles(secondTake));
  assert.deepEqual(chrome.pageErrors, []);
});
