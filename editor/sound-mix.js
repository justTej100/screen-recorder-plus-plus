// Reads, mutes and mixes sound for the fast export.
//
// Sound is handled in blocks: { firstSample, length, channels: [left, right] }
// Samples are counted from the start of the trim. There are SAMPLE_RATE samples in a second.

import { AudioSampleSink, BlobSource, Input, MP4 } from '../vendor/mediabunny.js';
import { SAMPLE_RATE } from '../util/media.js';

const FADE_SAMPLES = 144; // 3 milliseconds
const ROUNDING_SAMPLES = 240; // 5 milliseconds; smaller gaps are rounding errors

export function createSilentBlock(firstSample, length) {
  return {
    firstSample,
    length,
    channels: [new Float32Array(length), new Float32Array(length)],
  };
}

export function copyBlock(block) {
  return {
    firstSample: block.firstSample,
    length: block.length,
    channels: [block.channels[0].slice(), block.channels[1].slice()],
  };
}

// Adds the part of a sound that overlaps the target block.
export function addSound(target, sound) {
  const targetEnd = target.firstSample + target.length;
  const soundEnd = sound.firstSample + sound.length;
  const from = Math.max(target.firstSample, sound.firstSample);
  const to = Math.min(targetEnd, soundEnd);

  for (let channel = 0; channel < 2; channel++) {
    const targetSamples = target.channels[channel];
    const soundSamples = sound.channels[channel];
    for (let i = from; i < to; i++) {
      targetSamples[i - target.firstSample] += soundSamples[i - sound.firstSample];
    }
  }
}

// Silences a block between two times, with a short fade just outside them so the cut doesn't click.
export function silenceBetween(block, startSeconds, endSeconds) {
  const muteStart = startSeconds * SAMPLE_RATE;
  const muteEnd = endSeconds * SAMPLE_RATE;
  const blockEnd = block.firstSample + block.length;
  const from = Math.max(block.firstSample, Math.ceil(muteStart - FADE_SAMPLES));
  const to = Math.min(blockEnd, muteEnd + FADE_SAMPLES);

  for (let i = from; i < to; i++) {
    let volume = 0;
    if (i < muteStart) {
      volume = (muteStart - i) / FADE_SAMPLES;
    } else if (i >= muteEnd) {
      volume = (i - muteEnd) / FADE_SAMPLES;
    }
    block.channels[0][i - block.firstSample] *= volume;
    block.channels[1][i - block.firstSample] *= volume;
  }
}

// Decodes a voiceover. trimStart is where the exported part begins, in seconds.
export async function loadVoiceover(part, trimStart) {
  const decoder = new OfflineAudioContext(2, 1, SAMPLE_RATE);
  const audio = await decoder.decodeAudioData(await part.voiceover.arrayBuffer());
  const left = audio.getChannelData(0);
  const right = audio.numberOfChannels > 1 ? audio.getChannelData(1) : left;
  const partLength = Math.round((part.end - part.start) * SAMPLE_RATE);
  return {
    firstSample: Math.round((part.start - trimStart) * SAMPLE_RATE),
    length: Math.min(audio.length, partLength),
    channels: [left, right],
  };
}

// Opens the sound of a file. Returns null if the file has none.
// Blocks must be asked for in order, because the file is read bit by bit to save memory.
export async function openSound(file, start, end) {
  const input = new Input({ source: new BlobSource(file), formats: [MP4] });
  const track = await input.getPrimaryAudioTrack();
  if (track === null) {
    input.dispose();
    return null;
  }
  if (!(await track.canDecode()) || track.sampleRate !== SAMPLE_RATE) {
    input.dispose();
    throw new Error('this sound format can’t be read quickly');
  }

  const samples = new AudioSampleSink(track).samples(start, end);
  let pieces = []; // decoded sound that is still needed
  let decodedUntil = null; // sample number
  let isAtEnd = false;

  async function decodeNextPiece() {
    const next = await samples.next();
    if (next.done) {
      isAtEnd = true;
      return;
    }
    const sample = next.value;
    const length = sample.numberOfFrames;
    let firstSample = Math.round((sample.timestamp - start) * SAMPLE_RATE);
    if (decodedUntil !== null && Math.abs(firstSample - decodedUntil) < ROUNDING_SAMPLES) {
      firstSample = decodedUntil;
    }
    const left = readChannel(sample, 0);
    const right = sample.numberOfChannels > 1 ? readChannel(sample, 1) : left;
    sample.close();
    pieces.push({ firstSample, length, channels: [left, right] });
    decodedUntil = firstSample + length;
  }

  // Adds this file's sound to a block.
  async function addTo(block) {
    const blockEnd = block.firstSample + block.length;
    while (!isAtEnd && (decodedUntil === null || decodedUntil < blockEnd)) {
      await decodeNextPiece();
    }

    const piecesForLater = [];
    for (const piece of pieces) {
      addSound(block, piece);
      if (piece.firstSample + piece.length > blockEnd) {
        piecesForLater.push(piece);
      }
    }
    pieces = piecesForLater;
  }

  async function close() {
    await samples.return();
    input.dispose();
  }
  return { addTo, close };
}

function readChannel(sample, channel) {
  const values = new Float32Array(sample.numberOfFrames);
  sample.copyTo(values, { planeIndex: channel, format: 'f32-planar' });
  return values;
}
