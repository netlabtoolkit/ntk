DRAFT (2026-12-19) - not released yet. Before releasing: raise `MIN_FIRMWARE` in `app/scripts/utils/FirmwareCheck.js` to `2.0.0-alpha.5` (older firmware doesn't know the GroveIn type), and check the list against `git log v2.0.0-alpha.4..`.

Every board now keeps the time, NTK tells you when a board's firmware is out of date, and GroveIn gets a dial, bars and readings you can fake with no sensor plugged in.

## New
- **Board clock**: NTK sets the board's clock from your computer whenever it connects, time zone and daylight saving included. The board keeps it right by itself: the Seeed XIAO expansion board's clock chip carries it through a power cut, and with internet on its WiFi network the board checks an internet time server when it starts and every 2 hours. **[GroveIn](https://www.netlabtoolkit.org/documentation/widgets/grovein/)**'s **Clock** reading now works on any board, the Pico 2 W included, with nothing plugged in. No more `test_rtc.py`
- **Firmware check**: when NTK connects to a board with older firmware, it says so, with a link to the update steps. Firmware too old for this NTK is flagged every time; a newer version available is mentioned once per board, until **Not now**
- **[GroveIn](https://www.netlabtoolkit.org/documentation/widgets/grovein/)**: a sensor with one reading shows a dial, like AnalogIn's, with the incoming and outgoing numbers; two or three readings get a bar each. Turn the dial or drag a bar to fake a reading, so you can build and test a patch before the sensor is plugged in

## Improved
- **[Display](https://www.netlabtoolkit.org/documentation/widgets/display/)**: a 4th line. While it has text, the four lines take the bottom four lines of the screen and the board's signal and mode line gives way; it comes back when line 4 is empty. Older firmware shows the first three. Its preview now shows the whole screen as the board lays it out, the board's own status lines dimmed
- **[AnalogOut](https://www.netlabtoolkit.org/documentation/widgets/analogout/)** and **[DigitalOut](https://www.netlabtoolkit.org/documentation/widgets/digitalout/)**: a new one starts on the board's own LED for the board it's aimed at: D11 on the XIAO, D24 on the Pico 2 W, D13 over Serial
- **[AnalogOut](https://www.netlabtoolkit.org/documentation/widgets/analogout/)** on a pin that can only switch on and off (the Pico 2 W's LED) turns it on from the middle of its range, without the gamma curve; the widget shows "on/off"
- **Pico 2 W**: the screen shows the WiFi signal, read at start-up and then once a minute while no NTK is connected and no standalone patch runs
- **[AnalogIn](https://www.netlabtoolkit.org/documentation/widgets/analogin/)**: **inv** mirrors the dial too, so a knob wired backwards or upside down turns the same way on screen as in your hand
- **Toolbar**: the left toolbar is in three labeled sections, Patch, Device and View. Clear moved up into Patch
- **[GroveIn](https://www.netlabtoolkit.org/documentation/widgets/grovein/)**: when the board can't find the sensor, the widget says where to plug it in ("plug into I2C", or the pin's socket). A sensor unplugged and plugged back in picks up again within a few seconds
- **[Encoder](https://www.netlabtoolkit.org/documentation/widgets/encoder/)**: **edges** starts at 4, right for the Grove encoder, so one click moves one step
- **[AnalogOut](https://www.netlabtoolkit.org/documentation/widgets/analogout/)** and **[DigitalOut](https://www.netlabtoolkit.org/documentation/widgets/digitalout/)**: new ones start on pin D11, the board's own LED
- **[Tween](https://www.netlabtoolkit.org/documentation/widgets/tween/)**: starts on an ease-in-out curve, and returning to the start value takes time in proportion to how far it went
- **Add Widgets**: every category is in alphabetical order
- **Version**: the version in the lower left shows alpha or beta on a second line

## Fixes
- An AnalogOut on the Pico 2 W's LED stopped the board's firmware
- A patch saved before a widget gained an input (Display's line 4) now shows the new input when it opens
- A dial whose value was past its range (an AnalogOut receiving more than 255) drew as a cut-off circle when a patch opened
- **Security**: NTK's built-in server only answers NTK's own window, and links open only web addresses

## Notes
- **This is an alpha.** Save copies of patches you care about
- **Board firmware: update.** Copy the whole `CircuitPython/XIAO` (or `CircuitPython/Pico 2 W`) folder to the board, `lib` included and `code.py` last, or run `load_board.py`. Your WiFi settings are kept. Patches with a GroveIn need this firmware to run on the board
- **GroveSensor is now GroveIn** inside patch files too. Older patches open as before and are saved with the new name
- Downloads: `NTK-2.0.0-alpha.5-mac-arm64.dmg` for Mac and `NTK-2.0.0-alpha.5-win-x64.zip` for Windows
- Windows: the zip is an unsigned build made on a Mac, without serial support (connect boards over WiFi). Windows may warn on first launch; choose "More info" then "Run anyway". Extract the whole zip to a folder on the PC itself, not a network or shared drive, and run NTK.exe from there
