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
5. Clock: drift test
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
- **C6 WiFi drops (open, 2026-12-28):** two C6s, on 10.3.1 and on 11.0.1, join WiFi with a strong signal (-40 dBm), then stop answering for spells of 10-100 s, with or without NTK connected (worse with it: NTK loses the board within seconds). The internet clock's DNS lookups fail too. The same C6 with bare WiFi from the REPL and none of our firmware answered 192/192 pings, and the S3 runs the same patch fine - so it is our firmware on the C6. Not the encoder (drops before it is attached), not NTK's traffic (a few hundred bytes), not the antenna switch (GPIO3/GPIO14 held low: no change). The first C6 ran for minutes with NTK in the morning, so it may come and go. Next: bisect what runs in the background on the C6 - the board clock's internet sync (new in alpha.5), the mDNS check for other boards, the software encoder's 1 ms keypad scan - starting from the last C6 hardware check (d6d0054, 2026-11-02). The loader's real reset at the end is harmless but wasn't the fix.
- **All:** how soon a board notices NTK has gone; `displayio.release_displays()` is deprecated in 11.
- **If it passes:** recompile the `.mpy` files, make 11.0.1 the loader's default, update the readmes.

## Windows setup spike

Before building Set Up Board, since the answers could change its design. Throwaway code, about a day. The result is a yes or no for each board.

- **S3 and Pico:** find the board's drive, copy the firmware, tell when it's done.
- **C6, the riskiest:** it has no drive, so setup goes over USB serial, which NTK's Windows build leaves out. Can that part be included, or does it need a separate helper?
- **Installing CircuitPython:** does the BOOT drive show up reliably? Any drivers needed?
- **Warnings:** NTK is unsigned on Windows. Does Windows or antivirus software block it from writing to a board?
- **Locked-down PCs:** does it work without admin rights?

Use a real PC if possible: a virtual machine can handle USB differently when a board restarts.

## Set Up Board

All of it, including a brand-new board (Phil, 2026-12-24): [installer-and-firmware-update.md](installer-and-firmware-update.md), section 3. Items 1 and 2 come first: which CircuitPython it installs, and what works on Windows.

## Pico

- **Grove sensors:** see [monday-2026-12-21.md](monday-2026-12-21.md#Grove-sensors-on-the-Pico).
- **WiFi after a soft restart, and slow connections:** same page. Test on 11 first; it may settle them.

## Clock

- **Drift test,** 2+ hours, S3 and Pico: [monday-2026-12-21.md](monday-2026-12-21.md#Clock-drift).
- **Untested paths,** suggested (Claude), not confirmed: the PCF8563 chip, the C6, internet-only time.

## Code warning

[patch-code-warning.md](patch-code-warning.md). Which of its options to build: to discuss when we get there (Phil, 2026-12-24).

## Fast live pulses

A Pulse in NTK faster than about 70 ms per cycle, wired to a board's output, can leave the pin steady. A known issue in the alpha.5 notes; the same patch pushed to the board blinks.

## Folder of real patches

Patches from Phil and, if they agree, other users, opened in the new version before each release. It backs the "Will this change my patches?" section in the release notes.

## At release

- Release notes start with **Will this change my patches?**
- Raise `MIN_FIRMWARE` if older boards no longer work with this version.
