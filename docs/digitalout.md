# DigitalOut

Turn a pin on a board on or off.

<img src="images/digitalout-body.png" width="152" alt="The DigitalOut widget: the input inlet on the left, a dial showing the input and output values with a simulated LED, and the send checkbox and pin field D11 on the right">

DigitalOut switches one pin on a board fully on or fully off: an LED, a relay, a buzzer module, a vibration motor. Anything wired into it, or the dial in the widget, turns the pin on when the value is at or above a threshold and off when it's below.

DigitalOut needs a board running NTK's CircuitPython Firmata firmware, which is included with your NTK download (the `CircuitPython/` folder, with a folder and setup readme for each board), connected over **Network** (WiFi), or an Arduino running StandardFirmata over **Serial**.

## Contents

- [How it works](#How-it-works)
- [The board LED](#The-board-LED)
- [Settings in the more panel](#Settings-in-the-more-panel)
- [Standalone patches](#Standalone-patches)
- [Notes](#Notes)
- [Example patches](#Example-patches)

## How it works

- **Set the pin** in the field under the checkbox on the right edge, e.g. `D7`. A new DigitalOut starts on `D11`, the board's own LED, so it lights up with nothing wired to the board. If another output already uses D11, the field starts empty.
- **Tick the checkbox** on the right edge to connect to the board. It's off when the widget is added, so nothing on the board changes until you're ready.
- **Turn the dial**, or wire a value into the inlet. The input is 0-1023: at or above the **threshold** (512 by default) the pin is on, below it the pin is off.
- **The widget body** shows the input value, the output (0 or 1023) and a simulated LED that lights when the pin is on, so you can see what the board will do before anything is connected.

Every change is sent to the board as it happens. Changing the device, address or port unticks the checkbox; tick it again to reconnect.

## The board LED

The small LED on the board itself can be switched by DigitalOut, with no wiring at all. It's a quick way to check that NTK is reaching the board, or to try a patch before anything is wired up.

| Board | Board LED pin |
|---|---|
| Seeed XIAO ESP32-S3 and ESP32-C6 | **D11** |
| Raspberry Pi Pico 2 W | **24** |

- **Normally the board LED is the status light**: blinking while the board starts and joins WiFi, solid while NTK is connected. It stays the status light until a widget uses its pin.
- **When a DigitalOut is set to the board LED pin**, the board hands the LED over and its console prints `Board LED is now pin 11 - the status light is off until it's released` (or pin 24 on the Pico). From then on the LED follows the widget: on lights it, off turns it off.
- **The status light comes back when NTK disconnects**, for example when you quit NTK. Deleting the widget isn't enough: as with any pin, the board keeps it as an output until the connection ends.
- The LED is wired the other way round from an LED on a pin (it lights when its pin is low). The firmware handles that, so on always means lit.

To dim the board LED instead, use an AnalogOut on the same pin; it dims smoothly on the XIAO. On the Pico 2 W it can only be switched on and off.

## Settings in the more panel

<img src="images/digitalout-more.png" width="198" alt="The DigitalOut more panel: Device set to Network, ip ntk-device.local, port 3030, and threshold 512">

- **Device** — **Network** for a board on WiFi, with its address (**ip**) and **port** (3030), or **Serial** for a board on USB. A new widget takes these from the default Device in the left panel.
- **threshold** — the input value at or above which the pin turns on. 512 by default.

## Standalone patches

DigitalOut works in a patch pushed to the board: the board switches the pin itself, using the same threshold, whether or not NTK is connected.

## Notes

- **Nothing happens on the board.** Check the checkbox is ticked, the pin field has a pin, and the board is reachable (the device status in the left panel). If the simulated LED lights but the real one doesn't, check the wiring: the LED's long leg to the pin through a resistor (220-1k ohm), the short leg to GND.
- **The pin flickers on and off.** The input is hovering around the threshold, e.g. a noisy sensor. Turn on **smo** (smoothing) on the AnalogIn feeding it, or move the threshold.
- **The board LED is still blinking the status pattern.** No widget has its pin yet: check the pin field says `D11` (XIAO) or `24` (Pico) and the checkbox is ticked.
- **The board LED stays lit after I delete the widget.** That's expected: it goes back to the status light when NTK disconnects (see **The board LED**).

## Example patches

- **DigitalOut (D11) on its own** — turn the dial past halfway and the board's own LED lights. The quickest check that NTK and the board are talking.
- **DigitalIn (button) → DigitalOut** — a button that turns an LED on while it's pressed.
- **AnalogIn (light sensor) → DigitalOut** — a night light: with the threshold set to the light level, the LED comes on when it gets dark. Turn on **inv** on the AnalogIn so dark reads high.
- **Pulse → DigitalOut** — a blinking LED, the "hello world" of physical computing.
