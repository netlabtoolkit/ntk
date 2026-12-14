# Video

Play a video on the screen, started and stopped by a sensor, a button or another widget.

<img src="images/video-body.png" width="149" alt="The Video widget: the trigger port on the left of the title bar and the next port on the right, the Play value 0 with its play button, then three property inputs showing 50 speed, 712 time and 100 opacity">

Video shows a video file in its own box on the canvas - one of the samples that come with NTK, or any file on your computer. It can play while an input is held high, play the whole clip through when it's started, jump to any point, fade in and out, and tell the next widget when it has finished.

## Contents

- [Trying it](#Trying-it)
- [Two ways to play](#Two-ways-to-play)
- [Trigger and next](#Trigger-and-next)
- [Inputs](#Inputs)
- [Settings in the more panel](#Settings-in-the-more-panel)
- [Notes](#Notes)

## Trying it

Click the small ▶ button next to **Play** to play the video, and again to pause it. Nothing needs to be wired in. The title bar glows amber while it plays. Drag the video itself to place it on the canvas.

## Two ways to play

- **Play** (the first input in the body) - plays while its value is above the threshold, and pauses when it drops below. Use this for "play while the button is held" or "play while someone is near".
- **trigger** (on the title bar) - plays from the beginning when its value rises past the threshold, and keeps playing to the end when it drops again. Use this for "play the whole clip when this happens", including starting from another widget's next pulse.

## Trigger and next

The two small ▸ ports on the title bar chain Video with other steps:

- **trigger** (left) - plays from the beginning, as above. A trigger that arrives while the video is already playing is ignored.
- **next** (right) - when the video plays to its end, sends 1023 for a fifth of a second, then 0, and flashes amber. With loop on the video never ends, so next never fires. Pausing it doesn't fire it either.

Wire **next** into the **trigger** of the following step - another Video, an [Audio](https://www.netlabtoolkit.org/documentation/widgets/audio/), a [Scene](https://www.netlabtoolkit.org/documentation/widgets/scene/) - and it begins as soon as the video has finished.

## Inputs

- **trigger** - on the title bar (see above).
- **Play** - plays while above the threshold.
- The three inputs under Play are **property inputs**: each has a menu at the top of the more panel (**input 2** to **input 4**) that says what it sets. They start as **speed**, **time** and **opacity**.

| Property | What the value does |
|---|---|
| speed | 100 is normal speed, 50 half speed, 200 double |
| time | jumps to a point in the video: 0 is the start and 1023 the end, whatever its length; wire a knob in to scrub through it |
| opacity | 0 (invisible) to 100 (solid), for fading the video in and out |
| volume | 0 (silent) to 100 (full) |
| x, y | the video's position on the screen, in pixels |
| scale | the video's width in pixels; the height follows its proportions |
| rotation | degrees clockwise |

The body shows each input's property and its current value, e.g. `50 speed`, and hovering over an input shows its property. To try a property without wiring anything in, **drag its number in the body up or down**: by 2 per pixel (1 for volume and opacity, 4 for time), or ten times as fast with Shift held. The number is highlighted while you drag. Changing a menu keeps the cable: from then on the value drives the new property, and the old one stays where it was. A patch saved before property inputs existed loads with its Speed, Time and opacity cables on the same inputs.

## Settings in the more panel

<img src="images/video-more.png" width="228" alt="The Video more panel: the property menus for inputs 2 to 4 (speed, time, opacity), loop and continuous checkboxes, threshold 512, width 300, rotation 0, the video file name nyc_people.mp4 and the Browse button">

- **input 2** to **input 4** - what each of the three inputs under Play sets (see **Inputs**).
- **loop** - starts again from the beginning each time it reaches the end.
- **continuous** - plays all the time, whatever Play is doing.
- **threshold** - the level Play and trigger have to rise past (512 by default).
- **width** - the video's width on the canvas, in pixels. The height follows its proportions.
- **rotation** - degrees clockwise. 0 by default.
- **video file** - one of the samples that come with NTK: `nyc_people.mp4` or `ball.mp4`.
- **Browse…** - pick a video file on your computer instead (MP4, MOV, M4V, WebM or OGV). Typing a sample name in **video file** switches back to it.

## Notes

- A file picked with Browse is saved in the patch as a path on your computer, so a patch shared with someone else needs the file at the same place.
