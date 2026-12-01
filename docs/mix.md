# Mix

Combine up to four values into one: the latest, the average, the total, the smallest or the largest.

<img src="images/mix-patch.png" width="720" alt="Two AnalogIns on A0 and A1, with output ranges 0 to 255, sending 179 and 80 into a Mix set to avg; Mix sends their average, 130, to an AnalogOut on D7">

Mix takes up to four inputs and turns them into one value. It can pass on whichever input changed last, so several widgets can drive the same thing, or work out the average, sum, product, smallest or largest of them: the average of two light sensors, the closest of several distance sensors, a total from several knobs.

## Contents

- [How it works](#How-it-works)
- [The six ways to mix](#The-six-ways-to-mix)
- [Settings in the more panel](#Settings-in-the-more-panel)
- [Notes](#Notes)
- [Example patches](#Example-patches)

## How it works

- **Wire up to four values into the inlets.** Their values are shown down the left of the body; `--` means nothing is wired in.
- **Choose how to mix them** in the menu in the body. It's **latest** to start with.
- **The number at the top right** is the result, sent out of the outlet.

The result is worked out again each time an input changes. Inputs with nothing wired in are left out, so with two inputs wired, **avg** is the average of those two.

Mix works in standalone patches pushed to the board, too.

## The six ways to mix

| Menu | Sends | Use it for |
|---|---|---|
| **latest** | the value of whichever input changed last | letting several widgets control one thing, e.g. a knob and a sensor both moving a servo |
| **avg** | the average of the wired inputs | steadying several sensors measuring the same thing, as in the picture |
| **sum** | the inputs added together | a total, e.g. several knobs adding up |
| **mult** | the inputs multiplied together | scaling one value by another, e.g. a level times an on/off switch (0 or 1) |
| **min** | the smallest input | the closest of several distance sensors |
| **max** | the largest input | the brightest of several light sensors, or the loudest of several inputs |

**latest** passes text through as well as numbers, so it can join several text sources (a SpeechIn, an LLM and a Data widget) into one stream. The other five work on numbers only, and leave out any input sending text.

## Settings in the more panel

<img src="images/mix-more.png" width="192" alt="The Mix more panel: the ignore blank inputs (latest) checkbox, unticked">

- **ignore blank inputs (latest)** — with **latest**, skip an input that changes to empty text, so the last real value stays. Useful when a text source clears itself between messages. Off by default.

## Notes

- **Changing the menu** takes effect the next time an input changes.
- **sum** and **mult** can go far past 1023. Put a Process after Mix to bring the result back into the range the next widget expects.
- **The output doesn't change** when nothing wired in sends a number (with avg, sum, mult, min or max). Check the values down the left.

## Example patches

- **AnalogIn (light sensor) ×2 → Mix (avg) → AnalogOut** — one steady light level from two sensors, as in the picture.
- **AnalogIn (knob) + AnalogIn (distance sensor) → Mix (latest) → Servo** — the servo follows whichever moved last.
- **AnalogIn (distance sensor) ×2 → Mix (min) → IfThen** — something happens when anything comes close to either sensor.
- **SpeechIn + LLM → Mix (latest) → Text** — one box shows the latest message from either.
