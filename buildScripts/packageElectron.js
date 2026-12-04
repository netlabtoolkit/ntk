#!/usr/bin/env node
'use strict';

// Packages the Electron app and, on macOS, signs + notarizes it with
// Apple Developer ID so the built .app runs without a Gatekeeper warning.
//
// One-time setup on a machine that will run this script:
//  1. Install the "Developer ID Application" certificate (and its private
//     key) for the team below into the login keychain.
//  2. Generate an app-specific password at https://appleid.apple.com
//     ("Sign-In and Security" > "App-Specific Passwords"), then store
//     notarization credentials once (never committed to the repo):
//       xcrun notarytool store-credentials NTK-notarize \
//         --apple-id "<your Apple ID email>" \
//         --team-id 2E2K9GSX37 \
//         --password "<the app-specific password>"
//
// Signing is skipped automatically if the identity below isn't found in
// the keychain (e.g. a machine that only needs an unsigned dev build), or
// forced off with --no-sign. Notarization is skipped with --no-notarize,
// or automatically if the keychain profile above hasn't been set up.

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { packager } = require('@electron/packager');
const pkg = require('../package.json');

const TEAM_ID = '2E2K9GSX37'; // used only in the setup message below
const SIGN_IDENTITY = 'Developer ID Application: Commotion New Media, Inc (2E2K9GSX37)';
const NOTARIZE_KEYCHAIN_PROFILE = 'NTK-notarize';
const ENTITLEMENTS = path.join(__dirname, 'entitlements.mac.plist');

