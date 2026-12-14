# NeoPixel

Drive a strip or ring of addressable RGB LEDs with a choice of patterns.

<img src="images/neopixel-body.png" width="416" alt="The NeoPixel widget: three inlets on the left, the values 0 level, 50 speed and 0 color, above a simulated strip of eight orange pixels, and the connect checkbox and pin field D7 on the right">

The NeoPixel widget controls a NeoPixel (WS2812-type) LED strip or ring attached to a WiFi-connected board. Pick a pattern, a color, a speed and a brightness, and optionally wire other widgets in to change them live: a knob for brightness, a sensor for speed, a microphone level for a VU meter, or a color name from a Text or LLM widget. The widget body shows a simulated strip, so you can design the whole effect before any LEDs are connected.

NeoPixel needs a board running NTK's CircuitPython Firmata firmware, which is included with your NTK download (the `CircuitPython/` folder, with a folder and setup readme for each board), connected over **Network** (WiFi). A board running standard Arduino Firmata does not understand the NeoPixel widget.

## Contents

- [How it works](#How-it-works)
- [Modes](#Modes)
- [Inlets](#Inlets)
- [Color as text](#Color-as-text)
- [Settings in the more panel](#Settings-in-the-more-panel)
- [The preview](#The-preview)
- [Standalone patches](#Standalone-patches)
- [Wiring and power](#Wiring-and-power)
- [Troubleshooting](#Troubleshooting)
- [Example patches](#Example-patches)

## How it works

- **Set the pin** in the field on the right edge of the widget. This is the board pin the strip's data line is wired to; it defaults to `D7`.
- **Set how many pixels** the strip has, in the "more" panel. The default is `8`.
- **Choose a mode**, color, speed and brightness in the "more" panel.
- **The widget body is a live preview** of the pattern, running whether or not a board is connected.
- **Drag the input values** at the top of the body up or down to set them by hand (Shift: faster), so you can try a pattern with nothing wired in.
- **Tick the checkbox** on the right edge to send it to the board. After that, every change you make is sent as you make it.

The pattern runs on the board itself. NTK only sends the settings when one of them changes, so chase, sparkle and rainbow stay smooth regardless of the WiFi connection.

## Modes

| Mode | What the strip does | Uses color | Uses speed |
|---|---|---|---|
| **Full** | Every pixel lit in the chosen color. | Yes | No |
| **Chase** | One bright pixel travels along the strip with a short fading tail behind it, like a comet. | Yes | Yes |
| **Sparkle** | A random scattering of pixels (about a third of them) lit at any moment, changing as it goes. | Yes | Yes |
| **Rainbow** | The whole color wheel spread along the strip and rotating. | No | Yes |
| **VU meter** | A bar: the strip fills from the first pixel in proportion to the **in** inlet's level. | Yes | No |

## Inlets

The three inputs are property inputs: each one has a menu in the more panel (**input 1**, **input 2**, **input 3**) that says what it sets. They start as **level**, **speed** and **color**, the widget's original three inputs, so older patches work as before. The body shows each input's current value with its name; drag a value up or down (Shift: faster) to set it with nothing wired in.

- **level** — its meaning depends on the mode. In **VU meter** mode it is the meter level: `0` lights nothing, `1023` lights the whole strip. In every other mode it sets **brightness**, with `0`-`1023` covering off to full.
- **brightness** — brightness on the more panel's own `0`-`100` scale, in every mode (so a VU meter can have its level and its brightness wired at once).
- **speed** — the pattern's speed, `0`-`100`. This is the same scale as the speed field, not NTK's usual 0-1023, so set the source widget's output range to `0`-`100`. Values above 100 are treated as 100.
- **color** — the color as a position on the color wheel, `0`-`1023`: red at `0`, through green and blue, and back to red at the top. It also takes a color name or hex color as text, see [Color as text](#Color-as-text).

Two inputs can set the same property, e.g. two sensors both on color; the latest value wins.

A wired input takes over from the matching field in the "more" panel. The field and the color picker update to show what the wire is doing, so you can always see the value in use.

## Color as text

The color inlet also takes a color written as text, so a Text widget, an LLM's reply or a CloudIn message can set the color. Either of these works:

- **A color name** from the table below.
- **A hex color**, `#` then six or three hex digits: `#ff8000`, `#f80`.

Case, spaces and punctuation don't matter: `Orange`, `orange.` and `Warm White!` all work, which helps with an LLM, which often adds a full stop. Text that isn't one of these, such as `hello` or `sky blue`, leaves the color as it was.

| Name | Color |
|---|---|
| red | `#ff0000` |
| orange | `#ff8000` |
| yellow | `#ffff00` |
| lime | `#80ff00` |
| green | `#00ff00` |
| teal | `#00ff80` |
| cyan | `#00ffff` |
| sky | `#0080ff` |
| blue | `#0000ff` |
| purple | `#8000ff` |
| violet | `#c000ff` |
| magenta | `#ff00ff` |
| pink | `#ff0080` |
| white | `#ffffff` |
| warm white | `#ffb060` |
| black, off | `#000000` (all LEDs off) |

These are bright, saturated versions picked to look right on LEDs. They aren't the web's colors of the same name, which come out dim or shifted on a strip (web "green" is half brightness, web "orange" looks yellow). For any other color, use a hex color. Brightness still comes from the **brightness** field or the **in** inlet, so `white` at 30% brightness is a dim white.

The same names work in a standalone patch running on the board.

## Settings in the more panel

<img src="images/neopixel-more.png" width="536" alt="The NeoPixel more panel: Device set to Network, ip ntk-device.local, port 3030, input 1 level, input 2 speed, input 3 color, pixels 8, format RGB, mode Full, speed 50, an orange color picker, brightness 100, and preview Strip">

- **Device** — set this to **Network**, with the board's address and port (or use the left panel's default Device, which is applied to new hardware widgets automatically). Changing the device, address, port or pin unticks the checkbox; tick it again to reconnect.
- **input 1**, **input 2**, **input 3** — what each input sets: level, brightness, speed or color (see "Inlets").
- **pixels** — the number of LEDs on the strip. The on-screen preview draws up to 300; in a long strip the pixels shrink to fit, and past about 60 the ones that don't fit are cut off.
- **format** — **RGB** for ordinary three-color pixels, **RGBW** for pixels that also have a white LED. Choosing the wrong one makes the colors come out wrong or shifted along the strip. With RGBW pixels the widget drives the red, green and blue LEDs only; the white LED stays off.
- **mode** — one of the five patterns above.
- **speed** — `0` to `100`. `0` stops the pattern where it is. `1` is the slowest, about 6 seconds for one full trip along the strip; `100` is the fastest, about a third of a second. The steps in between are spaced so the change feels even across the whole range.
- **color** — a color picker. Because a darker pick is the same thing as a lower brightness, picking a dark color lowers **brightness**, and changing **brightness** darkens the swatch.
- **brightness** — `0` to `100`.
- **preview** — **Strip** or **Ring**. This only changes how the simulated pixels are laid out in the widget, to match what you have on your desk. It has no effect on the LEDs.

## The preview

The preview runs the same pattern as the board, but it is drawn separately, so the two are not locked together: the chase's bright pixel will be at a different position on screen than on the strip, and sparkle's random pixels will differ. The speed, color and overall look match.

The preview's brightness is adjusted to look the way real LEDs do. An LED at 20% brightness still looks strongly lit, where a screen color at 20% would look nearly black, so the preview shows low brightness settings brighter than a plain percentage would.

## Standalone patches

NeoPixel works in a patch pushed to the board. The board runs the pattern itself, including anything wired into the inlets from the board's own sensors.

## Wiring and power

- The strip's **data in** goes to the pin set in the widget. Strips have a direction: connect to the end marked with the arrow pointing away from the board (often labelled DIN).
- Connect the strip's ground to the board's ground, even when the strip has its own power supply.
- LEDs draw a lot of current. A short strip or ring at modest brightness can run from the board; a longer strip, or one run at high brightness, needs its own 5V supply. Lowering **brightness** is the easiest way to reduce the load.

## Troubleshooting

- **The strip doesn't light.** Check that the checkbox is ticked, that **pin** matches the pin the data line is on, and that the strip is connected at its input end.
- **Only part of the strip lights.** **pixels** is set lower than the number of LEDs.
- **Colors are wrong, or a pattern looks scrambled.** **format** doesn't match the strip. Switch between RGB and RGBW.
- **The pattern is frozen.** **speed** is `0`, or something wired into the speed inlet is sending 0.
- **The brightness field keeps changing.** Something is wired into the **in** inlet. Outside VU meter mode that inlet sets brightness.
- **A color name doesn't change the color.** Only the names in [Color as text](#Color-as-text) are known; check the spelling, or use a hex color. Start hex colors with `#`: without it, an all-digit one such as `008000` is read as a color wheel position.
- **The speed inlet only ever gives full speed.** The source is sending 0-1023. Set its output range to `0`-`100`.

## Example patches

- **Knob → NeoPixel (in)** — a brightness dial.
- **AnalogIn → NeoPixel (in), mode VU meter** — a sensor or sound level shown as a bar.
- **AnalogIn (output range 0-100) → NeoPixel (speed), mode Chase** — a sensor that speeds the chase up and slows it down.
- **Knob → NeoPixel (color), mode Full** — sweep the whole strip through the color wheel.
- **Text → NeoPixel (color), mode Full** — type `orange` in the Text widget and the strip turns orange.
- **SpeechIn → LLM → NeoPixel (color), mode Full** — say how you feel, and an LLM told "Reply with only one of these color names for the mood: red, orange, yellow, green, blue, purple, pink, white" sets the strip's color.
- **GroveIn (Distance) → NeoPixel (in), mode VU meter** — a proximity bar that fills as something approaches or retreats.
