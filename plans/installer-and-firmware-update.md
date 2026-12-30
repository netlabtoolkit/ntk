# Mac installer and in-app board firmware update

**Status:** section 1 (DMG) BUILT 2026-12-14: `packageElectron.js` makes `NTK-<version>-mac-arm64.dmg` (NTK.app, Applications alias, CircuitPython/), signed, notarized and stapled in a release build; `--dmg` makes one from a dev build. A test DMG was notarized (Accepted). Plain window, no background picture yet. Website button and in-app update prefer the .dmg on a Mac. Build on **Web Serial** in the page (Windows spike, 2026-12-29), not the serialport package: one code path for Mac and Windows, nothing native. Update to CircuitPython 11.0.1 comes first. Sections 2-3 plan only, written 2026-12-01; section 3 (Set Up Board,
installing CircuitPython too) added 2026-12-04. Nothing built in the app.
Part of the [NTK plans](README.md).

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
   CircuitPython can't read the `.mpy` files: they are compiled for 10.x
   (see mpy-cross), and 11.x reads the same format (Adafruit; Phil's S3
   on 11 alpha, 2026-12-04), so 10.x and 11.x are both fine.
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
(its USB is serial only). It's covered too - see section 3, "Boards
without a USB drive": CircuitPython goes on with an ESP flasher and the
files over the serial REPL, no Thonny.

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
answer to the same name, a `--watch` mode for a stack of boards, and
a CSV log. Tested against folders set up as fake boards; the real
`Board ID` strings still need checking on hardware. The menu item can
reuse its logic and wording. It has since grown CircuitPython install
too - see section 3, which this menu item becomes part of.

## 3. Device > Set Up Board... - CircuitPython and NTK, from NTK

Section 2 assumes the board already runs CircuitPython. A new board, or
one running something else, needs CircuitPython installed first - today
a separate trip to circuitpython.org, a bootloader dance and a `.uf2`
drag. The goal: **from a board in its packaging to a working NTK device
without leaving NTK or opening a terminal.** Section 2's update becomes
one path through it.

**Builds on `firmware/tools/load_board.py`**, which now does all of it
from the command line: installs CircuitPython from a board's UF2
bootloader drive (`--circuitpython`, pinned to the version the `.mpy`
files are compiled for, 10.3.1 as of 2026-12-04), installs TinyUF2 once
on a XIAO ESP32-S3 that lacks it (`--install-tinyuf2`, via esptool -
erases the board), asks for WiFi details, names boards, watches for a
stack of them, and logs to CSV. Since 2026-12-04 it also: installs
whenever the board's CircuitPython differs from the requested version
(not only a different major version), keeping the board's files; finds a
C6 by itself (no drive, but an Espressif serial port); and accepts
CircuitPython 11. Tested on a real C6 (ntk-07): a new board, and two
version changes that kept every file and `settings.toml`.

### The flow (one window, steps shown as they happen)

1. **Pick or detect the board.** Watch for a CircuitPython drive
   (`boot_out.txt`) or a UF2 bootloader drive (`INFO_UF2.TXT`). If
   neither appears, ask which board it is and show how to get it into
   its bootloader, with a picture: double-tap reset on a XIAO ESP32-S3,
   hold BOOTSEL while plugging in a Pico 2 W. Keep watching, and move on
   by itself when the drive appears - no "next" button to guess at.
2. **Install CircuitPython if needed.** Bootloader drive found: copy the
   pinned `.uf2` onto it, show "installing, the board will restart", wait
   for CIRCUITPY. CIRCUITPY found running a different CircuitPython
   than the pinned one: offer to install it (same route: ask for the BOOT
   drive). A `.uf2` replaces only CircuitPython, so the board's files and
   `settings.toml` stay - say so, it's the question people will have.
3. **XIAO with no UF2 bootloader** (double-tap gives no BOOT drive): the
   one-time TinyUF2 flash, with a clear "this erases the board" step.
   In-app this needs an ESP flasher in JavaScript - esptool-js over Web
   Serial (Electron supports it with a port-selection handler) or over
   the serialport package NTK already has - since a Python esptool can't
   be assumed on the user's machine.
