# 2.0.0-alpha.6: the list

**Status:** agreed with Phil, 2026-12-24, except where marked. Nothing started, except a fix for the Pico on CircuitPython 11.

## Contents

- [The list](#The-list)
- [CircuitPython 11.0.1 testing](#CircuitPython-11.0.1-testing)
- [Windows setup spike](#Windows-setup-spike)
- [Set Up Board](#Set-Up-Board)
- [Pico](#Pico)
- [Clock](#Clock)
- [Code warning](#Code-warning)
- [Fast live pulses](#Fast-live-pulses)
- [Folder of real patches](#Folder-of-real-patches)
- [At release](#At-release)

## The list

1. CircuitPython 11.0.1 testing - first (Phil)
2. Windows setup spike - early on (Phil)
3. Set Up Board inside NTK, all of it (Phil)
4. Pico: Grove sensors, WiFi, slow connections
5. ~~Clock: drift test~~ dropped (Phil, 2026-12-28): a 5-minute check on the Pico was enough
6. Warning before running code from someone else's patch
7. Fast live pulses
8. A folder of real patches to open before each release. Suggested (Claude) to start with this: it's small, and helps check the rest

After alpha.6 (Phil, 2026-12-28): [a code per board, and Let someone help](board-access.md).

## CircuitPython 11.0.1 testing

Issues #149 and #156, and "Move to CircuitPython 11" in [README.md](README.md). Boards run 10.3.1 now.

- **Pico 2 W:** does WiFi rejoin after a soft restart? Does it accept connections faster? Does `wifi.radio.ap_info` give the signal?
- **Pico screen and clock:** fixed ahead of the testing (2026-12-24), not yet run on a board. `oled_display.py` tried `board.I2C()` before the Grove shield's sockets; 10.3.1 doesn't have it on the Pico, 11 does, on other pins, so the screen would have stayed blank. `board_clock.py` would have opened those pins too. Check on a Pico, on 10.3.1 and on 11: the screen in either I2C socket, and GroveIn's Clock.
- **XIAO S3 and C6:** live, Push, standalone, the screen.
- **C6:** `rotaryio` for the Encoder again; D6 as an output.
- **Found 2026-12-28:** both XIAOs installed on 11.0.1 with the loader, firmware unchanged (11's `.mpy` format is the same v6.3). The S3 works on 11. On 11 its USB serial number is its MAC, not its UID; the loader now matches either, and resets a board into its BOOT drive over serial.
- **C6 WiFi drops: memory (found 2026-12-28):** two C6s, on 10.3.1 and 11.0.1, joined WiFi with a strong signal, then stopped answering for spells, worse with NTK connected; the clock logged `ENOMEM`. Bare WiFi from the REPL answered every ping. Cause, measured on the C6 (11.0.1) with `espidf.heap_caps_get_free_size()`: the Python heap grows into the memory WiFi needs and never gives it back. Bare WiFi leaves 198 KB for WiFi; importing `pins` (the Grove drivers) takes it to 141 KB, `firmata_server` to 43 KB; `standalone_interpreter` then fills the heap that's left (116 KB of Python in use). Idle, that still answers; 60 KB more Python data takes WiFi to 3 KB and the board answers nothing. A live connection's buffers, JSON and patch data are that last step. The S3 has PSRAM and never feels it; the Pico has more RAM (298 KB Python free at boot). To fix: import `standalone_interpreter` only when a standalone patch runs, load Grove drivers only for a sensor that's there (the lazy-load backlog item), and check whether CircuitPython can cap the heap's growth. Not the encoder, NTK's traffic, the antenna switch or CircuitPython 11.
- **C6 memory, step 1: Grove drivers load only when needed (2026-12-28):** `pins_c6.py`/`pins_s3.py` now scan the I2C bus once and import a driver only when its sensor's address answers (unloading it if the chip there turns out to be the other 0x29 sensor); DHT11's driver loads when a widget subscribes. With nothing attached the four drivers (LIS3DH 4.5, VL53L0X 8.6, TSL2561 3.2, DHT 3.2 KB) no longer load: `pins` without the clock went from 25 KB to 5.6 KB. Re-measured on ntk-08: with everything loaded, WiFi has 78 KB left (was 43), Python in use 98 KB (was 116); the +60 KB test now leaves WiFi 12 KB and answers 30/30 pings (was 3 KB, 0/30). Still to check: NTK live on the C6, a Grove sensor plugged in (found at boot, and by a rescan), and the S3. Next step if needed: import `standalone_interpreter` only for a standalone patch (61 KB).
- **C6 memory, the real cause: compiling `.py` on the board (2026-12-28):** the running firmware still left WiFi only 9-11 KB at boot (clock sync failed with ENOMEM, NTK's connections dropped with errno 128, then no pings). Measured import by import: `firmata_server.py` keeps 22 KB but compiling it took 98 KB from WiFi, `board_clock.py` 5.6 KB but 32 KB; a precompiled `.mpy` costs WiFi nothing beyond what it keeps. With every firmware file but `code.py`/`boot.py` as `.mpy` (`mpy-cross` 11.0.1), WiFi has **133 KB free at boot** and NTK connects and runs AnalogIn, pings 10/10 (ntk-08, hand-copied). To do: have packaging compile `firmata_server`, `ntk_firmata_main`, `board_clock`, `pins*`, `oled_display` and `neopixel_output` to `.mpy` for both boards (ties them to the CircuitPython the `.mpy` was built for - so with the move to 11), delete any same-named `.py` on the board when loading, and update the readmes' edit-in-Thonny advice. The `m` key and the disconnect message now show the WiFi memory too.
- **C6 encoder on 11 (2026-12-28):** uses `rotaryio` (no "decoded in software"); Phil's fast spins dropped no clicks (ntk-08, 4826d50).
- **Compiled firmware on the Pico and S3 (2026-12-28, e525e4d, loaded from a firmware-only bundle):** Pico: AnalogIn, its standalone patch and the screen (I2C-1) work; 327 KB Python free at boot (was 298 KB as `.py`). S3: AnalogIn and the encoder work. Phil found the S3's encoder a bit more responsive than the C6's - the C6 still reports no faster than every 50 ms (`NTK_MIN_SAMPLING_MS`, added 2026-11-02 when fast reporting killed its WiFi); with the memory fixed, worth testing whether the C6 still needs it. Plugging the screen into a running Pico hung it (no drive, no serial, no pings) until replugged - an I2C hot-plug, and with no watchdog nothing restarts it. Still to do: a full `npm run package`, and reloading ntk-08 from it (it has hand-copied `.mpy` files and `.py.off` leftovers). ntk-07 (the first C6, flaky on 10.3.1 and 11.0.1 before) went 10.3.1 -> 11.0.1 with the loader (`--serial --circuitpython`, files kept) plus the compiled build: AnalogIn and the encoder work (Phil, 2026-12-28).
- **C6 without the 50 ms reporting limit (2026-12-28):** `NTK_MIN_SAMPLING_MS = 1` in `settings.toml` on ntk-07 and ntk-08: the encoder feels like the S3's (Phil), NTK stayed connected with AnalogIn A0-A2 and the encoder, no disconnects logged, pings 20/20 over 5+ minutes on ntk-07. The limit was a symptom of the memory problem. If it holds over a longer session, drop the C6 default to 1 in `ntk_firmata_main.py` (`_min_sampling_interval_ms`), and update the XIAO readme's "C6 speed" note and `settings-example.toml`.
- **Pico restarted from Thonny (2026-12-28):** Phil restarted the Pico from Thonny on 11.0.1 with the compiled firmware and it came back with no trouble - the soft-restart WiFi failure that needed a board reset on 10.3.1 hasn't come back.
- **Pico clock drift (2026-12-28):** about +52 ppm against the Mac over 5 minutes (±~30 ppm), 0.2 s an hour; the clock resyncs from the internet every 2 hours and from NTK on connect, so it stays within about half a second.
- **All:** how soon a board notices NTK has gone; `displayio.release_displays()` is deprecated in 11.
- **Pico 2 W on 11.0.1 (2026-12-28):** WiFi rejoins after a soft restart (11 s, 30/30 pings) - the main Pico question; 60/60 pings while running. `wifi.radio.ap_info` works (-34 dBm, channel 6), so the firmware's `r` key and connect message can show its signal - they still say it isn't available. **Watchdog dropped on the Pico (Phil, 2026-12-28):** 11 caps it at 8 s, as 10 did on the RP2040, which is shorter than a WiFi join, so it had never been armed; the arming and feed code is now gone from the Pico's `code.py` and `ntk_firmata_main.py`. Screen works in I2C-1 and GroveIn's Clock works (Phil, 2026-12-28).
- **If it passes:** recompile the `.mpy` files, make 11.0.1 the loader's default, update the readmes.

## Windows setup spike

Before building Set Up Board, since the answers could change its design. Throwaway code, about a day. The result is a yes or no for each board.

**No serial on Windows (Phil, 2026-12-28):** Set Up Board leaves out the C6 at first (below), so the spike drops the C6 and serial. On Windows a board goes into its BOOT drive by hand (double-tap on the S3, BOOTSEL while plugging in on the Pico); the Mac keeps the serial reset.

- **S3 and Pico:** find the board's drive, copy the firmware, tell when it's done.
- ~~**C6, the riskiest:**~~ dropped from the spike, with the C6 out of Set Up Board for now.
- **Installing CircuitPython:** does the BOOT drive show up reliably? Any drivers needed?
- **Warnings:** NTK is unsigned on Windows. Does Windows or antivirus software block it from writing to a board?
- **Locked-down PCs:** does it work without admin rights?
- **Web Serial in NTK (added 2026-12-28):** the Windows build has no serial because the `serialport` package needs a native module that can't be cross-built from the Mac; Chromium's built-in Web Serial (`navigator.serial`, with Electron's `select-serial-port` handler) needs none. Can NTK open a board's serial port that way on Windows - list ports, open one, read the REPL, send Ctrl-C? If yes, it can carry esptool-js (the S3's TinyUF2 step, on both systems), the serial reset into the BOOT drive, and later the C6 in Set Up Board. About an hour.

**Parallels first (Phil, 2026-12-28):** run the spike in the Windows 11 VM on the Mac, with Parallels set to connect new USB devices to Windows. It's real Windows for drives, write caching, SmartScreen and Defender, a standard user account and Web Serial. Its weak spot is a board restarting: the board comes back as a new USB device (CircuitPython, BOOT drive, ROM bootloader), which Parallels may hand to the Mac or ask about - and it's Windows on Arm, running NTK's x64 build under emulation. What works there will almost certainly work on a PC; a step that fails only at a restart is checked on a real PC before it counts as a no.

### Spike results so far (2026-12-29, Parallels, Windows 11 on Arm, NTK's Electron 43.9.2 x64 build)

A throwaway Electron app (scratchpad, not in the repo) driven from the Mac with `prlctl exec`; each line is a yes unless marked.

- **Finding the drive:** yes - `boot_out.txt` / `INFO_UF2.TXT` on each drive letter. The letter isn't fixed (the Pico was E:, then W:, then E: again). **Check the drive is a USB drive, not only that it has `boot_out.txt`:** with "share Mac volumes" on, Parallels showed the Mac's CIRCUITPY as a network drive (`\\Mac\CIRCUITPY`), and Windows' remembered mapping briefly showed it again after sharing was switched off.
- **Copying the firmware:** yes - 56 files to the Pico in 23 s, each `fsync`ed, sizes all matching. Skip `._` files (the Mac's metadata) and clear a file's hidden flag before overwriting: Windows refused to write `._code.py`, a hidden file the Mac had left on the board (EPERM).
- **Web Serial in NTK:** yes - lists the ports (COM3 the Pico, COM4 a factory S3, both with Windows' own driver), opens one, Ctrl-C, gets the REPL's answer. No native module needed.
- **Serial reset into the BOOT drive:** yes - the Pico's BOOT drive appeared 1 s after the reset (once Parallels was allowed to pass the new device to Windows).
- **Installing CircuitPython (`.uf2`):** yes - 18 s to write, CIRCUITPY back 4 s later, files kept.
- **esptool-js over Web Serial:** yes - on a factory XIAO S3 with no button press: chip, MAC, 8 MB flash; then **TinyUF2 written and verified in 12 s** from Windows. The board came back as Seeed's TinyUF2 device (macOS and Parallels each asked once about the new device - a VM step, not a no); its BOOT drive then took the CircuitPython `.uf2` in 12 s, 47 firmware files copied in 17 s, and the firmware ran and answered over Web Serial. **The whole new-S3 setup works from Windows with no Python and one button-free start.** When two boards are attached, wait for a *new* CIRCUITPY drive, not any one (the spike's check found the Pico's).
- **SmartScreen:** no warning in this VM, for the spike app marked as downloaded and for the real alpha.5.1 zip downloaded from GitHub in Edge (no warning at download either), with "Check apps and files" on and the reputation service reachable. Not proof a real PC won't warn: check once on a real Windows PC.
- **A second NTK attaches to the first on Windows too:** an alpha.2 left running in the VM held the port, so a freshly downloaded alpha.5.1 showed alpha.2's page ("You have 2.0.0-alpha.2" with an update offer). Quitting both fixed it. An upgrading user hits this if the old copy is open: any NTK that finds the port taken should say so (or hand over to the running one), not only the test launch. The IPC work (socket.io removal) removes the shared port.
- **NTK's "can't run from a shared folder" warning** works.
- **Standard (non-admin) user:** yes - board drives, Web Serial REPL, the serial reset into BOOT, the `.uf2` install and the firmware copy all work with no admin rights and no prompt. (esptool-js wasn't rerun: the S3 already had CircuitPython; it uses the same Web Serial port.) Expect the port to vanish when a board resets: treat that as the reset working, not an error.

- **A raw (erased) XIAO C6, all from Windows:** yes. esptool-js wrote CircuitPython's `.bin` at 0x0 in 8 s, no button press, verified. Then a JS port of `load_board.py`'s raw-REPL copy (raw-paste, 1 KB base64 blocks, CRC-32 check per file) wrote 47 files in 36 s (6.5 KB/s) plus `settings.toml`, and a `microcontroller.reset()`; the board joined WiFi as ntk-09. Opening the C6's port resets it (its USB serial chip), so read its start-up from the first byte.

**Spike done.** Every Set Up Board step works on Windows from inside Electron, without Python or a native serial module - the C6 included.
- **Found for NTK itself:** tracebacks from the compiled firmware name the build machine's folder (`/private/tmp/.../ntk_firmata_main.py`): packaging should pass `mpy-cross` the bare file name (`-s`).

So far Web Serial makes serial on Windows possible without the native module - the reason the C6 and the serial reset were left out may be gone.

## Set Up Board

All of it, including a brand-new board (Phil, 2026-12-24): [installer-and-firmware-update.md](installer-and-firmware-update.md), section 3. Items 1 and 2 come first: which CircuitPython it installs (11.0.1, settled 2026-12-28), and what works on Windows.

**Without the C6 at first (Phil, 2026-12-28):** Set Up Board handles the S3 and the Pico; a C6 is set up with `load_board.py` for a few versions. The C6 stays a supported board - its firmware works fully on 11 - only the in-app setup skips it. That leaves out the ESP flasher's C6 install and the serial-REPL file copy; the S3's one-time TinyUF2 step still needs the flasher. Estimate without the C6: about 2-3 days.

## Pico

- **Grove sensors:** see [monday-2026-12-21.md](monday-2026-12-21.md#Grove-sensors-on-the-Pico).
- **WiFi after a soft restart, and slow connections:** same page. Test on 11 first; it may settle them.

## Clock

- ~~**Drift test,** 2+ hours, S3 and Pico~~ dropped (Phil, 2026-12-28): the Pico drifts about 0.2 s an hour, and the clock resyncs every 2 hours and when NTK connects.
- **Untested paths,** suggested (Claude), not confirmed: the PCF8563 chip, the C6, internet-only time.

## Code warning

[patch-code-warning.md](patch-code-warning.md). Which of its options to build: to discuss when we get there (Phil, 2026-12-24).

## Fast live pulses

A Pulse in NTK faster than about 70 ms per cycle, wired to a board's output, can leave the pin steady. A known issue in the alpha.5 notes; the same patch pushed to the board blinks.

## Folder of real patches

Patches from Phil and, if they agree, other users, opened in the new version before each release. It backs the "Will this change my patches?" section in the release notes.

**Started 2026-12-28:** [test/patches](../test/patches/README.md) holds 8 patches (from Phil's Downloads and `test/`; Cloud passwords blanked), and `node test/patches/check.js` opens them and `server/examplePatches` in a test NTK and reports what opening changed. First run: 12 of 13 unchanged; the AI demo's LLM swaps its saved model for an installed one when the saved one isn't on the computer (deliberate, in `populateModelSelect`). Still to do: more patches - other users', and ones with macros, Scene, DCC, Grove and Encoder widgets.

## At release

- Release notes start with **Will this change my patches?**
- Raise `MIN_FIRMWARE` if older boards no longer work with this version.
