# Button

A button on the screen, for trying a patch with no hardware connected, or as part of a screen-based prototype.

<img src="images/button-body.png" width="156" alt="The Button widget: the trigger port on the left of the title bar and the next port on the right, the off value 0 (highlighted while the button is up) and the on value 1023, and the label field Button Label">

Button puts a clickable button on the NTK canvas. While it's held down, its output is the on value (1023 by default); let go and it goes back to the off value (0). Each press also sends a pulse from its **next** port, which starts widgets such as Scene, Sequence, Audio or SpeechOut - so a whole chain can be built and tried on screen before any hardware is wired up.

## Contents

- [Trying it](#Trying-it)
- [Held or pressed](#Held-or-pressed)
- [Pressing it from another widget](#Pressing-it-from-another-widget)
- [Settings in the more panel](#Settings-in-the-more-panel)
- [Notes](#Notes)

## Trying it

Add a Button and the button itself appears on the canvas, with a small **Drag** handle under it for moving it. Click it and watch the widget's on value light up while you hold it.

## Held or pressed

Button has two outputs for two kinds of use:

- **out** (the outlet in the body) - the on value while the button is held, the off value otherwise. Use it for anything that follows the button: an LED that lights while it's held, [Audio](https://www.netlabtoolkit.org/documentation/widgets/audio/)'s Play, a Gate.
- **next** (the ▸ port on the right of the title bar) - sends 1023 for a fifth of a second on each press, and flashes amber. Use it to start something that should run to its end - a [Scene](https://www.netlabtoolkit.org/documentation/widgets/scene/), a [Sequence](https://www.netlabtoolkit.org/documentation/widgets/sequence/), a [SpeechOut](https://www.netlabtoolkit.org/documentation/widgets/speechout/) - or to step a [Count](https://www.netlabtoolkit.org/documentation/widgets/count/).

The same two outputs are on [DigitalIn](https://www.netlabtoolkit.org/documentation/widgets/digitalin/), so a Button used while building a patch can be swapped for a real button later with the same cables.

## Pressing it from another widget

The **trigger** port (the ▸ on the left of the title bar) works the button without a click: a value rising past 512 presses it, and falling below 512 lets go. Wire a DigitalIn, a Pulse or another Button's **next** into it, and **out**, **next**, on text and send off all behave as for a click.

## Settings in the more panel

<img src="images/button-more.png" width="198" alt="The Button more panel: width 200, height 200, size 30px, an empty on text field showing the on number, and send off checked">

- The **off** and **on** values are the two fields in the widget's body (0 and 1023 by default), and the button's label is the field below them.
- **width** and **height** - the size of the button on the canvas, in pixels.
- **size** - the label's font size, e.g. `30px`.
- **on text** - text to send instead of the on value while the button is held, e.g. a word for a [SpeechOut](https://www.netlabtoolkit.org/documentation/widgets/speechout/) or a [Display](https://www.netlabtoolkit.org/documentation/widgets/display/). The body's on box shows the text in place of the number. Leave it empty to send the on number. Letting go sends the off number, and **next** pulses as before.
- **send off** - checked by default. Uncheck it and letting go sends nothing, so **out** keeps the on value (or text) and the on box stays lit. Each press sends the on value again, even when it hasn't changed - handy for sending the same word to a SpeechOut each time.

## Notes

- A tap on a touch screen counts as one press, the same as a click.
