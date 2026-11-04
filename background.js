const REC = chrome.runtime.getURL('recorder.html');

const paths = r => Object.fromEntries([16, 32, 48, 128].map(s => [s, `icons/${r ? 'rec' : 'icon'}-${s}.png`]));
function setState(rec, tabId) {
  chrome.action.setIcon({ path: paths(rec) });
  chrome.action.setTitle({ title: rec ? 'Recording. Click to go back to the recorder.' : 'Record' });
  return rec ? chrome.storage.session.set({ recTab: tabId }) : chrome.storage.session.remove('recTab');
}
// Only the tab that is recording may clear the recording state
async function clearFrom(tabId) {
  const { recTab } = await chrome.storage.session.get('recTab');
  if (recTab === tabId) await setState(false);
}

chrome.runtime.onInstalled.addListener(() => { setState(false); chrome.storage.local.remove(['live', 'pill']); });   // live and pill: left over from 0.1.0
chrome.runtime.onStartup.addListener(() => setState(false));

chrome.action.onClicked.addListener(async () => {
  const [t] = await chrome.tabs.query({ url: REC });
  if (t) { chrome.tabs.update(t.id, { active: true }); chrome.windows.update(t.windowId, { focused: true }); }
  else chrome.tabs.create({ url: REC });
});
chrome.commands.onCommand.addListener(c => chrome.runtime.sendMessage({ cmd: c === 'toggle-pause' ? 'toggle' : 'stop' }).catch(() => {}));
// The recorder also sends rec: false when it loads, which clears the state after a reload mid-recording
chrome.runtime.onMessage.addListener((m, sender) => { if ('rec' in m) { if (m.rec) setState(true, sender.tab?.id); else clearFrom(sender.tab?.id); } });
chrome.tabs.onRemoved.addListener(clearFrom);
