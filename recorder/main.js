// Starts the recorder page and connects its buttons.

import { find } from '../util/page.js';
import { setUpLibrary } from './library.js';
import { setUpPresets } from './microphone-sound.js';
import { setUpMicrophoneTest } from './microphone-test.js';
import { showReadyView } from './recorder-view.js';
import {
  cancelRecording,
  isRecorderBusy,
  pauseOrResume,
  reopenFloatingControls,
  restartRecording,
  runCommand,
  startRecording,
  stopRecording,
  tellBackground,
} from './recording.js';
import { setUpSettings } from './settings.js';

function setUpRecordingButtons() {
  find('#rec').addEventListener('click', startRecording);
  find('#pause').addEventListener('click', pauseOrResume);
  find('#stop').addEventListener('click', () => stopRecording());
  find('#pipBtn').addEventListener('click', reopenFloatingControls);
  find('#cancel').addEventListener('click', () => {
    if (confirm('Discard this recording? It can’t be recovered.')) {
      cancelRecording();
    }
  });
  find('#restart').addEventListener('click', () => {
    if (confirm('Discard this take and start over?')) {
      restartRecording();
    }
  });
}

// The sidebar switches between Record and Settings.
function setUpNavigation() {
  const recordButton = find('#navRec');
  const settingsButton = find('#navSet');

  function showPane(showSettings) {
    find('#viewRec').hidden = showSettings;
    find('#viewSet').hidden = !showSettings;
    recordButton.classList.toggle('on', !showSettings);
    settingsButton.classList.toggle('on', showSettings);
    recordButton.ariaCurrent = showSettings ? null : 'page';
    settingsButton.ariaCurrent = showSettings ? 'page' : null;
  }
  recordButton.addEventListener('click', () => showPane(false));
  settingsButton.addEventListener('click', () => showPane(true));
}

// The ⋯ button in the top right corner lists the keyboard shortcuts.
function setUpShortcutsMenu() {
  const button = find('#topMore');
  const menu = find('#topMenu');

  function setOpen(isOpen) {
    menu.hidden = !isOpen;
    button.ariaExpanded = String(isOpen);
  }
  button.addEventListener('click', (event) => {
    event.stopPropagation(); // otherwise the click would close the menu again
    setOpen(menu.hidden);
  });
  document.addEventListener('click', () => setOpen(false));
}

// The background script passes on keyboard shortcuts.
chrome.runtime.onMessage.addListener((message) => {
  if (message.command) {
    runCommand(message.command);
  }
});

// Asks before closing the tab during a recording.
window.addEventListener('beforeunload', (event) => {
  if (isRecorderBusy()) {
    event.preventDefault();
  }
});

setUpPresets();
await setUpSettings();
setUpRecordingButtons();
setUpNavigation();
setUpShortcutsMenu();
setUpMicrophoneTest(isRecorderBusy);
setUpLibrary();
showReadyView();
find('#rec').disabled = false; // it is disabled in recorder.html, so an early click isn't lost
tellBackground(false); // clears the red icon if this tab was reloaded while recording
