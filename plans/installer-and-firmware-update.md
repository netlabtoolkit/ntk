# Mac installer and in-app board firmware update

**Status:** plan only, written 2026-12-01. Nothing built. Part of the
[NTK plans](README.md).

Two separate pieces, asked for together ("a standard Mac installer that
puts the app in Applications, and if the device is hooked up and has
CIRCUITPY, moves the firmware to it"). Split because installing the app
and updating a board happen at different times: a board may not be
plugged in at install time, there may be several boards, and they need
updating again after every firmware change.

## 1. A disk image (DMG) for the Mac app

Today the Mac download is `NTK-darwin-arm64.zip`: the user unzips it and
moves `NTK.app` themselves (or runs it from Downloads, which macOS
quarantines and translocates).

**Plan:** also build `NTK-darwin-arm64.dmg`, the standard Mac way: a
window with **NTK.app**, an **Applications** shortcut to drag it onto, and
the **CircuitPython** folder beside them.

- **Not a `.pkg` installer.** A signed `.pkg` needs a separate *Developer
  ID Installer* certificate; this Mac has only *Developer ID Application*
  (checked 2026-12-01). A DMG is signed and notarized with the
  certificate already in use, and is what most Mac apps ship as.
- **Build:** after `packageElectron.js` has signed the app, `hdiutil
  create` a read-only compressed image from a folder holding `NTK.app`,
  a symlink to `/Applications` and `CircuitPython/`; `codesign` the DMG
  with the same identity; `xcrun notarytool submit --keychain-profile
  NTK-notarize --wait`; `xcrun stapler staple`. A background picture and
  window layout are optional polish (`create-dmg` does this, or an
  AppleScript step) - plain is fine for v1.
- **Keep the zip** on the GitHub release for a while (and for Windows,
  which stays a zip). Website downloads: offer the DMG for Mac.
- Release checklist gains: `xcrun stapler validate NTK-darwin-arm64.dmg`
  and `spctl -a -t open --context context:primary-signature -v` on it.

## 2. Device > Update Board Firmware... in NTK

The firmware copy belongs in NTK, where it can run whenever a board
needs it. The current instructions ("copy everything from your board's
folder ... keep your settings.toml ... check each copied file's size
matches before resetting") are exactly the steps it would do.

**What it does:**

1. **Find the board.** Look for a mounted CircuitPython drive: on macOS
   a volume in `/Volumes` (usually named `CIRCUITPY`, but it can be
   renamed - look for `boot_out.txt` at its root); on Windows, a drive
   letter with `boot_out.txt` at its root. More than one: ask which.
2. **Identify it.** `boot_out.txt` has the CircuitPython version and a
   `Board ID:` line (expected e.g. `seeed_xiao_esp32s3`,
   `raspberry_pi_pico2_w` - **check the exact strings on real boards**).
   Pick the matching folder of the bundled firmware (`CircuitPython/XIAO`
   or `CircuitPython/Pico 2 W`); unknown board: say so and stop.
3. **Show versions.** Read the board's `code.py` stamp
   (`Firmware build: 2026.18.0 (packaged ...)`) and NTK's, and say whether
   the board is up to date, older, or newer. Warn if the board's
   CircuitPython major version doesn't match the one the `.mpy` files
   were compiled for (10.x as of 2026-12-01; see mpy-cross).
4. **Copy.** Everything in the board's folder except `settings.toml`
   (never overwritten - it holds the WiFi name and password) and the
   readme: `code.py`, `boot.py`, the `.py` modules, the `.mpy` modules,
   `lib/`. If the board has no `settings.toml`, offer to create one from
   `settings-example.toml` with WiFi fields filled in from a small form.
   **Delete any `.py` with the same name as a copied `.mpy`**
   (`standalone_interpreter.py`, `scene_script.py`, `withrottle.py`): a
   stray `.py` shadows the `.mpy` and degraded WiFi before (2026-09).
5. **Verify.** Compare each copied file's size with the source, then
   flush the drive (fsync each file; on macOS `sync`) so nothing is
   half-written when the board resets.
6. **Finish.** Tell the user to press reset (or offer to reset it over the
   serial REPL), and that the board prints `Firmware build: X` when it
   starts.

**Boards without a CIRCUITPY drive:** the XIAO ESP32-C6 has no USB drive
(its USB is serial only), so files go on through Thonny or CircuitPython's
web workflow. For v1 the menu item explains the Thonny steps for a C6;
later it could copy over the serial REPL for `.py` files (as the dev
deploy scripts do) or the web workflow for everything.

**Where the code lives:** the main process (`server/electronApp.js` or a
new `server/firmwareUpdate.js`), with a small window or dialog for the
steps, exposed through `preload.js` like the file pickers. It reads the
bundled `CircuitPython/` folder from the app's resources (packaged) or
`firmware/` (dev).

**Test:** a good first real use is loading the boards for a workshop -
several boards in a row, each checked and updated the same way.

**Prototype:** `firmware/tools/load_board.py` (2026-12-01) does these steps
from the command line, plus naming each board (`NTK_MDNS_HOSTNAME`,
`ntk-01`, `ntk-02`, ...) so several boards on one network don't all
answer to `ntk-device.local`, a `--watch` mode for a stack of boards, and
a CSV log. Tested against folders set up as fake boards; the real
`Board ID` strings still need checking on hardware. The menu item can
reuse its logic and wording.

## Order

The firmware update is the one with the bigger payoff (every board
update, every workshop); the DMG is a small build-script change that can
come any time. Both are independent of the canvas and wiring work in the
[overall order](README.md#overall-order-revised-2026-12-01).
