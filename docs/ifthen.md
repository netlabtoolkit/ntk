# IfThen

Send one value when a condition is true and another when it's false.

<img src="images/ifthen-demo.gif" width="580" alt="An animation of IfThen: an AnalogIn's dial is turned past 512 and IfThen makes the NTK logo appear, then the compare value is changed to 800 and the operator to less than, changing when the logo shows">

IfThen is how a patch makes decisions. It checks each value that comes in against a condition, such as "more than 512" or "contains hello", and sends out one value while the condition is true and another while it's false. Use it to turn a sensor reading into on and off, to react when someone comes close, or to respond to particular words.

It works on numbers (from a sensor, a knob or another widget) or on text (from SpeechIn, an LLM, a Text widget).

## Contents

- [How it works](#How-it-works)
- [Numbers](#Numbers)
- [Text](#Text)
- [Wait times](#Wait-times)
- [Settings in the more panel](#Settings-in-the-more-panel)
- [Standalone patches](#Standalone-patches)
- [Notes](#Notes)
- [Example patches](#Example-patches)

## How it works

<img src="images/ifthen-body.png" width="152" alt="The IfThen widget: the inlet on the left, the input 700, the false value 0 and the true value 1023 with the true value highlighted, IF greater than 512, and the Numeric Input and Text Input choices">

- **Wire a value into the inlet.** The body shows it at the top left.
- **Set the condition** in the IF row: an operator and a value to compare with. A new IfThen is set to `IF > 512`.
- **Set the two outputs** in the boxes at the top right: the left box is sent while the condition is false (0 by default), the right box while it's true (1023 by default). Type in either one to change it.
- **The box being sent is highlighted** in orange, so you can see at a glance which way the condition went.

Choose **Numeric Input** or **Text Input** at the bottom of the body for numbers or text. Each keeps its own settings, so you can switch back and forth without losing them.

## Numbers

With **Numeric Input**, the operator menu has three choices:

- **>** — true when the input is more than the compare value. Exactly equal counts as false: with `> 512`, 512 is false and 513 is true.
- **<** — true when the input is less than the compare value.
- **~=** — true when the input is near the compare value, within the **~= range** set in the more panel. The range is the whole width of the band, centred on the compare value: the default of 150 means 75 either side, so `~= 512` is true from 437 to 587.

The condition is checked again whenever anything changes, so editing the compare value or the operator updates the output straight away.

## Text

With **Text Input**, the input is compared with the **text comparison string** in the more panel (`Hello world` to start with). Capitals and spaces at the ends don't matter. The operator menu has three choices:

- **equals** — true when the input is exactly the comparison string.
- **contains** — true when the input contains any of the comma-separated phrases in the comparison string. With `hello, hi, hey`, an input of "well hello there" is true.
- **part** — the other way round: true when the input is found inside the comparison string. With `the quick brown fox`, an input of "brown" is true.

The two output boxes work the same as with numbers.

## Wait times

**wait true** and **wait false** in the more panel (in milliseconds, 0 by default) make IfThen wait before changing its output, so a jittery sensor or a brief blip doesn't make it flicker:

- **wait true** — the condition has to stay true this long before the output changes to the true value.
- **wait false** — the condition has to stay false this long before the output changes back.

While it's waiting, the output stays where it was and the box it's about to change to blinks. If the condition flips back before the time is up, the wait is cancelled and nothing changes.

## Settings in the more panel

<img src="images/ifthen-more.png" width="192" alt="The IfThen more panel: ~= range 150, wait true 0 and wait false 0">

With **Numeric Input**:

- **~= range** — the width of the band for the **~=** operator, 150 by default (see **Numbers**).
- **wait true** — milliseconds the condition must stay true before the output changes (see **Wait times**).
- **wait false** — milliseconds the condition must stay false before the output changes back.

With **Text Input**:

- **text comparison string** — the text to compare with, or comma-separated phrases for **contains**.

## Standalone patches

IfThen works in a patch pushed to the board, with the same condition, outputs and wait times, whether or not NTK is connected.

## Notes

- **It's true at exactly the compare value when I expected false (or the other way round).** **>** and **<** don't include the compare value itself. To include it, move the compare value by one, e.g. `> 511`.
- **The output flickers when the input is near the compare value.** Set **wait true** and **wait false** to a few hundred milliseconds, or turn on **smo** on the AnalogIn feeding it.
- **contains is always true.** The comparison string probably ends with a comma, or has two commas in a row, which makes an empty phrase, and every input contains that. Remove the extra comma.
- **The body shows only the start of the text.** It shows the first 8 characters; hover over it to see the whole input.
- **The output boxes show 1023 and 0 but what's wired to IfThen needs a different range.** Type the values it needs into the boxes, e.g. `255` for an AnalogOut, `180` for a Servo, or `100` for an Image's opacity, as in the animation above.

## Example patches

- **AnalogIn (light sensor) → IfThen → DigitalOut** — a night light: with **inv** on the AnalogIn, the LED comes on when it's dark.
- **AnalogIn (knob) → IfThen → Image** (Opacity) — as in the animation: the picture appears when the knob passes halfway. Set the true value to 100.
- **AnalogIn → IfThen (~=) → DigitalOut** — something switches on only while a reading stays inside a band.
- **SpeechIn → IfThen (Text Input, contains) → SpeechOut** — reply only when a spoken phrase contains one of your trigger words.
- **FaceTrack (faces) → IfThen (> 0)** — true for as long as anyone is in front of the camera.
- **IfThen → IfThen** — chain conditions together for simple step-by-step logic.
