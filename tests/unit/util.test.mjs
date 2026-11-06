import test from 'node:test';
import assert from 'node:assert/strict';
import { fitInside } from '../../recorder/screen-canvas.js';
import { isMutedAt } from '../../editor/muted-parts.js';
import { formatTime, makeSafeFileName } from '../../util/text.js';
import { getCatchUpSpeed } from '../../util/timing.js';

test('formatTime shows minutes, and hours when needed', () => {
  assert.equal(formatTime(0), '0:00');
  assert.equal(formatTime(65.9), '1:05');
  assert.equal(formatTime(7265), '2:01:05');
});

test('makeSafeFileName replaces characters that file names can’t have', () => {
  assert.equal(makeSafeFileName('Recording 12/24/2026, 2:19 PM'), 'Recording 12_24_2026_ 2_19 PM');
});

test('fitInside keeps the shape of the picture and centres it', () => {
  assert.deepEqual(fitInside(800, 600, 800, 600), { x: 0, y: 0, width: 800, height: 600 });
  assert.deepEqual(fitInside(800, 400, 800, 600), { x: 0, y: 100, width: 800, height: 400 });
  assert.deepEqual(fitInside(300, 600, 800, 600), { x: 250, y: 0, width: 300, height: 600 });
});

test('getCatchUpSpeed ignores small drift, corrects medium drift and jumps on large drift', () => {
  assert.equal(getCatchUpSpeed(0.01), 1);
  assert.equal(getCatchUpSpeed(0.05), 0.95, 'sound that is ahead slows down');
  assert.equal(getCatchUpSpeed(-0.05), 1.05, 'sound that is behind speeds up');
  assert.equal(getCatchUpSpeed(0.29), 0.9, 'never more than 10% slower');
  assert.equal(getCatchUpSpeed(0.4), null);
  assert.equal(getCatchUpSpeed(-0.4), null);
});

test('isMutedAt includes the start of a muted part but not its end', () => {
  const mutedParts = [{ start: 2, end: 4 }];
  assert.equal(isMutedAt(1.9, mutedParts), false);
  assert.equal(isMutedAt(2, mutedParts), true);
  assert.equal(isMutedAt(4, mutedParts), false);
});
