import test from 'node:test';
import assert from 'node:assert/strict';
import { addSound, createSilentBlock, silenceBetween } from '../../editor/sound-mix.js';

const SAMPLE_RATE = 48000;

function createLoudBlock(firstSample, length) {
  const block = createSilentBlock(firstSample, length);
  block.channels[0].fill(1);
  block.channels[1].fill(1);
  return block;
}

test('addSound only adds the part that overlaps', () => {
  const block = createSilentBlock(10, 4); // samples 10 to 13
  addSound(block, createLoudBlock(12, 10)); // starts at sample 12
  assert.deepEqual([...block.channels[0]], [0, 0, 1, 1]);
  addSound(block, createLoudBlock(0, 11)); // ends at sample 10
  assert.deepEqual([...block.channels[1]], [1, 0, 1, 1]);
});

test('silenceBetween is silent inside the part and fades just outside it', () => {
  const block = createLoudBlock(0, SAMPLE_RATE); // one second
  silenceBetween(block, 0.25, 0.5);
  const samples = block.channels[0];
  assert.equal(samples[0.2 * SAMPLE_RATE], 1, 'untouched well before the part');
  assert.ok(samples[0.25 * SAMPLE_RATE - 72] > 0.4, 'fading out');
  assert.equal(samples[0.25 * SAMPLE_RATE], 0, 'silent from the start');
  assert.equal(samples[0.5 * SAMPLE_RATE - 1], 0, 'silent until the end');
  assert.equal(samples[0.6 * SAMPLE_RATE], 1, 'untouched well after the part');
});
