# SpeechOut

Speak text out loud through the computer's audio outputs.

<img src="images/speechout-patch.png" width="640" alt="A patch: AnalogIn wired to SpeechIn's trigger port; SpeechIn has heard thank you, and its text goes to an IfThen set to Text Input, contains thank you, whose output starts SpeechOut through its trigger port; SpeechOut's more panel is open, with the Zoe Premium voice and the text You are welcome!">

The SpeechOut widget speaks text out loud. Send it words (from a Text widget, a Keyboard, SpeechIn, an LLM, anything that produces a string) and it reads them through your computer's speakers.

In the patch above, a sensor on AnalogIn starts SpeechIn listening; when someone says "thank you", IfThen starts SpeechOut, which answers "You are welcome!".

On **macOS** it uses Apple's speech engine, which can use the high-quality neural ("Premium") voices — but **you have to download those voices yourself first** (see below). On Windows/Linux it uses the system's built-in speech synthesis.

## Contents

- [Download the good voices first on a Mac](#Download-the-good-voices-first-on-a-Mac)
- [How it works](#How-it-works)
- [Trigger and next](#Trigger-and-next)
- [Rate pitch and volume](#Rate-pitch-and-volume)
- [Settings in the more panel](#Settings-in-the-more-panel)
- [Notes](#Notes)
- [Example patches](#Example-patches)

## Download the good voices first on a Mac

Out of the box, macOS only has the plain built-in voices (Samantha, Daniel, and friends). They sound robotic — "just okay". The good ones are a free download:

**System Settings → Accessibility → Spoken Content → System Voice →** the **ⓘ** button (or "Manage Voices…") **→** expand your language **→** download a voice marked **(Premium)** or **(Enhanced)**.

- **Premium** voices are neural — close to Siri quality. ~100–500 MB each.
- **Enhanced** voices are a step up from the built-in ones, smaller.
- Good English picks: **Zoe (Premium)**, **Ava (Premium)**.

Once downloaded, they appear in SpeechOut's **voice** menu under a **Premium** / **Enhanced** heading, and the widget defaults to a Premium voice automatically. Until you download at least one, the widget notes "Tip: download Premium voices in System Settings" and you're stuck with the basic voices.

(This only applies to the Mac path. On Windows the good "Natural" voices are already available, so there's nothing to download.)

## How it works

<img src="images/speechout-body.png" width="152" alt="The SpeechOut widget: the trigger port on the left of the title bar and the next port on the right, the text to speak beside the text input with the speaker (mute) button at the top right, the play triangle at the top left, then three property inputs showing 50 rate, 75 pitch and 100 volume">

- Type text into the field in the "more" panel, or wire a string into the **text** inlet.
- **Click the play triangle** to speak it. The triangle becomes a pulsing red square while speaking — click again to stop.
- Or start it from another widget or from hardware: a value rising past the **threshold** on the **trigger** port (the small ▸ on the left of the title bar) starts playback.
- With **autoplay** on (the default), SpeechOut speaks automatically whenever the text inlet changes — so `SpeechIn → SpeechOut` just works with nothing to click. Once something is wired to **trigger**, autoplay is off and trigger alone says when to speak.
- The **speaker** button at the top right of the widget mutes it: SpeechOut still shows each new text, but doesn't speak it. **next** still pulses, so anything chained after it carries on. Handy while you test a patch, for example an LLM, without hearing every reply. A muted SpeechOut shows a crossed-out speaker on a red tint, and the setting is saved with the patch.
- While it speaks, the title bar glows amber.

## Trigger and next

The two small ▸ ports on the title bar chain SpeechOut with other steps:

- **trigger** (left) — speaks when its value rises past the **threshold** (default 512). Anything that sends 1023, such as a button through DigitalIn, IfThen or Pulse, can start it.
- **next** (right) — when speaking ends, sends 1023 for a fifth of a second, then 0. It flashes amber as it does. It fires whether the speech finished, was stopped, or failed.

Wire **next** into the **trigger** of the following step, and that step begins exactly when the speech ends, however long the sentence was. For example, wire next into a Scene's trigger to play a light sequence after an announcement, or into a second SpeechOut's trigger to say the next line.

## Rate pitch and volume

The three inputs under **text** are **property inputs**: each has a menu at the top of the more panel (**input 2** to **input 4**) that says what it sets. They start as **rate**, **pitch** and **volume**; any of them can be switched to another, e.g. two inputs on pitch and rate.

| Property | What the value does |
|---|---|
| rate | how fast it talks: 50 is natural, 0 the slowest, 100 the fastest |
| pitch | how high the voice is: 50 is normal, 0 an octave down, 100 an octave up |
| volume | 0 (silent) to 100 (full) |

All three run from 0 to 100, with the middle as normal for rate and pitch, so a widget sending 0-100 covers the whole range. A new value is used from the next thing SpeechOut says; a sentence already being spoken keeps its voice. So a distance sensor on rate can make it talk faster as someone comes closer: set the sensor's output range to 30-90.

The body shows each input's property and its current value, e.g. `50 rate`, and hovering over an input shows its property. To try one without wiring anything in, **drag its number in the body up or down**: by 1 per pixel, or 10 with Shift held. The rate, pitch and volume sliders in the more panel set the same values.

## Settings in the more panel

<img src="images/speechout-more.png" width="224" alt="The SpeechOut more panel: the property menus for inputs 2 to 4 (rate, pitch, volume), the voice menu, the rate, pitch and volume sliders, threshold 512, autoplay on, autocancel when trigger goes low, and the text box">

- **input 2** to **input 4** — what the three inputs under text set (see **Rate pitch and volume**).
- **voice** is followed by the speech engine in use (Apple on a Mac).
- **voice** — grouped **Premium → Enhanced → Default**. English voices are listed first. On Windows/Linux this lists the system's voices instead.
- **rate** — how fast it talks. Middle is normal.
- **pitch** — how high the voice is. Middle is normal.
- **volume** — how loud it is, from silent to full (the default).
- **threshold** — the level on the **trigger** port (0–1023) that starts playback.
- **autoplay when trigger isn't wired** — speak whenever the text inlet changes (on by default). With something wired to **trigger**, only trigger makes it speak - so wiring both SpeechIn's text and its next into SpeechOut says each phrase once, when the transcript is ready.
- **autocancel when trigger goes low** — when the trigger port drops back below the threshold, stop any speech in progress.
- **text** — the words to speak. The text inlet writes here too.

## Notes

- The small grey word in the widget body (**Apple** or **Web**) tells you which engine is running.
- A patch saved on a Mac with a Premium voice, opened on a machine that doesn't have that voice, falls back to a default voice rather than going silent.

- **Bluetooth headphones can clip the first word or two** right after SpeechIn has been listening: macOS switches the headphones out of call mode when the microphone closes, which takes about a second, and speech during the switch is lost. The Mac's speakers or wired headphones don't have this problem.

## Example patches

- **AnalogIn → SpeechIn → IfThen (Text Input, contains) → SpeechOut** — as in the picture: answer when a phrase is heard. SpeechOut's text is typed into its more panel, and IfThen's output goes to its **trigger**.
- **Text → SpeechOut** — read a fixed message when trigger goes high.
- **SpeechIn → SpeechOut** — echo speech back.
- **AnalogIn → SpeechOut** (with a Text/Process widget building the string) — announce a sensor value.
- **AnalogIn (distance) → SpeechOut** (rate) — it talks faster as someone comes closer; with **inv** on, slower.
- **SpeechOut next → Scene trigger** — play a light sequence as soon as an announcement ends.
