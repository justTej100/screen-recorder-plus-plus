import test from 'node:test';
import assert from 'node:assert/strict';
import { launchChrome, sleep } from '../helpers/chrome.mjs';
import {
  exportAndWait,
  getNewestRecording,
  goTo,
  openEditor,
  openRecorder,
  startRecording,
  stopRecording,
} from '../helpers/extension.mjs';

// The shared "screen" shows a counter as ten black or white squares, and beeps once a second.
const COUNTER_SCREEN = `
  navigator.mediaDevices.getDisplayMedia = async () => {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    canvas.width = 640;
    canvas.height = 360;
    const startTime = performance.now();
    function draw() {
      const counter = Math.floor((performance.now() - startTime) / 40);
      context.fillStyle = '#275';
      context.fillRect(0, 0, 640, 360);
      for (let bit = 0; bit < 10; bit++) {
        const isOn = Math.floor(counter / 2 ** bit) % 2 === 1;
        context.fillStyle = isOn ? '#fff' : '#000';
        context.fillRect(bit * 64, 100, 64, 100);
      }
    }
    draw();
    setInterval(draw, 10);

    const audioContext = new AudioContext();
    const tone = new OscillatorNode(audioContext, { frequency: 880 });
    const volume = new GainNode(audioContext, { gain: 0 });
    const output = audioContext.createMediaStreamDestination();
    tone.connect(volume);
    volume.connect(output);
    tone.start();
    for (let second = 0; second < 60; second++) {
      volume.gain.setValueAtTime(0.5, second + 0.5);
      volume.gain.setValueAtTime(0, second + 0.6);
    }
    return new MediaStream([
      ...canvas.captureStream(30).getVideoTracks(),
      ...output.stream.getAudioTracks(),
    ]);
  };`;

const CHECK_TIMES = [0.05, 0.4, 0.9, 1.4, 2, 2.6, 3.1, 3.6]; // seconds

// Opens a file in window.openVideo. Returns its length and when it beeps, in seconds.
function openFile(page, fileName) {
  return page.run(`
    const { getFile } = await import('/util/files.js');
    const file = await getFile('${fileName}');
    const video = document.createElement('video');
    window.openVideo = video;
    video.muted = true;
    await new Promise((resolve, reject) => {
      video.onloadeddata = resolve;
      video.onerror = () => reject(new Error('${fileName} is not playable'));
      video.src = URL.createObjectURL(file);
    });

    const decoder = new OfflineAudioContext(1, 48000, 48000);
    const sound = await decoder.decodeAudioData(await file.arrayBuffer());
    const samples = sound.getChannelData(0);
    const beeps = [];
    let quietSamples = 48000;
    for (let i = 0; i < samples.length; i++) {
      if (Math.abs(samples[i]) > 0.1) {
        const isNewBeep = quietSamples > 14400; // after at least 0.3 seconds of silence
        if (isNewBeep) {
          beeps.push(i / 48000);
        }
        quietSamples = 0;
      } else {
        quietSamples++;
      }
    }
    return { length: video.duration, beeps };
  `);
}

// Reads the counter from the picture of the open file.
function readCounter(page, time) {
  return page.run(`
    const video = window.openVideo;
    video.currentTime = ${time};
    await new Promise((resolve) => { video.onseeked = resolve; });
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 360;
    const context = canvas.getContext('2d');
    context.drawImage(video, 0, 0);
    let counter = 0;
    for (let bit = 0; bit < 10; bit++) {
      const pixel = context.getImageData(bit * 64 + 32, 150, 1, 1).data;
      if (pixel[1] > 128) {
        counter += 2 ** bit;
      }
    }
    return counter;
  `);
}

// Leaves out beeps that may be cut off by the start or end.
function getWholeBeeps(beeps, length) {
  return beeps.filter((time) => time > 0.15 && time < length - 0.15);
}

test('trimmed exports show the right frames and stay in sync, also when trimmed twice', async (t) => {
  const chrome = await launchChrome(t, { pageSetup: COUNTER_SCREEN });
  const recorder = await openRecorder(chrome);
  await recorder.run(`find('#mic').value = 'off'`);
  await startRecording(recorder);
  await sleep(9000);
  await stopRecording(recorder);

  const original = await getNewestRecording(recorder);
  const originalFile = await openFile(recorder, original.tracks.main);
  let recording = original;
  let totalStart = 0; // where the export starts in the original

  const rounds = [
    { name: 'trimmed once', start: 1.3, end: 7.2 },
    { name: 'trimmed twice', start: 0.7, end: 5 },
  ];
  for (const { name, start, end } of rounds) {
    const editor = await openEditor(chrome, recording);
    await goTo(editor, end);
    await editor.click('#setOut');
    await goTo(editor, start);
    await editor.click('#setIn');
    assert.equal(await exportAndWait(editor), 'fast', name);
    await editor.close();
    recording = await getNewestRecording(recorder);
    totalStart += start;

    const expectedCounters = [];
    await openFile(recorder, original.tracks.main);
    for (const time of CHECK_TIMES) {
      expectedCounters.push(await readCounter(recorder, totalStart + time));
    }

    const length = end - start;
    const exportedFile = await openFile(recorder, recording.tracks.main);
    assert.ok(Math.abs(exportedFile.length - length) < 0.06, `${name}: ${exportedFile.length}s`);
    for (let i = 0; i < CHECK_TIMES.length; i++) {
      const counter = await readCounter(recorder, CHECK_TIMES[i]);
      const message = `${name}: ${CHECK_TIMES[i]}s shows ${counter}, not ${expectedCounters[i]}`;
      assert.ok(Math.abs(counter - expectedCounters[i]) <= 1, message);
    }

    const shiftedBeeps = originalFile.beeps.map((time) => time - totalStart);
    const expectedBeeps = getWholeBeeps(shiftedBeeps, length);
    const beeps = getWholeBeeps(exportedFile.beeps, length);
    assert.equal(beeps.length, expectedBeeps.length, `${name}: number of beeps`);
    for (let i = 0; i < beeps.length; i++) {
      const message = `${name}: beep at ${beeps[i]}s, expected at ${expectedBeeps[i]}s`;
      assert.ok(Math.abs(beeps[i] - expectedBeeps[i]) < 0.03, message);
    }
  }
  assert.deepEqual(chrome.pageErrors, []);
});
