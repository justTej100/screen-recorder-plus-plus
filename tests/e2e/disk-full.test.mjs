import test from 'node:test';
import assert from 'node:assert/strict';
import { launchChrome, sleep } from '../helpers/chrome.mjs';
import {
  getNewestRecording,
  inspectFile,
  openRecorder,
  startRecording,
  stopRecording,
  waitUntilStopped,
} from '../helpers/extension.mjs';

// Every file runs out of space at its fourth write.
const FULL_DISK = `
  const originalWrite = FileSystemSyncAccessHandle.prototype.write;
  let writeCount = 0;
  FileSystemSyncAccessHandle.prototype.write = function (data, options) {
    writeCount++;
    if (writeCount > 3) {
      throw new DOMException('The disk is full', 'QuotaExceededError');
    }
    return originalWrite.call(this, data, options);
  };`;

test('a full disk stops the recording, says why and keeps what was saved', async (t) => {
  const chrome = await launchChrome(t, { fileWriterPatch: FULL_DISK });
  const recorder = await openRecorder(chrome);
  await startRecording(recorder);
  await waitUntilStopped(recorder); // without pressing Stop
  assert.match(await recorder.getText('#msg'), /stopped early.*full/);

  const recording = await getNewestRecording(recorder);
  const main = await inspectFile(recorder, recording.tracks.main);
  assert.equal(recording.status, 'done');
  assert.ok(main.length > 1, 'the saved part plays');

  await startRecording(recorder); // recording works again
  await sleep(1000);
  await stopRecording(recorder);
  assert.deepEqual(chrome.pageErrors, []);
});
