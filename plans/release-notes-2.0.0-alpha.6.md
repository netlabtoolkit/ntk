Two big changes: boards move to **CircuitPython 11.0.1**, and the NTK app now **sets boards up itself**, with its new **Set Up Board** window - CircuitPython, NTK's firmware and WiFi, with no other tools to install.

## Will this change my patches?
- No. Every patch opens and works the same
- Your boards: update each one in NTK, with **Set Up Board** in NTK's **Device** menu (below). A board with the 2.0.0-alpha.5 firmware keeps working with this NTK until you do

## New: Set Up Board, in the NTK app
In NTK, choose **Device > Set Up Board…** from the menu bar (on Windows, the menu at the top of NTK's window). It puts CircuitPython 11.0.1 and NTK's firmware on a board over USB, on Mac and Windows. Plug in one board, open Set Up Board, and click the button it shows.
- **Updating a board**: it restarts into its BOOT drive by itself, takes the new CircuitPython, then NTK's firmware. Your WiFi settings, the board's name and anything else of yours on the board are kept. Files already there are skipped, so later updates are quick
- **New boards**: a XIAO ESP32-S3 (even straight from the factory), a XIAO ESP32-C6 (no USB drive - NTK installs over USB serial) or a Pico 2 W
- **WiFi**: a board with no WiFi gets a form for the network, password and board name. NTK writes them to the board, waits for it to join WiFi, then **Use This Board** points NTK at it
- A progress bar while copying, and **Cancel** along the way
- NTK's notice that a board has older firmware now opens Set Up Board, and also says when only its CircuitPython is older
- Help: [Set Up Board](https://www.netlabtoolkit.org/set-up-board/). The [Getting Started](https://www.netlabtoolkit.org/gettingstarted/) page is rewritten around it
- `load_board.py`, in the download's CircuitPython folder, is still there for setting up a stack of boards from the command line

## New: CircuitPython 11.0.1
NTK's board firmware now runs on CircuitPython 11.0.1 and ships compiled, so boards no longer spend memory compiling it.
- **XIAO ESP32-C6**: WiFi no longer drops out after a while (the board was short of memory), and the 50 ms limit on how fast it reports values is gone
- **[Encoder](https://www.netlabtoolkit.org/documentation/widgets/encoder/)** on the C6 counts fast spins again, with CircuitPython's own counter
- **[GroveIn](https://www.netlabtoolkit.org/documentation/widgets/grovein/)**: a board loads a sensor's driver only when that sensor is plugged in, saving memory
- **Pico 2 W**: rejoins WiFi after a restart, restarts cleanly from Thonny, and no longer uses a watchdog
- Tested on the XIAO ESP32-S3 and ESP32-C6: live, Push, standalone, Monitor, Pull and the screen

## Fixed
- **Pull** crashed a XIAO ESP32-C6 with an ordinary patch: the board now sends the patch in small pieces
- **Monitor** now blocks **Clear**, as it blocks Import, since the canvas shows the board's patch

## Improved
- **Pinouts**, in the toolbar's Device group: point at it for the board diagrams
- Every toolbar button has a tooltip

## Notes
- **This is an alpha.** Save copies of patches you care about
- **Patches from other people**: a patch with a Code or HTML widget runs its code as soon as it opens. Only open patches from people you trust. A warning is planned
- **Mac**: when you plug in a board, macOS may ask whether to allow the accessory to connect: click **Allow** (it can ask again while the board restarts during setup). Setting up a C6 can also make macOS ask about Bluetooth: NTK only uses USB, so either answer is fine
- Close Thonny before using Set Up Board: it holds the board's USB port
- Known issues: Push refuses a patch with a **[Knob](https://www.netlabtoolkit.org/documentation/widgets/knob/)** (remove it first); changing a **[DigitalOut](https://www.netlabtoolkit.org/documentation/widgets/digitalout/)**'s pin leaves its checkbox on
- Downloads: `NTK-2.0.0-alpha.6-mac-arm64.dmg` for Mac and `NTK-2.0.0-alpha.6-win-x64.zip` for Windows
- Windows: the zip is an unsigned build made on a Mac, without serial support (connect boards over WiFi). Windows may warn on first launch; choose "More info" then "Run anyway". Extract the whole zip to a folder on the PC itself, not a network or shared drive, and run NTK.exe from there
