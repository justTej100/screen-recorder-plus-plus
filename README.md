# Screen Recorder Plus Plus

A Chrome extension that records your screen, mic and face cam, then lets you trim, mute and re-record parts of it. Everything stays on your computer.

- Records to MP4 at up to 30 frames per second
- Floating controls that stay on top of every app: pause, restart, cancel, stop
- Mic EQ presets, noise reduction and a mic test
- Editor with trim, mute and voiceover. Edited copies can be edited again
- Fast exports: a 20-minute video takes about 24 seconds
- Saves as it records, so a crash loses only the last few seconds

Needs Chrome 126 or later.

## Install from source

1. Download or clone this repository.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Choose **Load unpacked** and pick this folder.

## Shortcuts

| Keys        | Action          |
| ----------- | --------------- |
| Alt+Shift+P | Pause or resume |
| Alt+Shift+S | Stop and save   |

You can change them at `chrome://extensions/shortcuts`.

## Good to know

- Recordings live in the extension's storage until you download them. Removing the extension deletes them.
- Two hours of recording needs roughly 8 GB of free space, and an edited copy needs about the same again.
- Keep the editor tab open until an export finishes. It can be in the background.

## Export speed

| Recording  | Size   | Before     | Now                  | Speed         |
| ---------- | ------ | ---------- | -------------------- | ------------- |
| 20 minutes | 1.2 GB | 20 minutes | 24 seconds           | 50x real time |
| 2 hours    | 7.3 GB | 2 hours    | 2 minutes 23 seconds | 50x real time |

- **Now** was measured by exporting a busy 1080p recording, with its ends trimmed and a minute of voice muted, through the real editor. The 20-minute figure is the middle of three runs (21.5, 24.0 and 25.2 seconds). The 2-hour figure is one run.
- **Before** is the old export, which played the whole video. It ran at 1.0x real time on 1-minute and 5-minute recordings (298 seconds for 5 minutes). The longer times above are worked out from that.
- An export in a background tab took 23.5 seconds for 20 minutes.
- The long recordings were made by repeating a 30-second one.
- Measured on December 24, 2026, on a laptop with an Intel Core 3 100U and 8 GB of memory, in Chrome 159 without a visible window. Your times will depend on your computer.

To measure it yourself, giving lengths in minutes:

```
npm run bench -- 20 120
```

Add `hidden` to export in a background tab, or `realtime` to time the old way.

**How it works.** Trimming, muting and voiceover don't change the picture, so the video is copied without re-encoding and only the sound is rebuilt. Video can only be cut at certain frames, so the first moments after the trim point (about 2 seconds at most in new recordings) are re-encoded to keep the cut exact. If a recording can't be exported this way, the editor plays it in real time instead. It tells you to keep the tab visible when that happens.

## How the code is organized

| Folder      | What's in it                                                                   |
| ----------- | ------------------------------------------------------------------------------ |
| `recorder/` | The recorder page: recording, settings, floating controls and the library      |
| `editor/`   | The editor page: trimming, muting, voiceover and exports                       |
| `util/`     | Code that both pages use, such as files, recordings, icons and time formatting |
| `workers/`  | Background workers that write files and keep time                              |
| `vendor/`   | Third-party code                                                               |
| `tests/`    | Unit tests, browser tests and the export benchmark                             |

Each page starts at its `main.js`. Format the code with `npx prettier --write .`.

## Tests

Needs Node 22.7 or later and Google Chrome. There is nothing to install.

```
npm test
```

- `tests/unit`: helper functions, permissions, missing files and the no-network promise
- `tests/e2e`: the real extension in headless Chrome, with a fake screen, camera and mic
- `tests/bench`: the export timings above. These don't run in CI

GitHub Actions runs both on every pull request and every push to `main`.

## Package for the Chrome Web Store

Commit first, then:

```
git archive --format=zip -o screen-recorder-plus-plus.zip HEAD
```

Tests and documentation are left out of the zip.

## Privacy

See [PRIVACY.md](PRIVACY.md).

## Third-party code

`vendor/mediabunny.js` is [Mediabunny](https://github.com/Vanilagy/mediabunny) 1.66.8, which reads and writes the MP4 files. It is licensed under [MPL-2.0](vendor/mediabunny.LICENSE.txt), and bundled with esbuild to include only what the extension uses.
