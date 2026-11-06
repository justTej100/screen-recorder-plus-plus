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

test('an export can be exported again without losing sound, tracks or length', async (t) => {
  const chrome = await launchChrome(t);
  const recorder = await openRecorder(chrome);
  await startRecording(recorder);
  await sleep(5000);
  await stopRecording(recorder);
  assert.match(await recorder.getText('#msg'), /^Saved/);

  let recording = await getNewestRecording(recorder);
  assert.equal(recording.status, 'done');

  for (const round of ['first export', 'export of the export']) {
    const original = await inspectFile(recorder, recording.tracks.main);
    assert.ok(original.length > 3, 'the original plays');
    assert.ok(original.peak > 0.05, 'the original has sound');

    const editor = await openEditor(chrome, recording);
    assert.equal(await exportAndWait(editor), 'fast', round);
    await editor.close();

    const exported = await getNewestRecording(recorder);
    assert.notEqual(exported.id, recording.id);
    assert.deepEqual(Object.keys(exported.tracks).sort(), ['main', 'mic', 'sys'], round);
    for (const fileName of Object.values(exported.tracks)) {
      const file = await inspectFile(recorder, fileName);
      const difference = Math.abs(file.length - original.length);
      assert.ok(file.peak > 0.05, `${round}: ${fileName} has sound`);
      assert.ok(difference < 0.15, `${round}: ${fileName} is ${difference}s off`);
    }
    recording = exported;
  }
  assert.deepEqual(chrome.pageErrors, []);
});
