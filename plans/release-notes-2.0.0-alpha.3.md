Fixes Import, adds a graph to Watch and dragging to Pulse, and changes how NTK talks to itself inside.

## New
- **[Watch](https://www.netlabtoolkit.org/documentation/widgets/watch/) graph**: tick **show as graph** in the more panel to see the numbers as a line over the last 10 seconds (set with **graph secs**) instead of a list. Good for seeing how a sensor moves and how noisy it is
- **[Pulse](https://www.netlabtoolkit.org/documentation/widgets/pulse/)**: drag **in** and **time** up or down to try it with nothing wired in (Shift: faster). A click on time still lets you type
- **Update notice**: when a new release is out, NTK says so once when it starts, with Download, What's new and Not now. The toolbar's UPDATE stays

## Improved
- **[Encoder](https://www.netlabtoolkit.org/documentation/widgets/encoder/)**: new Encoders start on pins **D6/D7**, the **UART** Grove port on the XIAO expansion board (the one with the screen). Patches you already have keep their pins
- **[Watch](https://www.netlabtoolkit.org/documentation/widgets/watch/)**: a line separates the count at the bottom from the list of values
- **Board display**: the version on the OLED's bottom line now reads `NTK 2.0.0-alpha.3`, which fits; the old "firmware ..." lost its last character

## Fixes
- **Import** shows the imported patch again. Since 2026.21.0 it saved the file but the window didn't change

## Inside
- NTK's window and its built-in server now talk through Electron directly instead of socket.io, a 2014 networking library. You shouldn't notice a difference, but it removes the last of the old library's security warnings and prepares for macros. Please tell us if anything about connecting to boards, Monitor or Push/Pull behaves differently
- NTK no longer runs as a server for a web browser (`npm start`). Nobody used it, and the desktop app is unchanged

## Notes
- **This is an alpha.** Save copies of patches you care about
- **Coming from 2026.21.0 or earlier?** Read the [2.0.0-alpha.1 notes](https://github.com/netlabtoolkit/ntk/releases/tag/v2.0.0-alpha.1) too: that's where the new canvas arrived
- **Board firmware**: only the OLED's version line changed, so boards on 2.0.0-alpha.1 or 2026.21.0 firmware work as they are. To update a board, copy the whole `CircuitPython/XIAO` (or `CircuitPython/Pico 2 W`) folder to it, `lib` included and `code.py` last, or run `load_board.py`
- Downloads: `NTK-2.0.0-alpha.3-mac-arm64.dmg` for Mac and `NTK-2.0.0-alpha.3-win-x64.zip` for Windows
- Windows: the zip is an unsigned build made on a Mac, without serial support (connect boards over WiFi). Windows may warn on first launch; choose "More info" then "Run anyway". Extract the whole zip to a folder on the PC itself, not a network or shared drive, and run NTK.exe from there
