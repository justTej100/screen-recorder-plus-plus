// Checks the extension's files without running it.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CODE_FOLDERS = ['util', 'recorder', 'editor', 'workers'];
const PAGES = [
  { html: 'recorder.html', folder: 'recorder' },
  { html: 'editor.html', folder: 'editor' },
];
const NETWORK_CODE = /\bfetch\(|XMLHttpRequest|WebSocket|sendBeacon|EventSource|importScripts/;

function read(file) {
  return readFileSync(join(ROOT, file), 'utf8');
}

function getScripts(folder) {
  const files = [];
  for (const name of readdirSync(join(ROOT, folder))) {
    files.push(folder + '/' + name);
  }
  return files;
}

// Returns what the first group of the pattern matched, for every match.
function findAll(text, pattern) {
  const results = [];
  for (const match of text.matchAll(pattern)) {
    results.push(match[1]);
  }
  return results;
}

const manifest = JSON.parse(read('manifest.json'));
const scripts = ['background.js'];
for (const folder of CODE_FOLDERS) {
  scripts.push(...getScripts(folder));
}

test('asks for no website access and no new permissions', () => {
  assert.deepEqual(manifest.permissions, ['storage', 'unlimitedStorage']);
  assert.equal(manifest.host_permissions, undefined);
  assert.equal(manifest.optional_host_permissions, undefined);
  assert.equal(manifest.content_scripts, undefined);
  assert.equal(manifest.web_accessible_resources, undefined);
});

test('manifest and package versions match', () => {
  const packageInfo = JSON.parse(read('package.json'));
  assert.equal(manifest.version, packageInfo.version);
});

test('every file that is used exists', () => {
  const usedFiles = [
    'vendor/mediabunny.LICENSE.txt',
    manifest.background.service_worker,
    ...Object.values(manifest.icons),
    ...Object.values(manifest.action.default_icon),
  ];
  for (const page of PAGES) {
    usedFiles.push(...findAll(read(page.html), /\b(?:src|href)="([\w./-]+)/g));
  }
  for (const script of scripts) {
    const code = read(script);
    for (const importedFile of findAll(code, /from '(\.[\w./-]+)'/g)) {
      usedFiles.push(join(dirname(script), importedFile));
    }
    usedFiles.push(...findAll(code, /new Worker\('([\w./-]+)'/g)); // relative to the page
  }
  for (const file of usedFiles) {
    assert.ok(existsSync(join(ROOT, file)), file + ' is missing');
  }
});

test('sends nothing over the network, as the privacy policy promises', () => {
  for (const file of [...scripts, 'recorder.html', 'editor.html']) {
    assert.doesNotMatch(read(file), NETWORK_CODE, file);
    assert.doesNotMatch(read(file), /https?:\/\//, file);
  }
  assert.doesNotMatch(read('vendor/mediabunny.js'), NETWORK_CODE);
});

test('every element that a script looks up exists in its page', () => {
  for (const page of PAGES) {
    const pageCode = getScripts(page.folder).map(read).join('\n');
    const existingIds = findAll(read(page.html), /\bid="([\w-]+)"/g);
    existingIds.push(...findAll(pageCode, /\.id = '([\w-]+)'/g)); // created by a script
    for (const id of findAll(pageCode, /find\('#([\w-]+)/g)) {
      assert.ok(existingIds.includes(id), `${page.folder} uses #${id}`);
    }
  }
});
