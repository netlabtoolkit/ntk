# NTK changes from 2.0.0-alpha.4 to alpha.6

The significant changes for users, from 2.0.0-alpha.4 through alpha.6 (2026-12-17 to 2026-12-29), grouped by theme, with the release each arrived in. The full notes are on each [GitHub release](https://github.com/netlabtoolkit/ntk/releases).

## Contents

- [Setting up boards](#Setting-up-boards)
- [The canvas](#The-canvas)
- [Boards](#Boards)
- [Widgets](#Widgets)
- [Security and fixes](#Security-and-fixes)
- [Changes to existing patches](#Changes-to-existing-patches)
- [Known issues](#Known-issues)

## Setting up boards

- **[Set Up Board](https://www.netlabtoolkit.org/set-up-board/)** (alpha.6), in the NTK app under Device > Set Up Board…. It updates a board to CircuitPython 11.0.1 and NTK's firmware, and keeps your WiFi settings and files. It also sets up new boards from scratch: a XIAO ESP32-S3 (even straight from the factory), a XIAO ESP32-C6 (over USB, no drive needed) or a Pico 2 W. A board without WiFi gets a form for the network and its name, and **Use This Board** points NTK at it. No terminal or Python is needed, on Mac or Windows.
- **Firmware check** (alpha.5, extended in alpha.6). NTK says when a board's firmware or CircuitPython is out of date, and its button opens Set Up Board.
- **CircuitPython 11.0.1** (alpha.6):
  - The C6's WiFi no longer drops out, its 50 ms speed limit is gone, and its [Encoder](https://www.netlabtoolkit.org/documentation/widgets/encoder/) counts fast spins.
  - The Pico 2 W rejoins WiFi after a restart.
  - [GroveIn](https://www.netlabtoolkit.org/documentation/widgets/grovein/) loads a sensor's driver only when that sensor is plugged in, which saves memory.

## The canvas

- **[Macros](https://github.com/netlabtoolkit/ntk/blob/dev/docs/macro.md)** (alpha.4). Select widgets and use Edit > Make Macro to group them into one widget.
- **Cables** (alpha.4):
  - Their color shows what they carry: green for numbers, orange for text, violet for trigger and next.
  - Right-click a cable for Show Value or Delete Cable.
- **Toolbar** (alpha.5 and alpha.6): three labeled sections (Patch, Device, View), a tooltip on every button, and a Pinouts flyout for the board diagrams.
- **Add Widgets** (alpha.5): rest the pointer on a name to see what the widget is for.

## Boards

- **Board clock** (alpha.5). NTK sets the board's clock whenever it connects, and the board keeps time by itself.
- **The board's own LED** (alpha.5). New [AnalogOut](https://www.netlabtoolkit.org/documentation/widgets/analogout/) and [DigitalOut](https://www.netlabtoolkit.org/documentation/widgets/digitalout/) widgets start on it.
- **[Display](https://www.netlabtoolkit.org/documentation/widgets/display/)** (alpha.5) has a 4th line.

## Widgets

- **[Tween](https://www.netlabtoolkit.org/documentation/widgets/tween/)** (alpha.4 and alpha.5):
  - Changes take effect while it plays.
  - It can loop back and forth.
  - It starts on an ease-in-out curve.
  - Returning to the start takes time in proportion to the distance.
- **[Button](https://www.netlabtoolkit.org/documentation/widgets/button/)** (alpha.5.1): a trigger port, so a sensor or another widget can press it, and **on text** to send a word.
- **[Data](https://www.netlabtoolkit.org/documentation/widgets/data/)**: a trigger port (alpha.4).
- **GroveIn** (alpha.5):
  - A dial or bars for its readings.
  - It says where to plug in a sensor it can't find.
- **[AnalogIn](https://www.netlabtoolkit.org/documentation/widgets/analogin/) inv**: mirrors the dial too (alpha.5).
- **[Pulse](https://www.netlabtoolkit.org/documentation/widgets/pulse/)**: has a 50 ms minimum (alpha.5).
- **Patches** carry a format number, so an older NTK can say a patch needs a newer one instead of opening it half-right (alpha.5).

## Security and fixes

- NTK's built-in server answers only NTK's own window, and a patch can't hide a script in a GroveIn (alpha.5).
- [LLM](https://www.netlabtoolkit.org/documentation/widgets/llm/) keys are sent only to their own provider, never to an address saved in a patch (alpha.5.1).
- Pull no longer crashes a C6 (alpha.6). Monitor now blocks Clear (alpha.6).
- Dark mode: the orange "on" highlights appear again (alpha.5.1).

## Changes to existing patches

- **Pulse**: a time under 50 ms now runs at 50, and a burst with time 0 now runs at 50 ms instead of 1 second per pulse.
- **Tween**: returning to the start from partway is quicker than before.
- **GroveIn**: patches are saved with the new name GroveIn instead of GroveSensor, which an NTK older than alpha.5 doesn't know.
- **LLM**: if you typed a proxy address into **base URL** for Anthropic or GreenPT, your key is no longer sent there (alpha.5.1).

## Known issues

- Pushing a patch that has a [Knob](https://www.netlabtoolkit.org/documentation/widgets/knob/) is refused.
- Live pulses faster than about 70 ms can leave a board's pin steady.
- Grove sensors don't work on the Pico 2 W yet, apart from the Clock.
- [Code](https://www.netlabtoolkit.org/documentation/widgets/code/) and [HTML](https://www.netlabtoolkit.org/documentation/widgets/html/) widgets run their code as soon as a patch opens, so only open patches from people you trust. A warning is planned.
