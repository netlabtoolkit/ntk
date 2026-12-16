A small update to [2.0.0-alpha.1](https://github.com/netlabtoolkit/ntk/releases/tag/v2.0.0-alpha.1): panning and selecting on the canvas now work as in most design apps. The [canvas help page](https://github.com/netlabtoolkit/ntk/blob/dev/docs/canvas.md) has the details.

## Improved
- **Hold Space and drag to pan** the canvas, as in Figma, Photoshop and Illustrator. It works over widgets too, without moving them. Trackpad and mouse-wheel scrolling work as before
- **Drag on the empty background to select**: every widget the box touches is selected, no Shift needed. Hold Shift to add to the selection
- Pressing Space no longer scrolls the canvas

## Fixes
- **Board firmware**: if a file is missing from the board, the board now says which one, on its OLED and in the serial console, instead of failing quietly. This happened when only some of the firmware files were copied over an older version ([#166](https://github.com/netlabtoolkit/ntk/issues/166))

## Notes
- **This is an alpha.** Save copies of patches you care about
- **Coming from 2026.21.0 or earlier?** Read the [2.0.0-alpha.1 notes](https://github.com/netlabtoolkit/ntk/releases/tag/v2.0.0-alpha.1) too: that's where the new canvas arrived
- **Board firmware**: only the missing-file message changed, so boards on the 2.0.0-alpha.1 or 2026.21.0 firmware work as they are. To update a board, copy the whole `CircuitPython/XIAO` (or `CircuitPython/Pico 2 W`) folder to it, `lib` included and `code.py` last, or run `load_board.py`
- Downloads: `NTK-2.0.0-alpha.2-mac-arm64.dmg` for Mac and `NTK-2.0.0-alpha.2-win-x64.zip` for Windows
- Windows: the zip is an unsigned build made on a Mac, without serial support (connect boards over WiFi). Windows may warn on first launch; choose "More info" then "Run anyway". Extract it to a folder on the PC itself, not a network or shared drive
