# Macro widget

**Status:** build started 2026-12-17 on branch `macros`; steps 1-6 built and test-run 2026-12-17 (step 6: utils/MacroFlatten.js; Push sends the flat patch, Export writes the flat patch plus the patch as made under ntkPatch), plus File > Export Macro / Import Macro (.ntkmacro, a copy as Copy makes it) (5: a Macro In ticked "trigger" / Macro Out ticked "next" is the macro's title-bar port; Make Macro sets them from cables to a trigger / from a next) (Edit > Make Macro, Shift+Cmd+M; Edit > Unpack Macro, Shift+Cmd+U, also an Unpack button in the bar inside a macro). Following the [build plan](#build-plan) below, which replaces the earlier "private copy" design further down. In the [canvas editing order](README.md#canvas-editing-order) (2026-12-01): step 7, last.

Let the user select a group of connected widgets on the canvas and
consolidate them into a single new widget — a subpatch / abstraction in
Max/MSP or Pure Data terms. So complex patches can be organized and
reused as single units rather than staying fully flat / exploded.

This spec is grounded in the actual code (`app/scripts/controllers/Patcher.js`,
`PatchLoader.js`, `views/item/WidgetMulti.js`), not guesses.

**Prerequisites now done (2026-12-17):** multi-select, copy / paste and the socket.io removal (2.0.0-alpha.3) are all built, so macros can start.

## Use cases

Proposed 2026-12-17.

**Hiding the plumbing (the most common reason)**

- **Smoothed sensor:** AnalogIn → Process (scale / smooth) → IfThen threshold, collapsed into one "Light sensor" widget with a value out and a "dark" trigger out. Students reuse it without seeing the maths.
- **Debounced button:** DigitalIn → Gate → Count, so a noisy switch becomes a clean "pressed" pulse.
- **Fade LED:** an inlet goes through Tween into AnalogOut with gamma, so a value in gives a smooth fade out.

**Reusable behaviors (the same thing used several times)**

- **Blinker:** Pulse → Sequence → DigitalOut, with rate and on / off inlets. Drop in three copies for three LEDs.
- **Servo sweep:** Pulse → Tween → Servo, with speed and range as macro inlets. Several copies make simple animatronics.
- **NeoPixel effects:** "breathe", "chase" and "flash on trigger" as a small library of light behaviors.

**AI chains (trigger / next makes these clean)**

- **Voice assistant:** SpeechIn → LLM → SpeechOut, with a trigger in and next out. It works as one "Ask and answer" block.
- **Greeter:** FaceTrack → IfThen → SpeechOut ("hello") with a cooldown, so it doesn't repeat every frame.
- **Gesture to command:** Gesture / PoseRecog → Cases → labeled outlets ("wave", "stop", "point").

**Device and protocol wrappers**

- **Grove kit blocks:** one macro per sensor or actuator in the kit, already set to the right pin and scaling. This fits workshops well.
- **Cloud bridge:** CloudIn / CloudOut paired with formatting (Concat / Process), so two patches on different machines share one value without topic setup.
- **Train scene:** DCC Throttle + Scene + turnout control as a "station stop" block.

**Teaching and sharing**

- **Starter kit:** the teacher ships a library of macros as the vocabulary for a course, and students open them to see how they work inside.
- **Exchange:** students export a macro and classmates paste it into their own patch. Copy / paste already does most of this.
- **Progressive disclosure:** beginners use the closed macro, and advanced users open it and edit the inside.

**Organization (macros as folders)**

- **Grouping a big patch by section:** "inputs", "logic", "outputs", "show". Combined with zoom, a 60-widget installation patch reads like a diagram.

### Questions the use cases raise

- **Library or one-off:** are macros saved to a library, or only exist inside one patch? (The starter kit and Grove blocks want a library.)
- **Shared or independent copies:** does editing one copy update the others? The blinker and Grove blocks argue yes; see [Scope v1 vs v2](#scope-v1-vs-v2).
- **Which controls show outside:** can a knob or button inside appear on the closed macro? Fade and servo sweep want that.
- **Hardware inside a macro:** how does a macro handle pins or device addresses? The Grove blocks need pins you can change per copy, so pin is a likely macro parameter.
- **Standalone export:** a macro should flatten to ordinary widgets so a board can run it, without the board interpreter knowing about macros.

## Build plan

Decided with Phil 2026-12-17. The sections after this one are the earlier design (a macro that rebuilds a private copy of its widgets inside itself); kept for the code notes, but the design here replaces it.

### Design

- **The widgets inside stay ordinary widgets in the patch.** Each one inside a macro carries a `macro` attribute: the wid of the macro it's in. Nothing else about them changes, so save / load, undo, copy / paste, board pins and each widget's own settings all keep working. The patch stays one flat list of widgets and cables.
- **Three new widget types:** `Macro` (the closed box on the canvas), `MacroIn` and `MacroOut` (inside a macro, one per port, like Max's and Pure Data's inlet and outlet objects). A MacroIn passes whatever arrives at its macro's inlet out of its own outlet; a MacroOut passes what arrives at its inlet out of its macro's outlet. Both pass-throughs are a few lines of listener code, not new wiring.
- **Ports:** each MacroIn / MacroOut has a `macroPort` number that stays the same for its life (in1, in2...), so cables to the macro survive reordering. The macro's inlets are listed top to bottom in the order of its MacroIns' positions, labeled with their titles. Adding a MacroIn inside adds an inlet; deleting it removes the inlet and its cables.
- **A separate view (Phil's choice):** double-click a macro's body to go inside. The canvas then shows only that macro's widgets, and a bar at the top shows where you are ("Patch › Light sensor") to click back out; Escape or Cmd+Up also goes back. Each level keeps its own pan and zoom. Nesting (a macro inside a macro) falls out of the same `macro` attribute.
- **Display boxes stay on the stage** whichever level is showing: they're the output.
- **Make Macro** (Edit menu, with a shortcut): the selection moves inside a new macro. Each cable crossing the selection's edge is split in two at a new MacroIn or MacroOut: one per outside source going in (so a source fanning out to several widgets inside is one inlet), and one per inside outlet going out. Cables inside the selection are untouched, and so are pin connections.
- **Standalone export flattens macros:** Push and Export rejoin the split cables and leave out the three pass-through widgets, so the board interpreter never needs to know about them.

### Steps

1. **Widgets and levels:** `Macro`, `MacroIn`, `MacroOut`; the `macro` attribute; showing one level at a time (widgets, cables, pan and zoom), the bar to go back, double-click to go in; new widgets join the level that's showing. Everything that works on "all widgets" (Select All, rubber band, Tidy Up, zoom to fit, overview, free-slot placement) works on the level showing.
2. **Make Macro** from a selection, with undo.
3. **Copy, paste, duplicate and delete:** a macro brings its insides (and theirs, nested); a paste inside a macro lands in it; deleting a macro deletes its insides.
4. **Unpack Macro:** the reverse of Make Macro.
5. **Trigger / next:** a MacroIn / MacroOut can be a header port, so a macro chains like any step ([control flow](control-flow.md)).
6. **Standalone export:** flatten macros for Push and Export.
7. **Docs** (`docs/macro.md`) and an example patch.

Later, from the use cases: a macro library, shared definitions (editing one copy changes all), controls from inside shown on the closed macro, and per-copy settings such as pins.

## Key finding that makes this tractable

Every widget's `ins` / `outs` are copied onto its **model instance** at
construction (`WidgetMulti.js`'s `initialize()`:
`_.extend(options, {ins: this.ins}); _.extend(options, {outs: this.outs});`),
and every widget's inlet / outlet markup binds to `widget:ins` /
`widget:outs` (the model's own copy) via `rv-each-inlet` /
`rv-each-outlet` in `template.js` — not a hardcoded class-level constant.

So a Macro widget **can** have a different number of inlets / outlets per
instance depending on what that specific macro exposes, and the existing
drag-to-connect cable UI should work on it without new plumbing. This was
the biggest open question and it's already supported.

## What has to be built

1. **[Multi-select on the canvas](multi-select.md)** — confirmed via
   search that this doesn't exist at all (no `rubberband` / `multiselect`
   / `shiftKey` / `selectedWidgets` anywhere in `app/scripts`). A real
   prerequisite, broken out into its own spec.
2. **"Consolidate into Macro" action** — given a selection, capture the
   selected widgets' full state + the cables *between* them. This is the
   same `{widgets, mappings}` JSON shape whole patches already use
   (`Patcher.js`'s `savePatch` / `PatchLoader.js`'s `loadJSON`) — no new
   serialization format, just applied to a subset. Then a review step:
   pick which internal ports (things connected to something *outside* the
   selection, or left dangling) get "promoted" to the macro's own
   external inlets / outlets, with labels.
3. **A new generic `Macro` widget type** whose model stores the captured
   `{widgets, mappings}` blob plus the port-promotion map as plain model
   attributes — same pattern as Gesture's per-slot recorded templates, so
   it round-trips through save / load for free. At construction it
   reconstructs its internal widget graph using the same
   `addFunction` / `mapFunction` machinery `PatchLoader.loadJSON` already
   uses for top-level patches (`views/composite/Widgets.js` collection +
   `Patcher.Controller`'s `onExternalAddWidget` / `mapToModel`) —
   recursively, scoped inside one widget instance instead of the whole
   canvas.

   Setting one of the macro's own `in<n>` model attributes needs to
   propagate to the right internal widget's field, and internal widget
   output changes need to propagate back out to the macro's own `out<n>`
   attributes. **This nested signal-chain wiring is the single biggest
   unknown** in the whole feature — everything else has a direct,
   already-working precedent elsewhere; this doesn't.
4. **A way to look inside an existing macro** — some overlay or zoomed
   sub-canvas showing the internal widgets. Real UI surface, not free
   (every widget's UI is self-contained within its own small fixed body,
   per `CLAUDE.md`'s widget design principles).

**Control ports (added 2026-11-05):** if widgets get header `start` /
`done` ports ([control flow](control-flow.md)), the review step should
offer the inner chain's first `start` and last `done` as the macro's own
header ports. A macro with both is a reusable behavior that chains like
any other step - Delft's SubGraph, with its Start and Exit.

## Scope: v1 vs v2

**v1 (recommended first cut):** each macro *instance* independently
carries its own internal patch — create one from a selection (like
Gesture's per-instance recorded gestures, not a shared definition). No
reusable macro *type* you can stamp out multiple copies of yet. To
"duplicate" a macro, copy its own saved model data like any widget's
config.

**v2 (bigger, later):** a true reusable component — drop multiple
instances of "the same" macro, edit one definition and have it propagate
to all instances (or explicitly not, like Pd abstractions vs. Max
bpatchers — a real design choice itself). This resembles a user-authored
widget *type*, closer in scope to "Creating a New Widget" than to a
normal widget feature. A wholly separate future project, not a v1.1.

## The distinct wiring systems this touches

Traced through the actual code when scoping how deep the cable-rewiring
work goes. Five separate systems, in priority order for Macro:

1. **`Patcher.js`'s `mapToModel` / `removeMapping` / `widgetMappings` —
   the real wiring graph.** A flat array of `{viewWID, modelWID, map:
   {sourceField, destinationField}, offsets}`. The actual API surface
   Macro's "promote to external port" step has to call into: reading
   which of a selection's mappings cross the group boundary vs. stay
   internal, then rewriting the boundary ones to point at the macro's own
   inlets / outlets.
2. **`CableManager` (`bower_components/cable-manager`) — purely visual.**
   Draws / drags / removes on-screen cables via
   `window.app.cableManager.createConnection(...)` (called from
   `mapToModel`). Doesn't carry data. Macro needs this to hide internal
   cables (collapsed inside the box) and redraw external ones at the
   boundary.
3. **Direct Backbone model listeners (`view.addInputMap`, in
   `WidgetMulti.js`) — same-tab value propagation**, no socket.io. This
   is where each connection's `SignalChainFunctions` /
   `SignalChainClasses` (scale, invert, smoothing, `limitRange`) actually
   run. **This is "the single biggest unknown" concretely:** when a
   boundary cable gets rewired into / out of the macro, whatever
   per-connection transform was configured on the original mapping has to
   survive the rewrite rather than silently reset to defaults.
4. **socket.io (`SocketAdapter.js` / `nlMultiClientSync.js`) —
   cross-process sync only.** Re-broadcasts the same mapping / model
   changes from #1 / #3 to a second connected client or a driving
   hardware server. **Going away entirely** — see
   [socketio-removal.md](socketio-removal.md). Once the loopback server
   is replaced with Electron IPC, there's only ever one process, so
   there's no cross-process mapping sync to get right at all. Macro's
   build order can assume #4 simply doesn't exist.
5. **Hardware model mapping** (`ArduinoModel.js` / `NetworkModel.js`,
   `modelType:server`-style `modelWID` strings — the `else` branch in
   `mapToModel` when a widget maps directly to a pin). Edge case worth
   explicitly testing: if a macro contains a widget wired directly to
   hardware, that hardware mapping needs to be preserved / exposed
   correctly too.

**Recommended reading order when build starts:** #1 and #3 first (the
real rewrite logic and where settings could silently get lost), #2 as the
necessary visual follow-through, #5 as an explicit test case. #4 is gone
by the time this starts.
