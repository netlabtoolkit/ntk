# Warn before running code from someone else's patch

**Status:** agreed that NTK should warn (Phil, 2026-12-23); which way is not decided. Nothing built except the GroveIn fix below. Suggested for 2.0.0-alpha.6.

People share patches, and opening one can run JavaScript straight away. NTK's users are mostly non-technical, so they can't be expected to know that.

## Contents

- [What can run code](#What-can-run-code)
- [What the code can reach](#What-the-code-can-reach)
- [Where the check goes](#Where-the-check-goes)
- [Options](#Options)
- [Limiting what code can do](#Limiting-what-code-can-do)
- [To decide](#To-decide)
- [Testing](#Testing)

## What can run code

- **Code** - its function runs on any change to the widget, including the ones that load it, so opening the patch is enough.
- **HTML** - the saved HTML goes into the page as it is (`rv-html`, so `innerHTML`: `<script>` doesn't run, but `onerror`, `onclick` and other `on...` attributes and `javascript:` links do), and so does a value arriving at an input whose property is "html" (jQuery `.html()`, which does run `<script>`). A script can come in either way, and the second at run time, from whatever is wired in (CloudIn, LLM, OSCIn).

  **Decided (Phil, 2026-12-30): the HTML widget never runs code.** Clean both ways in, every time: the HTML box when it's shown, and every value arriving at an "html" input. Parse with `DOMParser` and keep only an **allowlist** of ordinary tags and attributes (`div`, `span`, `p`, `b`, `img` with `src`, `class`, `style`...); drop everything else - `script`, `iframe`, `object`, `embed`, every `on...` attribute, `javascript:` and `data:` URLs. An allowlist, not a blocklist, so SVG, `srcdoc` and encoded tricks don't slip through. Phil knows of no patch that uses a script in HTML on purpose. With that, **HTML doesn't count as code**: it isn't paused, and the warning is only about Code widgets. **The CSS box stays as it is** (Phil): it can restyle the whole window on purpose ("Styling other widgets").
- **GroveIn** - FIXED 2026-12-23. Its readout was HTML kept in the model (`readingReadout`), so a doctored patch or cable could put a script there. It's now written straight to the page and never read from a patch.

Checked and fine: Text (escapes first, `utils/miniMarkdown.js`), Watch, Scene, Decide, Cases and Macro (escape what they show). A new widget must not use `rv-html`, or `.html()` with anything from the model, unless it escapes it.

## What the code can reach

Everything NTK's window can: connected boards, the open patch, and what `server/preload.js` offers, including LLM requests on the user's own keys. The keys themselves aren't handed over. It has no Node access (`contextIsolation` on, `nodeIntegration` off).

## Where the check goes

| Way in | Check? | Where |
| --- | --- | --- |
| Import | yes | `ToolBar.loadPatch`, **before the upload** |
| Import Macro | yes | `Patcher.insertMacroText` |
| Pull from a board | yes | `Patcher.onPullPatchResult` |
| Paste | yes, unless copied in this NTK session | `Patcher.clipboardAction` |
| Your own patch at startup | no | |
| Undo, Duplicate, Option-drag | no | |
| Bundled examples | no | none uses Code or HTML (2026-12-23) |

Import has to be checked before the upload because `importPatch` writes `currentPatch.ntk` as it sends the patch to the window. Checked any later, a patch the user refused would still open at the next launch.

One shared function (say `utils/PatchCode.js`) lists the Code and HTML widgets in a patch, macro or clipboard snapshot, looking in `ntkPatch` too. An empty Code widget, or HTML with only plain tags, could be left out; anything unsure counts.

## Options

**1. Open or Cancel.** "This patch contains code (2 Code widgets). Only open it if you trust who made it." Small to build. People tend to click through a question like this.

**2. Open with code off.** The patch opens, but its Code and HTML widgets are paused and say so, with one **Run code** button for the patch. People can look first, and nothing is lost by opening. Needs a paused state in both widgets, kept across a save so that quitting doesn't turn the code on.

**3. Option 1 with memory.** NTK keeps a fingerprint of the code it has seen approved or written here, so your own exports and a patch you've opened before don't ask again. Changed code asks again. The memory works with option 2 as well.

Suggested (Claude): option 2, with the memory from 3 added if the question comes up too often.

**Decided (Phil, 2026-12-30): option 2.** The memory from option 3 only if the question comes up too often.

## Limiting what code can do

Someone who can't read JavaScript can only go by who sent the patch. Limiting what Code can reach may protect them better than a question: run its function in a Web Worker or a sandboxed iframe, with `ins` in and values out, and no page, boards or `ntkElectron`.

- It would make Code's results arrive a moment later (asynchronous), which could matter to fast patches.
- It would break any patch whose Code reaches into the page on purpose.
- It doesn't cover HTML, which is there to change the page - but HTML is cleaned instead (above), so it doesn't need to.

## To decide

- ~~Option 1, 2 or 3.~~ Option 2 (Phil, 2026-12-30).
- Whether to limit Code as well, and before or after beta.1 (it can change how existing patches behave).
- Whether standalone Push needs anything: the board doesn't run Code or HTML widgets.
- ~~Whether HTML counts as code.~~ No: it's cleaned instead (Phil, 2026-12-30).

## Testing

- For each way in: a patch with Code, one with HTML, one with neither, and one with Code inside a macro.
- HTML cleaning: `<script>`, `<img onerror>`, an SVG with `onload`, a `javascript:` link and an `iframe`, both in the HTML box and arriving at an "html" input, show nothing and run nothing; NTK's starting HTML (the two bars) and the help page's examples look the same as before.
- Refuse an Import, quit and reopen: the old patch is still there.
- Option 2: save while paused, reopen: still paused.