4. **Copy NTK's files** - section 2's steps 4-5 (never overwrite
   `settings.toml`, remove shadowing `.py` files and replaced files,
   check sizes, flush).
5. **Configure.** A small form: WiFi network and password (or SoftAP
   mode), and the board's name (`ntk-01`, ...; the default since
   3f8ac91). Written to `settings.toml`. Remember the WiFi details for
   the next board (Electron `safeStorage`, not a plain file), never log
   the password.
6. **Check it works** - the step the CLI can't do. Read the board's
   serial console until it prints its IP (or an error: wrong password,
   network not found), try a connection, and offer **Use this board**,
   which sets the Add Widgets panel's Device to its name/IP. A failure
   says which step failed and what to try.

### Boards without a USB drive (XIAO ESP32-C6)

**Back in (Phil, 2026-12-29), in alpha.8:** the Windows spike set up a raw C6 from Windows with esptool-js and a JS port of the loader's raw-REPL copy over Web Serial (47 files in 36 s), so neither the C6 nor Windows needs a native serial module. Earlier (2026-12-28) it was left out of the first version.

Required, not a later extra (2026-12-04): the C6 is one of the boards
NTK supports, and today it's the only one that still needs Thonny. Its
USB is a serial port only - no CIRCUITPY drive and no UF2 bootloader
drive - so both halves go over that serial port instead:

1. **Detect it** as a serial port: Espressif's USB serial/JTAG
   (vendor ID 0x303A, "USB JTAG/serial debug unit"). That USB is in the
   chip itself, so it shows up whatever is on the board - a new C6 with
   no firmware included (seen 2026-12-04). If CircuitPython is running,
   the REPL answers and `import board; board.board_id` says which board
   it is; if not, ask the flasher (`chip-id`). A XIAO S3 in its ROM
   bootloader shows the same vendor ID, so check the chip before writing
   anything. esptool reports the chip with its package suffix
   (`ESP32-C6FH4`): match on the start, but not `ESP32-C61` (another
   chip). If nothing shows at all, the usual cause is a charge-only
   cable.
2. **Install CircuitPython with an ESP flasher.** CircuitPython for the
   C6 is a `.bin` (no `.uf2`), written at offset 0 with esptool. In-app:
   esptool-js - the same flasher section 3 needs for the S3's one-time
   TinyUF2 step, so one piece of work covers both. The flasher puts a C6
   running CircuitPython into its ROM bootloader by itself (two version
   changes on ntk-07, 2026-12-04, no button). For a new board, show the
   steps first, with a picture: unplug it, hold the BOOT button - a very
   small button labeled **B** next to the USB-C connector - and keep
   holding it while plugging in. A board started that way stays in the
   bootloader after the write, so then ask for one replug **without** B,
   and keep watching for the port (its name can change). Bundle the
   pinned `.bin` like the `.uf2` files.
   - **Erase only a new board** (or on request). The image goes at offset
     0 and ends before the file area (10.3.1: image up to 0x1f2990,
     `user_fs` partition from 0x210000), and writing only erases the
     sectors it writes - so on a board already running CircuitPython,
     write without erasing and its files and `settings.toml` stay, like
     Adafruit's web installer with its erase box unticked. Tested both
     ways on ntk-07.
   - **Read the version from the REPL** (`sys.implementation.version`),
     not `boot_out.txt`: after the write, `boot_out.txt` still named the
     old version.
3. **Copy NTK's files over the serial REPL**, the way Thonny and
   `mpremote` do: Ctrl-C to stop `code.py`, Ctrl-A for the raw REPL,
   then send each file in chunks (base64 for the `.mpy` files and
   `lib/`), creating folders as needed, and check each file's size
   afterwards with `os.stat`. On a board with no USB drive the
   filesystem is writable from code, so no `boot.py` remount is needed
   (Thonny relies on the same). Same rules as the drive route: never
   overwrite `settings.toml`, remove shadowing `.py` files and replaced
   files.
