# PoseRecog

Train the camera to recognize hand shapes or body poses.

<img src="images/poserecog.png" width="242" alt="PoseRecog recognizing a peace sign: the widget shows Hand mode, slot 1 and the name Peace with the first slot's dot green; the more panel shows slot 1 at 71% with 38 examples, a stick drawing of the trained hand, the name Peace, match threshold 70, wait times, the match table, and the camera preview of a person making a peace sign with green dots on the hand">

PoseRecog uses the computer's camera to recognize a held hand shape or body pose that you train it on: a thumbs up, a peace sign, arms raised, a particular stance. No sensors or extra hardware, just a webcam. Record a few seconds of up to 4 poses, and each one drives its own outlet while the camera sees it.

A pose is a single held *shape*, not a movement. For a pattern of motion, use Gesture instead.

Everything runs on your computer. No images leave it, and none are saved in the patch: only the tracked points of each trained pose.

## Contents

- [How it works](#How-it-works)
- [Training a pose](#Training-a-pose)
- [The slot dots](#The-slot-dots)
- [Outlets](#Outlets)
- [Settings in the more panel](#Settings-in-the-more-panel)
- [Notes](#Notes)
- [Example patches](#Example-patches)

## How it works

- **Allow the camera.** The first time you add a PoseRecog, your computer asks for permission to use the camera. If you say no, the widget shows "Camera permission needed"; allow NTK in System Settings > Privacy & Security > Camera, then restart NTK.
- **Choose Hand or Body** in the menu at the top of the body. Hand tracks 21 points on one hand; Body tracks 33 points on one person. Each mode keeps its own 4 trained poses, so switching between them never loses your work.
- **Train up to 4 poses**, one in each slot (see **Training a pose**).
- **Show a pose to the camera.** The slot it matches turns its dot green, its name appears in the body, and its outlet changes.

The checkbox on the left edge turns the camera on and off. It's on when the widget is added.

## Training a pose

1. **Pick a slot** (1 to 4) in the menu beside the record button.
2. **Click the record button.** It blinks amber for a 3-second countdown, so you have time to get into position.
3. **Hold the pose.** The button pulses red for 2 seconds while it records. Move a little within the pose (tilt your hand, shift slightly): examples from slightly different angles make the pose easier to recognize later than holding perfectly still.
4. **Name it** in the more panel (e.g. "Peace"), so the body shows the name when it's matched.

Click the record button again during the countdown or the recording to stop. Recording a slot again replaces what was in it. If the camera barely saw your hand or body during the recording, the widget says "Didn't see the pose enough - try again" and keeps the slot's previous training.

Before recording, check the camera preview in the more panel: the points drawn over your hand or body show that it's being tracked.

## The slot dots

The four dots on the right of the body show, live, how close the camera's view is to each slot's trained pose:

| Dot | Meaning |
|---|---|
| Grey | Nothing trained in this slot |
| Red | No resemblance |
| Yellow | Getting close |
| Green | Matched; a deeper green the closer the match |

Only one slot matches at a time: if the pose resembles two slots, the closer one wins.

## Outlets

There's one outlet per slot, beside its dot. A slot's outlet sends its **match** value (1023 by default) while its pose is matched, and its **no match** value (0) the rest of the time. Set both per slot in the more panel's table, e.g. 180 for a Servo or 255 for an AnalogOut.

With **output slot name** ticked, the outlets send the slot's name while it's matched and empty text otherwise, ready for Text, SpeechOut or an LLM.

## Settings in the more panel

The top of the panel is about the slot selected in the body:

- **Match meter** — a live bar and percentage for the selected slot.
- **Examples** — how many examples the selected slot was trained with.
- **Preview** — a stick drawing of the selected slot's trained pose, drawn from its tracked points.
- **name** — the selected slot's name, shown in the body when it matches.

Then the settings for the whole widget:

- **match threshold %** — how close a pose must be to a trained one to count as a match, 70 by default. Lower it if a pose is hard to match; raise it if the wrong slot matches.
- **wait time true** — milliseconds a match must last before the outlet changes, 0 by default.
- **wait time false** — milliseconds the outlet stays matched after the pose is gone, 500 by default, so a brief flicker doesn't switch it off.
- **output slot name** — send names instead of numbers (see **Outlets**).
- **no match / match** — the value each slot's outlet sends in each state.
- **Camera preview** — the live camera, with the tracked points drawn over it.

## Notes

- **The pose doesn't match.** Check the camera preview shows points on your hand or body. Record the slot again with a little movement during the recording, or lower **match threshold %**.
- **The wrong slot matches.** Two trained poses are too alike for the camera. Make them more different, or raise **match threshold %**.
- **The outlet flickers on and off.** Raise **wait time false**.
- Only one hand (in Hand mode) or one person (in Body mode) is tracked at a time. With several in view, it follows one of them.
- Lighting matters less than you'd think, but the hand or body has to be fully in the camera's view.

## Example patches

- **PoseRecog → DigitalOut** — a thumbs up turns on an LED.
- **PoseRecog → Servo** — a pose turns a servo: set the slot's **match** value to 180, so the servo turns while the pose is held and returns to 0 when it's gone.
- **PoseRecog (output slot name) → SpeechOut** — say the name of each pose as it's recognized.
- **PoseRecog → Scene** (trigger) — raise your arms (Body mode) to start a light show.
