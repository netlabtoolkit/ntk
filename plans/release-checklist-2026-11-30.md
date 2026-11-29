# Release checklist - 2026-11-30

For the release after 2026.16.1. Written 2026-11-29 from a cloud session;
none of the hardware or packaged-app steps below have been run yet.
Delete this file once the release is out.

## 0. Get the changes

- [ ] `git pull origin dev`
- [ ] Back up `server/currentPatch.ntk` if it holds a patch you want -
      `npm run build` replaces it with an empty one.
- [ ] Add your example folders to `server/examplePatches/`, if you're
      reorganising them.
- [ ] Add the board diagrams to `server/assets/pinouts/` (name each file
      the way it should read in the menu). Check Seeed's licence first:
      they ship inside the app.

## 1. Pico 2 W (new board for this release)

Firmware is now in `firmware/pico2w-circuitpython-firmata/` (renamed from
`pico-w-...`; the original Pico W is no longer supported).

- [ ] Install CircuitPython for the **Pico 2 W** (raspberry_pi_pico2_w).
- [ ] Copy onto `CIRCUITPY`: everything in `firmware/pico2w-circuitpython-firmata/`
      (incl. `lib/`), plus from `firmware/common/`: `boot.py`,
      `firmata_server.py`, `neopixel_output.py`, `lib/`, and
      `settings-example.toml` renamed to `settings.toml` with WiFi filled in.
      (Or: `npm run package:dev` and copy `CircuitPython/Pico 2 W/` from
      the output folder - it's exactly what the release will ship.)
- [ ] Boots, joins WiFi, prints IP; OLED shows it; NTK connects.
- [ ] Status LED: 4-blink at boot, slow blink on WiFi, double-pulse
      waiting, solid when connected.
- [ ] **Board LED as pin 24:** DigitalOut on 24 turns it on/off; console
      prints `Board LED is now pin 24`. AnalogOut on 24: lights at half
      and above, console says it can't be dimmed. Disconnect NTK: back to
      status light.
- [ ] **Erratum E9 check:** button between a pin and 3V3, DigitalIn on
      that pin - does it go back to 0 when released? If it sticks at 1,
      tell Claude (the readme already advises an external pull-down; a
      firmware change may be better).
- [ ] AnalogIn on 21-23 (GP26-28), AnalogOut/PWM and a Servo on a GP pin.
- [ ] A standalone patch: push one, disconnect, check it runs. (The
      Pico's compiled `standalone_interpreter.mpy` was two changes behind
      the XIAO's and is now the same file.)
- [ ] SoftAP mode (`NTK_WIFI_MODE = "ap"`), if you want it in the readme.
- [ ] If anything in `pins.py`'s notes (ADC pins, I2C on GP8/GP9) turns out
      different on the Pico 2 W, note it for Claude to update.

## 2. XIAO (regression check)

The shared `firmware/common/firmata_server.py` changed (board-LED polarity
setting and an on/off fallback). The XIAO should behave exactly as before.

- [ ] Copy the new `firmata_server.py` onto a XIAO (S3 if you can).
- [ ] D11: DigitalOut on/off, **AnalogOut dimming** (the path that was
      restructured), back to status light on disconnect.
- [ ] A normal patch with a couple of widgets still works.

## 3. App

- [ ] `npm run build`, `npm run electron`.
- [ ] **Help > Board Pinouts**: menu lists the diagrams; a window opens
      sized to the picture and stays above NTK; switching to another app
      drops it back; choosing it again brings the same window forward;
      quitting NTK closes it.
- [ ] **File > Open Example**: folders appear as submenus, examples load.

## 4. Package and check the package

- [ ] Bump the version in `package.json` (e.g. 2026.17.0 - a new board
      and new menus).
- [ ] `npm run package` (signs + notarizes).
- [ ] Unzip `NTK-darwin-arm64.zip` and check:
  - [ ] `CircuitPython/readme.md`, `CircuitPython/XIAO/`,
        `CircuitPython/Pico 2 W/`, each with its own `readme.md`.
  - [ ] Both `code.py` files print the new version as their firmware build.
  - [ ] The packaged NTK.app: open a pinout (files are inside `app.asar`
        now - not tested anywhere yet) and an example from a folder.

## 5. Publish

- [ ] GitHub release with `NTK-darwin-arm64.zip`. Release notes: ask
      Claude to draft them from `git log` since "Bump version to 2026.16.1".
      Mention: Pico 2 W support (and Pico W dropped), the new
      `CircuitPython/` layout (one folder per board), Help > Board Pinouts,
      example folders, board LED as a pin on the Pico, the Create an NTK
      Widget guide.
- [ ] Merge `dev` into `master` (makes the README's link to
      `docs/create-a-widget.md` work).
- [ ] Website: retitle the create-your-own-widget page "Create an NTK
      Widget" (keep the slug `create-your-own-widget`) and replace its
      text with the text below.
- [ ] Delete this checklist.

### Website text for the Create an NTK Widget page

> NTK is built to be extended. If there's something it doesn't do that
> you wish it did, you can make your own widget - a new box for the
> canvas, with its own inlets, outlets and controls, that works alongside
> all the others.
>
> You can describe the widget you want to Claude Code and let it build it
> for you, or build it by hand, starting from one of NTK's existing
> widgets. Either way, you work from a copy of NTK's source code on your
> own computer (currently Apple Silicon Macs only).
>
> **The full guide - setup, example requests for Claude Code, and a
> step-by-step checklist - is on GitHub: [Create an NTK
> Widget](https://github.com/netlabtoolkit/ntk/blob/master/docs/create-a-widget.md).**
>
> Made a widget others could use? Share it with a pull request on GitHub.
