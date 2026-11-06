// "Record a test": records 5 seconds, then plays it back with the current sound settings.

import { find } from '../util/page.js';
import {
  measureLoudness,
  openMicrophone,
  recordToMemory,
  SAMPLE_RATE,
  showLoudness,
  stopStream,
} from '../util/media.js';
import { wait } from '../util/timing.js';
import { createTestFilters } from './microphone-sound.js';
import { getSettings, updateDeviceMenus } from './settings.js';

const TEST_SECONDS = 5;
const METER_INTERVAL = 80; // milliseconds

let recordedSound = null;
let playbackContext = null;
let playbackFilters = null;
let playbackAnalyser = null;
let playingSound = null;
let meterTimer = null;
let isRecorderBusy = null;

// checkIfBusy tells whether a recording is running. A test can't run at the same time.
export function setUpMicrophoneTest(checkIfBusy) {
  isRecorderBusy = checkIfBusy;
  find('#testRec').addEventListener('click', recordTest);
  find('#testPlay').addEventListener('click', () => {
    if (playingSound !== null) {
      stopPlayback();
    } else {
      playTest();
    }
  });
}

function showTestMessage(text) {
  find('#testMsg').textContent = text;
}

function startMeter(analyser) {
  meterTimer = setInterval(() => {
    showLoudness(find('#testLvl'), measureLoudness(analyser).average);
  }, METER_INTERVAL);
}

function stopMeter() {
  clearInterval(meterTimer);
  showLoudness(find('#testLvl'), 0);
}

async function recordTest() {
  const settings = getSettings();
  if (isRecorderBusy()) {
    showTestMessage('Stop your recording before testing the mic.');
    return;
  }
  if (!settings.useMicrophone) {
    showTestMessage('The microphone is turned off. Turn it on above first.');
    return;
  }
  stopPlayback();

  let microphone;
  try {
    microphone = await openMicrophone(settings.reduceNoise, settings.microphoneId);
  } catch (error) {
    showTestMessage('Couldn’t use the microphone: ' + error.message);
    return;
  }
  updateDeviceMenus();

  find('#testRec').disabled = true;
  find('#testPlay').disabled = true;
  const testSound = await recordForAFewSeconds(microphone);
  stopStream(microphone);
  find('#testRec').disabled = false;

  try {
    const decoder = new OfflineAudioContext(1, 1, SAMPLE_RATE);
    recordedSound = await decoder.decodeAudioData(await testSound.arrayBuffer());
  } catch {
    showTestMessage('Couldn’t read the test recording. Try again.');
    return;
  }
  find('#testPlay').disabled = false;
  if (!isRecorderBusy()) {
    playTest();
  }
}

async function recordForAFewSeconds(microphone) {
  const audioContext = new AudioContext();
  const analyser = new AnalyserNode(audioContext, { fftSize: 1024 });
  audioContext.createMediaStreamSource(microphone).connect(analyser);
  startMeter(analyser);

  const recorder = recordToMemory(microphone);
  for (let secondsLeft = TEST_SECONDS; secondsLeft > 0; secondsLeft--) {
    showTestMessage(`Recording… speak now (${secondsLeft}s)`);
    await wait(1000);
  }
  recorder.stop();
  const testSound = await recorder.finished;

  stopMeter();
  audioContext.close();
  return testSound;
}

function playTest() {
  stopPlayback();
  if (playbackContext === null) {
    playbackContext = new AudioContext({ sampleRate: SAMPLE_RATE });
    playbackFilters = createTestFilters(playbackContext);
    playbackAnalyser = new AnalyserNode(playbackContext, { fftSize: 1024 });
    playbackFilters.compressor.connect(playbackContext.destination);
    playbackFilters.compressor.connect(playbackAnalyser);
  }
  playbackContext.resume();

  playingSound = playbackContext.createBufferSource();
  playingSound.buffer = recordedSound;
  playingSound.connect(playbackFilters.lowCut);
  playingSound.onended = () => {
    stopPlayback();
    showTestMessage('Press Play back to hear it again, or record a new test.');
  };
  playingSound.start();
  startMeter(playbackAnalyser);

  find('#testPlay').textContent = 'Stop';
  showTestMessage(
    'Playing back with your current settings. Move the sliders to hear the difference.',
  );
}

export function stopPlayback() {
  stopMeter();
  if (playingSound !== null) {
    playingSound.onended = null;
    playingSound.stop();
    playingSound.disconnect();
    playingSound = null;
  }
  find('#testPlay').textContent = 'Play back';
}