// Bundled into every release zip alongside NTK.app, so someone who only
// downloaded the app still has everything needed to set up a board: the
// zip's CircuitPython/ folder holds one subfolder per supported board
// (BOARD_FIRMWARE below). See firmware/xiao-esp32-circuitpython-firmata/
// README.md for the full dev-facing version of the XIAO readme.
const FIRMWARE_SRC_DIR = path.join(__dirname, '..', 'firmware', 'xiao-esp32-circuitpython-firmata');
const PICO2W_FIRMWARE_SRC_DIR = path.join(__dirname, '..', 'firmware', 'pico2w-circuitpython-firmata');
// firmware/common/ holds everything verbatim-identical across every
// firmware tree (confirmed via diff 2026-10-02, when it was split out of
// what had been two hand-synced copies) - only the genuinely board-
// specific files (code.py, ntk_firmata_main.py, pins.py, oled_display.py,
// and the compiled standalone_interpreter.mpy / withrottle.mpy) still live under
// FIRMWARE_SRC_DIR above.
const COMMON_FIRMWARE_SRC_DIR = path.join(__dirname, '..', 'firmware', 'common');
// standalone_interpreter.mpy, not the .py source (that source lives in
// firmware/common/, but only ever gets bundled compiled) - importing it
// as raw source on-device fragments the heap enough to degrade WiFi
// reliability (see circuitpython_firmata_firmware notes / CLAUDE.md's
// mpy-cross rule). Never bundle both - CircuitPython's import
// resolution between a same-named .py and .mpy in one directory isn't
// something to rely on; ship only the one that's actually safe.
// pins.py auto-detects which XIAO board this actually is at boot and
// imports whichever of pins_s3.py/pins_c6.py matches (see pins.py's
// own docstring) - all three are bundled unchanged; nothing here picks
// one on the dev machine's behalf.
const FIRMWARE_FILES = ['code.py', 'ntk_firmata_main.py', 'oled_display.py', 'pins.py', 'pins_s3.py', 'pins_c6.py'];
const PICO2W_FIRMWARE_FILES = ['code.py', 'ntk_firmata_main.py', 'oled_display.py', 'pins.py'];
// Compiled from firmware/common/ and the same for every board, so every
// board's bundle takes them from the XIAO folder - one source, so the
// boards can't drift apart (the Pico's copy had fallen two changes
// behind by 2026-11-29).
const COMPILED_FIRMWARE_FILES = ['standalone_interpreter.mpy', 'withrottle.mpy', 'scene_script.mpy'];
const COMMON_FIRMWARE_FILES = ['boot.py', 'firmata_server.py', 'neopixel_output.py', 'settings-example.toml'];
// Run-once utility scripts from firmware/test that a user of the
// download needs, not just a developer with the repo - copied in beside
// the firmware files. They are NOT part of the firmware: nothing imports
// them and they only do anything when run by hand from the REPL/Thonny
// (see the readme's "Clock" entry). test_rtc.py is the only way to set
// the expansion board's clock chip, which GroveIn's Clock sensor reads.
const FIRMWARE_UTILITY_SRC_DIR = path.join(__dirname, '..', 'firmware', 'test');
const FIRMWARE_UTILITY_FILES = ['test_rtc.py'];
const CIRCUITPYTHON_README = `# CircuitPython firmware for the Seeed XIAO ESP32-S3 and ESP32-C6

Turns a Seeed XIAO ESP32-S3 or ESP32-C6 into an NTK "Network" device over
WiFi - no Arduino IDE, no C++, just these files on the board. The same
files work on both boards: \`pins.py\` detects which one it's running on.

## Install

### The easy way: the board loader (XIAO ESP32-S3)

\`load_board.py\`, in the \`CircuitPython\` folder one level up, does the
whole install: it identifies the board, installs CircuitPython if it's
missing or out of date, copies these files, sets up WiFi and the board's
network name, checks every file, and ejects the drive. It needs only the
Python that comes with macOS.

1. Open Terminal and go to the \`CircuitPython\` folder of this download,
   e.g. \`cd ~/Downloads/NTK-darwin-arm64/CircuitPython\`.
2. Run:

   \`\`\`
   python3 load_board.py --circuitpython
   \`\`\`

3. Plug in the XIAO. If it already runs CircuitPython 10.3.1 it shows up
   as a \`CIRCUITPY\` drive and is loaded straight away. If not, **double-tap
   its reset button**: a BOOT drive appears and the loader installs
   CircuitPython 10.3.1 first, then the firmware. Changing a board's
   CircuitPython version this way keeps the files already on it,
   including \`settings.toml\`.
4. If the board has no WiFi set up yet, the loader asks for your WiFi
   network name and password (typed hidden) and writes \`settings.toml\`.
   An existing \`settings.toml\` is never overwritten.
5. Press reset. The board prints \`Firmware build: ...\` and joins your
   WiFi (see below).

**Several boards** (a class or workshop): give each its own network name,
so they don't all answer to \`ntk-01.local\`, and load them one after
another:

\`\`\`
python3 load_board.py --watch --circuitpython --hostname-base ntk --log boards.csv
\`\`\`

Plug each board in when the last one is ejected. They are named
\`ntk-01\`, \`ntk-02\` and so on - the loader prints **LABEL THIS BOARD:
ntk-01** for each - and the WiFi details are asked for once.

**If double-tapping reset brings up no BOOT drive,** the board has never
had the TinyUF2 bootloader. Install it once (this erases the board; needs
esptool: \`pip3 install esptool\`):

\`\`\`
python3 load_board.py --install-tinyuf2
\`\`\`

### The easy way: XIAO ESP32-C6 (no drive)

The C6 has no \`CIRCUITPY\` drive - its USB is a serial port - so the
loader works over that instead, and finds the C6 by itself: the same
command as for the S3. It needs two extra Python packages, once:
\`pip3 install esptool\` (which brings pyserial too). Use a USB cable
that carries data (a charge-only cable shows nothing at all), close
Thonny or any serial console, then:

\`\`\`
python3 load_board.py --circuitpython
\`\`\`

It stops the firmware, copies the files over the serial connection the
way Thonny does, checking each one, writes \`settings.toml\`, restarts
the board and shows what it prints as it joins WiFi. If a copy is
interrupted, run the same command again: files already on the board are
checked and skipped.

**A new C6** (no CircuitPython yet): the loader shows how to start it in
download mode first - unplug it, **hold its BOOT button** (a very small
button labeled **B**, next to the USB-C connector), and keep holding it
while you plug the cable in. It then installs CircuitPython 10.3.1 with
esptool - a new board is **erased** first, and it asks - and asks you to
unplug and replug once more **without** holding B. **A C6 already
running CircuitPython** keeps its files and \`settings.toml\` when its
CircuitPython version is changed (\`--erase\` starts clean instead).
Several C6 boards: \`python3 load_board.py --serial --watch --circuitpython
--hostname-base ntk --log boards.csv\`.

\`python3 load_board.py --help\` lists everything else, e.g. \`--dry-run\`
to see what it would do, \`--replace-wifi\` to change the WiFi on a board
that has it.

### By hand: XIAO ESP32-S3

1. Install CircuitPython 10 (or 11) if it isn't already
   (https://circuitpython.org/board/seeed_xiao_esp32s3/ - the build is
   named "seeed_xiao_esp32_s3_sense" and is right for the plain S3 too).
2. The board shows up as a \`CIRCUITPY\` drive. Copy **everything** in
   this folder onto it except this readme, replacing what's there -
   including the \`lib\` folder and the \`.mpy\` files. Delete any
   \`standalone_interpreter.py\`, \`scene_script.py\` or \`withrottle.py\`
   on the board: a \`.py\` with the same name as an \`.mpy\` is used
   instead of it.
3. If the board has no \`settings.toml\`, copy \`settings-example.toml\`
   to \`settings.toml\` on the board and fill in your WiFi network name
   and password. Keep an existing \`settings.toml\`.
4. Check each copied file's size matches, then press reset.

### By hand: XIAO ESP32-C6

Without the loader: install CircuitPython
(https://circuitpython.org/board/seeed_xiao_esp32c6/), then use [Thonny](https://thonny.org/) (Tools > Options > Interpreter >
CircuitPython, pick the board's serial port) to copy the same files as
for the S3 onto the board, and create \`settings.toml\` the same way.

### Connecting from NTK

The board's serial console (e.g. \`screen /dev/tty.usbmodem* 115200\` on
macOS) shows:

\`\`\`
Firmware build: ...
Connected. IP address: 192.168.1.42 (also reachable at ntk-01.local port 3030)
Firmata server listening on port 3030
\`\`\`

In NTK, open the **Add Widgets** panel and set its **Device** picker to
**Network**, with \`ntk-01.local\` (or the board's own name, or its IP
address) and port \`3030\`. Every hardware widget you add from then on
uses this board. Widgets already on the canvas keep their own Device
settings: **Set widgets to this ip**, under the port, moves them all to
this board (or change one in its "more" panel).

## Network name (mDNS)

The board advertises itself as \`ntk-01.local\` by default, so NTK
finds it by name and keeps finding it if the router gives it a different
IP address. With more than one board on the same network, give each its
own name with \`NTK_MDNS_HOSTNAME\` in \`settings.toml\` (the loader's
\`--hostname\` / \`--hostname-base\` set it), e.g. \`NTK_MDNS_HOSTNAME = "ntk-01"\`
for \`ntk-01.local\`, and type that name into NTK. Set it to \`"none"\` to
turn the name off. Station mode only (SoftAP has a fixed IP,
\`192.168.4.1\`, below). The name needs Bonjour/mDNS on the computer -
built into macOS; Windows may need Bonjour Print Services installed.
If the name doesn't resolve on your network, use the IP address the
board prints.

## Status LED

The board's on-board user LED (\`board.LED\`, the small yellow one by the
USB connector) reports state without needing the serial console:

- **one fast 4-blink burst** - just powered up, \`code.py\` is running
- **slow steady blink** - bringing up WiFi (joining, or starting SoftAP)
- **quick double-pulse every ~2s** - listening, no client connected yet
- **solid on** - an NTK client is connected

Stuck on the slow steady blink = can't reach WiFi; check
\`settings.toml\` and the serial console.

## SoftAP mode (no router needed)

Add \`NTK_WIFI_MODE = "ap"\` to \`settings.toml\` and the board runs its
own WiFi network instead of joining yours. It's then always at a fixed
**\`192.168.4.1\`, port \`3030\`** - no IP to read off the serial console.

\`\`\`
NTK_WIFI_MODE = "ap"
NTK_AP_SSID = "NTK-Firmata"
NTK_AP_PASSWORD = "netlabtoolkit"   # 8-63 chars; "" for an open network
\`\`\`

Join the \`NTK-Firmata\` network from your computer, then point NTK's
**Device** picker at \`192.168.4.1\` / port \`3030\`. Note: while joined to
the board's network your computer has no normal WiFi/internet, it's one
board at a time, and range is shorter than joining a real router.

If the board seems stuck on boot while starting SoftAP: there's a
brief "press any key now" window printed right at the very start of
boot (this step has no built-in timeout the way joining a normal WiFi
network does), but if it's already past that and hung, only Thonny's
Stop button can force a harder interrupt.

If the board seems stuck even before that (neither Ctrl-C nor Thonny's
Stop button work): pins.py probes each configured Grove I2C sensor at
import time, which can hang at the hardware driver level - before
CircuitPython's VM ever checks for an interrupt - if that bus currently
has no pull-ups or a sensor disconnected mid-transaction. There's no
countdown before this specific import (one was tried and removed - see
the next note below); if this happens, disconnect the Grove sensor(s)
and power-cycle the board, then check wiring/pull-ups before
reattaching.

If you unplugged the board while Thonny was already connected and can't
get a REPL back no matter what you press: this is a known Thonny quirk
reconnecting to a board that's already mid-boot, not something this
firmware controls. Reliable recovery: switch Thonny's interpreter away
from the board's serial port, unplug the board, replug it and wait
about 10 seconds without touching Thonny, then switch Thonny's
interpreter back to that port.

## Optional: Grove sensors (NTK's GroveIn widget)

Wire a supported Grove sensor to the board (I2C pins for most; a
digital pin for the DHT11, see below) and copy this folder's \`lib/\`
subfolder onto the device alongside the other files - no other setup
needed. Pick the sensor from a GroveIn widget's own dropdown in NTK;
I2C sensors are detected at boot and skipped silently if not attached
(or the bus lacks pull-ups).

Supported so far:

- **3-Axis Digital Accelerometer (LIS3DHTR)** - X/Y/Z acceleration in
  m/s^2, scaled to NTK's usual 0-1023 range.
- **Time of Flight Distance Sensor (VL53L0X)** - single distance
  reading in mm, hardware-verified.
- **Temperature & Humidity Sensor (DHT11)** - single-wire digital, not
  I2C - wire it to any free digital Grove socket (avoid D0-D2, which
  NTK claims automatically as analog inputs) and enter that pin (e.g.
  \`D7\`) in the widget's "more" panel pin field.
- **Digital Light Sensor (TSL2561)** - a "more" panel mode dropdown
  picks between Infrared, Full Spectrum, or Visible (lux) readings,
  hardware-verified across all three.
- **Ultrasonic Ranger** - single distance reading in mm (roughly
  2cm-350cm range). Single-wire digital like the DHT11 above (one pin
  handles both trigger and echo) - wire it to any free digital Grove
  socket (avoid D0-D2) and enter that pin in the widget's "more" panel
  pin field. Hardware-verified; updates roughly every 300ms (slower than
  most sensors here - this module needs more settle time between pings
  than its own datasheet suggests).
- **Clock (PCF8563)** - the battery-backed clock chip on the Seeed XIAO
  expansion board (not a Grove module, but on the same I2C bus). Gives
  hour, minute and second. GroveIn only READS it - set it once by
  running \`test_rtc.py\` from this folder on the board (open it in
  Thonny and press Run, or paste it into the REPL). That script takes
  the time from an internet time server over WiFi, so the board needs a
  network with internet access for that one step (not SoftAP mode); the
  time zone is the \`UTC_OFFSET_HOURS\` constant at the top of the
  file, and the chip does not adjust for daylight saving. \`test_rtc.py\`
  does not need to be copied onto the board and is not part of the
  firmware. Hardware-verified on a XIAO ESP32-S3 Sense.

An accelerometer can also still be read the older way, as three
ordinary-looking analog pins, **A3**, **A4**, and **A5**, so an AnalogIn
widget pointed at any of those reads live acceleration exactly like it
would a potentiometer - 0 = -2g, the middle of the dial = flat and at
rest (0g), 1023 = +2g.

## Pin mapping

| Firmata pin | XIAO pin | Analog-capable |
|---|---|---|
| 0-5 | D0-D5 | yes (same physical pins as A0-A5) |
| 6-10 | D6-D10 | no |

If a pin doesn't behave as expected on your specific board unit, see
\`pins_s3.py\`/\`pins_c6.py\` (whichever matches your board - \`pins.py\`
itself just picks between them, it has no pin data of its own) - one
of those is the actual table controlling what each pin claims to
support, and can be edited to match your hardware.

## Troubleshooting

- **NTK never shows "connected"**: check the IP printed on the serial
  console is still current (it can change if your router reassigns a
  lease), and that port 3030 isn't blocked by a firewall between your
  computer and the board.
- **Board prints an error and stops**: reconnect the serial console to
  see the traceback - CircuitPython prints exceptions there, including
  ones from a pin name that doesn't match your specific board (see
  \`pins.py\`).
- **Values look scaled wrong**: this reports analog values as 0-1023 and
  expects PWM writes as 0-255, matching classic Arduino - if something
  upstream assumes ESP32-native ranges (0-4095 ADC, 0-65535 PWM),
  that's the mismatch to look for.
- **An I2C device (accelerometer, distance sensor, etc.) prints "No pull up
  found on SDA or SCL; check your wiring"**: a real electrical issue -
  I2C can't work without pull-up resistors somewhere on the bus, and not
  every Grove module or expander I2C port supplies its own. Fix: two
  resistors (4.7k-10k ohm) from SDA to 3V3 and from SCL to 3V3.
- **An I2C device does nothing, and \`i2c.scan()\` finds no devices at all
  even after adding pull-ups**: double check it's plugged into the
  socket actually labeled I2C (often also labeled with an analog pin,
  e.g. "A5") - the numbered Grove sockets (D5, D7, etc.) look identical
  but most are plain digital pins with no SDA/SCL wired to them, so the
  wrong socket looks exactly like a wiring/pull-up problem.
`;

