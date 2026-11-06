// Exports the edited recording as a new recording in the library.
// Voice and system sound also get their own files, so an edited copy can be edited again.

import { downloadFile, getFile, removeFiles } from '../util/files.js';
import { find } from '../util/page.js';
import { createRecordingId, lockRecording, saveRecording } from '../util/recordings.js';
import { formatTime, makeSafeFileName } from '../util/text.js';
import { exportFast, FileWriteError } from './fast-export.js';
import { exportInRealTime } from './realtime-export.js';

// project is described in main.js.
export async function exportRecording(project) {
  const progress = find('#prog');
  const downloadButton = find('#dl');
  const cancelButton = find('#cancelExp');
  const exportButton = find('#export');

  const canceller = new AbortController();
  const id = createRecordingId();
  const length = project.trimEnd - project.trimStart;
  let progressNote = '';

  // Both ways to export take the same job.
  const job = {
    id,
    recording: project.recording,
    trackUrls: project.trackUrls,
    start: project.trimStart,
    end: project.trimEnd,
    mutedParts: [...project.mutedParts], // a copy, so later edits don't affect this export
    tracks: {}, // file names, filled in as the files are created
    cancelSignal: canceller.signal,
    showProgress: (seconds) => {
      progress.textContent = `Exporting ${formatTime(seconds)} / ${formatTime(length)}${progressNote}`;
    },
  };

  exportButton.disabled = true;
  downloadButton.hidden = true;
  cancelButton.hidden = false;
  cancelButton.onclick = () => canceller.abort();
  progress.textContent = 'Preparing…';

  const releaseLock = await lockRecording(id);
  try {
    try {
      progress.dataset.how = 'fast'; // the tests check which way was used
      await exportFast(job);
    } catch (error) {
      // A full disk would stop the slow way too.
      if (canceller.signal.aborted || error instanceof FileWriteError) {
        throw error;
      }
      console.warn('Fast export not possible, playing in real time instead:', error);
      await removeFiles(Object.values(job.tracks));
      job.tracks = {};
      progressNote = '. This one plays in real time, so keep this tab visible.';
      progress.dataset.how = 'realtime';
      await exportInRealTime(job);
    }

    canceller.signal.throwIfAborted(); // Cancel also works during the last moments
    await saveRecording({
      id,
      title: getEditedTitle(project.recording.title),
      created: Date.now(),
      dur: length,
      status: 'done',
      tracks: job.tracks,
    });
    progress.textContent = 'Done. Also saved to your library.';
    downloadButton.hidden = false;
    downloadButton.onclick = async () => {
      const file = await getFile(job.tracks.main);
      downloadFile(file, makeSafeFileName(getEditedTitle(project.recording.title)) + '.mp4');
    };
  } catch (error) {
    await removeFiles(Object.values(job.tracks));
    if (canceller.signal.aborted) {
      progress.textContent = 'Export cancelled.';
    } else {
      progress.textContent = `Export failed: ${error.message}. Your original recording is unchanged.`;
    }
  } finally {
    releaseLock();
    exportButton.disabled = false;
    cancelButton.hidden = true;
  }
}

// Adds "(edited)" once, however often a recording is edited.
function getEditedTitle(title) {
  const ending = ' (edited)';
  if (title.endsWith(ending)) {
    return title;
  }
  return title + ending;
}
