// Turning values into text.

// Turns seconds into 1:05, or 2:01:05 when there are hours.
export function formatTime(totalSeconds) {
  const wholeSeconds = Math.floor(totalSeconds);
  const hours = Math.floor(wholeSeconds / 3600);
  const minutes = Math.floor((wholeSeconds % 3600) / 60);
  const seconds = String(wholeSeconds % 60).padStart(2, '0');

  if (hours > 0) {
    return hours + ':' + String(minutes).padStart(2, '0') + ':' + seconds;
  }
  return minutes + ':' + seconds;
}

// Replaces characters that aren't allowed in file names.
export function makeSafeFileName(name) {
  return name.replace(/[^\w -]+/g, '_');
}
