# Canvas tidy

**Status:** all three steps BUILT 2026-12-15: Edit > Tidy Up (Shift+Cmd+T, selection only, packs groups to the window, slides), Edit > Align (align tops / left edges, distribute). Phil's idea: a command that cleans up a messy patch. Follows [Snap to Grid](canvas-zoom.md) (built 2026-12-15), and lays widgets out on the same 20px dots.

## Contents

- [Decisions](#decisions)
- [Step 1 Tidy Up](#step-1-tidy-up)
- [Step 2 Show the move](#step-2-show-the-move)
- [Step 3 Align and distribute](#step-3-align-and-distribute)
- [Later](#later)
- [Risks](#risks)

## Decisions

- **A layered layout, by signal flow.** Inputs and sensors on the left, processing in the middle, outputs on the right, the usual way to draw a flow diagram (Sugiyama-style). Written in NTK, not the dagre library: patches are small (tens of widgets), and it avoids a dependency.
- **Only the selection.** Two or more selected widgets move, laid out from where their top-left was. Nothing is tidied without a selection (Cmd+A selects everything), so arrangements someone cares about elsewhere in the patch are never touched unasked (Phil, 2026-12-15).
- **One undo step.** A tidy is an edit like any other.
- **Display boxes stay put.** They're the stage, not the patch.
- **On the grid.** Every card corner lands on a dot, as Snap to Grid places them.

## Step 1 Tidy Up

Edit > Tidy Up (Shift+Cmd+T).

1. **The graph:** the widgets being tidied, and the cables between them (`Patcher.widgetMappings`, source `modelWID` to destination `viewWID`). Hardware mappings (`network:...`) and cables to widgets outside the set are left out.
2. **Separate chains:** the connected groups (two AnalogIn → NeoPixel pairs are two groups). Each is laid out on its own, then the groups are packed in rows like words in a paragraph, keeping their top-to-bottom order. Groups go in reading order (widgets within about half a widget's height count as one row, left to right). They use the fewest rows that fit across the window, wrapping only when a row is too wide: a row of widgets stays a row, and four pairs that don't fit across come out 2 × 2 (Phil, 2026-12-15: first it stacked everything in one column, then picking the most compact block broke up a tidy row).
3. **Loops:** a cable that leads back to a widget already on the path (a feedback loop) is set aside while working out columns, so loops don't break the layout. It's still drawn.
4. **Columns:** a widget's column is the longest chain of cables from a source to it, so everything a widget depends on is left of it.
5. **Order within a column:** the first column keeps the widgets' current top-to-bottom order. Each later column is sorted by the average row of the widgets feeding it (barycenter), then a pass back from right to left by the widgets each one feeds, which removes most crossings.
6. **Spacing:** columns 180px apart (a widget's 148px plus room for cables), rows by each widget's own height plus 40px, so tall widgets don't overlap. Groups 60px apart.
7. **Unwired widgets:** packed after the wired groups, each as a group of one.
8. **Applying it:** each widget moves to its new place and its cables follow, as in a group drag. A toast says how many moved, with Cmd+Z to undo.

## Step 2 Show the move

- Widgets slide to their new places (about 300ms), their cables following, so it's clear what moved. One undo step when they arrive.
- No toolbar button: Phil wants as few UI elements as possible (2026-12-15). Tidy Up stays in the Edit menu with its shortcut.

## Step 3 Align and distribute

For a selection that's only slightly messy: Edit > Align > Align Tops, Align Left Edges (two or more widgets, on the topmost top / leftmost left), Distribute Horizontally, Distribute Vertically (three or more; the outer two stay put, equal gaps between). Widgets slide there, on the grid when Snap to Grid is on. One undo step. No shortcuts or buttons.

## Later

- Keep a widget's place on request (a pin), so tidy works around it.
- Lay out around open "more" panels.
- Tidy only what's in view.

## Risks

- **Taste:** a layout can be correct and still not be how someone thinks about their patch. Undo is the safety net, and selection-only lets people tidy one part.
- **Height changes:** a widget whose "more" panel is open is taller. Step 1 uses the current height, so a closed panel leaves a gap.
