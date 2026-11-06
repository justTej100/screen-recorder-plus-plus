// Starting, pausing and stopping a recording.

import { find } from '../util/page.js';
import { getTrackFileName } from '../util/files.js';
import {
  canRecordVideo,
  openMicrophone,
  recordToFile,
  SAMPLE_RATE,
  stopAllRecorders,
  stopStream,
} from '../util/media.js';
import {
  createRecordingId,
  deleteRecording,
  lockRecording,
  saveRecording,
} from '../util/recordings.js';
import { formatTime } from '../util/text.js';
import { openFloatingControls } from './floating-controls.js';
import { showLibrary } from './library.js';
import { createRecordingSound } from './microphone-sound.js';
import { stopPlayback } from './microphone-test.js';
import {
  showMessage,
  showMicrophoneLevel,
  showReadyView,
  showRecordingView,
  showTime,
} from './recorder-view.js';
import { createScreenCanvas } from './screen-canvas.js';
import { getSettings, updateDeviceMenus } from './settings.js';

const FRAMES_PER_VIEW_UPDATE = 8; // about four updates a second
const KEY_FRAME_INTERVAL = 2000; // milliseconds; how often the video can be cut exactly

// Everything about the current recording, or null when nothing is being recorded:
//   screenStream, microphoneStream, cameraStream, audioContext, sound, screenCanvas, controls
//   surface            'monitor', 'window' or 'browser': what is being shared
//   fileRecorders      one per file (main, mic, sys)
//   details            what the library stores about this recording
//   releaseLock        call it when the files are finished
//   secondsBeforePause, runningSince, isPaused: used to work out the length
//   isBusy             true while starting, stopping or restarting; other commands then wait or are ignored
//   stopRequest        the reason for a stop that arrived while busy, or null
let current = null;
let isStarting = false;

export function isRecorderBusy() {
  return current !== null || isStarting;
}

// ---------- Starting ----------

export async function startRecording() {
  if (isRecorderBusy()) {
    return;
  }
  if (!canRecordVideo()) {
    showMessage('This browser can’t record MP4. Update Chrome, Brave or Edge.');
    return;
  }

  isStarting = true;
  stopPlayback();
  const settings = getSettings();
  const recording = createEmptyRecording();
  try {
    await openDevices(recording, settings);
    current = recording;
    await startTake();
  } catch (error) {
    await discardTake(recording);
    closeDevices(recording);
    current = null;
    isStarting = false;
    showReadyView();
    showMessage('Couldn’t start: ' + error.message);
    return;
  }
  isStarting = false;

  updateDeviceMenus();
  showRecordingView();
  updateView();
  if (settings.useFloatingControls && recording.controls === null) {
    showMessage(
      'Recording. The floating controls couldn’t open, so use Alt+Shift+P to pause, Alt+Shift+S to stop, or this tab.',
    );
  } else {
    showMessage(
      'Recording. Switch to what you want to show. Use the floating controls, the shortcuts, or this tab.',
    );
  }
  tellBackground(true);
  acceptCommands();
}

function createEmptyRecording() {
  return {
    screenStream: null,
    microphoneStream: null,
    cameraStream: null,
    audioContext: null,
    sound: null,
    screenCanvas: null,
    controls: null,
    surface: null,
    fileRecorders: [],
    details: null,
    releaseLock: null,
    secondsBeforePause: 0,
    runningSince: Date.now(),
    isPaused: false,
    isBusy: true,
    stopRequest: null,
  };
}

