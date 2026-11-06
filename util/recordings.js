// The list of recordings. Their details are in chrome.storage and their files are in private storage.
//
// A recording looks like this:
// { id, title, created, dur, status: 'recording' or 'done', tracks: { main, mic, sys } }
// dur is the length in seconds. tracks holds file names; mic and sys are optional.

import { getAllFileNames, removeFiles } from './files.js';

const RECORDING_PREFIX = 'rec_';
const THUMBNAIL_PREFIX = 'thumb_';
const LOCK_PREFIX = 'rec:';

export function createRecordingId() {
  return Date.now().toString(36);
}

export function isRecordingKey(storageKey) {
  return storageKey.startsWith(RECORDING_PREFIX);
}

// Returns undefined if there is no such recording.
export async function getRecording(id) {
  const key = RECORDING_PREFIX + id;
  const stored = await chrome.storage.local.get(key);
  return stored[key];
}

// Newest first.
export async function getAllRecordings() {
  const stored = await chrome.storage.local.get(null);
  const recordings = [];
  for (const key in stored) {
    if (isRecordingKey(key)) {
      recordings.push(stored[key]);
    }
  }
  recordings.sort((first, second) => second.created - first.created);
  return recordings;
}

export async function saveRecording(recording) {
  await chrome.storage.local.set({ [RECORDING_PREFIX + recording.id]: recording });
}

export async function deleteRecording(recording) {
  await removeFiles(Object.values(recording.tracks));
  await chrome.storage.local.remove([
    RECORDING_PREFIX + recording.id,
    THUMBNAIL_PREFIX + recording.id,
  ]);
}

export async function getThumbnail(id) {
  const key = THUMBNAIL_PREFIX + id;
  const stored = await chrome.storage.local.get(key);
  return stored[key];
}

export async function saveThumbnail(id, imageUrl) {
  await chrome.storage.local.set({ [THUMBNAIL_PREFIX + id]: imageUrl });
}

// Marks a recording as "being written" until the returned function is called.
// Chrome removes the lock if the tab closes or crashes, so other tabs can tell
// a file that is being written from one that was abandoned.
export function lockRecording(id) {
  return new Promise((resolve, reject) => {
    const request = navigator.locks.request(LOCK_PREFIX + id, () => {
      return new Promise((releaseLock) => {
        resolve(releaseLock);
      });
    });
    request.catch(reject);
  });
}

// Returns the ids of all recordings that are being written, in any tab.
export async function getLockedIds() {
  const locks = await navigator.locks.query();
  const ids = [];
  for (const lock of locks.held) {
    if (lock.name.startsWith(LOCK_PREFIX)) {
      ids.push(lock.name.slice(LOCK_PREFIX.length));
    }
  }
  return ids;
}

export function isBeingRecorded(recording, lockedIds) {
  return recording.status === 'recording' && lockedIds.includes(recording.id);
}

// Deletes files that no recording uses, such as those of an export that was interrupted.
// The order matters: files first, then locks, then recordings. That way a recording
// that is just finishing is never deleted by mistake.
export async function deleteUnusedFiles() {
  const fileNames = await getAllFileNames();
  const lockedIds = await getLockedIds();
  const recordings = await getAllRecordings();

  const usedFileNames = [];
  for (const recording of recordings) {
    usedFileNames.push(...Object.values(recording.tracks));
  }

  const unusedFileNames = [];
  for (const fileName of fileNames) {
    const recordingId = fileName.split('.')[0];
    if (!usedFileNames.includes(fileName) && !lockedIds.includes(recordingId)) {
      unusedFileNames.push(fileName);
    }
  }
  await removeFiles(unusedFileNames);
}
