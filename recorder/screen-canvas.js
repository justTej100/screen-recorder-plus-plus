// Draws the shared screen and the face cam onto one canvas. The canvas is what gets recorded.

import { wait } from '../util/timing.js';

const FRAMES_PER_SECOND = 30;
const FIRST_FRAME_TIMEOUT = 3000; // milliseconds
const CAMERA_SIZE = 0.24; // of the picture's height
const CAMERA_MARGIN = 24; // pixels

// The largest centred box with the picture's shape. A resized window then gets
// black bars instead of being stretched.
export function fitInside(pictureWidth, pictureHeight, boxWidth, boxHeight) {
  const scale = Math.min(boxWidth / pictureWidth, boxHeight / pictureHeight);
  const width = pictureWidth * scale;
  const height = pictureHeight * scale;
  return { x: (boxWidth - width) / 2, y: (boxHeight - height) / 2, width, height };
}

function playStream(stream) {
  const video = document.createElement('video');
  video.srcObject = stream;
  video.muted = true;
  video.play().catch(() => {}); // fails only if the stream ends first, which is handled elsewhere
  return video;
}

// The size of the first real frame is needed, because the size Chrome reports can be wrong.
async function waitForFirstFrame(video) {
  if (video.videoWidth > 0) {
    return;
  }
  const firstFrame = new Promise((resolve) => {
    video.onloadedmetadata = resolve;
  });
  await Promise.race([firstFrame, wait(FIRST_FRAME_TIMEOUT)]);
}

// H.264 video needs an even width and height.
function makeEven(size) {
  return Math.max(2, size - (size % 2));
}

function drawScreen(context, screenVideo, width, height) {
  if (screenVideo.videoWidth === 0) {
    return;
  }
  const box = fitInside(screenVideo.videoWidth, screenVideo.videoHeight, width, height);
  const leavesBars = box.width < width - 1 || box.height < height - 1;
  if (leavesBars) {
    context.fillStyle = '#000';
    context.fillRect(0, 0, width, height);
  }
  context.drawImage(screenVideo, box.x, box.y, box.width, box.height);
}

// Draws the middle of the camera picture as a circle in the bottom left corner.
function drawCamera(context, cameraVideo, canvasHeight) {
  if (cameraVideo.videoWidth === 0) {
    return;
  }
  const size = Math.round(canvasHeight * CAMERA_SIZE);
  const radius = size / 2;
  const x = CAMERA_MARGIN;
  const y = canvasHeight - size - CAMERA_MARGIN;
  const squareSize = Math.min(cameraVideo.videoWidth, cameraVideo.videoHeight);
  const cropX = (cameraVideo.videoWidth - squareSize) / 2;
  const cropY = (cameraVideo.videoHeight - squareSize) / 2;

  context.save();
  context.beginPath();
  context.arc(x + radius, y + radius, radius, 0, 2 * Math.PI);
  context.clip();
  context.drawImage(cameraVideo, cropX, cropY, squareSize, squareSize, x, y, size, size);
  context.restore();
}

// Returns the video track to record and a stop function.
// shouldDrawCamera is asked before each frame. onFrame is called after each frame.
export async function createScreenCanvas({
  screenStream,
  cameraStream,
  shouldDrawCamera,
  onFrame,
}) {
  const screenTrack = screenStream.getVideoTracks()[0];
  const reportedSize = screenTrack.getSettings();
  const screenVideo = playStream(screenStream);
  const cameraVideo = cameraStream ? playStream(cameraStream) : null;
  await waitForFirstFrame(screenVideo);

  const canvas = document.createElement('canvas');
  canvas.width = makeEven(screenVideo.videoWidth || reportedSize.width || 1920);
  canvas.height = makeEven(screenVideo.videoHeight || reportedSize.height || 1080);
  const context = canvas.getContext('2d');

  // A worker keeps the time, so drawing continues while this tab is in the background.
  const ticker = new Worker('workers/ticker.js');
  ticker.onmessage = () => {
    drawScreen(context, screenVideo, canvas.width, canvas.height);
    if (cameraVideo !== null && shouldDrawCamera()) {
      drawCamera(context, cameraVideo, canvas.height);
    }
    onFrame();
  };

  return {
    videoTrack: canvas.captureStream(FRAMES_PER_SECOND).getVideoTracks()[0],
    stop: () => ticker.terminate(),
  };
}
