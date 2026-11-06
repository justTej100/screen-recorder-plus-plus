// The editor page: playing, trimming, muting and recording voiceovers.

import { downloadFile, getFile } from '../util/files.js';
import { ICONS, LINE_ICONS } from '../util/icons.js';
import { openMicrophone, recordToMemory, stopStream } from '../util/media.js';
import { createElement, find } from '../util/page.js';
import { getRecording } from '../util/recordings.js';
import { formatTime, makeSafeFileName } from '../util/text.js';
import { keepInSync } from '../util/timing.js';
import { exportRecording } from './export.js';
import { createMutedPart, isMutedAt, updateVoiceover } from './muted-parts.js';

const UPDATE_INTERVAL = 80; // milliseconds
const SKIP_SECONDS = 5;
const SHORTEST_TRIM = 0.1; // seconds
const SHORTEST_MUTE = 0.2; // seconds

const video = find('#v');
const volumeSlider = find('#volume');

// Everything about the open recording:
//   recording    its details from the library
//   trackUrls    links to its files: main, and mic and sys if they exist.
//                "mix" is used instead when a recording has no separate sound files
//   players      audio elements for mic, sys or mix
//   length, trimStart, trimEnd: in seconds
//   mutedParts   see muted-parts.js
//   isExporting
//   voiceover    { part, recorder } while recording a voiceover, otherwise null
let project = null;
let muteStart = null; // set after the first press of the mute button
let volumeBeforeMute = 1;

// ---------- Opening a recording ----------

async function openRecording() {
  const id = new URLSearchParams(location.search).get('id');
  const recording = await getRecording(id);
  if (!recording) {
    find('#nf').hidden = false;
    return;
  }

  const trackUrls = {};
  for (const trackName in recording.tracks) {
    const file = await getFile(recording.tracks[trackName]);
    trackUrls[trackName] = URL.createObjectURL(file);
  }
  // Copies exported by version 0.1.0 have no separate sound files, so use the sound of the video.
  if (!trackUrls.mic && !trackUrls.sys) {
    trackUrls.mix = trackUrls.main;
  }

  const players = {};
  for (const trackName of ['mic', 'sys', 'mix']) {
    if (trackUrls[trackName]) {
      players[trackName] = new Audio(trackUrls[trackName]);
    }
  }

  const length = recording.dur || 1;
  project = {
    recording,
    trackUrls,
    players,
    length,
    trimStart: 0,
    trimEnd: length,
    mutedParts: [],
    isExporting: false,
    voiceover: null,
  };
  showRecording();
}

function showRecording() {
  const { recording, trackUrls } = project;
  find('#title').textContent = recording.title;
  document.title = 'Edit · ' + recording.title;
  find('#novoice').hidden = trackUrls.mic !== undefined;
  find('#micdl').hidden = trackUrls.mic === undefined;
  find('#editor').hidden = false;

  // The video itself stays silent, because the separate sound files are played instead.
  video.muted = true;
  video.onloadedmetadata = () => {
    if (Number.isFinite(video.duration) && video.duration > 0) {
      project.length = video.duration;
      project.trimStart = 0;
      project.trimEnd = video.duration;
    }
    showEdits();
  };
  video.src = trackUrls.main;

  showEdits();
  setInterval(updatePlayback, UPDATE_INTERVAL);
  find('#editor').scrollIntoView();
}

// ---------- Playing ----------

function togglePlay() {
  if (video.paused) {
    video.play();
  } else {
    video.pause();
  }
}

function showPlayButton() {
  const button = find('#play');
  button.innerHTML = video.paused ? ICONS.play : ICONS.pause;
  button.ariaLabel = video.paused ? 'Play' : 'Pause';
}

function getPlayers() {
  if (project === null) {
    return [];
  }
  return Object.values(project.players);
}

