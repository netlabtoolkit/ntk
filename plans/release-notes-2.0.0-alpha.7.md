NTK can now control a smart home. The **[Webhook](https://www.netlabtoolkit.org/documentation/widgets/webhook/)** widget switches a smart plug or dims a smart bulb from anything in a patch - a button, a sensor, a face appearing - and reads back what the device says, so a patch can also react to a device's state.

## Will this change my patches?
- No. A Webhook in a patch saved with an older NTK still sends only when its trigger rises, as before
- Your boards: no need to update a board that has the 2.0.0-alpha.6 firmware

## New: smart home control with Webhook
- **Send on change**: Webhook calls its address whenever one of its inputs changes, once the inputs have settled (300 ms, adjustable). A Knob being turned sends once, when it stops. On for a new Webhook
- **The reply**: Webhook reads what the device or service answers, shows it in the more panel, and sends it out a new **reply** outlet. Type a field's name into **reply field** to send just that value: a Shelly plug's `output` sends 1023 while it's on and 0 while it's off, `apower` its power in watts
- **Status**: **Sending** and **Sent** show in red, and Sent stays for 3 seconds. **Reconnect** while the widget's checkbox is off, **Error** and its number when the address answers with an error
- The help page has addresses for Shelly plugs and the Shelly Multicolor Bulb, and how to keep up with a device's state

## New: Change Board WiFi
- **Device > Change Board WiFi…** moves a board that's already set up to another WiFi network, or gives it a new password. Plug it in with a USB cable: NTK reads its settings, fills in the form, saves the new ones and waits for the board to join. Help: [Changing the WiFi on a board](https://www.netlabtoolkit.org/set-up-board/#Changing-the-WiFi-on-a-board)
- **Board names**: when you give a board a new name, NTK checks that no other device on your network already uses it, and suggests a free one. Two boards with one name get mixed up

## Improved
- **[Webhook](https://www.netlabtoolkit.org/documentation/widgets/webhook/)**: a wider more panel; a long address wraps, and text on the inputs shows instead of "--"
- **Copy**: selecting text in a more panel (Webhook's address, its reply) and pressing Cmd+C copies the text, not the widget

## Notes
- **This is an alpha.** Save copies of patches you care about
- **Smart home devices on your network**: a Shelly device with no password set can be switched by anyone on your network. NTK's Webhook can't yet send a Shelly password
- **Patches from other people**: a patch with a Code or HTML widget runs its code as soon as it opens. Only open patches from people you trust. A warning is planned
- `load_board.py` is no longer in the download: **Set Up Board**, in NTK's **Device** menu, does everything it did
- Known issues: Push refuses a patch with a **[Knob](https://www.netlabtoolkit.org/documentation/widgets/knob/)** (remove it first); changing a **[DigitalOut](https://www.netlabtoolkit.org/documentation/widgets/digitalout/)**'s pin leaves the old pin on until the board restarts
- **Board firmware**: unchanged since 2.0.0-alpha.6, apart from one message
- Downloads: `NTK-2.0.0-alpha.7-mac-arm64.dmg` for Mac and `NTK-2.0.0-alpha.7-win-x64.zip` for Windows
- Windows: the zip is an unsigned build made on a Mac, without serial support (connect boards over WiFi). Windows may warn on first launch; choose "More info" then "Run anyway". Extract the whole zip to a folder on the PC itself, not a network or shared drive, and run NTK.exe from there