const PICO2W_README = `# CircuitPython firmware for the Raspberry Pi Pico 2 W

Turns a Raspberry Pi Pico 2 W into an NTK "Network" device over WiFi -
no Arduino IDE, no C++, just these files copied onto the board. Written
for the Pico 2 W on a Seeed Grove Shield for Pi Pico, with an optional
SSD1306 OLED on the shield's I2C socket.

**The original Pico W** (RP2040) is no longer supported, but this
firmware will probably still work on it: it was first written and tested
on a Pico W, and only moved to the Pico 2 W later. Install CircuitPython
for the **Pico W** by hand (https://circuitpython.org/board/raspberry_pi_pico_w/;
its bootloader drive is called \`RPI-RP2\`), then load this folder with
\`python3 load_board.py --board "Pico 2 W"\` (the loader doesn't
recognise a Pico W by itself) or copy the files by hand. Untested since
the move; the Pico 2 W notes below (no reset button, unplug rather than
soft-reload) apply to it too.

## Install

### The easy way: the board loader

\`load_board.py\`, in the \`CircuitPython\` folder one level up, does the
whole install, as for the XIAO (see its readme for more): it installs
CircuitPython, copies these files, sets up WiFi and the board's network
name, and checks every file.

1. In Terminal, go to the \`CircuitPython\` folder of this download and
   run \`python3 load_board.py --circuitpython\`.
2. A new Pico 2 W: **hold BOOTSEL while plugging it in** - an \`RP2350\`
   drive appears, and the loader installs CircuitPython 10.3.1, then the
   firmware. A Pico already running CircuitPython shows up as
   \`CIRCUITPY\` and is loaded straight away (changing its CircuitPython
   version keeps its files and \`settings.toml\`).
3. If the board has no WiFi set up yet, the loader asks for it.
4. **Unplug the Pico and plug it back in** - it has no reset button. Use
   a real restart like this, not a soft reload (Ctrl-D in a serial
   console): a soft reload can leave its WiFi chip stuck, failing every
   connect with "Unknown failure 1" until the next unplug.

### By hand

1. Install CircuitPython for the **Pico 2 W** (a Pico W needs its own
   build - see above; for the Pico 2 W see
   https://circuitpython.org/board/raspberry_pi_pico2_w/): hold BOOTSEL
   while plugging it in, then drag the \`.uf2\` file onto the
   \`RP2350\` drive. The board restarts as a \`CIRCUITPY\` drive.
2. Copy everything in this folder onto \`CIRCUITPY\`, including the
   \`lib/\` folder, replacing any existing \`code.py\`.
3. Rename \`settings-example.toml\` on the board to \`settings.toml\` and
   fill in your WiFi network name and password.
4. Unplug and replug the board. Watch its serial console (e.g.
   \`screen /dev/tty.usbmodem* 115200\` on macOS, or Thonny) for the IP
   address it was given, and port 3030. With an OLED attached, it's
   shown there too.
5. In NTK, open the **Add Widgets** panel and set **Device** at the top
   to **Network**, with that IP address and port \`3030\`.

## SoftAP mode (no router needed)

Add \`NTK_WIFI_MODE = "ap"\` to \`settings.toml\` and the board runs its
own WiFi network instead (\`NTK_AP_SSID\` / \`NTK_AP_PASSWORD\` set its
name and password). It's then always at **\`192.168.4.1\`, port
\`3030\`**. Join that network from your computer and point NTK at it.

## Status LED

The board's LED shows what the firmware is doing:

- **one fast 4-blink burst** - just powered up
- **slow steady blink** - bringing up WiFi
- **quick double-pulse every ~2s** - listening, no client connected yet
- **solid on** - NTK is connected

The LED is also **pin 24**: a DigitalOut on 24 turns it on and off. It
stays the status light until a widget uses it, and goes back to being
the status light when NTK disconnects. It can't be dimmed (it's wired to
the WiFi chip), so an AnalogOut lights it at half and above.

## Pin mapping

NTK's pin numbers are positions in this firmware's pin table, not GP
numbers. GP8/GP9 are kept for the Grove shield's I2C socket.

| NTK pin | Pico pin | Analog in |
|---|---|---|
| 0-7 | GP0-GP7 | no |
| 8-20 | GP10-GP22 | no |
| 21-23 | GP26-GP28 | yes (A0-A2) |
| 24 | the board LED | no (on/off only) |

\`pins.py\` holds the table, and can be edited to match your hardware.

## Known issue: inputs that stick high

Early RP2350 chips have a hardware fault (Raspberry Pi's erratum E9): an
input using the chip's internal pull-down resistor can stay high after
being driven high. NTK's DigitalIn uses the internal pull-down. If a
DigitalIn stays at 1 after you let go of a button, add an external
pull-down resistor (about 8.2k ohm or less) from the pin to GND.

## Troubleshooting

- **NTK never shows "connected"**: check the IP on the serial console is
  still current, and that port 3030 isn't blocked between your computer
  and the board.
- **Board prints an error and stops**: open the serial console to see
  the error - CircuitPython prints it there.
- **Values look scaled wrong**: analog values are reported as 0-1023 and
  PWM writes expected as 0-255, as on a classic Arduino.
`;

