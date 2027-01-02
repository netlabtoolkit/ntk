# Standalone patch export

**Status:** in progress on the `standalone-patch-export` branch.
Compatibility checker + Export Standalone UI action shipped and
user-verified. The on-device interpreter is built and hardware-verified
for AnalogIn/AnalogOut/DigitalIn/DigitalOut/Servo plus all 12 logic/
generator widgets, and is now wired into `code.py`'s main loop
(load-at-boot + explicit handoff), hardware-verified in both directions.
GroveIn is still unimplemented. Build-order step 5, but a scoped v1
is leading instead — see [Sequencing: can this go
first?](#sequencing-can-this-go-first) below.

Today, **all** patch logic runs on the host (NTK's own JS). The
CircuitPython firmware is a dumb Firmata relay with zero knowledge of the
actual patch graph, so closing NTK or disconnecting the device from the
host kills the patch entirely.

The goal: build a patch (e.g. AnalogIn → IfThen → Servo — real logic
widgets, not just I/O passthrough) and have it keep running autonomously
on the device once deployed, no host required.

## Grounding facts (verified against the codebase)

- A saved `.ntk` patch is already a clean, complete, serializable
  dataflow graph: `{widgets: [...], mappings: [...]}`. Each widget entry
  carries its `typeID` (`PatchLoader.js` reads `widgets[i].typeID` to
  know which view class to instantiate) plus its full configured model
  state. Each mapping is `{viewWID, modelWID, map: {sourceField,
  destinationField}}` — either widget-to-widget, or widget-to-hardware-pin
  (`modelWID` is a `deviceType:server:port` string like
  `network:192.168.4.1:3030`). This is already suitable as an
  interpreter's input with no reverse-engineering needed.
- Which widgets are theoretically portable to a microcontroller —
  **corrected 2026-09-17** while writing the compatibility checker
  (`app/scripts/utils/StandaloneCompatibility.js`), by checking every
  widget's actual `categories:` field in the codebase against this list
  rather than trusting the original scoping pass. Two corrections and
  two additions (widgets that didn't exist yet when this was first
  scoped):
  - **Portable** (pure math / timers, no browser API): AnalogIn / Out,
    DigitalIn / Out, Servo, GroveIn, IfThen, Boolean, Gate, Mix,
    Splitter, Process, Count, **Concat**, Pulse, Sequence, Tween, Data.
    **Concat was missing from the original list** — it's pure
    string-join logic (`categories: ['logic']`), no browser API.
  - **Looks portable by category but isn't — excluded deliberately:
    Code.** Tagged `categories: ['logic']`, same as IfThen/Mix/etc., but
    it's arbitrary user-authored JavaScript (a CodeMirror editor, `eval`
    against inputs) — no CircuitPython interpreter can run that. This is
    exactly the kind of error a naive category-based classification
    would make, which is why the compatibility checker hardcodes the
    portable `typeID` list explicitly instead of deriving it from
    `categories:`.
  - **Deferred, not in v1 scope: Gesture.** Its DTW matching is pure
    arithmetic once its input comes from a real wired pin instead of the
    in-widget dial, so it's theoretically portable — but DTW is an
    O(n×m) computation run every loop tick, and CircuitPython on the
    XIAO ESP32-C6 is itself an interpreted language running on a single
    RISC-V core, so per-tick cost is a real open question. Decided
    (2026-09-17) to leave it out of v1 and revisit later rather than
    spend a spike on it now. (Update: a real-hardware spike since then
    resolved the *non-Gesture* set's performance risk — see
    [Sequencing](#sequencing-can-this-go-first) below — but Gesture
    itself is still deferred out of scope, not re-evaluated.)
  - **Never portable:** FaceTrack / PoseRecog (camera + MediaPipe WASM),
    SpeechIn / SpeechOut (browser Speech API),
    Audio / Video / Image / HTML / Text / Button / Keyboard / Knob
    (desktop-UI widgets — meaningless without the host's screen), and
    **ObjectRecog** (camera + local ML embedder, same as FaceTrack/
    PoseRecog — didn't exist when this was first scoped). **Blank** is
    a visual-only no-op (canvas spacer) — not meaningfully portable or
    unportable, just irrelevant on-device.
  - **Gray area, deferred:** Webhook — technically possible over the
    board's own WiFi (HTTPS) but real extra firmware work; not in v1
    scope. **LLM** (didn't exist when this was first scoped) belongs in
    this same bucket, not "never portable" — its Anthropic/Ollama API
    call is a network request the board's own WiFi could technically
    carry, same category of future work as Webhook, just deferred.
    **OSCIn/OSCOut** were promoted out of this bucket and built
    2026-09-23 (see the section below). **CloudIn/CloudOut** were
    promoted out of this bucket and scoped (not yet built) 2026-09-23 —
    see [plans/cloud-widgets.md](cloud-widgets.md).
  - Any export / deploy step needs a compatibility check that clearly
    rejects a patch using an unsupported widget, not a silent failure -
    **built 2026-09-17**, see [Compatibility checker](#compatibility-checker-built-2026-09-17) below.

## Compatibility checker (built 2026-09-17)

`app/scripts/utils/StandaloneCompatibility.js` — a plain AMD module (same
convention as `SignalChainFunctions.js`), no UI wiring yet. Exports
`PORTABLE_TYPE_IDS` (the hardcoded list above, not derived from
`categories:`) and `checkPatch(patch)`, which takes the same
`{widgets, mappings}` shape `Patcher#exportPatch`/`PatchLoader#loadJSON`
already use and returns `{compatible: boolean, unsupportedWidgets:
[{wid, typeID, title}]}` — naming exactly which widgets are the problem,
not just pass/fail.

Verified against representative patches (all-portable, empty, and a
mixed patch with FaceTrack/SpeechOut/Code/Gesture mixed into an
otherwise-portable set) under a minimal Node/AMD shim — all passing.

**Wired to a real UI action (2026-09-17):** a new "Export Standalone"
button in the Settings drawer (`downloadStandalonePatch` in
`ToolBar_tmpl.js`/`ToolBar.js`) triggers `Patcher#exportStandalonePatch`,
which runs `checkPatch()` and either downloads `standalone_patch.json`
(compatible) or shows an `alert()` naming the unsupported widgets
(incompatible) — reusing `exportPatch`'s existing Blob-download code via
a shared `downloadPatchAsFile()` helper. User-tested in the real running
app on both paths: a 3-widget compatible patch downloaded
`standalone_patch.json` correctly, and adding a FaceTrack widget
produced the expected alert instead of a download.

## Recommended architecture: on-device generic interpreter (not codegen)

Two approaches were considered:

- **A. Generate CircuitPython source** ("compile the patch" into a
  literal `code.py`) — native speed, human-readable output, but real
  codegen engineering (one template per portable widget type) and every
  patch edit means regenerating + re-flashing.
- **B. Ship ONE generic on-device interpreter + a JSON patch file**
  (**recommended**) — firmware carries a single fixed runtime (effectively
  a CircuitPython port of `SignalChainFunctions.js` + each portable
  widget's own state machine) that reads a patch description — close to
  the same file format NTK already saves — and evaluates it every loop
  tick. "Export" becomes "put this file on the device" instead of
  "regenerate and reflash." One implementation to maintain instead of a
  growing family of codegen templates; naturally incremental. Simpler
  than it sounds: the interpreter runs on the same board that would
  otherwise be "the hardware," so it skips the Firmata wire-protocol
  layer entirely for local pins.

The portable-widget scope must include **logic widgets** (IfThen, Mix,
etc.) from day one — the interpreter needs real branching / threshold /
timing state machines, not just scale / invert math. AnalogIn → Servo was
only ever a simplest-case illustration. Gesture is deferred out of this
scope for now (see above) — it's the one portable widget with a real
open performance question, and revisiting it later avoids blocking v1 on
an unresolved spike.

## The interpreter (built 2026-09-17)

`firmware/xiao-esp32-circuitpython-firmata/standalone_interpreter.py`
on the `standalone-patch-export` branch. `StandaloneInterpreter.load()`
takes the same `{widgets, mappings}` JSON `standalone_patch.json`
contains, rejects any widget outside `PORTABLE_TYPE_IDS` (mirrors
`StandaloneCompatibility.js`'s list by hand — both now list the same 18
types, including GroveIn, see below), builds a topologically-sorted
evaluation order
from the mapping graph (Kahn's algorithm; a cycle degrades to arbitrary
order with a printed warning rather than crashing), and `tick()`
re-evaluates every widget each pass.

**Reuses `firmata_server.py`'s pin layer directly** (`FirmataServer`'s
own `_apply_pin_mode`/`_handle_analog_write`/`_handle_report_analog`/
`release_all_pins`) rather than reimplementing pin claiming, PWM
duty-cycle math, or servo pulse-width math a second time — that layer is
already hardware-verified (recent commits fixed Servo order-dependence
and firmware backpressure). The interpreter owns its own `FirmataServer`
instance, separate from the one a live TCP connection constructs;
`claim_hardware()`/`release_hardware()` claim/release its pins, so a real
client connecting later doesn't hit "pin in use" errors — this is the
seam `code.py`'s explicit-handoff wiring (not done yet) will call into.

**Implemented and unit/hardware-tested:** all 12 logic/generator widgets
(IfThen, Boolean, Gate, Mix, Splitter, Process, Count, Concat, Pulse,
Sequence, Tween, Data) plus AnalogIn/AnalogOut/DigitalIn/DigitalOut/Servo.
31 pure-logic unit tests pass under plain CPython3 (no CircuitPython
needed for these — the eval functions are plain dict-in/dict-out
functions). The full AnalogIn→IfThen→Servo pipeline was also run on the
real XIAO ESP32-C6 board over the serial REPL (no CIRCUITPY USB mass
storage exposed on this build, so the file was written directly via
`open(path,'w')` over the REPL instead) and produced the correct pulse
width end to end.

**Two real bugs found only by testing, not by reading the code:**
- `_num()`'s NaN-on-parse-failure default was backwards (returned 0.0,
  not NaN) — broke every `isNaN()`-guarded widget (Boolean/Mix/Count's
  unconnected `'-'` inlets), caught by the unit tests.
- **Servo never actually converted degrees to a pulse width.** The
  widget's own output is 0–180 degrees; `_handle_analog_write`'s SERVO
  branch expects a microsecond pulse directly (johnny-five's `five.Servo`
  does that conversion host-side on a live connection, confirmed against
  `node_modules/johnny-five/lib/servo.js`: `range:[0,180]`, default
  `pwmRange:[600,2400]`, `Fn.map(degrees,0,180,600,2400)`). Passing raw
  degrees straight into `_handle_analog_write` just clamped every write
  to the 544µs floor — the servo would never have moved across its real
  range. This is exactly the historical bug
  `_handle_analog_write`'s own comment warns about, reintroduced by
  omission and only surfaced by watching the real `duty_cycle` on
  hardware, not by reading the code again. Fixed by converting
  degrees→microseconds (`int(degrees*1800/180+600)`) before the hardware
  write.

**Also found while testing, a test-harness gotcha worth remembering for
future device sessions, not an interpreter bug:** CircuitPython's REPL
session keeps `sys.modules` across a Ctrl-C interrupt — re-pasting
edited code without a soft-reboot (or an explicit
`sys.modules.pop(name, None)`) silently re-runs the STALE cached module.
Repeated import churn without a soft-reboot between test runs also hit a
real `MemoryError` (heap fragmentation) — a clean Ctrl-D soft-reboot
before each fresh test run avoided both.

**A third gotcha, more serious - heavy REPL/interrupt testing can trip
the board's own watchdog reset-loop guard (2026-09-18).** After a long
device-testing session (this one), AnalogIn/DigitalOut widgets stopped
receiving any data at all when pointed at the board from a real NTK
build - looked exactly like an app or firmware regression. It wasn't
either. `_reset_loop_guard()` (existing code, predates this branch -
see `code.py`'s own layer-3 boot check) tracks consecutive watchdog
resets in `microcontroller.nvm[0]`; once it hits `_MAX_WDT_RESETS`, it
deliberately refuses to start Firmata at all and drops straight to the
REPL instead ("Firmata NOT started so you can get in and fix it") - a
safety net against an infinite reset loop, working exactly as designed.
The nvm counter is **not** cleared by a soft-reboot (Ctrl-D) - soft
reload doesn't touch `microcontroller.cpu.reset_reason`, so it still
reads as WATCHDOG and the counter keeps climbing on every soft-reboot
after that point, never recovering on its own. Diagnosed by directly
probing the Firmata TCP port with a raw, hand-built `REPORT_ANALOG`
message (bypassing NTK and johnny-five entirely) and getting zero bytes
back - clean, protocol-level evidence pointing at the device, not the
app. Fixed with `microcontroller.nvm[0] = 0` over the REPL followed by
a REAL hardware reset (`microcontroller.reset()`, not Ctrl-D) - confirmed
both the pre-existing (unmodified) firmware AND this branch's own
`code.py`/`standalone_interpreter.py` stream real Firmata reports
correctly once the guard is cleared, and process a DigitalOut write
cleanly too. **Take-away for future sessions:** after a lot of Ctrl-C/
soft-reboot churn against real hardware, a plain power-cycle is not
guaranteed to un-stick this guard if it already tripped - check for the
"Firmata NOT started" message specifically, and clear
`microcontroller.nvm[0]` plus a real hardware reset if seen, rather than
assuming a power-cycle alone fixed it.

**`code.py` wiring — done and hardware-verified (2026-09-17).** At boot,
`code.py` checks for `standalone_patch.json` (auto-detect, no
`settings.toml` flag — see the "Decided" note above); if present and
compatible, constructs a `StandaloneInterpreter` and holds it in a
module-level `_standalone`. `run_server()`'s accept-wait loop drops
`server_socket.settimeout()` from 1s to 0.02s whenever `_standalone` is
loaded (otherwise unchanged) and calls `_standalone.tick()` every pass.
Explicit handoff: `_standalone.release_hardware()` runs the instant
`accept()` succeeds (before the per-connection `FirmataServer` claims
the same pins), and `_standalone.claim_hardware()` runs again in the
existing `finally:` block once a client disconnects. Verified on the
real board: boots and idles fine with no patch file (regression check,
identical to pre-change behavior); boots into standalone mode and ticks
without hanging when a patch file is present; and opening/closing a raw
TCP connection from another machine on the network correctly triggered
"paused (client connected)" → normal Firmata connection → disconnect →
"resumed (client disconnected)", in that order, both directions.

**GroveIn — implemented and hardware-verified (2026-09-17), no
longer deferred.** Subscribing calls a `pins.py` `GROVE_SENSOR_CATALOG`
entry's own `read`/`make_read` function directly — same
skip-the-wire-protocol reasoning as every other hardware widget, just
for the OTHER hardware abstraction firmata_server.py has (Grove's sysex
extension) instead of `_Pin`. `StandaloneInterpreter` now takes
`grove_sensor_catalog` as a second constructor argument (`code.py` passes
`GROVE_SENSOR_CATALOG`, same object `FirmataServer` already uses).
Multiple readings (e.g. an accelerometer's x/y/z) get independent
smoother/easing state each, matching `GroveIn.js`'s own
per-axis `axisStates` — sourced from the widget's own saved `outs` field
(a real model attribute GroveIn.js sets), not a hardcoded table, so
it works for whichever sensor is selected without the interpreter
needing its own copy of `sensorCatalog.js`. 5 unit tests pass (an
accelerometer-style 3-reading sensor and a `needs_pin` single-reading
sensor, both against a fake catalog, including subscribe/cleanup
lifecycle) under plain CPython3, plus real-hardware verification: this
test board has no physical Grove sensor attached (`Grove sensors found:
none` at boot, unchanged), so what got verified there specifically is
graceful degradation — a patch with a GroveIn widget loads and runs
fine, prints one clear "sensor N not available on this board" message
during `claim_hardware()` (not a crash, not repeated spam), and the rest
of a mixed patch (AnalogIn→Servo alongside it) keeps working, including
through a full connect/disconnect handoff cycle. Not yet verified
against a real physically-attached sensor - that needs a Grove module
actually wired to this board (nothing currently is).

**Not done yet:** nothing widget-scope-related — the full portable set
from the "Grounding facts" section (17 non-Gesture types, GroveIn
included) is implemented. Remaining gaps are all sequencing/
observability, not missing widgets (see "Feedback / monitoring" above
for the monitoring ones):
- Simplifications worth knowing about, not necessarily worth fixing:
  IfThen's `setTimeout`-based hysteresis is tick-polled instead; Tween's
  easing curves are a faithful port of
  `~/Documents/GitHub/VarSpeedPython/varspeed/easing_functions.py`
  (Velocity.js's own bezier approximations of the same curves, so a
  small inherent difference either way); Sequence's per-segment tweening
  is linear instead of replicating Velocity's default "swing" easing
  (never user-configurable for that widget, unlike Tween).

## Feedback / monitoring

Three options were discussed:

1. **Physical display** — the firmware previously supported a Grove LCD
   (`grove_lcd.py`, used for the station-mode IP; removed 2026-09-19,
   Phil's unit was too old to work), and the user's actual hardware for
   this project is a different OLED display anyway — a physical-display
   option here would target the OLED, with new device-side driver code
   written from scratch. Self-contained, no WiFi dependency once
   flashed, but limited display real estate and needs that specific
   hardware attached.
2. **A standalone WiFi status / logging HTTP endpoint** (e.g.
   `GET /status`) — useful but real new firmware surface; nothing in this
   firmware implements an HTTP server today (only the raw Firmata TCP
   socket), so it means pulling in `adafruit_httpserver` and building a
   status page from scratch. Most net-new work for the least reuse.
3. **Recommended: let NTK itself reconnect as a read-only monitor** — the
   device keeps reporting its live computed values over essentially the
   same reporting mechanism it uses today (Firmata analog / digital
   reporting, the Grove sysex reply), just without waiting for the host
   to tell it what to output — it's computing its own outputs via the
   interpreter but still broadcasting them. Point desktop NTK at the
   device's IP and you'd see the same patch in the same widget UI, just
   watching rather than driving. Almost no new protocol work (reuses the
   existing reporting mechanism *and* the entire existing widget-rendering
   UI as the dashboard). Blurs "standalone" and "host-driven" into one
   continuum rather than two hard-separated modes.

**Decided (2026-09-17): option 3 only for v1.** Reconnect-as-monitor is
the sole feedback mechanism; the physical-display glance (option 1) is
not being added — it needs specific hardware attached and isn't
required. Option 2 deferred indefinitely.

**Corrected understanding of option 3, found while wiring `code.py`'s
explicit handoff (2026-09-17) — this is more limited than "watch while
it keeps running":**

- **Reconnecting always fully hands control back to NTK, it never
  "watches" a still-running interpreter.** Explicit handoff (the design
  we picked specifically to avoid two things writing the same pin at
  once) means the interpreter releases its pins and stops ticking the
  instant a client connects — before the fresh per-connection
  `FirmataServer` claims those same pins. So "reconnect as monitor"
  really means "reconnect, which stops standalone execution and resumes
  host-driven operation," not passive observation of the device doing
  its own thing.
- **Only hardware *input* widgets (AnalogIn/DigitalIn/GroveIn) are a
  genuine live readback.** Firmata's reporting protocol only reports
  input pins to a connected host - there's no mechanism for a device to
  report an *output* pin's value back. Every other widget you'd see on
  reconnect (IfThen, Servo, any logic/generator widget) is independently
  **recomputed by NTK's own JS locally** from whatever input just
  arrived - not read off the wire. It usually agrees with what the
  device was doing, since both sides run the same deterministic logic
  from the same live input, but it's a coincidence of parallel
  computation, not a real observation - and once NTK reconnects, it's
  NTK's own recompute that's now actually driving the hardware anyway
  (see the previous point), so at that point it genuinely is accurate,
  just not for the reason it might look like.
- **A true "watch without taking over" mode is a real NTK-side feature,
  not a firmware tweak.** NTK has no read-only / don't-drive-outputs
  mode today - any Servo/AnalogOut/DigitalOut widget it has loaded
  actively writes its computed value the moment it connects. Building
  genuine passive monitoring (watch the interpreter keep running,
  without ever taking over) would mean teaching NTK itself to suppress
  that write behavior in some new mode, on top of a device-side protocol
  addition to report output-pin values back (a Firmata sysex extension,
  similar to how GroveIn readings already work) - real new work on
  both sides, with a real footgun if the suppression isn't airtight
  (even one stray write at connect time reintroduces the exact
  dual-driving conflict explicit handoff exists to prevent).
  **Decided: not pursuing this for now** - the current behavior (any
  connection = full handoff, never two things driving the same pin) is
  being kept as the safe default rather than adding this complexity.
  Standalone execution itself is completely unaffected by this decision
  either way - it's a pure feedback/observability question, not a
  capability gate.
- **NTK does not pick up the patch from a connected device.** Connecting
  to a device's IP only opens a live Firmata I/O channel (pin values in
  and out) - there's no mechanism for NTK to fetch or reconstruct a
  patch definition from what's running on the device.
  `standalone_patch.json` lives only on the device's filesystem for the
  interpreter's own use; nothing exposes it back over the wire. For
  "reconnect and see the whole patch" to show anything meaningful at
  all, the *same* `.ntk` file has to be separately imported into NTK
  first - and if that local copy and the device's actual
  `standalone_patch.json` ever drift apart (a newer patch exported to
  the device but not re-imported into NTK), what you'd see on reconnect
  is whatever NTK has loaded, not necessarily what the device is
  actually running. Not addressed - flagged here, not yet a task.

## Webhook in standalone patches

**Status:** planned for 2.0.0-alpha.7 (Phil, 2027-01-01), not started; the spike's program is written. Phil first asked for it 2026-12-09. The steps and suggestions below are Claude's unless marked.

Webhook isn't in `StandaloneCompatibility.js`'s list or the interpreter's, so a pushed patch with one reports it as unsupported. Running it on the board lets a standalone device switch a smart plug, or send a text through IFTTT (e.g. "the plant needs water"), with no computer.

- **What it does on the board:** the same as in NTK ([docs/webhook.md](../docs/webhook.md)), as a GET request with `<1>` `<2>` `<3>` in `urlTemplate` filled from the inputs (URL-encoded):
  - **trigger** rising past `threshold` sends, at most once per `minPeriod`.
  - **send on change** (added since the first plan): sends once the inputs have been still for `settleTime`, if the address differs from the last one called. The last values always go out, and starting the patch doesn't send, as opening one in NTK doesn't. A saved patch without the setting has it off.
  - **next** (`done`) pulses after a successful send; an HTTP error (400 and up) doesn't pulse it.
  - **Network error:** stay on and try again at the next trigger or change, as NTK does from the `claude/webhook-polling` branch on ([tests](monday-2027-01-04.md#Webhook-polling-and-the-replys-age)). Show it on the OLED status line. Merge that branch first, so the board copies the final behaviour.
- **The reply outlet** (added since the first plan): first version ignores the reply. Push should then say so when something is wired to `reply`, not leave it silently empty. Reading it, with the reply field, can follow with `utils/JsonPath.js`'s rules in Python ([extract-widget.md](extract-widget.md)).
- **`http://` first, then `https://`.** A device on the same network (a Shelly plug) uses plain HTTP: no TLS session, no certificates. IFTTT and Zapier are HTTPS. Two steps, so the first can ship if the second doesn't fit a board.
- **How** (Phil, 2027-01-01: a small pause from IFTTT is okay):
  - **`http://` in steps.** A small client of our own, stepped once per `tick()`: start the connect, send, read, finish - so a lamp or plug hardly stalls the patch, even an unplugged one. `async` alone doesn't do it: CircuitPython has no second thread, and `adafruit_requests` waits until the call is done. From CircuitPython 11.0.1's source, not yet seen on a board: a connect with no timeout raises at once (ETIMEDOUT on the ESP32 boards, EINPROGRESS on the Pico) and carries on in the background. `withrottle.py` already sends and reads without waiting. `SteppedGet` in `firmware/test/webhook-test/code.py` is a first version.
  - **`https://` with `adafruit_requests`** and `ssl`, loaded only when a patch has an `https://` address (as CloudOut does for TLS). It pauses the patch: looking up the name and setting up the encryption can't be split. `adafruit_connection_manager` is already in `firmware/common/lib`; `adafruit_requests` has to be added there and to the packager's file lists, which Set Up Board copies.
  - **After a failed `https://` call,** wait about 30 s before trying again, or every trigger stalls the patch for the whole timeout while the internet is down.
  - **Push warns** about an `https://` Webhook with send on change on: a changing sensor would pause the patch, and send a text, every `minPeriod`.
  - **Say so on the OLED** ("Sending") just before an `https://` call. Suggested, to decide.
  - **A new value while a call is going out:** finish the call, then send only the latest, as send on change does in NTK.
- **Risks to test first:**
  - Memory: an HTTPS request needs a TLS session (tens of KB). Check free memory on the C6 and Pico 2 W, not just the S3, and with Display, NeoPixel and CloudOut in the same patch.
  - Blocking: how long `https://` pauses the patch, and whether `http://` in steps really doesn't. A pause has to stay inside the S3 and C6 watchdog.
  - Certificates: CircuitPython's bundled root certificates must cover maker.ifttt.com.

**Steps**

1. **Spike** (written, to run: [Monday's tests](monday-2027-01-04.md#Webhook-on-the-board-the-test-program)): a small code.py on the S3, C6 and Pico 2 W that calls a Shelly plug and a Shelly bulb (`http://`), IFTTT (`https://`) and an address that doesn't answer, measuring time and free memory. Before touching the interpreter. Phil has the plug and the Multicolor Bulb, both Gen3 (2027-01-01). The bulb is the harder test: a changing sensor can send it a new color every second (`minPeriod`), which shows whether calls make the board stutter. Its color address, from Shelly's support page, not yet tried: `http://<ip>/rgbcct/0?turn=on&red=<1>&green=<2>&blue=<3>&brightness=100`, colors 0-255.
2. **`http://` in the interpreter:** `'Webhook'` in `StandaloneCompatibility.js` and `PORTABLE_TYPE_IDS`, its eval function, `('done', 'done')` in its output list.
3. **`https://`**, on the boards where the spike says it fits; on the others, Push says why not.
4. A standalone section in docs/webhook.md: what works on which board, and that the address, with any key in it, is stored on the board.

**Done when** a board on a USB charger, with no computer, switches a Shelly plug from a Grove sensor through IfThen, and keeps reading its sensor with the plug unplugged.

## Live push-to-device deploy (idea, not fully designed)

Rather than manually copying a patch file onto the device via Thonny /
USB, **NTK could push the current patch to the device over the same WiFi
connection already used for live Firmata control** — either automatically
on every change or via an explicit "Deploy" / "Sync to Device" action
(lean toward explicit, given how disruptive an unexpected mid-edit
redeploy could be to a running device). The device saves the received
patch JSON to its own filesystem (e.g. `standalone_patch.json`) for the
interpreter to pick up.

The same open connection carries patch-pushes one direction and live
status reports the other — the WiFi link becomes a combined
deploy + monitor channel.

**Decided (2026-09-17):**

- **Explicit handoff.** The interpreter stays idle while NTK is
  connected and driving; it only takes over outputs once the Firmata
  connection drops. Avoids double-execution / conflicting output writes.
  Needs clean "host present vs. absent" detection (a Firmata disconnect
  event).
- **Explicit "Deploy" action**, not push-on-every-change — safer than an
  unexpected mid-edit redeploy disrupting a running device.
- **Auto-detect from patch-file presence**, not a separate
  `settings.toml` flag or a fold-in to the existing SoftAP/station mode
  enum. If a valid `standalone_patch.json` exists on the device
  filesystem, it's ready to run standalone — no new settings surface
  needed. Independent of whichever WiFi mode (SoftAP/station) is active.

See the CircuitPython firmware (`firmware/xiao-esp32-circuitpython-firmata/`,
`pins.py` / `firmata_server.py`) for the architecture this extends, and
[device-discovery.md](device-discovery.md) for the SoftAP-mode precedent.

## Sequencing: can this go first?

The [README build order](README.md#proposed-build-order) puts this at
step 5, after the loopback-server removal and wiring rebuild (steps 1–2). (2026-12-30: both done by the socket.io removal; no separate rebuild.)
**A scoped v1 could lead instead** — its core has no dependency on those
steps. What's independent:

- **The on-device interpreter.** `SignalChainFunctions.js` (in
  `app/scripts/utils/`) and each widget's logic (`app/scripts/views/*/`)
  are renderer-side and stable — untouched by socket.io removal. The
  interpreter itself is a separate CircuitPython artifact running on the
  device.
- **The compatibility checker** (see [Grounding facts](#grounding-facts-verified-against-the-codebase))
  — pure renderer JS walking the patch graph via `Patcher.js`.
- **The `.ntk` patch format** as the interpreter's input — already a
  clean serialized graph, no format change needed.
- **Reconnect-as-monitor feedback** (option 3 above) — reuses the
  *existing* Firmata analog/digital reporting mechanism and the existing
  widget UI as a read-only dashboard. `NetworkModel.js` pointed at a
  device IP already works today; that's how live WiFi Firmata control
  works now.

**The one real entanglement is the native-protocol fold-in** (next
section). That rewrite lands in `server/modules/nlHardware/NetworkModel.js`
(and possibly `StandardFirmataModel.js`) — main-process code, exactly
what build-order step 2 relocates across the new Electron IPC boundary.
Build the native protocol's host endpoint before steps 1–2 and step 2
has to carry it over later — rework in the one place the plan says to
touch last. It also pulls against the recommended monitoring approach:
option 3 is attractive *because* it reuses Firmata's reporting; a native
protocol replaces that mechanism, so monitoring would be rebuilt on the
new protocol instead. And whether the host ends up with one hardware
model or two depends on build-order step 6 (possibly dropping serial
Arduino), which isn't a firm decision.

**Secondary risks of going first:**

- **Interpreter performance — RESOLVED (2026-09-17), no longer a risk
  for the non-Gesture set.** Spiked on real hardware (XIAO ESP32-C6,
  CircuitPython 10.3.0): a representative 20-widget patch (17 eval
  steps covering the full non-Gesture portable set — Process, IfThen,
  Boolean, Gate, Mix, Splitter, Count, Pulse, Sequence, Tween, Data,
  Servo) evaluates a full tick in ~1.78ms (~561Hz). Extrapolated to a
  much larger 100-widget patch (~0.1ms/widget): still ~10.5ms (~95Hz) —
  comfortably above the standard 50Hz servo-loop rate and any realistic
  GPIO/sensor polling need. Real hardware I/O costs, measured
  separately (Turbo wouldn't help these): `analogio.AnalogIn.value`
  ~205μs/read, `digitalio` ~10μs/read. **CircuitPython Turbo isn't
  needed for v1** — there's generous headroom without it. It only
  becomes relevant if a future compute-heavy widget (Gesture's DTW) is
  added back in; RISC-V/ESP32-C6 support for Turbo itself is still
  unconfirmed (Adafruit's docs only show RP2040/ARM examples) and
  wasn't resolved on this pass — revisit if/when Gesture is reconsidered.
- **No leverage for the rest of the roadmap** — unlike steps 1–2,
  standalone export doesn't unlock Macro / multi-select / the iPad port.
  The native protocol would help the iPad bridge slightly; nothing else.

**Recommended first slice:** interpreter (with logic widgets — IfThen,
Mix, Gate, etc. — from day one, not just AnalogIn → Servo) +
compatibility checker + **manual patch-file copy** (Thonny / USB) +
monitor over the existing Firmata reporting. **Keep Firmata as the
transport; defer the native-protocol fold-in.** That version touches only
device firmware plus stable renderer code, and de-risks the interpreter
concept before any host rework. Add the WiFi deploy channel (see [Live
push-to-device deploy](#live-push-to-device-deploy-idea-not-fully-designed))
and the native-protocol rewrite once steps 1–2 have settled where the
host hardware code lives.

## Folded in: replace Firmata with a native protocol

`firmata_server.py` implements the real Firmata wire protocol from
scratch in CircuitPython (~734 lines — message parsing, sysex framing,
capability / analog-mapping queries) solely so NTK's existing widgets,
written against `firmata-io` / johnny-five via `StandardFirmataModel.js`,
work unmodified over WiFi (`NetworkModel.js` just swaps the transport).
That reuse is the whole reason Firmata was the right choice for today's
dumb-relay firmware.

This standalone effort changes the calculus: once the device needs to
receive patch JSON, run its own logic, and report status / logging back —
none of which Firmata was designed to carry — it may make more sense to
design a single NTK-native protocol covering both real-time I/O *and*
patch-push / status / logging, rather than continuing to extend Firmata's
sysex mechanism (the way the GroveIn sysex extension already had to,
fixed-point ceiling and all).

**Benefits of a native protocol:** far smaller / simpler device code;
Grove-style sensor readings become first-class instead of grafted onto
sysex; human-debuggable over WiFi (JSON / text) since bandwidth no longer
justifies Firmata's dense binary framing; escapes the awkward
`etherport-client`-pretending-to-be-a-serial-port hack in
`NetworkModel.js` (including its forced-forever-reconnect workaround); a
protocol designed with "device runs its own patch" in mind composes
better.

**Costs:** loses the "widgets work unmodified" reuse, unless the new
host-side model exposes the same JS interface `StandardFirmataModel.js`
does today (doable, real work); loses interop with stock Johnny-Five /
other Firmata tooling; it's a rewrite of firmware that's already working
and hardware-verified.

**Recommendation:** don't do this as a standalone refactor — fold it into
this standalone-patch-export effort. That's the point where the device
needs a richer NTK-native protocol anyway. **But if standalone export
runs ahead of build-order steps 1–2, defer this fold-in specifically**
(see [Sequencing](#sequencing-can-this-go-first)) — its host side lives
in the exact `server/` hardware code those steps relocate, so building it
early means building it twice.

**Note:** the cost "USB / serial Arduino still needs real Firmata
regardless, so the host maintains two hardware-model implementations" may
not apply for long — build-order step 6 ("possible elimination of serial
and network Firmata support") would drop `ArduinoModel.js` /
`@serialport/bindings` entirely, leaving only one hardware-model
implementation. Marked "possible," not yet firm.