function setUpPlayer() {
  find('#play').addEventListener('click', togglePlay);
  video.addEventListener('click', togglePlay);
  video.addEventListener('play', () => {
    showPlayButton();
    for (const player of getPlayers()) {
      player.play();
    }
  });
  video.addEventListener('pause', () => {
    showPlayButton();
    for (const player of getPlayers()) {
      player.pause();
    }
  });
  video.addEventListener('seeked', () => {
    for (const player of getPlayers()) {
      player.currentTime = video.currentTime;
    }
  });

  find('#back5').addEventListener('click', () => {
    video.currentTime = Math.max(0, video.currentTime - SKIP_SECONDS);
  });
  find('#fwd5').addEventListener('click', () => {
    video.currentTime = Math.min(project.length, video.currentTime + SKIP_SECONDS);
  });
  find('#tl').addEventListener('click', (event) => {
    const timeline = find('#tl').getBoundingClientRect();
    const position = (event.clientX - timeline.left) / timeline.width;
    video.currentTime = position * project.length;
  });
  showPlayButton();
}

function getVolume() {
  return Number(volumeSlider.value);
}

function showVolumeIcon() {
  find('#vol').innerHTML = getVolume() > 0 ? ICONS.volumeOn : ICONS.volumeOff;
}

function setUpVolume() {
  volumeSlider.addEventListener('input', showVolumeIcon);
  find('#vol').addEventListener('click', () => {
    if (getVolume() > 0) {
      volumeBeforeMute = getVolume();
      volumeSlider.value = 0;
    } else {
      volumeSlider.value = volumeBeforeMute;
    }
    showVolumeIcon();
  });
  showVolumeIcon();
}

// Runs many times a second: keeps the sound with the video and moves the playhead.
function updatePlayback() {
  if (project.isExporting) {
    return;
  }
  const time = video.currentTime;
  const isPlaying = !video.paused;

  updateSound(time, isPlaying);
  if (project.voiceover !== null && time >= project.voiceover.part.end) {
    project.voiceover.recorder.stop();
  } else if (isPlaying && time >= project.trimEnd) {
    video.pause();
  }

  find('#hd').style.left = toPercent(time);
  find('#clock').textContent = `${formatTime(time)} / ${formatTime(project.length)}`;
}

function updateSound(time, isPlaying) {
  const volume = getVolume();
  for (const trackName in project.players) {
    const player = project.players[trackName];
    const isMuted = trackName === 'mic' && isMutedAt(time, project.mutedParts);
    keepInSync(player, time);
    player.volume = isMuted ? 0 : volume;
  }

  if (project.voiceover !== null) {
    return; // the old voiceovers stay silent while a new one is recorded
  }
  for (const part of project.mutedParts) {
    if (part.player !== null) {
      part.player.volume = volume;
      updateVoiceover(part, part.player, time, isPlaying);
    }
  }
}

// ---------- Showing the edits ----------

function toPercent(seconds) {
  return (seconds / project.length) * 100 + '%';
}

function createTimelineBar(className, start, end) {
  const bar = createElement('i', className);
  bar.style.left = toPercent(start);
  bar.style.width = toPercent(end - start);
  return bar;
}

function showEdits() {
  const { trimStart, trimEnd, mutedParts } = project;
  const bars = [createTimelineBar('trim', trimStart, trimEnd)];
  const rows = [];
  for (const part of mutedParts) {
    const className = part.voiceover === null ? 'mute' : 'mute vo';
    bars.push(createTimelineBar(className, part.start, part.end));
    rows.push(createMutedPartRow(part));
  }
  const playhead = createElement('i', 'head');
  playhead.id = 'hd';
  bars.push(playhead);

  find('#tl').replaceChildren(...bars);
  find('#mutes').replaceChildren(...rows);
  find('#trimInfo').textContent = `Keeping ${formatTime(trimStart)} to ${formatTime(trimEnd)}`;
}

function createMutedPartRow(part) {
  let description = `Voice muted ${formatTime(part.start)} to ${formatTime(part.end)}`;
  let recordLabel = 'Record over';
  let recordIcon = LINE_ICONS.microphone;
  if (part.voiceover !== null) {
    description += ' · voiceover recorded';
    recordLabel = 'Re-record';
    recordIcon = LINE_ICONS.redo;
  }

  const buttons = createElement('div');
  buttons.append(
    createIconButton(recordLabel, recordIcon, 'b-orange', () => recordVoiceover(part)),
    createIconButton('Remove', LINE_ICONS.bin, 'b-pink', () => removeMutedPart(part)),
  );
  const row = createElement('div', 'row');
  row.append(createElement('span', '', description), buttons);
  return row;
}