// One subfolder of the zip's CircuitPython/ folder per supported board.
const BOARD_FIRMWARE = [
	{ folder: 'XIAO', srcDir: FIRMWARE_SRC_DIR, files: FIRMWARE_FILES, utilities: FIRMWARE_UTILITY_FILES, readme: CIRCUITPYTHON_README },
	{ folder: 'Pico 2 W', srcDir: PICO2W_FIRMWARE_SRC_DIR, files: PICO2W_FIRMWARE_FILES, utilities: [], readme: PICO2W_README },
];
const FIRMWARE_INDEX_README = `# NTK board firmware

One folder per board - open the one for yours and follow its readme.md.

- **XIAO** - Seeed XIAO ESP32-S3 and ESP32-C6
- **Pico 2 W** - Raspberry Pi Pico 2 W

**load_board.py** puts the firmware on a board for you - a XIAO ESP32-S3
or Pico 2 W through its \`CIRCUITPY\` drive, a XIAO ESP32-C6 over its
serial port (found by itself - the same command for every board). It can
install or change CircuitPython too (keeping the board's files), asks for
your WiFi, and can load a stack of boards for a class one after another.
Start with \`python3 load_board.py --circuitpython\` in Terminal from
this folder; each board's readme has the details, and
\`python3 load_board.py --help\` lists everything.
`;

