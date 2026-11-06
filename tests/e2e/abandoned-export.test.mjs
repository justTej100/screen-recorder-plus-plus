import test from 'node:test';
import assert from 'node:assert/strict';
import { launchChrome, sleep } from '../helpers/chrome.mjs';
import {
  getNewestRecording,
  getRecordings,
  getStoredFiles,
  getTrackFiles,
  openEditor,
  openRecorder,
  REMOVE_SOUND_ENCODER,
  startRecording,
  stopRecording,
  waitForExportText,
  waitUntilReady,
} from '../helpers/extension.mjs';

// Uses the real-time export, because the fast one is over too soon to interrupt.
test('closing the editor during an export leaves no files behind', async (t) => {
  const chrome = await launchChrome(t, { pageSetup: REMOVE_SOUND_ENCODER });
  const recorder = await openRecorder(chrome);
  await startRecording(recorder);
  await sleep(6000);
  await stopRecording(recorder);
  const recording = await getNewestRecording(recorder);

  const editor = await openEditor(chrome, recording);
  await editor.click('#export');
  await waitForExportText(editor, 'Exporting 0:01');
  await editor.close();
  await sleep(1500);

  await recorder.reload(); // the recorder deletes unused files when it opens
  await sleep(1000);
  await waitUntilReady(recorder);
  await sleep(1000);
  assert.deepEqual(await getStoredFiles(recorder), getTrackFiles(recording));
  const recordings = await getRecordings(recorder);
  assert.equal(recordings.length, 1);

  await recorder.run(`window.confirm = () => true; find('#clearAll').click();`);
  await sleep(1000);
  assert.deepEqual(await getStoredFiles(recorder), [], 'Clear All removes everything');
});
