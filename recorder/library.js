// The list of recordings in the sidebar.

import { downloadFile, getFile } from '../util/files.js';
import { ICONS } from '../util/icons.js';
import { createElement, find } from '../util/page.js';
import {
  deleteRecording,
  deleteUnusedFiles,
  getAllRecordings,
  getLockedIds,
  getThumbnail,
  isBeingRecorded,
  isRecordingKey,
  saveThumbnail,
} from '../util/recordings.js';
import { formatTime, makeSafeFileName } from '../util/text.js';
import { wait } from '../util/timing.js';

const THUMBNAIL_WIDTH = 224;
const THUMBNAIL_HEIGHT = 128;
const THUMBNAIL_TIMEOUT = 5000; // milliseconds
const SCREEN_EDGE = 8; // pixels between a menu and the edge of the window

let latestUpdate = 0;

export function setUpLibrary() {
  find('#clearAll').addEventListener('click', clearAll);
  setUpViewer();

  document.addEventListener('click', closeMenus);
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      closeMenus();
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      deleteUnusedFiles();
    }
  });
  // Recordings can also change in other tabs, such as the editor.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && Object.keys(changes).some(isRecordingKey)) {
      showLibrary();
    }
  });

  deleteUnusedFiles();
  showLibrary();
}

export async function showLibrary() {
  latestUpdate++;
  const thisUpdate = latestUpdate;
  const recordings = await getAllRecordings();
  const lockedIds = await getLockedIds();

  const rows = [];
  for (const recording of recordings) {
    if (isBeingRecorded(recording, lockedIds)) {
      rows.push(createActiveRow(recording));
    } else {
      rows.push(await createRow(recording));
    }
  }
  if (rows.length === 0) {
    rows.push(
      createElement('p', 'muted', 'Nothing recorded yet. Your recordings will show up here.'),
    );
  }

  // If the list changed again in the meantime, a newer update will show it.
  if (thisUpdate === latestUpdate) {
    find('#lib').replaceChildren(...rows);
  }
}

function formatDate(recording) {
  const date = new Date(recording.created);
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function createInfo(recording, description) {
  const info = createElement('div', 'info');
  info.append(
    createElement('b', '', formatDate(recording)),
    createElement('span', '', description),
  );
  return info;
}

// The row of a recording that is still running has no buttons.
function createActiveRow(recording) {
  const row = createElement('div', 'item');
  row.append(createElement('div', 'thumb'), createInfo(recording, 'Recording now…'));
  return row;
}

async function createRow(recording) {
  const row = createElement('div', 'item');
  const menu = createMenu(recording);
  row.append(
    createThumbnailButton(recording),
    createInfo(recording, await describeRecording(recording)),
    createMenuButton(menu),
    menu,
  );
  return row;
}

async function describeRecording(recording) {
  let size = 0;
  try {
    const file = await getFile(recording.tracks.main);
    size = file.size;
  } catch {
    // The file is missing, so the size stays 0.
  }
  const megabytes = (size / 1000000).toFixed(1);
  const time = new Date(recording.created).toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
  });
  let description = `${megabytes} MB · ${time}`;
  if (recording.status === 'recording') {
    description += ' · recovered'; // it was never finished, because Chrome or the tab closed
  }
  return description;
}

// ---------- Thumbnails ----------

function createThumbnailButton(recording) {
  const button = createElement('button', 'thumb');
  const image = createElement('img');
  const length = recording.dur ? formatTime(recording.dur) : '–';
  image.alt = '';
  button.title = 'View recording';
  button.ariaLabel = 'View recording from ' + formatDate(recording);
  button.append(image, createElement('span', 'dur', length));
  button.addEventListener('click', () => viewRecording(recording));
  showThumbnail(recording, image);
  return button;
}

async function showThumbnail(recording, image) {
  let imageUrl = await getThumbnail(recording.id);
  if (!imageUrl) {
    try {
      imageUrl = await createThumbnail(recording);
    } catch {
      return; // the row then shows a plain box
    }
    await saveThumbnail(recording.id, imageUrl);
  }
  image.src = imageUrl;
}

