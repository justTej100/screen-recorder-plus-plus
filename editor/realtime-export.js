// The slow way to export: plays the recording and records the result, so it takes as long as
// the video. It is only used when the fast way (fast-export.js) doesn't work.

import { getTrackFileName } from '../util/files.js';
import { createAudioOutput, recordToFile, SAMPLE_RATE, stopAllRecorders } from '../util/media.js';
import { find } from '../util/page.js';
import { keepInSync } from '../util/timing.js';
import { isMutedAt, updateVoiceover } from './muted-parts.js';

const UPDATE_INTERVAL = 20; // milliseconds
const FULLY_LOADED = 4; // an audio element's readyState when it can play to the end

// job is described in export.js.
export async function exportInRealTime(job) {
  job.cancelSignal.throwIfAborted();
  const video = find('#xv');
  const audioContext = new AudioContext({ sampleRate: SAMPLE_RATE, latencyHint: 'playback' });
  const sound = createSound(audioContext, job);
  const fileRecorders = [];

  // This promise never succeeds. It fails when the export is cancelled or a recorder breaks.
  let stopWithError;
  const problem = new Promise((resolve, reject) => {
    stopWithError = reject;
  });
  problem.catch(() => {}); // Promise.race() below passes the error on
  job.cancelSignal.addEventListener('abort', () => stopWithError(job.cancelSignal.reason));

  try {
    const exporting = playAndRecord(job, video, sound, audioContext, fileRecorders, stopWithError);
    await Promise.race([exporting, problem]);
    const writeError = await stopAllRecorders(fileRecorders);
    if (writeError !== null) {
      throw new Error(writeError);
    }
  } finally {
    clearInterval(sound.updateTimer);
    video.pause();
    for (const player of sound.allPlayers) {
      player.pause();
    }
    await stopAllRecorders(fileRecorders);
    audioContext.close();
    for (const url of sound.voiceoverUrls) {
      URL.revokeObjectURL(url);
    }
    video.hidden = true;
    video.removeAttribute('src');
    video.load();
  }
}

async function playAndRecord(job, video, sound, audioContext, fileRecorders, onError) {
  const { start, end, mutedParts } = job;
  const pictureAndSound = [video, ...sound.trackPlayers];

  function startRecorder(trackName, stream, hasVideo) {
    const fileName = getTrackFileName(job.id, trackName);
    job.tracks[trackName] = fileName;
    const fileRecorder = recordToFile({
      stream,
      fileName,
      hasVideo,
      extraOptions: {},
      onError: (message) => onError(new Error(message)),
    });
    fileRecorders.push(fileRecorder);
  }

  function updateMute(time) {
    if (sound.microphoneVolume !== null) {
      sound.microphoneVolume.gain.value = isMutedAt(time, mutedParts) ? 0 : 1;
    }
  }

  // Load everything and go to the start first, so all tracks begin together.
  video.hidden = false;
  video.muted = true;
  video.src = job.trackUrls.main;
  await waitForEvent(video, 'loadedmetadata');
  for (const player of sound.allPlayers) {
    if (player.readyState < FULLY_LOADED) {
      await waitForEvent(player, 'canplaythrough');
    }
  }
  if (start > 0) {
    for (const element of pictureAndSound) {
      element.currentTime = start;
      await waitForEvent(element, 'seeked');
    }
  }
  updateMute(start); // before anything plays, so a muted start is silent from the first moment
  await audioContext.resume();
  job.cancelSignal.throwIfAborted();

  const mainStream = new MediaStream([
    ...video.captureStream().getVideoTracks(),
    ...sound.mixedOutput.stream.getAudioTracks(),
  ]);
  startRecorder('main', mainStream, true);
  if (sound.voiceOutput !== null) {
    startRecorder('mic', sound.voiceOutput.stream, false);
  }
  if (sound.systemOutput !== null) {
    startRecorder('sys', sound.systemOutput.stream, false);
  }

  const starting = [];
  for (const element of pictureAndSound) {
    starting.push(element.play());
  }
  await Promise.all(starting);

  await new Promise((resolve) => {
    sound.updateTimer = setInterval(() => {
      const time = video.currentTime;
      if (time >= end || video.ended) {
        resolve();
        return;
      }
      for (const player of sound.trackPlayers) {
        keepInSync(player, time);
      }
      updateMute(time);
      for (const { part, player } of sound.voiceovers) {
        updateVoiceover(part, player, time, true);
      }
      job.showProgress(Math.max(0, time - start));
    }, UPDATE_INTERVAL);
  });
}

// Connects the recording's sound files and the voiceovers to outputs that can be recorded.
function createSound(audioContext, job) {
  const { trackUrls, mutedParts } = job;
  const sound = {
    mixedOutput: createAudioOutput(audioContext),
    voiceOutput: null, // microphone and voiceovers
    systemOutput: null,
    microphoneVolume: null,
    allPlayers: [],
    trackPlayers: [], // the same without the voiceovers
    voiceovers: [], // { part, player }
    voiceoverUrls: [],
    updateTimer: null,
  };

  // Every sound goes to the mixed output, and to its own output if it has one.
  function addPlayer(url, ownOutput) {
    const player = new Audio(url);
    const volume = audioContext.createGain();
    audioContext.createMediaElementSource(player).connect(volume);
    volume.connect(sound.mixedOutput);
    if (ownOutput !== null) {
      volume.connect(ownOutput);
    }
    sound.allPlayers.push(player);
    return { player, volume };
  }

  if (trackUrls.mic) {
    sound.voiceOutput = createAudioOutput(audioContext);
    const microphone = addPlayer(trackUrls.mic, sound.voiceOutput);
    sound.microphoneVolume = microphone.volume;
    sound.trackPlayers.push(microphone.player);
  }
  if (trackUrls.sys) {
    sound.systemOutput = createAudioOutput(audioContext);
    sound.trackPlayers.push(addPlayer(trackUrls.sys, sound.systemOutput).player);
  }
  if (trackUrls.mix) {
    sound.trackPlayers.push(addPlayer(trackUrls.mix, null).player);
  }
  for (const part of mutedParts) {
    if (part.voiceover !== null) {
      if (sound.voiceOutput === null) {
        sound.voiceOutput = createAudioOutput(audioContext);
      }
      const url = URL.createObjectURL(part.voiceover);
      const { player } = addPlayer(url, sound.voiceOutput);
      sound.voiceoverUrls.push(url);
      sound.voiceovers.push({ part, player });
    }
  }
  return sound;
}

function waitForEvent(element, eventName) {
  return new Promise((resolve, reject) => {
    element.addEventListener(eventName, resolve, { once: true });
    element.addEventListener(
      'error',
      () => reject(new Error('part of the recording can’t be read')),
      { once: true },
    );
  });
}
