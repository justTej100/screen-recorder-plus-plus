import test from 'node:test';
import assert from 'node:assert/strict';
import { launchChrome, sleep } from '../helpers/chrome.mjs';
import {
  exportAndWait,
  getNewestRecording,
  goTo,
  inspectFile,
  openEditor,
  openRecorder,
  startRecording,
  stopRecording,
} from '../helpers/extension.mjs';

test('trim and mute are applied to the export', async (t) => {
  const chrome = await launchChrome(t);
  const recorder = await openRecorder(chrome);
  await startRecording(recorder);
  await sleep(5000);
  await stopRecording(recorder);

  // Keep seconds 1 to 3, and mute the voice for all of it.
  const editor = await openEditor(chrome, await getNewestRecording(recorder));
  await goTo(editor, 1);
  await editor.click('#setIn');
  await editor.click('#muteBtn');
  await goTo(editor, 3);
  await editor.click('#setOut');
  await editor.click('#muteBtn');
  await exportAndWait(editor);

  const exported = await getNewestRecording(recorder);
  const main = await inspectFile(recorder, exported.tracks.main);
  const voice = await inspectFile(recorder, exported.tracks.mic);
  const system = await inspectFile(recorder, exported.tracks.sys);
  assert.ok(Math.abs(main.length - 2) < 0.15, `should be 2s, but is ${main.length}s`);
  assert.ok(voice.peak < 0.02, `the voice is muted, but its peak is ${voice.peak}`);
  assert.ok(system.peak > 0.05, 'the system sound is kept');
  assert.deepEqual(chrome.pageErrors, []);
});