// A version-named marker file (e.g. "NTK-2026.6.1"), not a file whose
// CONTENTS say the version - so `ls` alone on a packaged folder or an
// unzipped release shows which NTK build it is, no `cat`/unzipping
// app.asar needed. Sits next to Electron's own top-level `version`
// file (that one's the embedded Electron runtime's version, e.g.
// "43.4.1" - unrelated to NTK's own, easy to mistake for it at a
// glance) - added 2026-09-22 after exactly that mix-up came up.
function writeVersionMarker(destDir) {
	const markerPath = path.join(destDir, `NTK-${pkg.version}`);
	// Clear any stale marker from a previous version first - an empty
	// glob is fine, this is just tidying, not required for correctness.
	for (const entry of fs.readdirSync(destDir)) {
		if (/^NTK-\d/.test(entry)) fs.rmSync(path.join(destDir, entry));
	}
	fs.writeFileSync(markerPath, '');
}

function bundleCircuitPythonFirmware(destDir) {
	fs.mkdirSync(destDir, { recursive: true });
	for (const board of BOARD_FIRMWARE) {
		bundleBoardFirmware(board, path.join(destDir, board.folder));
	}
	fs.writeFileSync(path.join(destDir, 'readme.md'), FIRMWARE_INDEX_README);
	// The board loader (see the XIAO readme's Install section). Run from
	// here, it finds the board folders next to itself.
	fs.copyFileSync(path.join(__dirname, '..', 'firmware', 'tools', 'load_board.py'), path.join(destDir, 'load_board.py'));
}

