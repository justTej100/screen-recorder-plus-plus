// Runs in the background: the toolbar button, the keyboard shortcuts and the red "recording" icon.

const RECORDER_URL = chrome.runtime.getURL('recorder.html');
const ICON_SIZES = [16, 32, 48, 128];

function getIconPaths(isRecording) {
  const name = isRecording ? 'rec' : 'icon';
  const paths = {};
  for (const size of ICON_SIZES) {
    paths[size] = `icons/${name}-${size}.png`;
  }
  return paths;
}

function showAsRecording(tabId) {
  chrome.action.setIcon({ path: getIconPaths(true) });
  chrome.action.setTitle({ title: 'Recording. Click to go back to the recorder.' });
  chrome.storage.session.set({ recTab: tabId });
}

function showAsReady() {
  chrome.action.setIcon({ path: getIconPaths(false) });
  chrome.action.setTitle({ title: 'Record' });
  chrome.storage.session.remove('recTab');
}

// Only the tab that is recording may clear the red icon.
async function clearRecordingTab(tabId) {
  const stored = await chrome.storage.session.get('recTab');
  if (stored.recTab === tabId) {
    showAsReady();
  }
}

chrome.runtime.onInstalled.addListener(() => {
  showAsReady();
  chrome.storage.local.remove(['live', 'pill']); // left over from version 0.1.0
});
chrome.runtime.onStartup.addListener(showAsReady);

// The toolbar button goes to the open recorder tab, or opens a new one.
chrome.action.onClicked.addListener(async () => {
  const tabs = await chrome.tabs.query({ url: RECORDER_URL });
  if (tabs.length === 0) {
    chrome.tabs.create({ url: RECORDER_URL });
    return;
  }
  chrome.tabs.update(tabs[0].id, { active: true });
  chrome.windows.update(tabs[0].windowId, { focused: true });
});

chrome.commands.onCommand.addListener(async (command) => {
  try {
    await chrome.runtime.sendMessage({ command });
  } catch {
    // No recorder tab is open, so there is nothing to control.
  }
});

// The recorder tab says when it starts and stops. It also sends isRecording: false when it loads,
// which clears the red icon if the tab was reloaded while recording.
chrome.runtime.onMessage.addListener((message, sender) => {
  if (message.isRecording === true) {
    showAsRecording(sender.tab.id);
  } else if (message.isRecording === false) {
    clearRecordingTab(sender.tab.id);
  }
});
chrome.tabs.onRemoved.addListener(clearRecordingTab);