4. **Write `settings.toml`** the same way, then soft-reset (Ctrl-D) and
   carry on with the connection check (step 6 above) on the same serial
   port. Leaving the raw REPL (Ctrl-B) then sending Ctrl-D at once can
   lose the Ctrl-D, leaving the board at `>>>` instead of running NTK:
   wait for the `>>>` prompt, send Ctrl-D, and check for "soft reboot".
   The first byte written after opening a C6's port can arrive as 0xFF,
   so don't make it a control character.

Things to check when it's built:

- **Speed.** The raw REPL is slow - the firmware plus `lib/` is several
  hundred KB. If it takes minutes, show progress per file, and consider
  the faster routes below.
- **NTK's own firmware fighting the copy.** `code.py` starts a watchdog
  and has a "press any key now" boot window; check the watchdog can't
  reset the board halfway through a copy once `code.py` has been
  stopped, and that the copier gets the REPL reliably on a board already
  running NTK.
- **Faster routes, later:** CircuitPython's **web workflow** (an HTTP
  file API over WiFi, once `settings.toml` has WiFi and
  `CIRCUITPY_WEB_API_PASSWORD`), or writing a **whole filesystem image**
  with the flasher in one go (fast and robust, but it replaces every file
  on the board, and the partition offset differs per CircuitPython
  build).

**The serial route works for every board,** not only the C6 - a fallback
when a drive doesn't mount (Windows, a locked-down school Mac), and one
code path for "copy files" whichever way the board is connected. The
drive route stays the default where there is one, since it's faster and
simpler.

**Workshop mode:** the CLI's `--watch`: plug boards in one after another;
each is set up, named with the next number, listed with its name, IP and
firmware version, and ejected. The list can be saved (CSV), and a label
per board printed or written down.

### Design notes

- **Port the logic to JavaScript** in the main process (e.g.
  `server/boardSetup.js`), exposed through `preload.js`. Python can't be
  assumed on users' Macs (only with the Xcode tools) or Windows. ~~Keep
  `load_board.py` as the CLI for developers and workshops.~~ Dropped from
  support 2026-12-30 (Phil): kept in `firmware/tools/reference/` for 2.1's
  classroom tools, no longer in the download.
- **One source of board facts.** Board IDs, bundle folder names,
  CircuitPython builds and version, TinyUF2 file: move them from
  `load_board.py`'s constants into a manifest (e.g.
  `CircuitPython/boards.json`) that the script, the app and the packager
  all read, so they can't disagree.
- **Bundle the `.uf2` files** (and the TinyUF2 image) in the release
  rather than downloading them at setup time: classrooms often have poor
  or filtered internet, and the version must match the `.mpy` files
  anyway. CircuitPython and TinyUF2 are MIT licensed; keep their
  licence files beside them. Sizes at 10.3.1 (measured 2026-12-04):

  | File | Size | Compressed |
  |---|---|---|
  | C6 CircuitPython `.bin` | 1.9 MB | 1.2 MB |
  | S3 CircuitPython `.uf2` | 3.7 MB | 1.4 MB |
  | Pico 2 W CircuitPython `.uf2` | 2.9 MB | 1.0 MB |
  | S3 TinyUF2 bootloader `.bin` | 4.2 MB | 0.1 MB (mostly empty) |
  | **Total** | **12.7 MB** | **about 3.7 MB** |

  About 3.7 MB more in the download zip (about 200 MB today), under 2%.
  `load_board.py` downloads the same files on first use instead and
  keeps them in `~/Library/Caches/ntk-load-board/`.
- **Newer CircuitPython than the bundle** (Phil, 2026-12-04): the
  bundled version stays the default - it works offline and is the one
  the firmware was tested with. When online, NTK checks Adafruit's
  release list (circuitpython.org's `files.json` or the GitHub releases)
  for the board and offers a newer **stable** release (no alphas or
  betas) - offered, never installed silently, so a workshop's boards all
  match unless someone chooses otherwise. Wording along the lines of
  "CircuitPython 10.4.0 is available (bundled: 10.3.1, tested with NTK).
  Use the newer one?" Downloads go into a cache, so the next board
  doesn't fetch it again. Going back to the bundled version is always
  possible and keeps the board's files. A newer **major** version than
  NTK knows (e.g. 12 while NTK knows 10 and 11) is offered too, with a
  warning that NTK's compiled `.mpy` files (standalone patches, scenes,
  DCC) may not load on it - they usually do, so a warning is enough, not
  a block. `load_board.py` already takes any version with
  `--cp-version`; it could gain the same check (`--latest`).
