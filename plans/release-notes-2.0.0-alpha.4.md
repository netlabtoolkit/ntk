Adds macros: put a group of widgets inside one widget, open it to work inside, and push it to a board like any other patch. Also colored cables, cable values, and display boxes you can resize or tuck away.

## New
- **[Macros](https://github.com/netlabtoolkit/ntk/blob/dev/docs/macro.md)**: select some widgets and choose **Edit > Make Macro** (Shift+Cmd+M). They move inside one macro widget, and the cables that crossed the edge go through its inlets and outlets. Double-click a macro to go inside; the bar at the top, or Esc, takes you back out. **Edit > Unpack Macro** (Shift+Cmd+U) takes everything back out
  - Inside a macro, a **Macro In** is one of its inlets and a **Macro Out** one of its outlets. Name them to name the ports. A Macro In has a dial, so you can try out what's inside with nothing wired in
  - Tick **trigger** on a Macro In, or **next** on a Macro Out, to give the macro trigger and next ports on its title bar, like Tween and Pulse
  - A macro has a dashed outline, the word MACRO, and a small map of what's inside
  - Macros can hold macros. Copy, paste and Duplicate copy everything inside
  - **File > Export Macro…** and **Import Macro…** save a macro to a .ntkmacro file and bring it into another patch. **File > Open Example > Macros** has three to start from: Smooth, Fade and Blink
  - **On the board**: Push and Export turn macros back into plain widgets and cables, so a patch with macros runs standalone. Your patch in NTK keeps its macros, and an exported file opens in NTK with them
- **Cable colors**: a cable carrying text is orange, and one going to a trigger or from a next is violet. Numbers stay green
- **Cable values**: right-click a cable and choose **Show Value** to keep the last value that went through it next to the cable. The same menu has **Delete Cable**
- **[Data](https://www.netlabtoolkit.org/documentation/widgets/data/)**: a **trigger** port on the title bar steps to the next item, here and on the board

## Improved
- **[Text](https://www.netlabtoolkit.org/documentation/widgets/text/)**: the display box's bar shows the start of the text, and has a **clear** button. With append on, the more panel shows the whole appended text
- **[Image](https://www.netlabtoolkit.org/documentation/widgets/image/)**: click ▾ on the display box's name to tuck the image away into a bar, with a sliver of the picture still showing. ▸ opens it again
- **[Button](https://www.netlabtoolkit.org/documentation/widgets/button/)** and **[Knob](https://www.netlabtoolkit.org/documentation/widgets/knob/)**: drag the corner of the display box to resize the button or dial
- **[Watch](https://www.netlabtoolkit.org/documentation/widgets/watch/)**: the graph checkbox is in the widget, not the more panel. Text shows in orange, as text cables do, instead of in quotes
- **[Tween](https://www.netlabtoolkit.org/documentation/widgets/tween/)**: changing time, start or end while it plays takes effect at once. Drag its fields to try values. Loop can go back and forth (ping-pong), and a trigger pauses and resumes a loop

## Fixes
- **Tidy Up** and **Align** could move widgets in a closed macro to the top left corner, leaving a cable that seemed to go nowhere
- **Space** pans again after you click a checkbox or button

## Notes
- **This is an alpha.** Save copies of patches you care about. Macros are new: please tell us what's confusing
- **Board firmware**: update the board to use Data's trigger or the new Tween behavior standalone. Copy the whole `CircuitPython/XIAO` (or `CircuitPython/Pico 2 W`) folder to it, `lib` included and `code.py` last, or run `load_board.py`. Only `standalone_interpreter.mpy` changed, so copying that file alone also works
- **Coming from 2026.21.0 or earlier?** Read the [2.0.0-alpha.1 notes](https://github.com/netlabtoolkit/ntk/releases/tag/v2.0.0-alpha.1) too: that's where the new canvas arrived
- Downloads: `NTK-2.0.0-alpha.4-mac-arm64.dmg` for Mac and `NTK-2.0.0-alpha.4-win-x64.zip` for Windows
- Windows: the zip is an unsigned build made on a Mac, without serial support (connect boards over WiFi). Windows may warn on first launch; choose "More info" then "Run anyway". Extract the whole zip to a folder on the PC itself, not a network or shared drive, and run NTK.exe from there
