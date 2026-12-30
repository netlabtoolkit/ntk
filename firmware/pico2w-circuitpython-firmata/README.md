# CircuitPython firmware for the Raspberry Pi Pico 2 W

Turns a Raspberry Pi Pico 2 W into an NTK "Network" device over WiFi -
no Arduino IDE, no C++, just these files copied onto the board. Written
for the Pico 2 W on a Seeed Grove Shield for Pi Pico, with an optional
SSD1306 OLED on either of the shield's I2C sockets (I2C0 or I2C1).

**The original Pico W** (RP2040) is no longer supported, but this
firmware will probably still work on it: it was first written and tested
on a Pico W, and only moved to the Pico 2 W later. Install CircuitPython
for the **Pico W** by hand (https://circuitpython.org/board/raspberry_pi_pico_w/;
its bootloader drive is called `RPI-RP2`), then load this folder with
`python3 load_board.py --board "Pico 2 W"` (the loader doesn't
recognise a Pico W by itself) or copy the files by hand. Untested since
the move; the Pico 2 W notes below (no reset button, unplug rather than
soft-reload) apply to it too.

## Install

### The easy way: the board loader

`load_board.py`, in the `CircuitPython` folder one level up, does the
whole install, as for the XIAO (see its readme for more): it installs
CircuitPython, copies these files, sets up WiFi and the board's network
name, and checks every file.

1. In Terminal, go to the `CircuitPython` folder of this download and
   run `python3 load_board.py --circuitpython`.
2. A new Pico 2 W: **hold BOOTSEL while plugging it in** - an `RP2350`
   drive appears, and the loader installs CircuitPython 11.0.1, then the
   firmware. A Pico already running CircuitPython shows up as
   `CIRCUITPY` and is loaded straight away (changing its CircuitPython
   version keeps its files and `settings.toml`).
3. If the board has no WiFi set up yet, the loader asks for it.
4. **Unplug the Pico and plug it back in** - it has no reset button. Use
   a real restart like this, not a soft reload (Ctrl-D in a serial
   console): a soft reload can leave its WiFi chip stuck, failing every
   connect with "Unknown failure 1" until the next unplug.

### By hand

The firmware files are in the NTK download's `CircuitPython/Pico 2 W` folder (in the GitHub repo they're split between this folder and `../common`, so use the download).

1. Install CircuitPython for the **Pico 2 W** from https://circuitpython.org/board/raspberry_pi_pico2_w/ (a Pico W needs its own build, see above): hold **BOOTSEL** while plugging it in, then drag the `.uf2` file onto the `RP2350` drive. The board restarts as a `CIRCUITPY` drive.
2. **WiFi first.** Every file copied onto CIRCUITPY makes the board restart, so put the settings on before the firmware: copy `settings-example.toml` onto CIRCUITPY, rename it `settings.toml`, and fill in `NTK_WIFI_SSID` and `NTK_WIFI_PASSWORD` (the `NTK_` names, not CircuitPython's usual `CIRCUITPY_WIFI_` ones). The network must be 2.4 GHz.
3. Copy **everything else** in the folder onto CIRCUITPY, including the `lib` folder, except `readme.md` and `code.py`. Then copy **`code.py` last** and choose Replace.
4. Wait a few seconds, **eject** CIRCUITPY, then unplug and replug the board. Unplugging during a write can wipe files.
5. To see its IP address and any errors, quit Thonny if it's open, run `ls /dev/cu.usb*` in Terminal, then `screen /dev/cu.usbmodem101 115200` with the full name it printed. With an OLED attached, the address is shown there too. It also answers to `ntk-01.local` (set `NTK_MDNS_HOSTNAME` in `settings.toml` for another name).
6. In NTK, open the **Add Widgets** panel and set **Device** at the top to **Network**, with that name or IP address and port `3030`. **Set widgets to this ip** moves widgets already on the canvas to it.

## Update the firmware

When NTK says a board has older firmware, or a release's notes say the board firmware changed, update the **whole** firmware, never single files:

- **Easiest:** run the [board loader](#the-easy-way-the-board-loader) again - it copies everything and keeps your WiFi settings.
- **By hand:** copy everything in the `CircuitPython/Pico 2 W` folder onto the board, including the `lib` folder, with **`code.py` last** - the same as a first setup, minus CircuitPython and `settings.toml`. The folder has `settings-example.toml`, not `settings.toml`, so your WiFi name and password are kept.
- Delete every `.py` on the board that has the same name as an `.mpy` in the folder (`firmata_server.py` and so on): a `.py` is used instead of the `.mpy` beside it.
- Wait a few seconds, eject CIRCUITPY, then unplug and replug the board (a Pico needs a real restart).

Why the whole folder: the board tells NTK its firmware version from the stamp in `code.py`, so a board with some files new and some old reports the wrong version - and a file missing from a partial copy stops the board with an `ImportError`.

## Clock

GroveIn's **Clock** reading works on the Pico too: it reads the board's own clock, which NTK sets whenever it connects. With internet on its WiFi network, the board also checks the time with an internet time server when it starts and every 2 hours, using the time zone NTK last told it (or `NTK_UTC_OFFSET` in settings.toml, for a board that never meets NTK). The Pico has no clock chip, so after a power cut with no NTK and no internet the clock reads 0, 0, 0 until one of them sets it. No other GroveIn sensors yet on the Pico.

## SoftAP mode (no router needed)

Add `NTK_WIFI_MODE = "ap"` to `settings.toml` and the board runs its
own WiFi network instead (`NTK_AP_SSID` / `NTK_AP_PASSWORD` set its
name and password). It's then always at **`192.168.4.1`, port
`3030`**. Join that network from your computer and point NTK at it.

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
numbers. GP8/GP9 are kept for the Grove shield's I2C0 socket. An OLED
in the I2C1 socket also takes GP6/GP7 (NTK pins 6 and 7), so they
can't be used as pins while it's plugged in.

| NTK pin | Pico pin | Analog in |
|---|---|---|
| 0-7 | GP0-GP7 | no |
| 8-20 | GP10-GP22 | no |
| 21-23 | GP26-GP28 | yes (A0-A2) |
| 24 | the board LED | no (on/off only) |

`pins.py` holds the table, and can be edited to match your hardware.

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
