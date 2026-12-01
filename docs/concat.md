# Concat

Join up to four pieces of text or numbers into one line.

<img src="images/concat-patch.png" width="500" alt="Two Text widgets, holding Room is and degrees, and a Data widget sending 21, wired into Concat's first three inlets; Concat shows Room is 21 degrees, and its more panel shows the separator, a single space">

Concat takes whatever is wired into its four inlets, text or numbers, and joins them in order into one piece of text, with a separator between them. Use it to build a sentence, a label with a value in it, a line for a Display, or a row of sensor readings to send somewhere.

## Contents

- [How it works](#How-it-works)
- [The separator](#The-separator)
- [Notes](#Notes)
- [Example patches](#Example-patches)

## How it works

- **Wire text or numbers into the inlets**, **a** to **d** from top to bottom. They're joined in that order.
- **The body shows the result**, which goes out of the outlet.
- **Inlets with nothing wired in are skipped**, and so is empty text, so wiring only **a** and **c** gives `a, c`, not `a, , c`.
- The result updates as soon as any input changes, when a cable is connected (its value comes in straight away), and when one is disconnected (that piece drops out).

Numbers are turned into text as they arrive: `512.5` stays `512.5`, `0` stays `0`. To show a sensor value with fewer decimals, pass it through a Process first, or use a Display, which has its own decimals setting.

Concat works in standalone patches pushed to the board, too.

## The separator

The **separator** in the more panel is put between each piece. It's a comma and a space (`, `) to start with.

- It's used exactly as typed, spaces included: `" "` for words, `" | "`, `" and "`, or `,` with no space for a CSV row.
- **Clear the field** for no separator: the pieces run straight together, e.g. a number and its unit, `23.5` and `C` becoming `23.5C`.
- It takes effect as you type.

In the picture the separator is a single space, which is why the field looks empty.

## Notes

- **A piece is missing.** Check its cable goes into Concat, and that the widget is actually sending something: empty text is skipped.
- **Two separators in a row** can't happen: empty pieces are skipped, separator and all.
- **The order is wrong.** The order is the inlets' order, top to bottom. Move the cables.

## Example patches

- **Text + Data + Text → Concat → SpeechOut** — say a sentence with a changing number in it, as in the picture.
- **AnalogIn ×3 → Concat** (separator `,`) **→ CloudOut** — send three sensor readings as one comma-separated row.
- **Text ("Tell me a fact about a") + ObjectRecog (label) → Concat** (separator a space) **→ LLM → SpeechOut** — a spoken fact about whatever the camera sees.
- **GroveIn + Text ("C") → Concat** (no separator) **→ Text** — a value with its unit on the canvas.
