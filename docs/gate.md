# Gate

Switch between two values: send one while a control input is high and the other while it's low.

<img src="images/gate-patch.png" width="720" alt="A DigitalIn at 1023 wired into Gate's first inlet and an AnalogIn sending 179 into its third; the gate is high, so Gate sends its true value, 179, highlighted, to an AnalogOut on D7">

Gate is a switch with three inlets. The first one, the **gate**, decides which of two values goes out: the **true** value while the gate is high, the **false** value while it's low. Each of those can be a number typed in the box, or a live value wired in. Use it to let a knob work only while a switch is on, to choose between two sensors, or to replace a value with a fixed one at certain times.

## Contents

- [How it works](#How-it-works)
- [Wiring the two values](#Wiring-the-two-values)
- [Settings in the more panel](#Settings-in-the-more-panel)
- [Notes](#Notes)
- [Example patches](#Example-patches)

## How it works

- **Wire the control into the first inlet** (gate). At or above the **threshold** (512 by default) the gate is high; below it, low.
- **The boxes at the top right** are the two values: the left one is sent while the gate is low (0 by default), the right one while it's high (1023).
- **The box being sent is highlighted** in orange, and its value goes out of the outlet.
- **The left of the body** shows the three inputs: the gate, the false value and the true value. `--` means nothing is wired in.

Gate works in standalone patches pushed to the board, too.

## Wiring the two values

The second inlet is the **false** value and the third the **true** value. Wire a value into either one and it replaces that box's number, live: the box shows the incoming value and Gate sends it while that side is chosen.

In the picture, a switch (DigitalIn) is on the gate and a knob (AnalogIn, output range 0-255) is on the true inlet. While the switch is on, the knob's value, 179, goes to the AnalogOut; turn the switch off and Gate sends the false box's 0 instead, so the LED goes out whatever the knob says.

## Settings in the more panel

- **threshold** — the gate value at or above which the gate counts as high, 512 by default.

## Notes

- **A wired value stays in its box.** After you remove the cable from the true or false inlet, the box keeps the last value that came in. Type a new number to change it.
- **Text doesn't go through.** Gate passes numbers only; text arriving at the true or false inlet is ignored.
- **Changing the threshold** takes effect the next time an input changes.
- To switch a value on and off with no second value, wire it into the true inlet and leave false at 0.

## Example patches

- **DigitalIn (switch) + AnalogIn (knob) → Gate → AnalogOut** — the knob dims the LED only while the switch is on, as in the picture.
- **IfThen + two AnalogIns → Gate** — use one sensor in the daytime and the other at night: the IfThen on a light sensor drives the gate.
- **DigitalIn (button) + Tween → Gate → Servo** — while the button is held, the servo follows the Tween's sweep; otherwise it rests at the false value, e.g. 90.
- **Keyboard (Trigger) + FaceTrack (x) → Gate → Process → Servo** — the servo follows your face only while a key is held.
