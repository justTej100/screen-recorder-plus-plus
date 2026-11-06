// Files in the extension's private storage. They stay on this computer.

const DOWNLOAD_LINK_LIFETIME = 60000; // milliseconds

export async function getFile(name) {
  const folder = await navigator.storage.getDirectory();
  const handle = await folder.getFileHandle(name);
  return handle.getFile();
}

export async function getAllFileNames() {
  const folder = await navigator.storage.getDirectory();
  const names = [];
  for await (const name of folder.keys()) {
    names.push(name);
  }
  return names;
}

export async function removeFiles(names) {
  const folder = await navigator.storage.getDirectory();
  for (const name of names) {
    try {
      await folder.removeEntry(name);
    } catch {
      // The file is already gone or still being written, so there is nothing to do.
    }
  }
}

// Every recording has up to three files: main (picture and all sound), mic and sys (system sound).
export function getTrackFileName(recordingId, trackName) {
  return recordingId + '.' + trackName + '.mp4';
}

// Saves a file to the person's Downloads folder.
export function downloadFile(file, name) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), DOWNLOAD_LINK_LIFETIME);
}
