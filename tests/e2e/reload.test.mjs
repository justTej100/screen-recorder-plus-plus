import test from 'node:test';
import assert from 'node:assert/strict';
import { launchChrome, sleep } from '../helpers/chrome.mjs';
import {
  getNewestRecording,
  inspectFile,
  openRecorder,
  startRecording,
} from '../helpers/extension.mjs';

const TOOLBAR_TITLE = `(await chrome.action.getTitle({}))`;

test('reloading while recording resets the icon and keeps the recording', async (t) => {
  const chrome = await launchChrome(t);
  const recorder = await openRecorder(chrome);
  await startRecording(recorder);
  await recorder.waitUntil(`${TOOLBAR_TITLE}.startsWith('Recording')`);

  // Opening a second recorder tab must not reset the icon.
  const secondRecorder = await openRecorder(chrome);
  await secondRecorder.waitUntil(`find('#lib').textContent.includes('Recording now')`);
  assert.match(await secondRecorder.run(`return ${TOOLBAR_TITLE}`), /^Recording/);
  await secondRecorder.close();

  await sleep(11000);
  await recorder.reload();
  await recorder.waitUntil(`find('#lib').textContent.includes('recovered')`);
  await recorder.waitUntil(`${TOOLBAR_TITLE} === 'Record'`, 'the icon to reset');

  const recording = await getNewestRecording(recorder);
  const main = await inspectFile(recorder, recording.tracks.main);
  assert.ok(main.length > 5, `only ${main.length}s were recovered`);
  assert.ok(main.peak > 0.05, 'the recovered part has sound');
});
