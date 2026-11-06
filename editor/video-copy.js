// Copies the picture of a recording without re-encoding it, which is fast and keeps the quality.
//
// A video can only be cut at a key frame: a frame that is stored completely. Other frames only
// store what changed. If the trim starts between two key frames, the frames up to the next
// key frame are re-encoded and everything after it is copied.

import { EncodedPacket, EncodedPacketSink, VideoSampleSink } from '../vendor/mediabunny.js';

const START_BITS_PER_SECOND = 12000000; // for the re-encoded start; a bit extra to hide the switch
const FRAMES_PER_SECOND = 30;
const MAX_WAITING_FRAMES = 8;
const TIME_TOLERANCE = 0.001; // seconds
const SETTINGS_UNIT_TYPE = 7; // the H.264 number for a "sequence parameter set"
const CHECK_KEY_FRAMES = { verifyKeyPackets: true };

// Gives the frames between start and end (in seconds), one at a time. The first one is at time 0.
// Each result is { packet, decoderConfig }.
export async function* copyVideo(videoTrack, start, end) {
  const sink = new EncodedPacketSink(videoTrack);
  const originalConfig = await videoTrack.getDecoderConfig();
  if (videoTrack.codec !== 'avc' || !originalConfig || !originalConfig.description) {
    throw new Error('not an H.264 recording');
  }

  let decoderConfig = originalConfig;
  let originalSettings = null; // only needed after a re-encoded start
  let keyFrame = await sink.getKeyPacket(start, CHECK_KEY_FRAMES);
  if (keyFrame === null) {
    keyFrame = await sink.getFirstKeyPacket(CHECK_KEY_FRAMES);
  }

  const startsBetweenKeyFrames = keyFrame.timestamp < start - TIME_TOLERANCE;
  if (startsBetweenKeyFrames) {
    keyFrame = await sink.getNextKeyPacket(keyFrame, CHECK_KEY_FRAMES);
    const isLastPart = keyFrame === null || keyFrame.timestamp >= end;
    const reencodeUntil = isLastPart ? end : keyFrame.timestamp;

    const reencoded = await reencode(videoTrack, originalConfig, start, reencodeUntil);
    decoderConfig = reencoded.decoderConfig;
    for (const packet of reencoded.packets) {
      yield { packet, decoderConfig };
    }
    if (isLastPart) {
      return;
    }
    originalSettings = readSettings(originalConfig.description);
  }

  let isFirstFrame = !startsBetweenKeyFrames;
  let previousTime = -1;
  for await (const packet of sink.packets(keyFrame)) {
    if (packet.timestamp <= previousTime) {
      throw new Error('frames are out of order');
    }
    previousTime = packet.timestamp;
    if (packet.timestamp >= end) {
      return;
    }

    let data = packet.data;
    if (originalSettings !== null && packet.type === 'key' && !containsSettings(data)) {
      data = joinBytes(originalSettings, data);
    }
    const newTime = isFirstFrame ? 0 : Math.max(0, packet.timestamp - start);
    const newEnd = Math.min(packet.timestamp + packet.duration, end) - start;
    isFirstFrame = false;
    const newPacket = packet.clone({
      data,
      timestamp: newTime,
      duration: Math.max(0, newEnd - newTime),
    });
    yield { packet: newPacket, decoderConfig };
  }
}

