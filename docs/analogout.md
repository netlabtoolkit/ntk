# AnalogOut

Set the brightness of an LED or the speed of a motor on a board.

<img src="images/analogout-body.png" width="152" alt="The AnalogOut widget: the input inlet on the left, a dial showing the input and output values with a simulated LED, and the send checkbox and pin field D7 on the right">

AnalogOut sends a level, not just on and off, to one pin on a board: an LED you can dim, a motor whose speed you can set (through a motor driver), a buzzer's loudness. It does this with PWM: the pin switches on and off very fast, and how much of the time it's on sets the level.

AnalogOut needs a board running NTK's CircuitPython Firmata firmware, which is included with your NTK download (the `CircuitPython/` folder, with a folder and setup readme for each board), connected over **Network** (WiFi), or an Arduino running StandardFirmata over **Serial** (use one of its PWM pins, marked ~).

## Contents

- [How it works](#How-it-works)
- [The 0 to 255 range](#The-0-to-255-range)
- [LED gamma](#LED-gamma)
- [The board LED](#The-board-LED)
- [Settings in the more panel](#Settings-in-the-more-panel)
- [Standalone patches](#Standalone-patches)
- [Notes](#Notes)
- [Example patches](#Example-patches)

## How it works

- **Set the pin** in the field under the checkbox on the right edge. A new AnalogOut starts on `D11`, the board's own LED, so it lights up with nothing wired to the board. If another output already uses D11, the field starts empty. For an LED of your own, `D7` can do PWM on both XIAO boards and isn't shared with the OLED screen (D4 and D5 are the I2C bus).
- **Tick the checkbox** on the right edge to connect to the board. It's off when the widget is added, so nothing on the board changes until you're ready.
- **Turn the dial**, or wire a value into the inlet: 0 is off, 255 is full.
- **The widget body** shows the input, the value sent to the board, and a simulated LED at that brightness, so you can try a patch before anything is connected.

Every change is sent to the board as it happens. Changing the device, address or port unticks the checkbox; tick it again to reconnect.

## The 0 to 255 range

AnalogOut's input runs from **0 to 255**, not 0-1023 like most NTK widgets. Anything above 255 is treated as 255 (full), and anything below 0 as 0.

So when you wire an AnalogIn, Knob or other 0-1023 widget into AnalogOut, set that widget's output range to `0` and `255`. Otherwise the LED reaches full brightness a quarter of the way up and stays there.

## LED gamma

Our eyes don't see LED brightness evenly: an LED at a quarter of full power already looks more than half as bright. **LED gamma**, on by default, corrects for that, so turning the dial up brightens the LED evenly all the way, and the low end has a usable range of dim levels.

- Leave it on for LEDs.
- Turn it off for anything that isn't an LED, such as a motor or a fan, where the level should be sent as it is.
- **gamma value** (2.8 by default) sets how strong the correction is. Higher makes the low end dimmer.

The body's simulated LED shows the brightness as you'd see it, so it looks the same with gamma on or off; the value sent to the board (the large number in the body) is the one that changes.

## The board LED

The small LED on the board itself can be dimmed by AnalogOut, with no wiring: set the pin to **D11** on a Seeed XIAO ESP32-S3 or ESP32-C6. It fades smoothly from off at 0 to full at 255.

The board LED is normally the status light. It's handed over when a widget uses its pin and comes back when NTK disconnects. See **The board LED** on the [DigitalOut](digitalout.md) page for the details.

On a Raspberry Pi Pico 2 W, the board LED (pin **24**) can't be dimmed: an AnalogOut on it switches it on at half and above, and the board's console says so.

## Settings in the more panel

<img src="images/analogout-more.png" width="198" alt="The AnalogOut more panel: Device set to Network, ip ntk-device.local, port 3030, LED gamma ticked, and gamma value 2.8">

- **Device** — **Network** for a board on WiFi, with its address (**ip**) and **port** (3030), or **Serial** for a board on USB. A new widget takes these from the default Device in the left panel.
- **LED gamma** — even-looking brightness for LEDs. On by default; see **LED gamma**.
- **gamma value** — the strength of the correction, 2.8 by default. Shown while LED gamma is ticked.

## Standalone patches

AnalogOut works in a patch pushed to the board: the board sets the level itself, with the same gamma correction, whether or not NTK is connected.

## Notes

- **The LED is at full brightness most of the way.** The input is coming in as 0-1023. Set the source widget's output range to 0-255 (see **The 0 to 255 range**).
- **Nothing happens on the board.** Check the checkbox is ticked, the pin field has a pin, and the board is reachable (the device status in the left panel). Check the wiring: the LED's long leg to the pin through a resistor (220-1k ohm), the short leg to GND.
- **"rejected for mode" in the board's console.** That pin can't do PWM on this board, or every PWM channel is in use. The ESP32-S3 has 8 PWM channels and the ESP32-C6 6, shared between all AnalogOut and Servo widgets; move one to another pin or remove one.
- **A motor speeds up unevenly.** Turn off **LED gamma** for anything that isn't an LED.
- **The board LED is still blinking the status pattern.** No widget has its pin yet: check the pin field says `D11` and the checkbox is ticked.

## Example patches

- **AnalogOut (D11) on its own** — turn the dial and the board's own LED fades up and down.
- **AnalogIn (knob) → AnalogOut** — a dimmer: set the AnalogIn's output range to 0-255.
- **AnalogIn (light sensor) → AnalogOut** — an LED that gets brighter as the room gets darker: turn on **inv** on the AnalogIn, with its output range 0-255.
- **Tween → AnalogOut** — an LED that breathes slowly up and down.
- **FaceTrack (smile) → Process → AnalogOut** — an LED that glows brighter the more you smile, with the Process widget's output range set to 0-255.
