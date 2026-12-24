# The canvas

The canvas is where you build a patch: it scrolls in every direction, zooms out to show the whole patch, and has the editing tools you'd expect from a drawing program - select, copy and paste, undo, snap to a grid, and tidy up.

Most of these are in the **Edit** and **View** menus, each with a keyboard shortcut. Three of the round buttons at the bottom right are for the canvas; the other two open panels.

## Contents

- [The round buttons](#The-round-buttons)
- [Moving around](#Moving-around)
- [Zooming out](#Zooming-out)
- [Naming widgets](#Naming-widgets)
- [Display boxes](#Display-boxes)
- [Selecting widgets](#Selecting-widgets)
- [Moving and copying](#Moving-and-copying)
- [Cut copy and paste](#Cut-copy-and-paste)
- [Undo and redo](#Undo-and-redo)
- [Cables](#Cables)
- [The grid](#The-grid)
- [Tidy Up](#Tidy-Up)
- [Align and distribute](#Align-and-distribute)
- [Shortcuts](#Shortcuts)

## The round buttons

| Button | What it does |
|---|---|
| <img src="images/canvas-overview.png" width="34" alt="Overview button"> | Back to the overview: scrolls to the top-left widget of the patch. |
| <img src="images/canvas-zoom.png" width="34" alt="Zoom button"> <img src="images/canvas-zoom-pressed.png" width="34" alt="Zoom button while zoomed out"> | Zooms out to the whole patch; turns blue while zoomed out, click again to zoom back in. |
| <img src="images/canvas-eye.png" width="34" alt="Eye button"> <img src="images/canvas-eye-pressed.png" width="34" alt="Eye button while display boxes are hidden"> | Hides the display boxes (Text, Image, Video...); turns blue while they're hidden, click again to show them. |
| <img src="images/canvas-add.png" width="34" alt="Add Widgets button"> | Opens the Add Widgets panel on the right: the widgets to add, and the board connection (device, ip and port). Rest the pointer on a widget's name to see what it's for. |
| <img src="images/canvas-settings.png" width="34" alt="Settings button"> | Opens the panel on the left: Save, Export, Import, Push, Pull, Monitor, Clear, Show/Hide Widgets and Full Screen. |

## Moving around

The canvas has no edges: it grows as you go, so there's always room to drag a widget further out.

- **Hold Space and drag** to pan, as in most design apps, or scroll with a trackpad or mouse wheel.
- The **overview button** (the square in corners) scrolls back to the top-left widget of the patch.
- New widgets appear in the part of the canvas you're looking at, not back at the start.

NTK remembers where you were when you save, so a patch opens where you left it.

## Zooming out

**View > Zoom Out to Whole Patch** (Cmd+-), or the **magnifier button**, shrinks the canvas until the whole patch fits the window (down to a quarter of full size). It's for arranging a big patch: in this view you can pan, select and drag widgets - grab them anywhere, not just by the title bar - but not turn dials or type in fields.

To zoom back in:

- **Double-click** a spot on the canvas to zoom in there.
- **View > Zoom In** (Cmd+=) or **View > Actual Size** (Cmd+0).
- Click the magnifier button again.

Adding a widget while zoomed out zooms back in first, so you can see it. If you save while zoomed out, the patch opens zoomed out.

## Naming widgets

Double-click a widget's title bar to give it a name of your own, such as "Door sensor" or "Left motor", then press **Return** (or click somewhere else). **Esc** cancels. The name is saved with the patch, and a display box shows it too (see [Display boxes](#Display-boxes)), so it's easy to tell several widgets of the same kind apart.

A long name is cut short in the title bar; hover over it to see the whole name and what kind of widget it is. To go back to the widget's own name, double-click, delete the name and press Return.

## Display boxes

The boxes that widgets such as Text, Image and Video show on the canvas are display boxes: they're what your audience sees, so they stay where you put them and don't scroll or zoom with the patch.

**Which widget a box belongs to:** hover over a display box or its widget and both get a grey outline, and the box shows the widget's name (in its title bar, or on a small tag at its top-left corner). Double-click that name to scroll the canvas to the widget, which flashes so you can spot it. Useful when the widget is off screen, or when several Text or Image widgets each have a box. Full-screen presentations don't show outlines or names.

<img src="images/canvas-display-link.png" width="320" alt="The pointer over a Text widget renamed Greeting: the widget and its display box, showing Hello, both have a grey outline, and the box's title bar shows the name Greeting">

The **eye button** hides them all, so you can see the widgets underneath while you work; click it again to bring them back. They're hidden while you're zoomed out, and come back when you zoom in. A full-screen presentation always shows them.

## Selecting widgets

- **Click** a widget to select it. Selected widgets have a blue outline, and the cables touching them turn blue.
- **Shift-click** to add a widget to the selection or take it out.
- **Drag** on the empty background to draw a box: every widget it touches is selected. Hold **Shift** to add them to the selection.
- **Edit > Select All** (Cmd+A) selects every widget.
- **Edit > Deselect All** (Shift+Cmd+A), **Esc**, or clicking the empty background clears the selection.

**Delete** or **Backspace** removes the selected widgets (not while you're typing in a field).

## Moving and copying

- **Drag** a selected widget by its title bar to move the whole selection; cables follow.
- **Option-drag** a widget to drag out a copy, leaving the original where it was. With several widgets selected, they're all copied, with the cables between them.
- **Edit > Duplicate** (Cmd+D) copies the selection just below and to the right.

## Cut copy and paste

**Edit > Cut**, **Copy** and **Paste** (Cmd+X, C, V) work on the selected widgets, including the cables between them. You can paste into another patch: copy, open or import the other patch, and paste.

Pasted widgets land just below and to the right of the originals, or at the top left of the view if the originals are out of sight. They come in selected, so you can drag them straight away.

Copies of widgets that read or drive the board (AnalogIn, Servo, NeoPixel...) come in **switched off**, so two widgets don't fight over one pin. Tick a copy's checkbox to connect it; it keeps its pin.

## Undo and redo

**Edit > Undo** (Cmd+Z) and **Redo** (Shift+Cmd+Z) step back and forward through your changes to the patch: widgets added, deleted, moved or tidied, cables connected or removed, a patch cleared, imported or pulled. NTK keeps the last 100 steps.

Turning a dial or typing a value isn't a step of its own. While you're typing in a field, Cmd+Z undoes your typing instead.

## Cables

- Cables curve out of an outlet and into an inlet.
- **Click a cable** to select it (it turns thicker and blue), then press **Delete** or **Backspace** to remove it. Dragging its inlet end away removes it too.
- While values flow through a cable, it turns **green** and small dots travel along it from outlet to inlet, so you can see what's driving what. (With Reduce Motion turned on in macOS's Accessibility settings, the dots stay still.)

## The grid

The canvas has a grid of faint dots, 20 pixels apart.

- **View > Snap to Grid** (on by default): a dragged widget's top-left corner lands on a dot. Hold **Cmd** while dragging to place it freely.
- New, pasted and duplicated widgets always land on the grid, even with Snap to Grid off.
- **View > Show Dot Grid** hides or shows the dots. Snapping still works with the dots hidden.

## Tidy Up

**Edit > Tidy Up** (Shift+Cmd+T) rearranges the selected widgets by how they're wired. Select the widgets to tidy first (Cmd+A for all of them): only those move, so an arrangement you care about elsewhere in the patch stays as it is.

- Wired widgets are laid out left to right in the direction values flow, inputs on the left and outputs on the right, ordered to keep cables from crossing.
- Separate groups of wired widgets, and unwired widgets, are placed side by side in the order they were in, wrapping to a new row when a row would be wider than the window.
- Everything lands on the grid, and the widgets slide into place so you can see what moved.
- Display boxes stay where they are.

Tidy Up is one step: Cmd+Z puts everything back.

## Align and distribute

For a selection that's only a little untidy, **Edit > Align** lines widgets up without rearranging them:

- **Align Tops** - the selected widgets move up or down to line up with the highest one.
- **Align Left Edges** - they move left or right to line up with the one furthest left.
- **Distribute Horizontally** - the widgets furthest left and right stay put, and the ones between are spaced so the gaps are equal.
- **Distribute Vertically** - the same, top to bottom.

Aligning needs two or more selected widgets, distributing three or more. Each is one undo step.

## Shortcuts

| Shortcut | What it does |
|---|---|
| Cmd+- | Zoom out to the whole patch |
| Cmd+= | Zoom in |
| Cmd+0 | Actual size |
| Double-click | Zoom in there (when zoomed out) |
| Cmd+A | Select all |
| Shift+Cmd+A or Esc | Deselect all |
| Shift-click | Add to or take out of the selection |
| Drag on the background | Select with a box (Shift adds to the selection) |
| Space-drag | Pan |
| Option-drag | Drag out a copy |
| Cmd-drag | Move without snapping to the grid |
| Cmd+D | Duplicate |
| Cmd+X, Cmd+C, Cmd+V | Cut, copy, paste |
| Cmd+Z, Shift+Cmd+Z | Undo, redo |
| Delete or Backspace | Remove the selected widgets or cable |
| Double-click a title bar | Rename the widget |
| Shift+Cmd+T | Tidy Up |
