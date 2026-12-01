# FaceTrack

Use the camera to detect and track the position of a face.

<img src="images/facetrack-camera.jpg" width="248" alt="FaceTrack tracking a face: the widget shows x 552, y 518, smile 305 and faces 1 with a green status dot, and the open more panel shows the camera preview with green dots on the face">

The FaceTrack widget uses the computer's camera to find faces and reports where the face is, how much it's smiling, and how many faces are in view. There's nothing to train: it works straight away on any face the camera can see.

The camera only runs when you want it to. A value wired into the widget turns tracking on when it rises past a threshold, the same way IfThen works, so a distance sensor, a button or a Knob can decide when the camera is watching. That's better for privacy, and it doesn't run face detection when there's nobody there.

Everything runs on your computer. Nothing from the camera is sent anywhere, and FaceTrack works offline.

## Contents

- [How it works](#How-it-works)
- [Turning tracking on and off](#Turning-tracking-on-and-off)
- [Outlets](#Outlets)
- [Counting faces](#Counting-faces)
- [Testing without a camera](#Testing-without-a-camera)
- [Settings in the more panel](#Settings-in-the-more-panel)
- [Notes](#Notes)
- [Example patches](#Example-patches)

## How it works

<img src="images/facetrack-body.png" width="152" alt="The FaceTrack widget: the camera checkbox and the input inlet on the left, the input dial and status dot in the body, and outlets for x 420, y 530, smile 300 and faces 2 on the right">

- **Allow the camera.** The first time you add a FaceTrack, your computer asks for permission to use the camera. If you say no, the widget shows "Camera permission needed"; allow NTK in System Settings > Privacy & Security > Camera, then restart NTK.
- **Turn tracking on** by sending a value of 512 or more into the inlet, or by turning the dial in the widget body up past halfway. The camera comes on and the "more" panel opens to show the camera preview, with dots drawn on each face it finds.
- **Read the outlets.** While a face is in view, **x**, **y**, **smile** and **faces** update about 20 times a second.
- **The checkbox** on the left edge is the camera switch. Untick it to turn the camera off whatever the input is doing. Tracking runs only when the box is ticked and the input is above the threshold.

The status dot under the dial shows what's happening:

| Dot | Meaning |
|---|---|
| Grey | Tracking is off |
| Amber | The camera is on, but no face is in view |
| Green | A face is in view |
| Blinking amber | Waiting to start or stop (see **wait time true** and **wait time false**) |
| Slow blink | Latched on (wait time false set to -1) |

## Turning tracking on and off

The input works like IfThen's: tracking starts when the input rises to the **threshold** (512 by default) and stops when it falls below it. Two wait times smooth this out:

- **wait time true** — how long, in milliseconds, the input has to stay at or above the threshold before tracking starts. 0 starts at once. Use it so a brief blip from a sensor doesn't turn the camera on.
- **wait time false** — how long the input has to stay below the threshold before tracking stops. 0 stops at once. A dip shorter than this doesn't stop tracking, so someone stepping back for a moment isn't lost.
- **-1 in wait time false** latches tracking on: the first fall below the threshold keeps it running, and the next fall stops it. With a button wired in, one press turns the camera on and the next turns it off.

To keep tracking on all the time, turn the dial in the widget body all the way up and leave it there.

When tracking stops, every outlet goes to 0 and the camera turns off. Unticking the checkbox also turns the camera off, but leaves **x**, **y** and **smile** where they were, so whatever they drive doesn't jump; only **faces** drops to 0.

## Outlets

- **x** — where the face is across the camera image, 0 at one side to 1023 at the other.
- **y** — where the face is up and down the image, 0 at the top to 1023 at the bottom.
- **smile** — how much the face is smiling, 0 (not at all) to 1023 (a big smile).
- **faces** — how many faces are in view, 0 to 5: 0 when nobody is there, 1 or more while someone is. This is a plain count, like Count's, not scaled to 0-1023. To do something for as long as someone is in view, wire it into an IfThen set to more than 0.
- **next** (the port on the right of the title bar) — sends a short pulse when a face appears, i.e. when **faces** goes from 0 to 1 or more. Use it to start a Scene, a SpeechOut greeting or a Sequence when someone walks up. See [Chaining Widgets](https://www.netlabtoolkit.org/chaining-widgets/).

With no face in view, **x**, **y**, **smile** and **faces** are all 0.

Patches saved with NTK 2026.17 or earlier may have a cable from a **face** outlet (1023 while a face was in view). That outlet has gone, since **faces** and **next** cover it; the cable keeps working, but rewire it from **faces** when you next edit the patch.

## Counting faces

FaceTrack looks for up to 5 faces at once, and the **faces** outlet says how many it found. Wire it into an IfThen to do something when more than one person is looking ("is anyone else here?"), into a Display to show the count, or into a Text widget's value inlet to put it into an LLM prompt.

**x**, **y** and **smile** follow one face: the first one the tracker finds. With several people in view, which face that is can change from moment to moment, so for steering something by position it works best with one person in front of the camera.

The camera preview in the "more" panel shows what's being counted: the face that **x**, **y** and **smile** follow is drawn with green dots, and the other faces with yellow dots.

Looking for more faces takes a little more of the computer's processing than looking for one, but on a recent Mac you won't notice.

## Testing without a camera

Tick **simulate (no camera)** in the "more" panel to set the outlets by hand, with no camera and no face. Sliders set **x**, **y** and **smile**, and the **faces** slider sets the count (1 to 5) while **face detected** is ticked. Unticking **face detected** makes **faces** 0, as if everyone had left, and ticking it again sends a **next** pulse.

Simulate turns the camera off and ignores the input, so you can build and test the rest of a patch before anyone sits in front of the camera. Untick it to go back to the camera.

## Settings in the more panel

<img src="images/facetrack-more.png" width="202" alt="The FaceTrack more panel: threshold 512, wait time true 0, wait time false 0, simulate ticked, sliders for x, y and smile, face detected ticked, and the faces slider at 2">

- **threshold** — the input value that turns tracking on. 512 by default.
- **wait time true** — milliseconds the input must stay at or above the threshold before tracking starts.
- **wait time false (latch)** — milliseconds the input must stay below the threshold before tracking stops; -1 latches (see above).
- **simulate (no camera)** — set the outlets by hand instead (see **Testing without a camera**).
- **Camera preview** — appears while tracking, with the camera image and the dots on each face found.

## Notes

- **The camera doesn't come on.** Check the checkbox is ticked and the dial (or the wired input) is at or above the threshold. If the status says "Camera permission needed", allow NTK in System Settings > Privacy & Security > Camera and restart NTK.
- **The camera turns on and off by itself.** The input is hovering around the threshold. Set **wait time false** to a second or two (1000-2000) so short dips don't stop tracking.
- **x or y moves the opposite way from what you expect.** The values follow the camera image, which isn't a mirror. Put a **Process** widget between FaceTrack and what it drives, and turn on its **inv** button.
- **x and y jump between two places.** There are two or more faces in view and the one being followed keeps changing. See **Counting faces**.

## Example patches

- **FaceTrack (x) → Servo** — a servo that turns to follow your face.
- **FaceTrack (smile) → AnalogOut** — an LED that gets brighter the more you smile.
- **FaceTrack (next) → SpeechOut** — say hello when someone walks up to the camera.
- **AnalogIn (distance sensor) → FaceTrack** — the camera only comes on when someone is close; set **wait time false** to a few seconds so it stays on while they move.
- **FaceTrack (faces) → Text (value) → LLM** — with the Text set to "There are {value} people in front of me. Greet them." and FaceTrack's **next** wired to the Text's trigger, the LLM greets whoever has just arrived.
