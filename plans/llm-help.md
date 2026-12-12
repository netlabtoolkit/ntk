# LLM help

**Status:** plan only, not started (Phil, 2026-12-12). Issue: see `plans/README.md`.

A help panel in NTK where someone stuck on a patch can ask a question in plain words ("why doesn't my servo move when I turn the knob?", "how do I make an LED fade in when someone comes close?") and get an answer that knows every widget and can see their actual patch. NTK's users are designers, not programmers: they often don't know which widget exists for a job, or why a wiring that looks right does nothing. A teacher at their shoulder is the model; this is the next best thing outside a workshop.

## Contents

- [What already exists](#What-already-exists)
- [What it does](#What-it-does)
- [The pieces](#The-pieces)
- [Context and size](#Context-and-size)
- [Ollama with larger models](#Ollama-with-larger-models)
- [Phases](#Phases)
- [Open questions](#Open-questions)

## What already exists

- **Model access:** `server/llmProxy.js` already talks to Ollama, GreenPT and Anthropic for the LLM and Decide widgets, keeping API keys out of the patch. The help panel reuses it.
- **Widget knowledge:** `docs/*.md` has a page for every widget - 47 files, about 300 KB, roughly 75k tokens. The same pages are planned to feed the new website.
- **The patch itself:** `Patcher#exportPatch` (`app/scripts/controllers/Patcher.js`) already serializes every widget, its settings and the mappings (cables) between them.

## What it does

1. A **Help** button in the toolbar opens a side panel with a chat.
2. The user types a question. NTK sends it with a summary of the current patch, its live state and the widget docs.
3. The answer comes back as Markdown (rendered the way the Text widget does), naming widgets, inlets and settings exactly as they appear on screen.
4. Follow-up questions keep the conversation; the patch summary is refreshed on each question so it reflects what the user just changed.

Later (phase 3): the answer can highlight the widgets it talks about on the canvas, and offer a fix the user can apply ("add a Tween between AnalogIn and Servo") with one click.

## The pieces

1. **Help panel UI:** a toolbar button and a resizable side panel on the canvas layer (see the canvas z-index contract), with question box, conversation, a "thinking" indicator (state must be visible), and the provider/model picker shared with the LLM widget's settings. Works in dark mode.
2. **Patch summary:** raw patch JSON is noisy (positions, ids, UI flags). Build a compact text form instead, one line per widget and one per cable, e.g. `AnalogIn#3 pin A0, active, out 0..180, now 612 -> Servo#4.in` and `Servo#4 pin D6, send off`. Widget names and field labels must match what the user sees, not internal attribute names.
3. **Live state:** the things that are usually the real problem - hardware connected or not, a widget's active/send checkbox off, an inlet that has never received a value, a value outside the range the next widget expects, a pin used twice. Gather these into the summary rather than hoping the model infers them.
4. **Docs context:** a generated index (one line per widget: name, category, one-sentence description, inlets/outlets) plus full pages for the widgets that matter: the ones in the patch, and any the question names or the index suggests. See [Context and size](#Context-and-size).
5. **System prompt:** who the users are (designers, no code), answer in NTK's terms, prefer the simplest widget chain, say plainly when NTK can't do something, never invent widgets or settings that aren't in the docs.
6. **Phase 3 actions:** structured output (a list of add-widget / connect / set-field operations) validated against the widget catalog, previewed, and applied as one undoable step. Depends on the canvas undo work (`plans/README.md`, canvas editing order).

## Context and size

| What | Approx. tokens |
| --- | --- |
| All 47 widget docs | 75k |
| Widget index (one line each) | 3-5k |
| 2-4 full widget pages | 8-15k |
| Patch summary + live state (typical patch) | 1-3k |
| System prompt + conversation | 2-4k |

- **Anthropic:** send all the docs. They're identical on every question, so prompt caching makes repeat questions cheap and fast; only the patch summary and question change.
- **Ollama and GreenPT:** send the index plus selected full pages (15-25k total). This also works for Anthropic and is cheaper, so it can be the single path if answers hold up.

## Ollama with larger models

Yes, larger local models are worth trying here, but the limit that matters is **context length**, not model size.

- **Context must be set explicitly.** `llmProxy.js` doesn't set `num_ctx` today, so Ollama uses its default window and silently drops the start of a longer prompt - the docs would vanish without any error. The help request must pass `options.num_ctx` (e.g. 32768) and the panel should warn if the prompt is bigger than that.
- **Memory:** the context's KV cache sits in RAM next to the model. On Phil's 24 GB M4 Pro: gemma4:12b (8 GB) leaves room for a 32k-64k window; qwen3.6:27b (17 GB) leaves roughly enough for 16-32k. Sending all 75k tokens of docs isn't practical locally, so Ollama uses the index + selected pages route.
- **Speed (estimates, to measure):** the cost is reading the prompt, not writing the answer. A 20k-token prompt might take ~30-60 s on a 12B model and ~1-2 min on a 27B one before the first word. Ollama keeps the previous prompt's prefix cached while the model stays loaded, so follow-up questions in the same conversation should be much faster - keep the docs part of the prompt first and unchanged so that cache is hit.
- **Quality:** the bigger local models (27B-class) should follow the "only real widgets" rule far better than the 7B ones used so far. Test before committing to a default.
- **Workshops:** a 12B+ model needs 16 GB+ of RAM, which students' laptops may not have. Anthropic needs a key per student or a shared one. Decide per workshop.

## Phases

1. **Ask about the docs** (~3 days): panel, docs index + page selection, provider picker, `num_ctx`. Answers "which widget does X" without looking at the patch.
2. **Ask about my patch** (~3-4 days): patch summary, live state, refreshed each question. Test against a set of real broken patches (collect them from workshops: wrong pin, checkbox off, ranges mismatched, cable to the wrong inlet) and compare providers/models.
3. **Point and fix** (~1-2 weeks, after canvas undo): highlight widgets named in the answer; propose and apply fixes as one undoable step.

## Open questions

- Default provider: Anthropic (best answers, needs a key, prompts leave the computer) or Ollama (private, offline, slower, needs a big enough machine).
- Should the patch summary include widget values that might be personal (Text contents, LLM prompts, Cloud topics)? Probably ask once before sending a patch to a cloud provider.
- Is a "Help" side panel the right shape, or should it also be a widget (a help widget wired to nothing) for consistency with the canvas-only UI?
- Keep the docs index generated at build time from `docs/*.md` front lines, so new widgets are covered automatically.