function bundleBoardFirmware(board, destDir) {
	fs.mkdirSync(destDir, { recursive: true });
	for (const file of COMMON_FIRMWARE_FILES) {
		fs.copyFileSync(path.join(COMMON_FIRMWARE_SRC_DIR, file), path.join(destDir, file));
	}
	for (const file of board.files) {
		fs.copyFileSync(path.join(board.srcDir, file), path.join(destDir, file));
	}
	for (const file of COMPILED_FIRMWARE_FILES) {
		fs.copyFileSync(path.join(FIRMWARE_SRC_DIR, file), path.join(destDir, file));
	}
	for (const file of board.utilities) {
		fs.copyFileSync(path.join(FIRMWARE_UTILITY_SRC_DIR, file), path.join(destDir, file));
	}
	// code.py's own "Firmware build" stamp (a comment at the top of the
	// file, plus a matching print()) is hand-maintained during manual/dev
	// deploys (see its own comment there) - stamp both with the actual
	// package version here instead, so a packaged release prints
	// something meaningful rather than whatever dev timestamp happened
	// to be last committed. Replaces a separate ntk_version.py file that
	// used to be written here (dropped 2026-10-02 as redundant once this
	// same stamp started covering the packaged-release case too).
	const codePyPath = path.join(destDir, 'code.py');
	const buildStamp = `${pkg.version} (packaged ${new Date().toISOString().slice(0, 10)})`;
	let codePy = fs.readFileSync(codePyPath, 'utf8');
	codePy = codePy.replace(/(# Firmware build: ).+?( - update this)/, `$1${buildStamp}$2`);
	codePy = codePy.replace(/print\("Firmware build:", ".+?"\)/, `print("Firmware build:", ${JSON.stringify(buildStamp)})`);
	fs.writeFileSync(codePyPath, codePy);
	// Third-party CircuitPython driver .mpy files (adafruit_dht,
	// adafruit_lis3dh, and their own dependencies) - a real directory
	// tree, not flat files, so copied wholesale rather than listed
	// individually like FIRMWARE_FILES/COMMON_FIRMWARE_FILES above.
	// firmware/common/lib holds everything shared across every firmware
	// tree; a board can also have its own lib/ on top for a driver only
	// it needs (e.g. the Pico's adafruit_httpserver) - copy common's first,
	// then layer the board's own over it if one exists.
	const commonLibDir = path.join(COMMON_FIRMWARE_SRC_DIR, 'lib');
	if (fs.existsSync(commonLibDir)) {
		fs.cpSync(commonLibDir, path.join(destDir, 'lib'), { recursive: true });
	}
	const boardLibDir = path.join(board.srcDir, 'lib');
	if (fs.existsSync(boardLibDir)) {
		fs.cpSync(boardLibDir, path.join(destDir, 'lib'), { recursive: true });
	}
	fs.writeFileSync(path.join(destDir, 'readme.md'), board.readme);
}

function identityIsAvailable(identity) {
	try {
		const out = execFileSync('security', ['find-identity', '-v', '-p', 'codesigning'], { encoding: 'utf8' });
		return out.includes(identity);
	} catch (err) {
		return false;
	}
}

function notarizeProfileIsAvailable(profile) {
	try {
		execFileSync('xcrun', ['notarytool', 'history', '--keychain-profile', profile], { stdio: 'ignore' });
		return true;
	} catch (err) {
		return false;
	}
}

function getFlagValue(args, name) {
	const eq = args.find((a) => a.startsWith(name + '='));
	if (eq) return eq.slice(name.length + 1);
	const i = args.indexOf(name);
	if (i !== -1 && args[i + 1] && !args[i + 1].startsWith('--')) return args[i + 1];
	return undefined;
}

// afterCopy hook: turn the copied app into a serial-free build. NTK's
// serial (USB Arduino) support pulls in @serialport/bindings, a native
// module that can't be cross-compiled from this machine for Windows /
// Linux - so those targets are always serial-free, and --no-serial can
// also be used for a macOS build. This: (1) removes the real serialport
// packages from the bundle, (2) drops in an inert stub so the lazy
// `require("serialport")` in johnny-five / firmata still resolves (the
// WiFi/Network path never actually uses it), (3) flips the client's
// buildConfig so the UI drops the "Serial" device option and defaults
// new widgets to Network.
function makeSerialFreeAfterCopy() {
	// @electron/packager v20 hook API: one { buildPath, ... } arg, returns
	// a promise (throw to abort). Runs after the app dir is copied,
	// before prune/asar.
	return async ({ buildPath }) => {
		const nodeModules = path.join(buildPath, 'node_modules');
		for (const dir of ['@serialport', 'serialport', 'bindings', 'node-gyp-build', '@mapbox/node-pre-gyp']) {
			fs.rmSync(path.join(nodeModules, dir), { recursive: true, force: true });
		}

		const stubDir = path.join(nodeModules, 'serialport');
		fs.mkdirSync(stubDir, { recursive: true });
		fs.writeFileSync(path.join(stubDir, 'package.json'),
			JSON.stringify({ name: 'serialport', version: '0.0.0-ntk-stub', main: 'index.js' }, null, 2));
		fs.writeFileSync(path.join(stubDir, 'index.js'),
			'"use strict";\n' +
			'// Inert stub for serial-free NTK builds - see buildScripts/packageElectron.js.\n' +
			'const EventEmitter = require("events");\n' +
			'class SerialPort extends EventEmitter {\n' +
			'  constructor() { super(); this.isOpen = false; }\n' +
			'  open(cb) { if (cb) cb(new Error("This NTK build has no serial support")); }\n' +
			'  write() { return false; }\n' +
			'  close(cb) { if (cb) cb(); }\n' +
			'  static list() { return Promise.resolve([]); }\n' +
			'}\n' +
			'module.exports = SerialPort;\n' +
			'module.exports.SerialPort = SerialPort;\n');

		// Flip the client build config that ships in the bundle.
		const clientConfig = path.join(buildPath, 'dist', 'scripts', 'buildConfig.js');
		if (fs.existsSync(clientConfig)) {
			fs.writeFileSync(clientConfig,
				"define([], function() {\n\t'use strict';\n\t// Serial-free build (see buildScripts/packageElectron.js).\n\treturn { serial: false };\n});\n");
		} else {
			console.warn('  (no dist/scripts/buildConfig.js in the bundle - run "npm run build" first)');
		}

		console.log('  serial-free: removed serialport native modules, wrote stub + client buildConfig');
	};
}

async function main() {
	const args = process.argv.slice(2);
	const forceNoSign = args.includes('--no-sign');
	const forceNoNotarize = args.includes('--no-notarize');

	const platform = getFlagValue(args, '--platform') || 'darwin';
	const arch = getFlagValue(args, '--arch') || (platform === 'darwin' ? 'arm64' : 'x64');
	// Non-macOS targets can't get the @serialport/bindings native module
	// built here, so they're always serial-free. --no-serial also works
	// for a macOS build.
	const noSerial = args.includes('--no-serial') || platform !== 'darwin';
	if (noSerial) console.log(`Building serial-free (${platform}/${arch}).`);

	// Signing / notarization is macOS-only. A Windows build needs a
	// separate Authenticode cert (not set up); it ships unsigned for now,
	// which means a SmartScreen "unknown publisher" prompt on first run.
	const canSign = platform === 'darwin' && !forceNoSign && identityIsAvailable(SIGN_IDENTITY);
	if (platform === 'darwin' && !forceNoSign && !canSign) {
		console.warn(`Signing identity not found in keychain ("${SIGN_IDENTITY}") - building unsigned.`);
	}

	const canNotarize = canSign && !forceNoNotarize && notarizeProfileIsAvailable(NOTARIZE_KEYCHAIN_PROFILE);
	if (canSign && !forceNoNotarize && !canNotarize) {
		console.warn(`Notarization keychain profile "${NOTARIZE_KEYCHAIN_PROFILE}" not found - skipping notarization. Run "xcrun notarytool store-credentials ${NOTARIZE_KEYCHAIN_PROFILE} --team-id ${TEAM_ID} ..." to enable it (see comments at the top of this file).`);
	}

	// electron lives in the root devDependencies, not server/'s - electron-packager
	// can't auto-detect it from the ./server source dir, so read it explicitly.
	const electronVersion = pkg.devDependencies.electron.replace(/^[^0-9]*/, '');

	// SpeechIn's Apple Speech helper - macOS only, no-op elsewhere.
	if (platform === 'darwin') {
		execFileSync(path.join(__dirname, 'buildSpeechHelper.sh'), [], { stdio: 'inherit' });
	}

	const appPaths = await packager({
		dir: './server',
		name: 'NTK',
		platform,
		arch,
		electronVersion,
		overwrite: true,
		out: 'packaged',
		icon: path.join('server', 'icons', platform === 'win32' ? 'icon.ico' : 'icon.icns'),
		appVersion: pkg.version,
		appCopyright: `Commotion New Media, Inc`,
		// Satisfies @electron/packager's "author required for win32" check
		// (server/package.json has no author field) and sets the .exe's
		// company metadata. Ignored on other platforms.
		win32metadata: { CompanyName: 'Commotion New Media, Inc', FileDescription: 'NTK (NETLab Toolkit)' },
		// macOS TCC needs these to prompt for mic / speech-recognition
		// access for the SpeechIn widget's helper. The helper also carries
		// them in its own embedded Info.plist (belt and suspenders - TCC
		// attribution for a spawned child isn't fully predictable).
		extendInfo: platform === 'darwin' ? {
			NSMicrophoneUsageDescription: "NTK uses the microphone for the SpeechIn widget's speech-to-text.",
			NSSpeechRecognitionUsageDescription: "NTK uses on-device speech recognition for the SpeechIn widget's speech-to-text.",
		} : undefined,
		// The speech helper is a real executable - it can't run from inside
		// app.asar, so keep it (and .node native modules, which packager
		// unpacks by default) out of the archive. electronApp.js resolves
		// the path with an app.asar -> app.asar.unpacked swap.
		asar: { unpack: '{**/*.node,**/speechHelper/speechhelper,**/speechHelper/ttshelper}' },
		afterCopy: noSerial ? [makeSerialFreeAfterCopy()] : [],
		// Top-level osxSign.entitlements/hardenedRuntime are silently ignored by
		// @electron/osx-sign (its per-file codesign pass only reads whatever
		// osxSign.optionsForFile() returns) - so entitlements must be applied
		// through that callback, not as plain osxSign properties.
		osxSign: canSign ? {
			identity: SIGN_IDENTITY,
			optionsForFile: () => ({
				entitlements: ENTITLEMENTS,
				hardenedRuntime: true,
			}),
		} : undefined,
		// Only keychainProfile (nothing else) - @electron/notarize treats the
		// presence of any password-credential field (even alongside
		// keychainProfile) as "use password credentials" and throws.
		osxNotarize: canNotarize ? {
			keychainProfile: NOTARIZE_KEYCHAIN_PROFILE,
		} : undefined,

		// Other platforms/archs, left here for reference (not currently built):
		// --platform=all --arch=arm64
		// --platform=linux --arch=arm64 --icon=server/icons/icon.icns
		// --platform=win32 --arch=x64 --icon=server/icons/icon.ico
	});

	for (const outDir of appPaths) {
		console.log('Packaged:', outDir);
		writeVersionMarker(outDir);

		// Leave a copy directly alongside the unpacked app - convenient
		// for testing straight from outDir without unzipping anything.
		const persistentFirmwareDir = path.join(outDir, 'CircuitPython');
		fs.rmSync(persistentFirmwareDir, { recursive: true, force: true });
		bundleCircuitPythonFirmware(persistentFirmwareDir);
		console.log('Bundled CircuitPython firmware:', persistentFirmwareDir);

		if (platform !== 'darwin') {
			// Non-macOS: the whole outDir is the app (NTK.exe + files).
			// Always produce a zip - it's the distributable. No signing.
			const zipPath = `${outDir}.zip`;
			fs.rmSync(zipPath, { force: true });
			execFileSync('ditto', ['-c', '-k', '--keepParent', outDir, zipPath]);
			console.log('Zipped:', zipPath);
			continue;
		}

		const appPath = path.join(outDir, 'NTK.app');

		if (!canNotarize) {
			// The zip only exists for distributing a signed + notarized
			// macOS release - package:dev always signs too (the identity
			// is present in this machine's keychain regardless), so
			// gating on canSign alone wouldn't actually skip anything for
			// a dev build. canNotarize is what actually distinguishes a
			// real release (npm run package) from an iterative dev build
			// (npm run package:dev, which passes --no-notarize).
			console.log('Not notarized - skipping zip (only needed for a signed + notarized release).');
			continue;
		}

		// ditto's archive mode only accepts a single source path ("Can't
		// archive multiple sources"), so NTK.app and the CircuitPython
		// firmware folder are staged together under one directory first,
		// then that whole directory is zipped - rather than zipping
		// outDir itself, which would also pull in electron-packager's own
		// LICENSE/LICENSES.chromium.html/version files that were never
		// part of this zip before.
		const stageDir = path.join(path.dirname(outDir), 'NTK');
		fs.rmSync(stageDir, { recursive: true, force: true });
		fs.mkdirSync(stageDir);
		// -c (macOS-only): clonefile() on APFS, so this is an instant,
		// space-efficient reflink rather than a real duplicate copy of the
		// whole app bundle (falls back to a normal copy if that's
		// unavailable, e.g. a non-APFS destination).
		execFileSync('cp', ['-R', '-c', appPath, stageDir]);
		bundleCircuitPythonFirmware(path.join(stageDir, 'CircuitPython'));
		// This one - not the outDir one above - is what actually ends up
		// in the distributed zip (see the comment above stageDir).
		writeVersionMarker(stageDir);

		// Zip with ditto (not Finder/Archive Utility) so the app's
		// signature's extended attributes and resource forks survive for
		// distribution.
		const zipPath = `${outDir}.zip`;
		execFileSync('ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', stageDir, zipPath]);
		fs.rmSync(stageDir, { recursive: true, force: true });
		console.log('Zipped:', zipPath);
	}

	if (platform !== 'darwin') {
		console.log(`Unsigned ${platform}/${arch} build (serial-free).`);
	} else if (canSign) {
		console.log(canNotarize ? 'Signed and notarized.' : 'Signed (not notarized).');
	} else {
		console.log('Unsigned build.');
	}
}

main().catch((err) => {
	console.error(err);
	process.exit(1);
});
