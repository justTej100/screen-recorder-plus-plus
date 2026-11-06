// How your voice sounds: the presets, the three sliders and the filters behind them.

import { find } from '../util/page.js';
import { createAudioOutput } from '../util/media.js';

// lowCut is in hertz: anything deeper, such as rumble, is removed.
const PRESETS = {
  'Clear voice': { low: -2, mid: 3, high: 2, lowCut: 90 },
  Podcast: { low: 3, mid: 2, high: 1, lowCut: 80 },
  'Reduce room': { low: -5, mid: 1, high: 0, lowCut: 120 },
  Flat: { low: 0, mid: 0, high: 0, lowCut: 60 },
};
const DEFAULT_PRESET = 'Clear voice';

// Both sets of filters follow the sliders while they are in use.
let recordingFilters = null;
let testFilters = null;

export function setUpPresets() {
  const presetMenu = find('#preset');
  for (const name in PRESETS) {
    presetMenu.append(new Option(name));
  }
  presetMenu.addEventListener('change', applyPreset);
  find('#low').addEventListener('input', updateFilters);
  find('#mid').addEventListener('input', updateFilters);
  find('#high').addEventListener('input', updateFilters);
  applyPreset();
}

// Moves the sliders to the chosen preset.
export function applyPreset() {
  const presetMenu = find('#preset');
  if (!PRESETS[presetMenu.value]) {
    presetMenu.value = DEFAULT_PRESET;
  }
  const preset = PRESETS[presetMenu.value];
  find('#low').value = preset.low;
  find('#mid').value = preset.mid;
  find('#high').value = preset.high;
  updateFilters();
}

export function updateFilters() {
  if (recordingFilters !== null) {
    matchSliders(recordingFilters);
  }
  if (testFilters !== null) {
    matchSliders(testFilters);
  }
}

function matchSliders(filters) {
  const preset = PRESETS[find('#preset').value];
  filters.lowCut.frequency.value = preset.lowCut;
  filters.low.gain.value = Number(find('#low').value);
  filters.mid.gain.value = Number(find('#mid').value);
  filters.high.gain.value = Number(find('#high').value);
}

// Sound goes in at lowCut and comes out of compressor, which evens out loud and quiet parts.
function createFilters(audioContext) {
  const filters = {
    lowCut: new BiquadFilterNode(audioContext, { type: 'highpass', Q: 0.7 }),
    low: new BiquadFilterNode(audioContext, { type: 'lowshelf', frequency: 120 }),
    mid: new BiquadFilterNode(audioContext, { type: 'peaking', frequency: 2500, Q: 1 }),
    high: new BiquadFilterNode(audioContext, { type: 'highshelf', frequency: 8000 }),
    compressor: new DynamicsCompressorNode(audioContext, {
      threshold: -24,
      ratio: 3,
      attack: 0.01,
      release: 0.25,
    }),
  };
  filters.lowCut.connect(filters.low);
  filters.low.connect(filters.mid);
  filters.mid.connect(filters.high);
  filters.high.connect(filters.compressor);
  matchSliders(filters);
  return filters;
}

// The microphone test uses the same filters as a recording, so both sound the same.
export function createTestFilters(audioContext) {
  testFilters = createFilters(audioContext);
  return testFilters;
}

// Builds the sound of a recording. Returns outputs that can be recorded:
// mixed has everything, microphone and system have one sound each (or are null).
// analyser measures the microphone's loudness.
export function createRecordingSound(audioContext, microphoneStream, systemTracks) {
  const sound = {
    mixed: createAudioOutput(audioContext),
    microphone: null,
    system: null,
    analyser: null,
  };

  if (microphoneStream) {
    const source = audioContext.createMediaStreamSource(microphoneStream);
    recordingFilters = createFilters(audioContext);
    sound.analyser = new AnalyserNode(audioContext, { fftSize: 1024 });
    sound.microphone = createAudioOutput(audioContext);
    source.connect(recordingFilters.lowCut);
    recordingFilters.compressor.connect(sound.analyser);
    sound.analyser.connect(sound.mixed);
    sound.analyser.connect(sound.microphone);
  }

  if (systemTracks.length > 0) {
    const source = audioContext.createMediaStreamSource(new MediaStream(systemTracks));
    sound.system = createAudioOutput(audioContext);
    source.connect(sound.mixed);
    source.connect(sound.system);
  }
  return sound;
}
