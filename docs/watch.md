# Watch

See the values passing along a cable while you build a patch.

<img src="images/watch-body.png" width="156" alt="The Watch widget: a list of values with the newest, &quot;23&quot; in quotes because it is text, in bold at the top, the numbers 790, 515, 512, 340, 120 and 0 in grey below, and a footer with the count 7 and pause and clear buttons">

Put a Watch in the middle of a cable to see what's going through it. Whatever arrives at its inlet goes straight out of its outlet, unchanged, so the patch works exactly as before, and the body lists the values as they arrive, newest at the top. Use it instead of a Text widget when debugging: it's one small box, with no text box on the canvas.

## Contents

- [How it works](#How-it-works)
- [Repeated values](#Repeated-values)
- [Text or number](#Text-or-number)
- [Graph](#Graph)
- [Settings in the more panel](#Settings-in-the-more-panel)
- [Notes](#Notes)

## How it works

- **Wire it in between two widgets**: the cable from the first into Watch's inlet, and Watch's outlet into the second. Or wire only the inlet, to watch a value without passing it on.
- **The newest value is at the top, in bold.** Older ones are in grey below it; scroll the list to see them all. While you're scrolled down, new values arrive at the top without moving what you're reading.
- **The number at the bottom left**, below the line, is a count: how many values have arrived since the last clear. It isn't one of the values.
- **pause** freezes the list (or the graph) so you can read it. Values keep passing through and being counted; **resume** shows the latest again.
- **clear** empties the list, the graph and the count.
- **graph** draws the numbers as a graph instead of listing them (see [Graph](#Graph)).
- A value is shown as soon as a cable is connected, even before it changes.
- **Numbers** are shown to at most 4 decimal places: `0.123456` shows as `0.1235`. The value passed on is unchanged.

## Repeated values

A cable only carries a value when it changes: if Decide gives the same answer twice, nothing is sent the second time, so Watch has nothing new to show. To see every time something happens, wire a **next** port into Watch's **trigger** (the ▸ on the left of its title bar): each time trigger rises past 512, Watch adds an entry for its current value, marked ▸, even if it's the same as before. For Decide, wire its **next** into Watch's trigger and its outlet into Watch's inlet, and each decision gets a line.

## Text or number

Text is shown in orange and numbers in the usual color, so the text "23" stands out from the number 23. Empty text shows as `""`. A cable carrying text is orange too. They look the same in most widgets but don't always behave the same: decimals only round numbers, for example, and some widgets only act on numbers. If a patch isn't doing what you expect, a Watch on the cable shows which one is arriving.

## Graph

Tick **graph**, under the list, to draw the numbers instead of listing them. The newest value is at the right, and the graph scrolls with time over the last **graph secs** (10 seconds by default), so a value that holds steady draws a flat line and each change is a step. The scale runs from 0 to 1023 and widens to fit values outside that; the current value is at the top right. Text isn't drawn. Use it to see how a sensor moves, how noisy it is, or how smoothly a Tween changes.

## Settings in the more panel

- **time between values** — shows, in front of each value, how many milliseconds passed since the one before (`+250`). Useful for checking how often a sensor reports, or how long a step takes.
- **graph secs** — how many seconds the graph shows, from its left edge to now.

## Notes

- Watch keeps the last 40 values.
- It works in standalone patches on the board, as a plain pass-through: the patch keeps working, there's just no list to see.