// Decodes the frames between start and end and encodes them again, starting with a key frame.
async function reencode(videoTrack, originalConfig, start, end) {
  const encoderConfig = {
    codec: originalConfig.codec,
    width: originalConfig.codedWidth,
    height: originalConfig.codedHeight,
    bitrate: START_BITS_PER_SECOND,
    framerate: FRAMES_PER_SECOND,
    avc: { format: 'avc' },
  };
  const support = await VideoEncoder.isConfigSupported(encoderConfig);
  if (!support.supported) {
    throw new Error('no H.264 encoder');
  }

  const packets = [];
  let decoderConfig = null;
  let encoderError = null;
  const encoder = new VideoEncoder({
    output: (chunk, details) => {
      if (decoderConfig === null && details && details.decoderConfig) {
        decoderConfig = details.decoderConfig;
      }
      packets.push(EncodedPacket.fromEncodedChunk(chunk));
    },
    error: (error) => {
      encoderError = error;
    },
  });
  encoder.configure(encoderConfig);

  try {
    const samples = new VideoSampleSink(videoTrack).samples(start, end);
    let isFirstFrame = true;
    for await (const sample of samples) {
      encodeSample(encoder, sample, start, isFirstFrame);
      isFirstFrame = false;
      await waitForEncoder(encoder);
      if (encoderError !== null) {
        throw encoderError;
      }
    }
    await encoder.flush();
  } finally {
    if (encoder.state !== 'closed') {
      encoder.close();
    }
  }

  if (encoderError !== null) {
    throw encoderError;
  }
  if (packets.length === 0 || decoderConfig === null || !decoderConfig.description) {
    throw new Error('the start could not be re-encoded');
  }
  return { packets, decoderConfig };
}

function encodeSample(encoder, sample, start, isKeyFrame) {
  const originalFrame = sample.toVideoFrame();
  const newTime = Math.max(0, sample.timestamp - start);
  const frame = new VideoFrame(originalFrame, {
    timestamp: Math.round(newTime * 1000000), // video frames count in microseconds
    duration: Math.round(sample.duration * 1000000),
  });
  encoder.encode(frame, { keyFrame: isKeyFrame });
  frame.close();
  originalFrame.close();
  sample.close();
}

// Waits while the encoder has a lot to do, so frames don't fill up the memory.
async function waitForEncoder(encoder) {
  while (encoder.state === 'configured' && encoder.encodeQueueSize > MAX_WAITING_FRAMES) {
    await new Promise((resolve) => {
      encoder.addEventListener('dequeue', resolve, { once: true });
      setTimeout(resolve, 500); // in case the encoder stops with an error
    });
  }
}

// ---------- H.264 settings ----------
// A decoder needs the video's settings (called SPS and PPS) to understand its frames. The re-encoded
// start has different settings from the original, so the original ones are repeated in front of
// each copied key frame.
//
// Inside an MP4 file, a frame is a list of units: 4 bytes with the length, then the unit itself.
// The type of a unit is in the last 5 bits of its first byte.

// Reads the settings from the file's description (the "avcC" box) as a list of units.
function readSettings(description) {
  const bytes = toBytes(description);
  const version = bytes[0];
  const lengthSize = (bytes[4] & 0b11) + 1;
  if (version !== 1 || lengthSize !== 4) {
    throw new Error('unexpected H.264 layout');
  }

  const units = [];
  let position = 5;
  function readUnits(count) {
    for (let i = 0; i < count; i++) {
      const highByte = bytes[position];
      const lowByte = bytes[position + 1];
      const length = highByte * 256 + lowByte;
      const unit = bytes.subarray(position + 2, position + 2 + length);
      units.push(0, 0, highByte, lowByte, ...unit);
      position += 2 + length;
    }
  }

  const sequenceSetCount = bytes[position] & 0b11111;
  position++;
  readUnits(sequenceSetCount);
  const pictureSetCount = bytes[position];
  position++;
  readUnits(pictureSetCount);
  return new Uint8Array(units);
}

function containsSettings(frame) {
  const view = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);
  let position = 0;
  while (position + 4 < frame.length) {
    const unitLength = view.getUint32(position);
    const unitType = frame[position + 4] & 0b11111;
    if (unitType === SETTINGS_UNIT_TYPE) {
      return true;
    }
    position += 4 + unitLength;
  }
  return false;
}

function toBytes(data) {
  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }
  return new Uint8Array(data);
}

function joinBytes(first, second) {
  const joined = new Uint8Array(first.length + second.length);
  joined.set(first, 0);
  joined.set(second, first.length);
  return joined;
}
