# Gesture

Train a sensor to recognize movements: a wave, a tap, a lift.

<img src="images/gesture-patch.png" width="600" alt="AnalogIn wired to Gesture, wired to a DigitalOut on D11: Gesture has just recognized a movement as Wave, its first dot is dark green and the DigitalOut is on; the more panel shows slot 1 at 97%, all four slots' levels, a drawing of the trained wave, the name Wave, match threshold 70, stillness 400, wait times, and the match table">

Gesture learns the shape of a movement in a value over time: a wave, a tap, a slow lift, a shake. You record a few of them from a sensor (an accelerometer, a distance sensor, a flex sensor) and Gesture then watches the sensor and says which one it just saw, with a separate outlet for each. Up to 4 movements can be trained.

A gesture is a *movement*: how a value rises and falls over a second or two. For a held shape seen by the camera, use PoseRecog; for an object, ObjectRecog.

## Contents

- [How it works](#How-it-works)
- [Training a movement](#Training-a-movement)
- [How a movement is recognized](#How-a-movement-is-recognized)
- [Outlets](#Outlets)
- [Settings in the more panel](#Settings-in-the-more-panel)
- [Notes](#Notes)
- [Example patches](#Example-patches)

## How it works

- **Wire a sensor into the inlet**, usually through AnalogIn. The dial in the body shows the value coming in.
- **Train up to 4 movements**, one in each slot (see **Training a movement**).
- **Make a movement.** When it ends, Gesture compares it with each trained slot. If one is close enough, that slot's dot turns green, its name appears in the body, and its outlet changes.

The checkbox on the left edge turns recognition on and off. It's on when the widget is added.

To try it with no hardware, turn the dial in the body by hand instead of the sensor: record a movement with the dial, then make it again.

## Training a movement

1. **Pick a slot** (1 to 4) in the menu under the record button.
2. **Click the record button** (the red dot). It records the input until you click it again.
3. **Make the movement once**, then **click the record button again** to stop. The still parts before and after the movement are trimmed off.
4. **Name it** in the more panel (e.g. "Wave"), so the body shows the name when it's recognized.
5. **Click the play button** (the green triangle) to replay the recorded movement into the dial. It's recognized just as if you'd made it again, so you can check it matches.

Recording a slot again replaces what was in it. If there wasn't enough movement in the recording, the widget says "Too little movement - try again" and keeps the slot's previous training. The more panel shows a drawing of the selected slot's movement and how many samples it has.

## How a movement is recognized

Gesture watches for the input to start moving, and treats everything until it has been still again for **stillness ms** (400 by default) as one movement. Only then does it compare the movement with each trained slot, so a match comes a moment after the movement ends, not during it.

The comparison allows for a movement being a bit faster or slower than the recording, so you don't have to repeat it at exactly the same speed. It does care about the shape and the size of the movement.

The four dots show how close the last movement was to each slot: grey for an untrained slot, red, yellow, then green past the threshold, deeper green the closer the match. The more panel also lists all four levels as percentages. Only one slot matches at a time: if a movement is close to two slots, the closer one wins, as with Wave (97%) over Lift (75%) in the picture.

## Outlets

There's one outlet per slot. When its movement is recognized, a slot's outlet sends its **match** value (1023 by default), holds it for **wait time false** (1 second), then goes back to its **no match** value (0). Set both per slot in the more panel's table. A recognized movement is an event, so the outlet works well for starting something: wire it into a Scene's or Sequence's trigger, or a SpeechOut.

With **output slot name** ticked, the outlets send the slot's name instead, and empty text when not matched.

## Settings in the more panel

The top of the panel is about the slot selected in the body: its match meter, all four slots' levels, its number of samples, a drawing of its movement, and its **name**.

- **match threshold %** — how close a movement must be to a trained one to count as a match, 70 by default. Lower it if a movement is hard to match; raise it if the wrong slot matches.
- **stillness ms** — how long the input has to stay still for a movement to count as finished, 400 by default. Raise it for movements with pauses in them; lower it for quicker responses.
- **wait time true** — milliseconds before a match changes the outlet, 0 by default.
- **wait time false** — how long the outlet holds the match value, 1000 by default.
- **output slot name** — send names instead of numbers (see **Outlets**).
- **no match / match** — the value each slot's outlet sends in each state.

## Notes

- **Nothing is recognized.** Check the dots change colour after a movement. If they stay grey, nothing is trained; if they stay red, the movement is too different, or try lowering **match threshold %**. Make sure the input actually moves: a movement has to cover more than a small change in value.
- **It matches the wrong slot.** Two trained movements are too alike. Make them more different (bigger, a different direction), or raise **match threshold %**.
- **The match comes late.** Gesture waits for the input to be still for **stillness ms** before deciding. Lower it a little, but not so low that a pause in the middle of a movement splits it in two.
- **A jittery sensor** can look like constant movement. Turn on **smo** on the AnalogIn feeding Gesture.
- Gesture runs in NTK only, not in standalone patches pushed to the board.

## Example patches

- **AnalogIn (accelerometer) → Gesture → SpeechOut** — say the name of a movement: tick **output slot name**, and wire the outlet into SpeechOut's text.
- **AnalogIn (distance sensor) → Gesture → Scene** (trigger) — a wave of the hand in front of the sensor starts a light show.
- **AnalogIn (flex sensor) → Gesture → DigitalOut** — a quick double bend switches on an LED for a second, as in the picture.
- **Knob → Gesture** — train and try movements with the mouse before any sensor is wired.