- **Show what's happening** (the CLAUDE.md principle): every wait - for
  a drive, for the restart, for WiFi - is visible, with a time limit and
  a "what to try" message, never a silent spinner.
- **Nothing destructive without asking**: the TinyUF2 erase, a new
  C6's erase, and an "erase everything" option for a clean start all
  confirm first, and say that `settings.toml` and any of the user's own
  files will go. Changing CircuitPython version is not destructive on
  any board (above) - say that too.
- **CircuitPython 11:** when 11.0.0 is released, move the pinned version
  to it. It fixes `rotaryio` on the C6 (adafruit/circuitpython#11917,
  closed as fixed in 11.0.0-alpha.3; Adafruit isn't fixing 10.3.x), so
  the C6 could drop NTK's software encoder decoding. Workshops stay on
  10.3.1 until then.
- **Later:** NTK noticing, when it connects, that a board's firmware is
  older than its own (if the board reports its version over Firmata) and
  offering **Update**.

### Not covered

- **Classic Arduino over USB**: StandardFirmata, a different route
  (avrdude); out of scope here.

### Open questions

- The exact `Board ID` strings and BOOT drive names on real boards
  (`load_board.py` matches loosely and says "CHECK").
- Pico 2 W: does CircuitPython 10.3.1 run all of NTK's firmware on it,
  and the RP2350 input erratum (E9) - see the Pico 2 W readme. The
  loader itself works on one (2026-12-04, ntk-08): `RP2350` BOOT drive
  recognised, CircuitPython 10.3.1 installed, Board ID
  `raspberry_pi_pico2_w` matched, files and `settings.toml` copied, joined
  WiFi; AnalogIn and the Display widget (OLED on the Grove shield's I2C port, GP8/GP9) work live, and a pushed standalone patch runs (Phil). Under CircuitPython its USB has Adafruit's vendor ID (0x239A),
  not Raspberry Pi's. It has no reset button, and after setup it must get
  a real restart (unplug/replug, or `microcontroller.reset()` over the
  REPL): a soft reload (Ctrl-D) left its WiFi chip stuck ("Unknown
  failure 1" on every connect) - so the app's restart step for a Pico
  should be a hard reset.
- Windows: drive detection works in the CLI; the bootloader drives and
  Web Serial need checking on Windows (NTK itself is built and tested there, Phil 2026-12-08).
- ~~C6: the exact CircuitPython `.bin` and offset~~ Answered
  2026-12-04: the combined `.bin` at offset 0 (see above). Still open:
  whether a brand-new C6 always needs the B button, or the flasher can
  reach its bootloader alone - ours was started with B held.
- ~~Should `load_board.py` gain the serial route too?~~ Done 2026-12-04:
  `--serial` (raw-REPL copy, any board, needs pyserial) and `--serial
  --circuitpython` (esptool `.bin` for the C6), `--serial --watch`.
  Tested on a real C6: a new board (ntk-07) and two version changes. Not
  yet tested end to end: the new-C6 B-button prompt and replug wait, and
  the S3 / Pico 2 W "different version" install through the BOOT drive.
  The app's version can follow its code.

## Order

Set Up Board (sections 2 and 3 together) has the bigger payoff: every
new board, every update, every workshop. Build it in that order: the
update path first (CIRCUITPY already there), then CircuitPython install
from the bootloader drive, then the ESP flasher (the S3's TinyUF2 step
and the C6's CircuitPython install) with the serial-REPL file copy for
the C6, then the connection check and workshop mode. The DMG is a small build-script change that can
come any time. Both are independent of the canvas and wiring work in the
[overall order](README.md#overall-order-revised-2026-12-01).
