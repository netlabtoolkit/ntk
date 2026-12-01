# SpeechIn

Turn speech into text, on your own computer.

<img src="images/speechin-patch.png" width="640" alt="A patch: AnalogIn wired to SpeechIn's trigger port; SpeechIn has heard hello world, and its text goes to an IfThen set to Text Input, contains hello, which turns on a DigitalOut on pin D11, and to a Text widget showing hello world on the canvas">

The SpeechIn widget turns speech into text. Talk into your computer's microphone and the words come out the outlet as a string, ready to feed any text-using widget (Text, SpeechOut, LLM, Decide and others).

In the patch above, a sensor on AnalogIn starts SpeechIn listening; when someone says "hello", IfThen turns on the board's LED, and a Text widget shows what was said.

On **macOS** it uses Apple's built-in speech recognition, which runs **on-device** — no internet, no account, no API key, no time limit, and your audio never leaves your machine. On Windows/Linux the widget shows "not available" (a cross-platform option is planned).

## Contents

- [How it works](#How-it-works)
- [Trigger and next](#Trigger-and-next)
- [First use](#First-use)
- [Settings in the more panel](#Settings-in-the-more-panel)
- [Notes](#Notes)
- [Example patches](#Example-patches)

## How it works

<img src="images/speechin-body.png" width="156" alt="The SpeechIn widget: the trigger port on the left of the title bar and the next port on the right, the round record button, the status idle, and the text outlet">

- **Hold the round record button and speak.** Words appear in the widget as you talk (a live preview), and the finished text is sent out the **text** outlet when you release the button.
- **Wait for the red.** Right after you press, the button blinks amber and the status says **wait…** while the microphone opens. Start talking when it turns red, pulses and says **speak now**.
- **Or click the button once and speak.** It listens until you pause, then sends the text. Click it again to stop listening straight away.
- The title bar glows amber while it listens. The status line shows **wait…**, **speak now**, then **transcribing**, then back to **idle**.
- The outlet **keeps its last result** — downstream widgets don't get blanked when you stop without speaking.

## Trigger and next

The two small ▸ ports on the title bar let other widgets and hardware start SpeechIn, and let SpeechIn start the next step:

- **trigger** (left) — starts listening when its value rises past the **threshold** (default 512). It works like the record button:
  - **Held high** for more than about half a second (a button wired through DigitalIn), it listens until trigger goes low again, then sends the text.
  - **A short pulse** (another widget's **next**, a Pulse, an IfThen), it listens until you pause for **pause** seconds, then sends the text.
  - If nothing is said within 10 seconds, it stops listening and sends nothing.
- **next** (right) — when a transcript with words arrives, sends 1023 for a fifth of a second, then 0, just after the **text** outlet changes. It flashes amber as it does. Listening that heard nothing doesn't fire it.

Wire **SpeechOut's next** into **SpeechIn's trigger**, and SpeechIn listens for an answer as soon as SpeechOut has finished asking — so it never hears SpeechOut itself.

## First use

The first time you record, macOS asks for **Microphone** and **Speech Recognition** permission. Both are required. If you decline, the widget shows an error; you can re-enable them later in **System Settings → Privacy & Security**.

## Settings in the more panel

<img src="images/speechin-more.png" width="228" alt="The SpeechIn more panel: the language menu set to English (United States), threshold 512 and pause 1.5 s">

- **language** — the language you'll be speaking. The list has a **Common** group (English, Spanish, French, German, Italian, Portuguese, Japanese, Chinese, Korean, Russian, Arabic, Hindi) and an **All other languages** group with everything else Apple supports (~60 languages total). If a language isn't in the list, Apple's recognizer doesn't support it.
- **threshold** — the level on the **trigger** port (0–1023) that starts listening.
- **pause** — when trigger isn't held (a pulse, or a click on the button), how long a pause in seconds ends listening (default 1.5). Raise it for slow, thoughtful speakers.

## Notes

- **On-device vs. server:** for most listed languages recognition runs entirely on your Mac. For a few, if the offline language model isn't installed, macOS falls back to Apple's servers — which needs internet and caps each utterance at about a minute. You can add offline languages under **System Settings → Keyboard → Dictation**.
- **Bluetooth headphones (AirPods and the like) cut off your first words.** When the microphone opens, macOS switches Bluetooth headphones into a lower-quality call mode, which takes about a second, and whatever you say during the switch is lost. Wait a moment after the status changes to **speak now**, or use the Mac's own microphone or wired headphones. The same switch back afterwards can clip the start of a SpeechOut reply.
- **Accuracy** depends on your microphone and background noise, same as any dictation. A headset mic in a quiet room is best; a laptop mic across a noisy room is worst.

## Example patches

- **AnalogIn → SpeechIn → IfThen (Text Input, contains) → DigitalOut** — as in the picture: listen when a sensor is triggered, and switch something on when a word is heard. SpeechIn's text also goes to a Text widget to show it.
- **SpeechIn → SpeechOut** — repeat back what you said.
- **SpeechIn → Text** — show the transcription on the canvas.
- **Button → SpeechIn → LLM → SpeechOut** — a push-to-talk voice assistant.
- **A conversation loop** — SpeechIn's text → LLM → SpeechOut, and SpeechOut's next → SpeechIn's trigger. Click SpeechIn's button once to begin; after that it takes turns on its own.
