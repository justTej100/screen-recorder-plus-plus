import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';

const root = new URL('../../', import.meta.url), read = f => readFileSync(new URL(f, root), 'utf8');
const manifest = JSON.parse(read('manifest.json')), code = readdirSync(root).filter(f => /\.(js|html)$/.test(f));

test('asks for no website access and no new permissions', () => {
  assert.deepEqual(manifest.permissions, ['storage', 'unlimitedStorage']);
  for (const k of ['host_permissions', 'optional_host_permissions', 'content_scripts', 'web_accessible_resources']) assert.equal(manifest[k], undefined, k);
});
test('manifest and package versions match', () => assert.equal(manifest.version, JSON.parse(read('package.json')).version));
test('every referenced file exists', () => {
  const refs = ["vendor/mediabunny.LICENSE.txt", manifest.background.service_worker, ...Object.values(manifest.icons), ...Object.values(manifest.action.default_icon)];
  for (const f of code) refs.push(...[...read(f).matchAll(/(?:\bsrc="|\bhref="|from '\.\/|new Worker\(')([\w./-]+)/g)].map(m => m[1]));
  for (const f of refs) assert.ok(existsSync(new URL(f, root)), f);
});
test('sends nothing over the network, as the privacy policy promises', () => {
  for (const f of code) assert.doesNotMatch(read(f), /\bfetch\(|XMLHttpRequest|WebSocket|sendBeacon|EventSource|https?:\/\//, f);
  assert.doesNotMatch(read('vendor/mediabunny.js'), /\bfetch\(|XMLHttpRequest|WebSocket|sendBeacon|EventSource|importScripts/);
});
test('every element a script looks up by id exists in its page', () => {
  for (const [js, html] of [['recorder.js', 'recorder.html'], ['editor.js', 'editor.html']]) {
    const ids = new Set([...(read(html) + read(js)).matchAll(/\bid="([\w-]+)"/g)].map(m => m[1]));
    for (const [, id] of read(js).matchAll(/\$\('#([\w-]+)'\)/g)) assert.ok(ids.has(id), `${js} uses #${id}`);
  }
});
