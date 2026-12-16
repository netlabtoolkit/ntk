# Canvas zoom

**Status:** steps 1 and 2 BUILT 2026-12-15 (stage layer + eye button; zoom to fit with CSS `zoom`, Cmd+- / Cmd+= / Cmd+0, magnifier button, double-click to zoom in, saved with the patch). Also built alongside: View > Show Dot Grid, Option-drag to copy, View > Snap to Grid (card corner on the dots, Cmd-drag moves freely). Step 3 (readable titles when zoomed out) not started. Replaces the open-ended zoom half of [infinite canvas](infinite-canvas.md) with a single zoomed-out view that fits the whole patch. Step 6 in the [canvas editing order](README.md#canvas-editing-order).

## Contents

- [Decisions](#decisions)
- [Step 1 Stage layer](#step-1-stage-layer)
- [Step 2 Zoom to fit](#step-2-zoom-to-fit)
- [Step 3 Readability](#step-3-readability)
- [Later](#later)
- [Risks](#risks)

## Decisions

Agreed with Phil, 2026-12-15:

- **Zoom out fits the whole patch, toggled.** The scale is whatever fits every widget in the window, clamped between 25% and 50%. Zooming out always visibly shrinks the patch (never above 50%), and a huge patch stops at 25% (below that widgets are just dots), with the rest reached by panning. There's no pinch, no smooth zoom and no zoom-around-the-cursor maths.
- **Two states only, 100% and zoomed out.** Zoomed out, you can pan, select, drag, delete, cut, copy, paste and Duplicate. Widget controls (knobs, buttons, fields, more panels, tooltips) are inert. Double-click a spot to zoom back in centered there.
- **Display boxes don't zoom.** Text, Image, Video and HTML display boxes are the stage, the output people look at. They stay full size and fixed on screen.
- **The stage can be hidden.** Full-size boxes would cover the half-size patch, so the stage hides automatically while zoomed out. A toolbar button also shows or hides it at any zoom, including 100%, where boxes already cover widgets today.

## Step 1 Stage layer

Build this first and try it on its own before any zoom code. It's useful without zoom.

**The stage layer:**

- Add a `.stage` element inside `#patcherRegion`, alongside `.widgets` rather than inside it. Inside `#patcherRegion` keeps boxes visible in fullscreen. Outside `.widgets` keeps them out of whatever gets scaled.
- Move each widget's `.detachedEl` into `.stage` on render. Today Image, Video and HTML set `position: fixed` on a box that stays inside the widget, and Text appends its box to `.widgets` (`Text.js:226`).
- Remove the box with its widget, including on Clear Patch, Import, undo restores and cut.
- Keep the [z-index contract](../app/styles/Widget.scss): Text's box sits at 30, above widgets (4) and drags (20), below the toolbar (100).
- Check that dragging a box, Text's resize handles, the link highlight (`.detachedEl.linkHighlight`) and Video/camera boxes still work once moved.

**The stage toggle:**

- Add a toolbar button (an eye icon, labelled Stage) that toggles a `stageHidden` class on `#patcherRegion`. One CSS rule hides `.stage`.
- Each widget's own setting (Text's saved `displayVisible`) is untouched. The global toggle only overrides it while it's on.
- Save it with the patch next to `view`, as `view.stage: false`, so a patch reopens the way it was left. Undo ignores it, like the pan position.
- The button shows its state, pressed when the stage is hidden, per the "show what's happening" rule.
- Hidden boxes keep updating, so they're current when shown again. Only video decoding might be worth pausing; measure first.

**Try it:** with Phil's patch, check that hiding and showing is instant, boxes come back where they were, and nothing on the stage reacts to clicks while it's hidden.

## Step 2 Zoom to fit

**Toggle:** Cmd+- zooms out and Cmd+0 zooms back in, from the View menu in `electronApp.js`, replacing Electron's own page zoom so the toolbar never scales. Add a toolbar button too.

**Scaling, trial first:** spend an hour comparing CSS `zoom` against `transform: scale()` on `.widgets`:

- Since Chrome 128, `zoom` is standardized, and `getBoundingClientRect` and layout include it. jQuery UI dragging and cable ends might then need little or no correction.
- `transform` is the classic route. Every mouse-to-canvas conversion needs dividing by the scale, and `position: fixed` inside it breaks (hence step 1).
- Panning must keep working zoomed out (background drag, two-finger scroll, the go-to-start button). With `zoom` the scroll area shrinks with the layout on its own. With `transform` it stays full size, so the grow-only margin would have to be resized by hand.
- Pick whichever needs fewer corrections, and write the conversion once as `Patcher.toCanvas(x, y)` / `toScreen(x, y)`.

**Fitting:** measure the bounding box of all widgets (cables lie between them), scale = min(window width / box width, window height / box height), clamped to 25%-50%, then scroll so the box is centered (or its top left is in view, if it's still bigger than the window at 25%). Builds on `showOverview`, which already finds the top-left widget. The scale is recomputed on each zoom out, so it follows the patch as it grows.

**Mouse maths to correct (divide by the current scale, never a hardcoded factor):**

- Widget dragging (jQuery UI draggable: rescale `ui.position` in `drag`) and the auto-scroll at the edges.
- Group drag (`groupDragStart/Move/End`) and rubber-band selection.
- Cables: the ends from `offset()`/`getBoundingClientRect()`, the cable being dragged from an outlet, and the 12px click target.
- Paste "into view" placement and `showOverview` (the existing toolbar button that scrolls back to the patch's top-left widget; it doesn't zoom - consider renaming its tooltip "Go to start" to avoid confusion with zooming out).
- The dot grid's spacing.

**Zoomed-out behaviour:**

- A transparent shield over the widget bodies while zoomed out, so their own mouse handlers never fire. Drag and selection go through the shield.
- Double-click on the shield or background: zoom in centered on that point.
- Toggling keeps the point under the mouse (or the window's center) in place.
- The stage is hidden on zoom out and comes back on zoom in, unless the toolbar toggle is on.

**Saving:** `view.zoomedOut: true` with the patch (the scale is recomputed on load, since the window size may differ). Undo ignores it.

## Step 3 Readability

At 50% a widget is about 47×55 px and its title about 6 px; at 25%, about 24×28 px.

- Enlarge widget titles while zoomed out (CSS on `.zoomedOut`), so names stay readable.
- Keep the running glow, trigger/next ports and cable flow visible. They're how a patch reads from far away.
- Decide after trying it whether anything else needs a zoomed-out style.

## Later

- More zoom levels or smooth pinch zoom, only if the two states turn out to be too limited.
- Semantic zoom ([infinite canvas](infinite-canvas.md)): show only the title, ports and glow when far out.
- Editing controls while zoomed out, if arrange-only feels too restrictive.

## Risks

- **jQuery UI under a scale:** known offset bugs. The trial in step 2 is there to find out how much correction is needed.
- **Moved display boxes:** anything that looks for a box inside its widget (`this.$('.detachedEl')`) stops finding it once it moves to `.stage`. Each of Text, Image, Video and HTML has to keep its own reference.
- **Cable ends after toggling:** cables must be redrawn once after the scale changes, the same way they are after a pan.
