# Webhook

Send a command to a smart home device, or to a web service like IFTTT: send a text, log a reading.

<img src="images/webhook-body.png" width="164" alt="The Webhook widget: trigger and next ports on the title bar, the send checkbox and the reply outlet on the right edge, input &lt;1&gt; at true, &lt;2&gt; and &lt;3&gt; at 0, and the status Waiting"> at 42, <2> and <3> at 0, and the status Waiting">

## Contents

- [How it works](#How-it-works)
- [Putting values in the address](#Putting-values-in-the-address)
- [Send on change](#Send-on-change)
- [The reply](#The-reply)
- [Settings in the more panel](#Settings-in-the-more-panel)
- [Example with IFTTT](#Example-with-IFTTT)
- [Example with a Shelly smart plug](#Example-with-a-Shelly-smart-plug)
- [Example with the weather from Open-Meteo](#Example-with-the-weather-from-Open-Meteo)
- [Trigger and next](#Trigger-and-next)
- [Troubleshooting](#Troubleshooting)

## How it works

Many web services and smart home devices can be set off by a **webhook**: a web address that does something when it's visited. Webhook visits that address for you, so anything in a patch - a button, a sensor, a face appearing - can make them act: control a smart home device, send you a text, post to a chat, add a row to a spreadsheet.

- Type the service's address into **template** in the more panel.
- Check the box on the widget's right edge. Nothing is sent while it's unchecked.
- Wire something into **trigger**, the ▸ port on the left of the title bar. When its value **rises past the threshold** (512 by default), Webhook calls the address once. It acts on the rise, not the level, so a value that stays high sends once, not over and over.
- The bottom row of the widget says what's happening:
  - **Waiting** - ready, or waiting for the inputs to settle.
  - **Sending** (in red) - calling the address. The title bar glows meanwhile.
  - **Sent** (in red) - the address was called. It stays for 3 seconds, then goes back to Waiting.
  - **Can't connect** - the call failed: no internet, or a mistyped address. The checkbox stays on, and the next trigger or change tries again, so a patch that checks something every few minutes carries on after the WiFi drops out. The reply outlet keeps its last value meanwhile.
  - **No field** - the address answered, but the reply has no **reply field** of that name. The reply outlet keeps its last value; the more panel's reply line shows what did come back.
  - **Old: 2 h** (in orange) - the last call brought nothing new (Can't connect, an error, or No field), so the reply outlet still has the value from that long ago. It counts up until a call brings a new value. The more panel's **from** line always says how old the reply is: "12 min ago".
  - **No URL** - the template is empty or doesn't start with `http`.
  - **Reconnect** - the checkbox is off: nothing is sent until it's checked.

**Sent** means the call went out and the address answered. The answer - the **reply** - shows in the more panel and goes out the **reply** outlet on the right (see [The reply](#The-reply)). If the address answers with an error, the status says **Error** and its number (404: no such address), next doesn't pulse, and the reply outlet keeps its last value (the reply line shows the error). To see whether a service did what you expected, its own activity log is often clearer (IFTTT and Zapier both have one).

## Putting values in the address

Webhook has three inputs in its body, `<1>`, `<2>` and `<3>`. Write `<1>`, `<2>` or `<3>` anywhere in the template, and each call puts that input's current value there:

`https://example.com/log?temperature=<1>&humidity=<2>`

With 23 on input 1 and 61 on input 2, Webhook calls:

`https://example.com/log?temperature=23&humidity=61`

The values can be text as well as numbers - wire in a Text, SpeechIn or LLM widget to send words. Spaces and other special characters are encoded for the address automatically. The more panel's **output** line shows the address as it will be sent.

## Send on change

With **send on change** checked in the more panel, Webhook calls the address whenever one of its inputs `<1>`, `<2>` or `<3>` changes - no trigger needed. It's for a device that should follow a value: a smart plug that's on while a Button is on, a light's brightness from a Knob.

- It waits until the inputs have stayed the same for the **settle** time (300 ms by default), then sends the address with the settled values. A Knob being turned sends once, when it stops, not at every step.
- It only sends when the address would be different from the last one sent.
- **min time** still applies: a change that comes sooner waits for its turn, and then goes out - the last values always arrive.
- Opening a patch doesn't send: the saved values count as already sent.
- Trigger still works as before, alongside it.

## The reply

Most addresses answer with something: a device's state, a service's "OK". Webhook shows the answer in the more panel's **reply** line and sends it out the **reply** outlet, so it can go to a Text, a Watch or an IfThen.

Many devices answer in JSON. A Shelly plug switched with `Switch.Set` answers `{"was_on":false}`, and `Switch.GetStatus` answers with its whole state: `{"id":0, "output":true, "apower":4.2, "voltage":234.0, ...}`. That's hard to use as it is, so **reply field** picks one value out of it:

- **Reply field empty** - the reply outlet sends the whole reply, as text.
- **Reply field set** - the reply outlet sends only that field's value. With `output`, it sends 1023 while the plug is on and 0 while it's off (true and false become 1023 and 0), ready for an IfThen or a DigitalOut. With `apower`, it sends the power in watts. For a field inside another, join the names with a dot: `aenergy.total`. If the reply has no such field, the outlet keeps its last value and the status says **No field**. A number picks from a list: `hourly.temperature_2m.0` is the first value in the `temperature_2m` list.

Either way, the more panel's **reply** line shows the whole reply, so you can see which fields there are to pick from.

To keep up with a device's state, call its status address regularly: a Pulse into trigger every few seconds, with the status address as the template.

The reply needs the NTK app; in a web browser Webhook can only send.

## Settings in the more panel

<img src="images/webhook-more.png" width="316" alt="The Webhook more panel: threshold 512, min time 1000, send on change checked with settle 300 ms, the template http://192.168.1.50/rpc/Switch.Set?id=0&amp;on=&lt;1&gt;, the output with on=true, an empty reply field, and the reply {&quot;was_on&quot;:false}">, and the output with value1=42">

- **threshold** - the value trigger must rise past to send (default `512`).
- **min time** - the shortest time between two calls, in milliseconds (default `1000`). A trigger that rises again sooner is ignored, so a flickering sensor can't flood the service. Many services limit how often they can be called.
- **send on change** - call the address whenever an input changes (see [Send on change](#Send-on-change)). On for a new Webhook; a patch saved before it existed has it off, so it still sends only on trigger.
- **settle** - with send on change, how long the inputs must stay the same before the address is called, in milliseconds (default `300`).
- **template** - the address to call, with `<1>`, `<2>`, `<3>` where the inputs' values go. A long address wraps over several lines.
- **output** - the address with the current values filled in. A long one wraps, and scrolls if it's longer still. Select it to copy it.
- **reply field** - which value the reply outlet sends: empty for the whole reply, or a field of a JSON reply, e.g. `output` or `aenergy.total` (see [The reply](#The-reply)).
- **reply** - the whole of the last reply, whatever the reply field picks out of it.
- **from** - how long ago the reply outlet's value arrived, e.g. "12 min ago". Saved with the patch, so after reopening it still tells the truth.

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

## Example with a Shelly smart plug

A Shelly Plug (Gen2 or Gen3) on your network switches on and off from an address. With its IP address, e.g. 192.168.1.50:

`http://192.168.1.50/rpc/Switch.Set?id=0&on=<1>`

1. Shelly wants `true` or `false`, not numbers. Wire a **Button** (or a sensor) into an **IfThen**, set the IfThen's true value to `true` and its false value to `false`, and wire the IfThen into `<1>`.
2. Check the box on the widget's right edge (**send on change**, in the more panel, is on already).
3. Press the Button: the plug follows it. Turn the Webhook's checkbox off to stop.

The plug's IP address is in the Shelly app, or your router's list of devices. A plug with no password set can be switched by anyone on your network.

Addresses for a Shelly plug, with 192.168.1.50 as its IP address:

| To | Address | Reply field |
|---|---|---|
| Switch on | `http://192.168.1.50/rpc/Switch.Set?id=0&on=true` | `was_on` |
| Switch off | `http://192.168.1.50/rpc/Switch.Set?id=0&on=false` | `was_on` |
| Switch on or off from `<1>` | `http://192.168.1.50/rpc/Switch.Set?id=0&on=<1>` | `was_on` |
| Switch the other way (use with trigger) | `http://192.168.1.50/rpc/Switch.Toggle?id=0` | `was_on` |
| Switch on for 10 seconds | `http://192.168.1.50/rpc/Switch.Set?id=0&on=true&toggle_after=10` | `was_on` |
| Get its state | `http://192.168.1.50/rpc/Switch.GetStatus?id=0` | `output` (on: 1023, off: 0), `apower` (watts), `voltage`, `current` (amps), `aenergy.total` (watt-hours) |

`was_on` is whether it was on before the call. For the plug's state, use Get its state with a Pulse into trigger every few seconds (see [The reply](#The-reply)). Shelly's own [Switch documentation](https://shelly-api-docs.shelly.cloud/gen2/ComponentsAndServices/Switch) lists every address and reply field.

The **Shelly Multicolor Bulb E27 Gen3** (called the RGBCCT Bulb Gen3 in Shelly's documentation) works the same way, with `RGBCCT` in place of `Switch`: `http://192.168.1.50/rpc/RGBCCT.Set?id=0&on=true&brightness=<1>` switches it on at a brightness from `<1>` (0 to 100), and `RGBCCT.GetStatus?id=0` gets its state. Its [device page](https://shelly-api-docs.shelly.cloud/gen2/Devices/Gen3/ShellyRGBCCTBulbG3) and the [RGBCCT documentation](https://shelly-api-docs.shelly.cloud/gen2/ComponentsAndServices/RGBCCT) list the rest, including color (`rgb`) and white temperature (`ct`).

## Example with the weather from Open-Meteo

[Open-Meteo](https://open-meteo.com/) gives the weather for any place, free and with no account or key, as JSON - so a patch can follow the temperature, the wind or the chance of rain. For Delft (latitude 52.01, longitude 4.36), in °C and km/h:

`https://api.open-meteo.com/v1/forecast?latitude=52.01&longitude=4.36&current=temperature_2m,relative_humidity_2m,wind_speed_10m,precipitation,weather_code&timezone=Europe%2FAmsterdam`

1. Put the address in **template**, and turn **send on change** off in the more panel (nothing in the address changes).
2. Wire a **Pulse**'s out1 into **trigger**, with nothing wired into the Pulse and its **time** set to 900000 (15 minutes): it then runs on its own, and each rise checks the weather. Open-Meteo's current weather changes about every 15 minutes, so checking more often only uses up calls.
3. Set **reply field** to the reading you want, and wire the **reply** outlet on: a Display, an IfThen, a Servo.

| Reading | Reply field |
|---|---|
| Temperature (°C) | `current.temperature_2m` |
| Humidity (%) | `current.relative_humidity_2m` |
| Wind (km/h) | `current.wind_speed_10m` |
| Rain now (mm) | `current.precipitation` |
| Weather code: 0 clear, 1-3 cloudy, 45-48 fog, 51-67 drizzle or rain, 71-77 snow, 80-82 showers, 95-99 thunderstorm | `current.weather_code` |

One Webhook sends one reading; for more, copy the Webhook and change its reply field (each makes its own call).

For a forecast, ask for hours instead: with `hourly=precipitation_probability&forecast_hours=6` in place of `current=...`, the reply field `hourly.precipitation_probability.1` is the chance of rain next hour (`.0` this hour, `.2` the hour after). For another place, change `latitude` and `longitude` - Open-Meteo's [geocoding](https://open-meteo.com/en/docs/geocoding-api) finds them from a name. For °F and mph, add `&temperature_unit=fahrenheit&wind_speed_unit=mph`.

If the WiFi drops out, Webhook says **Can't connect**, keeps the last reading, and tries again at the next pulse. Meanwhile its status says how old the reading is (**Old: 40 min**), so a stale temperature isn't mistaken for a current one. Open-Meteo is free for non-commercial use, with a daily limit on calls; its data is under CC BY 4.0, so say where it comes from ("Weather data by Open-Meteo.com") when you show it.

## Trigger and next

Webhook has the two ▸ ports on its title bar that let widgets be chained one after another ([Chaining Widgets - Trigger and Next](trigger-and-next.md)):

- **trigger** (left) sends the webhook.
- **next** (right) sends one pulse once the webhook has been sent - not when it couldn't connect. Wire it into the next step, e.g. a SpeechOut that says "message sent".

## Troubleshooting

- **Sent, but nothing happens at the service** - check the service's activity log. With IFTTT: the event name must match the applet's exactly, the trigger must be "Receive a web request", and the message must use the Value1 ingredient.
- **The value doesn't arrive** - check the **output** line in the more panel: is the value in the address? Then check the service is reading it (IFTTT: Value1 added as an ingredient).
- **Can't connect** - check the address and your internet connection. The box stays checked, so the next trigger or change tries again.
- **No field** - the reply line in the more panel shows the whole reply: check the reply field's spelling, and the dots between names.
- **It sends once, then not again** - the trigger has to drop below the threshold and rise again. A Button or a DigitalIn's **next** gives a clean pulse each time.
- **Some triggers are ignored** - they came sooner than **min time** after the last call.
