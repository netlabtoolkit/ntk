# Extract widget

**Status:** planned, not started. Phil's idea (2026-12-31): a text processing widget for replies like the weather JSON from Open-Meteo; rows that can be edited like Cases' (Phil, 2026-12-31). Decided (Phil, 2026-12-31): in 2.1, after Replace Express ([road-to-2.0.md](road-to-2.0.md#21)). The design below is suggested (Claude) unless it says decided.

Extract takes a piece of text apart: each of its rows picks one value out of the text that arrives (a field of a JSON reply, a number, a word, whether a word is there) and sends it out that row's own outlet.

## Contents

- [Why](#Why)
- [What already exists](#What-already-exists)
- [The widget](#The-widget)
- [Row rules](#Row-rules)
- [Rows suggested from the text](#Rows-suggested-from-the-text)
- [When a row finds nothing](#When-a-row-finds-nothing)
- [Shared code](#Shared-code)
- [On the board](#On-the-board)
- [Steps](#Steps)
- [Testing](#Testing)
- [Open questions](#Open-questions)

## Why

- **One call, several readings.** A Webhook's reply field picks one value, so temperature, humidity and wind take three Webhooks and three calls ([webhook.md](../docs/webhook.md), "Example with the weather from Open-Meteo"). With Extract, one Webhook sends the whole reply (reply field empty) and Extract splits it into one outlet per reading.
- **Not only weather.** JSON also arrives from CloudIn (most MQTT devices send it), from an LLM asked to answer in JSON, and in OSC strings. SpeechIn and LLM give sentences with a number or a word to pick out: "set it to 40 percent" -> 40.
- **No Code needed.** The only way to do this today is a Code widget, which needs JavaScript and opens paused in a shared patch ([patch-code-warning.md](patch-code-warning.md)). Extract builds the expertise into the widget ([design principles](../docs/design-principles.md)).

## What already exists

| Widget | Does with text | Extract's difference |
|---|---|---|
| Concat | joins pieces into one | takes one apart |
| Cases, IfThen | sorts text into outcomes, tests it | sends values, not on/off |
| Decide, LLM | interpret text with an AI | no AI: exact and instant |
| Webhook | reply field picks one JSON value | any number of values, from any source |
| Text | shows text | - |

Webhook keeps its reply field, for the simple one-value case. Both use the same path rules (below), so what's learned in one works in the other.

The name: **Extract** (suggested). "Text" is taken by the display widget; "Parse" is a programmer's word.

## The widget

Built like Cases ([cases.md](../docs/cases.md), `views/Cases/Cases.js`):

- **One input**, `in`: the text. A number arriving is taken as text too.
- **Rows**, 1 to 12 (Cases' limit), each with its own outlet beside it. The body grows with them.
- **Each row in the body:** a short label and the value it extracted, e.g. `temp 7.3`. The label is the last part of the path (`temperature_2m`), or one typed in the more panel.
- **More panel, per row:** the rule (a menu, below), what it looks for (path, word, position), the label, **−** to delete it, and the ⋮⋮ grip to move it. **+ add row** copies the last row.
- **Cables stay with their rows** when rows are added, moved or deleted: outlets are named by row id, not position, as in Cases.
- **Trying it with nothing wired in:** a box at the bottom of the body to type or paste text into; the rows show what they'd send.
- **trigger and next** ports ([trigger-and-next.md](../docs/trigger-and-next.md)): a trigger extracts again from the last text (sends all rows once more); next pulses once every row has been sent. Optional, as it does nothing that takes time: decide while building.
- **Category:** logic, beside Cases and Concat.

## Row rules

| Rule | Looks for | Sends | Example |
|---|---|---|---|
| **field** | a path in JSON: names joined by dots, a number for a list item | the value: a number as a number, true/false as 1023/0, text as text, an object as JSON text | `current.temperature_2m` -> 7.3; `hourly.precipitation_probability.1` -> 40 |
| **number** | the nth number in the text (1 by default) | the number | "set it to 40 percent" -> 40; "7.3 °C" -> 7.3 |
| **word** | the nth word, or the word after a given word | the word | after `to` in "turn it to red" -> red |
| **contains** | a word or phrase (case ignored) | 1023 if it's there, 0 if not | `rain` in "light rain" -> 1023 |
| **pattern** (more panel only, for experts) | a regular expression | the first group, or the whole match | `(\d+)%` -> 40 |

- **field** reads the text as JSON once per arrival; a row is cheap.
- **number** understands `-3`, `7.3` and `1e3`. Whether `7,3` counts as 7.3 is open (question 5). Thousands separators aren't read as part of a number.
- No lookup tables (61 -> "light rain"): that's Cases' job. Extract takes apart, Cases gives meaning.

## Rows suggested from the text

When text arrives (or is pasted into the try box), the more panel lists what it found, each with its value:

```
current.temperature_2m        7.3
current.relative_humidity_2m  81
current.wind_speed_10m        14.2
current.weather_code          61
```

**Clicking one adds a row for it**, with the field rule, its path and a label. Nobody has to type a path or know how JSON is laid out. Lists show their first item (`hourly.time.0`) with a note that `.1`, `.2`... are the next ones. For text that isn't JSON, the list shows the numbers found in it ("number 1: 40").

This is the widget's main idea, more than the rules: like Webhook's reply line, it shows the user what there is to pick from.

## When a row finds nothing

A row whose field is missing, whose number isn't there or whose pattern doesn't match **keeps its last value and is shown stale**: its body row in orange, and under it in the more panel why ("no field current.temp in the last text"). Text that isn't JSON at all marks every field row stale.

The same rule as Webhook's reply outlet since 2026-12-31 (keeps its last value; "Old: 12 min" in orange), so students learn it once. Whether that's NTK's rule everywhere is an open question.

A row that has never found anything sends nothing (not 0).

## Shared code

- **`utils/JsonPath.js`** - the path rules (dots, list numbers, true/false as 1023/0), used by Extract's field rows and Webhook's reply field (`showReply` moves onto it). The standalone interpreter needs the same rules in Python.
- **`utils/WidgetRows.js`** (suggested) - the row machinery taken out of Cases: rows with ids, outlets from rows (`applyPortLayout`), add / move / delete with their cables (`setRows`), the growing body. Cases and Extract both use it, and any later row widget. The alternative is copying Cases' code into Extract: quicker, Cases untouched, but two copies of the cable-follows-row logic drift apart. Moving it means retesting Cases (see [Testing](#Testing)).

## On the board

Suggested: Extract runs in standalone patches. CloudIn runs on the board, and MQTT messages are often JSON; OSCIn strings too. CircuitPython has `json` and `re` (a smaller `re`: the pattern rule may support less there - say so in the help page, or leave pattern out on the board).

- `'Extract'` in `StandaloneCompatibility.js` and the interpreter's `PORTABLE_TYPE_IDS`, a bespoke eval, its outlets from the saved rows (like GroveIn's `outs`).
- The path rules ported to Python, tested against the same cases as `JsonPath.js` (a shared test file, like `test/scene-cases.json`).
- Memory: JSON from a weather reply is a few hundred bytes; cap the text taken (e.g. 4 KB) and say so.

## Steps

1. `utils/JsonPath.js`, with tests (`test/jsonpath-test.js`, in `npm test`); Webhook's reply field moved onto it, behaviour unchanged.
2. `utils/WidgetRows.js` from Cases; Cases moved onto it; Cases retested.
3. Extract in NTK: rows, the four basic rules, the try box, the stale rule ([create-a-widget.md](../docs/create-a-widget.md): WidgetMap's three entries, category and header class, help link, a `docs/extract.md` page).
4. Rows suggested from the text.
5. The pattern rule.
6. On the board: the interpreter, `PORTABLE_TYPE_IDS`, the Python path rules and their shared tests.
7. Examples: Open-Meteo weather (Webhook -> Extract -> Display / Cases), an LLM asked for JSON, SpeechIn "set it to 40" -> Servo. A patch in `test/patches` if the test plan wants it by then.

## Testing

- `JsonPath` tests: nested fields, list items, missing fields, true/false, numbers in strings, text that isn't JSON, very long text.
- **Cases after step 2:** add, move and delete rows with cables on them; a saved patch with Cases opens the same (`test/patches/check.js`; add a Cases patch first); its standalone behaviour unchanged.
- Extract: each rule; cables stay with rows through add / move / delete and a save and reopen; a stale row and its reason; the field list from real Open-Meteo, CloudIn and LLM replies; the try box with nothing wired in.
- On the board: the weather patch standalone with CloudIn instead of Webhook (Webhook isn't on the board yet - [standalone-patch-export.md](standalone-patch-export.md#Webhook-in-standalone-patches-after-the-2026-12-11-workshop)).

## Open questions

1. **Rows:** 12 like Cases? A weather reply has about 5 useful fields, an MQTT device may have 20.
2. **Labels:** the last part of the path by default, or always typed?
3. **The field list:** from the last text received, text pasted in the more panel, or both (suggested: both - pasting lets a patch be set up before anything's wired in)?
4. **A field holding "7.3 °C":** should a field row quietly take the number out, or send the text as it is, with the number rule for that? Quietly is friendlier; it hides where the number came from.
5. **Decimal commas** (`7,3`) in the number rule: a Dutch or German speaker's LLM or SpeechIn may say them.
6. **Stale everywhere:** is "keep the last value and show it's old" NTK's rule for every widget that reads outside data (Webhook, Extract, CloudIn, OSCIn, LLM)? If so, write it into [design-principles.md](../docs/design-principles.md).
7. ~~**Version.**~~ 2.1, after Replace Express (Phil, 2026-12-31).
