// Measures how long exports of long recordings take, using the real editor.
//
//   npm run bench -- 20 120            lengths in minutes
//   npm run bench -- 20 hidden         with the editor in a background tab
//   npm run bench -- 1 realtime        the slow way
//
// A 30-second recording of a busy 1080p screen is repeated until it is long enough.
// This needs about 8 GB of free disk space per hour of video.

import os from 'node:os';
import { launchChrome, sleep } from '../helpers/chrome.mjs';
import {
  getNewestRecording,
  goTo,
  openEditor,
  openRecorder,
  REMOVE_SOUND_ENCODER,
  startRecording,
  stopRecording,
} from '../helpers/extension.mjs';

const MAX_EXPORT_TIME = 3 * 60 * 60 * 1000; // milliseconds
const TRIM_SECONDS = 1.3; // cut from both ends; not at a key frame, so a bit is re-encoded

// Shares a 1920x1080 picture of moving noise, because a simple picture would make small files.
const BUSY_SCREEN = `
  if (location.pathname === '/recorder.html') {
    const originalGetDisplayMedia = navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getDisplayMedia = async (options) => {
      const noise = document.createElement('canvas');
      noise.width = 480;
      noise.height = 270;
      const noiseContext = noise.getContext('2d');
      const image = noiseContext.createImageData(480, 270);
      for (let i = 0; i < image.data.length; i++) {
        const isOpacity = i % 4 === 3;
        image.data[i] = isOpacity ? 255 : Math.random() * 255;
      }
      noiseContext.putImageData(image, 0, 0);

      const canvas = document.createElement('canvas');
      canvas.width = 1920;
      canvas.height = 1080;
      const context = canvas.getContext('2d', { alpha: false });
      setInterval(() => {
        const shift = performance.now() / 20;
        for (let row = 0; row < 5; row++) {
          for (let column = 0; column < 5; column++) {
            const x = column * 480 - ((shift * (row + 1)) % 480);
            const y = row * 270 - (shift % 270);
            context.drawImage(noise, x, y);
          }
        }
      }, 30);

      const realScreen = await originalGetDisplayMedia(options);
      return new MediaStream([
        ...canvas.captureStream(30).getVideoTracks(),
        ...realScreen.getAudioTracks(),
      ]);
    };
  }`;

function readArguments() {
  const words = process.argv.slice(2);
  const lengths = [];
  for (const word of words) {
    if (Number(word) > 0) {
      lengths.push(Number(word));
    }
  }
  if (lengths.length === 0) {
    lengths.push(20);
  }
  return { lengths, isHidden: words.includes('hidden'), isRealTime: words.includes('realtime') };
}

// Creates a long recording by repeating a short one. Returns its details.
function repeatRecording(page, recording, minutes) {
  return page.run(`
    const media = await import('/vendor/mediabunny.js');
    const { createFileWriter } = await import('/util/file-writer.js');
    const { getFile, getTrackFileName } = await import('/util/files.js');
    const { saveRecording } = await import('/util/recordings.js');
    const recording = ${JSON.stringify(recording)};
    const totalSeconds = ${minutes * 60};
    const id = 'bench' + Date.now();
    const tracks = {};
    let repeatEvery = 0; // seconds; the video can only be repeated from a key frame

    async function readPackets(track) {
      const packets = [];
      for await (const packet of new media.EncodedPacketSink(track).packets()) {
        packets.push(packet);
      }
      return packets;
    }

    async function addPackets(source, packets, startTime, decoderConfig) {
      for (const packet of packets) {
        if (packet.timestamp < repeatEvery) {
          const timestamp = Math.max(0, packet.timestamp) + startTime;
          await source.add(packet.clone({ timestamp }), { decoderConfig });
        }
      }
    }

    for (const trackName of ['main', 'mic', 'sys']) {
      const file = await getFile(recording.tracks[trackName]);
      const input = new media.Input({ source: new media.BlobSource(file), formats: [media.MP4] });
      const videoTrack = await input.getPrimaryVideoTrack();
      const audioTrack = await input.getPrimaryAudioTrack();
      tracks[trackName] = getTrackFileName(id, trackName);
      const writer = createFileWriter(tracks[trackName], () => {});
      const stream = new WritableStream({
        write: (chunk) => writer.writeAt(chunk.data.slice().buffer, chunk.position),
      });
      const output = new media.Output({
        format: new media.Mp4OutputFormat({ fastStart: false }),
        target: new media.StreamTarget(stream, { chunked: true, chunkSize: 4194304 }),
      });

      let videoSource = null;
      let videoPackets = [];
      let videoConfig = null;
      if (videoTrack !== null) {
        videoSource = new media.EncodedVideoPacketSource('avc');
        videoPackets = await readPackets(videoTrack);
        videoConfig = await videoTrack.getDecoderConfig();
        output.addVideoTrack(videoSource);
        for (const packet of videoPackets) {
          if (packet.type === 'key') {
            repeatEvery = packet.timestamp;
          }
        }
      }
      const audioSource = new media.EncodedAudioPacketSource(audioTrack.codec);
      const audioPackets = await readPackets(audioTrack);
      const audioConfig = await audioTrack.getDecoderConfig();
      output.addAudioTrack(audioSource);
      await output.start();

      for (let startTime = 0; startTime < totalSeconds; startTime += repeatEvery) {
        await addPackets(videoSource, videoPackets, startTime, videoConfig);
        await addPackets(audioSource, audioPackets, startTime, audioConfig);
      }
      await output.finalize();
      const error = await writer.close();
      if (error !== null) {
        throw new Error(error);
      }
      input.dispose();
    }

    const longRecording = { ...recording, id, title: 'Benchmark', created: Date.now(), tracks };
    await saveRecording(longRecording);
    return longRecording;
  `);
}

