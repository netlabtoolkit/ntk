# XIAO firmware - developer notes

Background for people working on this firmware: how the board loader works and was tested, test history, and the details behind the recovery features. Setting up a board is in [README.md](README.md).

## Contents

- [Compiled firmware](#compiled-firmware)
- [The board loader](#the-board-loader)
- [mDNS test history](#mdns-test-history)
- [Hang recovery in detail](#hang-recovery-in-detail)
- [Standalone interpreter](#standalone-interpreter)
- [Grove sensor details](#grove-sensor-details)

## Compiled firmware

Since 2026-12-28 every firmware file except `code.py` and `boot.py` (and the Pico's `pins.py`) ships compiled to `.mpy`: `npm run package` compiles them with `~/bin/mpy-cross-11` (CircuitPython 11.0.1; `NTK_MPY_CROSS` overrides) and stops if that compiler is missing or from another CircuitPython. The repo keeps only the `.py` sources. Compiling a `.py` on the board takes far more memory than the module keeps (`firmata_server.py` keeps 22 KB but took 98 KB), and on a C6, which has no PSRAM, that memory is taken from WiFi for good: as `.py` the firmware left WiFi 9-11 KB at boot and dropped NTK's connections; as `.mpy`, 133 KB. To try a change on a board, compile the file yourself (`~/bin/mpy-cross-11 file.py`), copy the `.mpy` and delete the `.py` there, or load the board from a new package. The `m` key on the console shows the WiFi memory left.

## The board loader

`firmware/tools/reference/load_board.py`. **No longer supported** (2026-12-30): Device > Set Up Board replaced it, and it's no longer in the download or kept up to date; it's kept for reference (see `firmware/tools/reference/README.md`). Notes from when it was built (2026-12-01 to 12-04):

**The quick way (XIAO ESP32-S3): `load_board.py`.** It
loads the last `npm run package` build onto a mounted `CIRCUITPY` drive:
identifies the board from `boot_out.txt` (the S3's Board ID is
`seeed_xiao_esp32_s3_sense`), shows the firmware version on the board
and the one being installed, copies everything (never overwriting
`settings.toml`), removes `.py` files that would shadow the `.mpy`
modules and the old `settings.toml.example`, asks for WiFi if the board
has none, sets the board's network name (`--hostname ntk-01`), verifies
sizes and ejects. `--circuitpython` also installs CircuitPython 11.0.1
on a board in its BOOT drive (double-tap reset); `--install-tinyuf2`
writes the TinyUF2 bootloader once with esptool; `--watch
--hostname-base ntk` loads a stack of boards one after another, naming
them `ntk-01`, `ntk-02`, ...; `--dry-run` shows what it would do. The
release zip bundles it in its `CircuitPython` folder, where it uses the
board folders next to it. The manual steps below are what it does.

**XIAO ESP32-C6: `load_board.py --serial`.** The C6 has no `CIRCUITPY`
drive, so the loader copies the same files over its serial port, the way
Thonny does (raw-paste mode with the board's own flow control, falling
back to 127-byte blocks; 1 KB file blocks, each flushed and synced, bytes
counted on the board). On top of that, each file goes to a temporary name
and is renamed when complete, is checked by CRC-32 against the original,
is retried up to 3 times (getting the REPL back after a timeout), and is
skipped if the board already has it - so re-running after a failure only
copies what's missing. Then it writes `settings.toml`, soft-resets and
shows what the board prints as it starts. `--serial --circuitpython` first installs CircuitPython on a C6
with esptool (`.bin` at 0x0, erases the board); `--serial --watch` loads
C6 boards one after another. Needs `pip3 install esptool` (brings
pyserial). Tested 2026-12-04 against a simulated CircuitPython board on
a pty: raw paste, the plain-raw fallback, a board that hangs mid-file
(retried and finished), a re-run (everything skipped), dry run - files
byte-identical each time. Not yet on a real C6, and the esptool step not
at all.

## mDNS test history

mDNS has worked reliably since 2026-09-26 (a `code.py` bug kept the responder from being kept alive, and NTK's connection timeout was too short for a `.local` lookup). Earlier results, for the record:

**Inconsistent results across two separate hardware tests, same board/
CircuitPython version, cause not yet identified:**
- **2026-09-23: didn't work.** `code.py` set up `mdns.Server` with no
  errors (hostname set, `advertise_service()` called, console printed
  the expected line), but the board never answered mDNS queries from
  other devices - confirmed with both a direct query and a service
  browse from a Mac, against a network that resolved other real mDNS
  devices (AirPlay/HomeKit/printers) fine, so the network itself wasn't
  the obvious culprit at the time.
- **2026-10-02: worked.** Typed `ntk-device-2.local` directly into
  NTK's Device field and it resolved and connected successfully, no
  code changes to the mDNS setup itself between the two tests.
- Likely explanation, not confirmed: the WiFi network/router was
  different between the two tests (this session separately hit a
  subnet mismatch after a network change), and multicast/mDNS handling
  varies by router even when it resolves other mDNS devices fine -
  but this hasn't actually been isolated by testing the same board on
  both networks back to back.

## Hang recovery in detail

`code.py` starts with three layers of protection against "the board is
running, looks dead, and neither Ctrl-C nor Thonny's Stop button gets a
REPL" (which happens when the hang is inside a C-level call - WiFi, I2C,
a wedged socket - where the CircuitPython VM never runs to see an
interrupt):

1. **Escape hatch.** In the first few seconds of every boot - checked
   *before* any WiFi/I2C call - **any keystroke on the serial console
   drops straight to the REPL**. Window is ~6 s when a console is already
   attached, ~3 s otherwise. So after a reset: mash a key (Enter, Ctrl-C,
   anything) and you're in.
2. **Hardware watchdog.** Armed in `RESET` mode (~20 s). If the main loop
   stops petting it - a real hang - the chip **hard-resets** itself.
   `RESET` is the only mode that escapes a stuck C call. The board then
   reboots, and the escape hatch above gives you your window.
3. **Reset-loop guard.** If the last **3 resets in a row** were all the
   watchdog firing, something is persistently wedged - `code.py` prints a
   message and **stops at the REPL instead of booting the server again**.
   A healthy run (server up ~30 s) clears the counter. Stored in
   `microcontroller.nvm`, so it survives the resets.

So the normal recovery from a genuine hang is now: *wait ~20 s for the
watchdog to reset the board → press a key during the boot window → REPL*.
No unplugging required.

**If the board seems stuck on boot while starting SoftAP**: unlike
`wifi.radio.connect()` (station mode), which takes a `timeout` so
Ctrl-C gets a window to land between retries, `wifi.radio.start_ap()`
has no such option - there's no way to bound or interrupt that specific
call from Python if it hangs. The general escape hatch above (a
keystroke in the first few seconds of boot) is the only window to catch
before it starts; the watchdog isn't armed yet at that point either
(see `code.py`'s own comment for why SoftAP has to start before
anything else, including the watchdog setup, is even imported), so a
genuine hang inside `start_ap()` itself needs **Thonny's Stop button**
to force an interrupt.

**If the board seems stuck on boot before it even gets that far (neither
Ctrl-C nor Thonny's Stop button work)**: `pins.py` probes each
configured Grove I2C sensor at import time (`board.I2C()` calls), which
can hang at the hardware driver level - not just raise an error - if
that bus currently has no pull-ups, a sensor disconnected mid-
transaction, or similar. A hang at that level blocks before
CircuitPython's VM ever checks for an interrupt, which is what can make
even Thonny's Stop button ineffective. There's no "press Ctrl-C now"
countdown before this specific import (one was tried and removed - see
the next note below for why it didn't actually help the failure mode
that mattered). The **watchdog** now covers it: the board resets within
~20 s and the boot-window keystroke gets you a REPL. If it keeps
happening, **disconnect the Grove sensor(s)** and check wiring/pull-ups
before reattaching.

**If you unplugged the board while Thonny was already connected, and
now can't get a REPL back no matter what you press**: this is a known
Thonny quirk reconnecting to a board that's already mid-boot (Thonny's
own auto-reconnect can race the board's boot in a way that leaves Ctrl-C
not actually reaching it, even though the SoftAP countdown above still
prints normally) - it isn't something this firmware can control from
its side. Reliable recovery: **switch Thonny's interpreter away from the board's
serial port, unplug the board, replug it and wait about 10 seconds
without touching Thonny, then switch Thonny's interpreter back to that
port** - the REPL comes back cleanly once Thonny only attaches after the
board has already finished booting on its own, instead of racing it.

## Standalone interpreter

**Status: built and hardware-verified (2026-09-17), still v1** - see `plans/standalone-patch-export.md` in the main NTK repo for the full design and open items.

Normally every bit of patch logic runs on the host (NTK itself) - this firmware is just a dumb Firmata relay, and closing NTK or disconnecting the board from it stops everything. `standalone_interpreter.mpy`, if present on the device, changes that: it loads a saved patch and evaluates it directly on the board, driving real GPIO with no host connected at all.

Setup:

1. In NTK, build your patch and click **Export** (in the Settings drawer) - it downloads `standalone_patch.json` directly, ready to drop onto the board's drive with no rename needed. Export itself doesn't check widget compatibility (it's also just the general "save a copy of this patch" action) - Push to Device does check, and tells you exactly which widget is unsupported if any are, before sending.
2. Copy the downloaded `standalone_patch.json`, plus this folder's `standalone_interpreter.mpy` (and `withrottle.mpy`, for a patch with DCC Throttle / DCC Function widgets; `scene_script.mpy`, for one with a Scene), onto the board via Thonny alongside everything from the Setup section above. **Must be the compiled `.mpy`, never the `.py` source** (`../common/standalone_interpreter.py` is the source; see [Compiled firmware](#compiled-firmware)) - running it as raw source fragments the heap enough to degrade WiFi reliability, and CircuitPython's import resolution between a same-named `.py`/`.mpy` pair in one directory isn't something to rely on, so never let both exist on the board at once.
3. Reboot the board. The serial console prints `Standalone patch loaded and compatible: standalone_patch.json`, and the board starts running the patch on its own - watch for `Standalone interpreter running (no client connected)`. If the patch used an unsupported widget, it instead prints exactly which one and the interpreter doesn't start.

Supported widgets: AnalogIn, AnalogOut, DigitalIn, DigitalOut, Servo, GroveIn, Display, and all the pure logic/generator widgets (IfThen, Boolean, Gate, Mix, Splitter, Process, Count, Concat, Pulse, Sequence, Tween, Data) - the same widgets a `.ntk` patch already saves, no special "standalone" version needed. Not supported: Gesture (an open on-device performance question, not yet resolved) and anything that needs a browser (camera/AI widgets, Text/Image/Button, etc.).

While the interpreter is running (no client connected), the serial console takes two single-key commands, no Enter needed - handy for verifying a patch without ever connecting NTK: `t` reprints the patch's topology (e.g. `A0 -> AnalogIn -> Splitter -> Mix -> Servo -> D5`), and `v` prints every live inlet/outlet value along those same chains (e.g. `A0 -> AnalogIn(out=847) -> Splitter(out4=64) -> Mix(out1=61) -> Servo(out=61.0) -> D5(61.0)`).

**Reconnecting NTK to the board hands control back to NTK, not just "watches."** The moment a client connects, the interpreter stops and releases every pin it was driving, exactly like it would for a live (non-standalone) connection - there's no way to peek at the interpreter running without taking over from it. This is deliberate (it's what keeps the interpreter and a connected NTK from ever fighting over the same pin), not a bug. Disconnecting hands control back to the interpreter again automatically.

Nothing here changes if you never copy `standalone_interpreter.py` or `standalone_patch.json` onto the board - the firmware behaves exactly as it always has.

## Grove sensor details

Supported so far:

- **3-Axis Digital Accelerometer (LIS3DHTR)** - X/Y/Z acceleration in
  m/s^2, scaled by the widget to NTK's usual 0-1023 range (default
  scaling assumes normal handling/tilting, roughly 1g of swing per
  axis, not the sensor's full +/-2g range - adjust in the widget's
  "more" panel if you need to capture harder shake/impact forces).
- **Time of Flight Distance Sensor (VL53L0X)** - single distance
  reading in mm. Hardware-verified; `pins.py` applies a fixed -50mm
  calibration offset to this module's raw readings (measured
  empirically - see its `_VL53L0X_OFFSET_MM` comment), so a different
  physical module/housing may need that constant re-measured. Readings
  well under ~50mm are inherently unreliable on this sensor regardless
  of the offset - a near-field optical crosstalk limitation of the
  VL53L0X itself, not something firmware can calibrate away. With
  nothing in range at all, the sensor reports a large "no target"
  sentinel value rather than 0 or an error - clamped in `pins.py` to
  the sensor's rated ~1200mm max (`_VL53L0X_MAX_RANGE_MM`) so it reads
  the same as "an object right at the edge of range" instead of
  spiking the widget's scaled output several times past NTK's normal
  0-1023 convention.
- **Temperature & Humidity Sensor (DHT11)** - single-wire digital, not
  I2C, so it can't be auto-detected on the shared bus like the sensors
  above - wire it to any free digital Grove socket (avoid D0-D2, which
  NTK claims automatically as analog inputs) and enter that pin (e.g.
  `D7`) in the widget's "more" panel pin field once DHT11 is selected
  from the dropdown.
- **Digital Light Sensor (TSL2561)** - single lux reading, real-world
  units (1:1 passthrough, same as DHT11 above, not NTK's usual 0-1023
  convention). Hardware-verified. The underlying driver returns no
  reading at all (reported here as 0) both when it's genuinely dark AND
  when the sensor is saturated by too much light for its current
  settings - those read identically for now; a bright-light test reading
  0 would mean it's hitting the saturation case, not real darkness.
- **Ultrasonic Ranger** - single distance reading in mm, roughly 2cm-350cm
  range. Single-wire digital like DHT11 above (one pin does both trigger
  and echo) - wire it to any free digital Grove socket (avoid D0-D2) and
  enter that pin in the widget's "more" panel pin field. Hardware-
  verified. No CircuitPython driver exists for this specific 1-pin
  module, so `pins.py` bit-bangs the trigger/echo timing directly, with a
  slower ~300ms update interval than most sensors here since this module
  needs more settle time between pings than its own datasheet suggests;
  with nothing in range, it reads as maximum distance rather than 0 or an
  error, same convention as the Time of Flight sensor above.

An accelerometer can *also* still be read the older way - as three
ordinary-looking analog pins, **A3**, **A4**, and **A5** (unused by any
real pin on this board) - so an AnalogIn widget pointed at any of those
reads live acceleration exactly like it would a potentiometer (0 =
-2g, middle of the dial = flat/at rest, 1023 = +2g). Both paths read
the same physical sensor and can be used at once; the GroveIn widget
is the newer, more general path and is what future sensors will use
exclusively.
