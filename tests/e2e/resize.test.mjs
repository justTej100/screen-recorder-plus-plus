import test from 'node:test';
import assert from 'node:assert/strict';
import { launchChrome, sleep } from '../helpers/chrome.mjs';
import {
  getNewestRecording,
  inspectFile,
  openRecorder,
  startRecording,
  stopRecording,
} from '../helpers/extension.mjs';

// Shares a silent "window" of 800x600 with a red square of 200x200. resizeWindow() makes it 800x300.
const FAKE_WINDOW = `
  navigator.mediaDevices.getDisplayMedia = async () => {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    canvas.width = 800;
    canvas.height = 600;
    function draw() {
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.fillStyle = '#f00';
      context.fillRect(50, 50, 200, 200);
    }
    window.resizeWindow = () => {
      canvas.height = 300;
      draw();
    };
    draw();
    setInterval(draw, 40);
    return canvas.captureStream(30);
  };`;

// Returns the width and height of the red square in the recording.
function measureRedSquare(page, fileName, time) {
  return page.run(`
    const { getFile } = await import('/util/files.js');
    const video = document.createElement('video');
    video.muted = true;
    video.src = URL.createObjectURL(await getFile('${fileName}'));
    await new Promise((resolve) => { video.onloadeddata = resolve; });
    video.currentTime = ${time};
    await new Promise((resolve) => { video.onseeked = resolve; });

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext('2d');
    context.drawImage(video, 0, 0);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;

    let left = canvas.width;
    let right = 0;
    let top = canvas.height;
    let bottom = 0;
    for (let y = 0; y < canvas.height; y++) {
      for (let x = 0; x < canvas.width; x++) {
        const index = (y * canvas.width + x) * 4;
        const isRed = pixels[index] > 180 && pixels[index + 1] < 90 && pixels[index + 2] < 90;
        if (isRed) {
          left = Math.min(left, x);
          right = Math.max(right, x);
          top = Math.min(top, y);
          bottom = Math.max(bottom, y);
        }
      }
    }
    return { width: right - left + 1, height: bottom - top + 1 };
  `);
}

test('resizing the shared window does not stretch the picture', async (t) => {
  const chrome = await launchChrome(t, { pageSetup: FAKE_WINDOW });
  const recorder = await openRecorder(chrome);
  await recorder.run(`find('#mic').value = 'off'`); // so there is no sound at all
  await startRecording(recorder);
  await sleep(2500);
  await recorder.run('window.resizeWindow()');
  await sleep(3500);
  await stopRecording(recorder);

  const recording = await getNewestRecording(recorder);
  const main = await inspectFile(recorder, recording.tracks.main);
  assert.ok(main.length > 4.5, `a silent recording keeps its length, but is ${main.length}s`);
  assert.equal(main.width, 800);
  assert.equal(main.height, 600);

  for (const time of [1, main.length - 0.5]) {
    const square = await measureRedSquare(recorder, recording.tracks.main, time);
    assert.ok(Math.abs(square.width - 200) < 12, `width is ${square.width} at ${time}s`);
    assert.ok(Math.abs(square.height - 200) < 12, `height is ${square.height} at ${time}s`);
  }
});
