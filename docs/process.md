# Process

Reshape a value between widgets: change its range, reverse it, smooth it, ease it, or do math on it.

<img src="images/process-patch.png" width="580" alt="FaceTrack's x outlet, at 300, wired into a Process with inv on and its output range set to 0 and 180, which sends 127 to a Servo on pin D6">

Process sits between two widgets and changes the value passing through. It's the same toolkit AnalogIn has for a sensor (output range, **inv**, **smo** and **eas**), plus simple math, for a value that comes from anywhere: FaceTrack, a Knob, CloudIn, OSCIn, a Tween.

In the patch above, FaceTrack's **x** (where your face is across the camera image, 0 to 1023) goes through Process, which reverses it and turns it into an angle from 0 to 180 for a Servo, so the servo turns to follow your face.

## Contents

- [How it works](#How-it-works)
- [The output range](#The-output-range)
- [inv smo and eas](#inv-smo-and-eas)
- [Number from text](#Number-from-text)
- [Math](#Math)
- [Settings in the more panel](#Settings-in-the-more-panel)
- [Notes](#Notes)
- [Example patches](#Example-patches)

## How it works

<img src="images/process-body.png" width="152" alt="The Process widget: the inlet on the left, the dial showing the input 300 and the output 127, the output range 0 and 180, inv highlighted, smo and eas, and the outlet on the right">

- **Wire a value into the inlet**, and wire the outlet on to where it's going.
- **The two numbers in the dial** are the input (the small one) and the output (the large one).
- **Turn the dial** to try the patch without the widget feeding it.
- **The two fields under the dial** set the output range, and the buttons under them turn on **inv**, **smo** and **eas**.

Process works in standalone patches pushed to the board, too.

## The output range

The two fields under the dial set the range of the output: by default `0` and `1023`, the same as the input. Change them to fit where the value is going:

- `0` and `180` for a Servo's angle, as in the picture.
- `0` and `255` for an AnalogOut.
- `0` and `100` for an Image's opacity.

The output is spread evenly across the range: with `0` and `180`, an input of 512 gives 90. Typing the range the other way round (e.g. `180` and `0`) reverses it.

## inv smo and eas

The three buttons under the range change how the output behaves. Each is grey when off and highlighted when on.

- **inv** (invert) — reverses the output, so a rising input gives a falling output. In the picture it makes the servo turn the same way as your face moves, since the camera image isn't a mirror.
- **smo** (smoothing) — steadies a jittery value. A value sitting still stops flickering, while a real change still comes through quickly. How strong it is is set by **smooth** in the more panel.
- **eas** (easing) — makes the output glide to each new value instead of jumping, fast at first and slowing as it arrives. Good for anything that moves on the screen or a servo that shouldn't snap. How slow it is is set by **ease** in the more panel.

## Number from text

Turn on **text: number in it** in the more panel when the input is text with a number inside it, such as `temp: 21.5 C` from CloudIn, OSCIn, an LLM or SpeechIn. Process uses the first number it finds (21.5) and everything else works on that number. Text with no number in it keeps the last number found. A plain number goes straight through, so it's safe to leave on.

The top number in the dial shows the start of the text as it arrives (`test200` shows as `test2…`), and the big number under it the number Process took from it. Hover over the top number to see the whole text.

It reads `-3`, `+7`, `21.5` and `.5`. A comma ends the number: `1,234` gives 1, and `21,5` gives 21.

## Math

The **math** menu in the more panel adds, subtracts, multiplies or divides the input by the number beside it, e.g. `* 2` or `+ 100`. It's **none** to start with.

Math happens first (after **number from text**), before the range and the buttons, so it works on the value as it arrives. For example, with `/ 4` an input of 1000 becomes 250, and that 250 then goes through the output range. Dividing by 0 is ignored.

## Settings in the more panel

<img src="images/process-more.png" width="192" alt="The Process more panel: text number in it unchecked, math none with 0, input range min 0 and max 1023, ease 30 and smooth 250">

- **text: number in it** — use the first number in a text input (see **Number from text**). Off by default.
- **math** — an operation and a number to apply to the input (see **Math**).
- **input range min / max** — the part of the input to use, 0 and 1023 by default. If what's feeding Process only moves between, say, 200 and 800, set `200` and `800` so that part fills the whole output range. For a widget that sends something other than 0-1023, set its real range, e.g. `0` and `5` for FaceTrack's **faces**.
- **ease** — how slowly **eas** glides, 30 by default. Higher is slower.
- **smooth** — how strongly **smo** steadies the value, 250 by default. Higher is steadier, but small, slow changes take longer to come through. Above 250 it also ignores small changes altogether: every 50 more ignores about 0.1% more of the output range (400 ignores changes of about 3 on 0–1023).

## Notes

- **The output goes past the output range.** It does if the input goes outside the **input range**, or math pushes it outside: the input range isn't a limit. Widen the input range to cover what actually arrives.
- **inv with an output range that doesn't start at 0.** inv flips the output against the top of the range, so with a range of `100` to `500` it runs from 400 down to 0. To reverse a range like that, type it the other way round (`500` and `100`) and leave inv off.
- **The output lags behind.** **eas** or **smo** is on; lower **ease** or **smooth**, or turn them off.

## Example patches

- **FaceTrack (x) → Process → Servo** — a head that follows your face, as in the picture: **inv** on, output range 0-180.
- **Knob → Process → AnalogOut** — a dimmer: output range 0-255.
- **CloudIn → Process → Servo** — a dial that shows a value from the internet, with **smo** and **eas** on so it moves calmly.
- **SpeechIn → Process → Servo** — say "turn to 90" and the servo turns to 90 degrees: **text: number in it** on, input and output range both 0-180.
- **Tween → Process → Image** (X) — the same animation, stretched across a different part of the screen.
- **FaceTrack (faces) → Process → AnalogOut** — an LED that gets brighter the more people are in view: input range 0-5, output range 0-255.
