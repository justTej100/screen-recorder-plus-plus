// Steps that many tests need: opening pages, recording, exporting and looking at files.

const START_TIMEOUT = 60000; // milliseconds; test machines on GitHub can be slow
const EXPORT_TIMEOUT = 30000; // milliseconds

// Makes the fast export impossible, so the editor has to use the real-time export.
export const REMOVE_SOUND_ENCODER = 'delete window.AudioEncoder;';

// ---------- Recording ----------

export async function openRecorder(chrome) {
  const page = await chrome.openPage('recorder.html');
  await waitUntilReady(page);
  return page;
}

// The Record button is disabled until the page has loaded its settings.
export async function waitUntilReady(recorder) {
  await recorder.waitUntil(`!find('#rec').disabled`, 'the recorder to be ready', START_TIMEOUT);
}

export async function startRecording(recorder) {
  await recorder.run(`find('#msg').textContent = ''; find('#rec').click();`);
  // The page shows a message when recording starts, and also when it can't start.
  await recorder.waitUntil(`find('#msg').textContent !== ''`, 'recording to start', START_TIMEOUT);
  const message = await recorder.getText('#msg');
  if (!message.startsWith('Recording.')) {
    throw new Error('Recording did not start: ' + message);
  }
}

export async function waitUntilStopped(recorder) {
  await recorder.waitUntil(`find('#ctl').hidden`, 'recording to stop', 30000);
}

export async function stopRecording(recorder) {
  await recorder.click('#stop');
  await waitUntilStopped(recorder);
}

// ---------- Recordings and files ----------

// Newest first.
export function getRecordings(page) {
  return page.run(`
    const { getAllRecordings } = await import('/util/recordings.js');
    return getAllRecordings();
  `);
}

export async function getNewestRecording(page) {
  const recordings = await getRecordings(page);
  return recordings[0];
}

// The file names of a recording, in alphabetical order.
export function getTrackFiles(recording) {
  return Object.values(recording.tracks).sort();
}

// All files the extension has stored, in alphabetical order.
export async function getStoredFiles(page) {
  const names = await page.run(`
    const { getAllFileNames } = await import('/util/files.js');
    return getAllFileNames();
  `);
  return names.sort();
}

// Returns { length, width, height, peak } of a file. peak is the loudest sample: 0 is silent and 1 is
// as loud as possible. It is null if the file has no sound that can be read.
export function inspectFile(page, fileName) {
  return page.run(`
    const { getFile } = await import('/util/files.js');
    const file = await getFile('${fileName}');
    const video = document.createElement('video');
    await new Promise((resolve, reject) => {
      video.onloadedmetadata = resolve;
      video.onerror = () => reject(new Error('${fileName} is not playable'));
      video.src = URL.createObjectURL(file);
    });

    let peak = null;
    try {
      const decoder = new OfflineAudioContext(1, 48000, 48000);
      const sound = await decoder.decodeAudioData(await file.arrayBuffer());
      peak = 0;
      for (const sample of sound.getChannelData(0)) {
        peak = Math.max(peak, Math.abs(sample));
      }
    } catch {
      // There is no sound.
    }
    return { length: video.duration, width: video.videoWidth, height: video.videoHeight, peak };
  `);
}

// ---------- Editing ----------

export async function openEditor(chrome, recording) {
  const editor = await chrome.openPage('editor.html?id=' + recording.id);
  await editor.bringToFront();
  await editor.waitUntil(
    `!find('#editor').hidden && find('#v').readyState > 0`,
    'the editor to load',
  );
  return editor;
}

// Moves the editor's playhead.
export function goTo(editor, seconds) {
  return editor.run(`
    const video = find('#v');
    const arrived = new Promise((resolve) => {
      video.addEventListener('seeked', resolve, { once: true });
    });
    video.currentTime = ${seconds};
    await arrived;
  `);
}

export async function waitForExportText(editor, text) {
  await editor.waitUntil(
    `find('#prog').textContent.startsWith('${text}')`,
    `the export to show "${text}"`,
    EXPORT_TIMEOUT,
  );
}

// Exports and returns which way was used: 'fast' or 'realtime'.
export async function exportAndWait(editor) {
  await editor.click('#export');
  await waitForExportText(editor, 'Done');
  return editor.run(`return find('#prog').dataset.how`);
}