// Opens the screen, microphone and camera. Each one is stored as soon as it is open,
// so closeDevices() can close it again if a later step fails.
async function openDevices(recording, settings) {
  // The floating controls come first: Chrome only opens them right after a click.
  if (settings.useFloatingControls) {
    recording.controls = await openControls(settings.useCamera);
  }
  recording.screenStream = await navigator.mediaDevices.getDisplayMedia({
    video: { frameRate: 30 },
    audio: true,
  });
  if (settings.useMicrophone) {
    recording.microphoneStream = await openMicrophone(settings.reduceNoise, settings.microphoneId);
  }
  if (settings.useCamera) {
    recording.cameraStream = await openCamera(settings.cameraId);
  }

  const screenTrack = recording.screenStream.getVideoTracks()[0];
  recording.surface = screenTrack.getSettings().displaySurface;
  let frameCount = 0;
  recording.screenCanvas = await createScreenCanvas({
    screenStream: recording.screenStream,
    cameraStream: recording.cameraStream,
    shouldDrawCamera: () => !isCameraAlreadyVisible(recording),
    onFrame: () => {
      frameCount++;
      if (frameCount % FRAMES_PER_VIEW_UPDATE === 0) {
        updateView();
      }
    },
  });
  if (screenTrack.readyState === 'ended') {
    throw new Error('screen sharing was stopped');
  }
  screenTrack.onended = () => stopRecording();

  recording.audioContext = new AudioContext({
    sampleRate: SAMPLE_RATE,
    latencyHint: 'playback',
  });
  recording.sound = createRecordingSound(
    recording.audioContext,
    recording.microphoneStream,
    recording.screenStream.getAudioTracks(),
  );
  if (recording.controls !== null) {
    recording.controls.showCamera(recording.cameraStream);
  }
}

function openCamera(cameraId) {
  const options = { width: 640, height: 480 };
  if (cameraId) {
    options.deviceId = cameraId;
  }
  return navigator.mediaDevices.getUserMedia({ video: options });
}

function openControls(hasCamera) {
  return openFloatingControls({ hasCamera, onCommand: runCommand });
}

// When the whole screen is shared, the floating controls and their camera picture are recorded too.
function isCameraAlreadyVisible(recording) {
  return recording.surface === 'monitor' && areControlsOpen(recording);
}

function areControlsOpen(recording) {
  return recording.controls !== null && recording.controls.isOpen();
}

// Opens the floating controls again after they were closed.
export async function reopenFloatingControls() {
  if (current === null || areControlsOpen(current)) {
    return;
  }
  const recording = current;
  const controls = await openControls(recording.cameraStream !== null);
  if (controls === null) {
    showMessage('Couldn’t open the floating controls in this browser.');
    return;
  }
  if (current !== recording) {
    controls.close(); // the recording stopped in the meantime
    return;
  }
  recording.controls = controls;
  controls.showCamera(recording.cameraStream);
  updateView();
}

// ---------- One take. Restart makes a new take with the same screen, microphone and camera. ----------

async function startTake() {
  const recording = current;
  const id = createRecordingId();
  recording.releaseLock = await lockRecording(id);
  recording.details = {
    id,
    title: 'Recording ' + new Date().toLocaleString(),
    created: Date.now(),
    dur: 0,
    status: 'recording',
    tracks: {},
  };
  recording.fileRecorders = [];

  const { mixed, microphone, system } = recording.sound;
  const mainStream = new MediaStream([
    recording.screenCanvas.videoTrack,
    ...mixed.stream.getAudioTracks(),
  ]);
  startTrack('main', mainStream, true);
  // The voice and the system sound also get their own files, so the editor can change them separately.
  if (microphone !== null) {
    startTrack('mic', microphone.stream, false);
  }
  if (system !== null) {
    startTrack('sys', system.stream, false);
  }

  recording.secondsBeforePause = 0;
  recording.runningSince = Date.now();
  recording.isPaused = false;
  await saveRecording(recording.details);
}

function startTrack(trackName, stream, hasVideo) {
  const recording = current;
  const fileName = getTrackFileName(recording.details.id, trackName);
  const fileRecorder = recordToFile({
    stream,
    fileName,
    hasVideo,
    extraOptions: hasVideo ? { videoKeyFrameIntervalDuration: KEY_FRAME_INTERVAL } : {},
    onError: (message) => {
      if (current === recording) {
        stopRecording(message);
      }
    },
  });
  recording.details.tracks[trackName] = fileName;
  recording.fileRecorders.push(fileRecorder);
}

// Stops the current take and deletes its files.
async function discardTake(recording) {
  await stopAllRecorders(recording.fileRecorders);
  recording.fileRecorders = [];
  recording.stopRequest = null; // problems with a take that is thrown away don't matter
  if (recording.details !== null) {
    try {
      await deleteRecording(recording.details);
    } catch {
      // It stays in the library, where it can be deleted later.
    }
    recording.details = null;
  }
  releaseRecordingLock(recording);
}

function releaseRecordingLock(recording) {
  if (recording.releaseLock !== null) {
    recording.releaseLock();
    recording.releaseLock = null;
  }
}

