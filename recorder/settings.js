// The Settings screen. Choices are remembered between visits.

import { find } from '../util/page.js';
import { applyPreset, updateFilters } from './microphone-sound.js';

// Ids of the settings in recorder.html. They are also the names used in storage.
// The preset comes before the sliders, because choosing a preset moves them.
const MENU_AND_SLIDER_IDS = ['mic', 'cam', 'preset', 'low', 'mid', 'high'];
const CHECKBOX_IDS = ['ns', 'ovl'];
const DEVICE_MENUS = [
  { id: 'micDev', kind: 'audioinput' },
  { id: 'camDev', kind: 'videoinput' },
];

let savedSettings = {};

export async function setUpSettings() {
  const stored = await chrome.storage.local.get('settings');
  if (stored.settings) {
    savedSettings = stored.settings;
  }
  showSavedSettings();

  for (const id of [...MENU_AND_SLIDER_IDS, ...CHECKBOX_IDS]) {
    find('#' + id).addEventListener('change', saveSettings);
  }
  for (const menu of DEVICE_MENUS) {
    find('#' + menu.id).addEventListener('change', () => {
      savedSettings[menu.id] = find('#' + menu.id).value;
      saveSettings();
    });
  }
  navigator.mediaDevices.addEventListener('devicechange', updateDeviceMenus);
  updateDeviceMenus();
}

function showSavedSettings() {
  for (const id of MENU_AND_SLIDER_IDS) {
    if (id in savedSettings) {
      find('#' + id).value = savedSettings[id];
      if (id === 'preset') {
        applyPreset();
      }
    }
  }
  for (const id of CHECKBOX_IDS) {
    if (id in savedSettings) {
      find('#' + id).checked = savedSettings[id];
    }
  }
  updateFilters();
}

function saveSettings() {
  for (const id of MENU_AND_SLIDER_IDS) {
    savedSettings[id] = find('#' + id).value;
  }
  for (const id of CHECKBOX_IDS) {
    savedSettings[id] = find('#' + id).checked;
  }
  chrome.storage.local.set({ settings: savedSettings });
}

// Fills the microphone and camera menus. Chrome only names devices after you've allowed
// the microphone or camera, so the menus fill in after the first use.
export async function updateDeviceMenus() {
  let devices = [];
  try {
    devices = await navigator.mediaDevices.enumerateDevices();
  } catch {
    // The menus then only offer the system default.
  }

  for (const { id, kind } of DEVICE_MENUS) {
    fillDeviceMenu(id, kind, devices);
  }
}

function fillDeviceMenu(id, kind, devices) {
  const menu = find('#' + id);
  menu.replaceChildren(new Option('System default', ''));
  for (const device of devices) {
    if (device.kind === kind && isRealDevice(device)) {
      menu.append(new Option(device.label, device.deviceId));
    }
  }

  // Chooses the saved device. If it isn't connected, nothing matches, so use the default.
  menu.value = savedSettings[id] || '';
  if (menu.selectedIndex === -1) {
    menu.value = '';
  }
}

// Leaves out devices without a name, and Windows' extra entries for its default devices.
function isRealDevice(device) {
  if (device.label === '' || device.deviceId === '') {
    return false;
  }
  return device.deviceId !== 'default' && device.deviceId !== 'communications';
}

export function getSettings() {
  return {
    useMicrophone: find('#mic').value === 'on',
    microphoneId: find('#micDev').value,
    reduceNoise: find('#ns').checked,
    useCamera: find('#cam').value === 'on',
    cameraId: find('#camDev').value,
    useFloatingControls: find('#ovl').checked,
  };
}

// Settings with the class "opt" can't change during a recording.
export function setSettingsLocked(isLocked) {
  for (const element of document.querySelectorAll('.opt')) {
    element.disabled = isLocked;
  }
}
