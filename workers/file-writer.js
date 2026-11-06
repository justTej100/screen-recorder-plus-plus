// Writes one file. Each piece is saved straight away, so a crash loses very little.
// After a failed write (for example, a full disk) later writes are skipped, so what was saved stays playable.

let file = null;
let fileSize = 0;
let hasFailed = false;
let previousJob = Promise.resolve();

onmessage = (event) => {
  previousJob = runAfter(previousJob, event.data);
};

// Handles messages one at a time, in the order they arrived.
async function runAfter(job, message) {
  await job;
  try {
    await handleMessage(message);
  } catch (error) {
    reportFailure(error);
  }
}

async function handleMessage(message) {
  if (message.type === 'open') {
    await openFile(message.fileName);
  } else if (message.type === 'write') {
    writePiece(message.data, message.position);
  } else if (message.type === 'close') {
    closeFile();
  }
}

async function openFile(fileName) {
  const folder = await navigator.storage.getDirectory();
  const handle = await folder.getFileHandle(fileName, { create: true });
  file = await handle.createSyncAccessHandle();
}

// Without a position, the piece goes at the end of the file.
function writePiece(data, position) {
  if (hasFailed) {
    return;
  }
  const isAppending = position === undefined;
  const start = isAppending ? fileSize : position;
  const bytes = new Uint8Array(data);
  const bytesWritten = file.write(bytes, { at: start });
  if (bytesWritten < bytes.length) {
    throw new DOMException('Only part of the data was written', 'QuotaExceededError');
  }
  fileSize = Math.max(fileSize, start + bytesWritten);

  if (isAppending) {
    file.flush();
  } else {
    postMessage({ type: 'written' });
  }
}

// Always answers, whatever went wrong before.
function closeFile() {
  try {
    if (file !== null) {
      file.close();
    }
  } catch (error) {
    reportFailure(error);
  }
  file = null;
  postMessage({ type: 'closed' });
}

function reportFailure(error) {
  if (hasFailed) {
    return;
  }
  hasFailed = true;
  if (file !== null) {
    try {
      file.truncate(fileSize); // removes a half-written piece
    } catch {
      // Nothing more can be done here.
    }
  }
  let message = error.message;
  if (error.name === 'QuotaExceededError') {
    message = 'your disk or browser storage is full';
  }
  postMessage({ type: 'error', error: message });
}
