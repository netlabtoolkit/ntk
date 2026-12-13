# Watch

See the values passing along a cable while you build a patch.

<img src="images/watch-body.png" width="156" alt="The Watch widget: a list of values with the newest, &quot;23&quot; in quotes because it is text, in bold at the top, the numbers 790, 515, 512, 340, 120 and 0 in grey below, and a footer with the count 7 and pause and clear buttons">

Put a Watch in the middle of a cable to see what's going through it. Whatever arrives at its inlet goes straight out of its outlet, unchanged, so the patch works exactly as before, and the body lists the values as they arrive, newest at the top. Use it instead of a Text widget when debugging: it's one small box, with no text box on the canvas.

## Contents

- [How it works](#How-it-works)
- [Text or number](#Text-or-number)
- [Settings in the more panel](#Settings-in-the-more-panel)
- [Notes](#Notes)

## How it works

- **Wire it in between two widgets**: the cable from the first into Watch's inlet, and Watch's outlet into the second. Or wire only the inlet, to watch a value without passing it on.
- **The newest value is at the top, in bold.** Older ones fade below it; the body shows as many as fit.
- **The number at the bottom** counts the values that have arrived since the last clear.
- **pause** freezes the list so you can read it. Values keep passing through and being counted; **resume** shows the latest again.
- **clear** empties the list and the count.
- A value is shown as soon as a cable is connected, even before it changes.

## Text or number

Text is shown in quotes and numbers without: `"23"` is text, `23` is a number. They look the same in most widgets but don't always behave the same: decimals only round numbers, for example, and some widgets only act on numbers. If a patch isn't doing what you expect, a Watch on the cable shows which one is arriving.

## Settings in the more panel

- **text in quotes** — on by default. Untick it to show text as it is.
- **time between values** — shows, in front of each value, how many milliseconds passed since the one before (`+250`). Useful for checking how often a sensor reports, or how long a step takes.

## Notes

- Watch keeps the last 40 values.
- It works in standalone patches on the board, as a plain pass-through: the patch keeps working, there's just no list to see.