function getSizeInGigabytes(page, recording) {
  return page.run(`
    const { getFile } = await import('/util/files.js');
    const file = await getFile('${recording.tracks.main}');
    return (file.size / 1e9).toFixed(2);
  `);
}

function deleteFromLibrary(page, recording) {
  return page.run(`
    const { deleteRecording } = await import('/util/recordings.js');
    await deleteRecording(${JSON.stringify(recording)});
  `);
}

async function measureExport(chrome, recorder, shortRecording, minutes, isHidden) {
  const recording = await repeatRecording(recorder, shortRecording, minutes);
  const editor = await openEditor(chrome, recording);
  const end = minutes * 60;

  // Mute a minute of voice (or less in a short recording) and trim both ends.
  const muteStart = end * 0.3;
  await goTo(editor, muteStart);
  await editor.click('#muteBtn');
  await goTo(editor, muteStart + Math.min(60, end * 0.2));
  await editor.click('#muteBtn');
  await goTo(editor, TRIM_SECONDS);
  await editor.click('#setIn');
  await goTo(editor, end - TRIM_SECONDS);
  await editor.click('#setOut');

  const startTime = performance.now();
  await editor.click('#export');
  if (isHidden) {
    await recorder.bringToFront();
  }
  const tabState = await editor.run('return document.visibilityState');
  const isFinished = `/^(Done|Export failed)/.test(find('#prog').textContent)`;
  await editor.waitUntil(isFinished, 'the export to finish', MAX_EXPORT_TIME);
  const seconds = (performance.now() - startTime) / 1000;

  const message = await editor.getText('#prog');
  if (!message.startsWith('Done')) {
    throw new Error(message);
  }
  const method = await editor.run(`return find('#prog').dataset.how`);
  const exported = await getNewestRecording(recorder);
  const speed = (end - 2 * TRIM_SECONDS) / seconds;
  const inputSize = await getSizeInGigabytes(recorder, recording);
  const outputSize = await getSizeInGigabytes(recorder, exported);
  console.log(
    `${minutes} min, ${inputSize} GB in, ${outputSize} GB out: ${method} export (${tabState} tab) ` +
      `took ${seconds.toFixed(1)}s, ${speed.toFixed(1)}x real time`,
  );

  await editor.close();
  await deleteFromLibrary(recorder, recording);
  await deleteFromLibrary(recorder, exported);
}

const { lengths, isHidden, isRealTime } = readArguments();
const cleanUpSteps = [];
const benchmark = { after: (step) => cleanUpSteps.push(step) }; // launchChrome expects a test
try {
  const pageSetup = isRealTime ? REMOVE_SOUND_ENCODER + BUSY_SCREEN : BUSY_SCREEN;
  const chrome = await launchChrome(benchmark, { pageSetup });
  const recorder = await openRecorder(chrome);
  await startRecording(recorder);
  await sleep(31000);
  await stopRecording(recorder);
  const shortRecording = await getNewestRecording(recorder);

  const chromeVersion = await recorder.run(`return navigator.userAgent.match(/Chrome.\\d+/)[0]`);
  const memory = Math.round(os.totalmem() / 1024 ** 3);
  console.log(`${os.cpus()[0].model.trim()}, ${memory} GB memory, ${chromeVersion}`);
  for (const minutes of lengths) {
    await measureExport(chrome, recorder, shortRecording, minutes, isHidden);
  }
} finally {
  for (const step of cleanUpSteps) {
    await step();
  }
}
