# flip forward — local control

A desktop app for discovering and controlling [flip forward](https://www.flipforward.de) split-flap displays on your local network.

<video src="https://github.com/user-attachments/assets/f38f5285-1c4f-401e-8c42-181897c1672a" controls autoplay loop muted playsinline width="720">
Demo video
</video>

## Features

- **Auto-discovery** — finds displays on your network via mDNS/Bonjour (`splitflap` service type), with manual add-by-IP as a fallback.
- **Send text** — push a word or phrase straight to a display, optionally cycling through a list on a repeat interval.
- **Boards** — treat several single-line displays as one multi-line display: write each message as one text, watch the app spread it over the lines in a flipping 3D preview, add more messages to make a playlist, pick an effect and send. The displays play it themselves, also when the app is closed (firmware 1.2.0).
- **Module commands** — target individual flap modules to reboot, blink, display a single character, or run smart homing.
- **Clock** — set the display's time zone for `%H`, `%m` and `%S` in texts, summer time included (firmware 1.1.3 or newer; older displays show UTC).
- **LED modules** — define the animation each character plays on modules with an LED strip, and set the LED count.
- **Smart homing** — a guided, step-by-step calibration flow for aligning a module's flaps.
- **Firmware updates** — pick an official release from the published firmware list (shown with the display's installed version, newest first; downgrades ask for confirmation). The app downloads it, verifies size and MD5, and serves it to the modules from a built-in HTTP server on your machine. A local `.bin` file or a public URL can still be used as an override. Modules use their own stored WiFi credentials, so none need to be entered (displays on firmware older than 1.0.0 may still need WiFi setup re-run).
- **Activity log** — a live log of every command sent and request received, for debugging.

## Getting started

```bash
npm install
npm start
```

## Building

```bash
make mac     # or: npm run build:mac
make linux   # or: npm run build:linux
make win     # or: npm run build:win
```

Builds are emitted to `dist/` via [electron-builder](https://www.electron.build/).

The 3D split-flap component of the board preview is bundled into `src/renderer/vendor/flip-forward-display.js`; after changing it, rebuild with `npm run build:preview`.

## Community

Questions, feedback, or showing off your build? Join the Discord: https://discord.gg/nZwyE4vh
