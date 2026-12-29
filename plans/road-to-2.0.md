# Road to NTK 2.0.0

**Status:** a suggested phasing (Claude, 2026-12-28; Set Up Board reordered and the C6 back in, 2026-12-29). Estimates were cut after the Windows spike took half a day, not the day-plus planned, built from [alpha-6.md](alpha-6.md), [versioning.md](versioning.md), [installer-and-firmware-update.md](installer-and-firmware-update.md), [board-access.md](board-access.md) and the Releases section of [README.md](README.md). What Phil has decided is marked "decided"; the rest, including which release each item goes in, is for him to change.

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
| alpha.7 | Set Up Board, step 1: **update to CircuitPython 11.0.1 and the new firmware** on a board with a drive (S3, Pico) | to do | First, because most users will need 11.0.1 in this release (Phil, 2026-12-29). One flow: serial reset into BOOT, the `.uf2`, then NTK's files, keeping `settings.toml`. Mac and Windows together, on Web Serial. A few hours. |
| alpha.7 | Set Up Board, step 2: firmware only, when CircuitPython is already current | to do | The same flow without its first half. An hour or two. |
| **alpha.8** | Set Up Board: serial boards with esptool-js - the S3's one-time TinyUF2 step, and the **C6** (`.bin`, then the files over the REPL) | to do | C6 back in (Phil, 2026-12-29): the spike's `c6.js` is the start. A few hours each. |
| alpha.8 | Set Up Board: WiFi and name form, watch the board start, **Use this board** | to do | A few hours. |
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
