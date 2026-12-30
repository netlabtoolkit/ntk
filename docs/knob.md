# Knob

A dial on the screen that sends a value as you turn it.

<img src="images/knob.gif" width="570" alt="An animation of Knob wired to an Image's X: turning the big on-canvas dial slides the NTK logo across the screen, then the output range's top is changed to 300 and the logo travels less far">

Knob is a control you turn with the mouse: a large dial on the canvas, and a small copy of it in the widget body. It sends a value from its outlet as you turn it, so you can try out a patch, set a level by hand, or give someone a control to play with on the screen, with no hardware at all.

## Contents

- [How it works](#How-it-works)
- [The output range](#The-output-range)
- [Placing the dial](#Placing-the-dial)
- [Notes](#Notes)
- [Example patches](#Example-patches)

## How it works

<img src="images/knob-body.png" width="152" alt="The Knob widget: the small dial at 600, the output range 0 and 1023, and the outlet on the right">

- **Turn either dial**: the big one on the canvas or the small one in the widget body. They move together.
- **The number in the body** is the value being sent.
- **Wire the outlet** to anything that takes a number: an Image's position, a Servo, an AnalogOut, an IfThen.

Knob has no inlets: it's a control for people, not for other widgets. To move a value automatically, use Tween or Pulse instead.

## The output range

The two fields under the small dial set the range of the output: by default `0` and `1023`. The dial's full turn is spread across that range, so set it to fit what the Knob drives:

- `0` and `180` for a Servo.
- `0` and `255` for an AnalogOut.
- Pixels for an Image's X or Y, e.g. `100` and `500`, as in the animation.

Typing the range the other way round (e.g. `1023` and `0`) makes the value go down as the dial turns up.

## Placing the dial

The big dial starts below the widget. Drag it by the word **Drag** under it to put it wherever you want on the canvas, e.g. next to the picture or video it controls. It stays inside the window.

To show only the dial, for an installation or a demo, use **Show/Hide Widgets** in the left panel: the widgets, cables and the **Drag** label are hidden, and the dial stays, still working.

## Notes

- **The value jumps.** Clicking on the dial sends it straight to that point. To turn it smoothly, press on the dial's current position and drag around the circle.
- The more panel has only the help link: everything else is in the body.
- **In a standalone patch, a Knob stays where it was left** (from 2.0.0-alpha.7). There's no screen on the board to turn it, so it sends the value it showed when you pushed the patch, all the time. Push says which Knobs and what each sends. Turning a Knob on the screen afterwards doesn't change what the board does: turn it, then push again. Boards need firmware from alpha.7 or later for this; older firmware refuses the patch and names the Knob.

## Example patches

- **Knob → Image** (x) — slide a picture across the screen, as in the animation.
- **Knob → AnalogOut** — a dimmer: output range 0-255.
- **Knob → Servo** — point a servo by hand: output range 0-180.
- **Knob → IfThen** — try out a sensor-driven patch before the sensor is wired: the knob stands in for it.
- **Knob → Text** (value) **→ LLM** — set a number in a prompt, e.g. "Write a {value}-word poem".