function closeDevices(recording) {
  if (recording.screenCanvas !== null) {
    recording.screenCanvas.stop();
  }
  if (recording.controls !== null) {
    recording.controls.close();
  }
  if (recording.audioContext !== null) {
    recording.audioContext.close();
  }
  stopStream(recording.screenStream);
  stopStream(recording.microphoneStream);
  stopStream(recording.cameraStream);
}

// Closes everything and goes back to the start screen.
function finishRecording() {
  closeDevices(current);
  releaseRecordingLock(current);
  current = null;
  tellBackground(false);
  showReadyView();
  showLibrary();
}

// ---------- Commands ----------

// Runs a command from the floating controls or a keyboard shortcut.
export function runCommand(command) {
  if (command === 'stop' || command === 'stop-recording') {
    stopRecording();
  } else if (command === 'pause' || command === 'toggle-pause') {
    pauseOrResume();
  } else if (command === 'restart') {
    restartRecording();
  } else if (command === 'cancel') {
    cancelRecording();
  }
}

export function pauseOrResume() {
  if (current === null || current.isBusy) {
    return;
  }
  current.secondsBeforePause = getRecordedSeconds();
  current.runningSince = Date.now();
  current.isPaused = !current.isPaused;
  for (const fileRecorder of current.fileRecorders) {
    if (current.isPaused) {
      fileRecorder.pause();
    } else {
      fileRecorder.resume();
    }
  }
  updateView();
}

// problem is set when something went wrong. It is shown together with what was saved.
export async function stopRecording(problem = '') {
  if (current === null) {
    return;
  }
  if (current.isBusy) {
    // acceptCommands() stops the recording once the current work is done.
    current.stopRequest = current.stopRequest || problem;
    return;
  }
  current.isBusy = true;

  const details = current.details;
  const length = getRecordedSeconds();
  let errorMessage = problem;
  try {
    const writeError = await stopAllRecorders(current.fileRecorders);
    if (writeError !== null) {
      errorMessage = writeError;
    }
    details.dur = length;
    details.status = 'done';
    await saveRecording(details);
  } catch (error) {
    errorMessage = errorMessage || error.message;
  }
  finishRecording();

  if (errorMessage) {
    showMessage(
      `Recording stopped early: ${errorMessage}. Everything saved up to that point is in your library.`,
    );
  } else {
    showMessage(
      `Saved (${formatTime(length)}). It’s in your library. It isn’t on your disk until you download it.`,
    );
  }
}

export async function cancelRecording() {
  if (current === null || current.isBusy) {
    return;
  }
  current.isBusy = true;
  await discardTake(current);
  finishRecording();
  showMessage('Recording discarded.');
}

export async function restartRecording() {
  if (current === null || current.isBusy) {
    return;
  }
  current.isBusy = true;
  try {
    await discardTake(current);
    if (current.screenStream.getVideoTracks()[0].readyState === 'ended') {
      throw new Error('screen sharing was stopped');
    }
    await startTake();
  } catch (error) {
    await discardTake(current);
    finishRecording();
    showMessage('Couldn’t start over: ' + error.message);
    return;
  }
  showLibrary();
  updateView();
  showMessage('Started over.');
  acceptCommands();
}

// Called when starting or restarting is done.
function acceptCommands() {
  current.isBusy = false;
  if (current.stopRequest !== null) {
    stopRecording(current.stopRequest);
  }
}

// ---------- Showing progress ----------

// Paused time doesn't count.
function getRecordedSeconds() {
  if (current.isPaused) {
    return current.secondsBeforePause;
  }
  return current.secondsBeforePause + (Date.now() - current.runningSince) / 1000;
}

function updateView() {
  if (current === null) {
    return;
  }
  const timeText = formatTime(getRecordedSeconds());
  showTime(timeText, current.isPaused);
  if (current.controls !== null) {
    current.controls.update(timeText, current.isPaused);
  }
  find('#pipBtn').hidden = areControlsOpen(current);
  if (current.sound.analyser !== null) {
    showMicrophoneLevel(current.sound.analyser);
  }
}

// The background script turns the toolbar icon red while recording.
export async function tellBackground(isRecording) {
  try {
    await chrome.runtime.sendMessage({ isRecording });
  } catch {
    // The icon is only decoration, so recording carries on.
  }
}
