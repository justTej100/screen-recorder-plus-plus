// The small window with the recording controls. It is a Chrome Picture-in-Picture window, so it
// stays on top of every app and needs no access to websites. Chrome only opens it after a click.

import { ICONS } from '../util/icons.js';
import { FLOATING_CONTROLS_STYLE } from './floating-controls-style.js';

const WINDOW_WIDTH = 200;
const WINDOW_HEIGHT = 310;
const WINDOW_HEIGHT_WITH_CAMERA = 470;
const CONFIRM_TIME = 3000; // milliseconds

const CONTROLS_HTML = `
  <div class="bar" role="toolbar" aria-label="Recording controls">
    <div class="cambox" id="cameraBox" hidden>
      <video id="camera" autoplay muted playsinline></video>
    </div>
    <button class="stop" data-command="stop" title="Stop and save" aria-label="Stop and save">${ICONS.stop}</button>
    <div class="st"><span class="dot"></span><span id="status">REC</span></div>
    <div class="time" id="time">0:00</div>
    <button data-command="pause" title="Pause" aria-label="Pause">${ICONS.pause}</button>
    <button data-command="restart" title="Restart" aria-label="Restart">${ICONS.restart}</button>
    <button data-command="cancel" title="Cancel recording" aria-label="Cancel recording">${ICONS.cancel}</button>
  </div>`;

// onCommand is called with 'stop', 'pause', 'restart' or 'cancel'.
// Returns null if the window can't be opened.
export async function openFloatingControls({ hasCamera, onCommand }) {
  if (!window.documentPictureInPicture) {
    return null;
  }

  let controlsWindow;
  try {
    controlsWindow = await documentPictureInPicture.requestWindow({
      width: WINDOW_WIDTH,
      height: hasCamera ? WINDOW_HEIGHT_WITH_CAMERA : WINDOW_HEIGHT,
    });
  } catch {
    return null;
  }

  const page = controlsWindow.document;
  const style = page.createElement('style');
  style.textContent = FLOATING_CONTROLS_STYLE;
  page.head.append(style);
  page.title = 'Recording controls';
  page.body.innerHTML = CONTROLS_HTML;

  // Restart and cancel throw the recording away, so they need a second click.
  let buttonToConfirm = null;
  let confirmTimer = null;

  function resetConfirmation() {
    clearTimeout(confirmTimer);
    if (buttonToConfirm !== null) {
      buttonToConfirm.classList.remove('armed');
      buttonToConfirm.innerHTML = ICONS[buttonToConfirm.dataset.command];
      buttonToConfirm = null;
    }
  }

  function askToConfirm(button) {
    resetConfirmation();
    buttonToConfirm = button;
    button.classList.add('armed');
    button.textContent = 'Sure?';
    confirmTimer = setTimeout(resetConfirmation, CONFIRM_TIME);
  }

  page.body.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (button === null) {
      return;
    }
    const command = button.dataset.command;
    const needsConfirmation = command === 'restart' || command === 'cancel';
    if (needsConfirmation && button !== buttonToConfirm) {
      askToConfirm(button);
      return;
    }
    if (needsConfirmation) {
      resetConfirmation();
    }
    onCommand(command);
  });

  function isOpen() {
    return !controlsWindow.closed;
  }

  function showCamera(cameraStream) {
    if (!isOpen() || !cameraStream) {
      return;
    }
    const video = page.getElementById('camera');
    page.getElementById('cameraBox').hidden = false;
    video.srcObject = cameraStream;
    video.play().catch(() => {}); // fails only if the window closes first
  }

  let wasPaused = false;
  function update(timeText, isPaused) {
    if (!isOpen()) {
      return;
    }
    page.getElementById('time').textContent = timeText;
    if (isPaused === wasPaused) {
      return;
    }
    wasPaused = isPaused;
    const pauseButton = page.querySelector('[data-command="pause"]');
    pauseButton.innerHTML = isPaused ? ICONS.play : ICONS.pause;
    pauseButton.title = isPaused ? 'Resume' : 'Pause';
    pauseButton.ariaLabel = pauseButton.title;
    page.getElementById('status').textContent = isPaused ? 'PAUSED' : 'REC';
    page.querySelector('.bar').classList.toggle('paused', isPaused);
  }

  function close() {
    clearTimeout(confirmTimer);
    controlsWindow.close();
  }

  return { isOpen, showCamera, update, close };
}
