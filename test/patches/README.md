# Real patches

Patches people actually made, opened in each new NTK before a release. They back the release notes' **Will this change my patches?** section.

## Contents

- [Checking them](#Checking-them)
- [What it reports](#What-it-reports)
- [Adding a patch](#Adding-a-patch)
- [The patches](#The-patches)

## Checking them

`node test/patches/check.js` opens every patch here and in `server/examplePatches` in a test NTK, one after another, and closes it when done. `node test/patches/check.js counter` checks only patches with "counter" in their name.

It runs the NTK in `server/dist`, so run `npm run build` first if the source has changed (back up a patch you have open first: the build replaces `server/currentPatch.ntk`). It uses its own port (9002) and a scratch patch, so it runs beside your own NTK without touching your patch. Its window is the orange-bordered "TEST RUN" one.

It never reaches your boards or cloud servers: before opening a patch it swaps every board address and Cloud host for one nobody answers (192.0.2.1). A board takes one client at a time, so the test NTK would otherwise take it from your NTK.

## What it reports

For each patch, **same** or **CHANGED**, with what changed:

- a widget that didn't load;
- a saved setting that came back different, or is gone;
- a different number of cables after opening;
- errors and warnings in the console while it opened.

It leaves out what changes by itself while a patch is open, such as live values (`in`, `out`, `output`...) and the port lists NTK updates when it opens an older patch (it moves the cables with them). Those are listed at the top of `check.js`; add one there only when its change is plainly not a setting.

A CHANGED line isn't always a bug: a widget may correct an old setting on purpose. Each one is either fixed or named in the release notes.

## Adding a patch

Copy the `.ntk` file here with a name that says what it does. Check it first for anything private: Cloud widgets save their password in the patch (blank it), and a Text or LLM widget may hold someone's own words. Ask before adding someone else's patch.

## The patches

Added 2026-12-28. The first result was 12 of 13 unchanged.

| Patch | What's in it |
|---|---|
| `ai-demo.ntk` | Button, IfThen, LLM, PoseRecog, SpeechOut, Audio, Text. Opening it changes the LLM's model to another installed one when the saved model isn't on the computer (first run, 2026-12-28). |
| `analog-display.ntk` | AnalogIn, AnalogOut, Display (saved with three Display lines) |
| `analogin-ifthen-analogout.ntk` | AnalogIn, IfThen, AnalogOut |
| `cloud.ntk` | CloudIn, CloudOut, AnalogIn, Servo; passwords blanked |
| `counter.ntk` | Button, Count, IfThen, Text, from before trigger and next ports |
| `kitchen-sink.ntk` | 21 widgets: most of the basic and board ones |
| `llm-edgything.ntk`, `llm-edgything-2.ntk` | LLM and Text, from before Text's X and Y inputs were renamed |
| `code.ntk` | Button, Code, Text. Made for testing (2026-12-30), not by a user. Its Code widget prints `NTK test: Code ran (code.ntk)` as a console warning each time it runs. |
| `html-plain.ntk` | Button and an HTML widget with NTK's starting two bars. Made for testing (2026-12-30). |
| `html-script.ntk` | One HTML widget that tries to run code every way it can: a `<script>` tag, `<img onerror>`, an SVG `onload`, a `javascript:` link and an `iframe` in the HTML box, and a script arriving at an input set to the "html" property. Each prints an `NTK test: ...` console warning if it runs. Made for testing (2026-12-30). |

### What the Code and HTML patches should show

They test two alpha.7 changes ([patch-code-warning.md](../../plans/patch-code-warning.md)): Code widgets open paused, and the HTML widget is cleaned so it never runs a script. `check.js` compares settings, which these changes don't touch, but it also reports console warnings, and each test script writes one when it runs.

- **Before those changes:** `code.ntk` should report the `Code ran` warning, because Code runs as the patch opens. `html-script.ntk` should report a warning for each way in that works today. Expected: `onerror`, the SVG `onload`, the `iframe`, and the script arriving at the "html" input if its saved value is applied on opening (jQuery's `.html()` runs scripts); not the `<script>` tag in the HTML box, which `innerHTML` doesn't run, and not the `javascript:` link, which runs only when clicked. These patches were written by hand, not saved from NTK, and haven't been run yet: the first `check.js` run records what really happens, so note it here.
- **After them:** all three report **same**, with no `NTK test:` warnings: Code waits for **Run code**, and the cleaning removes every way in. `html-plain.ntk` stays **same** throughout and must look as before: the cleaning mustn't change ordinary HTML.
- **By hand, once:** open `html-script.ntk` and check its box shows the label, the `javascript:` link as plain text or nothing, and "bold text stays" in bold.
