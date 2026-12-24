# Display

Show up to four lines of text or numbers on a small OLED screen attached to your device.

<img src="images/display-patch.png" width="448" alt="A GroveIn set to Temp & Humidity, ticked, status Ok, with bars for Temp 24 and Humidity 41; its two outlets are wired into a ticked Display whose preview shows the board's status dimmed (ntk-device.local and controlled) and below it Temp: 23.50 C and Humidity: 41 %">

The Display widget takes whatever is wired into its four inlets (a sensor reading, a count, a piece of text) and writes it to an OLED display on a WiFi-connected board. Each line can have a label in front of the value and a unit after it, so a bare `23.50` becomes `Temp: 23.50 C`. Use it to read out sensor values, show a clock, or give a standalone project a status screen.

Display needs a board running NTK's CircuitPython Firmata firmware, which is included with your NTK download (the `CircuitPython/` folder, with a folder and setup readme for each board), connected over **Network** (WiFi). The screen is a 128x64 SSD1306 OLED on the board's I2C connection, such as the one built into the Seeed XIAO expansion board, or a separate OLED module on a Grove cable. A board running standard Arduino Firmata does not understand the Display widget.

## Contents

- [How it works](#How-it-works)
- [The screen layout](#The-screen-layout)
- [Formatting a line](#Formatting-a-line)
- [The format field](#The-format-field)
- [Settings in the more panel](#Settings-in-the-more-panel)
- [Notes](#Notes)
- [Example patches](#Example-patches)

## How it works

- **Wire something into an inlet.** There are four, top to bottom: **line 1** to **line 4**. Each takes a number or text.
- **The widget body is a preview of the screen.** It shows all six lines as the board lays them out: the board's own status on top, dimmed (its name or IP, and whether the widget is on), then your lines, exactly as they will be sent. So you can build and check the whole readout with no board connected.
- **Tick the checkbox** on the right edge to send the lines to the board. From then on the screen follows the widget as the values change.
- **Numbers are shown with a fixed number of decimal places** (2 by default), so a line doesn't change width as its value changes. Text is shown as it arrives.

## The screen layout

The OLED has six lines. The board uses the top three for its own status, and the Display widget fills the bottom three:

| Line | Shows |
|---|---|
| 1 | The board's network name, e.g. `ntk-device.local` |
| 2 | Its IP address (prefixed `AP` when the board is running its own network) |
| 3 | WiFi signal strength and what the board is doing: `connecting...`, `waiting...`, `controlled`, `standalone` or `monitored` |
| 4 | Display widget **line 1** |
| 5 | Display widget **line 2** |
| 6 | Display widget **line 3** |

**Line 4 borrows a status line.** While the widget's line 4 has something to show, its four lines fill screen lines 3 to 6, and the WiFi signal and mode line gives way. It comes back as soon as line 4 is empty again. Leave line 4 unused when you want to see what the board is doing.

<img src="images/display-line4.png" width="248" alt="A Display with all four lines in use: the preview shows ntk-device.local and a blank IP line, dimmed, then Temp: 23.50 C, Humidity: 41 %, Window open and Fan on - the mode line has given way to line 1">

A line holds roughly 21 characters. Anything longer runs off the right edge, so keep labels short.

The widget's lines stay blank until a patch with an active Display widget is running.

## Formatting a line

Each line has its own settings in the more panel:

- **prepend** — text placed before the value, e.g. `Temp: `.
- **append** — text placed after the value, e.g. ` C`. Type the space yourself if you want one.
- **decimals** — how many decimal places a number is shown with, `0` to `4`. The default is `2`. Use `0` for values that are whole by nature, like a count or an hour. Numbers are rounded to the nearest value, and one exactly halfway is rounded away from zero (`2.5` becomes `3`). Text is not affected.
- **blank** — show nothing on this line, whatever is wired into its inlet. See the next section for why that is useful.

Between the prepend and append fields the panel shows the line's current value, already formatted.

## The format field

Each line also has an optional **format** field. When it is filled in, it replaces that line's prepend, value and append, and it can use any of the widget's four inputs, not only its own.

**The number in a placeholder is the input, not the line.** `<2>` always means "whatever is wired into the second inlet", whichever line's format field it is typed into. So line 1 can show input 3, and one line can show all four inputs.

| Placeholder | Shows | Input 5 | Input -5 | Input 0 |
|---|---|---|---|---|
| `<1>` | Input 1, with input 1's **decimals** setting | `5` | `-5` | `0` |
| `<1.2>` | Input 1 with 2 decimal places (0 to 4), whatever input 1's **decimals** is set to | `5.00` | `-5.00` | `0.00` |
| `<1:2>` | Input 1, padded with leading zeros to at least 2 digits | `05` | `-05` | `00` |
| `<1+>` | The same, always with a sign; zero gets a space where the sign goes | `+5` | `-5` | ` 0` |
| `<1+:2>` | Sign and padding together | `+05` | `-05` | ` 00` |

(The examples use **decimals** `0`; with `2` they would read `5.00`, `+5.00` and so on.)

- The padding width is a single digit, 1 to 9.
- They combine in the order sign, decimals, padding: `<1+.1:2>` gives `+05.0`.
- `<1:2>` is not decimals: it pads the whole number part. Use `<1.2>` for 2 decimal places.
- Text values (not numbers) are never padded or signed; they are shown as they arrive.
- Everything else in the field is shown as typed, so labels and units go around the placeholders: `Speed <1+>`, `<1:2>:<2:2>`.

### A clock on one line

This is how several values share one line. To show hours, minutes and seconds as a clock:

1. Wire Hour, Minute and Second into the three inlets (a GroveIn widget set to **Clock** provides them).
2. Set **decimals** to `0` on all three lines.
3. Set line 1's **format** to `<1:2>:<2:2>:<3:2>`.
4. Tick **blank** on lines 2 and 3, so minutes and seconds don't also appear on their own lines.

Line 1 then shows `14:05:09`.

### A value that goes negative

A number that swings between positive and negative jumps sideways on the screen: `-1` is one character wider than `1`, so the whole line shifts each time the sign changes. Adding `+` to the placeholder, as in `<2+>`, keeps it still. For an Encoder's **step** outlet, which sends `+1` or `-1` for a moment on each click and `0` in between:

1. Wire the Encoder's **step** outlet into the Display's second inlet.
2. Set line 2's **decimals** to `0`.
3. Set line 2's **format** to `Step <2+>`.

Line 2 then reads `Step  0`, and briefly `Step +1` or `Step -1` as the knob clicks, without moving. The OLED's characters are all the same width, so the space in front of the zero takes exactly the room a sign would.

## Settings in the more panel

<img src="images/display-more.png" width="270" alt="The Display more panel: Device Network, ip ntk-device.local, port 3030; line 1 with decimals 2, prepend Temp:, the value 23.50 and append C; line 2 with decimals 0, prepend Humidity:, the value 41 and append %; lines 3 and 4 with their format fields set to Window open and Fan on; each line with a blank checkbox">

- **Device** — set this to **Network**, with the board's address and port (or use the left panel's default Device, which is applied to new hardware widgets automatically). Changing the device, address or port unticks the checkbox; tick it again to reconnect.
- **line 1 to line 4** — the prepend, append, decimals, blank and format settings described above.

## Notes

- Display runs on the board in standalone patches, with all its settings. Its status line then reads `standalone`.
- **One display per board.** The widget has no pin or address setting because there is only the one screen.
- **The screen is optional.** A board with no OLED attached simply ignores the Display widget; nothing else in the patch is affected.
- **Nothing appears on the screen.** Check that the checkbox is ticked and that the board's own three status lines are showing. If those are blank too, the board isn't finding the OLED.
- **A number shows too many or too few digits.** Change **decimals** for that line.
- **A value appears twice.** It is on its own line and also inside another line's format. Tick **blank** on its own line.
- **A format shows nothing, or the wrong value.** The number in `<1>` to `<4>` picks the inlet, not the line. Check which inlet the value is wired into.
- **A line jumps sideways when its value goes negative.** Use `<1+>` (with that inlet's number) so the value always has a sign or a space in front of it.
- **WiFi gets worse with the XIAO expansion board attached.** An OLED board stacked directly on the XIAO sits close to its antenna and can shorten its range. If the connection drops, move the board closer to the access point, or use a XIAO with an external antenna.

## Example patches

- **GroveIn (Temp & Humidity) → Display** — as in the picture: temperature on line 1 with prepend `Temp: ` and append ` C`, humidity on line 2 with prepend `Humidity: `, append ` %` and decimals `0`.
- **GroveIn (Clock) → Display** — a clock on one line, using the format field as described above.
- **AnalogIn → Display** — watch a sensor's live value on the board itself while you tune a patch.
- **Count → Display** — a running total, with **decimals** set to `0`.
- **Encoder → Display** — the knob's value on line 1 (from **out**) and each click on line 2 (from **step**, format `Step <2+>`), as described above.
