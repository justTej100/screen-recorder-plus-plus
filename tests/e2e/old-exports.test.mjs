import test from 'node:test';
import assert from 'node:assert/strict';
import { launchChrome, sleep } from '../helpers/chrome.mjs';
import {
  exportAndWait,
  getNewestRecording,
  inspectFile,
  openEditor,
  openRecorder,
  startRecording,
  stopRecording,
} from '../helpers/extension.mjs';

test('copies exported by 0.1.0, which have no separate sound files, keep their sound', async (t) => {
  const chrome = await launchChrome(t);
  const recorder = await openRecorder(chrome);
  await startRecording(recorder);
  await sleep(4000);
  await stopRecording(recorder);

  const recording = await getNewestRecording(recorder);
  const oldCopy = { ...recording, id: 'old', created: 1, tracks: { main: recording.tracks.main } };
  await recorder.run(`await chrome.storage.local.set({ rec_old: ${JSON.stringify(oldCopy)} })`);

  const editor = await openEditor(chrome, oldCopy);
  await exportAndWait(editor);
  const exported = await getNewestRecording(recorder);
  const main = await inspectFile(recorder, exported.tracks.main);
  assert.ok(main.peak > 0.05, 'the export has sound');
  assert.deepEqual(chrome.pageErrors, []);
});
