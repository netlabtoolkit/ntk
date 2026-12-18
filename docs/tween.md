# Tween

Move a value smoothly from a start value to an end value over a set time - an LED fading up, a servo swinging over - with a choice of easing curves.

<img src="images/tween-body.png" width="156" alt="The Tween widget: the trigger port on the left of the title bar and the next port on the right, the in value 1023 and the output at 304 while it plays, and the time 3000, start 0 and end 1023 fields">

Tween makes one move: from **start** to **end** in **time** milliseconds. The easing curve in the more panel sets how it gets there - steady, speeding up, slowing down, overshooting, or bouncing. For a series of moves, use a [Sequence](https://www.netlabtoolkit.org/documentation/widgets/sequence/) instead.

## Contents

- [Two ways to play](#Two-ways-to-play)
- [Trigger and next](#Trigger-and-next)
- [Inlets and outlets](#Inlets-and-outlets)
- [Settings in the more panel](#Settings-in-the-more-panel)
- [Notes](#Notes)

## Two ways to play

- **in** (the first input in the body) - plays from start to end while its value is held above the threshold. When it drops below the threshold, the tween stops - and with **Return to start when in drops** ticked, the output glides back to the start value, whether the tween had reached the end or not. Use this for "move while the button is held" or "open while someone is near".
- **trigger** (on the title bar) - plays from start to end when its value rises past the threshold, and keeps playing to the end when it drops again. Use this for "make the whole move when this happens", including starting from another widget's next pulse.

## Trigger and next

The two small ▸ ports on the title bar chain a Tween with other steps:

- **trigger** (left) - plays from the start value to the end value, as above. A trigger that arrives while the tween is playing starts it again from the start value - except with Loop on, where a trigger stops the tween where it is, and the next trigger carries on from there.
- **next** (right) - when the tween reaches its end value, sends 1023 for a fifth of a second, then 0, and flashes amber - whichever input started it. A tween cut short, the move back to the start value, and a looping tween don't send it.

The title bar glows amber while the tween plays. Wire **next** into the **trigger** of the following step - a second Tween to move back the other way, a [Scene](https://www.netlabtoolkit.org/documentation/widgets/scene/), an [Audio](https://www.netlabtoolkit.org/documentation/widgets/audio/) clip - and it begins as soon as the move has finished. See [Chaining Widgets - Trigger and Next](https://www.netlabtoolkit.org/chaining-widgets/) for more examples.

## Inlets and outlets

- **trigger** - on the title bar (see above).
- **in** - plays while held above the threshold.
- **Duration**, **Start**, **End** - set the time, start and end values from another widget, the same as typing them into the body.
- **out1** - the moving value.
- **next** - on the title bar (see above).

## Settings in the more panel

<img src="images/tween-more.png" width="298" alt="The Tween more panel: threshold 512, Return to start when in drops and Loop checkboxes, the easing menu set to QuadEaseIn, gamma 2.8, and a link to the easings cheatsheet">

- **threshold** - the level in and trigger have to rise past (512 by default).
- **Return to start when in drops** - when in drops below the threshold, glide back to the start value, from wherever the output is. The way back takes the same share of the time as the distance: from the end, the full time; from halfway, half. With it off, the output stays where it stopped. Only in does this - a trigger always plays to the end. On by default.
- **Loop** - plays back and forth, start to end and end to start, for as long as in is held, or from a single trigger until another trigger stops it. With nothing wired to in, a looping tween plays all the time. A looping tween never sends next.
- **easing** - the shape of the move. Ease in starts slowly, ease out finishes slowly, and ease in-out does both. A new Tween starts on QuadEaseInOut. Elastic, Back and Bounce overshoot or bounce at the ends. The **easings cheatsheet** link shows each curve.
- **gamma** - only for the Gamma curves, which make an LED's fade look even to the eye. 2.8 suits most LEDs.

## Notes

- Tween runs on the board in standalone patches, including trigger, next, loop and all the easing curves.
- To try a tween without hardware, wire a [Button](https://www.netlabtoolkit.org/documentation/widgets/button/)'s next into trigger, or its out into in.
