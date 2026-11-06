// The fast way to export. Edits never change the picture, so it is copied (video-copy.js)
// and only the sound is rebuilt (sound-mix.js).

import {
  AudioSample,
  AudioSampleSource,
  BlobSource,
  canEncodeAudio,
  EncodedVideoPacketSource,
  Input,
  MP4,
  Mp4OutputFormat,
  Output,
  StreamTarget,
} from '../vendor/mediabunny.js';
import { createFileWriter } from '../util/file-writer.js';
import { getFile, getTrackFileName } from '../util/files.js';
import { AUDIO_BITS_PER_SECOND, SAMPLE_RATE } from '../util/media.js';
import {
  addSound,
  copyBlock,
  createSilentBlock,
  loadVoiceover,
  openSound,
  silenceBetween,
} from './sound-mix.js';
import { copyVideo } from './video-copy.js';

const BLOCK_LENGTH = SAMPLE_RATE / 2; // half a second
const WRITE_SIZE = 4 * 1024 * 1024; // bytes

// Saving failed, for example because the disk is full.
export class FileWriteError extends Error {}

// job is described in export.js. Throws an error if this recording can't be exported the fast way.
export async function exportFast(job) {
  const sources = await openSources(job);
  const outputs = [];
  let error = null;
  try {
    await writeOutputs(job, sources, outputs);
  } catch (caughtError) {
    error = caughtError;
  }

  await closeSources(sources);
  for (const output of outputs) {
    if (error !== null) {
      await cancelOutput(output);
    }
    const writeError = await output.writer.close();
    if (writeError !== null) {
      error = new FileWriteError(writeError);
    }
  }
  if (error !== null) {
    throw error;
  }
}

// ---------- Reading ----------

async function openSources(job) {
  const { recording, trackUrls, mutedParts, start, end } = job;
  const mainFile = await getFile(recording.tracks.main);
  const sources = {
    input: new Input({ source: new BlobSource(mainFile), formats: [MP4] }),
    video: null,
    microphone: null,
    system: null,
    mix: null,
    voiceovers: [],
  };

  try {
    const videoTrack = await sources.input.getPrimaryVideoTrack();
    if (videoTrack === null) {
      throw new Error('this recording has no picture');
    }
    sources.video = copyVideo(videoTrack, start, end);
    if (trackUrls.mic) {
      sources.microphone = await openSound(await getFile(recording.tracks.mic), start, end);
    }
    if (trackUrls.sys) {
      sources.system = await openSound(await getFile(recording.tracks.sys), start, end);
    }
    if (trackUrls.mix) {
      sources.mix = await openSound(mainFile, start, end);
    }
    for (const part of mutedParts) {
      if (part.voiceover !== null) {
        sources.voiceovers.push(await loadVoiceover(part, start));
      }
    }
  } catch (error) {
    await closeSources(sources);
    throw error;
  }
  return sources;
}

async function closeSources(sources) {
  if (sources.video !== null) {
    await sources.video.return();
  }
  for (const sound of [sources.microphone, sources.system, sources.mix]) {
    if (sound !== null) {
      await sound.close();
    }
  }
  sources.input.dispose();
}

// ---------- Writing ----------

async function chooseAudioCodec() {
  const options = {
    numberOfChannels: 2,
    sampleRate: SAMPLE_RATE,
    bitrate: AUDIO_BITS_PER_SECOND,
  };
  for (const codec of ['aac', 'opus']) {
    if (await canEncodeAudio(codec, options)) {
      return codec;
    }
  }
  throw new Error('no sound encoder');
}

// Creates one output file and adds it to outputs.
async function openOutput(job, trackName, hasVideo, audioCodec, outputs) {
  const fileName = getTrackFileName(job.id, trackName);
  job.tracks[trackName] = fileName;
  const writer = createFileWriter(fileName, () => {}); // errors show up when writing or closing

  const stream = new WritableStream({
    write: (chunk) => {
      const copy = chunk.data.slice(); // the library may use the original again
      return writer.writeAt(copy.buffer, chunk.position);
    },
  });
  const file = new Output({
    format: new Mp4OutputFormat({ fastStart: false }),
    target: new StreamTarget(stream, { chunked: true, chunkSize: WRITE_SIZE }),
  });
  const output = {
    writer,
    file,
    video: null,
    audio: new AudioSampleSource({ codec: audioCodec, bitrate: AUDIO_BITS_PER_SECOND }),
  };
  outputs.push(output);

  if (hasVideo) {
    output.video = new EncodedVideoPacketSource('avc');
    file.addVideoTrack(output.video);
  }
  file.addAudioTrack(output.audio);
  await file.start();
  return output;
}

