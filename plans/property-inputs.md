# Property inputs

Status: Text done 2026-12-12 (its X and Y inputs became two property inputs, shared code in `app/scripts/utils/PropertyInputs.js`, old patches' X/Y cables moved by PatchLoader's `renamedInlets`). Image, Video and Audio done 2026-12-12 too (Image: all four inputs + rotation; Video: the three under Play, + volume, x, y, scale, rotation; Audio: the two under Play, + time). Every converted widget, and HTML, lets you drag a body number to change it. HTML keeps its own class-based version (2870aa4). SpeechOut done the same day (two inputs under text: rate, pitch, volume; volume added to the Mac speech helper). Not done: Audio pan.

## Contents

- [The idea](#The-idea)
- [Where it came from](#Where-it-came-from)
- [Candidates](#Candidates)
- [Design](#Design)
- [Shared code](#Shared-code)
- [Old patches](#Old-patches)
- [Docs](#Docs)
- [Order](#Order)
- [Open questions](#Open-questions)

## The idea

A widget has room for about four inputs in its body. Today each has one fixed job (X, Y, opacity, speed...), so a widget can offer only as many controls as it has slots, and every new control costs a slot. With **property inputs**, an input has a **property** menu in the "more" panel instead: the same slot can drive x, y, opacity, scale, color and so on, whichever the patch needs. A widget offers many more controls without growing.

## Where it came from

The HTML widget (2026-12-09) had one input plus fixed X, Y and opacity inputs. It now has four inputs, each with a class and a property menu (width, height, scale, x, y, opacity, bgcolor, text, html). Phil, the same day: "the pattern in this widget could be applied elsewhere as a way to save input slots", e.g. Text's X and Y.

## Candidates

| Widget | Inputs now | With property inputs |
|---|---|---|
| Text | trigger (header), in, X, Y, value | in, value + 2 property inputs: x, y, opacity, font size, color, width, height |
| Image | X, Y, opacity, scale, image | property inputs from the top, defaulting to x, y, opacity, scale (Phil: the top input is a property input defaulting to x); image stays fixed |
| Video | trigger (header), play, speed, time, opacity, next (header) | play + 3 property inputs: speed, time, opacity, x, y, scale, volume |
| Audio | trigger (header), play, volume, speed, next (header) | play + 2 property inputs: volume, speed, pan |

Check each widget's current inputs before starting; the table is from 2026-12-09.

## Design

- **Main inputs:** Image's top input becomes a property input defaulting to x (Phil, 2026-12-09); its image input stays fixed. For Text, Video and Audio, start with the main input fixed (Text's in, Video's and Audio's play); Phil will judge changes to those once he sees the others working.
- **Defaults equal today's inputs.** Text's two property inputs start as x and y, Image's as x, y, opacity and scale, and so on. A new widget looks and behaves as it does now until someone changes a menu.
- **The body shows each input's property**, e.g. `x 120`, the way HTML shows `.elementa 120`. Wiring stays readable without opening the panel; long values are cut off with an ellipsis.
- **The inlet's tooltip** follows the property too (e.g. "x"), not "in 2".
- **One menu per input** in the "more" panel, grouped as HTML's are (input name, then its menu).
- **The same property behaves the same in every widget**: x and y in pixels, opacity 0-100, scale as the widget's existing scale does today. A property a widget can't support isn't in its menu.
- **Each widget's own extras are in its menu too** (Phil, 2026-12-09): Text's font size, color, width and height, Video's volume, Audio's pan, and so on, after the shared properties.
- **Dragging still works** (Phil, 2026-12-09): an element driven by an x or y input can still be dragged by hand; the next input value moves it again.
- **Changing a property** leaves the cable in place; the value now drives the new property. The old property keeps whatever it was last set to.
- **Act on new values only.** Follow HTML's per-input last-value check, because onModelChange runs again with the same changedAttributes() during a nested set (CLAUDE.md), and the last-value store must exist before initialize() sets the defaults.

## Shared code

A small module (e.g. `app/scripts/utils/PropertyInputs.js`) with:

- the list of properties, each with its label, unit and how to apply it to an element (x/y as left/top in pixels, opacity 0-100 to 0-1, scale, color...);
- a template snippet or helper for the property menu, so every widget's menu lists the same names in the same order;
- `apply(element, property, value)`.

HTML's `applyInput()` becomes the first user, then Text, Image, Video, Audio. Standalone patches: the board side doesn't run these widgets (they're screen widgets), so nothing changes there; check `standalone_interpreter` before assuming.

## Old patches

A saved patch stores each widget's inlet list, and setFromModel puts it back. HTML overrides setFromModel to always use its current list; each converted widget needs the same.

- Keep the existing field names (`left`, `top`, `opacity`, `displayWidth`, `speed`...) as the targets of the default property inputs where possible, so a saved cable to "X Position" lands on the input that now defaults to x. If the field names have to change, map the old cable's destinationField to the new input when the patch loads.
- Test with a patch saved before the change, with cables into every old input.

## Docs

Update each widget's `docs/<widget>.md` (and its screenshots) when it changes; the website follows master. One short shared section, or a doc page `property-inputs.md` like `trigger-and-next.md`, that each widget's page links to.

## Order

1. Extract HTML's code into the shared module (HTML keeps working, a good test).
2. Text (Phil's example: x and y become property inputs).
3. Image.
4. Video and Audio.

Each step its own commit, tested with an old patch.

## Open questions

- How many inputs each widget shows (four everywhere, or only as many as it uses): decide once a converted widget is in use (Phil, 2026-12-09).
- Changes to Text's, Video's and Audio's main inputs: Phil to judge after seeing the others working.

Settled 2026-12-09: Image's top input is a property input (default x); widget extras go in the menus; dragging still works.
