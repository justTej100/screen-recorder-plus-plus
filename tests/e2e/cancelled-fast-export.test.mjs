import test from 'node:test';
import assert from 'node:assert/strict';
import { launchChrome, sleep } from '../helpers/chrome.mjs';
import {
  exportAndWait,
  getNewestRecording,
  getStoredFiles,
  getTrackFiles,
  openEditor,
  openRecorder,
  startRecording,
  stopRecording,
  waitForExportText,
} from '../helpers/extension.mjs';

// Makes every write of the export take longer, so there is time to press Cancel.
const SLOW_WRITES = `
  const originalPostMessage = self.postMessage.bind(self);
  self.postMessage = (message) => {
    if (message.type === 'written') {
      setTimeout(() => originalPostMessage(message), 1500);
    } else {
      originalPostMessage(message);
    }
  };`;

test('a fast export can be cancelled, leaves nothing behind and works again', async (t) => {
  const chrome = await launchChrome(t, { fileWriterPatch: SLOW_WRITES });
  const recorder = await openRecorder(chrome);
  await startRecording(recorder);
  await sleep(3000);
  await stopRecording(recorder);
  const recording = await getNewestRecording(recorder);

  const editor = await openEditor(chrome, recording);
  await editor.click('#export');
  await waitForExportText(editor, 'Exporting');
  await editor.click('#cancelExp');
  await waitForExportText(editor, 'Export cancelled.');
  assert.deepEqual(await getStoredFiles(recorder), getTrackFiles(recording));

  await editor.waitUntil(`!find('#export').disabled`);
  assert.equal(await exportAndWait(editor), 'fast');
  assert.deepEqual(chrome.pageErrors, []);
});
