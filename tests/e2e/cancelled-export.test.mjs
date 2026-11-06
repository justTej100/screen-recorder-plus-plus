import test from 'node:test';
import assert from 'node:assert/strict';
import { launchChrome, sleep } from '../helpers/chrome.mjs';
import {
  getNewestRecording,
  getStoredFiles,
  getTrackFiles,
  openEditor,
  openRecorder,
  REMOVE_SOUND_ENCODER,
  startRecording,
  stopRecording,
  waitForExportText,
} from '../helpers/extension.mjs';

// Uses the real-time export, because the fast one is over too soon to interrupt.
test('cancelling an export deletes its files, and cleaning up leaves a running one alone', async (t) => {
  const chrome = await launchChrome(t, { pageSetup: REMOVE_SOUND_ENCODER });
  const recorder = await openRecorder(chrome);
  await startRecording(recorder);
  await sleep(6000);
  await stopRecording(recorder);
  const recording = await getNewestRecording(recorder);
  const originalFiles = getTrackFiles(recording);
  assert.deepEqual(await getStoredFiles(recorder), originalFiles);

  const editor = await openEditor(chrome, recording);
  await editor.click('#export');
  await waitForExportText(editor, 'Exporting 0:01');
  await recorder.run(`
    const { deleteUnusedFiles } = await import('/util/recordings.js');
    await deleteUnusedFiles();
  `);
  const filesDuringExport = await getStoredFiles(recorder);
  assert.ok(filesDuringExport.length > originalFiles.length, 'the running export keeps its files');

  await editor.click('#cancelExp');
  await waitForExportText(editor, 'Export cancelled.');
  assert.deepEqual(await getStoredFiles(recorder), originalFiles);
});
