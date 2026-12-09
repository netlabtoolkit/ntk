# Webhook

Call a web address when a value rises past a threshold - to make IFTTT, Zapier or another web service send a text, post a message or log a reading.

<img src="images/webhook-body.png" width="160" alt="The Webhook widget: trigger and next ports on the title bar, the send checkbox on the right edge, inputs <1> at 42, <2> and <3> at 0, and the status Waiting">

## Contents

- [How it works](#How-it-works)
- [Putting values in the address](#Putting-values-in-the-address)
- [Settings in the more panel](#Settings-in-the-more-panel)
- [Example with IFTTT](#Example-with-IFTTT)
- [Trigger and next](#Trigger-and-next)
- [Troubleshooting](#Troubleshooting)

## How it works

Many web services can be set off by a **webhook**: a web address that does something when it's visited. Webhook visits that address for you, so anything in a patch - a button, a sensor, a face appearing - can make a service act: send you a text, post to a chat, add a row to a spreadsheet.

- Type the service's address into **template** in the more panel.
- Check the box on the widget's right edge. Nothing is sent while it's unchecked.
- Wire something into **trigger**, the ▸ port on the left of the title bar. When its value **rises past the threshold** (512 by default), Webhook calls the address once. It acts on the rise, not the level, so a value that stays high sends once, not over and over.
- The bottom row of the widget says what's happening:
  - **Waiting** - ready; the trigger is below the threshold.
  - **Sending** - calling the address. The title bar glows meanwhile.
  - **Sent** - the address was called.
  - **Can't connect** - the call failed: no internet, or a mistyped address. The checkbox turns itself off; check the address, then check the box again.
  - **No URL** - the template is empty or doesn't start with `http`.
  - **Reconnect** - triggered while the checkbox is off.

Webhook doesn't wait for or show the service's reply - **Sent** means the call went out. To see whether the service did what you expected, look at the service's own activity log (IFTTT and Zapier both have one).

## Putting values in the address

Webhook has three inputs in its body, `<1>`, `<2>` and `<3>`. Write `<1>`, `<2>` or `<3>` anywhere in the template, and each call puts that input's current value there:

`https://example.com/log?temperature=<1>&humidity=<2>`

With 23 on input 1 and 61 on input 2, Webhook calls:

`https://example.com/log?temperature=23&humidity=61`

The values can be text as well as numbers - wire in a Text, SpeechIn or LLM widget to send words. Spaces and other special characters are encoded for the address automatically. The more panel's **output** line shows the address as it will be sent.

## Settings in the more panel

<img src="images/webhook-more.png" width="198" alt="The Webhook more panel: threshold 512, min time 1000, the template https://maker.ifttt.com/trigger/send text/with/key/YOURKEY?value1=<1>, and the output with value1=42">

- **threshold** - the value trigger must rise past to send (default `512`).
- **min time** - the shortest time between two calls, in milliseconds (default `1000`). A trigger that rises again sooner is ignored, so a flickering sensor can't flood the service. Many services limit how often they can be called.
- **template** - the address to call, with `<1>`, `<2>`, `<3>` where the inputs' values go.
- **output** - the address with the current values filled in.

## Example with IFTTT

[IFTTT](https://ifttt.com) can turn a webhook into a text message, a phone notification, an email and much more. Its webhook addresses look like this:

`https://maker.ifttt.com/trigger/send text/with/key/YOURKEY?value1=<1>`

- `send text` is the **event name** - any name you choose. It must match the applet below exactly.
- `YOURKEY` is your personal **key**.
- `value1=<1>` passes input 1's value to IFTTT. IFTTT also accepts `value2` and `value3`: `?value1=<1>&value2=<2>&value3=<3>`.

To set it up:

1. In IFTTT, create an applet. For **If This**, choose **Webhooks**, then **Receive a web request**. (Not "Receive a web request with a JSON payload" - that one ignores `value1`.)
2. Give it the event name you'll use in the address, e.g. `send text`.
3. For **Then That**, choose what should happen, e.g. **Notifications**, **Email** or **SMS**.
4. In the message, use **Add ingredient** and pick **Value1** where the value should appear, e.g. `The plant needs water: moisture {{Value1}}`. Typing "value1" as plain text doesn't insert it.
5. Find your key: go to [ifttt.com/maker_webhooks](https://ifttt.com/maker_webhooks), click **Documentation**, and copy the key shown at the top.
6. In NTK, paste the address into Webhook's **template**, with your event name and key, check the box, and trigger it.

IFTTT's applet **Activity** page shows each time it ran and the values it received - the first place to look if nothing arrives.

Keep your key private: anyone with it can trigger your applets. It's saved in the patch, so remove it before sharing a patch file.

## Trigger and next

Webhook has the two ▸ ports on its title bar that let widgets be chained one after another ([Chaining Widgets - Trigger and Next](trigger-and-next.md)):

- **trigger** (left) sends the webhook.
- **next** (right) sends one pulse once the webhook has been sent - not when it couldn't connect. Wire it into the next step, e.g. a SpeechOut that says "message sent".

## Troubleshooting

- **Sent, but nothing happens at the service** - check the service's activity log. With IFTTT: the event name must match the applet's exactly, the trigger must be "Receive a web request", and the message must use the Value1 ingredient.
- **The value doesn't arrive** - check the **output** line in the more panel: is the value in the address? Then check the service is reading it (IFTTT: Value1 added as an ingredient).
- **Can't connect** - check the address and your internet connection, then check the box again.
- **It sends once, then not again** - the trigger has to drop below the threshold and rise again. A Button or a DigitalIn's **next** gives a clean pulse each time.
- **Some triggers are ignored** - they came sooner than **min time** after the last call.
