# Text

The Text widget shows text on the canvas in a movable, resizable box — and passes that text straight through its outlet, so it can sit inline in a chain of text widgets instead of being a dead end.

<img src="images/text-body.png" width="152" alt="The Text widget: trigger port at top left and next port at top right, inlets for the text, two property inputs set to x and y, and value, showing 285 x, 50 y and value 21">

Use it as a label, a live readout of an incoming string, a scratch area you type into, a Markdown viewer for the output of an LLM or SpeechIn, or to build a prompt around a sensor reading.

## Contents

- [The on-canvas text box](#The-on-canvas-text-box)
- [How it works](#How-it-works)
- [Inserting a value](#Inserting-a-value)
- [Property inputs](#Property-inputs)
- [Trigger and next](#Trigger-and-next)
- [Import export](#Import-export)
- [Settings in the more panel](#Settings-in-the-more-panel)
- [Notes](#Notes)
- [Example patches](#Example-patches)

## The on-canvas text box

When you place a Text widget, a separate box appears on the canvas (not attached to the widget body). That box is what the audience sees.

- **Drag** it anywhere on the canvas. It stays put when you save the patch. If it ever ends up off-screen, it's clamped back to the edge so you can always reach it.
- **Resize** it from the bottom-right corner (or the bottom / right edges). The size is remembered in the patch.
- Text longer than the box **scrolls** inside it — the resize handle stays pinned in the corner while the text scrolls.
- With **Render Markdown** on (the default), the text is shown formatted — headings, **bold**, *italic*, lists, links, `code`, blockquotes, and rules. Any HTML in the text is shown as plain characters, never rendered.

## How it works

- Type into the **text** field in the "more" panel, or wire a string into the **in** inlet (from SpeechIn, an LLM, a Keyboard, CloudIn…).
- By default each new value **replaces** what's shown. Turn on **Append new text** to keep a running log instead.
- The **in** value is also sent straight out the **out** outlet unchanged — so `SpeechIn → Text → SpeechOut` shows the text *and* passes it along.
- Typing settles for about 400ms after your last keystroke before the outlet (and the on-canvas box) actually updates, so a fast typist doesn't push a new value out the wire for every character.
- The two middle inputs are **property inputs**: they move the box (x and y) to start with, and can set its opacity, font size, color, width or height instead - see below.
- The **value** inlet puts a number or word into the text - see below.

## Inserting a value

Wire a sensor (or anything else) into the **value** inlet, and type `{value}` in the text where its latest value should go:

`The room is {value} degrees. What should I wear?`

With 21 arriving on **value**, the box shows - and the outlet sends - "The room is 21 degrees. What should I wear?". Each new value updates it straight away. That makes a Text widget the way to put a sensor reading into an LLM prompt: **AnalogIn → Text (value) → LLM (prompt)**.

- A number is shown with at most two decimals (21.4567 becomes 21.46). Text passes through as it is.
- `(value)` and `[value]` work too, in any case, so `(Value)` is fine.
- `{value}` can appear more than once; every one is filled in.
- With no `{value}` in the text, the value is added at the end, after a space.
- Until a value arrives, `{value}` shows as typed.
- In **Append new text** mode, a new value is used the next time text arrives, so a sensor doesn't add a line for every reading.
- The widget body shows the latest value next to **Value**.

**With an LLM, decide when it asks.** A sensor changes all the time, and the LLM's auto-send fires once a changing prompt has been still for its settle time - so it would ask again whenever the reading settles. To ask only when you want, use the Text widget's **trigger** (below).

## Property inputs

The second and third inputs each have a menu in the more panel's **input properties** section (**input 2**, **input 3**) that says what they set. They start as **x** and **y**, so a new Text widget works as before; pick another property to drive something else with the same input:

| Property | What the value does |
|---|---|
| x, y | the box's position in pixels |
| opacity | 0 (invisible) to 100 (solid) |
| font size | the text size in pixels |
| color | a color name or `#rrggbb`, or a number from 0 to 1023 that picks a hue around the color wheel |
| width, height | the box's size in pixels |

The body shows each input's property and its current value, e.g. `285 x`, and hovering over the input shows its property. To try a property without wiring anything in, **drag its number in the body up or down**: by 2 per pixel (1 for opacity, a quarter for font size), or ten times as fast with Shift held. The number is highlighted while you drag. Dragging color goes around the color wheel; a color set by a number shows that number (0-1023) in the body. You can still drag the box or type in the more panel; the next value that arrives sets the property again. Changing a menu keeps the cable: from then on the value drives the new property, and the old one stays where it was.

A patch saved before property inputs existed loads with its X and Y cables on these two inputs, set to x and y.

## Trigger and next

The two small ▸ ports on the title bar control when the text goes out:

- **trigger** (left) - sends the text out the outlet when its value rises past 512, e.g. from a button through DigitalIn, a Pulse, or SpeechIn's next.
- **next** (right) - sends 1023 for a fifth of a second, then 0, just after a triggered send. It flashes amber as it does.
- **Only send on trigger** (in the "more" panel, off by default) - the text goes out only when triggered. The on-canvas box still shows every change as it happens. Off, the text also goes out whenever it changes.

To ask an LLM about a sensor when you press a button: sensor → Text's **value**, button → Text's **trigger**, tick **Only send on trigger**, then Text's outlet → the LLM's **prompt** and Text's **next** → the LLM's **trigger**. Each press sends the prompt with the current reading - even when the reading hasn't changed since last time, because next is what makes the LLM ask.

## Import export

In the "more" panel, below the text:

- **import…** — open a `.txt` or `.md` file from disk; its contents load into the widget (and flow out the outlet).
- **export…** — save the current text to a file. The default name is `text.md`.

The **stats** section analyses the text, updating live as it changes:

- **word count**
- **top words** — the 5 most frequent words, with how often each appears (case-insensitive, punctuation stripped, common function words and one/two-letter words skipped).
- **keywords** — the 5 strongest key phrases of up to three words, e.g. "rooftop solar panels" rather than just "solar". They are worked out from the text itself, with no language model involved: a phrase ranks higher the more often it appears and the more its words turn up inside longer phrases. On a very short text this is little more than a list of its phrases in order.

## Settings in the more panel

<img src="images/text-more.png" width="268" alt="The Text more panel: an open text to display section with Render Markdown beside its heading, the text box, the {value} hint, import and export buttons, and the Append new text and Only send on trigger checkboxes; below them four folded sections with their values: box 225 × 110, font 18px, input properties x, y and stats 13 words">

The text and how it arrives are in the **text to display** section at the top, open by default. Everything else is folded into four sections, each showing its current values in grey; click one to open it.

- **text to display** — the string to show. The **in** inlet writes here too. Type `{value}` where the **value** inlet's latest value should go.
- **Render Markdown** (beside the heading) — format the text as Markdown (on by default). Turn it off to show the raw characters, e.g. to display Markdown source.
- **import…** / **export…** — see "Import export".
- **Append new text** — add each incoming value to the end instead of replacing.
- **Only send on trigger** — send the text out only when the trigger port rises past 512 (see "Trigger and next").
- **box** — the on-canvas text box:
  - **Hide text display / Show text display** — toggle the box. Hide it when you're using the widget only as an inline pass-through or a prompt source and don't want the box in the way. The state is saved with the patch.
  - **width** / **height** — box size in pixels. Also set by dragging the resize handle.
  - **class** — a CSS class name put on the text element, for styling from a custom stylesheet.
  - **opacity** — how see-through the box is, from 0 (invisible) to 100 (solid, the default).
- **font** — **size** (e.g. `18px`), **color** (hex like `#000000`), **style** (Italic, Bold) and **family** (Arial, Tahoma, Georgia, Times, Courier New). These apply to Markdown-rendered text too; headings keep their relative size, bold/italic emphasis stays, and `code` stays monospace.
- **input properties** — **input 2**, **input 3**: what the second and third inputs set (see "Property inputs").
- **stats** — the word count (in the heading), top words and keywords (see "Import export").

## Notes

- The Markdown renderer is a lightweight built-in subset, not a full Markdown engine — it covers the common cases (headings, emphasis, lists, links, code spans and fences, blockquotes, horizontal rules) and ignores the rest.
- HTML and script in the incoming text are always escaped, so text from an inlet, a file, or an LLM can't run code in the patch.
- The pass-through outlet means a Text widget added mid-chain won't break the signal — whatever arrives on **in** still reaches the next widget.

## Example patches

- **SpeechIn → Text** — show what was just said, formatted.
- **LLM → Text** (Render Markdown on) — display a generated answer with headings and lists.
- **CloudIn → Text → SpeechOut** — show an incoming feed value and read it aloud.
- **AnalogIn → Text (value) → LLM → SpeechOut**, with a button on Text's trigger and Text's next on the LLM's trigger — ask about a sensor reading on demand, e.g. "The light level is {value} out of 1023. Describe the room's mood in one sentence."
- **Text → LLM** — type a prompt in the box and send it to a model. 