function createIconButton(label, icon, className, onClick) {
  const button = createElement('button', className + ' ib');
  button.innerHTML = icon;
  button.append(createElement('span', '', label));
  button.addEventListener('click', onClick);
  return button;
}

// ---------- Trimming and muting ----------

function setTrimStart() {
  project.trimStart = Math.min(video.currentTime, project.trimEnd - SHORTEST_TRIM);
  showEdits();
}

function setTrimEnd() {
  project.trimEnd = Math.max(video.currentTime, project.trimStart + SHORTEST_TRIM);
  showEdits();
}

function resetTrim() {
  project.trimStart = 0;
  project.trimEnd = project.length;
  showEdits();
}

// The first press starts a muted part and the second press ends it.
function toggleMute() {
  const label = find('#muteBtn span');
  if (muteStart === null) {
    muteStart = video.currentTime;
    label.textContent = 'End mute here';
    return;
  }

  const muteEnd = video.currentTime;
  if (muteEnd - muteStart > SHORTEST_MUTE) {
    project.mutedParts.push(createMutedPart(muteStart, muteEnd));
    project.mutedParts.sort((first, second) => first.start - second.start);
  }
  muteStart = null;
  label.textContent = 'Mute my voice from here';
  showEdits();
}

function removeMutedPart(part) {
  if (part.player !== null) {
    part.player.pause();
  }
  const index = project.mutedParts.indexOf(part);
  project.mutedParts.splice(index, 1);
  showEdits();
}

// ---------- Voiceover ----------

// Plays a muted part while recording a new voice for it.
async function recordVoiceover(part) {
  if (project.voiceover !== null || project.isExporting) {
    return;
  }
  const stored = await chrome.storage.local.get('settings');
  const microphoneId = stored.settings ? stored.settings.micDev : '';
  let microphone;
  try {
    microphone = await openMicrophone(true, microphoneId);
  } catch (error) {
    alert('Microphone unavailable: ' + error.message);
    return;
  }

  const recorder = recordToMemory(microphone);
  project.voiceover = { part, recorder }; // updatePlayback() stops it at the end of the part
  find('#recbar').hidden = false;
  video.currentTime = part.start;
  video.play();

  const voiceover = await recorder.finished;
  stopStream(microphone);
  video.pause();
  part.voiceover = voiceover;
  part.player = new Audio(URL.createObjectURL(voiceover));
  project.voiceover = null;
  find('#recbar').hidden = true;
  showEdits();
}

function stopVoiceover() {
  if (project.voiceover !== null) {
    project.voiceover.recorder.stop();
  }
}

// ---------- Exporting and downloading ----------

async function startExport() {
  if (project.isExporting || project.voiceover !== null) {
    return;
  }
  project.isExporting = true;
  video.pause();
  try {
    await exportRecording(project);
  } finally {
    project.isExporting = false;
  }
}

async function downloadMicrophone() {
  const file = await getFile(project.recording.tracks.mic);
  downloadFile(file, makeSafeFileName(project.recording.title) + ' mic.m4a');
}

// ---------- Buttons and shortcuts ----------

function handleShortcut(event) {
  const focusedTag = document.activeElement.tagName;
  if (project === null || ['INPUT', 'SELECT', 'TEXTAREA'].includes(focusedTag)) {
    return;
  }
  if (event.code === 'Space' && focusedTag !== 'BUTTON') {
    event.preventDefault(); // otherwise the page would scroll
    togglePlay();
  } else if (event.key === 'i') {
    setTrimStart();
  } else if (event.key === 'o') {
    setTrimEnd();
  }
}

function setUpButtons() {
  find('#setIn').addEventListener('click', setTrimStart);
  find('#setOut').addEventListener('click', setTrimEnd);
  find('#reset').addEventListener('click', resetTrim);
  find('#muteBtn').addEventListener('click', toggleMute);
  find('#stopvo').addEventListener('click', stopVoiceover);
  find('#export').addEventListener('click', startExport);
  find('#micdl').addEventListener('click', downloadMicrophone);
  find('#close').addEventListener('click', () => window.close());
  document.addEventListener('keydown', handleShortcut);
}

// Asks before closing the tab during an export.
window.addEventListener('beforeunload', (event) => {
  if (project !== null && project.isExporting) {
    event.preventDefault();
  }
});

setUpPlayer();
setUpVolume();
setUpButtons();
openRecording();
