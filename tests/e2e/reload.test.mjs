import test from 'node:test';
import assert from 'node:assert/strict';
import { launch, startRecording, recordings, inspect, sleep } from '../helpers/browser.mjs';

test('reloading mid-recording resets the icon and keeps the recording', async t => {
  const b = await launch(t), p = await b.recorder(), title = `(await chrome.action.getTitle({}))`;
  await startRecording(p); await p.until(`${title}.startsWith('Recording')`);
  const other = await b.recorder();   // a second recorder tab must not clear the first one's state
  assert.match(await other.run(`return ${title}`), /^Recording/);
  await other.until(`$('#lib').textContent.includes('Recording now')`);
  await other.close(); await sleep(11000);
  await p.cmd('Page.reload');
  await p.until(`$('#lib').textContent.includes('recovered')`);
  await p.until(`${title} === 'Record'`, 'the icon to reset');
  const [m] = await recordings(p), got = await inspect(p, m.tracks.main);
  assert.ok(got.dur > 5 && got.peak > .05, 'recovered: ' + JSON.stringify(got));
});
