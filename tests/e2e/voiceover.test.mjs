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

test('a voiceover replaces the muted voice in the export', async (t) => {
  const chrome = await launchChrome(t);
  const recorder = await openRecorder(chrome);
  await startRecording(recorder);
  await sleep(4000);
  await stopRecording(recorder);

  // Mute seconds 0 to 2.5 and only keep that part, so the export would be silent without a voiceover.
  const editor = await openEditor(chrome, await getNewestRecording(recorder));
  await editor.click('#muteBtn');
  await goTo(editor, 2.5);
  await editor.click('#muteBtn');
  await editor.click('#setOut');

  await editor.click('#mutes button'); // the first button is "Record over"
  await editor.waitUntil(`!find('#recbar').hidden`, 'the voiceover to start');
  await editor.waitUntil(`find('#recbar').hidden`, 'the voiceover to stop by itself');
  assert.match(await editor.getText('#mutes'), /voiceover recorded/);
  assert.equal(await exportAndWait(editor), 'fast');

  const exported = await getNewestRecording(recorder);
  const voice = await inspectFile(recorder, exported.tracks.mic);
  assert.ok(voice.peak > 0.05, 'the voiceover can be heard');
  assert.deepEqual(chrome.pageErrors, []);
});
