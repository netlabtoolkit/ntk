# Servo

Turn a hobby servo motor to an angle from 0 to 180 degrees.

<img src="images/servo-patch.png" width="470" alt="An AnalogIn with its output range set to 0 and 180, wired to a Servo on pin D6: the AnalogIn reads 600 and sends 106, and the Servo shows 106">

Servo drives a hobby servo, the small motor with three wires used to point, tilt, open and wave things: a pointer that follows a knob, a flag that goes up when someone comes close, a robot's head turning. Its input is an angle in degrees, from 0 to 180, and the servo turns to it and holds it there.

Servo needs a board running NTK's CircuitPython Firmata firmware, which is included with your NTK download (the `CircuitPython/` folder, with a folder and setup readme for each board), connected over **Network** (WiFi), or an Arduino running StandardFirmata over **Serial**.

## Contents

- [How it works](#How-it-works)
- [The 0 to 180 range](#The-0-to-180-range)
- [Wiring a servo](#Wiring-a-servo)
- [Settings in the more panel](#Settings-in-the-more-panel)
- [Standalone patches](#Standalone-patches)
- [Notes](#Notes)
- [Example patches](#Example-patches)

## How it works

<img src="images/servo-body.png" width="152" alt="The Servo widget: the input inlet on the left, a half-circle dial showing the input and output angle 106, and the send checkbox and pin field D6 on the right">

- **Set the pin** in the field under the checkbox on the right edge, e.g. `D6`. The field is empty when the widget is added.
- **Tick the checkbox** on the right edge to connect to the board. It's off when the widget is added, so the servo doesn't move until you're ready.
- **Turn the dial**, or wire a value into the inlet: 0 is one end of the servo's travel, 180 the other, 90 the middle.
- **The widget body** shows the angle coming in (the small number) and the angle sent to the servo (the large one), which differ when the angle limits or max speed in the more panel are in use.

Every change is sent to the board as it happens. Changing the device, address or port unticks the checkbox; tick it again to reconnect.

## The 0 to 180 range

Servo's input is in **degrees, 0 to 180**, not 0-1023 like most NTK widgets. Anything above 180 is treated as 180, and anything below 0 as 0.

So when you wire an AnalogIn, Knob or other 0-1023 widget into Servo, set that widget's output range to `0` and `180`, as in the picture above. Otherwise the servo reaches the end of its travel a sixth of the way up and stays there.

## Wiring a servo

A servo has three wires:

| Wire | Colour (usually) | Goes to |
|---|---|---|
| Ground | brown or black | **GND** on the board |
| Power | red | **5V** on the board (or a separate supply, see below) |
| Signal | orange, yellow or white | the **pin** set in the widget, e.g. D6 |

- **Pins:** any pin that can do PWM. On a XIAO, avoid **D4** and **D5** (the I2C bus, used by the OLED screen and Grove sensors) and **D11** (the board LED).
- **Power:** a small 9 g servo can run from the board's 5V pin while the board is powered over USB. A bigger servo, or more than two small ones, needs its own 5V supply (e.g. a battery pack): connect the supply's ground to the board's GND as well, or the servo won't follow the signal.
- A servo that jitters, resets the board, or makes the WiFi drop out when it moves is almost always short of power.

## Settings in the more panel

<img src="images/servo-more.png" width="192" alt="The Servo more panel: Device set to Network, ip ntk-device.local, port 3030, angle 0 to 180, max speed empty, and pulse 600 to 2400 microseconds">

- **Device** — **Network** for a board on WiFi, with its address (**ip**) and **port** (3030), or **Serial** for a board on USB. A new widget takes these from the default Device in the left panel.
- **angle** — the lowest and highest angle the servo is sent, 0 to 180 by default. Narrow it to keep the servo off its end stops, or inside the range a mechanism can move (e.g. `30` to `150` for a gate that hits something at the ends). Inputs outside it are held at the nearest limit.
- **max speed** — the fastest the servo may turn, in degrees per second. Empty (the default) means no limit. With a speed set, a jump in the input becomes a smooth move at that speed: try `60` for a slow, steady sweep.
- **pulse** — the control pulse for 0 and 180 degrees, in microseconds, 600 to 2400 by default. If the servo doesn't turn a full 180, widen it (e.g. `500` to `2500`); if it buzzes or strains at the ends, narrow it (e.g. `1000` to `2000`). It must be between 300 and 3000, lowest first; otherwise the fields turn red and the default is used.

## Standalone patches

Servo works in a patch pushed to the board: the board moves the servo itself, with the same angle limits, max speed and pulse range, whether or not NTK is connected.

## Notes

- **The servo goes to the end and stays there.** The input is coming in as 0-1023. Set the source widget's output range to 0-180 (see **The 0 to 180 range**).
- **Nothing happens on the board.** Check the checkbox is ticked, the pin field has a pin, and the board is reachable (the device status in the left panel). Check the signal wire is on that pin and the servo has power and ground.
- **The servo buzzes or strains at one end.** It's being pushed past its end stop. Narrow **angle**, or narrow **pulse**.
- **The servo jumps too fast.** Set **max speed**, or turn on **eas** on the AnalogIn feeding it.
- **"rejected for mode" in the board's console.** That pin can't do PWM on this board, or every PWM channel is in use. The ESP32-S3 has 8 PWM channels and the ESP32-C6 6, shared between all Servo and AnalogOut widgets; move one to another pin or remove one.

## Example patches

- **AnalogIn (knob) → Servo** — the servo follows the knob, as in the picture. Set the AnalogIn's output range to 0-180.
- **Tween → Servo** — a slow sweep back and forth.
- **Sequence → Servo** — a robot gesture, e.g. a wave, played when a button is pressed: set the sequence's moves in degrees.
- **FaceTrack (x) → Process → Servo** — a head that turns to follow your face: set the Process widget's output range to 0-180.
- **IfThen → Servo** — a flag that goes up (90) when a sensor passes a level, and down (0) otherwise: set IfThen's outputs to 0 and 90.
