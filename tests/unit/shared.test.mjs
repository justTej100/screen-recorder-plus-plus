import test from 'node:test';
import assert from 'node:assert/strict';
import { fmt, fit, syncRate } from '../../shared.js';

test('fmt shows minutes, and hours when needed', () => {
  assert.equal(fmt(0), '0:00'); assert.equal(fmt(65.9), '1:05'); assert.equal(fmt(7265), '2:01:05');
});
test('fit keeps the shape and centres it', () => {
  assert.deepEqual(fit(800, 600, 800, 600), [0, 0, 800, 600]);
  assert.deepEqual(fit(800, 400, 800, 600), [0, 100, 800, 400]);
  assert.deepEqual(fit(300, 600, 800, 600), [250, 0, 300, 600]);
});
test('syncRate leaves small drift, nudges medium drift and jumps on large drift', () => {
  assert.equal(syncRate(.01), 1);
  assert.ok(syncRate(.1) < 1, 'audio ahead slows down'); assert.ok(syncRate(-.1) > 1, 'audio behind speeds up');
  assert.ok(syncRate(.29) >= .9); assert.equal(syncRate(.4), null); assert.equal(syncRate(-.4), null);
});
