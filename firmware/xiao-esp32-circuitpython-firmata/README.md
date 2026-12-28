# NTK firmware for the Seeed XIAO ESP32-S3 and ESP32-C6

This firmware turns a Seeed XIAO ESP32-S3 or ESP32-C6 into an NTK device that NTK talks to over WiFi. It runs on CircuitPython: no Arduino IDE and no C++. The same files work on both boards, because the firmware detects which one it's running on.

The easiest way to set up a board is the **board loader**, which does every step below for you. This page also has the steps for doing it by hand, and everything you need to know once the board is running.

## Contents

- [What you need](#what-you-need)
- [Get to know the board](#get-to-know-the-board)
- [Easy setup with the board loader](#easy-setup-with-the-board-loader)
- [Setup by hand on a XIAO ESP32-S3](#setup-by-hand-on-a-xiao-esp32-s3)
- [Setup by hand on a XIAO ESP32-C6](#setup-by-hand-on-a-xiao-esp32-c6)
- [Update the firmware](#update-the-firmware)
- [Watch the board start](#watch-the-board-start)
- [Connect from NTK](#connect-from-ntk)
- [Network name](#network-name)
- [SoftAP mode](#softap-mode)
- [Status LED](#status-led)
- [Grove sensors and the OLED](#grove-sensors-and-the-oled)
- [Run a patch on the board alone](#run-a-patch-on-the-board-alone)
- [Pin mapping](#pin-mapping)
- [Limits](#limits)
- [Troubleshooting](#troubleshooting)

## What you need

- A **Seeed XIAO ESP32-S3** (plain or Sense) or **XIAO ESP32-C6**.
- For an S3, its small **WiFi antenna**. Attach it before anything else (see below). Without it, the signal is so weak the board keeps dropping off WiFi (around -88 dBm in testing).
- Optionally, a **Seeed XIAO Expansion Base**, for Grove sockets, a small OLED screen and a reset button that's easy to reach.
- A USB-C cable that **carries data**. Some cables only charge, and then the Mac doesn't see the board at all.
- The **NTK download**. Its `CircuitPython/XIAO` folder holds every firmware file, ready to copy. (In the GitHub repo the files are split between this folder and `../common`, so use the download.)
- A **2.4 GHz WiFi network** and its password. These boards can't join a network that is 5 GHz only. A router that offers 2.4 and 5 GHz under one name is fine. No usable network? See [SoftAP mode](#softap-mode).
- **Chrome or Edge**, only for installing CircuitPython by hand on an S3 (the web installer doesn't work in Safari or Firefox).

## Get to know the board

**The B and R buttons are on the XIAO itself**, not the expansion base. They are two very small buttons, about the size of a grain of rice, one on each side of the USB-C connector. Hold the board with the USB-C port at the top: **R** (reset) is on the left and **B** (boot) is on the right. A fingernail or a pencil tip presses them easily.

| Part | What it does |
| --- | --- |
| **B** (boot) | Held down while the board powers up, it starts the board's download mode, for installing CircuitPython |
| **R** (reset) | Restarts the board. On an S3, a double-tap brings up its `XIAOS3BOOT` drive (only once the TinyUF2 bootloader is installed, see below) |
| Antenna socket | A small round snap-on socket on the S3. Line the antenna's connector up over it and press straight down until it clicks |
| Orange LED | NTK's [status light](#status-led) |
| Red LED | Battery charging. Ignore it when running from USB |
| RESET on the expansion base | The same as R, and easier to reach |
| BAT SWITCH on the expansion base | Only for battery power; leave it when running from USB |

On the expansion base, seat the XIAO with its USB-C port facing outward, toward the edge of the base, matching the outline printed on the base.

## Easy setup with the board loader

`load_board.py`, in the download's `CircuitPython` folder, sets up a board in one command: it installs CircuitPython if needed, copies the firmware in the right order, checks every file, asks for your WiFi, names the board and ejects it. It finds the board by itself, an S3 through its drive and a C6 through its serial port.

1. Open Terminal and go to the `CircuitPython` folder, e.g. `cd ~/Downloads/NTK-darwin-arm64/CircuitPython`.
2. Run `python3 load_board.py --circuitpython`.
3. Plug in the board and follow what it says. An S3 already running CircuitPython 11.0.1 is loaded straight away (on another version, the loader installs 11.0.1 first, keeping the board's files). A new S3: double-tap **R** so its `XIAOS3BOOT` drive appears. A new C6: unplug it, hold **B**, plug it back in, then let go. The loader shows these steps when it needs them.
4. Reset the board (press **R**, or unplug and replug).

A C6 needs two extra Python packages, once: `pip3 install esptool` (this brings pyserial too). An S3 whose double-tap brings up no `XIAOS3BOOT` drive needs the TinyUF2 bootloader, once: `python3 load_board.py --install-tinyuf2` (this erases the board).

**Several boards** for a class or workshop: `python3 load_board.py --watch --circuitpython --hostname-base ntk --log boards.csv`, then plug them in one after another. They are named `ntk-01`, `ntk-02` and so on, and the WiFi details are asked for once.

Changing a board's CircuitPython version keeps the files on it, including `settings.toml`. `python3 load_board.py --help` lists everything else, such as `--dry-run` to see what it would do.

## Setup by hand on a XIAO ESP32-S3

The S3 shows up on the Mac as a drive named **CIRCUITPY**, so everything is done in Finder. Skip step 1 if CIRCUITPY already appears when the board is plugged in.

### 1 Install CircuitPython

1. **Start the board in download mode.** Hold **B** while you plug in the USB cable, then let go. (Already plugged in: hold **B**, tap **R**, let go of **B**.) Nothing visible happens and no drive appears; that's normal. If macOS opens the Keyboard Setup Assistant, close it.
2. In Chrome or Edge, open [circuitpython.org/board/seeed_xiao_esp32s3](https://circuitpython.org/board/seeed_xiao_esp32s3/) and click **Open Installer**.
3. Choose **Full CircuitPython Install**. The installer names the build **XIAO ESP32S3 Sense**: that's correct for the plain S3 too. CircuitPython uses one build for both, and NTK doesn't need the Sense camera. Use version 11.0.1 if it's offered (the version NTK is tested with); any 11.x works.
4. When the browser asks for a serial port, pick **USB JTAG/serial debug unit** (`cu.usbmodem...`) and click Connect. Let it erase the board when it offers.
5. Partway through, the installer asks for the **XIAOS3BOOT** drive: click **Select XIAOS3BOOT Drive**, pick it (it's in Finder's sidebar), and choose **Allow**.
6. **Success is a drive named CIRCUITPY appearing in Finder.** The installer's progress bar can stay at "Flashing... 100%" even though it worked; once you see CIRCUITPY, close the installer.

### 2 Add your WiFi details first

**Every file copied onto CIRCUITPY makes the board restart and run its code again.** So put the WiFi settings on first; then every restart during the copy already has them.

1. Copy `settings-example.toml` from the download's `CircuitPython/XIAO` folder onto CIRCUITPY, and rename the copy to **`settings.toml`**.
2. Open it in a plain-text editor (TextEdit in plain-text mode, or VS Code) and fill in your network:

   ```
   NTK_WIFI_SSID = "YourNetworkName"
   NTK_WIFI_PASSWORD = "YourPassword"
   ```

3. Save, and wait a few seconds for the write to finish.

Use the **`NTK_`** names exactly. NTK deliberately doesn't use CircuitPython's usual `CIRCUITPY_WIFI_SSID` / `CIRCUITPY_WIFI_PASSWORD`, so settings copied from other CircuitPython guides won't work.

### 3 Copy the firmware, code.py last

Copy **everything** in the `CircuitPython/XIAO` folder onto CIRCUITPY, except `readme.md`, `settings-example.toml` (already done) and, for now, `code.py`. That includes the **`lib` folder** (the OLED and Grove sensor drivers) and the `.mpy` files. Don't pick files out by name: the board stops with an `ImportError` if any one is missing.

Then, **last**, copy `code.py` and choose **Replace** (CircuitPython comes with a "Hello World!" `code.py`). If `code.py` went on first, the board would keep restarting and stopping on the files that aren't there yet.

If the board already had an older NTK firmware, delete every `.py` on it that has the same name as an `.mpy` in the folder (`firmata_server.py`, `pins.py` and so on): a `.py` is used instead of the `.mpy` beside it. Only `code.py` and `boot.py` stay as `.py`.

### 4 Wait, eject, then reset

Writing to the board is slow, and **resetting or unplugging during a write can wipe files** (in testing, `code.py` went back to "Hello World!"). After the copy, wait a few seconds, then right-click CIRCUITPY and choose **Eject**. Then press **R**, or unplug and replug. A "Disk Not Ejected Properly" message means it was reset without ejecting: check your files are still there.

Then [watch the board start](#watch-the-board-start).

## Setup by hand on a XIAO ESP32-C6

The C6 has no CIRCUITPY drive: its USB is a serial port only. The [board loader](#easy-setup-with-the-board-loader) handles that for you. By hand:

1. Install CircuitPython from [circuitpython.org/board/seeed_xiao_esp32c6](https://circuitpython.org/board/seeed_xiao_esp32c6/). For download mode, unplug the C6, hold **B** while you plug it in, then let go.
2. Install [Thonny](https://thonny.org/) and choose Tools > Options > Interpreter > **CircuitPython**, with the board's serial port (`cu.usbmodem...`).
3. In Thonny's Files pane, upload the same files as for the S3, in the same order: `settings.toml` first (made from `settings-example.toml`, as in [step 2 above](#2-add-your-wifi-details-first)), then everything else including the `lib` folder, and `code.py` last.
4. Restart the board (Ctrl-D in Thonny's shell, or unplug and replug).

Quit Thonny (or switch its interpreter away from the board) before using the serial console in Terminal: only one program can have the port open.

## Update the firmware

When NTK says a board has older firmware, or a release's notes say the board firmware changed, update the **whole** firmware, never single files:

- **Easiest:** run the [board loader](#easy-setup-with-the-board-loader) again - it copies everything and keeps your WiFi settings.
- **By hand:** copy everything in the `CircuitPython/XIAO` folder onto the board, including the `lib` folder, with **`code.py` last** - the same as a first setup, minus CircuitPython and `settings.toml`. The folder has `settings-example.toml`, not `settings.toml`, so your WiFi name and password are kept.
- Delete every `.py` on the board that has the same name as an `.mpy` in the folder: a `.py` is used instead of the `.mpy` beside it.
- Wait, eject, then reset, as in [step 4](#4-wait-eject-then-reset).

Why the whole folder: the board tells NTK its firmware version from the stamp in `code.py`, so a board with some files new and some old reports the wrong version - and a file missing from a partial copy stops the board with an `ImportError`.

## Watch the board start

The board prints what it's doing on its serial console, including its address and any error. This step is optional (the [status LED](#status-led) shows the basics), but it's the place to look when something doesn't work.

1. **Quit Thonny first** if it's open: it holds the port and blocks Terminal.
2. In Terminal, list the board's ports: `ls /dev/cu.usb*`
3. Open the full name it prints (yours will differ): `screen /dev/cu.usbmodem101 115200`. Type the full name; a wildcard such as `cu.usbmodem*` can fail with "could not find PTY".
4. Press **Ctrl-D** to restart the firmware and watch it start. You should see:

   ```
   Firmware build: ...
   Connecting to WiFi: YourNetworkName
   Connected. IP address: 192.168.1.42 (also reachable at ntk-01.local port 3030)
   Firmata server listening on port 3030
   ```

5. To leave screen: **Ctrl-A**, then **K**, then **Y**.

"OLED unavailable" in that output is harmless if you have no OLED screen.

## Connect from NTK

**NTK talks to the board over WiFi, not the USB cable.** Your computer and the board must be on the same network; the cable only gives power (and the serial console).

1. In NTK, open the **Add Widgets** panel (the **+**). At the top, set **Device** to **Network**, the **ip** to the board's name (`ntk-01.local`) or its IP address from the console, and **port** to `3030`.
2. Add a widget, e.g. an **AnalogIn**, and switch it on. With a potentiometer in the expansion base's **A0/D0** Grove socket, AnalogIn pin 0 follows it.

Every hardware widget you add from then on uses this board. Widgets already on the canvas keep their own address: **Set widgets to this ip**, under the port, moves them all to it (or change one in its "more" panel).

That's all for live control. **Push** is only for running a patch on the board by itself, without NTK; see [Run a patch on the board alone](#run-a-patch-on-the-board-alone).

**Don't do the Arduino StandardFirmata step** found in older NTK guides: it's for classic Arduino boards. Uploading it to a XIAO would replace CircuitPython, and you'd have to start again.

## Network name

The board advertises itself on the network as **`ntk-01.local`**, so NTK finds it by name and keeps finding it if the router gives it a different IP address. (Firmware before NTK 2026.19.0 used `ntk-device.local`.) With more than one board on the same network, give each its own name in `settings.toml`, e.g. `NTK_MDNS_HOSTNAME = "ntk-02"` for `ntk-02.local` (the loader's `--hostname` sets this), and type that name into NTK. `"none"` turns the name off.

The name needs Bonjour/mDNS on the computer: built into macOS; Windows may need [Bonjour Print Services](https://support.apple.com/kb/DL999). If the name doesn't resolve on your network, use the IP address the board prints.

## SoftAP mode

With no usable 2.4 GHz network (a classroom, an event), the board can make **its own WiFi network** instead. In `settings.toml`, remove the `#` from these lines:

```
NTK_WIFI_MODE = "ap"
NTK_AP_SSID = "NTK-Firmata"
NTK_AP_PASSWORD = "netlabtoolkit"   # 8-63 characters; "" for an open network
```

Save, wait, eject and reset the board. Then join the WiFi network **NTK-Firmata** from your computer, and in NTK set the Device ip to **`192.168.4.1`** (always this address in SoftAP mode; `ntk-01.local` works too), port `3030`. **Widgets already on the canvas still have the old address**: click **Set widgets to this ip** to move them, or you'll see "couldn't reach device".

With an OLED, the IP line reads `AP 192.168.4.1` in this mode. While your computer is on the board's network it has no internet (use Ethernet if you need both), it's one board at a time, and the range is shorter.

## Status LED

The orange LED on the XIAO shows what the firmware is doing:

| LED | Meaning |
| --- | --- |
| One fast burst of 4 blinks | Just started |
| Slow steady blink | Joining WiFi (or starting SoftAP) |
| Quick double pulse every 2 seconds | On WiFi, waiting for NTK |
| Solid on | NTK is connected |

If it never gets past the slow blink, the board can't join your WiFi: check the network name, password and that it's 2.4 GHz.

The LED is also pin **D11**: a DigitalOut can blink it and an AnalogOut can dim it. It's the status light again when NTK disconnects.

## Grove sensors and the OLED

On the XIAO Expansion Base:

| Grove socket | Use it for |
| --- | --- |
| **A0/D0** (labeled `GND 3V3 N/A 0`) | Analog sensors such as a potentiometer: **AnalogIn pin 0**. The only analog Grove socket on the base |
| **I2C** (two sockets) | I2C sensors for **GroveIn** (accelerometer, distance, light), and other I2C devices |
| **UART** (`TX 6`, `RX 7`) | Digital things on D6/D7, e.g. a DHT11 or Ultrasonic Ranger set to pin D7 in GroveIn |

The base's built-in **OLED** shows the board's name, IP address and WiFi signal, and the **Display** widget can write to it. It's found when the board starts, so restart after attaching a separate OLED.

**GroveIn** finds I2C sensors by itself, when the board starts or when one is plugged in later. Supported: 3-Axis Accelerometer (LIS3DHTR), Time of Flight distance (VL53L0X), Digital Light (TSL2561), and, on a digital pin you enter, Temperature & Humidity (DHT11) and Ultrasonic Ranger. See the [GroveIn help page](https://www.netlabtoolkit.org/documentation/widgets/grovein/).

**Clock.** The board keeps the time for GroveIn's Clock reading. NTK sets it whenever it connects, and the expansion base's clock chip (coin cell on the back) keeps it through a power cut. With internet on its WiFi network, the board also checks the time with an internet time server when it starts and every 2 hours, using the time zone NTK last told it. A board that never meets NTK needs `NTK_UTC_OFFSET` in settings.toml (hours from UTC; see settings-example.toml). `test_rtc.py` isn't needed any more.

## Run a patch on the board alone

A patch can run on the board with NTK closed. Click **Push** in NTK's toolbar to send the current patch to the board; it confirms first, then the board runs it within a few seconds and keeps running it after a restart. Connecting NTK takes control back; **Monitor** watches it run instead. See [Standalone patches](https://github.com/netlabtoolkit/ntk/blob/master/docs/standalone-patch-export.md) for which widgets work there.

## Pin mapping

| NTK pin | XIAO pin | Analog in |
| --- | --- | --- |
| 0-5 | D0-D5 | yes (A0-A5) |
| 6-10 | D6-D10 | no |
| 11 | D11, the board LED | no (dimmable) |

`pins_s3.py` and `pins_c6.py` hold the tables.

## Limits

- **PWM**: at most 8 pins at once used for AnalogOut or Servo on an S3, 6 on a C6.
- **C6 speed**: the C6's WiFi can't keep up with NTK's fastest reporting, so it reports inputs at most every 50 ms (20 times a second). `NTK_MIN_SAMPLING_MS` in `settings.toml` changes this.

## Troubleshooting

| What you see | Likely cause | What to do |
| --- | --- | --- |
| Nothing appears on the Mac at all | A charge-only cable | Use a cable that carries data |
| Can't find the B and R buttons | They're tiny, on the XIAO beside the USB-C port | USB-C at the top: R left, B right |
| Installer stuck at "Flashing... 100%" | The installer missed the restart | If CIRCUITPY is in Finder, it worked |
| `ImportError: no module named ...` | A firmware file wasn't copied | Copy everything in the folder again, `code.py` last |
| `code.py` says "Hello World!" again | Reset or unplugged during a copy | Copy again; wait and eject before resetting |
| "could not find PTY", or screen ends at once | A wildcard in the port name, or Thonny has the port | Quit Thonny; type the full `/dev/cu.usbmodem...` name |
| LED keeps blinking slowly | Can't join WiFi | Check the `NTK_` names, password, and that the network is 2.4 GHz |
| "WiFi dropped - resetting to reconnect", weak signal | S3 antenna not attached | Snap the antenna on |
| "couldn't reach device" in NTK | Wrong address, or the computer is on another network | Check the ip (Set widgets to this ip for widgets already placed) and that both are on the same WiFi |
| Potentiometer value doesn't change | Plugged into an I2C or UART socket | Use the A0/D0 socket |
| I2C sensor not found | Wrong socket, or no pull-up resistors on the bus | Use an I2C socket; add 4.7k-10k resistors from SDA and SCL to 3V3 if the console says "No pull up found" |
| Board looks stuck and the console doesn't respond | A hang inside WiFi or I2C | Wait about 20 s: the watchdog restarts it. Press any key in the first seconds after a restart to get the REPL |

More detail for developers, including how the loader works and the recovery features, is in [DEVELOPMENT.md](https://github.com/netlabtoolkit/ntk/blob/master/firmware/xiao-esp32-circuitpython-firmata/DEVELOPMENT.md).
