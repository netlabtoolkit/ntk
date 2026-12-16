# Multi-select

**Status:** BUILT 2026-12-14 (selection, rubber band on Shift-drag - a plain drag since 2026-12-16, with Space-drag to pan - group drag/delete, group Duplicate with inner cables). Copy/cut/paste/select-all via the system clipboard BUILT 2026-12-14 too. A copy keeps its pin mapping, switched off: ticking alone did NOT recreate a dropped mapping, contrary to the hardware note below. Build-order step 3 (after the
wiring rebuild, before [Macro](macro-widget.md)).
In the [canvas editing order](README.md#canvas-editing-order) (2026-12-01): steps 2-4 (Duplicate and undo, multi-select, copy / paste).

Let the user select multiple widgets on the patch canvas at once
(rubber-band drag-select + shift-click), then move, delete, or copy and
paste them as a group (see [Copy and paste](#copy-and-paste)). Originally scoped as a [Macro](macro-widget.md) prerequisite — you
need a selection to consolidate into a macro — but independently useful
for general patch editing: rearranging complex patches, bulk-deleting a
group.

Grounded in the actual code (`views/composite/Widgets.js`,
`views/item/WidgetMulti.js`). There is currently **zero** existing
scaffolding: no click handler on the canvas background at all
(`Widgets.js`'s composite view has an empty `events: {}`), and each
widget is its own fully independent jQuery UI `draggable()` instance with
no shared / group concept.

## What's needed

1. **A selection-tracking layer** — nothing like this exists. A small new
   piece (could live on `Patcher.Controller`, which already tracks
   `this.widgets`) holding "which widget views are currently selected,"
   plus a CSS class (e.g. `.selected`) toggled on each selected widget's
   root element for a visible highlight.
2. **Rubber-band select** — mousedown-drag starting on *empty* canvas
   background (not on a widget) draws a temporary selection rectangle; on
   mouseup, any widget whose position + size intersects it gets selected.
   Straightforward geometry, but genuinely new — the canvas background
   has no mouse handling today.
3. **Shift-click to toggle** — click a widget's title bar while holding
   Shift to add / remove it from the selection without disturbing the
   rest. Needs care distinguishing this from jQuery UI draggable's own
   mousedown handling on the same element (`handle: '.dragHandle'`) —
   check `e.shiftKey` before drag-start and short-circuit into a toggle.
4. **Group drag — the one genuinely tricky part.** Right now, dragging a
   widget calls a private `updateCables` closure (inside `makeDraggable`
   in `WidgetMulti.js`) that updates *only that widget's*
   `offsetLeft` / `offsetTop` and *its own* attached cables — completely
   self-contained, no awareness of other widgets. Moving a selection
   together means: when any selected widget's `drag` event fires, compute
   the delta from drag-start and apply that same delta to every *other*
   selected widget's position (and re-run their own cable-update logic).
   That per-widget cable-update logic is currently a private closure, not
   a reusable method — it'd need pulling out into something callable from
   outside a single widget's own drag handler.
5. **Group delete** — a keyboard shortcut (Delete / Backspace) removing
   all selected widgets at once. Straightforward once selection-tracking
   exists, since each widget has its own `removeWidget` method.
6. **Clicking empty canvas clears the selection** — standard convention,
   cheap once rubber-band's background-click handling exists anyway.

## Copy and paste

Asked for 2026-11-27, while tidying five Text widgets that had been
placed below the window: infinite canvas, select, and copy/paste were
named together as the fix for that kind of mess. Copy a selection of
widgets **with the cables between them**, and paste it as new widgets.

**Mostly existing machinery.** A paste is a small patch load into the
current patch:

- **What to copy:** each selected widget's model, exactly as Save writes
  it (`savePatch` → `widgetModels`), plus the entries from
  `widgetMappings` whose **both** ends are in the selection. A cable is
  `{modelWID, viewWID, map, offsets}` (source widget id, destination
  widget id, which outlet → which inlet), so "inside the selection" is a
  check on two ids. Cables to widgets outside the selection are dropped.
  Hardware mappings (`modelWID` like `network:ntk-device.local:3030`)
  aren't widget-to-widget cables; see the hardware note below.
- **Pasting:** `PatchLoader.loadJSON` already creates widgets from saved
  JSON (`addFunction(typeID, true, wid)` then `setFromModel`) and then
  restores cables by matching ids. Paste needs the same with **new** ids:
  give each copied widget a fresh `wid` (as `updateLargestCID` does for
  loads, so ids can't collide - the widget-ID collision bug of 2026-09-19
  is the warning here), rewrite each copied cable's `modelWID` /
  `viewWID` through that old → new table, and offset every position.
  Pull the shared part out of `loadJSON` rather than copying it; it
  currently assumes it is loading a whole patch into an empty canvas.
- **Where it lands:** offset from the originals (e.g. 20 px right and
  down, more on repeated pastes so copies don't stack exactly), or at
  the mouse. Widgets with an on-canvas element (Image, Video, Text,
  Knob, Button) have a second position (`left` / `top`) that moves by
  the same amount.
- **After pasting,** the new widgets become the selection, so they can
  be dragged straight away.

**Keys:** Cmd/Ctrl+C, V, X (cut = copy + group delete), and Cmd/Ctrl+D
for duplicate (copy + paste in one). Only when focus isn't in a text
field: every widget has text inputs, and Cmd+C there must stay a normal
text copy. (Keyboard widget note: it hears all keydowns on the page, so
these keys reach it too - harmless, but worth knowing.)

**The clipboard:** put the copied JSON on the system clipboard as text
(Electron's `clipboard`, or `navigator.clipboard`), not only in memory.
Then a selection can be pasted into a different patch, or after
reopening NTK, and a group of widgets can be shared as text (an
"example snippet"). Paste checks the text looks like an NTK selection
(a marker field, e.g. `{"ntkSelection": 1, widgets, mappings}`) before
using it, and ignores the clipboard otherwise.

**Hardware widgets.** A copy of an AnalogOut / Servo / DigitalOut / NeoPixel
etc. would drive the same pin as the original. Paste them with their
send checkbox **unticked** (`active` / `activeOut` false), so nothing
changes on the board until the user sets a pin and ticks it; ticking
re-creates the hardware mapping the normal way (`onModelChange`'s
inactive-models path). Input widgets (AnalogIn, DigitalIn, GroveIn,
Encoder) reading the same pin twice is harmless, but unticked is the
consistent rule. Network widgets (CloudIn/Out, OSCIn/Out) likewise.

**Undo:** NTK has no undo, so a paste can only be taken back by deleting
the pasted widgets. Because they arrive selected, Delete removes them in
one go - good enough for v1. A general undo is its own project.

**Order.** Copy/paste of a whole selection needs the selection layer
above. But a single-widget **Duplicate** (Cmd+D on the widget last
clicked, or a menu item) needs none of it, and could ship first: it
exercises the copy → new-ids → paste path on the simplest case, and is
useful on its own (a second AnalogIn set up the same way, another LED).

**Open questions:** whether pasting into another patch should keep
cables to widgets that exist in *both* (no - drop anything outside the
copied set, it's predictable); and whether a pasted widget should keep
a custom title (yes - it's part of its model).
