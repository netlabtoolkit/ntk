# AnalogIn

Read a sensor, knob or slider connected to an analog pin on a board.

<img src="images/analogin.gif" width="445" alt="An animation of the AnalogIn widget: turning its dial moves the NTK logo across the screen, then the output range is changed to 420, then inv reverses it and eas makes it glide">

AnalogIn reads a pin that gives a range of values rather than just on and off: a potentiometer (knob), a slider, a light sensor, a flex sensor, a distance sensor. It sends a value from 0 to 1023 to whatever it's wired to, and can rescale it, reverse it, smooth out jitter and ease it into gentle movement on the way.

AnalogIn needs a board running NTK's CircuitPython Firmata firmware, which is included with your NTK download (the `CircuitPython/` folder, with a folder and setup readme for each board), connected over **Network** (WiFi), or an Arduino running StandardFirmata over **Serial**.

## Contents

- [How it works](#How-it-works)
- [Analog pins](#Analog-pins)
- [The output range](#The-output-range)
- [inv smo and eas](#inv-smo-and-eas)
- [Settings in the more panel](#Settings-in-the-more-panel)
- [Notes](#Notes)
- [Example patches](#Example-patches)

## How it works

<img src="images/analogin-body.png" width="152" alt="The AnalogIn widget: the checkbox and pin field A0 on the left, the dial showing input 700 and output 700, the output range 0 and 1023, and the inv, smo and eas buttons">

- **Set the pin** in the field under the checkbox on the left edge. A new AnalogIn starts on `A0`.
- **Tick the checkbox** on the left edge to connect to the board. It's off when the widget is added; once it's ticked, the dial follows the sensor.
- **Turn the dial** to try a patch without any hardware: drag it and the widget sends values just as a sensor would.
- **The two numbers in the dial** are the input (the small one, the raw reading from the pin) and the output (the large one, after the range and the buttons below have done their work).

Changing the device, address or port unticks the checkbox; tick it again to reconnect.

## Analog pins

| Board | Analog pins |
|---|---|
| Seeed XIAO ESP32-S3 | **A0** to **A5** (the same pins as D0 to D5) |
| Seeed XIAO ESP32-C6 | **A0** to **A2** (D3 to D5 can't read analog on the C6) |
| Raspberry Pi Pico 2 W | **A0** to **A2** (GP26 to GP28) |

A sensor usually has three connections: one to 3.3V, one to GND, and the middle one (the "signal" or "wiper") to the analog pin. A sensor that only has two legs, such as a light sensor (LDR) or a flex sensor, needs a fixed resistor (around 10k ohm) to make a voltage divider: the sensor from 3.3V to the pin, the resistor from the pin to GND.

## The output range

The two fields under the dial set the range of the output: by default `0` and `1023`, the same as the input. Change them to fit what the AnalogIn is driving:

- `0` and `255` for an [AnalogOut](analogout.md) (LED brightness).
- `0` and `180` for a Servo's angle.
- `420` as the top, as in the animation above, to keep an image on the screen.

The output is spread evenly across the range: with `0` and `255`, a reading of 512 gives 128. Typing the range the other way round (e.g. `1023` and `0`) reverses it.

## inv smo and eas

The three buttons under the range change how the output behaves. Each one is grey when off and highlighted when on.

- **inv** (invert) — reverses the output, so turning the knob up turns the output down. Use it for a light sensor that should do more as it gets darker. The dial is mirrored too, so a knob wired backwards or mounted upside down turns the same way on screen as in your hand; the top number stays the raw reading.
- **smo** (smoothing) — steadies a jittery sensor. With smoothing on, a reading that's sitting still stops flickering, while a real move still comes through quickly. How strong it is is set by **smooth** in the more panel.
- **eas** (easing) — makes the output glide to each new value instead of jumping, fast at first and slowing as it arrives. Good for movement on the screen or a servo that shouldn't snap. How slow it is is set by **ease** in the more panel.

## Settings in the more panel

<img src="images/analogin-more.png" width="198" alt="The AnalogIn more panel: Device set to Network, ip ntk-device.local, port 3030, input range min 0 and max 1023, ease 30 and smooth 500">

- **Device** — **Network** for a board on WiFi, with its address (**ip**) and **port** (3030), or **Serial** for a board on USB. A new widget takes these from the default Device in the left panel.
- **input range min / max** — the part of the input to use, 0 and 1023 by default. A sensor that only moves between, say, 200 and 800 can be set to `200` and `800`, so that part of its travel fills the whole output range.
- **ease** — how slowly **eas** glides, 30 by default. Higher is slower.
- **smooth** — how strongly **smo** steadies the reading, 500 by default. It sets two things. At rest it averages over a few seconds (about 5 at 500): higher is steadier, but small, slow changes take longer to come through. Above 250 it also ignores small changes: every 50 more ignores about 0.1% more of the output range, so 500 ignores changes of up to about 5 on the usual 0–1023. That stops a reading that slowly wanders by a few counts; the cost is that a very small turn of the knob doesn't show. Lower it (250 or less) if you need every small change.

## Notes

- AnalogIn runs on the board in standalone patches, with all its settings.
- **The dial doesn't move when I turn the sensor.** Check the checkbox is ticked, the pin field has an analog pin (see **Analog pins**), and the board is reachable (the device status in the left panel). Check the sensor's middle leg goes to that pin.
- **The value jumps around even when nothing is moving.** Turn on **smo**. If it still changes by a few counts every few seconds, raise **smooth** in the more panel to 400 or 500.
- **The value only uses part of the range.** Many sensors never reach 0 or 1023. Set the **input range** in the more panel to the lowest and highest values you actually see in the small number, so the output uses the full range.
- **The output goes past the output range.** It does if the input goes outside the **input range** in the more panel: the input range isn't a limit. Widen the input range, or set the receiving widget's own range.
- **inv with an output range that doesn't start at 0.** inv flips the output against the top of the range, so with a range of `100` to `500` it runs from 400 down to 0. To reverse a range like that, type it the other way round (`500` and `100`) and leave inv off.
- **The value is stuck at 0 or 1023.** The sensor is wired to 3.3V or GND instead of the pin, or a two-legged sensor is missing its fixed resistor.

## Example patches

- **AnalogIn (knob) → AnalogOut** — a dimmer: set the AnalogIn's output range to 0-255.
- **AnalogIn (knob) → Image** (x) — move a picture across the screen, as in the animation above.
- **AnalogIn (light sensor) → IfThen → DigitalOut** — a night light: turn on **inv** so dark reads high.
- **AnalogIn (distance sensor) → Video** (Play) — a video plays while someone is near.
- **AnalogIn (flex sensor) → Servo** — with **eas** on, the servo follows the bend without snapping.
