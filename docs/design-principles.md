# Design Principles

The ideas that shape NTK, its widgets and its help pages. Use them when you change NTK or [create a widget](create-a-widget.md).

## Contents

- [Mission](#Mission)
- [Widgets](#Widgets)
- [Interface](#Interface)
- [Boards](#Boards)
- [Help pages](#Help-pages)

## Mission

- **Quick, easy prototyping for people who don't code.** Designers and other non-technical people build tangible, IoT and AI-assisted interactions by dragging widgets and wiring them, with no code for the common case.
- **Protect people's patches.** A saved patch or macro opens and behaves the same in a new version of NTK. When a change can't avoid affecting one, the release notes say so, in plain words.
- **Simplify rather than preserve, inside NTK.** Keeping something only because the 2014-2017 architecture had it is not a reason on its own.

## Widgets

- **Show what's happening.** Make every change of state visible: waiting, recording, running, a value passing through. A change people can't see looks like a widget that's broken. IfThen blinks while it waits, Gesture shows a match meter, and cables show what flows through them with their color, moving dots and an optional value label.
- **Testable without hardware.** Where it makes sense, give a widget its own control to simulate its input, such as Knob's dial, Gesture's dial, SpeechOut's speak button or a Macro In's dial. A whole patch can be built and checked before anything is plugged in.
- **Expert by default.** Build in the expertise, so a widget does what a novice wouldn't know they need. Good defaults and quiet corrections carry knowledge the user doesn't have to learn first: AnalogOut's gamma correction makes an LED dim evenly, Tween starts on an ease-in-out curve and returns in proportional time, and new outputs start on the board's own LED. Keep each expert choice visible and changeable in the more panel, never hidden.
- **One size.** Every widget's body is the same size. Put the most-used controls in the body, and settings and tuning in the **more** panel, rather than growing the body to fit more.
- **More panel in one column.** Labels on consecutive rows share one width, so every field, menu and checkbox starts at the same left edge.
- **Trigger and next for anything that takes time.** Widgets that play over time - Tween, Pulse, Scene, Sequence, speech, macros - have trigger and next ports, so they chain the same way. See [Chaining Widgets - Trigger and Next](https://www.netlabtoolkit.org/chaining-widgets/).

## Interface

- **Minimal on screen.** Keep as few controls on screen as possible. New commands go in menus, with keyboard shortcuts, not in new toolbar buttons.
- **Plain, consistent words.** Labels name what the user can see - "Return to start when in drops", not "on stop". American spelling throughout.

## Boards

- **One patch, in NTK or on the board.** A patch made in NTK runs on a board by itself, through Push or Export, with the same widgets behaving the same way. NTK prepares it for the board, for example by turning macros back into plain widgets and cables, so the board never needs to know about them.

## Help pages

- **Every widget has a help page,** linked from its more panel.
- **Page format:** a Contents list whose links match the heading text, no punctuation in headings, screenshots of the widget and its more panel at 2x, and one line per paragraph with no hard line breaks.
- **Release notes** link every widget they mention to its help page, and start with **Will this change my patches?**, even when the answer is "No".
