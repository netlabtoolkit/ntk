NTK
=============

New Ecology of Things Toolkit

NTK (New Ecology of Things Toolkit) is an open-source, no-code, visual authoring system for designers, artists, makers and researchers to explore and build interactive projects. NTK brings physical computing, desktop media and modern AI together on a single canvas, using widgets you wire together. It encourages you to play, simulate and sketch in hardware, with or without devices connected, which makes it quick and easy to experiment with physical AI.

NTK is built for Wizard-of-Oz testing, or *marionetting*: the designer becomes the AI, controlling the smart thing live from NTK as if an AI system were making the decisions. The same patch then grows into a working prototype, replacing hand-triggered behaviours with AI widgets (speech, vision, language models) and on-screen controls with real sensors and actuators.

NTK works with WiFi-connected microcontrollers running CircuitPython - the Seeed XIAO ESP32-S3 (recommended) and ESP32-C6, and the Raspberry Pi Pico 2 W - and with the original Arduino over USB. Patches can run live from NTK or standalone on the board. And NTK can be extended: with a bit of expertise, users can create their own, reusable widgets.

NTK runs on Apple Silicon Macs and on Windows. Intel Macs and Linux are not currently built or tested.

Installation instructions below. For more information and documentation, please see the project website.

<http://netlabtoolkit.org/>

Installation
---------------------

If you only want to run NTK, download the latest release from GitHub:

<https://github.com/netlabtoolkit/ntk/releases/latest>

- **Mac**: `NTK-<version>-mac-arm64.dmg` (for example `NTK-2.0.0-alpha.1-mac-arm64.dmg`), a signed and notarized app for Apple Silicon Macs: open it and drag NTK onto Applications. (Releases up to 2026.21.0 also had a Mac zip.)
- **Windows**: `NTK-<version>-win-x64.zip`, built and tested. It's unsigned, so Windows may warn on first launch ("More info", then "Run anyway"), and it has no serial support: connect boards over WiFi. Extract it to a folder on the PC itself, not a network or shared drive.

The Windows zip unpacks to a folder named for the version (`NTK-2.0.0-alpha.1/`). The disk image and the zip also have a `CircuitPython/` folder with the firmware for each supported board: Seeed XIAO ESP32-S3 / ESP32-C6 (`XIAO/`) and Raspberry Pi Pico 2 W (`Pico 2 W/`). Its `load_board.py` sets up a board in one command (`python3 load_board.py --circuitpython`). To set up a board by hand, follow the board's readme: [XIAO ESP32-S3 and ESP32-C6](firmware/xiao-esp32-circuitpython-firmata/README.md), [Pico 2 W](firmware/pico2w-circuitpython-firmata/README.md).

Documentation for every widget is on the project website: <https://www.netlabtoolkit.org/documentation/>

NTK tells you when a newer version is out: the version number in its toolbar becomes an UPDATE link; click it to see what's new and download it. To get an email with the release notes each time a new version is published (needs a free GitHub account):

1. Go to <https://github.com/netlabtoolkit/ntk>
2. At the top right, click **Watch**, then **Custom**.
3. Tick **Releases** and click **Apply**.


For development purposes, use the below installation process:
---------------------

### Node, NPM (one time only)

You must first install node and npm if you have not already done so.

* Mac or Windows - Install Node and NPM from the official [Node.js website](http://nodejs.org/), using their standard installer. We recommend a current Node.js LTS release (this branch has been built and tested with Node v24).
* Linux – You most likely have Node/NPM already installed but can also install via your distribution's [https://nodejs.org/en/download/package-manager/](package manager).
* If you are on Raspberry Pi, then you probably have an outdated version of Node. Here's a nice & easy upgrade method: https://github.com/DonaldDerek/rPi-cheat-sheet

If you are on a Mac, you may need to install the Xcode command line tools by installing Xcode (free from the Mac app store).

### Current Build System for NTK (one time only)

To install the build system, dependencies, and source for this version of NTK:
```
git clone https://github.com/netlabtoolkit/ntk.git
cd ntk
npm run setup
```

Note: if you are running Linux, you will have to set proper permissions on your Arduino in order to use it.
For instance:
```
# Linux users only
sudo chmod a+rw /dev/ttyUSB0
```

Starting the server
---------------------
To run NTK as the **Electron desktop app**:

```
npm run electron
```
Note: if you've made any changes or this is the first time you are running it, you should rerun "npm run build" before "npm run electron".

To run NTK as a **standard command-line web server** (no Electron window, connect with any browser):

```
npm start
```

To run NTK as a **live-reload development server**, run:
```
npm run dev
```

To Build a Distributable Application
---------------------
After running `npm run setup` as noted above, build the packaged app with:
```
npm run package
```

This will place the distributable builds in a folder named "packaged" in the main NTK directory.

This builds the Apple Silicon (arm64) Mac app, signed and notarized when the signing identity and notarization profile are on the machine. `npm run package:win` builds the Windows zip on a Mac (unsigned, without serial support).

Note: the packaged app bundles its own snapshot of the code (`app.asar`), separate from the `server/dist` folder used by `npm run electron`/`npm run dev`. Running `npm run build` on its own will *not* update an already-built package - rerun `npm run package` (or `npm run package:dev` for a faster unsigned build, skipping signing/notarization) any time you want a packaged build to reflect source changes.


Creating a New Widget
---------------------
See [docs/create-a-widget.md](docs/create-a-widget.md) - with Claude Code, or by hand.
