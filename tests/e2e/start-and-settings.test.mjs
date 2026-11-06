import test from 'node:test';
import assert from 'node:assert/strict';
import { launchChrome, sleep } from '../helpers/chrome.mjs';
import {
  getRecordings,
  getStoredFiles,
  openRecorder,
  startRecording,
  stopRecording,
  waitUntilReady,
} from '../helpers/extension.mjs';

// Remembers the shared screen, so the test can check that it was turned off.
const REMEMBER_SCREEN = `
  const originalGetDisplayMedia = navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getDisplayMedia = async (options) => {
    window.sharedScreen = await originalGetDisplayMedia(options);
    return window.sharedScreen;
  };`;

const SLOW_STORAGE = `
  const originalGet = chrome.storage.local.get.bind(chrome.storage.local);
  chrome.storage.local.get = async (keys) => {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    return originalGet(keys);
  };`;

test('a failed start turns the screen off, and Record works again', async (t) => {
  const chrome = await launchChrome(t, { pageSetup: REMEMBER_SCREEN });
  const recorder = await openRecorder(chrome);
  await recorder.run(`
    window.originalStart = MediaRecorder.prototype.start;
    MediaRecorder.prototype.start = () => { throw new Error('no encoder'); };
    find('#rec').click();
  `);
  await recorder.waitUntil(`find('#msg').textContent.includes('no encoder')`);
  const screenState = await recorder.run(
    `return window.sharedScreen.getVideoTracks()[0].readyState`,
  );
  assert.equal(screenState, 'ended');
  assert.deepEqual(await getStoredFiles(recorder), []);
  assert.deepEqual(await getRecordings(recorder), []);

  await recorder.run(`MediaRecorder.prototype.start = window.originalStart`);
  await startRecording(recorder);
  await sleep(1000);
  await stopRecording(recorder);
  assert.deepEqual(chrome.pageErrors, []);
});

test('Record waits for slow settings, and settings survive a reload', async (t) => {
  const chrome = await launchChrome(t, { pageSetup: SLOW_STORAGE });
  const recorder = await chrome.openPage('recorder.html');
  assert.equal(await recorder.run(`return find('#rec').disabled`), true);
  await waitUntilReady(recorder);

  await recorder.run(`
    function change(selector, value) {
      const element = find(selector);
      element.value = value;
      element.dispatchEvent(new Event('input'));
      element.dispatchEvent(new Event('change'));
    }
    change('#cam', 'on');
    change('#preset', 'Podcast');
    change('#low', 7);
    find('#ns').click();
  `);
  await sleep(300);
  await recorder.reload();
  await sleep(500);
  await waitUntilReady(recorder);

  const settings = await recorder.run(`
    return {
      camera: find('#cam').value,
      preset: find('#preset').value,
      low: find('#low').value,
      mid: find('#mid').value,
      reduceNoise: find('#ns').checked,
    };
  `);
  assert.deepEqual(settings, {
    camera: 'on',
    preset: 'Podcast',
    low: '7',
    mid: '2',
    reduceNoise: false,
  });
  await recorder.waitUntil(`find('#micDev').options.length > 1`, 'the microphones to be listed');
  assert.deepEqual(chrome.pageErrors, []);
});
