// What the recorder page shows while recording and when it is ready.

import { find } from '../util/page.js';
import { measureLoudness, showLoudness } from '../util/media.js';
import { setSettingsLocked } from './settings.js';

const PAGE_TITLE = 'Screen Recorder Plus Plus';
const CLIPPING_PEAK = 0.98; // louder than this sounds distorted

export function showMessage(text) {
  find('#msg').textContent = text;
}

function showTabIcon(isRecording) {
  const name = isRecording ? 'rec' : 'icon';
  find('link[rel=icon]').href = `icons/${name}-32.png?v=3`;
}

export function showRecordingView() {
  find('#hero').hidden = true;
  find('#ctl').hidden = false;
  find('#meter').hidden = false;
  setSettingsLocked(true);
  showTabIcon(true);
}

export function showReadyView() {
  find('#hero').hidden = false;
  find('#ctl').hidden = true;
  find('#meter').hidden = true;
  find('#clip').hidden = true;
  find('#lvl').className = '';
  showLoudness(find('#lvl'), 0);
  setSettingsLocked(false);
  showTabIcon(false);
  document.title = PAGE_TITLE;
}

export function showTime(timeText, isPaused) {
  find('#big').textContent = timeText;
  if (isPaused) {
    find('#state').textContent = 'Paused';
    find('#pause').textContent = 'Resume';
    document.title = '❚❚ Paused ' + timeText;
  } else {
    find('#state').textContent = 'Recording';
    find('#pause').textContent = 'Pause';
    document.title = '● Recording ' + timeText;
  }
}

export function showMicrophoneLevel(analyser) {
  const loudness = measureLoudness(analyser);
  const isClipping = loudness.peak > CLIPPING_PEAK;
  showLoudness(find('#lvl'), loudness.average);
  find('#lvl').className = isClipping ? 'clip' : '';
  find('#clip').hidden = !isClipping;
}
