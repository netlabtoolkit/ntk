A security fix for anyone who uses the LLM widget with an Anthropic or GreenPT key. Please update.

## Will this change my patches?
- **[LLM](https://www.netlabtoolkit.org/documentation/widgets/llm/)**: only if you typed a proxy address into **base URL** for Anthropic or GreenPT. NTK no longer sends your key there. Click **set up key** and put the address in `ai-keys.toml` as `base_url` instead. The providers' own addresses, and Ollama on any computer, work as before
- Everything else opens and works the same

## Fixed
- **Security: LLM keys.** A patch made to do harm could have your saved Anthropic or GreenPT key sent to someone else's address, because the LLM widget's **base URL** is saved in the patch. NTK now only sends a key to its own provider, or to an address you put in `ai-keys.toml` yourself. This affects 2.0.0-alpha.5 and earlier versions with the LLM widget. We don't know of anyone it has happened to. If you have opened a patch from someone you don't know with a key set up, replace that key in your Anthropic or GreenPT account
- **Dark mode**: the orange highlight that shows what's on now appears in [IfThen](https://www.netlabtoolkit.org/documentation/widgets/ifthen/), [Button](https://www.netlabtoolkit.org/documentation/widgets/button/), [Gate](https://www.netlabtoolkit.org/documentation/widgets/gate/), [Boolean](https://www.netlabtoolkit.org/documentation/widgets/boolean/), [Pulse](https://www.netlabtoolkit.org/documentation/widgets/pulse/) and [Tween](https://www.netlabtoolkit.org/documentation/widgets/tween/)

## New
- **[Button](https://www.netlabtoolkit.org/documentation/widgets/button/)**: a **trigger** port on the left of its title bar, so a sensor or another widget can press it
- **[Button](https://www.netlabtoolkit.org/documentation/widgets/button/)**: **on text**, in the more panel, sends a word instead of the on number, for a [SpeechOut](https://www.netlabtoolkit.org/documentation/widgets/speechout/) or [Display](https://www.netlabtoolkit.org/documentation/widgets/display/). Uncheck **send off** and letting go sends nothing

## Improved
- **[Cases](https://www.netlabtoolkit.org/documentation/widgets/cases/)**: the matching row lights orange, like the other widgets

## Notes
- **This is an alpha.** Save copies of patches you care about
- **Patches from other people**: a patch with a Code or HTML widget runs its code as soon as it opens. Only open patches from people you trust. A warning is planned
- **Board firmware**: no need to update a board that has the 2.0.0-alpha.5 firmware. NTK may still say a newer one is available: choose **Not now**. From older firmware, update as described in the [2.0.0-alpha.5 notes](https://github.com/netlabtoolkit/ntk/releases/tag/v2.0.0-alpha.5)
- The known issues listed for 2.0.0-alpha.5 still apply
- Downloads: `NTK-2.0.0-alpha.5.1-mac-arm64.dmg` for Mac and `NTK-2.0.0-alpha.5.1-win-x64.zip` for Windows
- Windows: the zip is an unsigned build made on a Mac, without serial support (connect boards over WiFi). Windows may warn on first launch; choose "More info" then "Run anyway". Extract the whole zip to a folder on the PC itself, not a network or shared drive, and run NTK.exe from there
