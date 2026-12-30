# Road to NTK 2.0.0

**Status:** a suggested phasing (Claude, 2026-12-28; Set Up Board reordered and the C6 back in, 2026-12-29; Set Up Board built and tested on Mac and Windows the same day, and moved into alpha.6 with the rest of alpha.6 moved to alpha.7 - Phil, 2026-12-29). Estimates were cut after the Windows spike took half a day, not the day-plus planned, built from [alpha-6.md](alpha-6.md), [versioning.md](versioning.md), [installer-and-firmware-update.md](installer-and-firmware-update.md), [board-access.md](board-access.md) and the Releases section of [README.md](README.md). What Phil has decided is marked "decided"; the rest, including which release each item goes in, is for him to change.

## Contents

- [The phases](#The-phases)
- [After the launch](#After-the-launch)
- [Open questions](#Open-questions)

## The phases

The rule from [versioning.md](versioning.md): anything that changes the patch format or the board protocol lands before **beta.1**, the feature freeze. After that, betas only fix and polish.

| Release | Item | State | Notes |
|---|---|---|---|
| **alpha.6** | CircuitPython 11.0.1 on every board | done | Compiled `.mpy` firmware, C6 WiFi fixed, C6 encoder uses `rotaryio`, C6 50 ms limit dropped, Pico watchdog dropped. S3 checked on 11.0.1 (2026-12-29): live, the screen, Push, standalone, Monitor, Pull. C6 checked too: live, the screen, Push, standalone, Monitor, Pull - Pull crashed the C6 (watchdog: the reply was built whole, ~100 KB) until it was streamed from the file in pieces. D6: covered by the Encoder (it reads D6) and CircuitPython 11's own fix; a Grove LED in the UART socket is on D7. |
| alpha.6 | Windows setup spike | done | 2026-12-29, in about half a day. Every step works on Windows inside Electron with Web Serial and esptool-js, no Python, no native module, standard user: drives, serial reset, `.uf2` install, TinyUF2 on a factory S3, a raw C6 (`.bin` plus a serial file copy). Results in [alpha-6.md](alpha-6.md). |
| alpha.6 | Set Up Board (Device > Set Up Board…): update to **CircuitPython 11.0.1 and the new firmware**, by drive (S3, Pico) | built | 2026-12-29 (9ce7984, 900e05d). Restart into BOOT (Mac: written straight to the board's serial device - Web Serial there makes macOS ask about Bluetooth; Windows: Web Serial), the `.uf2`, then NTK's files, code.py last, `settings.toml` kept. Firmware-only when CircuitPython is current. Unchanged files skipped, progress bar, Cancel, the board shown again after a stop. Tested on the Mac with the S3. |
| alpha.6 | Set Up Board: boards with no drive, over USB serial with esptool-js - the **C6**, and a new S3 (TinyUF2, then its BOOT drive) | built | 2026-12-29 (c5a62b3). The C6's files through its raw REPL (`utils/BoardSerial.js`). Tested on the Mac: an erased C6 to a working board. Uses Web Serial on the Mac too (decided): the window says macOS may ask about Bluetooth. |
| alpha.6 | Set Up Board: WiFi and name form, watch the board join, **Use This Board** | built | 2026-12-29 (afad7ab). Tested on the Mac with the C6. |
| alpha.6 | Set Up Board: tested | done | 2026-12-29, every board on both systems. Mac (dev build): the Pico from CircuitPython 10.3.1, an erased C6, a factory S3 Sense (TinyUF2), the S3 from 10.3.1. Windows (Parallels, packaged x64 build, standard user): the C6, the S3 and the Pico from 10.3.1 - one Windows fix (mkdir on the drive's root is EPERM). In Parallels a board's BOOT drive has to be handed to Windows by hand (macOS grabs it first); not an issue on a real PC. |
| alpha.6 | Firmware notice opens Set Up Board, and checks CircuitPython | done | 2026-12-29 (b55563b). The board reports `[cp X.Y.Z]` in its firmware name (from this firmware on); NTK says "New CircuitPython for …" when only CircuitPython is behind. Its button and the Push warning's open Set Up Board. Tested on the S3. |
| alpha.6 | Toolbar: Pinouts flyout, tooltips | done | 2026-12-29. Pinouts in the Device group opens a list of the board diagrams on hover (the Pico's last); every toolbar button, and the two round ones, has a tooltip. |
| alpha.6 | Set Up Board docs | done | `docs/set-up-board.md` (the window's help link goes to netlabtoolkit.org/set-up-board/) and `docs/getting-started.md` rewritten around it, replacing the out-of-date Getting Started page. Screenshots b9da87d; both pages on the website (Phil, 2026-12-30); the board readmes point at Set Up Board (4007eb3). |
| alpha.6 | Signed and notarized Mac build of Set Up Board | at release | The release build itself: run Set Up Board from the packaged app once (the firmware and images come from inside it) before publishing. |
| alpha.6 | Decide whether to raise `MIN_FIRMWARE` | at release | The compiled firmware still loads on CircuitPython 10 (same `.mpy` format), so maybe not. The CircuitPython check (b55563b) doesn't need it: it works from this firmware on. |
| alpha.6 | Release notes start with "Will this change my patches?" | at release | From `check.js`. |
| **alpha.7** | Set Up Board: what's left | to do | A real Windows PC; "2 boards are plugged in (CIRCUITPY, cu.usbmodem101)" seen once with only the Pico in, cleared by itself - cause not found; a fallback when `name.local` doesn't answer (read the board's IP over USB), for networks that block `.local` names. |
| alpha.7 | Warning before running code from someone else's patch | built, to test | Built 2026-12-30 on `claude/alpha7-pin-code-knob` (ac4cbc0): `utils/PatchCode.js` (pause, the bar with Run code) and `utils/CleanHtml.js` (allowlist). Run `test/patches/check.js code html` before and after. | Earlier notes: Decided (Phil, 2026-12-30): **option 2, open with code off** - the patch opens with its Code widgets paused, saying so, and one **Run code** button; the paused state is kept across a save. Memory (option 3) only if asking comes up too often. HTML doesn't count as code: it's **cleaned** instead, with an allowlist, in the HTML box and in values arriving at an "html" input, so it never runs a script; CSS stays as it is (Phil, 2026-12-30). Still open: limiting what Code can reach. [patch-code-warning.md](patch-code-warning.md) |
| alpha.7 | Fast live pulses (under ~70 ms) | to do | Known issue since alpha.5. |
| alpha.7 | Pico: Grove sensors, slow connections | to do | WiFi after a soft restart is fixed on 11. |
| alpha.7 | Folder of real patches | done for 2.0 | `test/patches` and `check.js`. Code and HTML patches added 2026-12-30 (3d691e2) for paused code and HTML cleaning; run them once on the Mac to record what they show today. Further additions deferred to a later version, in a test plan (below, After the launch) - Phil, 2026-12-30. |
| alpha.7 | Drop `load_board.py` from support | done | Phil, 2026-12-30: Set Up Board replaces it. Moved to `firmware/tools/reference/` with a README, out of the download, readmes and docs point at Set Up Board. The blank-C6 loader test is dropped with it. Release notes: say it's gone, and that Set Up Board sets up one board at a time. |
| alpha.7 | One NTK at a time | built, to test | Phil, 2026-12-30: a second copy (NTK.exe again on Windows, `open -n` on a Mac) used to load from the first one's server and edit the same patch. `electronApp.js` now takes Electron's single-instance lock before the server starts: a second copy quits and the running NTK comes forward. Test launches (`NTK_SCRATCH_PATCH`) are exempt. Test: `open -n /Applications/NTK.app` with NTK open, and NTK.exe twice on Windows. |
| alpha.7 | Knob in a standalone patch | built, to test | Built 2026-12-30 on `claude/alpha7-pin-code-knob`: Push accepts a Knob and its confirm says what each Knob sends; the board's interpreter scales the saved position once (needs alpha.7 firmware - older refuses and names the Knob; consider `MIN_FIRMWARE`). Knob help page updated. | Earlier notes: Push refuses a patch with a Knob (found in the alpha.6 hardware check, 2026-12-29). Decided (Phil, 2026-12-30): on the board a Knob sends the position it was left at, as a fixed value, so the patch can be pushed. Make it visible that it's fixed there (Push's message, and the Knob's help page), so turning it on screen while the board runs alone isn't read as broken. Same question still open for the other on-screen-only widgets. |
| alpha.7 | DigitalOut: changing the pin leaves the checkbox on | built, to test | Built 2026-12-30 on branch `claude/alpha7-pin-code-knob` (2a28629): a pin change on a ticked DigitalOut, AnalogOut or Servo unticks it and drops its mapping; the server drives a digital or PWM pin low when its widget moves pin, is unticked or removed, the patch is cleared or replaced, or the connection closes (servos and inputs left alone). Unticking now switches the pin off too, where it used to stay at its last value. NeoPixel not changed (its own pin field and message). To test on boards: D7 LED after a pin change, untick, Clear, removing the widget; a servo; two widgets on one pin. | Earlier notes: Phil, 2026-12-29 (C6 check): changing the pin should uncheck the connection, so it's clear the new pin isn't connected until it's turned on again. Check the other hardware widgets for the same. Also (2026-12-30, S3 ntk-01): an LED on D7 stayed on while NTK was connected, even after the patch was cleared, and went off only when the board restarted - so the old pin is left driven high. On a pin change, a widget's removal and Clear, drive the old pin low and release it. |
| alpha.8 | Pull leaves passwords out, and a code per board | plan | Steps 1-2 of [board-access.md](board-access.md). The code touches the board protocol, so before beta.1. |
| **beta.1** | Feature freeze | | Patch format and board protocol fixed from here. |
| beta.1 | Dependabot alerts | done | 2026-12-30: the last 3 (tar via node-gyp, minimatch via @electron/asar; build tools only, none shipped) fixed with `npm update tar minimatch`; 0 open. Check again before beta.1. |
| beta.1 | Dead multi-client code | to do | Left from browser access (gone in alpha.3, [socketio-removal.md](socketio-removal.md) step 2): `serverMode` / `app.server` (44 places in `app/scripts`, CloudIn/CloudOut among them) and the broadcast calls in `nlMultiClientSync` (12). Harmless, but dead. |
| beta.1 | Pre-release version in the Mac app | to check | Apple wants three integers in `CFBundleShortVersionString`; see [versioning.md](versioning.md#Betas). |
| beta.1 | Beta page on the website, beta testers chosen | to do | A page linked from nowhere else, or the release link by email. |
| beta.1 | Website docs for everything new since 2026.x | to do | The macro page is still to make. |
| **beta.2 and on** | Fixes and polish from testers | | A beta every one to two weeks; four to six weeks in all (suggested). |
| beta.2+ | Old downloads preserved on GitHub, 1.1.9 kept as the Arduino option | to do | Before the launch announcement. |
| beta.2+ | Anonymous launch counts | to decide | In 2.0 or later. |
| **rc.1** | Nothing new, only fixes | | |
| **2.0.0** | Launch: "NTK 2" on the website, Download page, release notes | | Semantic versions from here (decided). |
| 2.0.0 | Serial declared deprecated | decided | Release notes and docs say so; NTK warns when a widget is set to Serial. Serial stays through 2.x, goes in 3.0. Branch `serial-2.x` from the `v2.0.0` tag. |

## After the launch

| Item | Notes |
|---|---|
| **2.1: classroom features** | Decided (Phil, 2026-12-28): 2.1 is aimed at classrooms. Starts with Let someone help (step 3 of [board-access.md](board-access.md)). Also in 2.1 (Phil, 2026-12-30): setting up a class set of boards, built inside NTK as a variation of Set Up Board - the same WiFi for every board, numbered names (`ntk-01`, `ntk-02`, ...), keep watching for the next board, a list of what was done. `firmware/tools/reference/load_board.py` (`--watch --hostname-base --log`) did this from the command line; it's a reference only, not something to revive. |
| DCC widgets | Decided: deferred until after 2.0 is fully released. [dcc-ex-widgets.md](dcc-ex-widgets.md) |
| Camera widget (S3 Sense) | [device-camera-widget.md](device-camera-widget.md) |
| Replace Bower | The 20 page libraries in `app/bower_components` (jQuery, jQuery UI, Backbone, Marionette, rivets, RequireJS...) move to npm, with `main.js`'s paths repointed; Bower is unmaintained and its pinned jQuery versions will draw alerts. Touches every page, so not during betas. See [README.md](README.md#Known-technical-debt-not-started). |
| Replace Express | Electron's protocol handler and IPC instead, so port 9001 goes away. Optional; step 4 of [socketio-removal.md](socketio-removal.md). |
| 3.0: serial and Firmata removed | [drop-serial.md](drop-serial.md) |
| Test plan | Deferred from alpha.7 (Phil, 2026-12-30), in a later version; an embryonic plan to start from. Today's tests: `npm test` (Scene, WiThrottle, Decide, LLM key), and `test/patches/check.js`, which checks only that opening a patch doesn't change it, run by hand before a release. Ideas to weigh: more patches in `test/patches` (macros including Code in a macro, Scene, Grove, Encoder, and patches students made, with permission); behaviour checks for a few patches (set this input, expect that output - timing, board outputs, AI); running the tests automatically (`npm test` or GitHub Actions with a virtual display); and a short hardware checklist per board for each release, like the alpha.6 checks. |
| iPad spike | Step 1, the canvas in a WebKit view on an iPad (about a day), any time. Step 2, a board over WiFi (1-2 days), after Firmata is replaced in 3.0. [ipados-port.md](ipados-port.md#Spike) |

## Open questions

- Launch date, and how many weeks of beta.
- What else goes in 2.1's classroom features.
- Who the beta testers are.
