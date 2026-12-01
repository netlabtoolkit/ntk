# Keyboard

Use the computer's keyboard as a control: send a key's code, or a value while one key is held.

<img src="images/keyboard-patch.png" width="410" alt="A Keyboard widget with Trigger ticked and key 32 (space), wired to a DigitalOut on pin D11: space is held, so Keyboard sends 1023 and the DigitalOut's simulated LED is lit">

Keyboard listens to the keys you press while NTK is the active window. It works two ways:

- **Every key** — it sends each key's code as you press it: 65 for A, 32 for space, 13 for Enter.
- **One key as a button** — with **Trigger** ticked, it sends a high value while one chosen key is held and a low value when it's let go, like a push button. In the picture, holding the space bar lights the board's LED.

Its **next** port pulses on each key press, so a key can start a Scene, a Sequence or a SpeechOut.

## Contents

- [How it works](#How-it-works)
- [One key as a button](#One-key-as-a-button)
- [Key codes](#Key-codes)
- [Trigger and next](#Trigger-and-next)
- [Notes](#Notes)
- [Example patches](#Example-patches)

## How it works

<img src="images/keyboard-body.png" width="152" alt="The Keyboard widget: the next port on the title bar, the last key's code 32 on the left and the output 1023 on the right, Trigger ticked with key 32, and the range 0 and 1023">

- **Press a key** while the NTK window is in front. The number on the left of the body is the code of the last key pressed.
- **The number on the right** is what's sent out of the outlet: the key's code, or with **Trigger** ticked, the high or low value.
- Keyboard has no inlets and no more panel: its settings are in the body.

## One key as a button

1. **Tick Trigger.**
2. **Type the key's code** in the field beside it (see **Key codes**). It's 32, the space bar, to start with.
3. **Set the two values** in the fields below: the left one is sent while the key is up (0 by default), the right one while it's held down (1023).

While the key is held, Keyboard sends the right-hand value; let go, or press any other key, and it sends the left-hand one. With Trigger off, these two fields aren't used.

## Key codes

To find a key's code, press it and read the number on the left of the body. Some common ones:

| Key | Code |
|---|---|
| A to Z | 65 to 90 (capitals and small letters are the same) |
| 0 to 9 (top row) | 48 to 57 |
| Space | 32 |
| Enter | 13 |
| Escape | 27 |
| Arrows: left, up, right, down | 37, 38, 39, 40 |

## Trigger and next

The small ▸ port on the right of the title bar is **next**. It sends 1023 for a fifth of a second, then 0, each time a key is pressed, and flashes amber. With **Trigger** ticked, it only pulses for the trigger key. Holding a key down sends **next** once, not over and over.

Wire **next** into the **trigger** of another widget to start it with a key: a [Scene](https://www.netlabtoolkit.org/documentation/widgets/scene/), a Sequence, a SpeechOut, an Audio or Video.

## Notes

- **Keyboard hears every key pressed in NTK**, including keys you type into a text field in another widget. While you're typing a prompt or a label, Keyboard reacts too; untick Trigger or remove the cable while you edit, if that matters.
- **Nothing happens.** Click on an empty part of the canvas so the NTK window is in front, then press the key.
- **Holding a key** makes the computer repeat it, so without Trigger the code is sent again and again while the key is down. With Trigger, the high value just stays on.
- Keyboard runs in NTK only, not in standalone patches pushed to the board.

## Example patches

- **Keyboard (Trigger, space) → DigitalOut** — hold the space bar to light an LED, as in the picture.
- **Keyboard (next) → Sequence** (trigger) — each key press plays a movement on a servo or an LED.
- **Keyboard (Trigger, Enter) → Count** — count how many times Enter is pressed: set the trigger key to 13.
- **Keyboard (next) → SpeechIn** (trigger) — press a key to start listening.
