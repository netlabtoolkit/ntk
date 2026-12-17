# Data

Step through a list of words or numbers, in order or at random.

<img src="images/data-body.png" width="152" alt="The Data widget: two inlets on the left, the input 700, the item number 2 of 7, the current item cherry, the order menu set to ordered, and the Text Data and Numeric Data choices">

Data holds a list, such as words, phrases, names or numbers, and sends one item from it at a time. Each time its input rises, it sends the next one: in order, backwards, or at random. Use it to give a different answer each time a button is pressed, cycle through messages on a Display, or pick random numbers.

## Contents

- [How it works](#How-it-works)
- [Inlets and outlet](#Inlets-and-outlet)
- [Order](#Order)
- [Text and numbers](#Text-and-numbers)
- [Settings in the more panel](#Settings-in-the-more-panel)
- [Standalone patches](#Standalone-patches)
- [Notes](#Notes)
- [Example patches](#Example-patches)

## How it works

- **Put your list in** the box at the top of the "more" panel, separated by commas: `apple,banana,cherry`. A new Data widget starts with a list of eight fruits.
- **Step through it** by wiring something into the first inlet: each time the value rises past 512, the next item is sent. Or click the item number at the top right of the body (`2 of 7`) to step by hand, with nothing wired in.
- **The body shows** the input value (top left), the current item's number in the list (top right), and the item itself under them.

Items are numbered from 0, so in a list of eight items the number runs from `0 of 7` to `7 of 7`. When the list is used up, it starts again from the beginning (with a new order, for the random orders).

## Inlets and outlet

- **trigger** (▸ in the header) — sends the next item each time it rises past 512, like **in** with its default settings. Wire a Button or another widget's **next** here.
- **in** (first inlet) — sends the next item each time the value rises past 512. It has to drop below 512 again before the next rise counts. The range and the number of steps can be changed in the more panel (see **segments**).
- **index** (second inlet) — sends the item at that position in the current order: 0 sends the first, 1 the second, and so on. Use it to pick an item directly, e.g. from a Count. It doesn't change where **in** carries on from.
- **out** (outlet) — the item: a word or phrase for a text list, a number for a numeric one.

## Order

The menu in the body sets the order items are sent in:

- **ordered** — first to last, then round again.
- **reverse** — last to first.
- **randFull** — every item once, in a shuffled order, then a new shuffle. Nothing repeats until all have been used.
- **randNoRep** — any item at random, but never the same one twice in a row.
- **randAny** — any item at random, repeats allowed.

The **Ordered Database** box in the more panel shows the order in use, numbered, so you can see what's coming next.

## Text and numbers

- **Text Data** — the items are the words or phrases in the list box, split at the **delimiter** (a comma by default). Use `\n` as the delimiter to put one item on each line, which lets items contain commas.
- **Numeric Data** — the items are the whole numbers from the **Numeric range**, 0 to 1023 by default. With **randAny**, that's a random number generator; with **ordered**, a counter.

## Settings in the more panel

<img src="images/data-more.png" width="192" alt="The Data more panel: Text section with delimiter comma and the list of fruits, Numeric range 0 to 1023, Trigger Input Settings range 512 to 1023 and segments 1, and the Ordered Database box listing 0) apple, 1) banana, 2) cherry, 3) date">

- **Text: delimiter** — what separates the items in the list, a comma by default. `\n` means a new line.
- **Text: list box** — the items.
- **Numeric: range** — the lowest and highest number, for Numeric Data.
- **Trigger Input Settings: range** — the part of the **in** inlet that counts, 512 to 1023 by default.
- **Trigger Input Settings: segments** — how many steps that range is split into, 1 by default. With more than 1, moving the input from one step to the next also sends the next item, so turning a knob across its range steps through several items.
- **Ordered Database** — the order in use (see **Order**). It's for reading: typing in it doesn't change the list.

## Standalone patches

Data works in a patch pushed to the board, e.g. to step a Display through a list of messages without NTK connected.

## Notes

- **Nothing is sent when the input changes.** The input has to rise past 512 (or into the next segment). A value that stays high sends only one item: it has to drop below 512 and rise again.
- **The list came out wrong.** Check the delimiter matches what separates your items, and that there's no comma at the end of the list (that adds an empty item).
- **The same item came twice in a row.** That's possible with **randAny**. Use **randNoRep** or **randFull** to avoid it.

## Example patches

- **Button → Data → SpeechOut** (text) — a different phrase spoken at each press: wire the Button into Data's **in**, Data's **out** into SpeechOut's text inlet, and the Button into SpeechOut's **trigger** as well.
- **Pulse → Data → Display** — a board's screen that shows the next message every few seconds.
- **Pulse → Data (Numeric, randAny) → Servo** — a servo that moves to a random position on each pulse, with the numeric range set to 0-180.
- **Count → Data** (index) — pick an item by number.
- **Data → Text** (value) **→ LLM** — a different topic in each prompt.
