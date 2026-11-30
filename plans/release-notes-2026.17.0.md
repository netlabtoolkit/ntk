## New
- **Raspberry Pi Pico 2 W** firmware, alongside the Seeed XIAO ESP32-S3 and ESP32-C6. **Not yet tested on a Pico 2 W** - it's the Pico W firmware brought up to date, and reports are welcome. The original Pico W is no longer supported. The download's `CircuitPython` folder now has one folder per board, `XIAO` and `Pico 2 W`, each with its own readme
- **Board LED as a pin**: the board's own LED can be driven by a widget, with no wiring. On the XIAO it's pin **D11** (blink it with [DigitalOut](https://www.netlabtoolkit.org/documentation/widgets/digitalout/), dim it with [AnalogOut](https://www.netlabtoolkit.org/documentation/widgets/analogout/)); on the Pico 2 W it's pin **24** (on/off only). It stays the status light until a widget uses it, and goes back to being the status light when NTK disconnects
- **[Text](https://www.netlabtoolkit.org/documentation/widgets/text/)**: a **value** inlet that puts a value into the text where you type `{value}`, e.g. "The room is {value} degrees. What should I wear?", to build an LLM prompt from a sensor. Also **trigger** and **next** ports, and an **Only send on trigger** option. Opacity has moved to the "more" panel
- **[NeoPixel](https://www.netlabtoolkit.org/documentation/widgets/neopixel/)**: the color inlet takes a color as text, a name such as `orange` or `warm white`, or a hex color such as `#ff8000`, so a Text widget or an LLM's reply can set the color. Works in standalone patches too
- **[FaceTrack](https://www.netlabtoolkit.org/documentation/widgets/facetrack/)**: a **faces** outlet counts the faces in view, up to 5. The camera preview marks every face it finds, and simulate has a faces slider
- **[LLM](https://www.netlabtoolkit.org/documentation/widgets/llm/)**: a **think before answering** option for thinking models in Ollama (off by default, as it's much slower), and an **add model and time to the reply** option (off by default)
- **Dark mode**: NTK follows your computer's light or dark setting, or pick one in **View > Appearance** (Match System, Light, Dark). Dials fill with light as they turn up in dark mode
- **Help > Board Pinouts**: wiring diagrams for the Grove expansion boards, each in a window that stays above NTK while you wire
- **File > Open Example**: examples are grouped in folders, with a new AI example, **speech to LLM to speech**
- **Create an NTK Widget**: a guide to making your own widget, with Claude Code or by hand ([on GitHub](https://github.com/netlabtoolkit/ntk/blob/master/docs/create-a-widget.md))

## Fixes
- Two boards in one patch: [DigitalIn](https://www.netlabtoolkit.org/documentation/widgets/digitalin/) readings could go to the wrong board
- The device status check treated a board given by name (`ntk-c6.local`) and by IP address as two boards, and could hold up a widget reconnecting to it
- A board that reconnects gets one pin setup request per pin, instead of a burst of repeats (Encoder restarted its count each time)
- **[CloudOut](https://www.netlabtoolkit.org/documentation/widgets/cloudout/)** cut its input cable when switched on, and its echo guard could drop its own values. **[CloudIn](https://www.netlabtoolkit.org/documentation/widgets/cloudin/)** and CloudOut can now share a topic in one patch
- **LLM** kept its last reply but lost its prompt when a patch was opened with a cable into the prompt
- New widgets could be placed below the bottom of the window, out of reach, when a "more" panel was open. When the canvas is full, each new widget is now offset a little from the last instead of hidden under it
- A pin field showing `IN` instead of the pin typed, with a cable wired in; pin fields are wider so `D11` fits
- The first dial widget added in a session didn't follow its value: a **[Knob](https://www.netlabtoolkit.org/documentation/widgets/knob/)** in a new patch didn't move its big dial when its small one turned
- Knob's big dial, and Button's button, covered their own widget when dragged over it. The widget now stays on top
- Cmd+S and Open logged "An object could not be cloned"

## Notes
- **Firmware**: copy everything from your board's folder in the zip's `CircuitPython` folder to the board (keep your `settings.toml`), and check each copied file's size matches before resetting. The board prints `Firmware build: 2026.17.0` when it starts. Every board needs the update for the board LED pin and NeoPixel color names
- Windows: `NTK-win32-x64.zip` is an unsigned build made on a Mac, without serial support (connect boards over WiFi). Windows may warn on first launch; choose "More info" then "Run anyway". Extract it to a folder on the PC itself, not a network or shared drive. Tested in Windows 10 and 11 virtual machines
