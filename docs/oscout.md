# OSCOut

Send values to other software or devices over the network, using OSC.

<img src="images/oscout-patch.png" width="540" alt="An AnalogIn at 700 wired into an OSCOut with its send checkbox ticked; the OSCOut more panel shows message /ntk/out/1, ip 127.0.0.1, port 8000, and float selected">

OSCOut sends an [OSC](https://en.wikipedia.org/wiki/Open_Sound_Control) message, the network messages music and media software use to talk to each other, each time the value coming into it changes. Use it to control another application or device from a patch: Max, Pure Data, SuperCollider, Processing, Unity, a lighting desk, or another copy of NTK.

## Contents

- [How it works](#How-it-works)
- [Connecting another application](#Connecting-another-application)
- [Settings in the more panel](#Settings-in-the-more-panel)
- [Sending to another NTK](#Sending-to-another-NTK)
- [Notes](#Notes)
- [Example patches](#Example-patches)

## How it works

- **Wire a value into the inlet.** Each time it changes, OSCOut sends a message to the **ip** and **port** in the more panel, at the OSC address in **message**, with the value as its one argument.
- **Tick the checkbox** on the right edge to start sending. It's **off** when the widget is added, so nothing is sent until you're ready.
- **The dial** shows the value coming in (small number) and the value sent (large). Turn it by hand to send test values with nothing wired in, to check the receiving application is set up before building the rest of the patch.
- OSCOut only sends when the value changes: the same value twice in a row sends one message.

In the picture, a sensor's 700 is sent to `/ntk/out/1` at `127.0.0.1` (this computer), port 8000, where another application is listening.

OSCOut works in standalone patches pushed to the board, too: the board sends the messages itself.

## Connecting another application

1. **In the receiving application**, listen for OSC on a port, e.g. 8000.
2. **Put that port** in OSCOut's **port** field, and the receiving computer's address in **ip** (`127.0.0.1` if it's this computer).
3. **Set message** to the address the receiver expects, e.g. `/fader1`.
4. **Tick the checkbox**, then turn the dial or change the wired value. The receiver should see the messages arrive.

OSCOut sends the value as it arrives; it has no range of its own. If the receiver expects something other than 0-1023, such as `0.0` to `1.0`, set the output range on the widget feeding OSCOut, or put a Process in between.

## Settings in the more panel

- **message** — the OSC address to send to. A new OSCOut gets `/ntk/out/1`, or the next number up if that's already taken by another OSCOut.
- **ip** — the address of the computer to send to, `127.0.0.1` (this computer) by default. For another device on your network, use its network (LAN) address.
- **port** — the port the receiving application listens on, 9000 by default. Set it to match the receiver.
- **float / int** — **int** rounds the value and sends a whole number. With **float**, values with decimals are sent as decimals (OSC floats), but a whole number such as 700 is still sent as an OSC integer. Most receivers accept either; if one insists on floats, make sure the value has a fractional part, or check its settings.

## Sending to another NTK

OSCOut's default port is 9000, the same as OSCIn's, so to connect two copies of NTK:

1. In the sending NTK, set OSCOut's **ip** to the other computer's network address.
2. Set its **message** to match the receiving OSCIn's **message**, e.g. `/ntk/in/1`.
3. Tick the checkbox.

## Notes

- **Nothing is received.** Check the checkbox is ticked, **ip** and **port** match the receiver exactly, and **message** is the address it expects: it starts with a `/` and capitals matter.
- **It works on one computer but not between two.** The receiving computer's firewall may be blocking incoming messages on that port. Allow it, or test on `127.0.0.1` first.
- **The receiver needs a value repeated, or one at the start.** OSCOut only sends changes. Nudge the input so it changes.
- **The receiver misreads the number.** Switch between **float** and **int**.
- **The value is out of range for the receiver.** Rescale it before OSCOut (see **Connecting another application**).

## Example patches

- **AnalogIn → OSCOut** — send a sensor to Max, Pure Data or a sound synthesizer, as in the picture.
- **FaceTrack (x and y) → 2 × OSCOut** — steer something in Unity or Processing with your face.
- **Gesture → OSCOut** — trigger a sound in another application with a movement.
- **OSCOut in one NTK → OSCIn in another** — connect two NTKs over the network (see **Sending to another NTK**).
