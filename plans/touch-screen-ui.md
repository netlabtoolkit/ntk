# Touch screen UI

**Status:** a long-term idea (2027-01-02), not a commitment. Nothing is built or scheduled. Phil asked for "a set of improved widgets like text, knob, image and button to compose a ui for a touch screen", and leans to a UI kit. The rest is suggested (Claude) unless marked.

## Contents

- [The idea](#The-idea)
- [Why a kit](#Why-a-kit)
- [What exists today](#What-exists-today)
- [The kit](#The-kit)
- [Styling](#Styling)
- [Where it runs](#Where-it-runs)
- [Local AI](#Local-AI)
- [Order](#Order)
- [Open questions](#Open-questions)

## The idea

Compose a touch screen interface on the NTK canvas from a small set of widgets, arranged inside a frame the size of the real screen. Each part is a normal widget with inlets and outlets, so the screen is wired to sensors, outputs and AI like anything else.

## Why a kit

Phil leans to a kit over drawing an interface (for example in Figma, with touch areas on top), because drawing one "would get complicated in terms of interaction". A drawn slider is only a picture: someone still has to say what moves, how far, what pressed looks like, and what happens when a finger slides off. A kit settles that once, in line with "Expert by default" in the [design principles](../docs/design-principles.md).

The cost is that projects can look alike. So: **NTK owns the behavior, students own the look** (see [Styling](#Styling)).

## What exists today

- Text, Image, Knob and Button have display boxes on the canvas. **Show/Hide Widgets** and **Full Screen** leave only those boxes, which already makes a simple interface.
- Button handles touch events in its code, and NTK loads jQuery UI Touch Punch, which turns touches into drags. Not tried on a touch screen, nor with two fingers at once.
- On a board, only the Display widget draws to a screen, and it's text only. [bigger-displays.md](bigger-displays.md) plans larger and color screens, and screen profiles, but not touch.

Missing: a screen frame, a shared theme, snapping and alignment, a slider, a toggle and pages.

## The kit

| Part | Direction | NTK handles |
|---|---|---|
| Button | touch to value | pressed look, sliding off, minimum size |
| Toggle | touch to value | on and off looks, keeping its state |
| Slider | touch to value | dragging, range, easing |
| Knob | touch to value | turning without jumping to the finger |
| Text | value to screen | wrapping, fitting the box |
| Image | value to screen | scaling, swapping pictures |
| Page | value to screen | showing one group of parts at a time |

Improve the widgets that exist rather than adding touch versions of them: one widget, with a choice of where it shows (canvas or board screen). That keeps to "One patch, in NTK or on the board".

## Styling

1. **Theme:** color, font and corners for the whole screen. The default.
2. **Theme plus your own pictures:** replace a button's two looks or a slider's handle with an image. The interaction stays the same. Suggested.
3. **Full styling per part:** the most freedom, but brings back the complexity the kit avoids.

Option 2 is like a student's paper shape on a servo: NTK moves it, they decide what it is.

## Where it runs

| | Work | Result |
|---|---|---|
| **A. A computer with a touch screen** | smallest: NTK in full screen | mostly today's widgets, but a computer inside the object |
| **B. On a board** | largest: each part drawn again in CircuitPython | self-contained and cheap, with a simpler look |
| **C. A tablet's browser** | medium: NTK serves the page | looks as it does on the canvas, but reopens the browser access removed in alpha.3 |

Suggested: design for B, test with A. Limit the kit to what can look the same in both. HTML, Video and web fonts won't carry over to a board.

**Boards (checked 2027-01-02):**

- CircuitPython 11 has a faster `displayio`, built on LVGL, on the ESP32-P4, the ESP32-S31 and some S3 boards ([release notes](https://blog.adafruit.com/2026/12/07/circuitpython-11-0-0-released/)). No ready-made buttons or sliders were found in it, so NTK would draw its own.
- ESP32-S31 support in CircuitPython is still alpha.
- No XIAO ESP32-S31 is on sale. A "XIAO ESP32-S31 Sense" appears in a [draft bootloader change](https://github.com/adafruit/tinyuf2/pull/631) from November 2026, which says the board isn't released.
- GUITION sells an S31 kit with a 7-inch 1024x600 touch screen, about $29 in November 2026. Not tried.

## Local AI

Phil is thinking of a touch screen together with local AI, in the longer run. Suggested: keep the AI on a Mac or Pi nearby and the screen on the object, talking over WiFi, so the AI can improve without changing the object. This is option C (a hub) in [raspberry-pi-port.md](raspberry-pi-port.md). If the object has to be self-contained, it needs a Pi 5 class computer instead.

## Order

1. **Try today's widgets** in full screen on a touch computer, with someone who hasn't seen NTK. Note which parts they miss.
2. Screen frame and theme.
3. Button, Slider, Text and Image inside the frame.
4. Page, then Toggle and Knob.
5. Draw the same parts on a board, first on an S3 with a touch screen.

## Open questions

- What did students last try to make with a screen, and which parts would it have needed?
- How big is the screen: palm-sized or tablet-sized?
- Can a value set a part, so a sensor moves the slider? Then a finger and a sensor can compete for it, and something has to decide who wins.
- Should one part not be a control at all, such as a face, an eye, or a surface that notices being touched? The others all come from phones and hi-fis.
- When does a screen make a thing feel more alive, and when does it turn it back into a phone?
