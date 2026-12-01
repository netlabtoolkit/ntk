# Boolean

Combine up to four on-or-off conditions: true when all of them are on, or when any one is.

<img src="images/boolean-patch.png" width="720" alt="An AnalogIn at 800 and a DigitalIn at 1023 wired into Boolean's first two inlets, set to all; both are above 512, so Boolean sends its true value, 1023, highlighted, to a DigitalOut on D11 whose LED is lit">

Boolean looks at up to four inputs and asks one question about them: are they **all** high, or is **any** one of them high? It sends one value when the answer is yes and another when it's no. Use it for "the light is on *and* the button is pressed", or "the door is open *or* someone is near".

## Contents

- [How it works](#How-it-works)
- [All and any](#All-and-any)
- [Settings in the more panel](#Settings-in-the-more-panel)
- [Notes](#Notes)
- [Example patches](#Example-patches)

## How it works

- **Wire up to four values into the inlets.** Their values are shown down the left of the body; `--` means nothing is wired in.
- **Choose all or any** in the menu in the body.
- **Set the two outputs** in the boxes at the top right: the left one is sent when the answer is no (0 by default), the right one when it's yes (1023). Type in either to change it.
- **The box being sent is highlighted** in orange.

An input counts as **high** when it's at or above the **threshold** (512 by default), and **low** when it's below.

Boolean works in standalone patches pushed to the board, too.

## All and any

- **all** — yes when every wired input is high. One low input makes it no. Use it for "this *and* that".
- **any** — yes when at least one wired input is high. Use it for "this *or* that".

Inputs with nothing wired in are left out, so with two inputs wired, **all** means both of those two. In the picture both inputs are high (800 and 1023), so **all** is yes and the LED is on.

For anything more complicated, such as "this and not that", chain widgets: put an IfThen with its outputs swapped in front of an input to turn it the other way round, or feed one Boolean into another.

## Settings in the more panel

- **threshold** — the value at or above which an input counts as high, 512 by default.

## Notes

- **Changing all/any or the threshold** takes effect the next time an input changes.
- **It's always no with all.** One of the wired inputs is low: check the numbers down the left. An input that never goes above 512, such as an AnalogIn with a narrow output range, never counts as high.
- **Text isn't a value here.** An input sending text, not a number, is treated as not wired. To test text, use IfThen in Text Input mode first.

## Example patches

- **AnalogIn (light sensor) + DigitalIn (button) → Boolean (all) → DigitalOut** — the LED comes on only when it's light *and* the button is pressed, as in the picture.
- **DigitalIn (door switch) + AnalogIn (distance sensor) → Boolean (any) → Audio** — a sound plays when the door opens *or* someone comes close.
- **FaceTrack (faces) → IfThen + Keyboard → Boolean (all) → SpeechOut** — speak only when someone is in view *and* a key is held.
- **Boolean → Count** — count the moments when all the conditions were met.
