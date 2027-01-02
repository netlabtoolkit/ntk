# Set Up Board

**Device > Set Up Board…** puts CircuitPython and NTK's firmware on a board, gives it your WiFi and a name, and points NTK at it - one window, no other tools. Use it for a new board and to update a board after you update NTK.

<img src="images/set-up-board.png" width="496" alt="The Set Up Board window with a XIAO ESP32-S3 found: its CircuitPython, NTK firmware and WiFi settings, and the button that updates it">

## Contents

- [Boards it sets up](#Boards-it-sets-up)
- [Before you start](#Before-you-start)
- [Updating a board](#Updating-a-board)
- [Setting up a new board](#Setting-up-a-new-board)
- [WiFi and the board name](#WiFi-and-the-board-name)
- [Changing the WiFi on a board](#Changing-the-WiFi-on-a-board)
- [Use This Board](#Use-This-Board)
- [Cancel](#Cancel)
- [If something goes wrong](#If-something-goes-wrong)
- [Doing it by hand](#Doing-it-by-hand)

## Boards it sets up

- **Seeed XIAO ESP32-S3** (and the S3 Sense) - new, or already set up.
- **Seeed XIAO ESP32-C6** - new, or already set up.
- **Raspberry Pi Pico 2 W** - new, or already set up. A new Pico 2 W needs its BOOT drive first: hold its BOOTSEL button while plugging it in.

Each NTK carries the CircuitPython version and the NTK firmware made for it, so Set Up Board needs no internet.

## Before you start

- Plug in **one board** with a USB cable that carries data. Some cables only charge: if nothing shows up, try another cable.
- Close anything else that talks to the board over USB, like Thonny or a serial monitor.
- On a Mac, macOS may ask whether to **allow the accessory to connect** when you plug in a board: click **Allow**. It can ask again when the board restarts in another mode during setup (its BOOT drive, or the installer); allow each one. Clicking **Don't Allow** hides the board from NTK until you unplug it and plug it back in.
- Open **Device > Set Up Board…**. The window finds the board by itself and says what it will do before it does anything.

## Updating a board

For a board that already runs NTK. The window shows the board's CircuitPython and NTK firmware, and what each will become:

- **Update CircuitPython and NTK** - the board restarts into its BOOT drive by itself, takes the new CircuitPython, then NTK's firmware.
- **Update the Firmware** - CircuitPython is current, so only NTK's files are copied.
- **Copy the Firmware Again** - everything is current; this copies NTK's files again, in case one is damaged.

Your WiFi settings and the board's name are kept, and so is anything else of yours on the board. Files the board already has are skipped, so an update copies only what changed.

## Setting up a new board

Plug in the board and open Set Up Board. What happens depends on the board:

- **XIAO ESP32-S3 with CircuitPython, or Pico 2 W** - as in updating: CircuitPython if needed, then NTK's firmware.
- **XIAO ESP32-C6** - it has no USB drive, so the window shows **on USB serial**. Click **Set Up This Board**: NTK installs CircuitPython over USB (under a minute), waits for it to start, then copies NTK's firmware through the board's serial port.
- **XIAO ESP32-S3 that has never had CircuitPython** - it also shows **on USB serial**. NTK first installs the S3's TinyUF2 bootloader, which gives it a BOOT drive, then carries on like any S3. TinyUF2 replaces whatever program was on the board, so NTK asks first.

<img src="images/set-up-board-serial.png" width="496" alt="The Set Up Board window with a board on USB serial: a XIAO ESP32-C6, or a XIAO ESP32-S3 that has never had CircuitPython, and the Set Up This Board button">

On a Mac, a board on USB serial can make macOS ask whether NTK may use Bluetooth. NTK only uses USB here: either answer is fine.

## WiFi and the board name

After the firmware, a board with no WiFi settings gets a form:

- **Network** - your WiFi's name. The board's WiFi is 2.4 GHz only, and your computer must be on the same network.
- **Password** - the eye button shows what you typed.
- **Board name** - how NTK finds the board on the network, as `name.local`. Give each board its own: `ntk-01`, `ntk-02` and so on. When you save a new name, NTK checks that no other device on your network answers to it, and if one does, suggests the next free one (`ntk-03`). It can only see devices that are on: a board that's switched off can still have the same name.

<img src="images/set-up-board-wifi.png" width="496" alt="The WiFi form in Set Up Board: network, password with its show button, and board name, with the Save to the Board button">

**Save to the Board** writes them to the board's `settings.toml`, and the window waits for the board to join your WiFi. A board that already has WiFi shows its network and name instead, with **Change WiFi…** to change them.

## Changing the WiFi on a board

To move a board that's already set up to another WiFi network, or give it a new password, choose **Device > Change Board WiFi…**. Plug the board into this computer with a USB cable first. It's the same window with only the WiFi form: it reads the board's settings and fills in the network and board name. Leave **Password** empty to keep the one on the board. **Save to the Board** writes the new settings, restarts the board, and waits for it to join the network; then **Use This Board** points NTK at it.

A board that doesn't have NTK's firmware yet needs **Set Up Board** instead, which asks for the WiFi at the end.

## Use This Board

When the board answers on WiFi, **Use This Board** sets NTK's Device address (in the Add Widgets panel) to the board's name, so the widgets you add next talk to it. Widgets already on the canvas keep their address: **Set widgets to this ip** in the Add Widgets panel changes them too.

## Cancel

**Cancel** is there while NTK waits for the board, and during the firmware copy, where it stops after the file it's on. A board cancelled partway through its copy won't run properly until it has every file: run Set Up Board again, and the files already copied are skipped. The window shows the board again after a stop, with its button ready.

## If something goes wrong

- **The board didn't restart by itself** - the window says how to bring up its BOOT drive: on a XIAO ESP32-S3, double-press its R (reset) button; on a Pico 2 W, unplug it, then hold BOOTSEL while plugging it back in. The window carries on when the drive appears.
- **Nothing shows up** - try another USB cable, or another USB port. On Windows in a virtual machine (Parallels), connect the board to Windows, not the Mac.
- **Couldn't open the board's USB serial port** - something else has it open (Thonny, a serial monitor). Close it, unplug the board, plug it back in, and try again.
- **The board didn't answer on WiFi** - check the network name and password with **Change WiFi…**, that the network is 2.4 GHz, and that your computer is on it.
- **More than one board is plugged in** - unplug all but the one to set up.

## Doing it by hand

NTK's download has a **CircuitPython** folder with the firmware for each board and a readme for each. The readmes are also on GitHub: [XIAO ESP32](https://github.com/netlabtoolkit/ntk/blob/master/firmware/xiao-esp32-circuitpython-firmata/README.md) and [Pico 2 W](https://github.com/netlabtoolkit/ntk/blob/master/firmware/pico2w-circuitpython-firmata/README.md).