// Draws the first frame of the recording as a small picture.
async function createThumbnail(recording) {
  const videoUrl = URL.createObjectURL(await getFile(recording.tracks.main));
  try {
    const video = document.createElement('video');
    const loaded = new Promise((resolve, reject) => {
      video.onloadeddata = resolve;
      video.onerror = reject;
    });
    video.muted = true;
    video.preload = 'auto';
    video.src = videoUrl;
    await Promise.race([loaded, wait(THUMBNAIL_TIMEOUT)]);
    if (video.videoWidth === 0) {
      throw new Error('The video did not load');
    }

    const canvas = document.createElement('canvas');
    canvas.width = THUMBNAIL_WIDTH;
    canvas.height = THUMBNAIL_HEIGHT;
    const scale = Math.max(
      THUMBNAIL_WIDTH / video.videoWidth,
      THUMBNAIL_HEIGHT / video.videoHeight,
    );
    const width = video.videoWidth * scale;
    const height = video.videoHeight * scale;
    const x = (THUMBNAIL_WIDTH - width) / 2;
    const y = (THUMBNAIL_HEIGHT - height) / 2;
    canvas.getContext('2d').drawImage(video, x, y, width, height);
    return canvas.toDataURL('image/jpeg', 0.7);
  } finally {
    URL.revokeObjectURL(videoUrl);
  }
}

// ---------- The ⋯ menu of each recording ----------

function createMenu(recording) {
  const menu = createElement('div', 'pop menu');
  menu.hidden = true;

  function addItem(label, className, onClick) {
    const button = createElement('button', className, label);
    button.addEventListener('click', onClick);
    menu.append(button);
  }

  addItem('View', '', () => viewRecording(recording));
  addItem('Download', '', async () => {
    const file = await getFile(recording.tracks.main);
    downloadFile(file, makeSafeFileName(recording.title) + '.mp4');
  });
  addItem('Edit', '', () => {
    window.open('editor.html?id=' + encodeURIComponent(recording.id), '_blank');
  });
  addItem('Delete', 'danger', async () => {
    if (confirm('Delete this recording from the browser? Download it first to keep it.')) {
      await deleteRecording(recording);
    }
  });
  return menu;
}

function createMenuButton(menu) {
  const button = createElement('button', 'round');
  button.innerHTML = ICONS.more;
  button.title = 'More';
  button.ariaLabel = 'More options';
  button.ariaHasPopup = 'true';
  button.addEventListener('click', (event) => {
    event.stopPropagation(); // otherwise the click would close the menu again
    const shouldOpen = menu.hidden;
    closeMenus();
    if (shouldOpen) {
      openMenu(menu, button);
    }
  });
  return button;
}

// Opens a menu below its button, but always inside the window.
function openMenu(menu, button) {
  menu.hidden = false;
  const buttonBox = button.getBoundingClientRect();
  const left = buttonBox.right - menu.offsetWidth;
  const lowestTop = window.innerHeight - menu.offsetHeight - SCREEN_EDGE;
  const top = Math.min(buttonBox.bottom + 4, lowestTop);
  menu.style.left = Math.max(SCREEN_EDGE, left) + 'px';
  menu.style.top = Math.max(SCREEN_EDGE, top) + 'px';
}

function closeMenus() {
  for (const menu of document.querySelectorAll('.menu')) {
    menu.hidden = true;
  }
}

// ---------- Watching and deleting ----------

function setUpViewer() {
  const viewer = find('#view');
  const video = find('#view video');
  find('#closeview').addEventListener('click', () => viewer.close());
  viewer.addEventListener('click', (event) => {
    if (event.target === viewer) {
      viewer.close(); // a click outside the video
    }
  });
  viewer.addEventListener('close', () => {
    video.pause();
    URL.revokeObjectURL(video.src);
    video.removeAttribute('src');
    video.load();
  });
}

async function viewRecording(recording) {
  const video = find('#view video');
  video.src = URL.createObjectURL(await getFile(recording.tracks.main));
  find('#view h2').textContent = recording.title;
  find('#view').showModal();
  video.play().catch(() => {}); // if Chrome blocks it, the person can press play
}

async function clearAll() {
  const lockedIds = await getLockedIds();
  const recordingsToDelete = [];
  for (const recording of await getAllRecordings()) {
    if (!isBeingRecorded(recording, lockedIds)) {
      recordingsToDelete.push(recording);
    }
  }

  const count = recordingsToDelete.length;
  if (count > 0) {
    const noun = count === 1 ? 'recording' : 'recordings';
    const question = `Delete ${count} ${noun} from this browser? Download anything you want to keep first.`;
    if (!confirm(question)) {
      return;
    }
    for (const recording of recordingsToDelete) {
      await deleteRecording(recording);
    }
  }
  await deleteUnusedFiles();
}
