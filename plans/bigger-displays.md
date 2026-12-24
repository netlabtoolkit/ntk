# Bigger displays

Status: plan (Phil, 2026-12-19). First step BUILT: the Display widget's preview is drawn from a screen profile (`SCREEN_PROFILES` in `app/scripts/views/Display/Display.js`), with the 0.96" OLED as the only profile.

## Contents

- [The idea](#The-idea)
- [Where it came from](#Where-it-came-from)
- [Today](#Today)
- [Screens worth supporting](#Screens-worth-supporting)
- [Design](#Design)
- [Screen profiles](#Screen-profiles)
- [The board says what it has](#The-board-says-what-it-has)
- [Lines and inputs](#Lines-and-inputs)
- [The preview](#The-preview)
- [Standalone](#Standalone)
- [Later](#Later)
- [Order](#Order)
- [Open questions](#Open-questions)

## The idea

The Display widget works with any screen a board can drive, not only the 0.96" 128x64 OLED. A board tells NTK what screen it has; the widget's preview draws that screen, and its lines fill as much of it as the screen holds. The ESP32 family (and the Pico 2 W) drive larger OLEDs and small color TFTs with the same CircuitPython `displayio` code.

## Where it came from

Phil, 2026-12-19, while the Display widget got a 4th line and a preview that mirrors the OLED: "at some point I'd like to support bigger displays, which the ESP32 family support".

## Today

- One screen: the SSD1306 128x64 OLED (the XIAO expansion board's, or a Grove OLED on the Pico shield), found at boot by `oled_display.py` (a copy per board).
- Six lines of the built-in 6x8 font, 21 characters each. The top three are the board's status (name, IP, signal + mode); the Display widget's lines 1-3 fill the bottom three. While its line 4 has text, the four take screen lines 3-6 and the signal + mode line gives way.
- DISPLAY_TEXT_REQUEST (0x0B) sends a JSON list of strings; the board shows what fits and ignores the rest, so older firmware shows the first three of four.
- The widget has four inputs (`LINE_COUNT`) and four line settings (prepend, append, decimals, blank, format). A line's format can use any of the four inputs.

## Screens worth supporting

| Screen | Pixels | Lines x characters (6x8 font) | Notes |
| --- | --- | --- | --- |
| SSD1306 0.96" OLED (today) | 128x64 | 6 x 21 | mono; some are yellow on the top 16 rows |
| SH1107 1.12" / 1.3" OLED | 128x128 | 16 x 21 | mono; Grove OLED 1.12" v2 is one |
| SSD1306 0.91" OLED | 128x32 | 4 x 21 | smaller: status would need to shrink |
| ST7789 1.14" TFT (ESP32-S3 TFT Feather) | 240x135 | 16 x 40, or 8 x 20 at 2x | color |
| ST7789 1.3" / 1.54" TFT | 240x240 | 30 x 40, or 15 x 20 at 2x | color |
| ILI9341 2.4"-2.8" TFT | 320x240 | 30 x 53, or 15 x 26 at 2x | color, SPI, more pins |

At 2x scale the built-in font reads well from a distance; a TFT at 1x holds more than most patches need.

## Design

### Screen profiles

A profile describes a screen in the terms the widget and firmware both need:

- `rows`, `cols` - lines and characters at the chosen text scale
- `statusRows` - rows the board keeps for its own status, top down (name, IP, signal + mode)
- `keepRows` - status rows never given up (name and IP; the mode row can be borrowed)
- later: `scale` (1 or 2), `color` (mono or color), `driver`, pixel size

The rule for where lines go is the same for every profile: the widget's lines fill the rows below the status; when more lines have text than fit, they borrow status rows from the bottom up, never the first `keepRows`. On the OLED that is exactly today's 4th-line behavior. `buildScreen()` in Display.js implements it; `oled_display.set_lines()` must follow the same rule (today it is hard-coded for the one case).

### The board says what it has

- On connect the board already sends its firmware name ("CircuitPythonFirmata NTK <build>"). It adds its screen: the profile name, or `rows`/`cols`/`statusRows` directly, in the same status message, or in DEVICE_STATUS_REPLY.
- NTK keeps it per device (as FirmwareCheck keeps the firmware version) and the Display widget aimed at that device uses it for its preview. No board connected: the default profile (the OLED), or the one last seen for that address.
- `oled_display.py` becomes `screen.py`: finds which screen is attached (I2C address and size for OLEDs; a `NTK_SCREEN` setting in settings.toml for SPI TFTs, which can't be detected), sets up `displayio`, and lays out labels from the profile. One file for all boards, in `firmware/common`, with the board-specific pins passed in.

### Lines and inputs

- Keep four inputs. A widget's body can't grow a dozen inlets, and four values cover most readouts.
- Let the widget have more lines than inputs: lines 5+ get the same settings (prepend, append, format, blank) and show fixed text or any of the four inputs through their format field. The more panel lists as many lines as the board's screen has.
- DISPLAY_TEXT_REQUEST already sends a list of any length; the 4-line limit is only in Display.js (`LINE_COUNT`, the `line[1-4]` patterns), the template, and the standalone interpreter's `_eval_display` (`for i in (1, 2, 3, 4)`, `unwired_inputs`, `display_out`'s lines list). Lift it there.
- A patch made for a big screen and pushed to a board with the small OLED shows what fits; the preview warns ("line 7 doesn't fit on this board's screen").

### The preview

- Built: drawn from `screenRows`, a list Display.js computes from the profile (`rv-each-row` in the template); status rows dimmed.
- To do: size the preview from the profile. The widget body stays 94x110, so the preview scales its font to fit `cols` across and `rows` down; a 30-row screen gets a scrolled or shrunk view, or a larger preview in a detached box like Text's display box (Phil's "screen" on the canvas).
- Color screens: the preview uses the line's color.

### Standalone

The interpreter writes `line<n>Text` for every line and `display_out` sends the full list; `screen.py` lays it out by the same rule. Nothing standalone-specific beyond lifting the 4-line limit.

## Later

- Per-line text size (2x for one big number, 1x for labels).
- Per-line color on color screens.
- Simple graphics: a bar for a value, a big centered number, a sparkline. Each is a line "kind" in the more panel rather than a new widget.
- Images from ObjectRecog / CameraIn frames on a TFT - probably its own widget.

## Order

1. Preview from a profile (BUILT 2026-12-19, OLED only).
2. Same borrow rule in `oled_display.set_lines()` for any profile; `oled_display.py` into `firmware/common` as one shared file.
3. Board reports its screen on connect; NTK keeps it per device; preview uses it.
4. Lift the 4-line limit (lines beyond the inputs, fixed text or formats).
5. First bigger screen: the SH1107 128x128 OLED (I2C, mono, same wiring as today), then an ST7789 TFT (SPI, color, needs `NTK_SCREEN`).
6. Text size and color per line; then graphics.

## Open questions

- Which bigger screen first? The SH1107 is the smallest step (I2C, mono, detectable); a TFT is the bigger payoff (color, size) but needs SPI pins and a setting.
- On a big screen, should the status stay at the top, move to one compact line, or hide after a few seconds?
- One Display widget per screen is assumed. Two screens on one board (OLED + TFT) would need a "which screen" choice (see the multi-OLED note in the Display template).
- Text scale: fixed per profile, or a widget setting?
