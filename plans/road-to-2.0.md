# Road to NTK 2.0.0

**Status:** a suggested phasing (Claude, 2026-12-28; Set Up Board reordered and the C6 back in, 2026-12-29; Set Up Board built the same day, all of it). Estimates were cut after the Windows spike took half a day, not the day-plus planned, built from [alpha-6.md](alpha-6.md), [versioning.md](versioning.md), [installer-and-firmware-update.md](installer-and-firmware-update.md), [board-access.md](board-access.md) and the Releases section of [README.md](README.md). What Phil has decided is marked "decided"; the rest, including which release each item goes in, is for him to change.

## Contents

- [The phases](#The-phases)
- [After the launch](#After-the-launch)
- [Open questions](#Open-questions)

## The phases

The rule from [versioning.md](versioning.md): anything that changes the patch format or the board protocol lands before **beta.1**, the feature freeze. After that, betas only fix and polish.

| Release | Item | State | Notes |
|---|---|---|---|
| **alpha.6** | CircuitPython 11.0.1 on every board | mostly done | Compiled `.mpy` firmware, C6 WiFi fixed, C6 encoder uses `rotaryio`, C6 50 ms limit dropped, Pico watchdog dropped. Left: Push, standalone and the screen on the S3 and C6; D6 as an output on the C6. |
| alpha.6 | Loader test on a blank C6 | ready | A C6 was erased for it (2026-12-28). |
| alpha.6 | Pico: Grove sensors, slow connections | to do | WiFi after a soft restart is fixed on 11. |
| alpha.6 | Warning before running code from someone else's patch | to do | Which option: to discuss (decided: NTK warns). [patch-code-warning.md](patch-code-warning.md) |
| alpha.6 | Fast live pulses (under ~70 ms) | to do | Known issue since alpha.5. |
| alpha.6 | Folder of real patches | started | `test/patches` and `check.js`; add patches with macros, Scene, Grove, Encoder, and other people's. |
| alpha.6 | Release notes start with "Will this change my patches?" | at release | From `check.js`. |
| alpha.6 | Decide whether to raise `MIN_FIRMWARE` | at release | The compiled firmware still loads on CircuitPython 10 (same `.mpy` format), so maybe not. |
| **alpha.7** | Windows setup spike | done | 2026-12-29, in about half a day. Every step works on Windows inside Electron with Web Serial and esptool-js, no Python, no native module, standard user: drives, serial reset, `.uf2` install, TinyUF2 on a factory S3, a raw C6 (`.bin` plus a serial file copy). Results in [alpha-6.md](alpha-6.md). |
| alpha.7 | Set Up Board (Device > Set Up Board…): update to **CircuitPython 11.0.1 and the new firmware**, by drive (S3, Pico) | built | 2026-12-29 (9ce7984, 900e05d). Restart into BOOT (Mac: written straight to the board's serial device - Web Serial there makes macOS ask about Bluetooth; Windows: Web Serial), the `.uf2`, then NTK's files, code.py last, `settings.toml` kept. Firmware-only when CircuitPython is current. Unchanged files skipped, progress bar, Cancel, the board shown again after a stop. Tested on the Mac with the S3. |
| alpha.7 | Set Up Board: boards with no drive, over USB serial with esptool-js - the **C6**, and a new S3 (TinyUF2, then its BOOT drive) | built | 2026-12-29 (c5a62b3). The C6's files through its raw REPL (`utils/BoardSerial.js`). Tested on the Mac: an erased C6 to a working board. Uses Web Serial on the Mac too (decided): the window says macOS may ask about Bluetooth. |
| alpha.7 | Set Up Board: WiFi and name form, watch the board join, **Use This Board** | built | 2026-12-29 (afad7ab). Tested on the Mac with the C6. |
| alpha.7 | Set Up Board: still to test | to do | Tested on the Mac 2026-12-29: the Pico (CircuitPython 10.3.1 to 11.0.1, WiFi) and a factory S3 Sense (TinyUF2, CircuitPython, firmware, WiFi as ntk-02). On Windows (Parallels, packaged x64 build, standard user): the C6 (ntk-01) all the way, connecting by its .local name through the VM's shared network. The S3 from CircuitPython 10.3.1: restart into BOOT over Web Serial, 11.0.1 installed, firmware copied, back on WiFi - after a fix (mkdir on the drive's root is EPERM on Windows). The Pico from 10.3.1 the same way (in Parallels its BOOT drive had to be handed to Windows: macOS grabs it first). Left on Windows: a real PC; a packaged build (the firmware and images inside the app). Seen once: "2 boards are plugged in (CIRCUITPY, cu.usbmodem101)" with only the Pico in, cleared by itself - cause not found. |
| alpha.7 | Set Up Board help page | to do | `docs/set-up-board.md`, and point the readmes and the firmware-update notice (FirmwareCheck) at Set Up Board instead of `load_board.py`. |
| alpha.8 | Pull leaves passwords out, and a code per board | plan | Steps 1-2 of [board-access.md](board-access.md). The code touches the board protocol, so before beta.1. |
| **beta.1** | Feature freeze | | Patch format and board protocol fixed from here. |
| beta.1 | Dependabot alerts | to do | 7 open on the default branch (2026-12-28). |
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
| **2.1: classroom features** | Decided (Phil, 2026-12-28): 2.1 is aimed at classrooms. Starts with Let someone help (step 3 of [board-access.md](board-access.md)). |
| DCC widgets | Decided: deferred until after 2.0 is fully released. [dcc-ex-widgets.md](dcc-ex-widgets.md) |
| Camera widget (S3 Sense) | [device-camera-widget.md](device-camera-widget.md) |
| 3.0: serial and Firmata removed | [drop-serial.md](drop-serial.md) |

## Open questions

- Launch date, and how many weeks of beta.
- What else goes in 2.1's classroom features.
- Who the beta testers are.
