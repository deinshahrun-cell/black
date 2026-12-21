# Black

A notch-style "island" overlay for the top-center of your Windows screen. Hover it and it grows into a card with a clock, music, focus timer, reminders, clipboard shelf and calendar. Alerts (reminder, timer, charging, low battery, track change) pop out as a floating pill.

Inspired by [Isle](https://github.com/zickrian/isle) by zickrian (a GNOME-only app). This is an independent Windows reimplementation built with Electron: the code is new, and the icons are from [Remix Icon](https://remixicon.com). It shares the idea and the general look.

![Black demo](docs/demo.gif)

[Watch the full demo video](docs/demo.mp4)

> Status: community-driven and rough in places. Issues and pull requests are very welcome.

## Download (Windows 10/11, no install needed)

[**Download Black-Windows.zip**](https://drive.google.com/file/d/15Bs7Xh7Xe2KxF7KII2RUMSh1MZXiGMy4/view?usp=drive_link) (116 MB)

Unzip it, then run `Black.exe`. Windows may say "protected your PC" because the app is not code-signed: right-click the zip before extracting, choose Properties, tick **Unblock**, then Apply. Or choose More info, then Run anyway.

## Features

- Notch that always sits flush with the top of the screen; expands into a floating card on hover.
- Three looks: **Black**, **Glass** and **Clear** (liquid-glass blur with edge lensing).
- Live glass: Glass and Clear follow the screen behind the island in real time while it is closed, so there is no render wait (tray: "Live glass"). Black shows up normally in screen recordings.
- Music: plays through **YouTube Music in its own window** (free, no account tied to Black), with cover art, real audio-level equalizer, prev/play/next, a seek bar and a volume slider for the player only (the Windows volume is not touched), an Apps tab that works like a taskbar (open windows and pinned launchers as icon tiles, `Ctrl+Alt+A`), drag the island anywhere on screen (it snaps to the edges and centre, flips to open upwards on the lower half; tray: Reset island position), a power page (Task Manager, lock, restart, shut down), game mode (hides behind fullscreen apps; F3 brings it back for a few seconds, key changeable from the tray), and synced lyrics from [LRCLIB](https://lrclib.net).
- Best-effort ad blocking in the YouTube Music window (tray: "Block ads in YouTube Music"). YouTube changes its ads often, so this can stop working and needs upkeep.
- Optional: follow other music apps through Windows media controls (tray menu, "Also follow other music apps").
- Focus timer, reminders, clipboard history shelf, calendar, CPU/memory stats.
- Click-through: the transparent window never blocks what is underneath.

## Run it

Requires Windows 10/11 x64 and [Node.js](https://nodejs.org) 18+.

```bat
git clone https://github.com/<you>/black.git
cd black
npm install
npm start
```

Or double-click `start.bat`.

## Windows says "protected your PC"?

The .exe is not code-signed, so SmartScreen warns on first run. Before extracting the downloaded zip: right-click it, Properties, tick **Unblock**, Apply. Or choose More info, Run anyway.

## Build the .exe

```bat
npm run pack
```

The packaged app is written to `dist/Black-win32-x64/Black.exe`. Zip that folder to share it.

## Use

- Hover the notch to open it; move away to close it.
- Tray icon: show/hide, open YouTube Music, pause clipboard capture, start with Windows, quit.
- Settings (gear): look (Black / Glass / Clear), clock format.
- Only one copy runs at a time. If nothing appears after launching, an old Black is probably still running: quit it from the tray first.

## Project layout

| Path | What it is |
|------|------------|
| `main.js` | Electron main process: window, tray, hit-testing, glass snapshot, YouTube Music window, lyrics lookup |
| `preload.js` | Safe bridge between main and renderer |
| `helpers/music.js` | Separate process for Windows media session (SMTC) and media keys |
| `renderer/` | UI (vanilla JS/HTML/CSS): springs, notch/pill shapes, glass lens, tabs |

## Known limits

- Developed and screenshot-tested headless; real-world behavior on different Windows setups still needs testing. Please report what you find.
- YouTube Music sign-in inside the embedded window may be refused by Google on some accounts.

## Contributing

Fork, change, open a pull request. Good first areas: glass/lens performance, other music sources, multi-monitor support, more tabs, translations.

## License

GPL-3.0-or-later (see `LICENSE`), the same license as the project that inspired it.
