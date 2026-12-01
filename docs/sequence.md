# Sequence

Play a series of moves on one output - a servo sweep, an LED fading up and down - started by a sensor, a button or another widget.

<img src="images/sequence.gif" width="670" alt="An animation of Sequence: the more panel is open, with trigger plays set to random and three sequences of moves written in it; a Button wired to the trigger port is pressed three times, and the NTK logo, driven up and down by the Sequence, plays a different sequence each time - a big swing, a shake, then hops - with the next port flashing after each">

A Sequence holds up to four short behaviours, each a list of moves: go from one value to another over a time. Each behaviour has its own input, so different sensors can trigger different movements on the same output - and the trigger port can play one of them, or one at random, whenever another widget says so.

## Contents

- [Writing a sequence](#Writing-a-sequence)
- [Two ways to play](#Two-ways-to-play)
- [Trigger and next](#Trigger-and-next)
- [Inlets and outlets](#Inlets-and-outlets)
- [Settings in the more panel](#Settings-in-the-more-panel)
- [Notes](#Notes)

## Writing a sequence

Open the more panel and write one move per line as **start,end,duration**, with the duration in milliseconds:

```
420,240,500
240,600,900
600,420,500
```

This goes from 420 to 240 in half a second, down to 600 in 0.9 s, then back to 420. The output changes smoothly through each move.

A new Sequence starts with three behaviours, the ones in the animation above: a big swing (Sequence 1), a shake (Sequence 2) and hops (Sequence 3), all starting and ending at 420. Sequence 4 is empty, ready for one of your own. An empty sequence is ignored completely: its input does nothing, and random never picks it. Change the numbers to suit what the output drives, e.g. 0 to 180 for a Servo.

While a sequence plays, its box in the more panel gets an amber border and a yellow band marks the move that's playing, shrinking as the move's time runs out.

The animation is the **sequence** example patch (File > Open Example): open it to try it and change the moves.

## Two ways to play

- **in1 to in4** (the inputs in the body) - each plays its own sequence (S1 to S4) while its value is held above the threshold. When it drops below before the sequence has finished, the sequence is cancelled - and with **return to** ticked, the output moves back to the return value over the time given. Use these for "move while the button is held".
- **trigger** (on the title bar) - plays the sequence chosen in **trigger plays** when its value rises past the threshold, and keeps playing to the end when it drops again. Use this for "play the whole behaviour when this happens", including starting from another widget's next pulse.

## Trigger and next

The two small ▸ ports on the title bar chain a Sequence with other steps:

- **trigger** (left) - plays the sequence chosen in **trigger plays**: Sequence 1 to 4, or **random** - one of the sequences with moves in it, picked at random each time and never the one that played last. With four behaviours written, random keeps a robot or a display from repeating itself. With only one sequence filled in, random plays that one every time.
- **next** (right) - when a sequence without loop plays its last move, sends 1023 for a fifth of a second, then 0, and flashes amber - whichever input started it. A cancelled sequence, the move back to the return value, and a looping sequence don't send it.

The title bar glows amber while a sequence plays. Wire **next** into the **trigger** of the following step - a [Scene](https://www.netlabtoolkit.org/documentation/widgets/scene/), a [SpeechOut](https://www.netlabtoolkit.org/documentation/widgets/speechout/), or the Sequence's own trigger to play another random behaviour.

## Inlets and outlets

<img src="images/sequence-body.png" width="156" alt="The Sequence widget: the trigger port on the left of the title bar and the next port on the right, the four inputs S1 to S4 with their values, and the output value">

- **trigger** - on the title bar (see above).
- **in1** to **in4** - play Sequences 1 to 4 while held high.
- **out1** - the moving value.
- **next** - on the title bar (see above).

## Settings in the more panel

<img src="images/sequence-more.png" width="192" alt="The Sequence more panel: threshold 512, trigger plays set to Sequence 1, then Sequences 1 to 3 with loop off, return to 420 with a duration of 1000, and their moves, and Sequence 4 empty">

- **threshold** - the level the inputs have to rise past (512 by default).
- **trigger plays** - which sequence the trigger port plays, or random.
- For each sequence:
  - **loop** - plays it again from the top each time it finishes, for as long as its input is held (or forever, from start). Off by default, since a looping sequence never sends next.
  - **return to** and **with a duration of** - when a held input is let go before the end, the output moves back to this value over this many milliseconds. 420 and 1000 by default.
  - The moves, one per line.

## Notes

- Sequence runs on the board in standalone patches, including trigger, next and random.
- To try a sequence without hardware, wire a [Button](https://www.netlabtoolkit.org/documentation/widgets/button/)'s next into trigger, or its out into in1.
