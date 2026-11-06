import test from 'node:test';
import assert from 'node:assert/strict';
import { launchChrome, sleep } from '../helpers/chrome.mjs';
import {
  getNewestRecording,
  inspectFile,
  openEditor,
  openRecorder,
  REMOVE_SOUND_ENCODER,
  startRecording,
  stopRecording,
  waitForExportText,
} from '../helpers/extension.mjs';

// Remembers the audio elements that the editor creates, so their timing can be checked.
const REMEMBER_PLAYERS = `
  const OriginalAudio = window.Audio;
  window.createdPlayers = [];
  window.Audio = function (url) {
    const player = new OriginalAudio(url);
    window.createdPlayers.push(player);
    return player;
  };`;

test('when the fast export is not possible, it falls back to real time, in sync', async (t) => {
  const chrome = await launchChrome(t, { pageSetup: REMOVE_SOUND_ENCODER + REMEMBER_PLAYERS });
  const recorder = await openRecorder(chrome);
  await startRecording(recorder);
  await sleep(5000);
  await stopRecording(recorder);
  const recording = await getNewestRecording(recorder);
  const original = await inspectFile(recorder, recording.tracks.main);

  const editor = await openEditor(chrome, recording);
  await editor.click('#export');
  await waitForExportText(editor, 'Exporting 0:02');
  const largestDrift = await editor.run(`
    let largest = 0;
    for (const player of window.createdPlayers) {
      if (!player.paused) {
        largest = Math.max(largest, Math.abs(player.currentTime - find('#xv').currentTime));
      }
    }
    return largest;
  `);
  assert.ok(largestDrift < 0.15, `sound is ${largestDrift}s away from the video`);
  await waitForExportText(editor, 'Done');
  assert.equal(await editor.run(`return find('#prog').dataset.how`), 'realtime');

  const exported = await getNewestRecording(recorder);
  assert.deepEqual(Object.keys(exported.tracks).sort(), ['main', 'mic', 'sys']);
  for (const fileName of Object.values(exported.tracks)) {
    const file = await inspectFile(recorder, fileName);
    assert.ok(file.peak > 0.05, fileName + ' has sound');
    assert.ok(Math.abs(file.length - original.length) < 0.8, `${fileName} is ${file.length}s`);
  }
  assert.deepEqual(chrome.pageErrors, []);
});
