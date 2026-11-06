// Microphone, sound and recording helpers used by both the recorder and the editor.

import { createFileWriter } from './file-writer.js';

export const SAMPLE_RATE = 48000;
export const AUDIO_BITS_PER_SECOND = 192000;
const VIDEO_BITS_PER_SECOND = 8000000;
const SAVE_INTERVAL = 2000; // milliseconds; a crash loses only the last few seconds

const VIDEO_TYPES = [
  'video/mp4;codecs=avc1.640028,mp4a.40.2',
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4',
];
const AUDIO_TYPES = ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4'];

// Returns the first type this browser can record, or undefined.
function findSupportedType(types) {
  for (const type of types) {
    if (MediaRecorder.isTypeSupported(type)) {
      return type;
    }
  }
  return undefined;
}

export function canRecordVideo() {
  return findSupportedType(VIDEO_TYPES) !== undefined;
}

// Asks for the microphone. An empty deviceId means the system default.
export function openMicrophone(reduceNoise, deviceId) {
  const options = {
    echoCancellation: false,
    noiseSuppression: reduceNoise,
    autoGainControl: false,
    channelCount: 1,
    sampleRate: SAMPLE_RATE,
  };
  if (deviceId) {
    options.deviceId = deviceId;
  }
  return navigator.mediaDevices.getUserMedia({ audio: options });
}

// Turns off a screen, camera or microphone. Does nothing if there is no stream.
export function stopStream(stream) {
  if (!stream) {
    return;
  }
  for (const track of stream.getTracks()) {
    track.stop();
  }
}

// Creates an output that can be recorded. It always carries sound, even if only silence:
// without any sound, Chrome's MP4 recorder cuts the video short.
export function createAudioOutput(audioContext) {
  const output = audioContext.createMediaStreamDestination();
  const silence = new ConstantSourceNode(audioContext, { offset: 0 });
  silence.connect(output);
  silence.start();
  return output;
}

// Measures the sound right now. Both values go from 0 (silent) to about 1 (as loud as possible).
export function measureLoudness(analyser) {
  const samples = new Float32Array(analyser.fftSize);
  analyser.getFloatTimeDomainData(samples);

  let peak = 0;
  let sumOfSquares = 0;
  for (const sample of samples) {
    peak = Math.max(peak, Math.abs(sample));
    sumOfSquares += sample * sample;
  }
  return { peak, average: Math.sqrt(sumOfSquares / samples.length) };
}

// Shows the loudness as the width of a bar.
export function showLoudness(bar, averageLoudness) {
  const percent = Math.min(100, averageLoudness * 300);
  bar.style.width = percent + '%';
}

// Starts recording a stream into a file.
// extraOptions are added to the MediaRecorder options. onError gets a message if recording fails.
export function recordToFile({ stream, fileName, hasVideo, extraOptions, onError }) {
  const options = { audioBitsPerSecond: AUDIO_BITS_PER_SECOND, ...extraOptions };
  if (hasVideo) {
    options.mimeType = findSupportedType(VIDEO_TYPES);
    options.videoBitsPerSecond = VIDEO_BITS_PER_SECOND;
  } else {
    options.mimeType = findSupportedType(AUDIO_TYPES);
  }

  const recorder = new MediaRecorder(stream, options);
  const stopped = new Promise((resolve) => {
    recorder.onstop = resolve;
  });
  recorder.onerror = (event) => {
    onError(event.error ? event.error.message : 'the recorder failed');
  };
  recorder.start(SAVE_INTERVAL);

  // Created after start(), so nothing is left open if the recorder can't start.
  const writer = createFileWriter(fileName, onError);
  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) {
      writer.append(event.data);
    }
  };

  // Finishes the file. Returns an error message, or null if all went well.
  async function stop() {
    if (recorder.state !== 'inactive') {
      recorder.stop();
    }
    await stopped;
    return writer.close();
  }

  return {
    pause: () => recorder.pause(),
    resume: () => recorder.resume(),
    stop,
  };
}

// Stops several file recordings together. Returns the first error message, or null.
export async function stopAllRecorders(fileRecorders) {
  const stopping = [];
  for (const fileRecorder of fileRecorders) {
    stopping.push(fileRecorder.stop());
  }
  const errors = await Promise.all(stopping);
  for (const error of errors) {
    if (error) {
      return error;
    }
  }
  return null;
}

// Records a short piece of sound in memory. "finished" gives the recorded sound after stop() is called.
export function recordToMemory(stream) {
  const mimeType = findSupportedType(AUDIO_TYPES);
  const recorder = new MediaRecorder(stream, {
    mimeType,
    audioBitsPerSecond: AUDIO_BITS_PER_SECOND,
  });
  const pieces = [];
  recorder.ondataavailable = (event) => pieces.push(event.data);
  const finished = new Promise((resolve) => {
    recorder.onstop = () => resolve(new Blob(pieces, { type: 'audio/mp4' }));
  });
  recorder.start();

  function stop() {
    if (recorder.state !== 'inactive') {
      recorder.stop();
    }
  }
  return { stop, finished };
}
