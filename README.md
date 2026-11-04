# Screen Recorder Plus Plus

A Chrome extension that records your screen, mic and face cam, then lets you trim, mute and re-record parts of it. Everything stays on your computer.

- Records to MP4 at up to 30 frames per second
- Floating controls that stay on top of every app: pause, restart, cancel, stop
- Mic EQ presets, noise reduction and a mic test
- Editor with trim, mute and voiceover. Edited copies can be edited again
- Saves as it records, so a crash loses only the last few seconds

Needs Chrome 126 or later.

## Install from source

1. Download or clone this repository.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Choose **Load unpacked** and pick this folder.

## Shortcuts

| Keys | Action |
| --- | --- |
| Alt+Shift+P | Pause or resume |
| Alt+Shift+S | Stop and save |

You can change them at `chrome://extensions/shortcuts`.

## Good to know

- Recordings live in the extension's storage until you download them. Removing the extension deletes them.
- Two hours of recording needs roughly 8 GB of free space, and an edited copy needs about the same again.
- Exporting plays the video in real time, so keep the editor tab visible until it finishes.

## Tests

Needs Node 22.7 or later and Google Chrome. There is nothing to install.

```
npm test
```

- `tests/unit`: helper functions, permissions, missing files and the no-network promise
- `tests/e2e`: the real extension in headless Chrome, with a fake screen, camera and mic

GitHub Actions runs both on every pull request and every push to `main`.

## Package for the Chrome Web Store

Commit first, then:

```
git archive --format=zip -o screen-recorder-plus-plus.zip HEAD
```

Tests and documentation are left out of the zip.

## Privacy

See [PRIVACY.md](PRIVACY.md).
