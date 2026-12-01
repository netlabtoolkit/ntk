# Splitter

Split one value into four outlets, each one lighting up over its own part of the range.

<img src="images/splitter-patch.png" width="470" alt="An AnalogIn at 360 wired into a Splitter: its four bands are centred on 200, 400, 600 and 800, and at 360 the second outlet is rising, at 716, while the others are 0">

Splitter takes one value, such as a knob or a distance sensor, and divides its range into four bands. Each outlet comes up as the input moves into its band, is fully on in the middle of it, and goes back down as the input moves out. Turn a knob from one end to the other and the four outlets take turns: four LEDs that light one after another, four sounds that fade in and out, four zones in front of a distance sensor.

## Contents

- [How it works](#How-it-works)
- [The shape of a band](#The-shape-of-a-band)
- [Settings in the more panel](#Settings-in-the-more-panel)
- [Notes](#Notes)
- [Example patches](#Example-patches)

## How it works

- **Wire a value into the inlet.** It's shown on the left of the body.
- **Each of the four rows** is one outlet: the number in the box is the middle of its band, and the number after it is what that outlet is sending now.
- **The bands start at 200, 400, 600 and 800.** Type in a box to move a band. They don't have to be in order or evenly spaced.

Splitter works in standalone patches pushed to the board, too.

## The shape of a band

Each band is **range** wide (150 by default), centred on its box's number. Across a band, the outlet:

1. **Rises** from **min** to **max** over the first third.
2. **Stays at max** over the middle third.
3. **Falls** back to **min** over the last third.

Outside its band, an outlet sends **min** (0). So with the defaults, the second band runs from 325 to 475: the outlet rises from 325 to 375, stays at 1023 from 375 to 425, and falls from 425 to 475. In the picture the input is 360, part way up, so the second outlet sends 716.

With bands 200 apart and 150 wide there are gaps between them where every outlet is 0. Make **range** wider than the spacing (e.g. `300`) and neighbouring bands overlap, so one outlet fades out as the next fades in: a crossfade.

## Settings in the more panel

<img src="images/splitter-more.png" width="192" alt="The Splitter more panel: range 150, min 0 and max 1023">

- **range** — how wide each band is, 150 by default.
- **min** — what an outlet sends outside its band, 0 by default.
- **max** — what an outlet sends in the middle of its band, 1023 by default. Set it to suit what the outlets drive, e.g. `255` for AnalogOut or `100` for Audio volume.

## Notes

- **Moving a band** (typing in a box) takes effect the next time the input changes.
- **All the outlets are 0.** The input is between two bands, or outside all of them. Move the bands, or widen **range**.
- **An outlet switches on and off instead of fading.** **range** is very narrow; widen it.

## Example patches

- **AnalogIn (knob) → Splitter → 4 × AnalogOut** — turn the knob and four LEDs light one after another. Set **max** to 255.
- **AnalogIn (distance sensor) → Splitter → 4 × Audio** (Volume) — a different sound for each distance from the sensor. Set **max** to 100 and widen **range** so the sounds crossfade.
- **Splitter → 4 × IfThen** — four zones that each trigger something when entered.
- **Tween → Splitter** — a value sweeping back and forth plays the four outlets in turn, like a chaser.
