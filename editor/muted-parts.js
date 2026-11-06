// Muted parts are stretches of the recording where your voice is turned off.
//
// A muted part looks like this: { start, end, voiceover, player }
// start and end are in seconds. voiceover is the replacement recording (a Blob) and
// player is the audio element that plays it. Both are null until one is recorded.

export function createMutedPart(start, end) {
  return { start, end, voiceover: null, player: null };
}

export function isMutedAt(time, mutedParts) {
  for (const part of mutedParts) {
    if (time >= part.start && time < part.end) {
      return true;
    }
  }
  return false;
}

// Plays a voiceover while the video is inside its muted part, and pauses it otherwise.
export function updateVoiceover(part, player, videoTime, isVideoPlaying) {
  const isInside = videoTime >= part.start && videoTime < part.end;
  const shouldPlay = isVideoPlaying && isInside;
  if (shouldPlay && player.paused) {
    player.currentTime = videoTime - part.start;
    player.play();
  } else if (!shouldPlay && !player.paused) {
    player.pause();
  }
}
