# OSCIn

Receive values from other software or devices over the network, using OSC.

<img src="images/oscin-patch.png" width="470" alt="An OSCIn listening on port 9000 for the message /ntk/in/1, with in range 0 to 1023 and out range 0 to 180; it has received 614 and sends 108 to a Servo on D6">

OSCIn receives [OSC](https://en.wikipedia.org/wiki/Open_Sound_Control) messages, the network messages that music and media software use to talk to each other, and sends the number in them out of its outlet. Use it to drive a patch from Max, Pure Data, TouchOSC on a phone, SuperCollider, Processing, Unity, a lighting desk, or another copy of NTK.

## Contents

- [How it works](#How-it-works)
- [Connecting another application](#Connecting-another-application)
- [Settings](#Settings)
- [Notes](#Notes)
- [Example patches](#Example-patches)

## How it works

- OSCIn listens on a network **port** (9000 by default) for messages sent to one OSC address, the **message** (`/ntk/in/1` by default).
- When a message arrives at that address, its first value is taken as the input. It's shown as the small number in the dial.
- The input is scaled from the **in** range to the **out** range and sent out of the outlet; the large number is the result. Both ranges are 0 to 1023 to start with, so the value passes through unchanged.
- The checkbox on the left edge turns listening on and off. It's on when the widget is added.

In the picture, a fader in another application sends 614 to `/ntk/in/1`. The out range is set to 0 to 180, so OSCIn sends 108, an angle, to a Servo.

OSCIn works in standalone patches pushed to the board, too: the board listens for OSC itself.

## Connecting another application

1. **Find this computer's address.** If the sender is on the same computer, use `127.0.0.1`. If it's another device on your network, use this computer's network (LAN) address.
2. **In the sending application**, send OSC to that address and to OSCIn's **port** (`9000`).
3. **Send to the address** in OSCIn's **message** field, with a number as the first value.
4. **Check the checkbox is ticked.** As messages arrive, the dial moves.

Several OSCIn widgets can share one port: each one picks out only the messages for its own **message** address. OSCIn and OSCOut share the same network connection, so they don't get in each other's way.

## Settings

**In the widget body:**

- **in** — the lowest and highest values you expect to receive. A phone's fader that sends `0.0` to `1.0`, for example, needs `0` and `1` here.
- **out** — the lowest and highest values to send on. Set it to what the next widget expects: `0` and `180` for a Servo, `0` and `255` for an AnalogOut.

**In the more panel:**

- **port** — the network port to listen on, 9000 by default. The sending application must send to the same port.
- **message** — the OSC address to listen for, `/ntk/in/1` by default. Any address works, e.g. `/fader1` or `/1/xy`. Only messages sent to exactly this address are used; it starts with a `/` and capitals matter.

## Notes

- **Nothing arrives.** Check the sender's address and port match this computer and OSCIn's **port**, the OSC address matches **message** exactly, and the checkbox is ticked.
- **It works on one computer but not between two.** The receiving computer's firewall may be blocking incoming messages on that port. Allow it, or test first with both ends on `127.0.0.1`.
- **The value jumps far past the out range.** The sender's numbers go outside the **in** range, which isn't a limit. Widen **in** to match what's actually being sent.
- **Only the first value is used.** A message with several values (e.g. an XY pad's x and y) only gives OSCIn its first. Send each value to its own address, with one OSCIn per address.
- **Text isn't a value here.** Messages carrying text instead of a number don't give a useful output.
- **To try a patch with no sender**, untick the checkbox and turn the dial in the body. While the checkbox is ticked, the dial follows the incoming messages instead.
- Older versions only accepted the addresses `/ntk/in/1` to `/ntk/in/14`, and listened on port 57190. Any address works now, on port 9000.

## Example patches

- **OSCIn → Servo** — a fader on a phone (TouchOSC) or in Max turns a servo, as in the picture.
- **OSCIn ×2 → Image** (X and Y) — an XY pad moves a picture around the screen: one OSCIn per axis.
- **OSCIn → IfThen → Scene** (trigger) — a button in another application starts a light show.
- **OSCOut in one NTK → OSCIn in another** — connect two NTKs on different computers (see [OSCOut](oscout.md)).
