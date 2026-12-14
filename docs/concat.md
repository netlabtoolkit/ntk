# Concat

Join up to four pieces of text or numbers into one line, or fill them into a sentence of your own.

<img src="images/concat-patch.png" width="500" alt="Two Text widgets, holding Room is and degrees, and a Data widget sending 21, wired into Concat's first three inlets; Concat shows Room is 21 degrees, and its more panel shows the separator, a single space">

Concat takes whatever is wired into its four inlets, text or numbers, and joins them in order into one piece of text, with a separator between them. Or type a **format** such as `Room <1> is <2> degrees`, and the inputs are put where the placeholders are. Use it to build a sentence, a label with a value in it, a clock, a line for a Display, or a row of sensor readings to send somewhere.

## Contents

- [How it works](#How-it-works)
- [The separator](#The-separator)
- [The format field](#The-format-field)
- [Decimals](#Decimals)
- [Notes](#Notes)
- [Example patches](#Example-patches)

## How it works

- **Wire text or numbers into the inlets**, **in 1** to **in 4** from top to bottom. They're joined in that order.
- **The body shows the result**, which goes out of the outlet.
- **Inlets with nothing wired in are skipped**, and so is empty text, so wiring only **in 1** and **in 3** gives `first, third`, not `first, , third`.
- The result updates as soon as any input changes, when a cable is connected (its value comes in straight away), and when one is disconnected (that piece drops out).

Numbers are turned into text as they arrive: `512.5` stays `512.5`, `0` stays `0`. Set **decimals** in the more panel to round them, or use a placeholder like `<1.1>` in a format (see [Decimals](#Decimals)).

Concat works in standalone patches pushed to the board, too.

## The separator

The **separator** in the more panel is put between each piece. It's a comma and a space (`, `) to start with.

- It's used exactly as typed, spaces included: `" "` for words, `" | "`, `" and "`, or `,` with no space for a CSV row.
- **Clear the field** for no separator: the pieces run straight together, e.g. a number and its unit, `23.5` and `C` becoming `23.5C`.
- It takes effect as you type.

In the picture the separator is a single space, which is why the field looks empty.

## The format field

Type text in **format** in the more panel, with `<1>` to `<4>` where the inputs should go, and it replaces the separator join:

`Room <1> is <2> degrees` with `kitchen` in **in 1** and `21` in **in 2** gives `Room kitchen is 21 degrees`.

- **The number in a placeholder is the inlet**, top to bottom: `<1>` is **in 1**. They can be in any order, and one can be used more than once.
- **Labels and units go in the format**, so you need a widget only for the values: no more Text widgets holding `Room is` and `degrees`.
- **An inlet with nothing wired in** gives empty text where its placeholder is.
- **Clear the field** to go back to joining with the separator.
- **separator** and **decimals** are the join's settings, so they're greyed out while a format is set. Set decimals in the placeholders instead.

The same placeholders as the [Display](https://www.netlabtoolkit.org/documentation/widgets/display/) widget's format field also pad and sign numbers:

| Placeholder | Shows | Input 5 | Input -5 | Input 0 |
|---|---|---|---|---|
| `<1>` | Input 1, as it arrives | `5` | `-5` | `0` |
| `<1.2>` | Input 1 with 2 decimal places (0 to 4) | `5.00` | `-5.00` | `0.00` |
| `<1:2>` | Input 1, padded with leading zeros to at least 2 digits | `05` | `-05` | `00` |
| `<1+>` | The same, always with a sign; zero gets a space where the sign goes | `+5` | `-5` | ` 0` |
| `<1+:2>` | Sign and padding together | `+05` | `-05` | ` 00` |

- The padding width is a single digit, 1 to 9.
- They combine in the order sign, decimals, padding: `<1+.1:2>` gives `+05.0`.
- `<1:2>` is not decimals: it pads the whole number part. Use `<1.2>` for 2 decimal places.
- Text values (not numbers) are never padded or signed.

A clock: wire hour, minute and second into **in 1** to **in 3**, and set **format** to `<1.0:2>:<2.0:2>:<3.0:2>`. Concat sends `14:05:09`.

## Decimals

**decimals**, next to the separator in the more panel, sets how many decimal places numbers are shown with in the join, `0` to `4`. Leave it empty to show numbers as they arrive. In a format, each placeholder sets its own: `<2.1>` shows input 2 with 1 decimal place, and `<2>` shows it as it arrives.

- A sensor reading of `21.4719` with **decimals** `1` (or `<1.1>` in a format) becomes `21.5`, so SpeechOut says "twenty-one point five" instead of every digit.
- A fixed number of decimals also keeps a line from changing width as the value changes.
- Numbers are rounded to the nearest value, and a value exactly halfway is rounded away from zero: `2.5` becomes `3`, `-2.5` becomes `-3`.
- Text is not affected.

## Notes

- **A piece is missing.** Check its cable goes into Concat, and that the widget is actually sending something: empty text is skipped.
- **Two separators in a row** can't happen: empty pieces are skipped, separator and all.
- **The order is wrong.** The order is the inlets' order, top to bottom. Move the cables.

## Example patches

- **Text + Data + Text → Concat → SpeechOut** — say a sentence with a changing number in it, as in the picture.
- **AnalogIn → Concat** (format `The light is <1.0> out of 1023`) **→ SpeechOut** — the same with one widget less.
- **GroveIn (Clock) → Concat** (format `<1.0:2>:<2.0:2>`) **→ Text** — a clock on the canvas.
- **AnalogIn ×3 → Concat** (separator `,`) **→ CloudOut** — send three sensor readings as one comma-separated row.
- **Text ("Tell me a fact about a") + ObjectRecog (label) → Concat** (separator a space) **→ LLM → SpeechOut** — a spoken fact about whatever the camera sees.
- **GroveIn + Text ("C") → Concat** (no separator) **→ Text** — a value with its unit on the canvas.
