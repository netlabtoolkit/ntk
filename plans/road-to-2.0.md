# Road to NTK 2.0.0

**Status:** a suggested phasing (Claude, 2026-12-28; Set Up Board reordered and the C6 back in, 2026-12-29; Set Up Board built and tested on Mac and Windows the same day, and moved into alpha.6 with the rest of alpha.6 moved to alpha.7 - Phil, 2026-12-29). Estimates were cut after the Windows spike took half a day, not the day-plus planned, built from [alpha-6.md](alpha-6.md), [versioning.md](versioning.md), [installer-and-firmware-update.md](installer-and-firmware-update.md), [board-access.md](board-access.md) and the Releases section of [README.md](README.md). What Phil has decided is marked "decided"; the rest, including which release each item goes in, is for him to change.

## Contents

- [The phases](#The-phases)
- [2.1](#21)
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
| alpha.7 | Warning before running code from someone else's patch | to do | Decided (Phil, 2026-12-30): **option 2, open with code off** - the patch opens with its Code widgets paused, saying so, and one **Run code** button; the paused state is kept across a save. Memory (option 3) only if asking comes up too often. HTML doesn't count as code: it's **cleaned** instead, with an allowlist, in the HTML box and in values arriving at an "html" input, so it never runs a script; CSS stays as it is (Phil, 2026-12-30). Still open: limiting what Code can reach. [patch-code-warning.md](patch-code-warning.md) |
| alpha.7 | Fast live pulses (under ~70 ms) | to do | Known issue since alpha.5. |
| alpha.7 | Pico: Grove sensors, slow connections | to do | WiFi after a soft restart is fixed on 11. |
| alpha.7 | CloudIn / CloudOut in a standalone patch: no more stalls, reconnect to a broker | built, to test | Branch `claude/cloud-board-fixes` (69897d6, 2027-01-01), not merged, not yet run on a board. The board waited a full second for messages every 2 s, so a patch with a cloud widget stood still about half the time; and a broker that dropped the connection was never called again. Firmware only. `test/cloud_test.py` passes against a small broker. Tests in [monday-2027-01-04.md](monday-2027-01-04.md#Cloud-widgets-on-the-board). Before the standalone Webhook below. |
| alpha.7 | Webhook: polling and the reply's age | built, to test | Branch `claude/webhook-polling`, not merged. A failed call no longer switches Webhook off, the reply outlet keeps its last value, and the status says how old it is. Tests in [monday-2027-01-04.md](monday-2027-01-04.md#Webhook-polling-and-the-replys-age). Merge before the standalone Webhook below. |
| alpha.7 | Webhook in a standalone patch | to do | Phil, 2027-01-01: in alpha.7, so a board can switch a smart plug or send a text with no computer. Plain `http://` to a device on the same network first (a Shelly plug), then `https://` (IFTTT), which needs much more memory. Starts with a spike on the S3, C6 and Pico 2 W; if `https://` doesn't fit a board, `http://` can still ship. [standalone-patch-export.md](standalone-patch-export.md#Webhook-in-standalone-patches) |
| alpha.7 | Folder of real patches | done for 2.0 | `test/patches` and `check.js`. Code and HTML patches added 2026-12-30 (3d691e2) for paused code and HTML cleaning; run them once on the Mac to record what they show today. Further additions deferred to a later version, in a test plan (below, After the launch) - Phil, 2026-12-30. |
| alpha.7 | Drop `load_board.py` from support | done | Phil, 2026-12-30: Set Up Board replaces it. Moved to `firmware/tools/reference/` with a README, out of the download, readmes and docs point at Set Up Board. The blank-C6 loader test is dropped with it. Release notes: say it's gone, and that Set Up Board sets up one board at a time. |
| alpha.7 | Knob in a standalone patch | to do | Push refuses a patch with a Knob (found in the alpha.6 hardware check, 2026-12-29). Decided (Phil, 2026-12-30): on the board a Knob sends the position it was left at, as a fixed value, so the patch can be pushed. Make it visible that it's fixed there (Push's message, and the Knob's help page), so turning it on screen while the board runs alone isn't read as broken. Same question still open for the other on-screen-only widgets. |
| alpha.7 | DigitalOut: changing the pin leaves the checkbox on | to do | Phil, 2026-12-29 (C6 check): changing the pin should uncheck the connection, so it's clear the new pin isn't connected until it's turned on again. Check the other hardware widgets for the same. Also (2026-12-30, S3 ntk-01): an LED on D7 stayed on while NTK was connected, even after the patch was cleared, and went off only when the board restarted - so the old pin is left driven high. On a pin change, a widget's removal and Clear, drive the old pin low and release it. |
| alpha.8 | Pull leaves passwords out, and a code per board | plan | Steps 1-2 of [board-access.md](board-access.md). The code touches the board protocol, so before beta.1. |
| alpha.8 | LLM: extra instructions moves into personality | to do | Decided (Phil, 2027-01-02). Small, and saved patches aren't affected. Still to decide: whether the assembled system prompt moves too. [llm-widget.md](llm-widget.md#Move-extra-instructions-into-personality), with [tests for Phil](llm-widget.md#Tests-for-Phil); part 1 can be done now. |
| **beta.1** | Feature freeze | | Patch format and board protocol fixed from here. |
| beta.1 | Dependabot alerts | done | 2026-12-30: the last 3 (tar via node-gyp, minimatch via @electron/asar; build tools only, none shipped) fixed with `npm update tar minimatch`; 0 open. Check again before beta.1. |
| beta.1 | Dead multi-client code | to do | Left from browser access (gone in alpha.3, [socketio-removal.md](socketio-removal.md) step 2): `serverMode` / `app.server` (44 places in `app/scripts`, CloudIn/CloudOut among them) and the broadcast calls in `nlMultiClientSync` (12). Harmless, but dead. |
| beta.1 | Pre-release version in the Mac app | to check | Apple wants three integers in `CFBundleShortVersionString`; see [versioning.md](versioning.md#Betas). |
| beta.1 | Beta page on the website, beta testers chosen | to do | A page linked from nowhere else, or the release link by email. |
| beta.1 | Website docs for everything new since 2026.x | to do | The macro page is still to make. |
| **beta.2 and on** | Fixes and polish from testers | | A beta every one to two weeks; four to six weeks in all (suggested). |
| beta.2+ | Old downloads preserved on GitHub, 1.1.9 kept as the Arduino option | to do | Before the launch announcement. |
| beta.2+ | Anonymous launch counts | to decide | In 2.0 or later. Approach (2027-01-02): send the version, the OS and the **country from the system's region setting** (locale, e.g. `NL`), not from the IP address, so nothing personal is processed; if the IP is used instead, look the country up on arrival and never store or log the IP (check the host's access logs). No user or machine ID, nothing finer than a day, nothing about patches or hardware. Told at first launch (or in the release notes) and on a short privacy page, which also mentions that the update check contacts GitHub; an off switch in NTK's settings. Publish only countries with at least 5 launches, and no country / OS / version combinations. GDPR applies (EU). |
| **rc.1** | Nothing new, only fixes | | |
| **2.0.0** | Launch: "NTK 2" on the website, Download page, release notes | | Semantic versions from here (decided). |
| 2.0.0 | Serial declared deprecated | decided | Release notes and docs say so; NTK warns when a widget is set to Serial. Serial stays through 2.x, goes in 3.0. Branch `serial-2.x` from the `v2.0.0` tag. |

## 2.1

In this order (Phil, 2026-12-30).

| Item | Notes |
|---|---|
| **Classroom features** | Decided (Phil, 2026-12-28): 2.1 is aimed at classrooms. Starts with Let someone help (step 3 of [board-access.md](board-access.md)). Also in 2.1 (Phil, 2026-12-30): setting up a class set of boards, built inside NTK as a variation of Set Up Board - the same WiFi for every board, numbered names (`ntk-01`, `ntk-02`, ...), keep watching for the next board, a list of what was done. `firmware/tools/reference/load_board.py` (`--watch --hostname-base --log`) did this from the command line; it's a reference only, not something to revive. |
| **Replace Express** | Decided (Phil, 2026-12-30): in 2.1, after the classroom features - so its replacement can allow for whatever Let someone help needs (another person's NTK may have to reach this one). Electron's protocol handler and IPC instead, so port 9001 goes away. Optional; step 4 of [socketio-removal.md](socketio-removal.md). Nothing outside NTK's own window uses port 9001 (Phil, 2026-12-30), so nothing else has to keep working. A browser at `localhost:9001` gets the page but not the patch (that's been IPC since alpha.3). What the port still carries: NTK's files, Import's upload (`/loadPatch` - a local program sending no Origin could import a patch that skips the code pause), `/patch.ntk`, `/devTools`, and local image, video and audio files. Ports: OSC (OSCIn, OSCOut, the board's interpreter) defaults to UDP 9000, which can't clash with the server's TCP 9001, even if an OSC widget or app is set to 9001; the only clash would be another program already listening on TCP 9001 on the same computer when NTK starts (its window then fails to load). Not seen so far (Phil, 2026-12-30). |
| **Extract widget** | Decided (Phil, 2026-12-31): in 2.1, after Replace Express. A widget that takes text apart, with rows like Cases': each row picks one value (a JSON field, a number, a word, whether a word is there) out of the text that arrives, out its own outlet - e.g. one Open-Meteo call through Webhook, several weather readings. Its steps start with shared path rules (`utils/JsonPath.js`, which Webhook's reply field moves onto) and Cases' row code made shared (`utils/WidgetRows.js`, Cases retested). [extract-widget.md](extract-widget.md) |

## After the launch

| Item | Notes |
|---|---|
| DCC widgets | Decided: deferred until after 2.0 is fully released. [dcc-ex-widgets.md](dcc-ex-widgets.md) |
| Camera widget (S3 Sense) | [device-camera-widget.md](device-camera-widget.md) |
| Replace Bower | The 20 page libraries in `app/bower_components` (jQuery, jQuery UI, Backbone, Marionette, rivets, RequireJS...) move to npm, with `main.js`'s paths repointed; Bower is unmaintained and its pinned jQuery versions will draw alerts. Touches every page, so not during betas. See [README.md](README.md#Known-technical-debt-not-started). |
| 3.0: serial and Firmata removed | [drop-serial.md](drop-serial.md) |
| Test plan | Deferred from alpha.7 (Phil, 2026-12-30), in a later version; an embryonic plan to start from. Today's tests: `npm test` (Scene, WiThrottle, Decide, LLM key), and `test/patches/check.js`, which checks only that opening a patch doesn't change it, run by hand before a release. Ideas to weigh: more patches in `test/patches` (macros including Code in a macro, Scene, Grove, Encoder, and patches students made, with permission); behaviour checks for a few patches (set this input, expect that output - timing, board outputs, AI); running the tests automatically (`npm test` or GitHub Actions with a virtual display); and a short hardware checklist per board for each release, like the alpha.6 checks. |
| iPad spike | Step 1, the canvas in a WebKit view on an iPad (about a day), any time. Step 2, a board over WiFi (1-2 days), after Firmata is replaced in 3.0. [ipados-port.md](ipados-port.md#Spike) |

## Open questions

- Launch date, and how many weeks of beta.
- What else goes in 2.1's classroom features.
- Who the beta testers are.