async function cancelOutput(output) {
  try {
    await output.file.cancel();
  } catch {
    // The file is deleted anyway.
  }
}

async function writeSound(output, block) {
  const samples = new Float32Array(block.length * 2); // first the left channel, then the right one
  samples.set(block.channels[0], 0);
  samples.set(block.channels[1], block.length);
  const audioSample = new AudioSample({
    data: samples,
    format: 'f32-planar',
    numberOfChannels: 2,
    sampleRate: SAMPLE_RATE,
    timestamp: block.firstSample / SAMPLE_RATE,
  });
  await output.audio.add(audioSample);
  audioSample.close();
}

async function writeOutputs(job, sources, outputs) {
  const audioCodec = await chooseAudioCodec();
  const hasVoice = sources.microphone !== null || sources.voiceovers.length > 0;

  const mainOutput = await openOutput(job, 'main', true, audioCodec, outputs);
  let voiceOutput = null;
  let systemOutput = null;
  if (hasVoice) {
    voiceOutput = await openOutput(job, 'mic', false, audioCodec, outputs);
  }
  if (sources.system !== null) {
    systemOutput = await openOutput(job, 'sys', false, audioCodec, outputs);
  }

  // Sound and picture move forward together, one block at a time, so little is kept in memory.
  const length = job.end - job.start;
  const totalSamples = Math.max(1, Math.round(length * SAMPLE_RATE));
  let nextFrame = await sources.video.next();
  for (let firstSample = 0; firstSample < totalSamples; firstSample += BLOCK_LENGTH) {
    job.cancelSignal.throwIfAborted();
    const blockLength = Math.min(BLOCK_LENGTH, totalSamples - firstSample);
    const isLastBlock = firstSample + blockLength >= totalSamples;

    const voice = await createVoiceBlock(job, sources, firstSample, blockLength);
    const system = createSilentBlock(firstSample, blockLength);
    if (sources.system !== null) {
      await sources.system.addTo(system);
    }
    const mixed = copyBlock(system);
    addSound(mixed, voice);
    if (sources.mix !== null) {
      await sources.mix.addTo(mixed);
    }

    // The three files are written at the same time, because that is faster.
    const writing = [writeSound(mainOutput, mixed)];
    if (voiceOutput !== null) {
      writing.push(writeSound(voiceOutput, voice));
    }
    if (systemOutput !== null) {
      writing.push(writeSound(systemOutput, system));
    }
    await Promise.all(writing);

    const blockEnd = (firstSample + blockLength) / SAMPLE_RATE;
    while (!nextFrame.done && (isLastBlock || nextFrame.value.packet.timestamp < blockEnd)) {
      const { packet, decoderConfig } = nextFrame.value;
      await mainOutput.video.add(packet, { decoderConfig });
      nextFrame = await sources.video.next();
    }
    job.showProgress(Math.min(length, blockEnd));
  }

  job.cancelSignal.throwIfAborted();
  const finishing = [];
  for (const output of outputs) {
    finishing.push(output.file.finalize());
  }
  await Promise.all(finishing);
}

// The microphone without its muted parts, plus the voiceovers.
async function createVoiceBlock(job, sources, firstSample, blockLength) {
  const voice = createSilentBlock(firstSample, blockLength);
  if (sources.microphone !== null) {
    await sources.microphone.addTo(voice);
  }
  for (const part of job.mutedParts) {
    silenceBetween(voice, part.start - job.start, part.end - job.start);
  }
  for (const voiceover of sources.voiceovers) {
    addSound(voice, voiceover);
  }
  return voice;
}
