**NTK 2 starts here.** NTK now uses version numbers like 2.0.0 instead of the year (2026.21.0). This is the first alpha: the features are new and still changing, and we'd love you to try them and tell us what you find. More alphas will follow, then betas, then NTK 2.0. See the [versioning plan](https://github.com/netlabtoolkit/ntk/blob/dev/plans/versioning.md).

This release is all about the canvas. The [canvas help page](https://github.com/netlabtoolkit/ntk/blob/dev/docs/canvas.md) explains every feature, with a table of shortcuts.

## New
- **A canvas without edges**: drag the empty background (or scroll) to move around. The canvas grows as you go, a faint dot grid shows where you are, and the overview button scrolls back to the start. A patch opens where you left it
- **Zoom out to the whole patch** (Cmd+-, or the magnifier button): see and arrange a big patch at once. Double-click a spot to zoom back in there, or Cmd+= / Cmd+0
- **Hide the display boxes**: the eye button hides the boxes that Text, Image, Video and others show on the canvas, so you can see the widgets under them. They stay put while you pan and zoom
- **Select several widgets**: Shift-click, or Shift-drag a box around them. Drag one to move them all; Delete removes them. Esc or Shift+Cmd+A deselects
- **Copy widgets**: Duplicate (Cmd+D), Option-drag to drag out a copy, and Cut / Copy / Paste (Cmd+X, C, V), also into another patch. The cables between copied widgets come too. Copies of widgets that use the board come in switched off, so two don't fight over one pin
- **Undo and redo** for the patch (Cmd+Z, Shift+Cmd+Z): adding, deleting and moving widgets, connecting and removing cables, and more
- **Curved cables** that show what's happening: green with little dots travelling along them while values flow, blue for the selected widgets. Click a cable and press Delete to remove it
- **Snap to Grid** (View menu, on by default): dragged widgets land on the dots. Hold Cmd to place one freely. New, pasted and duplicated widgets always land on the grid
- **Tidy Up** (Edit menu, Shift+Cmd+T): lays out the selected widgets by how they're wired, inputs left and outputs right, and slides them into place. Separate groups sit side by side, wrapping to fit the window. Cmd+Z puts everything back
- **Align** (Edit menu): Align Tops, Align Left Edges, Distribute Horizontally and Distribute Vertically for the selected widgets
- **Mac disk image layout**: NTK.app on the left, Applications on the right, with an arrow between
- **Board display**: the OLED shows the firmware version on its bottom line while nothing else is using it

## Improved
- The examples are tidied up
- The WiFi help in the Add Widgets panel is one short link

## Fixes
- Every [NeoPixel](https://www.netlabtoolkit.org/documentation/widgets/neopixel/) animates on screen, not just the newest
- A cable to a renamed input can be pulled off again
- Opening an example while scrolled away from the start no longer shows an empty canvas

## Also new since the workshop
If you're coming from 2026.20 or earlier, [2026.21.0](https://github.com/netlabtoolkit/ntk/releases/tag/v2026.21.0) (14 December) added:
- **[Watch](https://github.com/netlabtoolkit/ntk/blob/dev/docs/watch.md)**: put it on a cable to see the values passing along it
- **Property inputs**: drag an input's value up or down to try it with nothing wired in, on [Text](https://www.netlabtoolkit.org/documentation/widgets/text/), [Image](https://www.netlabtoolkit.org/documentation/widgets/image/), [Video](https://www.netlabtoolkit.org/documentation/widgets/video/), [Audio](https://www.netlabtoolkit.org/documentation/widgets/audio/), [SpeechOut](https://www.netlabtoolkit.org/documentation/widgets/speechout/), [NeoPixel](https://www.netlabtoolkit.org/documentation/widgets/neopixel/) and [HTML](https://www.netlabtoolkit.org/documentation/widgets/html/)
- **The UPDATE notice** in the toolbar, with what's new and a download button
- **The Mac disk image**, and tidier more panels in every widget
- Boards on a missing WiFi network run their standalone patch offline, and reconnect after the computer sleeps

## Notes
- **This is an alpha.** Save copies of patches you care about. A later alpha may change how patches are saved; the release notes will say so when it does
- **Board firmware**: only the OLED version line changed, so boards on the 2026.21.0 firmware work as they are. To update a board, copy the whole `CircuitPython/XIAO` (or `CircuitPython/Pico 2 W`) folder to it, `lib` included and `code.py` last, or run `load_board.py`. Don't copy only some of the files: firmware older than 2026.21.0 needs files that are new since (such as `neopixel_output.py`), and the board won't start without them
- Downloads: `NTK-2.0.0-alpha.1-mac-arm64.dmg` for Mac and `NTK-2.0.0-alpha.1-win-x64.zip` for Windows. There's no Mac zip any more: the disk image has the same app and firmware
- Windows: the zip is an unsigned build made on a Mac, without serial support (connect boards over WiFi). Windows may warn on first launch; choose "More info" then "Run anyway". Extract it to a folder on the PC itself, not a network or shared drive
