Happy holidays from NetLab Toolkit! Thanks for trying the alphas, and best wishes for the new year.

Every board now keeps the time, NTK tells you when a board's firmware is out of date, and GroveIn gets a dial, bars and readings you can fake with no sensor plugged in.

## Will this change my patches?
- **[Pulse](https://www.netlabtoolkit.org/documentation/widgets/pulse/)**: a time under 50 ms now runs at 50. A burst whose time was 0 used to run at 1 second per pulse, and now runs at 50 ms: set the time to 1000 to get the old speed back
- **[Tween](https://www.netlabtoolkit.org/documentation/widgets/tween/)**: going back to the start value from partway is quicker, in proportion to the distance. It used to take the full time
- **Boards**: update the firmware before pushing a patch that has a [GroveIn](https://www.netlabtoolkit.org/documentation/widgets/grovein/), or an output on pin **LED**
- **Going back to an older NTK**: patches with a GroveSensor open as before, but are saved with its new name, GroveIn, which older versions don't know. Keep a copy if you may need to go back

## New
- **Board clock**: NTK sets the board's clock from your computer whenever it connects, time zone and daylight saving included. The board keeps it right by itself: the Seeed XIAO expansion board's clock chip carries it through a power cut, and with internet on its WiFi network the board checks an internet time server when it starts and every 2 hours. **[GroveIn](https://www.netlabtoolkit.org/documentation/widgets/grovein/)**'s **Clock** reading now works on any board, the Pico 2 W included, with nothing plugged in. No more `test_rtc.py`
- **Firmware check**: when NTK connects to a board with older firmware, it says so, with a link to the update steps. Firmware too old for this NTK is flagged every time; a newer version available is mentioned once per board, until **Not now**. **Push** says so too, before sending a patch to a board with older firmware
- **Add Widgets**: rest the pointer on a widget's name to see what it's for
- **[GroveIn](https://www.netlabtoolkit.org/documentation/widgets/grovein/)**: a sensor with one reading shows a dial, like AnalogIn's, with the incoming and outgoing numbers; two or three readings get a bar each. Turn the dial or drag a bar to fake a reading, so you can build and test a patch before the sensor is plugged in

## Improved
- **[Display](https://www.netlabtoolkit.org/documentation/widgets/display/)**: a 4th line. While it has text, the four lines take the bottom four lines of the screen and the board's signal and mode line gives way; it comes back when line 4 is empty. Older firmware shows the first three. Its preview now shows the whole screen as the board lays it out, the board's own status lines dimmed
- **[AnalogOut](https://www.netlabtoolkit.org/documentation/widgets/analogout/)** and **[DigitalOut](https://www.netlabtoolkit.org/documentation/widgets/digitalout/)**: a new one starts on pin **LED**, the board's own LED, whichever board it is: D11 on the XIAO, D24 on the Pico 2 W, D13 over Serial. The blink and fade examples use it too, so one patch works on any of them
- **[AnalogOut](https://www.netlabtoolkit.org/documentation/widgets/analogout/)** on a pin that can only switch on and off (the Pico 2 W's LED) turns it on from the middle of its range, without the gamma curve; the widget shows "on/off"
- **[AnalogIn](https://www.netlabtoolkit.org/documentation/widgets/analogin/)**: **inv** mirrors the dial too, so a knob wired backwards or upside down turns the same way on screen as in your hand
- **Toolbar**: the left toolbar is in three labeled sections, Patch, Device and View. Clear moved up into Patch
- **[GroveIn](https://www.netlabtoolkit.org/documentation/widgets/grovein/)**: when the board can't find the sensor, the widget says where to plug it in ("plug into I2C", or the pin's socket). A sensor unplugged and plugged back in picks up again within a few seconds
- **[Encoder](https://www.netlabtoolkit.org/documentation/widgets/encoder/)**: **edges** starts at 4, right for the Grove encoder, so one click moves one step
- **[Pulse](https://www.netlabtoolkit.org/documentation/widgets/pulse/)**: the shortest time is 50 ms, however it's set, in NTK and on the board. A sensor reporting 0 into **pulseLength** made it change on every frame, or stick on high on a board. A board running a patch with a Pulse on its own updates every 34 ms instead of 100, so short pulses come out even. Its help page now warns about flashing lights and photosensitive epilepsy
- **Patches** carry a format number, so an older NTK can say a patch needs a newer one instead of opening it half-right. That starts with this version
- **[Tween](https://www.netlabtoolkit.org/documentation/widgets/tween/)**: starts on an ease-in-out curve, and returning to the start value takes time in proportion to how far it went
- **Add Widgets**: every category is in alphabetical order
- **Monitor**: opening an example, importing a patch or clearing the canvas turns Monitor off first; the board keeps running its own patch. Clear used to be blocked during Monitor
- **Board Pinouts**: the pinout windows are ordinary windows, so NTK can go in front of them
- **Version**: the version in the lower left shows alpha or beta on a second line

## Fixes
- An AnalogOut on the Pico 2 W's LED stopped the board's firmware
- An AnalogOut or DigitalOut on a pin that can only switch on and off flooded the Pico 2 W's WiFi until it dropped NTK
- The Pico 2 W resets itself when it can't rejoin WiFi after a soft restart (Thonny's Run, or a file copied to it)
- **Push** refused a patch with a Text or Image note in it; notes with no cables are now left out of what's sent
- A patch saved before a widget gained an input (Display's line 4) now shows the new input when it opens
- A dial whose value was past its range (an AnalogOut receiving more than 255) drew as a cut-off circle when a patch opened
- **Security**: NTK's built-in server only answers NTK's own window, links open only web and mail addresses, and a patch can no longer hide a script in a GroveIn. Updating is recommended

## Notes
- **This is an alpha.** Save copies of patches you care about
- **Serial**: support for boards connected over USB serial will be deprecated in version 2.1. Version 2.0 will be a long-term support (LTS) release, so it stays usable with serial devices
- **Known issues on the Pico 2 W**: Grove sensors don't work on it yet, apart from GroveIn's Clock. It can take a minute or more to accept a connection. After a soft restart it may reset once to get back on WiFi, and Thonny loses the port when it does
- **Fast pulses live**: a Pulse in NTK faster than about 70 ms per cycle, wired to a board's output, can leave the board's pin steady. The same patch pushed to the board blinks
- **Board clock**: how well it keeps time over many hours without NTK or internet hasn't been measured yet
- **Board firmware: update.** Copy the whole `CircuitPython/XIAO` (or `CircuitPython/Pico 2 W`) folder to the board, `lib` included and `code.py` last, or run `load_board.py`. Your WiFi settings are kept. Patches with a GroveIn, or an output on pin **LED**, need this firmware to run on the board
- **GroveSensor is now GroveIn** inside patch files too. Older patches open as before and are saved with the new name
- Downloads: `NTK-2.0.0-alpha.5-mac-arm64.dmg` for Mac and `NTK-2.0.0-alpha.5-win-x64.zip` for Windows
- Windows: the zip is an unsigned build made on a Mac, without serial support (connect boards over WiFi). Windows may warn on first launch; choose "More info" then "Run anyway". Extract the whole zip to a folder on the PC itself, not a network or shared drive, and run NTK.exe from there
