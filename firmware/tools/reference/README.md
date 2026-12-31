# load_board.py (reference only, not supported)

`load_board.py` is the command-line board loader NTK used from 2026-12-01 until **Device > Set Up Board** replaced it in 2.0.0-alpha.6. It installs CircuitPython, copies NTK's firmware, writes the WiFi details and the board's name, and can load a stack of boards one after another (`--watch --hostname-base ntk --log boards.csv`).

**It is no longer supported** (Phil, 2026-12-30). It isn't in NTK's download any more, and it isn't updated when the firmware, the boards or the CircuitPython version change, so it may not work with the current firmware. To set up a board, use [Set Up Board](https://www.netlabtoolkit.org/set-up-board/).

It's kept here for reference:

- **Classroom tools for 2.1.** Setting up a class set of boards will be built inside NTK, as a variation of Set Up Board. This script's batch mode (numbered board names, the same WiFi for every board, a CSV log) is a reference for it, not something to revive.
- **What Set Up Board was ported from.** `server/boardSetup.js` and `app/scripts/utils/BoardSetup.js` follow its board table, legacy-file list and firmware stamp, and `app/scripts/utils/BoardSerial.js` is a port of its raw-REPL copy over serial.
- **Trying a new board** (such as the Arduino Nano ESP32, issue #167) from the command line before building it into Set Up Board.

Its notes from when it was built are in `firmware/xiao-esp32-circuitpython-firmata/DEVELOPMENT.md` ("The board loader"), and the plan it prototyped is `plans/installer-and-firmware-update.md`.
