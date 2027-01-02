# LLM

The LLM widget sends a prompt to a large language model and sends the model's reply out its outlet. Feed it a question or a block of text (typed into the widget, or wired into the **prompt** inlet), pick how it should respond, and the answer comes out the **text** outlet as a string — ready for a Text widget, SpeechOut, CloudOut, or anything else that takes text.

<img src="images/llm.png" width="640" alt="An LLM widget wired to a Text widget: the prompt why is the sky blue? sent to qwen2.5:7b on Ollama, the LLM more panel open below it, and the reply about Rayleigh scattering shown as Markdown in the Text display">

It can use three providers:

- **Ollama (local)** — the default. Runs models on your own machine, no API key, nothing leaves the computer. You need [Ollama](https://ollama.com) installed and running, with at least one model pulled (`ollama pull llama3.2`).
- **GreenPT** — open-weight models (GreenPT's own *green-l* and *green-r*, plus others such as Gemma and Mistral) hosted in Europe on renewable energy. Needs a [GreenPT](https://greenpt.com) API key and sends your prompt to GreenPT's servers.
- **Anthropic** — Claude models over the API. Fast and high quality, but needs an API key and sends your prompt to Anthropic's servers.

All model calls go through NTK's background process, so your API key never touches the patch file.

## Contents

- [How it works](#How-it-works)
- [Trigger and next](#Trigger-and-next)
- [Setting up an API key for Anthropic or GreenPT](#Setting-up-an-API-key-for-Anthropic-or-GreenPT)
- [Personality and the shape of the response](#Personality-and-the-shape-of-the-response)
- [Attaching a PDF or text file](#Attaching-a-PDF-or-text-file)
- [Settings in the more panel](#Settings-in-the-more-panel)
- [Notes](#Notes)
- [Example patches](#Example-patches)

## How it works

<img src="images/llm-body.png" width="156" alt="The LLM widget: the trigger port on the left of the title bar and the next port on the right, the prompt inlet, the response task menu set to answer, the send button, the status idle and the text outlet">

- **Type a prompt** into the *prompt / text* box in the "more" panel, or wire a string into the **prompt** inlet (from a Text widget, SpeechIn, a Button, another LLM…).
- Pick a **response task** from the dropdown in the widget body:
  - **Answer** — answer the prompt directly.
  - **Rewrite** — rewrite the incoming text as a new version.
  - **Summarize** — condense the incoming text, or an attached document if one's attached (see "Attaching a PDF or text file" below) — no typed prompt needed in that case.
  - **Argue with** — make the strongest case against the incoming text.
- **Click send**, or send a pulse to the **trigger** port (see below). The button pulses while the request is in flight, and the title bar glows amber. The reply appears (truncated) in the widget body, and the full text goes out the **text** outlet.
- **Click stop** to abandon a request. While a request is in flight the send button reads **stop**; clicking it cancels the request, leaves the previous reply and the outlet as they were, and shows `stopped` with the time it had been running. A local Ollama model stops generating as well.
- **Auto-send prompts from the inlet** (right under the prompt box in "more") is on by default: the widget fires automatically whenever a new prompt arrives through the inlet — a prompt you type into the box waits for the send button — so `SpeechIn → LLM → SpeechOut` runs with nothing to click. Untick it to send only when you click send. With something wired to **trigger**, auto-send is off and trigger alone says when to send. The **settle (ms)** field next to the checkbox sets how long the widget waits that long after the last change before sending, so a source that updates in bursts (a few words at a time from SpeechIn, or your own typing) doesn't fire off a separate request for every partial update. Defaults to 2000ms, longer than a Text widget's fixed 400ms, since firing mid-utterance is more costly to get wrong than a local display update.

With Ollama, the widget asks Ollama to load the chosen model into memory when a saved patch containing the widget opens, and whenever you pick a provider or model, so the first prompt doesn't also wait for the model to load. A widget you have only just placed doesn't load anything until you pick a model or send a prompt. The status line shows `loading` while that happens, and the model is kept in memory for 30 minutes after its last use.

The small status line under the send button shows `idle`, `loading`, `calling`, `stopped`, or an error (`no prompt`, `pick a model`, `Ollama not reachable`, a key problem, etc.).

Next to the status is a **timer**. It counts up while a request is in flight and then stays on the final time — how long that send took, from the request going out to the reply coming back — until the next send. The auto-send settle delay isn't counted. With Ollama, the first send to a model that is still loading includes the wait for it to load.

## Trigger and next

The two small ▸ ports on the title bar chain the LLM with other steps:

- **trigger** (left) — sends the current prompt when its value rises past the **trigger threshold** (default 512, in the "more" panel), just like clicking send. Anything that sends 1023, such as SpeechIn's **next**, a button through DigitalIn, or a Pulse, can start it.
- **next** (right) — when a reply arrives, sends 1023 for a fifth of a second, then 0, just after the **text** outlet changes. It flashes amber as it does. An error or a stopped request doesn't fire it.

Wire **SpeechIn's next** into the LLM's **trigger** along with SpeechIn's text into **prompt**, and the LLM asks exactly once per thing you say, as soon as SpeechIn has the full sentence — no settle delay. Wire the LLM's **next** on to SpeechOut's **trigger** (with its text into SpeechOut's text) and SpeechOut speaks the reply the moment it arrives.

## Setting up an API key for Anthropic or GreenPT

Switch **provider** to *Anthropic* in the "more" panel, then click **set up key**. That opens a file called `ai-keys.toml` in NTK's app data folder. Add your key:

```toml
[anthropic]
api_key = "sk-ant-..."
```

Save the file, then switch provider away from and back to *Anthropic* (or just wait a moment) — the model list refreshes automatically. The key row should now read "key found (ai-keys.toml)". Setting the `ANTHROPIC_API_KEY` environment variable works too and takes priority.

**GreenPT** works the same way: switch **provider** to *GreenPT*, click **set up key**, and fill in its section of the same file (one is added for you if the file doesn't have it yet — paste your key between the quotes, replacing `sk-...`, and leave the `[greenpt]` line above it as it is):

```toml
[greenpt]
api_key = "sk-..."
```

Create the key in your GreenPT account. The `GREENPT_API_KEY` environment variable works too and takes priority. Until a key is in place the model list shows only *green-l* and *green-r*; with one, it lists everything your account can chat with.

The keys live only in that file — they are never written into the `.ntk` patch, so patches are safe to share.

## Personality and the shape of the response

**Why give an LLM a personality?** Left alone, most models sound like the same polite, confident assistant. Give one a point of view and it becomes something to design with: a grumpy lamp, a shy door, a plant that worries about the weather. It may surprise you, disagree with you or get things slightly wrong, and that can spark ideas a correct answer wouldn't.

**Three things to try**

- **Roll the dice.** Open **▸ personality** in the "more" panel. Type "Someone just walked in. What do you say?" as the prompt, click **random**, then send. Do it five times. Which one would you want to live with?
- **Cast an object.** Open **▸ advanced** in the "more" panel and, in **extra instructions**, write "You are a door that has seen too many people leave." Send a prompt, then change only the **Mood** trait and send the same prompt again. To go further, write five lines from the door's diary: open **▸ document attachment**, set **source** to **typed text**, paste them in and tick **match its voice & personality**.
- **Gather three points of view.** Wire one Text widget into three LLMs, each with its own Text widget for the reply. Make one *grumpy* and *protective*, one *childlike* and *curious*, and set the third one's response task to **Argue with**. In the first Text widget, describe an idea you're working on. Look between the replies: where they disagree is often more useful than any one of them.

The personality is a fiction, and it helps to remember that: the default assistant voice is one too. For more on designing with things that have their own points of view, read [Animistic Design](https://philvanallen.substack.com/p/animistic-design).

Click **▸ personality** in the "more" panel to open it (closed by default — it's a lot of controls for something you won't always need). It builds part of the system prompt from a set of structured choices; as you change them, the assembled prompt updates live under **▸ advanced**, at the bottom of the "more" panel, so you can see exactly what the model is being told.

<img src="images/llm-personality.png" width="330" alt="The open personality section: random and reset, four trait slots each with a small category dropdown above its term (Care: gentle, Community: neighborly, Mood: cheerful, Voice: conversational), then purpose a check-in and audience a neighbor">

- **4 traits** — qualities and roles to write with. Each has a small **category** dropdown above it that sets which terms it offers:

  | Category | Terms |
  |---|---|
  | Care | gentle, compassionate, patient, reassuring, encouraging, warm, kind, attentive, nurturing, caretaker |
  | Community | civic-minded, communitarian, neighborly, public-spirited, organizer, connector, unifier, fair-minded, respectful, inclusive, welcoming, diplomatic |
  | Environment | environmentalist, steward, caretaker, protective, concerned, observant, hopeful, patient, urgent, honest |
  | Mood | cheerful, grumpy, shy, nervous, bored, enthusiastic, calm, angry, playful |
  | Character | curious, wise, childlike, mischievous, mysterious, deadpan, confident, unsure, tentative |
  | Voice | humor, sarcasm, playfulness, poetic, eloquence, metaphorical, conversational, conciseness, verbosity |
  | Thinking | scientific, speculation, creativity, originality, clarity, accuracy, fair-minded, confident, unsure |
  | Business | professionalism, business, persuasive, sales, organizer, clarity, conciseness, confident |
  | Politics | political, liberal, centrist, conservative, civic-minded, persuasive |

  The four slots start on Care, Community, Mood and Voice. Changing a slot's category resets that slot to **(none)** if its term isn't in the new category. Set any slot to **other…** to type your own. They're added to the prompt as "Write with these qualities and roles: …".
- **random** — a random term from each slot's own category, in two to four slots, and a random temperature. Purpose and audience are left as they are. Good for exploring tones you wouldn't have picked.
- **reset** — clear the personality back to defaults: all traits none and the categories back to Care, Community, Mood and Voice, purpose/audience/extra instructions empty, length 100, temperature 0.7. (The response task is left alone.)
- **purpose** — what the text is for: a spoken reply (short, with no lists or markdown, for SpeechOut), a check-in, a thank-you note, a welcome or invitation, a calm warning, an announcement, a status update, a report, a summary of what people said, a proposal, and more general ones (an essay, an email, a social media post, a bulleted list…), or **other…** for your own. **(none)** adds no purpose instruction.
- **audience** — the community, a neighbor, a committee, a newcomer, a visitor, an elder, a child, a volunteer, someone who speaks another language, and more general ones (a general reader, a friend…), or **other…**. **(none)** adds no audience instruction.
- **length** — a target word count, 100 by default. In **Rewrite** mode it's read as a percentage of the original instead (e.g. `50` = half as long; the default 100 keeps it about the same length). Clear the field for no length instruction at all.
- **temperature** — higher = more varied and creative, lower = more focused and repeatable. The slider goes to **2.0** for Ollama and GreenPT, **1.0** for Anthropic.
- **Markdown response** (on by default) — ask for the reply formatted as Markdown. Pair with a Text widget set to *Render Markdown* to show it formatted.
- **extra instructions** (under **▸ advanced**) — free text appended to the system prompt for anything the dropdowns don't cover.

## Attaching a PDF or text file

In "more" → **▸ document attachment**, click **browse** to attach a PDF, `.txt`, or `.md` file. Its text is pulled out once, right when you attach it, and rides along with every send from then on — not RAG (no search, no chunking), the whole document goes to the model every time, the same way typed text already would. Once attached, its filename appears there with **remove** and **Show in Finder** buttons next to it.

Or set **source** to **typed text** and type or paste the document into the box that appears instead: a set of house rules, a short description of a place, notes from a meeting. It works the same way as a file, with the same two options below. Switching **source** clears whichever document was there before.

With a document attached, picking **Summarize** in the widget body summarizes *the document* — you don't need to type or wire in anything separately, just click send. If you do type something while Summarize is selected, it's treated as extra guidance for the summary (e.g. "focus on the budget numbers") rather than a second piece of text to summarize.

Two checkboxes in the "more" panel control how the document is used — independent, not exclusive, so both can be on at once:

- **match its voice & personality** — write in the same style, tone, and attitude as the document, not just answer using it.
- **answer only from it (grounded)** — stick to what's actually in the document; if the answer isn't there, say so rather than guessing.

None checked = the document is still available as background context, just with no particular instruction about how to use it.

A PDF that's scanned/image-only (no real text layer) shows "No extractable text found" instead of silently sending nothing. A very long document is capped at ~20,000 words, noted as "(truncated)" in the "more" panel word count if it happens.

## Settings in the more panel

<img src="images/llm-more.png" width="338" alt="The LLM more panel: the prompt box, auto-send with its settle time, the trigger threshold, length, Markdown and temperature, then provider, model and the key row, and the closed personality, document attachment and advanced sections">

- **auto-send prompts from the inlet** (not when something is wired to trigger) and **settle (ms)** — see "How it works" above.
- **trigger threshold** — the level on the **trigger** port (0–1023) that sends (default 512).
- **provider** — Ollama (local), GreenPT or Anthropic.
- **model** — populated from the provider automatically (on render, and whenever you switch provider). For Ollama it lists the models you've pulled, sorted alphabetically; for Anthropic, the current Claude models in their normal (current-flagship-first) order. Once the provider's own list has arrived, a selected model it doesn't offer (one saved in a patch, or left over from another provider) is dropped in favour of the provider's default or first model. Switching provider and back restores whichever model you last picked for that provider, instead of resetting to a default each time.
- **think before answering (slower)** — Ollama only, off by default. Thinking models (gemma4, qwen3, deepseek-r1) reason before they answer when it's on, which often adds 10–40 seconds per reply and rarely improves a short answer. Off, they answer straight away. deepseek-r1 reasons anyway; its reasoning is left out of the reply either way.
- **add model and time to the reply** — off by default. Adds a line after each reply naming the model and how long it took, e.g. `— gemma4:12b, 0.8s`, handy for comparing models. It's part of the text the outlet sends, so leave it off when the reply goes on to another widget: SpeechOut would read it out, and an IfThen checking for `angry` wouldn't match.
- **add the full prompt sent to the reply** — off by default. Adds everything the model was sent after each reply: the user prompt, then the system prompt your settings build (personality, purpose, audience, length, an attached document), with a word count for each. Useful for seeing what the settings actually say, and how long the prompt is. Like the line above, it's part of the outlet's text, so leave it off when the reply goes on to another widget. A long document shows only its first 150 words there, though the whole of it was sent and is in the word count.
- **max tokens** — hard cap on the reply length (default 1024). Raise it for long outputs.
- **base URL** — override the provider endpoint. Defaults to `http://localhost:11434` for Ollama, blank (the provider's own) for Anthropic and GreenPT. A GreenPT override must include the `/v1` (its US endpoint is `https://api.us.greenpt.ai/v1`). Point it at a remote Ollama box to offload the work. For Anthropic and GreenPT it only accepts the provider's own addresses, because your key goes along with every request and a patch from someone else could name another address. To use a proxy of your own, set `base_url` in `ai-keys.toml` (**set up key** opens it).
- **system prompt (assembled)** (under **▸ advanced**) — read-only preview of what the personality settings produce.

## Notes

- **Some Claude models don't accept a temperature setting.** When that happens the request is automatically retried without it and the status line notes "this model ignores temperature" — the reply is still fine.
- **"Ollama not reachable"** — Ollama isn't running, or isn't on the base URL shown. Start it (`ollama serve`) and check the port.
- **"pick a model"** — the model list is empty. For Ollama that means no models are pulled yet; for Anthropic, check the key and hit refresh.
- **"no prompt"** — the prompt box is empty and nothing's wired into the inlet. The one exception: **Summarize** with a document attached needs neither — send with nothing typed to summarize the document.
- The reply in the widget body is truncated for display — the outlet always carries the complete text.
- Each send is a fresh request; the LLM widget does not keep a conversation history. To build context, assemble it into the prompt yourself (e.g. with a Text widget).

## Example patches

- **Text → LLM → Text** — rewrite or summarize a block of text, show the result formatted.
- **Attach a PDF, LLM (Summarize) → Text** — click send with nothing typed to get a summary of the whole document.
- **SpeechIn → LLM → SpeechOut** — a spoken back-and-forth.
- **A conversation loop** — SpeechIn's text → LLM prompt and SpeechIn's next → LLM trigger; LLM text → SpeechOut text and LLM next → SpeechOut trigger; SpeechOut next → SpeechIn trigger. Click SpeechIn's button once to begin, and it takes turns on its own.
- **GroveIn or AnalogIn → Text's value inlet → LLM → SpeechOut** — have the model talk about a sensor reading. Type the prompt in the Text widget with `{value}` where the reading goes, e.g. "The distance is {value} cm. Warn me if something is too close.", and use the Text widget's **trigger** with **Only send on trigger**, its **next** wired to the LLM's **trigger**, so it asks when you press a button rather than every time the reading settles (see the Text widget's "Trigger and next").
- **LLM → CloudOut** — post a generated status message to a feed.
