# NTK Getting Started

NTK has two parts: the NTK app on your computer, where you build patches by wiring widgets together, and a small WiFi board running NTK's firmware, where your sensors, lights and motors plug in. This page takes you from download to a first working patch. The app sets the board up for you.

## Contents

- [What you need](#What-you-need)
- [Install NTK on a Mac](#Install-NTK-on-a-Mac)
- [Install NTK on Windows](#Install-NTK-on-Windows)
- [Set up your board](#Set-up-your-board)
- [Your first patch](#Your-first-patch)
- [Updating](#Updating)
- [Arduino with limited functionality](#Arduino-with-limited-functionality)
- [Where to go next](#Where-to-go-next)

## What you need

- **A computer:** a Mac with Apple Silicon (M1 or newer - not an Intel Mac), or a Windows PC.
- **A board:** a [Seeed XIAO ESP32-S3](https://www.seeedstudio.com/Seeed-Studio-XIAO-ESP32S3-Pre-Soldered-p-6334.html) is the one we recommend. NTK also works with the XIAO ESP32-C6 and the Raspberry Pi Pico 2 W. See [Hardware Recommendations](https://www.netlabtoolkit.org/hardware-recommendations/) for expansion boards and sensors.
- **A USB-C cable that carries data.** Some cables only charge; with one of those, the board never shows up.
- **A 2.4 GHz WiFi network** that your computer is on too. The boards can't join a 5 GHz-only network.

You don't need the internet once NTK is downloaded: NTK carries the board's software with it.

## Install NTK on a Mac

1. Download NTK from the [Download page](https://www.netlabtoolkit.org/download/) - the Mac download is a `.dmg`.
2. Open it and drag **NTK** onto **Applications**.
3. Open NTK from your Applications folder.

The disk image also has a **CircuitPython** folder with the board firmware and readmes. You only need it to set boards up by hand.

## Install NTK on Windows

1. Download NTK from the [Download page](https://www.netlabtoolkit.org/download/) - the Windows download is a `.zip`.
2. Right-click it and choose **Extract All**, to a folder on your own computer. NTK doesn't run from a network drive or a shared folder.
3. Open the extracted folder and double-click **NTK.exe**. If Windows says it protected your PC, click **More info**, then **Run anyway**.

## Set up your board

1. Plug the board into your computer with the USB cable. A new Pico 2 W: hold its **BOOTSEL** button while plugging it in. If macOS asks whether to allow the accessory to connect, click **Allow** (it may ask again during setup).
2. In NTK, choose **Device > Set Up Board…**.
3. Click the button the window shows. NTK installs CircuitPython and its firmware on the board, showing each step as it goes.
4. Type your WiFi network, its password, and a name for the board (`ntk-01` is fine for your first), then click **Save to the Board**.
5. When the board is on WiFi, click **Use This Board**.

That's it: NTK now talks to the board by its name, over WiFi. The board can be unplugged from your computer and powered from any USB charger. [Set Up Board](https://www.netlabtoolkit.org/set-up-board/) has the details, and what to do if something goes wrong.

## Your first patch

1. In the Add Widgets panel on the right, check that **Device** says **Network** with your board's name, for example `ntk-01.local`.
2. Open **I/O** and add an **AnalogOut** widget. Its pin is **D11**, the board's own LED.
3. Turn its checkbox on, then drag its dial: the light on the board dims and brightens.
4. Add an **AnalogIn** widget, plug a knob (potentiometer) into the board's A0 socket, and turn on its checkbox. Turning the knob moves its dial.
5. Drag a cable from AnalogIn's output to AnalogOut's input: now the knob dims the light.

**Pinouts**, in the toolbar on the left, shows which socket is which on each board and expansion board.

## Updating

When a new NTK comes out, NTK tells you at launch. Download it and replace the old one; your patch is kept. Then update each board: plug it in and run **Device > Set Up Board…** again. NTK says when a board's firmware is older than NTK. Your WiFi settings and board name are kept.

## Arduino with limited functionality

On a Mac, NTK also works with an Arduino over a USB cable, with fewer widgets (the Windows NTK has no serial connection). In the Arduino IDE, upload **File > Examples > Firmata > StandardFirmata** to the board, leave it plugged in, and set the Device in NTK's Add Widgets panel to **Serial**. No NTK firmware goes on an Arduino. Some NTK features need the WiFi boards above.

## Where to go next

- [Widgets](https://www.netlabtoolkit.org/documentation/widgets/) - what each widget does.
- [The canvas](https://www.netlabtoolkit.org/canvas/) - moving around, selecting, copying, tidying up.
- [Chaining widgets with Trigger and Next](https://www.netlabtoolkit.org/chaining-widgets/)
- [Standalone patches](https://www.netlabtoolkit.org/standalone-patches/) - run a patch on the board without the computer.
- [Macro patches](https://www.netlabtoolkit.org/macro/)
- [WiFi connections](https://www.netlabtoolkit.org/wifi-connections/)
