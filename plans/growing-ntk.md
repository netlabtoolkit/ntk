# Growing NTK: features that would make it more popular

**Status:** a list of ideas from a brainstorm on 2026-12-24, not commitments. Nothing is decided or scheduled unless a line says so. Phil asked "What 3-5 features would you add to NTK to make it more popular"; the five suggestions and the order are Claude's, and Phil's own ideas and observations are marked.

## Contents

- [What we know](#What-we-know)
- [Five features](#Five-features)
- [Finding the right widget](#Finding-the-right-widget)
- [Simulated outputs](#Simulated-outputs)
- [Record and replay](#Record-and-replay)
- [Learning from recordings](#Learning-from-recordings)
- [Order](#Order)
- [Open questions](#Open-questions)

## What we know

- **Few people have tried NTK yet.** GitHub showed 144 downloads over 46 releases on 2026-12-24, many probably Phil's own. 2.0.0-alpha.4 had 14 in its first week. So the first job is getting people to try it.
- **People don't know which widget they need** (Phil): "People seem to get stuck when they want to do something but aren't aware of the widget that will solve it". His example: someone wanted several outcomes, struggled with the limits of IfThen, and didn't know Cases could do it until they asked him.
- **They make their own parts** (Phil): shaped paper or cardboard on a servo, or a stiff wire armature.

## Five features

1. **Set Up Board, inside NTK.** From a new board to a working one without a terminal. Setup now needs a Python command or manual steps. Planned already: [installer-and-firmware-update.md](installer-and-firmware-update.md), section 3.
2. **Try it in a browser.** One link opens the real canvas with a working patch, no install. Visitors turn a knob, see it work, then change it or add widgets. A limited set of widgets, no boards, nothing saved except perhaps an exported patch. SpeechIn relies on a helper in the app, and LLM needs another way to handle keys. First step: see whether one patch runs in a plain browser at all.
3. **A gallery of real projects.** 15-20 finished projects, each with a photo, a parts list and an "Open in NTK" button. NTK ships five example patches, four of them basics. If others can submit, [the code warning](patch-code-warning.md) comes first.
4. **Help that sees your patch.** Answers "why doesn't my servo move?" from the patch on the canvas. Planned already: [llm-help.md](llm-help.md).
5. **Wizard-of-Oz mode.** The README says NTK is built for this. Add a clean control screen for the hidden operator, and recording and replaying a session, so it works as a user-research tool. A reason for design schools to choose NTK over Arduino or Node-RED.

## Finding the right widget

- **Descriptions in the Add Widgets panel** - BUILT 2026-12-24 at Phil's request. Rest the pointer on a name to see what the widget is for. The words should be corrected toward what students say.
- **IfThen points to Cases.** "More than two outcomes? Use **Cases**" in IfThen's more panel, one click to add it. The website half is DONE (Phil, 2026-12-30): IfThen's help page points to Cases. Left: the hint in IfThen's more panel, to decide whether it's still worth doing. This is the case Phil saw, and descriptions don't fix it: those people already had a widget. The same line may help Pulse (Sequence, Scene) and chained IfThens (Boolean).
- **Search by goal.** A search box over the panel that matches everyday words: "fade" or "slowly" finds Tween, "too jumpy" finds Process. Works offline, from a short list of words per widget.
- **Suggest from a cable.** Drop a cable on empty canvas and NTK offers widgets that make sense next.
- **Recipes.** Ready-made groups for common goals ("fade when close", "count presses, then act"), built as [macros](macro-widget.md), and found by the same search. For people who don't yet see how an idea breaks down into sensing, deciding and acting.
- **A + add row button on IfThen,** so nobody has to discover Cases. A bigger question: whether they should be two widgets.

## Simulated outputs

Phil's idea: output widgets show a simple picture of the physical thing. It makes a browser demo feel physical, and lets anyone test a patch before wiring. AnalogOut, DigitalOut, NeoPixel and Display already do; Servo doesn't, and has its own plan: [servo-simulator.md](servo-simulator.md). AnalogOut could also offer a motor or buzzer in place of its LED, and the input side could have a light or distance sensor to drag.

## Record and replay

An idea from 2027-01-01, not a commitment. It came from Phil asking what NTK could learn from n8n, which saves a step's output and reuses it while you build.

- **What:** record what a sensor sends, say 20 seconds of someone moving in front of it, then replay it in a loop into the same cable while tuning the patch. No board needed, and the same movement every time.
- **Where:** probably built on [Watch](../docs/watch.md), which already sits in a cable and lists the values with their times.
- **Also:** keep the last minute of values, so "it did something odd just now" can be replayed.
- **Related:** recording and replaying a whole session, in Wizard-of-Oz mode (above).
- **File format:** simple, and chosen with learning in mind (below): a time, the values of one or more inputs, and an optional label.

## Learning from recordings

Phil's question, 2027-01-01: could recordings also be used for simple machine learning? An idea, not a commitment. The options are Claude's. Needs record and replay first: the same recordings serve for testing and for learning.

**Today:** Gesture learns one recording per slot, 4 slots, from one input, and compares by shape (dynamic time warping). ObjectRecog and PoseRecog learn from the camera. None run on a board.

1. **More examples per slot in Gesture,** from different people. The same comparison, against each recording. The most value for the work.
2. **A "Learn" widget for states:** hold a few sensors in different situations (sitting, standing, away), record a few seconds of each, name them. It picks the closest (nearest neighbor), so there's no training to wait for.
3. **Smooth mapping:** "this pose is 0, that one is 1023", and it fills in between, as Wekinator does for artists and musicians. Perhaps the most interesting for designers: a feel, not a yes or no.

2 and 3 may be small enough to run standalone on the S3; not checked. No neural networks at first: they need more data and are harder to explain.

**Worth teaching:** the examples you choose decide what it can recognize. Train it on one person and try it on another. So show the examples, let people relabel and delete them, and test on recordings it hasn't seen.

**Open:** is the aim a working recognizer quickly (1), or understanding why it fails (2, showing its examples and mistakes)?

## Order

Suggested (Claude), not decided:

1. **IfThen points to Cases.** Small, and fixes a problem seen in real use. Website done 2026-12-30; the in-app hint is still to decide.
2. **Search by goal,** then about ten recipes.
3. **Set Up Board** and **the gallery.** They help people who have already found NTK.
4. **Try it in a browser.** The most reach and the biggest job; start with a test of one patch. Goes well with the servo simulator.
5. **Help that sees your patch,** and **Wizard-of-Oz mode.**

## Open questions

- Who should NTK be popular with: design schools, makers or researchers? It could change the order.
- What should it be known for: no-code hardware, physical AI or Wizard-of-Oz testing? The README claims all three.
- Where else did people get stuck in workshops? Five real examples, in their own words, would be the best test for the search.
- How to tell whether any of this works: download counts are small and mostly don't show use. Anonymous launch counts are in [README.md](README.md) under Releases.
