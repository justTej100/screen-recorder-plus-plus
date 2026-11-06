// Keeping sound and picture together, and waiting for things to happen.

const SMALL_DRIFT = 0.03; // seconds; too small to notice
const LARGE_DRIFT = 0.3; // seconds; too far off to correct gently
const MAX_SPEED_CHANGE = 0.1;

export function wait(milliseconds) {
  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}

// How fast a sound should play to catch up with the video.
// drift is how many seconds the sound is ahead (negative when it is behind).
// Returns null when the sound is so far off that it should jump instead.
export function getCatchUpSpeed(drift) {
  const distance = Math.abs(drift);
  if (distance > LARGE_DRIFT) {
    return null;
  }
  if (distance <= SMALL_DRIFT) {
    return 1;
  }
  const change = Math.min(distance, MAX_SPEED_CHANGE);
  if (drift > 0) {
    return 1 - change;
  }
  return 1 + change;
}

// Keeps an audio element at the same position as the video.
export function keepInSync(audio, videoTime) {
  if (audio.seeking) {
    return;
  }
  const speed = getCatchUpSpeed(audio.currentTime - videoTime);
  if (speed === null) {
    audio.playbackRate = 1;
    audio.currentTime = videoTime;
  } else if (audio.playbackRate !== speed) {
    audio.playbackRate = speed;
  }
}
