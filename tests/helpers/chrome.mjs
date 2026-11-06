// Starts Chrome with the extension and controls its pages.
// It uses headless Chrome, a new profile that is deleted afterwards, and a fake screen, camera and mic.
//
// CHROME_PATH chooses another browser. EXT_DIR tests another copy of the extension.

import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PROJECT_FOLDER = fileURLToPath(new URL('../..', import.meta.url));
const EXTENSION_FOLDER = process.env.EXT_DIR || PROJECT_FOLDER;
const NOT_PART_OF_EXTENSION = ['.git', '.github', 'node_modules', 'tests'];
const FILE_WRITER = 'workers/file-writer.js';
const CLOSE_TIMEOUT = 5000; // milliseconds
const CHECK_INTERVAL = 150; // milliseconds

const CHROME_PATHS = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
];

const CHROME_OPTIONS = [
  '--headless=new',
  '--remote-debugging-pipe',
  '--enable-unsafe-extension-debugging',
  '--no-first-run',
  '--no-default-browser-check',
  '--mute-audio',
  '--use-fake-device-for-media-stream',
  '--use-fake-ui-for-media-stream',
  '--autoplay-policy=no-user-gesture-required',
  '--window-size=1280,900',
];

export function sleep(milliseconds) {
  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}

function findChrome() {
  for (const path of CHROME_PATHS) {
    if (path && existsSync(path)) {
      return path;
    }
  }
  throw new Error('Chrome was not found. Set CHROME_PATH to its location.');
}

// Copies the extension, so a test can change its files.
function copyExtension(targetFolder, fileWriterPatch) {
  cpSync(EXTENSION_FOLDER, targetFolder, {
    recursive: true,
    filter: (path) => !NOT_PART_OF_EXTENSION.includes(basename(path)),
  });
  if (fileWriterPatch) {
    const file = join(targetFolder, FILE_WRITER);
    writeFileSync(file, fileWriterPatch + '\n' + readFileSync(file, 'utf8'));
  }
}

// Sends commands to Chrome and receives its answers. Messages are JSON, separated by a zero character.
// The commands are described at https://chromedevtools.github.io/devtools-protocol/
function connect(chromeProcess, onEvent) {
  const input = chromeProcess.stdio[3];
  const output = chromeProcess.stdio[4];
  const waitingCommands = new Map();
  let lastId = 0;
  let received = '';

  function send(method, params = {}, sessionId = undefined) {
    lastId++;
    const id = lastId;
    return new Promise((resolve, reject) => {
      waitingCommands.set(id, { resolve, reject });
      input.write(JSON.stringify({ id, method, params, sessionId }) + '\0');
    });
  }

  function handleMessage(message) {
    if (message.id === undefined) {
      onEvent(message);
      return;
    }
    const command = waitingCommands.get(message.id);
    waitingCommands.delete(message.id);
    if (message.error) {
      command.reject(new Error(message.error.message));
    } else {
      command.resolve(message.result);
    }
  }

  input.on('error', () => {}); // happens when Chrome closes first
  output.setEncoding('utf8');
  output.on('data', (text) => {
    received += text;
    const messages = received.split('\0');
    received = messages.pop(); // the last one isn't complete yet
    for (const message of messages) {
      handleMessage(JSON.parse(message));
    }
  });
  return send;
}

// t is the test: Chrome closes when it ends.
// pageSetup is a script that runs in every extension page before the page's own scripts.
// fileWriterPatch is code to put in front of the file writer worker.
// Returns openPage and pageErrors, a list of errors that nothing in the extension caught.
export async function launchChrome(t, { pageSetup = '', fileWriterPatch = '' } = {}) {
  const temporaryFolder = mkdtempSync(join(tmpdir(), 'srpp-'));
  const extensionFolder = join(temporaryFolder, 'extension');
  copyExtension(extensionFolder, fileWriterPatch);

  const profileOption = '--user-data-dir=' + join(temporaryFolder, 'profile');
  const chromeProcess = spawn(findChrome(), [...CHROME_OPTIONS, profileOption, 'about:blank'], {
    stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'],
  });
  const exited = new Promise((resolve) => {
    chromeProcess.once('exit', resolve);
  });

  const pageErrors = [];
  const send = connect(chromeProcess, (event) => {
    if (event.method === 'Runtime.exceptionThrown') {
      const details = event.params.exceptionDetails;
      pageErrors.push(details.exception?.description || details.text);
    } else if (event.method === 'Page.javascriptDialogOpening') {
      // Says yes to every question, such as "Leave this page?"
      send('Page.handleJavaScriptDialog', { accept: true }, event.sessionId).catch(() => {});
    }
  });

  t.after(async () => {
    send('Browser.close').catch(() => {});
    await Promise.race([exited, sleep(CLOSE_TIMEOUT)]);
    if (chromeProcess.exitCode === null) {
      chromeProcess.kill();
      await exited;
    }
    try {
      rmSync(temporaryFolder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    } catch {
      // Windows can keep files locked for a moment. They are in the temp folder, so that's fine.
    }
  });

  const extension = await send('Extensions.loadUnpacked', { path: extensionFolder });

  // Opens one of the extension's pages, for example 'recorder.html'.
  async function openPage(file) {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });

    function sendToPage(method, params = {}) {
      return send(method, params, sessionId);
    }

    // Runs code in the page as if it came from a click, and returns its result.
    // The code can use find('#id').
    async function run(code) {
      const answer = await sendToPage('Runtime.evaluate', {
        expression: `(async () => {
          const find = (selector) => document.querySelector(selector);
          ${code}
        })()`,
        awaitPromise: true,
        returnByValue: true,
        userGesture: true,
      });
      if (answer.exceptionDetails) {
        const { exception, text } = answer.exceptionDetails;
        throw new Error(exception?.description || text);
      }
      return answer.result.value;
    }

    // Waits until an expression is true, and returns its value.
    async function waitUntil(expression, description = expression, timeout = 20000) {
      const deadline = Date.now() + timeout;
      while (Date.now() < deadline) {
        let value = null;
        try {
          value = await run('return ' + expression);
        } catch {
          // The page may be reloading, so try again.
        }
        if (value) {
          return value;
        }
        await sleep(CHECK_INTERVAL);
      }
      throw new Error('Timed out waiting for: ' + description);
    }

    await sendToPage('Runtime.enable');
    await sendToPage('Page.enable');
    if (pageSetup) {
      await sendToPage('Page.addScriptToEvaluateOnNewDocument', { source: pageSetup });
    }
    await sendToPage('Page.navigate', { url: `chrome-extension://${extension.id}/${file}` });
    await waitUntil(
      `document.readyState === 'complete' && location.protocol === 'chrome-extension:'`,
      file + ' to load',
    );

    return {
      run,
      waitUntil,
      click: (selector) => run(`find('${selector}').click()`),
      getText: (selector) => run(`return find('${selector}').textContent`),
      reload: () => sendToPage('Page.reload'),
      bringToFront: () => send('Target.activateTarget', { targetId }),
      close: () => send('Target.closeTarget', { targetId }),
    };
  }

  return { openPage, pageErrors };
}
