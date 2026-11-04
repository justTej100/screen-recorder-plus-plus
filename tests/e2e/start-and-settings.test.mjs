import test from 'node:test';
import assert from 'node:assert/strict';
import { launch, startRecording, stopRecording, recordings, files, sleep } from '../helpers/browser.mjs';

const before = `if (navigator.mediaDevices) { const o = navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices); navigator.mediaDevices.getDisplayMedia = async x => window.__screen = await o(x); }`;

test('a failed start releases the screen and Record works again; settings survive a reload', async t => {
  const b = await launch(t, { before }), p = await b.recorder();
  await p.run(`window.__start = MediaRecorder.prototype.start; MediaRecorder.prototype.start = () => { throw new Error('no encoder'); }; $('#rec').click()`);
  await p.until(`$('#msg').textContent.includes('no encoder')`);
  assert.equal(await p.run(`return __screen.getVideoTracks()[0].readyState`), 'ended');
  assert.deepEqual(await files(p), {}); assert.deepEqual(await recordings(p), []);
  await p.run(`MediaRecorder.prototype.start = __start`);
  await startRecording(p); await sleep(1000); await stopRecording(p);

  await p.run(`const set = (s, v) => { const e = $(s); e.value = v; e.dispatchEvent(new Event('input')); e.dispatchEvent(new Event('change')); }; set('#cam', 'on'); set('#preset', 'Podcast'); set('#low', 7); $('#ns').click()`);
  await sleep(300); await p.cmd('Page.reload'); await sleep(1500);
  assert.deepEqual(await p.run(`return [$('#cam').value, $('#preset').value, $('#low').value, $('#mid').value, $('#ns').checked]`), ['on', 'Podcast', '7', '2', false]);
  assert.ok(await p.run(`return $('#micDev').options.length`) > 1, 'microphones are listed');
  assert.deepEqual(b.errors, []);
});
