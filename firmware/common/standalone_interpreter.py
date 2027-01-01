"""
standalone_interpreter.py - v1 on-device patch interpreter.

See plans/standalone-patch-export.md ("Recommended architecture: on-device
generic interpreter"). Reads a JSON-serialized NTK patch (the exact same
{widgets: [...], mappings: [...]} shape the desktop app's "Export
Standalone" button downloads as standalone_patch.json) and evaluates its
portable widgets every loop tick, driving real GPIO through the SAME pin
abstraction firmata_server.py uses - FirmataServer's own _Pin/
_apply_pin_mode/_handle_analog_write/_handle_report_analog methods,
reused directly rather than reimplemented, since that layer is already
hardware-verified (see recent commits fixing Servo order-dependence and
firmware backpressure). No Firmata wire protocol is involved - the
interpreter runs on the SAME board that would otherwise be "the
hardware", so it skips the wire entirely for local pins.

Portable widget set - MUST be kept in sync by hand with
app/scripts/utils/StandaloneCompatibility.js's PORTABLE_TYPE_IDS; there's
no shared source between JS and Python:
    AnalogIn, AnalogOut, DigitalIn, DigitalOut, Servo, GroveIn,
    IfThen, Boolean, Gate, Mix, Splitter, Process, Count, Concat, Pulse,
    Sequence, Tween, Data, OSCIn, OSCOut, CloudIn, CloudOut, Display,
    NeoPixel, Encoder, DCCThrottle, DCCFunction
load() rejects anything outside this list the same way the JS checker
does - clearly, not silently.

OSCIn/OSCOut (added 2026-09-23) use MicroOSC (lib/microosc.mpy, Tod
Kurt/Adafruit, Unlicense - vendored, not written here) for the actual
OSC wire format and UDP sockets, same reuse-not-reimplement approach as
GroveIn's catalog drivers. Unlike OSCOut.js's default target of
127.0.0.1 (meaningful on a live connection, where that's the SAME
computer running NTK), on a standalone board with no host computer that
default just means "myself" - OSCOut needs to be pointed at a real
address reachable on the board's own WiFi network to be useful here
(another device/software actually running OSC, e.g. a Pi or a second
computer - not the same "talk to software on this computer" pattern
OSCOut normally assumes). OSCIn's `server` field is not used for
binding - the interpreter always listens on the board's own IP; OSCIn
widgets are grouped by *port* only (see _claim_osc), since only one
real bind address exists. Multiple OSCIn widgets sharing one receiving
port share ONE microosc.OSCServer (one dispatch_map keyed by OSC
address), mirroring how the live-connection host-side OSC.js hardware
model already shares one receiving socket across every /ntk/in/N
widget - opening a separate UDP listener per widget isn't necessary or
desirable on a memory-constrained board.

CloudIn/CloudOut (added 2026-09-24) use adafruit_minimqtt
(lib/adafruit_minimqtt/, MIT - vendored, not written here; depends on
lib/adafruit_ticks.mpy) for the actual MQTT wire protocol - same
reuse-not-reimplement approach as MicroOSC above. Mirrors the live-
connection host-side design in server/modules/nlHardware/CloudModel.js:
one MQTT connection is shared by every CloudIn/CloudOut widget pointed
at the same (host, port, username) - see _claim_cloud. The first
widget in a group supplies the password/TLS setting for that whole
connection, same "first widget wins" rule CloudModel.js uses live.
TLS is opt-in per widget (`tls` field) and the `ssl` module is only
ever imported if some group actually needs it - a patch using only
plaintext brokers pays nothing for TLS support existing in the
firmware. `connect_retries=1` on every MQTT client (this library's own
default is 5, with exponential backoff up to 32s BETWEEN attempts,
which would stall the whole interpreter tick loop for a long time if a
broker is unreachable) - a group that isn't connected, or loses its
connection, is tried again from tick() (_retry_cloud), 30 s after the
loss and then less and less often: a try can hold the patch up for a
second or more, and a broker may have closed the connection because it
was being called too often. Messages are read without waiting
(_read_cloud): only when the socket says one has arrived. A connection
receives its own just-published messages back (MQTT has no
protocol-level way to prevent this); they ARE delivered to CloudIn,
and a feedback loop is prevented on the publishing side instead, as
in CloudModel.js - see the cloud_out step's `_cloud_last_received`
guard. CloudOut's sendInterval/averageInputs
throttle and settle-publish are NOT ported here - v1 sends on every
actual change only, same simplification OSCOut already makes for its
own roundToInt-only chain handling; the full throttle/average/settle
machinery is a possible future addition, not attempted in this pass.

DCCThrottle/DCCFunction (added 2026-10-31) drive a train through the
board's own WiThrottle session with the command station - withrottle.py
(a port of NTK's withrottle.js / WiThrottleModel.js), imported only
when a patch has a DCC widget. One session per station host:port,
shared by every DCC widget pointed at it, and one loco shared by every
widget on it - the same sharing WiThrottleModel.js does live. Only
widgets saved switched on take part. Unlike Cloud, the session keeps
reconnecting while ticking (every withrottle.RECONNECT_S): stations get
switched off and on with the layout. release_hardware() (NTK taking
over the board) stops and releases every loco and quits the session;
the station's own heartbeat stops them if the board just dies. Inlets
act only when wired and only on a new value, as the live widgets act
only on values arriving through a cable.

GroveIn reuses the SAME `GROVE_SENSOR_CATALOG` (from pins.py)
firmata_server.py's sysex handler reads from - subscribing calls a
catalog entry's own `read`/`make_read` function directly, same
skip-the-wire-protocol reasoning as every other hardware widget here.
Each reading's raw value flows through the exact (scale, invert, easing,
smoother) chain AnalogIn/DigitalIn use, but with per-reading state (each
axis of e.g. the accelerometer needs its own smoother/easing history,
not one shared between x/y/z - see GroveIn.js's own `axisStates`) -
the only widget type that needs that, so it isn't a generic CHAIN_TYPES
entry.

Known, deliberate simplifications vs. the real widget JS (each widget's
own section below has the detail):
- IfThen's wait-time hysteresis is JS setTimeout-driven (fires
  independently of any polling loop); ported here as tick-polled elapsed-
  time checks instead. At this interpreter's tick rate (hundreds of Hz,
  see the 2026-09-17 performance spike in the plan doc) this settles
  within roughly a tick of the same wall-clock deadline - not exact
  setTimeout-firing semantics, but behaviorally equivalent for real
  hardware timing.
- Tween's easing curves are ported from
  ~/Documents/GitHub/VarSpeedPython/varspeed/easing_functions.py (the
  same Penner-equation source Tween.js's own code comment cites for the
  curves Velocity.js can't bezier-approximate) - a faithful port, not a
  guess, but Velocity's Quad/Cubic/etc. are themselves bezier
  *approximations* of these closed-form equations, so there's a small
  inherent difference from Velocity's exact curve.
- Sequence's per-segment tweening uses linear interpolation instead of
  replicating Velocity's default "swing" easing - Sequence never exposed
  an easing choice to the user (unlike Tween, where it's a first-class
  field), so exact curve fidelity matters far less here.
"""

import json
import time

import firmata_server
import oled_display
import neopixel_output


PORTABLE_TYPE_IDS = frozenset([
    'AnalogIn', 'AnalogOut', 'DigitalIn', 'DigitalOut', 'Servo', 'GroveIn',
    'IfThen', 'Boolean', 'Gate', 'Mix', 'Splitter', 'Process', 'Count',
    'Concat', 'Watch', 'Pulse', 'Sequence', 'Tween', 'Data', 'OSCIn', 'OSCOut',
    'CloudIn', 'CloudOut', 'Display', 'NeoPixel', 'Encoder',
    'DCCThrottle', 'DCCFunction', 'Scene', 'Cases',
])

# Driven by the board's WiThrottle session, see the module docstring.
DCC_TYPES = frozenset(['DCCThrottle', 'DCCFunction'])

# How often a GroveIn whose sensor is missing is looked for again -
# GroveIn.js's RESUBSCRIBE_AFTER_MS.
GROVE_RETRY_S = 6.0

HARDWARE_INPUT_TYPES = frozenset(['AnalogIn', 'DigitalIn'])
HARDWARE_OUTPUT_TYPES = frozenset(['AnalogOut', 'DigitalOut', 'Servo'])
# The patch-file format this interpreter reads - see load().
PATCH_FORMAT = 1

# Display is deliberately NOT in HARDWARE_OUTPUT_TYPES above - it has no
# pin (its mapping's destinationField is meaningless, see DISPLAY_TEXT_
# REQUEST in firmata_server.py), so it needs its own 'display_out' step
# kind instead of 'hw_out' (which always resolves destinationField as a
# pin name). See _build_steps()/tick()'s own comments for where.

# Chain-driven types: their real output comes from piping outs[].from
# through a per-type list of signal-chain functions into outs[].to -
# exactly WidgetMulti.js's processSignalChain()/signalChainFunctions
# mechanism, ported generically instead of one-off per type. OSCOut/
# CloudOut are deliberately NOT here - their only chain function
# (roundToInt) is handled inline at send time in tick()'s osc_out/
# cloud_out steps instead (see there), since it only matters for what
# actually goes out over the network, not the widget's own 'out' field
# value.
CHAIN_TYPES = frozenset(['AnalogIn', 'DigitalIn', 'AnalogOut', 'DigitalOut', 'Servo', 'Process', 'IfThen', 'OSCIn', 'CloudIn', 'Encoder'])


def _num(v, default=None):
    """parseFloat-alike: NaN (not an exception) for anything non-numeric
    when no default is given, matching JS's parseFloat('-') /
    parseFloat(undefined) behavior that several widgets' own isNaN()
    guards rely on (Boolean/Mix/Count's unconnected '-' inlets in
    particular). Pass an explicit default only for config fields that
    have a real fallback value (thresholds, ranges, etc.) - never for a
    raw inlet value a widget is supposed to treat as "not connected"."""
    try:
        return float(v)
    except (TypeError, ValueError):
        return float('nan') if default is None else default


def _nan():
    return float('nan')


def _is_nan(v):
    return v != v  # IEEE-754 trick: NaN is the only value not equal to itself


def _hex_to_rgb(hex_str):
    """"#rrggbb" -> (r, g, b) ints - matches NeoPixel.js's own
    hexToRgb() exactly (same fallback to red on anything unparseable),
    needed here because this is the one color representation nothing
    else in this file already converts (neopixel_output.py's own wire
    protocol only ever deals in already-converted int arrays)."""
    if not hex_str:
        return (255, 0, 0)
    s = hex_str[1:] if hex_str[:1] == '#' else hex_str
    try:
        return (int(s[0:2], 16), int(s[2:4], 16), int(s[4:6], 16))
    except (ValueError, IndexError):
        return (255, 0, 0)


# NeoPixel property inputs (NeoPixel.js FIELD_MAP / PROPERTY_INPUTS).
# brightness and speed arrive as 0-1023 into their own fields (scaled to
# the widget's 0-100 in _build_neopixel_config), not into the 0-100
# 'brightness' / 'speed' fields an older patch's cable writes directly.
_NEOPIXEL_PROPERTY_FIELDS = {'level': 'in', 'brightness': 'brightnessIn', 'patternSpeed': 'speedIn', 'hue': 'colorHue'}
_NEOPIXEL_DEFAULT_PROPS = {'prop1': 'level', 'prop2': 'patternSpeed', 'prop3': 'hue'}

# Color names a NeoPixel's color inlet takes as text - the same list as
# NeoPixel.js's COLOR_NAMES, so NTK and the board show the same color.
COLOR_NAMES = {'red': '#ff0000', 'orange': '#ff8000', 'yellow': '#ffff00', 'lime': '#80ff00', 'green': '#00ff00', 'teal': '#00ff80', 'cyan': '#00ffff', 'sky': '#0080ff', 'blue': '#0000ff', 'purple': '#8000ff', 'violet': '#c000ff', 'magenta': '#ff00ff', 'pink': '#ff0080', 'white': '#ffffff', 'warmwhite': '#ffb060', 'black': '#000000', 'off': '#000000'}


def _color_text_to_rgb(value):
    """A color name or hex color ("#ff8000", "#f80") -> (r, g, b), or
    None - matches NeoPixel.js's colorFromText()."""
    # Case, spaces and punctuation ignored, so an LLM's "Orange." works.
    text = ''.join(c for c in str('' if value is None else value).lower() if c == '#' or c.isalpha() or c.isdigit())
    hex_str = COLOR_NAMES.get(text)
    if hex_str is None:
        h = text[1:] if text[:1] == '#' else text
        if len(h) == 3:
            h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2]
        if len(h) != 6:
            return None
        try:
            int(h, 16)
        except ValueError:
            return None
        hex_str = '#' + h
    return _hex_to_rgb(hex_str)


# How long after a value arrives on a topic a CloudOut refuses to
# publish that same value back to it - CloudModel.js uses 2s too.
_CLOUD_ECHO_GUARD_S = 2.0

# Reconnecting to a broker: the first try, doubling up to the longest.
# Back to the first only after a connection has lasted a while, so a
# broker that accepts and then closes isn't called every 30 s forever.
CLOUD_RETRY_FIRST_S = 30.0
CLOUD_RETRY_LONGEST_S = 300.0
CLOUD_STEADY_S = 60.0
# The broker drops a connection that's silent for its keep-alive (60 s).
CLOUD_PING_S = 30.0
CLOUD_PING_ANSWER_S = 10.0
# Most messages read from one broker in one tick.
CLOUD_MESSAGES_PER_TICK = 5
_MQTT_PINGREQ = b"\xc0\x00"

# Minimum time between OLED writes from a Display widget - matches
# ntk_firmata_main.py's own _DISPLAY_MIN_INTERVAL_S (was 1.0s, then
# 0.3s, in both). 0.1s since 2026-10-29: at 0.3s an Encoder's value on
# the OLED visibly lagged the knob; a write takes a few tens of ms.
_DISPLAY_MIN_INTERVAL_S = 0.1


# OSCOut targets that mean "this same device" - see
# StandaloneInterpreter._osc_loopback_wid.
_OSC_LOOPBACK_HOSTS = ('127.0.0.1', 'localhost')


def _osc_host(values):
    """OSCOut's target address, with the same default as
    OSCOut.js's getDeviceServerName() (unset, or the boolean sentinel
    `true` some code paths store for "not yet configured", both mean
    "127.0.0.1"). See the module docstring for why that default is
    meaningless on a standalone board with no host computer at all -
    OSCOut needs a real LAN address to actually do anything useful."""
    server = values.get('server')
    if not server or server is True:
        return '127.0.0.1'
    return str(server)


class _CloudLink:
    """What _read_cloud keeps about one connection."""

    def __init__(self, client, now):
        import select
        self.poller = select.poll()
        self.poller.register(client._sock, select.POLLIN)
        self.connected_at = now
        self.pinged_at = now
        self.asked_at = None     # when a ping went out that isn't answered yet


def _cloud_group_key(values):
    """(host, port, username) - matches server/modules/nlHardware/
    CloudModel.js's own sharing rule: everything with the same key
    shares one MQTT connection. Deliberately excludes password/tls -
    the first widget to connect for a given key supplies those, same
    "first widget wins" behavior CloudModel.js already has (see the
    module docstring)."""
    host = values.get('host') or ''
    port = int(_num(values.get('port'), 1883))
    username = values.get('username') or ''
    return (str(host), port, str(username))


# ==================== easing (Tween) ====================
# Ported from ~/Documents/GitHub/VarSpeedPython/varspeed/easing_functions.py
# - the same source Tween.js's own comment cites for the curves Velocity
# can't bezier-approximate (Elastic/Back/Bounce). Function-style here
# instead of that file's EasingBase subclasses - this interpreter has no
# use for its start/end/duration wrapper, just the 0..1 -> 0..1 shape.
import math as _math


def _ease_quad_in(t): return t * t
def _ease_quad_out(t): return -(t * (t - 2))
def _ease_quad_in_out(t): return 2 * t * t if t < 0.5 else (-2 * t * t) + (4 * t) - 1

def _ease_cubic_in(t): return t * t * t
def _ease_cubic_out(t): return (t - 1) ** 3 + 1
def _ease_cubic_in_out(t):
    if t < 0.5:
        return 4 * t * t * t
    p = 2 * t - 2
    return 0.5 * p * p * p + 1

def _ease_quart_in(t): return t ** 4
def _ease_quart_out(t): return (t - 1) ** 3 * (1 - t) + 1
def _ease_quart_in_out(t):
    if t < 0.5:
        return 8 * t ** 4
    p = t - 1
    return -8 * p ** 4 + 1

def _ease_quint_in(t): return t ** 5
def _ease_quint_out(t): return (t - 1) ** 5 + 1
def _ease_quint_in_out(t):
    if t < 0.5:
        return 16 * t ** 5
    p = (2 * t) - 2
    return 0.5 * p ** 5 + 1

def _ease_sine_in(t): return _math.sin((t - 1) * _math.pi / 2) + 1
def _ease_sine_out(t): return _math.sin(t * _math.pi / 2)
def _ease_sine_in_out(t): return 0.5 * (1 - _math.cos(t * _math.pi))

def _ease_circ_in(t): return 1 - _math.sqrt(1 - (t * t))
def _ease_circ_out(t): return _math.sqrt((2 - t) * t)
def _ease_circ_in_out(t):
    if t < 0.5:
        return 0.5 * (1 - _math.sqrt(1 - 4 * (t * t)))
    return 0.5 * (_math.sqrt(-((2 * t) - 3) * ((2 * t) - 1)) + 1)

def _ease_expo_in(t): return 0 if t == 0 else _math.pow(2, 10 * (t - 1))
def _ease_expo_out(t): return 1 if t == 1 else 1 - _math.pow(2, -10 * t)
def _ease_expo_in_out(t):
    if t == 0 or t == 1:
        return t
    if t < 0.5:
        return 0.5 * _math.pow(2, (20 * t) - 10)
    return -0.5 * _math.pow(2, (-20 * t) + 10) + 1

def _ease_elastic_in(t): return _math.sin(13 * _math.pi / 2 * t) * _math.pow(2, 10 * (t - 1))
def _ease_elastic_out(t): return _math.sin(-13 * _math.pi / 2 * (t + 1)) * _math.pow(2, -10 * t) + 1
def _ease_elastic_in_out(t):
    if t < 0.5:
        return 0.5 * _math.sin(13 * _math.pi / 2 * (2 * t)) * _math.pow(2, 10 * ((2 * t) - 1))
    return 0.5 * (_math.sin(-13 * _math.pi / 2 * ((2 * t - 1) + 1)) * _math.pow(2, -10 * (2 * t - 1)) + 2)

def _ease_back_in(t): return t * t * t - t * _math.sin(t * _math.pi)
def _ease_back_out(t):
    p = 1 - t
    return 1 - (p * p * p - p * _math.sin(p * _math.pi))
def _ease_back_in_out(t):
    if t < 0.5:
        p = 2 * t
        return 0.5 * (p * p * p - p * _math.sin(p * _math.pi))
    p = 1 - (2 * t - 1)
    return 0.5 * (1 - (p * p * p - p * _math.sin(p * _math.pi))) + 0.5

def _ease_bounce_out(t):
    if t < 4 / 11:
        return 121 * t * t / 16
    elif t < 8 / 11:
        return (363 / 40.0 * t * t) - (99 / 10.0 * t) + 17 / 5.0
    elif t < 9 / 10:
        return (4356 / 361.0 * t * t) - (35442 / 1805.0 * t) + 16061 / 1805.0
    return (54 / 5.0 * t * t) - (513 / 25.0 * t) + 268 / 25.0
def _ease_bounce_in(t): return 1 - _ease_bounce_out(1 - t)
def _ease_bounce_in_out(t):
    if t < 0.5:
        return 0.5 * _ease_bounce_in(t * 2)
    return 0.5 * _ease_bounce_out(t * 2 - 1) + 0.5

def _ease_gamma_in(t, gamma): return _math.pow(t, gamma)
def _ease_gamma_out(t, gamma): return 1 - _math.pow(1 - t, gamma)
def _ease_gamma_in_out(t, gamma):
    if t < 0.5:
        return 0.5 * _math.pow(2 * t, gamma)
    return 0.5 * (2 - _math.pow(2 * (1 - t), gamma))

_EASINGS = {
    'linear': lambda t: t,
    'easeInQuad': _ease_quad_in, 'easeOutQuad': _ease_quad_out, 'easeInOutQuad': _ease_quad_in_out,
    'easeInCubic': _ease_cubic_in, 'easeOutCubic': _ease_cubic_out, 'easeInOutCubic': _ease_cubic_in_out,
    'easeInQuart': _ease_quart_in, 'easeOutQuart': _ease_quart_out, 'easeInOutQuart': _ease_quart_in_out,
    'easeInQuint': _ease_quint_in, 'easeOutQuint': _ease_quint_out, 'easeInOutQuint': _ease_quint_in_out,
    'easeInSine': _ease_sine_in, 'easeOutSine': _ease_sine_out, 'easeInOutSine': _ease_sine_in_out,
    'easeInCirc': _ease_circ_in, 'easeOutCirc': _ease_circ_out, 'easeInOutCirc': _ease_circ_in_out,
    'easeInExpo': _ease_expo_in, 'easeOutExpo': _ease_expo_out, 'easeInOutExpo': _ease_expo_in_out,
    'easeInElastic': _ease_elastic_in, 'easeOutElastic': _ease_elastic_out, 'easeInOutElastic': _ease_elastic_in_out,
    'easeInBack': _ease_back_in, 'easeOutBack': _ease_back_out, 'easeInOutBack': _ease_back_in_out,
    'easeInBounce': _ease_bounce_in, 'easeOutBounce': _ease_bounce_out, 'easeInOutBounce': _ease_bounce_in_out,
}
_SCENE_EASE_SIDES = ('easeIn', 'easeOut', 'easeInOut')


def scene_ease(curve, side, t):
    """Scene's ease (scene_script.Runner): 'sine', side 2 (in-out) ->
    _EASINGS['easeInOutSine'] - the same curves as Tween."""
    return _EASINGS[_SCENE_EASE_SIDES[side] + curve[0].upper() + curve[1:]](t)


_GAMMA_EASINGS = {
    'easeInGamma': _ease_gamma_in, 'easeOutGamma': _ease_gamma_out, 'easeInOutGamma': _ease_gamma_in_out,
}


def _ease(name, gamma, t):
    if name in _GAMMA_EASINGS:
        return _GAMMA_EASINGS[name](t, gamma)
    fn = _EASINGS.get(name)
    if fn is None:
        return t  # unknown easing name - fall back to linear, matches Tween.js's own resolveEasing() fallback
    return fn(t)


# ==================== Smoother (AnalogIn/DigitalIn/Process) ====================
# Ported from app/scripts/utils/Smoother.js, active only when the
# widget's 'smoothing' field is true - see that file for what this is
# (a speed-adaptive "One Euro" low-pass with a median catch-up term and
# output hysteresis, which replaced a plain moving average 2026-10-05)
# and why. The constants
# and maths here must stay a line-for-line match of the JS.
_SMOOTH_REST_CUTOFF_SCALE = 15.0
_SMOOTH_SPEED_GAIN = 0.02
_SMOOTH_SPEED_FLOOR = 150.0
_SMOOTH_CATCHUP_READINGS = 7
_SMOOTH_CATCHUP_DEADBAND = 4.0
_SMOOTH_CATCHUP_GAIN = 0.5
_SMOOTH_CATCHUP_REPEAT_S = 0.15
_SMOOTH_SPEED_CUTOFF = 1.0
_SMOOTH_RESET_AFTER_S = 0.5
_SMOOTH_OUTPUT_HYSTERESIS = 0.75
_SMOOTH_BAND_START = 250.0   # see BAND_START in Smoother.js
_SMOOTH_BAND_PER_COUNT = 50.0
_SMOOTH_BAND_FULL_RANGE = 1023.0
_SMOOTH_SETTLE_S = 1.0


def _round_half_up(value):
    # JS's Math.round, not Python's round() (which rounds .5 to even).
    return int(_math.floor(value + 0.5))


def _low_pass_alpha(dt, cutoff):
    tau = 1.0 / (6.283185307179586 * cutoff)
    return 1.0 / (1.0 + tau / dt)


class _Smoother:
    def __init__(self, amount):
        self.amount = max(1.0, float(amount))
        self.range = _SMOOTH_BAND_FULL_RANGE
        self.reset()

    def reset(self):
        self.last_time = None
        self.last_input = 0.0
        self.filtered = 0.0
        self.speed = 0.0
        self.output = 0
        self.readings = []
        self.last_reading_time = 0.0
        self.last_output_change = -1e9

    def set_buffer_length(self, size):
        self.amount = max(1.0, float(size))
        self.reset()

    def smooth(self, value, now=None):
        if now is None:
            now = time.monotonic()
        dt = None if self.last_time is None else now - self.last_time

        # No time since the last call: keep the current output - see
        # Smoother.js (a same-millisecond call used to reset the filter).
        if dt is not None and dt <= 0:
            return self.output
        self.last_time = now

        if dt is None or dt > _SMOOTH_RESET_AFTER_S:
            self.last_input = value
            self.filtered = value
            self.speed = 0.0
            self.output = _round_half_up(value)
            self.readings = [value]
            self.last_reading_time = now
            return self.output

        raw_speed = (value - self.last_input) / dt
        self.last_input = value
        self.speed += _low_pass_alpha(dt, _SMOOTH_SPEED_CUTOFF) * (raw_speed - self.speed)

        readings = self.readings
        if value != readings[-1] or now - self.last_reading_time > _SMOOTH_CATCHUP_REPEAT_S:
            readings.append(value)
            self.last_reading_time = now
            if len(readings) > _SMOOTH_CATCHUP_READINGS:
                readings.pop(0)
        median = sorted(readings)[len(readings) // 2]

        if now - self.last_output_change < _SMOOTH_SETTLE_S:
            band = 0.0
        else:
            band = (max(0.0, self.amount - _SMOOTH_BAND_START) / _SMOOTH_BAND_PER_COUNT
                    * (self.range / _SMOOTH_BAND_FULL_RANGE))
        cutoff = (_SMOOTH_REST_CUTOFF_SCALE / self.amount
                  + _SMOOTH_SPEED_GAIN * max(0.0, abs(self.speed) - _SMOOTH_SPEED_FLOOR)
                  + _SMOOTH_CATCHUP_GAIN * max(0.0, abs(median - self.filtered) - _SMOOTH_CATCHUP_DEADBAND - band))
        self.filtered += _low_pass_alpha(dt, cutoff) * (value - self.filtered)

        if abs(self.filtered - self.output) >= _SMOOTH_OUTPUT_HYSTERESIS + band:
            self.output = _round_half_up(self.filtered)
            self.last_output_change = now
        return self.output


# ==================== generic signal-chain functions ====================
# Ported from app/scripts/utils/SignalChainFunctions.js.

def _sc_math(value, values):
    operand = _num(values.get('mathOperand'), 0.0)
    op = values.get('mathOperator')
    if op == '+':
        return value + operand
    if op == '-':
        return value - operand
    if op == '*':
        return value * operand
    if op == '/':
        return value if operand == 0 else value / operand
    return value


def _sc_scale(value, values):
    input_floor = _num(values.get('inputFloor'), 0.0)
    input_ceiling = _num(values.get('inputCeiling'), 1023.0)
    output_floor = _num(values.get('outputFloor'), 0.0)
    output_ceiling = _num(values.get('outputCeiling'), 1023.0)
    input_range = input_ceiling - input_floor
    if input_range == 0:
        return output_floor
    output_range = output_ceiling - output_floor
    scaling_factor = output_range / input_range
    return ((value - input_floor) * scaling_factor) + output_floor


def _sc_invert(value, values):
    if values.get('invert'):
        return (value - (value * 2)) + _num(values.get('outputCeiling'), 1023.0)
    return value


def _sc_limit_255(value, values):
    return max(0.0, min(255.0, value))


def _sc_gamma_correct(value, values):
    # Ported from AnalogOut.js's gammaCorrect() signal-chain function -
    # runs after limit255 here too (see CHAIN_FUNCTIONS_BY_TYPE), so
    # value is already clamped to 0-255. Defaults to True when the key
    # is absent entirely (an older patch saved before this feature
    # existed, never re-saved since) - matches AnalogOut.js's own
    # on-by-default initialize() logic; an explicit False in the saved
    # patch (the widget's own checkbox unchecked) is still honored.
    # A pin that can only switch on and off (the Pico W's LED): on from
    # the middle of the range, no gamma - as AnalogOut.js does when the
    # board says the pin can't dim (onOffPin, set in _build_steps).
    if values.get('onOffPin'):
        return 255.0 if value >= 127.5 else 0.0
    if not values.get('gammaCorrect', True):
        return value
    gamma = _num(values.get('gammaValue'), 2.8)
    if _is_nan(gamma) or gamma <= 0:
        gamma = 2.8
    return round(255.0 * ((value / 255.0) ** gamma))


def _sc_limit_180(value, values):
    return max(0.0, min(180.0, value))


# Servo calibration and limits from the widget's "more" panel - the same
# fields and defaults as Servo.js's servoSettings(). Fields are text
# inputs' strings; blank or bad means the default.
SERVO_PULSE_DEFAULT = (600, 2400)   # johnny-five's pwmRange on a live connection
SERVO_PULSE_BOUNDS = (300, 3000)


def _servo_settings(values):
    lo = max(0.0, min(180.0, _num(values.get('servoAngleMin'), 0.0)))
    hi = max(0.0, min(180.0, _num(values.get('servoAngleMax'), 180.0)))
    if _is_nan(lo):
        lo = 0.0
    if _is_nan(hi):
        hi = 180.0
    if lo > hi:
        lo, hi = hi, lo
    pmin = _num(values.get('servoPulseMin'), SERVO_PULSE_DEFAULT[0])
    pmax = _num(values.get('servoPulseMax'), SERVO_PULSE_DEFAULT[1])
    pulse = SERVO_PULSE_DEFAULT
    if not _is_nan(pmin) and not _is_nan(pmax):
        pmin, pmax = int(round(pmin)), int(round(pmax))
        if pmin >= SERVO_PULSE_BOUNDS[0] and pmax <= SERVO_PULSE_BOUNDS[1] and pmin < pmax:
            pulse = (pmin, pmax)
    speed = _num(values.get('servoMaxSpeed'), 0.0)
    if _is_nan(speed) or speed <= 0:
        speed = 0.0
    return lo, hi, pulse, speed


def _chain_servo_motion(value, values, state):
    # Servo.js's limitRange (angle limits) + limitSpeed/motionFrame (max
    # speed, degrees/s): the output moves toward the target no faster
    # than that, time-based like the live widget's frame callback.
    lo, hi, _, speed = _servo_settings(values)
    value = max(lo, min(hi, value))
    now = state['now']
    position = state.get('servo_position')
    last = state.get('servo_last_time', now)
    state['servo_last_time'] = now
    if not speed or position is None:
        position = value
    else:
        step = speed * min(0.25, max(0.0, now - last))
        if value > position:
            position = min(value, position + step)
        else:
            position = max(value, position - step)
    state['servo_position'] = position
    return position


def _sc_apply_threshold(value, values):
    threshold = _num(values.get('threshold'), 512.0)
    return 1023.0 if value >= threshold else 0.0


def _sc_if_test(value, values, state):
    """Ported from IfThen.js's ifTest(). The real widget's hysteresis
    (waitTimeTrue/waitTimeFalse) fires via JS setTimeout, independent of
    any polling loop - here it's tick-polled elapsed-time instead (see
    module docstring)."""
    compare_value = _num(values.get('compareValue'), 512.0)
    compare_range = _num(values.get('compareRange'), 150.0) / 2.0
    wait_time_true = _num(values.get('waitTimeTrue'), 0.0)
    wait_time_false = _num(values.get('waitTimeFalse'), 0.0)
    operator = values.get('operator', '>')
    text_compare = str(values.get('text_comparison', '')).lower().strip()
    data_type = values.get('dataType', 'number')

    input_value = value
    if data_type == 'text':
        operator = values.get('operatorStr', 'contains')
        input_value = str(value).lower().strip()

    comparison = False
    if operator == '~=':
        comparison = (input_value >= (compare_value - compare_range)) and (value <= (compare_value + compare_range))
    elif operator == '>':
        comparison = input_value > compare_value
    elif operator == '<':
        comparison = input_value < compare_value
    elif operator == 'equals':
        comparison = input_value == text_compare
    elif operator == 'contains':
        delimiter = values.get('textDelimiter', ',')
        for part in text_compare.split(delimiter):
            if part.strip() in input_value:
                comparison = True
                break
    elif operator == 'part':
        comparison = input_value in text_compare

    now = state['now']
    if comparison:
        state['wait_last_false'] = False
        if wait_time_true == 0 or state.get('if_state') == 'falseWaiting':
            state['if_state'] = 'trueOn'
            state['wait_last_true'] = True
            return _num(values.get('ifTrue'), 1023.0)
        if not state.get('wait_last_true'):
            state['wait_true_start'] = now
            state['wait_last_true'] = True
            state['if_state'] = 'trueWaitStart'
            return _num(values.get('ifFalse'), 0.0)
        if (now - state['wait_true_start']) * 1000.0 >= wait_time_true:
            state['if_state'] = 'trueOn'
            return _num(values.get('ifTrue'), 1023.0)
        state['if_state'] = 'trueWaiting'
        return _num(values.get('ifFalse'), 0.0)
    else:
        state['wait_last_true'] = False
        if wait_time_false == 0 or state.get('if_state') == 'trueWaiting':
            state['if_state'] = 'falseOn'
            state['wait_last_false'] = True
            return _num(values.get('ifFalse'), 0.0)
        if not state.get('wait_last_false'):
            state['wait_false_start'] = now
            state['wait_last_false'] = True
            state['if_state'] = 'falseWaitStart'
            return _num(values.get('ifTrue'), 1023.0)
        if (now - state['wait_false_start']) * 1000.0 >= wait_time_false:
            state['if_state'] = 'falseOn'
            return _num(values.get('ifFalse'), 0.0)
        state['if_state'] = 'falseWaiting'
        return _num(values.get('ifTrue'), 1023.0)


# Per-type chain function lists. AnalogIn/DigitalIn/Process share the
# same (scale, invert, easing, smoother) chain - Process adds `math`
# first (ins/outs comparison in Process.js/AnalogIn.js/DigitalIn.js).
def _chain_easing(value, values, state):
    # Ported from Process.js's easing()/timeKeeper()/easeOutExpo() - a
    # 60fps-driven asymmetric ease toward the latest input, gated here to
    # ~60Hz (time-based, not tick-count-based) since this interpreter's
    # tick rate is much faster than 60fps and calling this every tick
    # would converge far faster than the original ever did.
    state['easing_new'] = value
    if not values.get('easing'):
        state['easing_last'] = value
        return value
    now = state['now']
    if now - state.get('easing_last_update', 0.0) >= (1.0 / 60.0):
        state['easing_last_update'] = now
        b = state.get('easing_last', value)
        c = state['easing_new'] - b
        d = _num(values.get('easingAmount'), 30.0)
        t = 0.17
        eased = c * (-(2.0 ** (-10.0 * t / d)) + 1.0) + b if d != 0 else state['easing_new']
        if abs(eased - state['easing_new']) < 0.4:
            eased = state['easing_new']
        state['easing_last'] = eased
    return state.get('easing_last', value)


def _smooth_range(values):
    # Smoother.js's setRangeFrom() - the band scales with the output range.
    try:
        floor = float(values.get('outputFloor'))
        ceiling = float(values.get('outputCeiling'))
    except (TypeError, ValueError):
        return _SMOOTH_BAND_FULL_RANGE
    if floor != floor or ceiling != ceiling or ceiling == floor:  # NaN check
        return _SMOOTH_BAND_FULL_RANGE
    return abs(ceiling - floor)


def _chain_smoother(value, values, state):
    smoother = state.get('smoother')
    if smoother is None:
        smoother = _Smoother(_num(values.get('smoothingAmount'), 250.0))
        state['smoother'] = smoother
    smoother.range = _smooth_range(values)
    if values.get('smoothing'):
        return int(smoother.smooth(value))
    return value


def _run_chain(fn_names, value, values, state):
    for name in fn_names:
        if name == 'math':
            value = _sc_math(value, values)
        elif name == 'scale':
            value = _sc_scale(value, values)
        elif name == 'invert':
            value = _sc_invert(value, values)
        elif name == 'easing':
            value = _chain_easing(value, values, state)
        elif name == 'smoother':
            value = _chain_smoother(value, values, state)
        elif name == 'limit255':
            value = _sc_limit_255(value, values)
        elif name == 'gammaCorrect':
            value = _sc_gamma_correct(value, values)
        elif name == 'limit180':
            value = _sc_limit_180(value, values)
        elif name == 'servoMotion':
            value = _chain_servo_motion(value, values, state)
        elif name == 'threshold':
            value = _sc_apply_threshold(value, values)
        elif name == 'ifTest':
            value = _sc_if_test(value, values, state)
    return value


CHAIN_FUNCTIONS_BY_TYPE = {
    'AnalogIn': ['scale', 'invert', 'easing', 'smoother'],
    'DigitalIn': ['scale', 'invert', 'easing', 'smoother'],
    'Process': ['math', 'scale', 'invert', 'easing', 'smoother'],
    'IfThen': ['ifTest'],
    'AnalogOut': ['limit255', 'gammaCorrect'],
    'Servo': ['limit180', 'servoMotion'],
    'DigitalOut': ['threshold'],
    'OSCIn': ['scale'],
    'CloudIn': ['scale'],
    'Encoder': ['easing'],
}


# ==================== bespoke per-type widgets ====================
# Ported from each widget's own onModelChange()/compute logic - see the
# module docstring and plans/standalone-patch-export.md for how each was
# grounded against the real JS.

def _eval_boolean(values, state, now):
    threshold = _num(values.get('threshold'), 512.0)
    ins = [_num(values.get('in1')), _num(values.get('in2')), _num(values.get('in3')), _num(values.get('in4'))]
    mode = values.get('boolean', 'all')
    if mode == 'all':
        result = True
        for v in ins:
            if not _is_nan(v) and v < threshold:
                result = False
    elif mode == 'any':
        result = False
        for v in ins:
            if not _is_nan(v) and v >= threshold:
                result = True
    else:
        result = False
    values['output'] = _num(values.get('ifTrue'), 1023.0) if result else _num(values.get('ifFalse'), 0.0)


def _eval_gate(values, state, now):
    in_false = _num(values.get('inFalse'))
    in_true = _num(values.get('inTrue'))
    if not _is_nan(in_true):
        values['ifTrue'] = in_true
    if not _is_nan(in_false):
        values['ifFalse'] = in_false
    threshold = _num(values.get('threshold'), 512.0)
    in_gate = _num(values.get('inGate'), 0.0)
    values['output'] = _num(values.get('ifTrue'), 1023.0) if in_gate >= threshold else _num(values.get('ifFalse'), 0.0)


def _eval_mix(values, state, now):
    raw = [values.get('in1'), values.get('in2'), values.get('in3'), values.get('in4')]
    ins = [_num(v) for v in raw]
    finite_ins = [v for v in ins if not _is_nan(v)]
    mix_type = values.get('mixType', 'latest')
    prev = state.get('last_raw')
    if prev is None:
        # First tick for this widget - nothing has actually "changed"
        # yet (matches JS: onModelChange only fires on a real model.set()
        # diff, so a freshly-loaded widget's output stays at its declared
        # default until a real inlet write happens). Without this, every
        # field would look "changed" against an uninitialized sentinel
        # and 'latest' mode would pick whichever inlet is checked last,
        # not the one that actually changed.
        state['last_raw'] = list(raw)
        return
    result = 0.0
    if mix_type == 'latest':
        for i in range(4):
            if raw[i] != prev[i]:
                result = ins[i]
        state['last_raw'] = list(raw)
        values['output'] = result
        return
    state['last_raw'] = list(raw)
    if mix_type == 'avg':
        result = (sum(finite_ins) / len(finite_ins)) if finite_ins else 0.0
    elif mix_type == 'sum':
        result = sum(finite_ins)
    elif mix_type == 'mult':
        result = 1.0
        for v in finite_ins:
            result *= v
        if not finite_ins:
            result = 0.0
    elif mix_type == 'min':
        result = min(finite_ins) if finite_ins else 0.0
    elif mix_type == 'max':
        result = max(finite_ins) if finite_ins else 0.0
    if finite_ins:
        values['output'] = result
    # else: JS deliberately sends no output when every input is non-numeric - leave 'output' unchanged.


def _envelope(value, center, width, lo, hi):
    start = center - (width / 2.0)
    end = center + (width / 2.0)
    sustain_start = start + (width / 3.0)
    sustain_end = sustain_start + (width / 3.0)
    level_scale = hi - lo
    attack_range = level_scale / (sustain_start - start) if (sustain_start - start) else 0
    release_range = level_scale / (end - sustain_end) if (end - sustain_end) else 0
    if start <= value <= end:
        if sustain_start <= value <= sustain_end:
            return int(hi)
        elif value < sustain_start:
            return int(((value - start) * attack_range) + lo)
        else:
            return int(hi - ((value - sustain_end) * release_range))
    return int(lo)


def _eval_splitter(values, state, now):
    value = _num(values.get('in'), 0.0)
    width = int(_num(values.get('outWidth'), 150.0))
    lo = int(_num(values.get('outMin'), 0.0))
    hi = int(_num(values.get('outMax'), 1023.0))
    values['outA'] = _envelope(value, _num(values.get('outACenter'), 200.0), width, lo, hi)
    values['outB'] = _envelope(value, _num(values.get('outBCenter'), 400.0), width, lo, hi)
    values['outC'] = _envelope(value, _num(values.get('outCCenter'), 600.0), width, lo, hi)
    values['outD'] = _envelope(value, _num(values.get('outDCenter'), 800.0), width, lo, hi)


# Count.js's DONE_MS.
COUNT_DONE_HOLD_S = 0.2


def _eval_count(values, state, now):
    """Count.js. done pulses 1023 for COUNT_DONE_HOLD_S when a count
    arrives at max (at min with a negative increment)."""
    if _num(values.get('done'), 0.0) != 0 and now - state.get('done_at', 0) >= COUNT_DONE_HOLD_S:
        values['done'] = 0
    values.setdefault('done', 0)  # patches saved before the done port
    threshold = _num(values.get('threshold'), 512.0)

    last_ins = state.setdefault('last_ins', [-1.0, -1.0, -1.0, -1.0])
    increase_by = 0
    # start rising counts one, like in1-in4. The value the patch was
    # saved with is only the baseline.
    start = _num(values.get('start'), 0.0)
    if 'last_start' not in state:
        state['last_start'] = start
    if not (state['last_start'] >= threshold) and start >= threshold:
        increase_by += 1
    state['last_start'] = start
    reset = False
    for i in range(4):
        v = _num(values.get('in' + str(i + 1)))
        if v != last_ins[i]:
            # A last value that isn't a number (an unwired inlet's '-')
            # counts as below the threshold, so the first press counts.
            if not (last_ins[i] >= threshold) and v >= threshold:
                if i == 3:
                    reset = True  # in4 is reset (Count.js's resetCount)
                else:
                    increase_by += 1
            last_ins[i] = v
    if reset:
        # Back to nothing counted: one increment short of min (past max
        # counting down), so the next count lands on it.
        increment = _num(values.get('increment'), 1.0)
        if _is_nan(increment) or increment == 0:
            increment = 1.0
        values['output'] = _num(values.get('outputFloor' if increment > 0 else 'outputCeiling'), 0.0) - increment
    if increase_by:
        increment = _num(values.get('increment'), 1.0)
        result = _num(values.get('output'), 0.0) + (increase_by * increment)
        ceiling = _num(values.get('outputCeiling'), 10.0)
        floor = _num(values.get('outputFloor'), 0.0)
        if result > ceiling:
            result = floor
        elif result < floor:
            result = ceiling
        values['output'] = result
        if result == (ceiling if increase_by * increment > 0 else floor):
            values['done'] = 1023
            state['done_at'] = now


def _encoder_set_count(values, value):
    """Encoder.js's setCount() - clamp to min..max, or wrap so one
    step past max lands on min."""
    if _is_nan(value):
        return
    lo = _num(values.get('min'), 0.0)
    hi = _num(values.get('max'), 1023.0)
    lo, hi = min(lo, hi), max(lo, hi)
    if values.get('wrap'):
        span = hi - lo + _encoder_step(values)
        value = lo + ((value - lo) % span)
    else:
        value = max(lo, min(hi, value))
    values['count'] = round(value * 1e6) / 1e6


def _encoder_step(values):
    step = abs(_num(values.get('step'), 1.0))
    return step if step > 0 else 1.0


# Encoder.js's DELTA_HOLD_MS.
ENCODER_DELTA_HOLD_S = 0.2

# DigitalIn.js's DONE_MS.
DIGITALIN_DONE_HOLD_S = 0.2


def _digitalin_done(values, state, now):
    """DigitalIn.js's checkDone()/pulseDone(): 'done' goes to 1023 for
    DIGITALIN_DONE_HOLD_S each time 'out' rises past the middle of the
    output range. The first reading is only the baseline."""
    if _num(values.get('done'), 0.0) != 0 and now - state.get('done_at', 0) >= DIGITALIN_DONE_HOLD_S:
        values['done'] = 0
    values.setdefault('done', 0)  # patches saved before the done port
    floor = _num(values.get('outputFloor'), 0.0)
    ceiling = _num(values.get('outputCeiling'), 1023.0)
    mid = (floor + ceiling) / 2.0
    out = _num(values.get('out'), 0.0)
    on = out > mid if ceiling >= floor else out < mid
    was_on = state.get('done_last_on')
    state['done_last_on'] = on
    if was_on is False and on:
        values['done'] = 1023
        state['done_at'] = now


def _eval_encoder(values, state, now):
    """Encoder.js's onEncoderPosition()/set inlet. 'in' is the raw
    quadrature edge count (fed by the enc_in step); only its change
    matters, grouped into clicks by edgesPerClick. The first reading
    is just the baseline.

    'delta' is the step outlet, Encoder.js's emitDelta(): a turn
    (clicks x step, rev applied) held for ENCODER_DELTA_HOLD_S, then 0
    for at least one tick before the next, so a receiver sees two equal
    turns in a row as two changes. Turning in the meantime adds up in
    'pending_delta'."""
    values.setdefault('delta', 0)  # patches saved before the step outlet
    delta_was_sent = _num(values.get('delta'), 0.0) != 0
    if delta_was_sent and now - state.get('delta_sent_at', 0) >= ENCODER_DELTA_HOLD_S:
        values['delta'] = 0
    position = values.get('in')
    if isinstance(position, (int, float)):
        last = state.get('last_position')
        state['last_position'] = position
        if last is not None:
            edges_per_click = int(_num(values.get('edgesPerClick'), 4.0))
            if edges_per_click < 1:
                edges_per_click = 1
            accum = state.get('edge_accum', 0) + (position - last)
            clicks = int(accum / edges_per_click)  # toward zero, same as Encoder.js
            state['edge_accum'] = accum - clicks * edges_per_click
            if clicks:
                direction = -1 if values.get('invert') else 1
                amount = clicks * _encoder_step(values) * direction
                state['pending_delta'] = round((state.get('pending_delta', 0) + amount) * 1e6) / 1e6
                _encoder_set_count(values, _num(values.get('count'), 0.0) + amount)

    if not delta_was_sent and state.get('pending_delta'):
        values['delta'] = state['pending_delta']
        state['pending_delta'] = 0
        state['delta_sent_at'] = now

    # "set" inlet: a new value arriving becomes the count. The value the
    # patch was saved with is only the baseline, same as the live
    # widget ignoring it on patch load.
    set_value = values.get('set')
    if 'last_set' not in state:
        state['last_set'] = set_value
    elif set_value != state['last_set']:
        state['last_set'] = set_value
        _encoder_set_count(values, _num(set_value))


# Most boards' CircuitPython floats are 32-bit (about 7 digits), so
# _fixed trims float noise at 6 digits there and 12 on a desktop Python.
_FLOAT_DIGITS = 6 if (1.0 + 1e-8) == 1.0 else 12
_FLOAT_TRIM = '%%.%dg' % _FLOAT_DIGITS   # no '%.*g' in every build


def _fixed(v, places):
    """v with `places` decimals, rounded half away from zero: 2.5 ->
    "3", -2.5 -> "-3", 23.45 -> "23.5" at 1 place - FormatTemplate.js's
    toFixed(). '%.1f' rounds exact halves to even and works on the binary
    value, so it doesn't match the app; built from whole numbers instead.
    A value that rounds to zero has no "-"."""
    f = 10 ** places
    x = float(_FLOAT_TRIM % (abs(v) * f))
    r = int(x + 0.5)
    whole = str(r // f)
    frac = str(r % f)
    while len(frac) < places:
        frac = '0' + frac
    return ('-' if v < 0 and r != 0 else '') + whole + ('.' + frac if places > 0 else '')


def _concat_value_text(values, n, places=None, in_format=False):
    """Input n (1-4) as Concat shows it: (text, is_number). A number gets
    `places` decimals if given (a <1.2> placeholder); in the join, the
    widget's decimals setting (0-4); otherwise it is shown as it arrives
    - Concat.js's rebuild() via FormatTemplate.fixed(). A format ignores
    the decimals setting, like the separator."""
    v = values.get('in%d' % n, '')
    if v is None or v == '':
        return '', False
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        if places is None and not in_format:
            try:
                places = int(values.get('decimals'))
            except (TypeError, ValueError):
                places = None
        if places is None or places < 0:
            if isinstance(v, float) and v == int(v):
                return str(int(v)), True   # 512.0 -> "512", as in JS
            return str(v), True
        return _fixed(v, min(places, 4)), True
    return str(v), False


def _eval_concat(values, state, now):
    fmt = values.get('format', '')
    if isinstance(fmt, str) and fmt != '':
        values['out1'] = _fill_format(fmt, '1234', lambda n, places: _concat_value_text(values, n, places, True))
        return
    sep = values.get('separator', ', ')
    if sep is None:
        sep = ''
    parts = []
    for n in (1, 2, 3, 4):
        text, _ = _concat_value_text(values, n)
        if text != '':
            parts.append(text)
    values['out1'] = sep.join(parts)


def _display_value_text(values, n, places=None):
    """Input n (1-4) as Display shows it: (text, is_number). A number is
    given a fixed count of decimal places, set per line in the widget
    (line<n>Decimals; 2 if missing or unusable, capped at 4), matching
    Display.js's formatValue() on the live-connection side - see that
    comment for why. 0 gives whole numbers (14, not 14.00). `places`,
    from a <1.2> placeholder, overrides the line's setting."""
    v = values.get('in%d' % n)
    if v is None or v == '':
        return '', False
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        if places is not None:
            return _fixed(v, min(places, 4)), True
        try:
            places = int(values.get('line%dDecimals' % n))
        except (TypeError, ValueError):
            places = 2
        if places < 0:
            places = 2
        return _fixed(v, min(places, 4)), True
    return str(v), False


def _display_zero_pad(text, width):
    # "5" -> "05", "5.25" -> "05.25", "-5" -> "-05" for width 2 - same as
    # Display.js's zeroPad().
    negative = text[:1] == '-'
    body = text[1:] if negative else text
    dot = body.find('.')
    whole = body if dot < 0 else body[:dot]
    rest = '' if dot < 0 else body[dot:]
    while len(whole) < width:
        whole = '0' + whole
    return ('-' if negative else '') + whole + rest


def _display_with_sign(text):
    # "5" -> "+5", "-5" unchanged, "0" -> " 0" - same as Display.js's
    # withSign(), decided on the formatted text so "-0.00" shows as zero.
    try:
        n = float(text)
    except ValueError:
        return text
    if n > 0:
        return '+' + text
    if n < 0:
        return text
    return ' ' + text.replace('-', '')


def _display_format(fmt, values):
    """A Display line's format: <1> to <4> are its four inputs."""
    return _fill_format(fmt, '1234', lambda n, places: _display_value_text(values, n, places))


def _fill_format(fmt, digits, value_text):
    """A format string with its placeholders filled in - ported from
    utils/FormatTemplate.js (Display, Concat): <1> inserts input 1 (any
    of `digits`; value_text(n, places) gives (text, is_number), places
    None for the widget's own decimals), <2.1> gives a number 1 decimal
    place (0-4), <2:2> pads its whole part with zeros to 2 digits (one
    digit of width), <2+> always gives it a sign (a space for zero).
    They combine in that order: <2+.1:2>. Anything else is kept as
    typed. Scanned by hand rather
    than with `re`, which not every board's CircuitPython build
    includes."""
    out = []
    i = 0
    length = len(fmt)
    while i < length:
        if fmt[i] == '<' and i + 2 < length and fmt[i + 1] in digits:
            n = int(fmt[i + 1])
            j = i + 2
            sign = fmt[j] == '+'
            if sign:
                j += 1
            places = None
            if j + 1 < length and fmt[j] == '.' and fmt[j + 1] in '0123456789':
                places = int(fmt[j + 1])
                j += 2
            pad = 0
            if j + 1 < length and fmt[j] == ':' and fmt[j + 1] in '0123456789':
                pad = int(fmt[j + 1])
                j += 2
            end = j if j < length and fmt[j] == '>' else -1
            if end >= 0:
                text, is_number = value_text(n, places)
                if pad and is_number:
                    text = _display_zero_pad(text, pad)
                if sign and is_number:
                    text = _display_with_sign(text)
                out.append(text)
                i = end + 1
                continue
        out.append(fmt[i])
        i += 1
    return ''.join(out)


def _eval_display(values, state, now):
    # Ported from Display.js's own per-line compose (prepend + value +
    # append, or the line's format string if it has one) - see that file
    # for the live-connection equivalent. Four lines (in1-in4); see
    # oled_display.set_lines() for where a 4th line goes on the screen.
    for i in (1, 2, 3, 4):
        # The widget's per-line "blank" checkbox - nothing on this line,
        # whatever is wired into its inlet (an inlet that only feeds
        # another line's format).
        if values.get('line%dBlank' % i) is True:
            values['line%dText' % i] = ''
            continue
        fmt = values.get('line%dFormat' % i)
        if isinstance(fmt, str) and fmt != '':
            values['line%dText' % i] = _display_format(fmt, values)
            continue
        prepend = values.get('line%dPrepend' % i) or ''
        append = values.get('line%dAppend' % i) or ''
        v_text, _is_number = _display_value_text(values, i)
        values['line%dText' % i] = '%s%s%s' % (prepend, v_text, append)


# Pulse.js's DONE_MS.
PULSE_DONE_HOLD_S = 0.2
# Pulse.js's MIN_TIME_MS: the shortest cycle, wherever the time comes from.
PULSE_MIN_TIME_MS = 50.0


def _eval_pulse(values, state, now):
    """The trigger port (field inTrigger) plays a burst of triggerPulses
    pulses (1 by default) on its rising edge, the first at once; next
    (field done, outlet out2) pulses 1023 for PULSE_DONE_HOLD_S when the
    burst's last cycle ends. in still pulses while held - but with the
    trigger port wired and in unwired, there's no free-running."""
    if _num(values.get('done'), 0.0) != 0 and now - state.get('done_at', 0) >= PULSE_DONE_HOLD_S:
        values['done'] = 0
    values.setdefault('done', 0)
    values['out2'] = values['done']

    threshold = _num(values.get('threshold'), 512.0)
    in_value = _num(values.get('in'))

    # The value the patch was saved with isn't an edge - as in NTK,
    # only trigger rising while it runs plays.
    trig = _num(values.get('inTrigger'), 0.0)
    if _is_nan(trig):
        trig = 0.0
    if 'last_trigger' not in state:
        state['last_trigger'] = trig
    if trig >= threshold and state['last_trigger'] < threshold:
        n = int(_num(values.get('triggerPulses'), 1.0)) if not _is_nan(_num(values.get('triggerPulses'), 1.0)) else 1
        state['burst_left'] = max(1, n)
        _pulse_burst_cycle(values, state, now)
    state['last_trigger'] = trig

    free = not _is_nan(in_value) or not state.get('trigger_wired')
    if 'firing' not in state:
        # First-ever tick for this widget. Default True, matching
        # Pulse.js's own initialize() (timerFiring: true, unconditionally,
        # plus timerStart: Date.now()) - the real widget free-runs from
        # construction and only stops once something explicitly drives
        # 'in' below threshold, not the other way around. Defaulting
        # False (the original port) meant a Pulse with nothing wired
        # into its 'in' inlet (a bare Pulse -> AnalogOut chain, not a
        # gated one) never started at all. Must also call
        # _pulse_init_timer here, matching timerStart's unconditional
        # initialization - without it 'timer_start' is never set at
        # all (only the *transition* into firing below does that), so
        # elapsed_ms's own state.get('timer_start', now) fallback stays
        # stuck comparing now against itself forever and the pulseHigh/
        # pulseLow alternation below never fires. Both fixes hardware-
        # verified together 2026-09-22: a bare Pulse -> AnalogOut chain
        # (nothing wired into Pulse's 'in') now oscillates correctly
        # (out1 alternating 0/255 on a ~1s period, matching timerLength)
        # instead of AnalogOut's pin never changing at all.
        state['firing'] = True
        _pulse_init_timer(values, state, now)
    firing = state['firing']

    if not _is_nan(in_value):
        if in_value >= threshold and not firing:
            state['firing'] = True
            firing = True
            _pulse_init_timer(values, state, now)
        elif in_value < threshold and firing:
            state['firing'] = False
            firing = False
            if (not values.get('randOut')) or values.get('randOutPulse'):
                values['output'] = _num(values.get('pulseLow'), 0.0)

    # A trigger's burst runs instead of the free-running pulses.
    if state.get('burst_left', 0) > 0:
        _pulse_burst_tick(values, state, now)
        return

    if firing and free:
        timer_length = _pulse_cycle_ms(values)
        high_pct = _num(values.get('timerHighPercentage'), 50.0)
        elapsed_ms = (now - state.get('timer_start', now)) * 1000.0
        if (not values.get('randOut')) or values.get('randOutPulse'):
            if elapsed_ms > timer_length * (high_pct / 100.0):
                values['output'] = _num(values.get('pulseLow'), 0.0)
        if elapsed_ms > timer_length:
            values['output'] = _num(values.get('pulseHigh'), 1023.0)
            _pulse_init_timer(values, state, now)


def _pulse_cycle_ms(values):
    """Pulse.js's cycleLength(): the time, never under PULSE_MIN_TIME_MS
    (a sensor can report 0), or 1000 if it isn't a number."""
    length = _num(values.get('timerLength'), 1000.0)
    return 1000.0 if _is_nan(length) else max(PULSE_MIN_TIME_MS, length)


def _pulse_low(values):
    if (not values.get('randOut')) or values.get('randOutPulse'):
        values['output'] = _num(values.get('pulseLow'), 0.0)


def _pulse_burst_cycle(values, state, now):
    _pulse_init_timer(values, state, now)
    state['burst_start'] = now
    values['output'] = _num(values.get('pulseHigh'), 1023.0)


def _pulse_burst_tick(values, state, now):
    length = _pulse_cycle_ms(values)
    elapsed_ms = (now - state['burst_start']) * 1000.0
    if elapsed_ms > length * (_num(values.get('timerHighPercentage'), 50.0) / 100.0):
        _pulse_low(values)
    if elapsed_ms > length:
        state['burst_left'] -= 1
        if state['burst_left'] > 0:
            _pulse_burst_cycle(values, state, now)
        else:
            _pulse_low(values)
            values['done'] = 1023
            values['out2'] = 1023
            state['done_at'] = now
            if state.get('firing') and (not _is_nan(_num(values.get('in'))) or not state.get('trigger_wired')):
                _pulse_init_timer(values, state, now)


def _pulse_init_timer(values, state, now):
    import random
    state['timer_start'] = now
    if values.get('randTime'):
        lo = _num(values.get('randTimeLow'), 750.0)
        hi = _num(values.get('randTimeHigh'), 2000.0)
        values['timerLength'] = lo + random.random() * (hi - lo)
    if values.get('randOut'):
        lo = _num(values.get('randLow'), 0.0)
        hi = _num(values.get('randHigh'), 1023.0)
        values['pulseHigh'] = lo + random.random() * (hi - lo + 1)


# Tween.js's DONE_MS.
TWEEN_DONE_HOLD_S = 0.2


def _eval_tween(values, state, now):
    """The trigger port (field inTrigger - 'start' is the start value)
    plays start -> end on its rising edge and keeps playing when it
    falls; 'in' plays only while held. next (field done, outlet out2)
    pulses 1023 for TWEEN_DONE_HOLD_S when a tween reaches its end
    value - not on a cancel, the return move, or with loop on, where
    it plays back and forth (start to end, end to start) instead, and
    a trigger stops it where it is (the next one carries on from
    there, the same way) - as Tween.js does since 2026-12-17."""
    if _num(values.get('done'), 0.0) != 0 and now - state.get('done_at', 0) >= TWEEN_DONE_HOLD_S:
        values['done'] = 0
    values.setdefault('done', 0)

    threshold = _num(values.get('threshold'), 512.0)
    in_value = _num(values.get('in'))
    last_input = state.get('last_input', -1.0)

    # The value the patch was saved with isn't an edge - as in NTK,
    # only trigger rising while it runs plays.
    trig = _num(values.get('inTrigger'), 0.0)
    if _is_nan(trig):
        trig = 0.0
    if 'last_trigger' not in state:
        state['last_trigger'] = trig
    if trig >= threshold and state['last_trigger'] < threshold:
        if values.get('loop') and state.get('running') and state.get('tween_forward'):
            state['running'] = False
            duration = max(1.0, _num(values.get('duration'), 2000.0))
            state['paused_t'] = min(1.0, (now - state['tween_start_time']) * 1000.0 / duration)
        elif values.get('loop') and 'paused_t' in state:
            # Carry on: the same move, from as far along as it was.
            duration = max(1.0, _num(values.get('duration'), 2000.0))
            _tween_start(values, state, now, state['tween_from'], state['tween_to'])
            state['tween_start_time'] = now - state.pop('paused_t') * duration / 1000.0
        else:
            _tween_start(values, state, now, _num(values.get('start'), 0.0), _num(values.get('end'), 1023.0))
    state['last_trigger'] = trig

    # Tween.js's onRender: with loop on and nothing wired to in, it
    # plays all the time.
    if values.get('loop') and _is_nan(in_value) and not state.get('autostarted'):
        state['autostarted'] = True
        _tween_start(values, state, now, _num(values.get('start'), 0.0), _num(values.get('end'), 1023.0))

    if not _is_nan(in_value):
        if in_value >= threshold and last_input < threshold:
            state.pop('paused_t', None)
            _tween_start(values, state, now, _num(values.get('start'), 0.0), _num(values.get('end'), 1023.0))
        elif in_value < threshold and last_input >= threshold:
            if values.get('returnToStart'):
                # Back to start in the share of the time that the
                # distance is of the whole move (Tween.js, 2026-12-18).
                start_v = _num(values.get('start'), 0.0)
                end_v = _num(values.get('end'), 1023.0)
                out_v = _num(values.get('output'), 0.0)
                state['tween_scale'] = min(1.0, abs(out_v - start_v) / abs(end_v - start_v)) if end_v != start_v else 0.0
                _tween_start(values, state, now, out_v, start_v, forward=False)
            else:
                state['running'] = False
        state['last_input'] = in_value

    if state.get('running'):
        duration = _num(values.get('duration'), 2000.0)
        if not state.get('tween_forward'):
            duration = duration * state.get('tween_scale', 1.0)
        duration = max(1.0, duration)
        elapsed_ms = (now - state['tween_start_time']) * 1000.0
        t = min(1.0, elapsed_ms / duration)
        eased_t = _ease(values.get('tweenEasing', 'easeInOutQuad'), _num(values.get('gamma'), 2.8), t)
        start = state['tween_from']
        end = state['tween_to']
        values['output'] = start + (end - start) * eased_t
        if t >= 1.0:
            state['running'] = False
            if state.get('tween_forward'):
                if values.get('loop'):
                    # Back and forth: the move just made, the other way.
                    _tween_start(values, state, now, end, start)
                else:
                    values['done'] = 1023
                    state['done_at'] = now
    values['out2'] = values['done']


def _tween_start(values, state, now, from_value, to_value, forward=True):
    state['running'] = True
    state['tween_forward'] = forward
    state['tween_start_time'] = now
    state['tween_from'] = from_value
    state['tween_to'] = to_value


# Sequence.js's DONE_MS.
SEQUENCE_DONE_HOLD_S = 0.2


def _sequence_has_moves(values, seq_index):
    """Sequence.js's hasMoves(): the box has a non-blank line. An empty
    sequence is ignored completely - its inlet neither starts nor
    interrupts anything, and random never picks it."""
    return str(values.get('sequence' + str(seq_index)) or '').strip() != ''


def _sequence_play_start(values, state, now):
    """Sequence.js's playStart(): the start port plays the sequence
    picked in "start plays" ('0'-'3'), or with 'random' one of the
    filled-in sequences other than the one that played last."""
    import random
    pick = str(values.get('startPlays', '0'))
    if pick == 'random':
        filled = [n for n in range(4) if _sequence_has_moves(values, n)]
        if not filled:
            return None
        choices = [n for n in filled if n != state.get('last_played', -1)] or filled
        i = choices[int(random.random() * len(choices)) % len(choices)]
    else:
        try:
            i = int(pick)
        except ValueError:
            i = 0
        if i < 0 or i > 3:
            i = 0
    if not _sequence_has_moves(values, i):
        return None
    _sequence_start_segment(values, state, now, i, 0)
    return i


def _eval_sequence(values, state, now):
    """Simplified vs. Sequence.js: linear per-segment interpolation
    instead of replicating Velocity's default easing (never
    user-configurable for this widget - see module docstring).

    The start port (inStart) plays on its rising edge and keeps playing
    when it falls; the four step inlets play only while held. done
    (outlet out4) pulses 1023 for SEQUENCE_DONE_HOLD_S when a sequence
    without loop plays its last move - not on a cancel or the return
    move."""
    if _num(values.get('done'), 0.0) != 0 and now - state.get('done_at', 0) >= SEQUENCE_DONE_HOLD_S:
        values['done'] = 0
    values.setdefault('done', 0)  # patches saved before the done port

    threshold = _num(values.get('threshold'), 512.0)
    last_ins = state.setdefault('last_ins', [-1.0, -1.0, -1.0, -1.0])
    active_seq = state.get('active_seq')

    # The value the patch was saved with isn't an edge - as in NTK,
    # only start rising while it runs plays.
    start = _num(values.get('inStart'), 0.0)
    if 'last_start' not in state:
        state['last_start'] = start
    if start >= threshold and state['last_start'] < threshold:
        started = _sequence_play_start(values, state, now)
        if started is not None:
            active_seq = started
    state['last_start'] = start

    for i in range(4):
        v = _num(values.get('in' + str(i)))
        if v == last_ins[i]:
            continue
        if v >= threshold and last_ins[i] < threshold and _sequence_has_moves(values, i):
            _sequence_start_segment(values, state, now, i, 0)
            active_seq = i
        elif v < threshold and last_ins[i] >= threshold and i == active_seq:
            if values.get('returnToStart' + str(i), True):
                _sequence_return(values, state, now, i)
            else:
                state['running'] = False
        last_ins[i] = v
    state['active_seq'] = active_seq

    if state.get('running'):
        _sequence_tick(values, state, now)
    values['out4'] = values['done']


def _parse_sequence_steps(text):
    steps = []
    for line in str(text).replace('\r\n', '\n').replace('\r', '\n').split('\n'):
        parts = line.split(',')
        if len(parts) >= 3:
            try:
                steps.append((_num(parts[0]), _num(parts[1]), max(1.0, _num(parts[2]))))
            except (TypeError, ValueError):
                pass
    return steps


def _sequence_start_segment(values, state, now, seq_index, step_index):
    steps = _parse_sequence_steps(values.get('sequence' + str(seq_index), ''))
    if not steps:
        return
    state['seq_steps'] = steps
    state['seq_index'] = seq_index
    state['seq_step'] = step_index
    state['seq_step_start'] = now
    state['running'] = True
    state['returning'] = False
    state['last_played'] = seq_index
    state['send_to'] = values.get('sendTo' + str(seq_index), 'output0')


def _sequence_tick(values, state, now):
    steps = state.get('seq_steps') or []
    step_i = state.get('seq_step', 0)
    if step_i >= len(steps):
        state['running'] = False
        return
    start, end, duration = steps[step_i]
    elapsed_ms = (now - state['seq_step_start']) * 1000.0
    t = min(1.0, elapsed_ms / duration)
    values[state.get('send_to', 'output0')] = start + (end - start) * t
    if t >= 1.0:
        next_step = step_i + 1
        if next_step >= len(steps):
            seq_index = state.get('seq_index', 0)
            if state.get('returning'):
                # The return move plays once, and isn't the sequence
                # finishing.
                state['running'] = False
                state['returning'] = False
            elif values.get('loop' + str(seq_index), False):
                state['seq_step'] = 0
                state['seq_step_start'] = now
            else:
                state['running'] = False
                values['done'] = 1023
                state['done_at'] = now
        else:
            state['seq_step'] = next_step
            state['seq_step_start'] = now


def _sequence_return(values, state, now, seq_index):
    duration = max(1.0, _num(values.get('duration' + str(seq_index)), 1000.0))
    end = _num(values.get('start' + str(seq_index)), 0.0)
    start = _num(values.get('output0'), 0.0)
    state['seq_steps'] = [(start, end, duration)]
    state['seq_index'] = seq_index
    state['seq_step'] = 0
    state['seq_step_start'] = now
    state['running'] = True
    state['returning'] = True
    state['send_to'] = 'output0'


def _eval_data(values, state, now):
    if not state.get('built'):
        _data_build_database(values, state)
        _data_set_order(values, state)
        state['built'] = True

    in_trigger = values.get('inTrigger')
    if in_trigger != state.get('last_trigger'):
        state['last_trigger'] = in_trigger
        input_value = _num(in_trigger, 0.0)
        lo = _num(values.get('rangeMin'), 512.0)
        hi = _num(values.get('rangeMax'), 1023.0) + 1
        segments = max(1, int(_num(values.get('segments'), 1.0)))
        segment_size = (hi - lo) / segments if segments else 1
        segment = int((input_value - lo) / segment_size) if segment_size else 0
        if 0 <= segment < segments and segment != state.get('last_segment'):
            _data_next_element(values, state)
        state['last_segment'] = segment

    # The header trigger (inStep): the next item on each rise past 512.
    step = _num(values.get('inStep'), 0.0)
    if state.get('last_step', 0.0) < 512 <= step:
        _data_next_element(values, state)
    state['last_step'] = step

    in_index = values.get('inIndex')
    if in_index != state.get('last_index') and in_index is not None:
        state['last_index'] = in_index
        _data_index_element(values, state, int(_num(in_index, 0.0)))


def _data_build_database(values, state):
    if values.get('dataType', 'text') == 'text':
        delimiter = values.get('delimiter', ',')
        if delimiter == '\\n':
            delimiter = '\n'
        text = str(values.get('database', '')).replace('\r\n', '\n').replace('\r', '\n')
        state['elements'] = text.split(delimiter)
    else:
        lo = int(_num(values.get('numericMin'), 0.0))
        hi = int(_num(values.get('numericMax'), 1023.0))
        state['elements'] = list(range(lo, hi + 1))


def _data_set_order(values, state):
    import random
    elements = state.get('elements', [])
    order = list(range(len(elements)))
    mode = values.get('orderType', 'ordered')
    if mode == 'reverse':
        order.reverse()
    elif mode == 'randomFull':
        random.shuffle(order)
    elif mode in ('randomNoRepeat', 'randomAny'):
        # matches Data.js's randomize(): pick a fresh random draw per slot
        # from the ORIGINAL order, re-drawing on a repeat only in the
        # no-repeat case.
        src = list(order)
        new_order = [random.choice(src)]
        for _ in range(1, len(src)):
            pick = random.choice(src)
            if mode == 'randomNoRepeat':
                while src and pick == new_order[-1]:
                    pick = random.choice(src)
            new_order.append(pick)
        order = new_order
    state['element_order'] = order
    state['current_element'] = 0


def _data_next_element(values, state):
    elements = state.get('elements', [])
    order = state.get('element_order', [])
    current = state.get('current_element', 0)
    if not order or not elements:
        return
    element_index = order[current] if current < len(order) else 0
    values['dataOut'] = elements[element_index] if element_index < len(elements) else ''
    current += 1
    if current >= len(elements):
        _data_set_order(values, state)
    else:
        state['current_element'] = current


def _data_index_element(values, state, index):
    order = state.get('element_order', [])
    elements = state.get('elements', [])
    if 0 <= index < len(order):
        element_index = order[index]
        if element_index < len(elements):
            values['dataOut'] = elements[element_index]


def _scene_now_ms():
    # Whole ms from an integer clock: monotonic()'s float (32-bit on the
    # board) loses ms precision after a few hours of uptime.
    try:
        return time.monotonic_ns() // 1000000
    except AttributeError:
        return int(time.monotonic() * 1000)


def _eval_scene(values, state, now):
    """Scene.js on the board: the script parsed by scene_script.py (a
    port of NTK's SceneScript.js, both tested on test/scene-cases.json),
    played from the start inlet's rising edge, idle lines from stop's."""
    import scene_script
    now_ms = _scene_now_ms()
    script = values.get('script') or ''
    threshold = _num(values.get('threshold'), 512.0)
    if state.get('script') != script:
        state['script'] = script
        scene = scene_script.parse(script)
        if not scene['ok']:
            line, message = scene['errors'][0]
            print("standalone_interpreter: Scene", values.get('wid'), "- script error, line %d: %s" % (line, message))
            state['runner'] = None
        else:
            import random
            runner = scene_script.Runner(scene, scene_ease, random.random)
            runner.apply_idle(now_ms)
            state['runner'] = runner
        # The values the patch was saved with aren't an edge - as in
        # NTK, a scene starts when start rises while it runs.
        state['last_start'] = _num(values.get('start'))
        state['last_stop'] = _num(values.get('stop'))
    runner = state['runner']
    if runner is None:
        return

    start = _num(values.get('start'))
    if start >= threshold and not (state['last_start'] >= threshold):
        busy = runner.phase in ('waiting', 'playing')
        if not busy or values.get('restartOnStart'):
            runner.play(now_ms)
        elif values.get('stopOnSecondStart'):
            # Scene.js's option: a second start stops it.
            runner.stop(now_ms)
    elif start < threshold and state['last_start'] >= threshold and values.get('stopOnStartLow'):
        # Scene.js's option: start dropping works like stop.
        runner.stop(now_ms)
    state['last_start'] = start
    stop = _num(values.get('stop'))
    if stop >= threshold and not (state['last_stop'] >= threshold):
        runner.stop(now_ms)
    state['last_stop'] = stop

    runner.tick(now_ms, {'in1': values.get('in1'), 'in2': values.get('in2'), 'threshold': threshold})
    outputs = runner.outputs
    values['out1'] = outputs[0]
    values['out2'] = outputs[1]
    values['out3'] = outputs[2]
    values['out4'] = outputs[3]
    _scene_done(values, state, runner.phase, now)
    _scene_monitor(values, runner, now_ms)


# Scene.js's DONE_MS.
SCENE_DONE_HOLD_S = 0.2

SCENE_PHASE_CODES = {'idle': 0, 'waiting': 1, 'playing': 2, 'stopping': 3, 'ended': 4}


def _scene_monitor(values, runner, now_ms):
    """Where the scene is, for monitor mode - NTK's Scene widget doesn't
    run the scene itself then, so it shows the board's run from these
    (Scene.js's updateMonitoredDisplay): monPhase (SCENE_PHASE_CODES),
    monCue (the cue's index, -1 for none) and monSecs - seconds into
    the cue or idle lines, or while waiting, seconds left before a max
    or a wait gives up (-1 for none). Seconds, not ms: monitor values
    are sent as fixed point, at most 10485.76."""
    phase = runner.phase
    values['monPhase'] = SCENE_PHASE_CODES.get(phase, 0)
    values['monCue'] = runner.cue_index
    if phase == 'waiting':
        until = runner._wait_until
        values['monSecs'] = -1 if until is None else max(0, until - now_ms) / 1000.0
    elif phase in ('playing', 'stopping'):
        values['monSecs'] = max(0, now_ms - runner._cue_start) / 1000.0
    else:
        values['monSecs'] = 0


def _scene_done(values, state, phase, now):
    """Scene.js's checkDone()/pulseDone(): the done port (field 'done',
    outlet out5) goes to 1023 for SCENE_DONE_HOLD_S when a run ends - its
    last cue finished, or it was stopped and its idle lines have played
    ('stopping' still owes the done). Only a run owes one, so the idle
    lines after an ended scene don't send a second."""
    if _num(values.get('done'), 0.0) != 0 and now - state.get('done_at', 0) >= SCENE_DONE_HOLD_S:
        values['done'] = 0
    if phase in ('waiting', 'playing'):
        state['done_owed'] = True
    elif phase != 'stopping' and state.get('done_owed'):
        state['done_owed'] = False
        values['done'] = 1023
        state['done_at'] = now
    values.setdefault('done', 0)
    values['out5'] = values['done']


# ---- Cases (Cases.js) ----
#
# One input tested against a list of rows, each with its own outlet
# 'c' + row id. Same tests, matching and outlet modes as Cases.js; the
# rows come from the saved patch and don't change on the board.

CASES_PULSE_S = 0.2


def _cases_number(v):
    """Cases.js's isNumber(): a real number, or text that is one."""
    if isinstance(v, bool) or v is None:
        return None
    if isinstance(v, (int, float)):
        return None if (v != v or v in (float('inf'), float('-inf'))) else float(v)
    t = str(v).strip()
    if t == '':
        return None
    try:
        n = float(t)
    except ValueError:
        return None
    if n != n or n in (float('inf'), float('-inf')):
        return None
    return n


def _cases_words(text):
    return [w.strip().lower() for w in str(text or '').split(',') if w.strip() != '']


def _cases_numbers(text):
    """Every -?digits(.digits) in text, like Cases.js's range() regex."""
    out, i, t = [], 0, str(text or '')
    n = len(t)
    while i < n:
        j = i
        if t[j] == '-' and j + 1 < n and t[j + 1].isdigit():
            j += 1
        if j < n and t[j].isdigit():
            k = j
            while k < n and t[k].isdigit():
                k += 1
            if k + 1 < n and t[k] == '.' and t[k + 1].isdigit():
                k += 1
                while k < n and t[k].isdigit():
                    k += 1
            out.append(float(t[i:k]))
            i = k
        else:
            i += 1
    return out


def _cases_range(text):
    nums = _cases_numbers(text)
    if len(nums) < 2:
        return None
    return (min(nums[0], nums[1]), max(nums[0], nums[1]))


def _cases_word_char(c):
    return ('a' <= c <= 'z') or ('0' <= c <= '9')


def _cases_contains_word(text, w):
    """w in text as whole words: 'hi' is in 'hi there', not in 'this'."""
    start = 0
    while True:
        i = text.find(w, start)
        if i < 0:
            return False
        before = text[i - 1] if i > 0 else ''
        j = i + len(w)
        after = text[j] if j < len(text) else ''
        if not (before and _cases_word_char(before)) and not (after and _cases_word_char(after)):
            return True
        start = i + 1


def _cases_test_row(row, value):
    """Cases.js's testRow() for a row that isn't otherwise."""
    test = row.get('test')
    text = '' if value is None else str(value).strip().lower()
    n = _cases_number(value)
    v = _cases_number(row.get('value'))
    m = False
    if test == 'gt':
        m = n is not None and v is not None and n > v
    elif test == 'lt':
        m = n is not None and v is not None and n < v
    elif test == 'eq':
        if n is not None and _cases_number(str(row.get('value') or '').strip()) is not None:
            m = n == v
        else:
            m = text != '' and text == str(row.get('value') or '').strip().lower()
    elif test == 'between':
        r = _cases_range(row.get('value'))
        m = r is not None and n is not None and r[0] <= n <= r[1]
    elif text != '':
        ws = _cases_words(row.get('value'))
        if test == 'is':
            m = text in ws
        elif test == 'contains':
            m = any(_cases_contains_word(text, w) for w in ws)
        elif test == 'starts':
            m = any(text.startswith(w) for w in ws)
        elif test == 'ends':
            m = any(text.endswith(w) for w in ws)
    return (not m) if row.get('not') else m


def _cases_matching(values):
    """Cases.js's matchingIds(): the rows that match the input, top
    down - only the first with match 'first'. Nothing for an empty
    input, not even otherwise."""
    value = values.get('in')
    if value is None or str(value).strip() == '':
        return []
    first_only = values.get('match') != 'all'
    ids, any_above = [], False
    for row in values.get('rows') or []:
        if row.get('test') == 'otherwise':
            m = not any_above
        else:
            m = _cases_test_row(row, value)
        if m:
            if not first_only or not any_above:
                ids.append(row.get('id'))
            any_above = True
    return ids


def _cases_apply(values, state, ids, now, fresh):
    """Cases.js's apply(): on/off sets each row's outlet 1023/0; pulse
    sends 1023 for CASES_PULSE_S on rows that have just started
    matching (all matching rows when fresh - a trigger); pass sends the
    input on matching rows and leaves the rest."""
    mode = values.get('mode') or 'onoff'
    before = state.get('applied') or []
    state['applied'] = list(ids)
    value = values.get('in')
    for row in values.get('rows') or []:
        rid = row.get('id')
        field = 'c' + str(rid)
        on = rid in ids
        if mode == 'pulse':
            if on and (fresh or rid not in before):
                values[field] = 1023
                state.setdefault('pulse_until', {})[rid] = now + CASES_PULSE_S
        elif mode == 'pass':
            if on:
                n = _cases_number(value)
                values[field] = n if n is not None else value
        else:
            values[field] = 1023 if on else 0


def _cases_evaluate(values, state, now, fresh=False):
    """Cases.js's evaluate(), with hold: a new set of matching rows has
    to last hold ms before the outlets change."""
    ids = _cases_matching(values)
    key = tuple(ids)
    hold = _num(values.get('hold'), 0.0)
    if _is_nan(hold) or hold < 0:
        hold = 0.0
    pending = state.get('pending')
    if pending:
        if pending[0] == key and not fresh:
            return
        state['pending'] = None
    if not fresh and key == tuple(state.get('applied') or []):
        # Pass-through still follows the input within the same rows.
        if values.get('mode') == 'pass':
            _cases_apply(values, state, ids, now, False)
        return
    if hold > 0:
        state['pending'] = (key, now + hold / 1000.0, fresh)
        return
    _cases_apply(values, state, ids, now, fresh)


def _eval_cases(values, state, now):
    if 'started' not in state:
        # Like Cases.js on a loaded patch: start with every outlet at 0,
        # and the saved input and trigger as the baseline - nothing
        # fires until a new value arrives.
        state['started'] = True
        state['applied'] = []
        state['last_in'] = values.get('in')
        state['last_trigger'] = _num(values.get('inTrigger'), 0.0)
        for row in values.get('rows') or []:
            values['c' + str(row.get('id'))] = 0

    # Pulses that have run their fifth of a second.
    pulse_until = state.get('pulse_until') or {}
    for rid in list(pulse_until):
        if now >= pulse_until[rid]:
            values['c' + str(rid)] = 0
            del pulse_until[rid]

    # Trigger rising past the threshold: test the input once, as a new
    # event (pulse mode pulses the matching rows even if they matched).
    trig = _num(values.get('inTrigger'), 0.0)
    if _is_nan(trig):
        trig = 0.0
    level = _num(values.get('threshold'), 512.0)
    if _is_nan(level):
        level = 512.0
    if state['last_trigger'] < level and trig >= level:
        _cases_evaluate(values, state, now, fresh=True)
    state['last_trigger'] = trig

    # A new input: test it - unless trigger is wired, which then says
    # when to test.
    value = values.get('in')
    if value != state.get('last_in'):
        state['last_in'] = value
        if not state.get('trigger_wired'):
            _cases_evaluate(values, state, now)

    # A hold that has run out.
    pending = state.get('pending')
    if pending and now >= pending[1]:
        state['pending'] = None
        _cases_apply(values, state, _cases_matching(values), now, pending[2])


BESPOKE_EVAL = {
    'Boolean': _eval_boolean,
    'Gate': _eval_gate,
    'Mix': _eval_mix,
    'Splitter': _eval_splitter,
    'Count': _eval_count,
    'Concat': _eval_concat,
    'Pulse': _eval_pulse,
    'Tween': _eval_tween,
    'Sequence': _eval_sequence,
    'Data': _eval_data,
    'Display': _eval_display,
    'Encoder': _eval_encoder,
    'Scene': _eval_scene,
    'Cases': _eval_cases,
}

# outs[].{from,to} per type - what field each type's real computed value
# lives under (matches each widget's own `outs:` array in its .js file).
OUTS_BY_TYPE = {
    'AnalogIn': [('in', 'out')],
    # ('done', 'done'): DigitalIn.js's done header port, set by
    # _digitalin_done after the chain - skipped by the chain itself.
    'DigitalIn': [('in', 'out'), ('done', 'done')],
    'AnalogOut': [('in', 'out')],
    'DigitalOut': [('in', 'out')],
    'Servo': [('in', 'out')],
    'Process': [('in', 'out')],
    'IfThen': [('in', 'out')],
    'Boolean': [('output', 'out1')],
    'Gate': [('output', 'out1')],
    'Mix': [('output', 'out1')],
    'Count': [('output', 'out1'), ('done', 'done')],
    'Concat': [('out1', 'out1')],  # Concat writes out1 directly, no separate internal field
    'Watch': [('in', 'out')],  # passes its input straight through (the list is app-only)
    'Pulse': [('output', 'out1'), ('done', 'out2')],
    'Tween': [('output', 'out1'), ('done', 'out2')],
    'Splitter': [('outA', 'out1'), ('outB', 'out2'), ('outC', 'out3'), ('outD', 'out4')],
    'Sequence': [('output0', 'out0'), ('done', 'out4')],
    'Data': [('dataOut', 'out')],
    'OSCIn': [('in', 'out')],
    'OSCOut': [('in', 'out')],
    'CloudIn': [('in', 'out')],
    'CloudOut': [('in', 'out')],
    # ('delta', 'delta'): the step outlet, set by _eval_encoder itself -
    # listed so monitor_fields reports it, skipped by the chain below.
    'Encoder': [('count', 'out'), ('delta', 'delta')],
    # Set by the dcc step itself - listed for monitor_fields.
    'DCCThrottle': [('speed', 'speed'), ('direction', 'direction'), ('address', 'address')],
    'DCCFunction': [('state', 'state')],
    # Written by _eval_scene itself.
    # monPhase/monCue/monSecs: set by _scene_monitor, for monitor mode.
    'Scene': [('out1', 'out1'), ('out2', 'out2'), ('out3', 'out3'), ('out4', 'out4'), ('out5', 'out5'),
              ('monPhase', 'monPhase'), ('monCue', 'monCue'), ('monSecs', 'monSecs')],
}


def _pin_index_for_dpin(pins, dpin_str):
    """"D<N>" -> self.pins[N] directly - matches StandardFirmataModel.js's
    parseInt(pin.substr(1),10) used for every OUTPUT-capable pin
    (DigitalIn/DigitalOut/Servo/AnalogOut's PWM path) and NTK's own
    "D"+index addressing convention (see addDefaultPins())."""
    try:
        return int(dpin_str[1:])
    except (TypeError, ValueError, IndexError):
        return None


def _pin_index_for_apin(pins, apin_str):
    """"A<N>" -> the pin whose analog_channel == N - NOT index N directly.
    Confirmed against server/modules/nlHardware/StandardFirmataModel.js's
    addDefaultPins(): `new five.Sensor({pin: "A"+reportedPin.analogChannel})`
    - the "A"-prefixed name is built from the device's own reported
    analog CHANNEL, not its pin index. These coincide for A0-A2 (this
    board's D0-D2 dual-purpose pins) but NOT for A3-A5 (the virtual
    accelerometer axes in pins.py, appended after the real D0-D10
    entries at indices 11-13 while keeping channels 3-5) - a direct
    int(s[1:]) index parse would silently read the wrong thing there."""
    try:
        channel = int(apin_str[1:])
    except (TypeError, ValueError, IndexError):
        return None
    for i, pin in enumerate(pins):
        if pin.analog_channel == channel:
            return i
    return None


class StandaloneInterpreter:
    def __init__(self, pin_table, grove_sensor_catalog=None):
        # A dedicated FirmataServer instance, separate from the one
        # run_server() constructs per TCP connection - reuses its pin
        # management (_apply_pin_mode/_handle_analog_write/
        # _handle_report_analog/release_all_pins) directly rather than
        # reimplementing pin claiming, servo pulse-width math, and PWM
        # duty-cycle math a second time. release_hardware() below must be
        # called before a real client connects, so its pin claims don't
        # collide with the per-connection FirmataServer's own.
        self._fs = firmata_server.FirmataServer(pin_table)
        # The same dict as pins.py's, never a copy - and not `or {}`,
        # which swapped an empty one (no sensors at boot) for a new dict:
        # sensors found later by a rescan never showed up here.
        self._grove_catalog = grove_sensor_catalog if grove_sensor_catalog is not None else {}
        self._grove_subscriptions = {}  # wid -> {read, cleanup, min_interval_ms, last_ms}
        # GroveIn widgets whose sensor the board doesn't have (yet) -
        # tick() asks again every GROVE_RETRY_S, so one plugged in later
        # starts reading without a reset.
        self._grove_missing = set()
        self._grove_retry_at = 0.0
        self.widgets = {}      # wid -> {typeID, values, state}
        self.steps = []        # ordered (kind, ...) tuples - see _build_steps()
        self.loaded = False
        self.error = None
        # OSCIn/OSCOut support (see module docstring) - lazily imported
        # (microosc, wifi, socketpool) and only ever touched at all if a
        # loaded patch actually has an osc_in/osc_out step, so a patch
        # with no OSC widgets pays zero cost for any of this.
        self._microosc = None
        self._osc_wifi = None
        self._osc_pool = None
        self._osc_servers = {}  # port -> microosc.OSCServer
        self._osc_clients = {}  # (host, port) -> microosc.OSCClient
        # For OSCOut -> OSCIn loopback on this same board (see
        # _osc_loopback_wid): port -> {address: wid} for every OSCIn in
        # the patch, and this board's own IP once it's known.
        self._osc_in_by_port = {}
        self._osc_my_ip = None
        # CloudIn/CloudOut support (see module docstring) - lazily
        # imported (adafruit_minimqtt, wifi, socketpool, ssl) and only
        # ever touched at all if a loaded patch actually has a cloud_in/
        # cloud_out step, so a patch with no Cloud widgets pays zero
        # cost for any of this.
        self._minimqtt = None
        self._cloud_wifi = None
        self._cloud_pool = None
        self._cloud_ssl_context = None  # only created if some group needs TLS
        self._cloud_clients = {}         # group key -> MQTT.MQTT
        self._cloud_topic_widgets = {}   # group key -> {topic: [wid, ...]} (cloud_in routing)
        self._cloud_last_published = {}  # (group key, topic) -> (value_str, monotonic_time)
        self._cloud_last_received = {}  # (group key, topic) -> (value, monotonic_time) - feedback-loop guard, see the cloud_out step
        self._cloud_groups = {}          # group key -> (password, tls, {topic: [wid, ...]}), connected or not
        self._cloud_links = {}           # group key -> _CloudLink, for the connected ones
        self._cloud_retry = {}           # group key -> [time of the next try, seconds to wait after it]
        # DCC widgets (see module docstring) - withrottle is imported
        # only if a loaded patch has one. _dcc_pool can be set before
        # claim_hardware() to use another socket pool (tests use
        # CPython's socket module).
        self._withrottle = None
        self._dcc_pool = None
        self._dcc_connections = {}  # (host, port) -> withrottle.Connection

    def load(self, patch):
        # The patch-file format (plans/versioning.md): a patch from a
        # newer NTK may mean something this interpreter would get wrong,
        # so it isn't run. No format means 1. Keep PATCH_FORMAT in step
        # with FORMAT in NTK's utils/PatchFormat.js.
        try:
            fmt = int((patch or {}).get('format', 1))
        except (TypeError, ValueError):
            fmt = 1
        if fmt > PATCH_FORMAT:
            self.error = "Patch from a newer NTK (%s, patch format %d; this firmware reads %d) - update the board's firmware" % (
                (patch or {}).get('ntkVersion', '?'), fmt, PATCH_FORMAT)
            self.loaded = False
            return False
        widgets = (patch or {}).get('widgets', [])
        mappings = (patch or {}).get('mappings', [])
        # GroveIn's type was GroveSensor until 2.0.0-alpha.5: a patch
        # pushed by an older NTK still names it that.
        for w in widgets:
            if w.get('typeID') == 'GroveSensor':
                w['typeID'] = 'GroveIn'

        unsupported = [w for w in widgets if w.get('typeID') not in PORTABLE_TYPE_IDS]
        if unsupported:
            self.error = "Unsupported widgets: " + ", ".join(
                "%s (%s)" % (w.get('title', w.get('typeID')), w.get('typeID')) for w in unsupported
            )
            self.loaded = False
            return False

        self.widgets = {}
        for w in widgets:
            self.widgets[w['wid']] = {
                'typeID': w['typeID'],
                'values': dict(w),  # copy every saved field - config AND transient - as starting values
                'state': {},
            }

        self._build_steps(widgets, mappings)
        # Pulse.js's triggerWired(): a cable into the trigger port stops
        # a Pulse with in unwired from free-running.
        for m in mappings:
            wid = m.get('viewWID')
            if wid in self.widgets and (m.get('map') or {}).get('destinationField') == 'inTrigger':
                self.widgets[wid]['state']['trigger_wired'] = True
        self.loaded = True
        self.error = None
        self.print_topology()
        return True

    def _trace_paths(self):
        """Shared path-tracing core for both print_topology() and
        _log_values() - added 2026-09-19 so the two stay in lockstep
        (same paths, same collapsing/loop/unreached rules) instead of
        two independently-maintained implementations drifting apart.
        Built from the same edges _build_steps() already computed
        (self.steps), not a second parse of the raw patch.

        Returns (paths, unreached): paths is a list of lists of
        ('hw', pin_string) / ('w', wid, out_field) tuples - out_field is
        the field whose value flows OUT of that widget into the NEXT
        entry in the path (None for the last widget in a path with no
        further edge - i.e. a dead end with no hw_out). unreached is a
        list of wids no hw_in path reaches at all."""
        hw_in_pin = {}   # wid -> pin string (e.g. "A0")
        hw_out_pin = {}  # wid -> pin string (e.g. "D5")
        outgoing = {}    # wid -> [(dst_wid, src_field), ...]
        for step in self.steps:
            kind = step[0]
            if kind == 'hw_in':
                hw_in_pin[step[1]] = step[2]
            elif kind == 'hw_out':
                hw_out_pin[step[1]] = step[2]
            elif kind == 'grove_in':
                hw_in_pin[step[1]] = "Grove"
            elif kind == 'enc_in':
                values = self.widgets[step[1]]['values']
                hw_in_pin[step[1]] = "%s/%s" % (values.get('pin'), values.get('pinB'))
            elif kind == 'osc_in':
                hw_in_pin[step[1]] = "OSC"
            elif kind == 'osc_out':
                hw_out_pin[step[1]] = "OSC"
            elif kind == 'cloud_in':
                hw_in_pin[step[1]] = "Cloud"
            elif kind == 'cloud_out':
                hw_out_pin[step[1]] = "Cloud"
            elif kind == 'dcc':
                hw_in_pin[step[1]] = "DCC"
            elif kind == 'map':
                _, src_wid, src_field, dst_wid, _dst_field = step
                outgoing.setdefault(src_wid, []).append((dst_wid, src_field))

        def walk(wid, visited):
            # DFS to every leaf - a widget with no further outgoing
            # edges, hardware output or not. Cycle-safe (a patch with a
            # feedback loop just stops re-entering a wid already on this
            # path rather than recursing forever).
            if wid in hw_out_pin:
                yield [('w', wid, None), ('hw', hw_out_pin[wid])]
                return
            nexts = outgoing.get(wid, [])
            if not nexts:
                yield [('w', wid, None)]
                return
            for dst_wid, src_field in nexts:
                if dst_wid in visited:
                    yield [('w', wid, src_field), ('loop', dst_wid)]
                    continue
                for rest in walk(dst_wid, visited | {dst_wid}):
                    yield [('w', wid, src_field)] + rest

        paths = []
        seen = set()
        for wid, pin in hw_in_pin.items():
            for path in walk(wid, {wid}):
                full = [('hw', pin)] + path
                # A widget can have several separate output wires to the
                # same destination (e.g. Splitter's 4 outs all feeding
                # Mix's 4 ins) - each is a real, distinct edge in
                # self.steps. Collapse only exact duplicates (same wids
                # AND same fields throughout), which topology-only
                # rendering can still produce when two DIFFERENT fields
                # happen to look identical once only widget names are
                # shown, but value rendering (which cares about the
                # field) tells them apart correctly on its own.
                key = tuple(full)
                if key not in seen:
                    seen.add(key)
                    paths.append(full)

        # Widgets untouched by any hw_in path (e.g. isolated logic with
        # no live input yet, or a patch with no hardware input at all)
        # still deserve a mention rather than silently vanishing.
        # Full transitive closure, not just one hop.
        reached = set()
        frontier = list(hw_in_pin.keys())
        while frontier:
            wid = frontier.pop()
            if wid in reached:
                continue
            reached.add(wid)
            frontier.extend(dst_wid for dst_wid, _ in outgoing.get(wid, []))
        unreached = [wid for wid in self.widgets if wid not in reached]

        return paths, unreached

    def print_topology(self):
        """Human-readable one-line-per-path summary of the loaded patch,
        e.g. 'A0 -> AnalogIn -> Splitter -> Mix -> Servo -> D5' - added
        2026-09-19 so a patch's actual wiring can be checked from the
        serial console alone, without needing to read the raw JSON or a
        working NTK connection."""
        paths, unreached = self._trace_paths()

        def render_node(node):
            if node[0] == 'hw':
                return node[1]
            if node[0] == 'loop':
                return "(loop back to %s)" % self.widgets[node[1]]['typeID']
            return self.widgets[node[1]]['typeID']

        lines = []
        seen = set()
        for path in paths:
            rendered = " -> ".join(render_node(n) for n in path)
            if rendered not in seen:
                seen.add(rendered)
                lines.append(rendered)
        for wid in unreached:
            lines.append("(unreached) %s" % self.widgets[wid]['typeID'])

        print("standalone patch topology:")
        for line in lines:
            print(" ", line)

    def _map_destination(self, wid, field):
        """A NeoPixel's three inputs are property inputs (prop1-3,
        2026-12-14): each one's menu (neoProperty1-3) says which field it
        sets, as NeoPixel.js's FIELD_MAP does. Cables saved before that
        go straight to 'in' / 'speed' / 'colorHue' and pass through."""
        w = self.widgets.get(wid)
        if w is None or w['typeID'] != 'NeoPixel' or field not in ('prop1', 'prop2', 'prop3'):
            return field
        prop = w['values'].get('neoProperty' + field[4]) or _NEOPIXEL_DEFAULT_PROPS[field]
        return _NEOPIXEL_PROPERTY_FIELDS.get(prop, field)

    def _build_steps(self, widgets, mappings):
        widget_ids = set(self.widgets.keys())

        # widget-to-widget mapping edges only - hardware mappings
        # (modelWID = "type:server:port") don't participate in ordering,
        # they're applied as a direct pin read/write around that one
        # widget's own evaluation step instead.
        edges = {}   # wid -> set(dependency wids)
        w2w_mappings = []
        hw_in_mappings = {}   # wid -> mapping (AnalogIn/DigitalIn)
        hw_out_mappings = {}  # wid -> mapping (AnalogOut/DigitalOut/Servo)
        display_mappings = {}  # wid -> mapping (Display) - no pin, see below
        neopixel_mappings = {}  # wid -> mapping (NeoPixel) - same presence-
                                 # check shape as display_mappings, but
                                 # DOES have a real pin (its own 'pin'
                                 # value field, not destinationField -
                                 # see _build_neopixel_config())
        grove_mappings = {}   # wid -> [mapping, ...] - GroveIn has one per reading
        osc_in_mappings = {}   # wid -> mapping (OSCIn) - just marks "actively mapped", see _claim_osc
        osc_out_mappings = {}  # wid -> mapping (OSCOut)
        cloud_in_mappings = {}   # wid -> mapping (CloudIn) - just marks "actively mapped", see _claim_cloud
        cloud_out_mappings = {}  # wid -> mapping (CloudOut)
        encoder_mappings = {}  # wid -> mapping (Encoder) - presence check;
                               # the pins come from the widget's own
                               # pin/pinB values, see claim_hardware()

        for m in mappings:
            model_wid, view_wid = m.get('modelWID'), m.get('viewWID')
            if model_wid in widget_ids:
                w2w_mappings.append(m)
                edges.setdefault(view_wid, set()).add(model_wid)
            elif view_wid in widget_ids:
                type_id = self.widgets[view_wid]['typeID']
                if type_id in HARDWARE_INPUT_TYPES:
                    hw_in_mappings[view_wid] = m
                elif type_id in HARDWARE_OUTPUT_TYPES:
                    # The pin name "LED" is this board's own LED (D11 on
                    # the XIAO, D24 on the Pico), as NTK resolves it live.
                    dest = m['map'].get('destinationField')
                    if str(dest).upper() == 'LED':
                        m['map']['destinationField'] = firmata_server.status_led_name or 'D11'
                    hw_out_mappings[view_wid] = m
                elif type_id == 'Display':
                    # Marks "actively mapped to a device" same as
                    # osc_in/cloud_in below - the mapping's
                    # destinationField is meaningless here (Display has
                    # no pin), so it's never read, just used as the
                    # presence check.
                    display_mappings[view_wid] = m
                elif type_id == 'NeoPixel':
                    # Same presence-check role as display_mappings
                    # above - the mapping's destinationField is this
                    # widget's pin NAME for cable-rendering/reconnect-
                    # detection bookkeeping only (see NeoPixel.js's own
                    # onModelChange comment), not read here; the real
                    # pin comes from the widget's own 'pin' value
                    # field, resolved in _build_neopixel_config().
                    neopixel_mappings[view_wid] = m
                elif type_id == 'GroveIn':
                    grove_mappings.setdefault(view_wid, []).append(m)
                elif type_id == 'OSCIn':
                    osc_in_mappings[view_wid] = m
                elif type_id == 'OSCOut':
                    osc_out_mappings[view_wid] = m
                elif type_id == 'CloudIn':
                    cloud_in_mappings[view_wid] = m
                elif type_id == 'CloudOut':
                    cloud_out_mappings[view_wid] = m
                elif type_id == 'Encoder':
                    # Any hardware mapping means "connected" - pins come
                    # from the widget's own values. Patches saved before
                    # 2026-10-27 kept only the error mapping (Patcher
                    # saves one hardware mapping per widget).
                    encoder_mappings[view_wid] = m

        # Kahn's algorithm - widgets with no unresolved dependency go
        # first. A cycle (shouldn't happen in a normal patch) just gets
        # its remaining members appended in arbitrary order rather than
        # crashing the whole interpreter over one bad patch.
        remaining = dict((wid, set(deps)) for wid, deps in edges.items())
        for wid in widget_ids:
            remaining.setdefault(wid, set())
        ordered = []
        while remaining:
            ready = [wid for wid, deps in remaining.items() if not deps]
            if not ready:
                ordered.extend(remaining.keys())
                print("standalone_interpreter: mapping cycle detected, evaluation order may be wrong for", list(remaining.keys()))
                break
            for wid in ready:
                ordered.append(wid)
                del remaining[wid]
            for deps in remaining.values():
                deps.difference_update(ready)

        steps = []
        for wid in ordered:
            for m in w2w_mappings:
                if m.get('viewWID') == wid:
                    steps.append(('map', m.get('modelWID'), m['map']['sourceField'], wid, self._map_destination(wid, m['map']['destinationField'])))
            if wid in hw_in_mappings:
                steps.append(('hw_in', wid, hw_in_mappings[wid]['map']['sourceField']))
            if wid in osc_in_mappings:
                # No further config carried on the step itself - _claim_osc
                # reads server/port/messageName straight from the widget's
                # own values (same as GroveIn's grove_in reading
                # values.get('sensor')/values.get('pin') below, rather
                # than from the mapping).
                steps.append(('osc_in', wid))
            if wid in osc_out_mappings:
                steps.append(('osc_out', wid))
            if wid in cloud_in_mappings:
                # No further config carried on the step itself -
                # _claim_cloud reads host/port/username/topic straight
                # from the widget's own values, same as osc_in above.
                steps.append(('cloud_in', wid))
            if wid in cloud_out_mappings:
                steps.append(('cloud_out', wid))
            if wid in encoder_mappings:
                steps.append(('enc_in', wid))
            if wid in grove_mappings:
                # sourceField is "grove-<sensorId>-<readingIndex>" (see
                # GroveIn.js's remapSensor()) - the index is what
                # aligns each mapping with the catalog read function's
                # returned list, not mapping order in the saved JSON.
                reading_map = {}
                for m in grove_mappings[wid]:
                    try:
                        index = int(m['map']['sourceField'].rsplit('-', 1)[1])
                    except (ValueError, IndexError):
                        continue
                    reading_map[index] = m['map']['destinationField']
                steps.append(('grove_in', wid, reading_map))
            steps.append(('eval', wid))
            if self.widgets[wid]['typeID'] in DCC_TYPES:
                # The station address and loco are the widget's own
                # values, so its WiThrottle mapping isn't needed here.
                steps.append(('dcc', wid))
            if wid in hw_out_mappings:
                dest = hw_out_mappings[wid]['map']['destinationField']
                steps.append(('hw_out', wid, dest))
                if self.widgets[wid]['typeID'] == 'AnalogOut':
                    idx = _pin_index_for_dpin(None, dest) if str(dest).upper().startswith('D') else None
                    self.widgets[wid]['values']['onOffPin'] = idx is not None and not self._fs.can_dim(idx)
            if wid in display_mappings:
                steps.append(('display_out', wid))
            if wid in neopixel_mappings:
                steps.append(('neopixel_out', wid))

        self.steps = steps

        # A Display or Concat input with no cable shows nothing
        # (Display.js's inputValue, Concat.js's rebuild) - the saved
        # value is just whatever was last wired in. Nothing can change
        # an unwired input on the board, so emptying it once here is
        # enough.
        unwired_inputs = {'Display': ('in1', 'in2', 'in3', 'in4'),
                          'Concat': ('in1', 'in2', 'in3', 'in4')}
        for wid, w in self.widgets.items():
            fields = unwired_inputs.get(w['typeID'])
            if fields:
                for field in fields:
                    if not self._is_wired(wid, field):
                        w['values'][field] = ''

    def _is_wired(self, wid, field):
        """Is there a widget-to-widget wire actually feeding this
        field right now, as opposed to it just sitting at whatever
        static value the saved patch gave it? Mirrors NeoPixel.js's
        own isWired() (same question, same reason: deciding whether a
        wire should override an equivalent static config field).
        Scans self.steps rather than the raw mappings list since
        that's already exactly the 'map' steps that will actually run
        each tick - cheap enough for a patch's handful of widgets, not
        worth a precomputed index."""
        for step in self.steps:
            if step[0] == 'map' and step[3] == wid and step[4] == field:
                return True
        return False

    def _build_neopixel_config(self, wid, pins):
        """Ports NeoPixel.js's buildConfig()/getEffectiveColorRgb()/
        getEffectiveBrightness() to Python - see NEOPIXEL_REQUEST's
        own comment in firmata_server.py for the config shape this
        has to match. Called every tick (not just once at claim time)
        from tick()'s 'neopixel_out' step, same as hw_out re-reads
        values['out'] every tick - this is where a wired speed/color/
        brightness actually takes effect standalone."""
        values = self.widgets[wid]['values']
        mode = values.get('mode') or 'full'

        rgb = None
        if self._is_wired(wid, 'colorHue'):
            raw = values.get('colorHue')
            hue = _num(raw)
            if isinstance(raw, str) and (raw.strip()[:1] == '#' or _is_nan(hue)):
                # Text from the wire: a color name or hex color. Anything
                # else keeps the color field, as in NeoPixel.js.
                rgb = _color_text_to_rgb(raw)
            else:
                hue = (_num(raw, 0.0) / 1023.0) * 255.0
                rgb = neopixel_output._colorwheel(int(hue))
        if rgb is None:
            rgb = _hex_to_rgb(values.get('color'))

        if self._is_wired(wid, 'brightnessIn'):
            brightness = max(0, min(1023, _num(values.get('brightnessIn'), 0))) / 1023.0
        elif mode != 'vu' and self._is_wired(wid, 'in'):
            in_raw = max(0, min(1023, int(_num(values.get('in'), 0))))
            brightness = in_raw / 1023.0
        else:
            brightness = max(0.0, min(1.0, _num(values.get('brightness'), 100) / 100.0))
        if self._is_wired(wid, 'speedIn'):
            speed = int(round(max(0, min(1023, _num(values.get('speedIn'), 0))) / 1023.0 * 100))
        else:
            speed = int(_num(values.get('speed'), 0))

        return {
            'pin': _pin_index_for_dpin(pins, values.get('pin')),
            'numPixels': max(1, int(_num(values.get('numPixels'), 1))),
            'bpp': 4 if values.get('pixelFormat') == 'RGBW' else 3,
            'mode': mode,
            'speed': speed,
            'color': [rgb[0], rgb[1], rgb[2], 0],
            'brightness': brightness,
            'level': max(0, min(1023, int(_num(values.get('in'), 0)))),
        }

    def claim_hardware(self):
        """Call once before ticking (or again after regaining control
        from a disconnected host client) - claims every pin this loaded
        patch's hardware widgets need, via FirmataServer's own pin-mode
        setup so servo pulse math / PWM duty math / analog scaling all
        come from the same already-verified code path a live Firmata
        connection uses."""
        fs = self._fs
        for step in self.steps:
            if step[0] == 'hw_in':
                _, wid, pin_str = step
                type_id = self.widgets[wid]['typeID']
                if type_id == 'AnalogIn':
                    try:
                        channel = int(pin_str[1:])
                    except (TypeError, ValueError, IndexError):
                        continue
                    fs._handle_report_analog(channel, True)
                elif type_id == 'DigitalIn':
                    idx = _pin_index_for_dpin(fs.pins, pin_str)
                    if idx is not None:
                        # DigitalIn's pull-up option, as live - see the
                        # hw_in step for the inverted reading.
                        mode = firmata_server.PULLUP if self.widgets[wid]['values'].get('pullup', True) is not False else firmata_server.INPUT
                        fs._apply_pin_mode(idx, mode)
                        fs.pins[idx].report = True
            elif step[0] == 'hw_out':
                _, wid, pin_str = step
                type_id = self.widgets[wid]['typeID']
                idx = _pin_index_for_dpin(fs.pins, pin_str)
                if idx is None:
                    continue
                if type_id == 'Servo':
                    # The widget's pulse range - also what the firmware
                    # clamps every pulse to, so 2500us needs it here.
                    pulse = _servo_settings(self.widgets[wid]['values'])[2]
                    fs._handle_servo_config(idx, pulse[0], pulse[1])
                elif type_id == 'AnalogOut':
                    fs._apply_pin_mode(idx, firmata_server.PWM)
                elif type_id == 'DigitalOut':
                    fs._apply_pin_mode(idx, firmata_server.OUTPUT)
            elif step[0] == 'grove_in':
                self._subscribe_grove_sensor(step[1])
            elif step[0] == 'enc_in':
                # Same encoder number the live widget uses (pin A's
                # index), counted by the same code as live - rotaryio, or
                # software decoding on boards that need it.
                w = self.widgets[step[1]]
                pin_a = _pin_index_for_dpin(fs.pins, w['values'].get('pin'))
                pin_b = _pin_index_for_dpin(fs.pins, w['values'].get('pinB'))
                if pin_a is not None and pin_b is not None:
                    fs._attach_encoder(pin_a, pin_a, pin_b)
                # A fresh encoder starts at 0 - its first reading is the
                # new baseline, not a jump from the old one.
                w['state'].pop('last_position', None)
                w['state']['edge_accum'] = 0
        # The client that had the board may have changed the OLED lines,
        # so a Display redraws on its first tick even if its text is the
        # same as before.
        for step in self.steps:
            if step[0] == 'display_out':
                self.widgets[step[1]]['state'].pop('display_last_lines', None)
        self._claim_osc()
        self._claim_cloud()
        self._claim_dcc()

    def _claim_osc(self):
        """Set up MicroOSC receiving/sending for every osc_in/osc_out
        step (see module docstring). Called from claim_hardware() -
        same "call again after regaining control" contract, and same
        reasoning for why: a client that was driving this device may
        have been the one actually reachable at these OSC targets, so
        re-establishing here (not just once at load()) matters the same
        way pin claims do.

        Multiple OSCIn widgets can share one receiving port - grouped
        here by port only (not host:port), since only one real bind
        address exists (the board's own IP) - see module docstring for
        why OSCIn's own `server` field isn't used for binding."""
        osc_in_by_port = {}    # port -> {address: wid}
        osc_out_targets = set()  # (host, port)
        for step in self.steps:
            if step[0] == 'osc_in':
                wid = step[1]
                values = self.widgets[wid]['values']
                port = int(_num(values.get('port'), 9000))
                address = values.get('messageName') or '/ntk/in/1'
                osc_in_by_port.setdefault(port, {})[address] = wid
            elif step[0] == 'osc_out':
                wid = step[1]
                values = self.widgets[wid]['values']
                osc_out_targets.add((_osc_host(values), int(_num(values.get('port'), 9000))))

        # Kept for _osc_loopback_wid - set before any of the early
        # returns below, since loopback needs no network at all.
        self._osc_in_by_port = osc_in_by_port

        if not osc_in_by_port and not osc_out_targets:
            return

        if self._microosc is None:
            try:
                import wifi
                import socketpool
                import microosc
                self._microosc = microosc
                self._osc_pool = socketpool.SocketPool(wifi.radio)
                self._osc_wifi = wifi
            except Exception as e:
                print("standalone_interpreter: OSC setup failed (microosc/wifi/socketpool):", e)
                self._microosc = False  # sentinel: don't retry every claim_hardware() call
                return
        elif self._microosc is False:
            return

        my_ip = str(self._osc_wifi.radio.ipv4_address)
        self._osc_my_ip = my_ip
        for port, addr_map in osc_in_by_port.items():
            dispatch_map = {}
            for address, wid in addr_map.items():
                dispatch_map[address] = self._make_osc_in_handler(wid)
            try:
                self._osc_servers[port] = self._microosc.OSCServer(self._osc_pool, my_ip, port, dispatch_map)
            except Exception as e:
                print("standalone_interpreter: OSC receive on port", port, "failed:", e)

        for host, port in osc_out_targets:
            # Handled in-process, no socket - see _osc_loopback_wid.
            if host in _OSC_LOOPBACK_HOSTS or host == my_ip:
                continue
            try:
                self._osc_clients[(host, port)] = self._microosc.OSCClient(self._osc_pool, host, port)
            except Exception as e:
                print("standalone_interpreter: OSC send target", host, port, "failed:", e)

    def _osc_loopback_wid(self, host, port, address):
        """The OSCIn widget on THIS board that an OSCOut aimed at
        (host, port, address) is really talking to, or None if it's a
        normal send to somewhere else.

        An OSCOut and an OSCIn sharing a port and message is a handy
        self-test loop, and works on the computer running NTK: both
        ends are the same machine, so 127.0.0.1 loops straight back.
        On a standalone board it silently didn't - the OSCIn listens
        on the board's WiFi address only, nothing listens on
        127.0.0.1, and the OSCIn just sat at whatever value it had
        been pushed with (found 2026-10-05: "receiving some random
        fixed value"). Rather than depend on the network stack looping
        a packet back, a send to 127.0.0.1 - or to the board's own
        address - is handed directly to the matching OSCIn. With no
        matching OSCIn it goes nowhere, same as on a computer with
        nothing listening."""
        if host not in _OSC_LOOPBACK_HOSTS and host != self._osc_my_ip:
            return None
        return self._osc_in_by_port.get(port, {}).get(address, False)

    def _make_osc_in_handler(self, wid):
        """One closure per OSCIn widget, used as its dispatch_map entry -
        MicroOSC calls this with the decoded OscMsg when a message for
        this widget's own address arrives. Only the first argument is
        used - matches NTK's convention elsewhere of one value per OSC
        address (see OSCOut.js/OSC.js), not OSC's general multi-arg
        capability."""
        def handler(msg):
            if msg.args:
                self.widgets[wid]['values']['in'] = msg.args[0]
        return handler

    def _subscribe_grove_sensor(self, wid):
        """Subscribe a GroveIn widget's sensor, calling its catalog
        entry's read()/make_read() directly - same reuse-not-reimplement
        approach as the pin methods above, just for
        firmata_server.py's OTHER hardware abstraction (GROVE_SENSOR_CATALOG,
        from pins.py) instead of _Pin. No sysex involved: this interpreter
        is the one thing on this board that can just call these functions
        itself instead of exchanging wire messages about them."""
        values = self.widgets[wid]['values']
        try:
            sensor_id = int(_num(values.get('sensor'), -1))
        except (TypeError, ValueError):
            sensor_id = -1
        entry = self._grove_catalog.get(sensor_id)
        if entry is None and firmata_server.rescan_grove_sensors():
            entry = self._grove_catalog.get(sensor_id)
        if entry is None:
            # Asked again every GROVE_RETRY_S from tick() - see there.
            # Said once, not every retry.
            if wid not in self._grove_missing:
                print("standalone_interpreter: GroveIn", wid, "- sensor", sensor_id, "not on this board; connect it - it's looked for every few seconds")
            self._grove_missing.add(wid)
            return
        self._grove_missing.discard(wid)
        try:
            if entry.get('needs_pin'):
                pin_str = values.get('pin', '')
                idx = _pin_index_for_dpin(self._fs.pins, pin_str)
                if idx is None or self._fs.pins[idx].board_pin is None:
                    print("standalone_interpreter: GroveIn", wid, "- no usable pin", pin_str)
                    return
                # Same reasoning as firmata_server.py's own
                # _handle_grove_sensor_request: make_read() constructs the
                # sensor's own driver directly on this pin, bypassing
                # _apply_pin_mode()/pin.io - release this pin's existing io
                # object first (every pin normally has one after __init__'s
                # _drive_unclaimed_pins_low()) or the driver's own claim
                # collides with it ("pin in use"). Found 2026-09-25.
                self._fs._release_pin_io(self._fs.pins[idx])
                read_fn, cleanup_fn = entry['make_read'](self._fs.pins[idx].board_pin)
            elif entry.get('needs_mode'):
                mode = int(_num(values.get('mode'), 0.0))
                read_fn, cleanup_fn = entry['make_read'](mode)
            else:
                read_fn, cleanup_fn = entry['read'], None
        except Exception as e:
            print("standalone_interpreter: GroveIn", wid, "failed to start:", e)
            return
        self._grove_subscriptions[wid] = {
            'read': read_fn,
            'cleanup': cleanup_fn,
            'min_interval_ms': entry['min_interval_ms'],
            'last_ms': 0,
        }

    def retry_grove_sensors(self):
        """Subscribe every GroveIn whose sensor was missing - after a
        rescan found it ('g' on the console, or tick()'s retry)."""
        for wid in list(self._grove_missing):
            self._subscribe_grove_sensor(wid)

    def release_hardware(self):
        """Call right before a real Firmata client connects, so its own
        fresh FirmataServer instance can claim the same physical pins
        without hitting "pin in use" errors."""
        self._fs.release_all_pins()
        neopixel_output.release()
        for sub in self._grove_subscriptions.values():
            cleanup_fn = sub.get('cleanup')
            if cleanup_fn is not None:
                try:
                    cleanup_fn()
                except Exception:
                    pass
        self._grove_subscriptions = {}
        self._grove_missing = set()
        self._release_osc()
        self._release_cloud()
        self.release_dcc()

    def _release_osc(self):
        """Closes the raw UDP sockets MicroOSC opened - it exposes no
        public close()/deinit() (confirmed via dir() on a real instance,
        hardware-checked 2026-09-23), only a `_sock` attribute, so this
        reaches into that directly rather than leaking a socket (and the
        board's limited count of them) every time control changes hands
        between the interpreter and a real client."""
        for srv in self._osc_servers.values():
            try:
                srv._sock.close()
            except Exception:
                pass
        self._osc_servers = {}
        for cli in self._osc_clients.values():
            try:
                cli._sock.close()
            except Exception:
                pass
        self._osc_clients = {}

    def _claim_cloud(self):
        """Set up MQTT connections for every cloud_in/cloud_out step (see
        module docstring). Called from claim_hardware() - same "call
        again after regaining control" contract _claim_osc() has, and
        the same reasoning: a client that was driving this device may
        have been the one actually reachable at these MQTT brokers.

        Widgets are grouped by (host, port, username) - see
        _cloud_group_key - since a real MQTT connection needs one
        identity; multiple CloudIn/CloudOut widgets sharing a group
        share ONE MQTT.MQTT client and its one TCP connection,
        mirroring CloudModel.js's live-connection sharing. Already-
        connected groups (self._cloud_clients already has the key) are
        left alone - this only attempts NEW connections, so a group
        that failed last time gets retried, but a group that's already
        up doesn't get needlessly torn down and rebuilt. One that can't
        be reached now is tried again from tick()."""
        cloud_in_by_group = {}    # group key -> {topic: [wid, ...]}
        cloud_out_groups = set()  # group key (out widgets just need the connection to exist)
        group_options = {}        # group key -> (password, tls) from the FIRST widget seen in that group
        for step in self.steps:
            if step[0] not in ('cloud_in', 'cloud_out'):
                continue
            wid = step[1]
            values = self.widgets[wid]['values']
            key = _cloud_group_key(values)
            if key not in group_options:
                group_options[key] = (values.get('password') or '', bool(values.get('tls')))
            if step[0] == 'cloud_in':
                topic = values.get('topic') or ''
                if topic:
                    cloud_in_by_group.setdefault(key, {}).setdefault(topic, []).append(wid)
            else:
                cloud_out_groups.add(key)

        all_groups = set(cloud_in_by_group.keys()) | cloud_out_groups
        if not all_groups:
            return

        if self._minimqtt is None:
            try:
                import wifi
                import socketpool
                import adafruit_minimqtt.adafruit_minimqtt as minimqtt
                self._minimqtt = minimqtt
                self._cloud_pool = socketpool.SocketPool(wifi.radio)
                self._cloud_wifi = wifi
            except Exception as e:
                print("standalone_interpreter: Cloud setup failed (adafruit_minimqtt/wifi/socketpool):", e)
                self._minimqtt = False  # sentinel: don't retry every claim_hardware() call
                return
        elif self._minimqtt is False:
            return

        now = time.monotonic()
        for key in all_groups:
            if not key[0] or key in self._cloud_clients:
                continue
            password, tls = group_options.get(key, ('', False))
            self._cloud_groups[key] = (password, tls, cloud_in_by_group.get(key, {}))
            if not self._connect_cloud(key):
                self._cloud_retry[key] = [now + CLOUD_RETRY_FIRST_S, CLOUD_RETRY_FIRST_S * 2]

    def _connect_cloud(self, key):
        """Connect to one group's broker and subscribe its CloudIns.
        Blocks while it tries. True if connected."""
        host, port, username = key
        password, tls, topics = self._cloud_groups[key]
        ssl_context = None
        if tls:
            # Lazily imported and built once, shared by every TLS
            # group - a patch using only plaintext brokers never
            # imports ssl at all (see module docstring on why this
            # matters on a memory-constrained board).
            if self._cloud_ssl_context is None:
                try:
                    import ssl
                    self._cloud_ssl_context = ssl.create_default_context()
                except Exception as e:
                    print("standalone_interpreter: Cloud TLS setup failed for", host, ":", e)
                    return False
            ssl_context = self._cloud_ssl_context

        try:
            client = self._minimqtt.MQTT(
                broker=host,
                port=port,
                username=username or None,
                password=password or None,
                is_ssl=tls,
                socket_pool=self._cloud_pool,
                ssl_context=ssl_context,
                # socket_timeout governs BOTH the connect handshake's
                # internal socket read/write waits AND every later read
                # (confirmed by reading adafruit_minimqtt's own source),
                # which is why _read_cloud only reads when something has
                # arrived. A short value
                # here (an earlier version of this code tried 0.05s)
                # makes connect() fail almost immediately against a
                # real broker over real WiFi+internet latency, since
                # there isn't enough time for the TCP handshake and
                # CONNACK round trip. The library's own default (1s)
                # is used instead.
                # connect_retries=1: this library's own default (5,
                # with exponential backoff up to 32s BETWEEN
                # attempts) would block claim_hardware() itself for
                # a long time against an unreachable broker - a
                # failed connect here just leaves the group
                # unconnected until _retry_cloud's next try, no
                # blocking retry loop.
                socket_timeout=1.0,
                connect_retries=1,
            )
            client.on_message = self._make_cloud_message_handler(key)
            client.connect()
            link = _CloudLink(client, time.monotonic())
        except Exception as e:
            print("standalone_interpreter: Cloud connect failed for", host, ":", port, "-", e)
            return False

        self._cloud_clients[key] = client
        self._cloud_topic_widgets[key] = topics
        self._cloud_links[key] = link
        for topic in topics:
            try:
                client.subscribe(topic)
            except Exception as e:
                print("standalone_interpreter: Cloud subscribe failed for", topic, "-", e)
        return True

    def _poll_cloud(self, now):
        """One look at every broker connection, from tick(). Used to be
        client.loop(timeout=1.0) every 2 s, which waits its whole
        timeout even when nothing arrives: the patch stood still for
        half the time, also with only a CloudOut (2027-01-01)."""
        for key in list(self._cloud_clients):
            try:
                self._read_cloud(key, now)
            except Exception as e:
                print("standalone_interpreter: Cloud connection lost:", key[0], "-", e)
                self._drop_cloud_client(key)
        for key in self._cloud_groups:
            if key not in self._cloud_clients and now >= self._cloud_retry.get(key, (0.0,))[0]:
                self._retry_cloud(key)
                break       # one a tick: a try can take a second or more

    def _read_cloud(self, key, now):
        """Read what has arrived, without waiting for more, and ask the
        broker for a sign of life now and then (without waiting for
        that either - the library's own ping() waits up to 60 s). Raises
        if the connection is gone."""
        client = self._cloud_clients[key]
        link = self._cloud_links[key]
        if not client.is_connected():
            raise OSError("not connected")
        for _ in range(CLOUD_MESSAGES_PER_TICK):
            if not link.poller.poll(0):
                break
            # Readable but empty is how a closed connection looks: the
            # short timeout makes that an error here, not a 10 s wait.
            if client._wait_for_msg(timeout=0.05) is None:
                break
            link.asked_at = None
        if link.asked_at is not None:
            if now - link.asked_at > CLOUD_PING_ANSWER_S:
                raise OSError("no answer")
        elif now - link.pinged_at >= CLOUD_PING_S:
            client._send_bytes(_MQTT_PINGREQ)
            link.pinged_at = link.asked_at = now

    def _retry_cloud(self, key):
        wait = self._cloud_retry.get(key, (0.0, CLOUD_RETRY_FIRST_S))[1]
        if self._connect_cloud(key):
            print("standalone_interpreter: Cloud connected again:", key[0])
            # Each CloudOut sends its value again: one that changed
            # while there was no connection was never sent.
            for step in self.steps:
                if step[0] == 'cloud_out':
                    w = self.widgets[step[1]]
                    if _cloud_group_key(w['values']) == key:
                        w['state'].pop('_cloud_last_sent', None)
        # Counted from after the try, which may have taken a while. Kept
        # when it worked too, in case the connection doesn't last.
        self._cloud_retry[key] = [time.monotonic() + wait, min(wait * 2, CLOUD_RETRY_LONGEST_S)]

    def _make_cloud_message_handler(self, key):
        """One closure per broker connection, used as its on_message
        callback - adafruit_minimqtt calls this with (client, topic,
        message) for ANY subscribed topic on this connection (unlike
        MicroOSC's per-address dispatch_map), so this looks up which
        widget(s) actually want this specific topic itself. message
        arrives already decoded to a str; stored as-is in values['in'] -
        the chain-function caller already wraps every from-field read in
        _num() (see _eval_widget), so a numeric string converts
        correctly there, matching how any other text-valued inlet
        already works."""
        def handler(client, topic, message):
            # Delivered even when it's the echo of this board's own
            # publish. It used to be dropped here (as a feedback-loop
            # guard), which meant a CloudIn on the same feed as a
            # CloudOut in the same patch never showed the values that
            # CloudOut sent - unlike the same patch running live in NTK
            # (found 2026-10-06: the feed updated on Adafruit, the
            # board's own OLED fed from that CloudIn did not). The loop
            # is broken on the PUBLISHING side instead, the way
            # CloudModel.js's set() does it - see the cloud_out step.
            self._cloud_last_received[(key, topic)] = (message, time.monotonic())
            for wid in self._cloud_topic_widgets.get(key, {}).get(topic, []):
                self.widgets[wid]['values']['in'] = message
        return handler

    def _release_cloud(self):
        """Disconnects every MQTT connection this interpreter opened -
        same "give it back before a real client connects" contract
        _release_osc() has."""
        for client in self._cloud_clients.values():
            try:
                if client.is_connected():
                    client.disconnect()
            except Exception:
                pass
        self._cloud_clients = {}
        self._cloud_topic_widgets = {}
        self._cloud_groups = {}
        self._cloud_links = {}
        self._cloud_retry = {}

    def _drop_cloud_client(self, key):
        """Removes a broken connection from self._cloud_clients so tick()
        stops hammering a dead socket every poll/publish - confirmed
        needed 2026-09-24: an Adafruit IO rate-limit block closed the
        connection server-side, and without this every subsequent tick
        kept trying to publish/poll on it, failing with EPIPE (errno 32)
        forever, once per tick, spamming the console. _retry_cloud tries
        again later, not at once: the broker may still be limiting."""
        now = time.monotonic()
        link = self._cloud_links.pop(key, None)
        if key not in self._cloud_retry or (link is not None and now - link.connected_at >= CLOUD_STEADY_S):
            self._cloud_retry[key] = [now + CLOUD_RETRY_FIRST_S, CLOUD_RETRY_FIRST_S * 2]
        client = self._cloud_clients.pop(key, None)
        self._cloud_topic_widgets.pop(key, None)
        if client is not None:
            try:
                client.disconnect()
            except Exception:
                pass

    def _claim_dcc(self):
        """Take each switched-on DCC widget's loco on its station's
        session (see module docstring). The connection itself is made
        from tick(), so a station that's down never holds up the rest
        of claim_hardware()."""
        dcc_wids = [step[1] for step in self.steps if step[0] == 'dcc']
        if not dcc_wids:
            return
        if self._withrottle is None:
            try:
                import withrottle
                self._withrottle = withrottle
                if self._dcc_pool is None:
                    import wifi
                    import socketpool
                    self._dcc_pool = socketpool.SocketPool(wifi.radio)
            except Exception as e:
                print("standalone_interpreter: DCC setup failed (withrottle/wifi/socketpool):", e)
                self._withrottle = False  # sentinel: don't retry every claim_hardware() call
                return
        elif self._withrottle is False:
            return
        wt = self._withrottle

        for wid in dcc_wids:
            w = self.widgets[wid]
            values, state = w['values'], w['state']
            state.pop('dcc', None)
            title = values.get('title') or w['typeID']
            if not values.get('active'):
                continue
            key = wt.loco_key(values.get('loco'))
            host = str(values.get('stationHost') or '').strip()
            port = int(_num(values.get('stationPort'), 2560.0))
            if key is None:
                print("standalone_interpreter:", title, "- the loco address must be 1-10239, not", values.get('loco'))
                continue
            if not host or host.lower() == 'simulated':
                print("standalone_interpreter:", title, "- the simulated station is only in NTK; set the station's address in its more panel")
                continue
            connection = self._dcc_connections.get((host, port))
            if connection is None:
                connection = wt.Connection(self._dcc_pool, host, port, wt.Session(*self._dcc_identity()))
                self._dcc_connections[(host, port)] = connection
            loco = connection.session.want(key, wid)
            wired = set(step[4] for step in self.steps if step[0] == 'map' and step[3] == wid)
            # Inlets start with nothing seen, so a wire's first value
            # counts - as the live widget's first value from a cable.
            state['dcc'] = {'connection': connection, 'key': key, 'wired': wired, 'last': {},
                            'speed_exact': float(loco.speed), 'speed_seq': loco.speed_seq}
            values['address'] = int(key[1:])

    def toggle_dcc_trace(self):
        """Switch printing every line to and from the station on or off
        ('d' on the console). None when the patch has no DCC widget."""
        if not self._withrottle:
            return None
        self._withrottle.trace = not self._withrottle.trace
        return self._withrottle.trace

    def _dcc_identity(self):
        """(name, unique id) this board gives the station - HU is the
        board's MAC, so the station can tell its throttles apart."""
        uid = 'NTK-board'
        try:
            import wifi
            uid = 'NTK-' + ''.join('%02x' % b for b in wifi.radio.mac_address)
        except Exception:
            pass
        name = 'NTK board'
        try:
            import os
            hostname = os.getenv('NTK_MDNS_HOSTNAME')
            if hostname:
                name = 'NTK ' + hostname
        except Exception:
            pass
        return name, uid

    def release_dcc(self):
        """Stop and release every loco and quit each session - before NTK
        takes over the board (NTK then drives with its own session), and
        when the firmware exits (Ctrl-C, see ntk_firmata_main.run()).
        Nothing to do when no session is open."""
        for connection in self._dcc_connections.values():
            try:
                connection.close()
            except Exception as e:
                print("standalone_interpreter: DCC close failed:", e)
        self._dcc_connections = {}
        for w in self.widgets.values():
            w['state'].pop('dcc', None)

    def _dcc_inlet(self, dcc, values, field):
        """A wired inlet's value when it's new since the last tick, else
        None - the live widgets act on a value arriving through a cable,
        not on the same value seen again."""
        if field not in dcc['wired']:
            return None
        value = values.get(field)
        last = dcc['last']
        if field in last and last[field] == value:
            return None
        last[field] = value
        return value

    def _tick_dcc(self, wid, now):
        w = self.widgets[wid]
        dcc = w['state'].get('dcc')
        if dcc is None:
            return
        values = w['values']
        session = dcc['connection'].session
        key = dcc['key']
        loco = session.locos.get(key)
        if loco is None:
            return
        if w['typeID'] == 'DCCThrottle':
            self._tick_dcc_throttle(wid, values, dcc, session, key, loco, now)
        else:
            self._tick_dcc_function(values, dcc, session, key, loco, now)

    def _tick_dcc_throttle(self, wid, values, dcc, session, key, loco, now):
        """DCCThrottle.js's setSpeed()/onLocoReport()/onModelChange().
        The speed is kept as a decimal (speed_exact) so a fractional
        Encoder step (0.5) gives finer control; the station only takes
        whole steps, so the rounded speed is what's sent and output."""
        max_speed = self._withrottle.MAX_SPEED

        def set_speed(value):
            dcc['speed_exact'] = max(0.0, min(float(max_speed), value))
            session.set_speed(key, dcc['speed_exact'], now, wid)

        # Someone else's throttle (or another widget on this loco):
        # follow it, dropping any fraction, so the next step starts from
        # the real speed. This widget's own changes and their echoes
        # don't reset the fraction.
        if loco.speed_seq != dcc['speed_seq']:
            dcc['speed_seq'] = loco.speed_seq
            if loco.speed_by != wid:
                dcc['speed_exact'] = float(loco.speed)

        v = self._dcc_inlet(dcc, values, 'inSpeed')
        if v is not None:
            v = _num(v)
            in_min, in_max = _num(values.get('inMin'), 0.0), _num(values.get('inMax'), float(max_speed))
            if not _is_nan(v) and in_max != in_min:
                set_speed((v - in_min) / (in_max - in_min) * max_speed)
        # Only a new value is a step; an Encoder's step outlet goes back
        # to 0 after each turn, so two turns the same way still count.
        step = self._dcc_inlet(dcc, values, 'inStep')
        if step is not None:
            step = _num(step, 0.0)
            if step and not _is_nan(step):
                set_speed(dcc['speed_exact'] + step)
        d = self._dcc_inlet(dcc, values, 'inDirection')
        if d is not None:
            d = _num(d)
            if not _is_nan(d):
                session.set_direction(key, d > 0.5, now, wid)
        if 'inStop' in dcc['wired']:
            stop = _num(values.get('inStop'), 0.0)
            last_stop = dcc.get('last_stop', 0.0)
            dcc['last_stop'] = stop
            if stop > 0.5 and not last_stop > 0.5:
                dcc['speed_exact'] = 0.0
                session.estop(key, now, wid)

        values['speed'] = loco.speed
        values['direction'] = loco.direction

    def _tick_dcc_function(self, values, dcc, session, key, loco, now):
        """DCCFunction.js: follow (on while the inlet's high) or toggle
        (each rising edge switches); the outlet is the state the station
        reports."""
        fn = _num(values.get('fn'), -1.0)
        fn = int(fn) if 0 <= fn <= 68 and fn == int(fn) else None
        if fn is None:
            return
        state = loco.fns.get(fn, 0)
        if 'in' in dcc['wired']:
            value = _num(values.get('in'), 0.0)
            last = dcc.get('last_in', 0.0)
            dcc['last_in'] = value
            if values.get('toggle'):
                if value > 0.5 and not last > 0.5:
                    session.set_function(key, fn, not state, now)
            elif (value > 0.5) != (last > 0.5):
                session.set_function(key, fn, value > 0.5, now)
        values['state'] = loco.fns.get(fn, 0)

    def tick(self):
        if not self.loaded:
            return
        now = time.monotonic()
        fs = self._fs
        # Polled once per port here, not inside the per-step loop below -
        # several osc_in widgets can share one OSCServer (see _claim_osc),
        # and its dispatch_map callback (_make_osc_in_handler) already
        # writes straight into the relevant widget's values['in'], so the
        # osc_in step itself has nothing further to do at tick time.
        for srv in self._osc_servers.values():
            try:
                srv.poll()
            except Exception as e:
                print("standalone_interpreter: OSC poll failed:", e)
        if self._cloud_groups:
            self._poll_cloud(now)
        # A GroveIn whose sensor wasn't there: look again now and then,
        # the same pace as the live widget's own re-asking.
        if self._grove_missing and now - self._grove_retry_at >= GROVE_RETRY_S:
            self._grove_retry_at = now
            self.retry_grove_sensors()
        # Station reports first, so the dcc steps below see them this tick.
        for connection in self._dcc_connections.values():
            connection.poll(now)
        for step in self.steps:
            kind = step[0]
            if kind == 'map':
                _, src_wid, src_field, dst_wid, dst_field = step
                src = self.widgets.get(src_wid)
                if src is not None:
                    self.widgets[dst_wid]['values'][dst_field] = src['values'].get(src_field)
            elif kind == 'hw_in':
                _, wid, pin_str = step
                w = self.widgets[wid]
                type_id = w['typeID']
                if type_id == 'AnalogIn':
                    idx = _pin_index_for_apin(fs.pins, pin_str)
                    if idx is not None and fs.pins[idx].io is not None:
                        raw16 = fs.pins[idx].io.value
                        w['values']['in'] = raw16 >> 6  # 16-bit -> 10-bit, matches firmata_server.update()
                elif type_id == 'DigitalIn':
                    idx = _pin_index_for_dpin(fs.pins, pin_str)
                    if idx is not None and fs.pins[idx].io is not None:
                        # A pull-up button reads low when pressed - inverted,
                        # so pressed is high, as live.
                        high = bool(fs.pins[idx].io.value) != (w['values'].get('pullup', True) is not False)
                        # 0/1023, as StandardFirmataModel.js sets it live.
                        # Was 0/1: out then never got past 1, so done and a
                        # DigitalOut's 512 threshold never fired standalone.
                        w['values']['in'] = 1023 if high else 0
            elif kind == 'enc_in':
                w = self.widgets[step[1]]
                pin_a = _pin_index_for_dpin(fs.pins, w['values'].get('pin'))
                encoder = fs._encoders.get(pin_a)
                if encoder is not None:
                    # An encoder decoded in software (the XIAO ESP32-C6 -
                    # see firmata_server.py's _SoftwareEncoder) queues its
                    # pin changes in the background; this decodes them.
                    # A no-op for a rotaryio encoder. getattr: an older
                    # firmata_server.py on the board has no poll_encoders.
                    poll = getattr(fs, 'poll_encoders', None)
                    if poll is not None:
                        poll()
                    w['values']['in'] = encoder['io'].position
            elif kind == 'grove_in':
                _, wid, reading_map = step
                sub = self._grove_subscriptions.get(wid)
                if sub is not None:
                    now_ms = now * 1000.0
                    if now_ms - sub['last_ms'] >= sub['min_interval_ms']:
                        sub['last_ms'] = now_ms
                        try:
                            readings = sub['read']()
                        except Exception as e:
                            # A sensor read can legitimately fail transiently
                            # (I2C hiccup, a DHT11 checksum/timing miss) -
                            # matches firmata_server.py's update()'s own
                            # "report it, don't drop anything" handling for
                            # the exact same catalog read functions.
                            print("standalone_interpreter: GroveIn", wid, "read failed:", e)
                            readings = None
                            # Unplugged? Start it afresh once it answers
                            # (firmata_server.forget_grove_sensor) - the
                            # retry in tick() subscribes it again.
                            if firmata_server.forget_grove_sensor(self._grove_catalog, int(_num(self.widgets[wid]['values'].get('sensor'), -1))):
                                cleanup_fn = sub.get('cleanup')
                                if cleanup_fn is not None:
                                    try:
                                        cleanup_fn()
                                    except Exception:
                                        pass
                                self._grove_subscriptions.pop(wid, None)
                                self._grove_missing.add(wid)
                        if readings is not None:
                            values = self.widgets[wid]['values']
                            for index, dst_field in reading_map.items():
                                if index < len(readings):
                                    values[dst_field] = readings[index]
            elif kind == 'eval':
                wid = step[1]
                w = self.widgets[wid]
                self._eval_widget(w, now)
            elif kind == 'dcc':
                self._tick_dcc(step[1], now)
            elif kind == 'hw_out':
                _, wid, pin_str = step
                w = self.widgets[wid]
                idx = _pin_index_for_dpin(fs.pins, pin_str)
                if idx is not None:
                    out_value = w['values'].get('out')
                    if w['typeID'] == 'DigitalOut':
                        if fs.pins[idx].io is not None:
                            fs.pins[idx].io.value = bool(out_value)
                    elif w['typeID'] == 'Servo':
                        # The widget's own 'out' is 0-180 DEGREES (limit180
                        # chain), but _handle_analog_write's SERVO branch
                        # expects a microsecond pulse width directly (see
                        # its own comment in firmata_server.py) - on a live
                        # connection, johnny-five's five.Servo does this
                        # degrees->microseconds conversion host-side before
                        # ever reaching the wire (range:[0,180], default
                        # pwmRange:[600,2400] - confirmed against
                        # node_modules/johnny-five/lib/servo.js and
                        # StandardFirmataModel.js's `new five.Servo(...)`
                        # call, which passes no custom pwmRange). Since the
                        # interpreter skips johnny-five entirely, it has to
                        # do that same conversion itself, or every write
                        # just clamps to the 544us floor and the servo
                        # never moves - which is exactly the historical bug
                        # that comment describes.
                        degrees = max(0.0, min(180.0, _num(out_value, 0.0)))
                        pmin, pmax = _servo_settings(w['values'])[2]
                        pulse_us = int(degrees * (pmax - pmin) / 180.0 + pmin)
                        fs._handle_analog_write(idx, pulse_us)
                    else:
                        fs._handle_analog_write(idx, out_value)
            elif kind == 'display_out':
                # No pin (see _build_steps()'s own comment) - straight to
                # the OLED. Change-detection + a minimum interval,
                # same reasoning as oled_display.py's own set_lines()
                # docstring: each refresh is a real blocking I2C write,
                # and an inlet could in principle be changing every
                # tick, so this avoids flooding the display with
                # redundant/too-frequent writes the way the live-
                # connection path's own debounced send (Display.js/
                # NetworkModel.js) does on that side.
                _, wid = step
                w = self.widgets[wid]
                values = w['values']
                lines = [values.get('line1Text', ''), values.get('line2Text', ''), values.get('line3Text', ''), values.get('line4Text', '')]
                state = w['state']
                if lines != state.get('display_last_lines') and (now - state.get('display_last_sent', 0.0)) >= _DISPLAY_MIN_INTERVAL_S:
                    state['display_last_lines'] = list(lines)
                    state['display_last_sent'] = now
                    oled_display.set_lines(lines)
            elif kind == 'neopixel_out':
                # Unlike display_out above, no change-detection/
                # throttle here - neopixel_output.set_config() is
                # already cheap unless pin/numPixels/bpp actually
                # changed (see its own docstring), and the actual
                # pixel push is independently throttled inside
                # neopixel_output.tick() itself (_MIN_TICK_INTERVAL_S).
                wid = step[1]
                config = self._build_neopixel_config(wid, fs.pins)
                neopixel_output.set_config(fs, config)
                neopixel_output.tick(fs)
            elif kind == 'osc_out':
                wid = step[1]
                w = self.widgets[wid]
                values = w['values']
                out_value = _num(values.get('out'), 0.0)
                # Only send on an actual change, matching the live-
                # connection host-side OSC.js's own sendOSCMessage() -
                # avoids flooding the network with an identical value
                # every tick just because this step runs every tick.
                if w['state'].get('_osc_last_sent') == out_value:
                    continue
                w['state']['_osc_last_sent'] = out_value
                osc_host = _osc_host(values)
                osc_port = int(_num(values.get('port'), 9000))
                address = values.get('messageName') or '/ntk/out/1'
                # roundToInt from SignalChainFunctions.js, applied here
                # (not via CHAIN_TYPES) since it only matters for what
                # actually goes out over the network - see CHAIN_TYPES'
                # own comment on why OSCOut isn't in that set.
                if values.get('valueType') == 'int':
                    args, types = [int(out_value)], ('i',)
                else:
                    args, types = [out_value], ('f',)
                # None = a real network target; a wid = deliver to that
                # OSCIn here; False = loopback with nobody listening.
                loopback_wid = self._osc_loopback_wid(osc_host, osc_port, address)
                if loopback_wid is not None:
                    if loopback_wid is not False:
                        self.widgets[loopback_wid]['values']['in'] = args[0]
                    continue
                client = self._osc_clients.get((osc_host, osc_port))
                if client is None:
                    continue
                try:
                    client.send(self._microosc.OscMsg(address, args, types))
                except Exception as e:
                    print("standalone_interpreter: OSC send failed:", e)
            elif kind == 'cloud_out':
                wid = step[1]
                w = self.widgets[wid]
                values = w['values']
                out_value = _num(values.get('out'), 0.0)
                if w['state'].get('_cloud_last_sent') == out_value:
                    continue
                # sendInterval throttle (field matches CloudOut.js's own,
                # default 2000ms) - NOT the live widget's full averaging/
                # settle-publish behavior (deliberately not ported, see
                # module docstring), just a floor on send rate. Without
                # this, a real ADC's per-tick read noise on AnalogIn (or
                # any other fast-changing source) would publish on
                # nearly every tick - hundreds of times a second - which
                # is exactly what got this device's Adafruit IO account
                # rate-limited during testing (2026-09-24). A tick where
                # the interval hasn't elapsed yet is skipped WITHOUT
                # updating _cloud_last_sent, so the very next tick where
                # enough time has passed re-checks against the CURRENT
                # out_value and sends that - no averaging, just "send
                # the latest value no more often than sendInterval".
                min_interval_s = _num(values.get('sendInterval'), 2000.0) / 1000.0
                last_sent_at = w['state'].get('_cloud_last_sent_at')
                if last_sent_at is not None and (now - last_sent_at) < min_interval_s:
                    continue
                w['state']['_cloud_last_sent'] = out_value
                w['state']['_cloud_last_sent_at'] = now
                topic = values.get('topic') or ''
                if not topic:
                    continue
                key = _cloud_group_key(values)
                client = self._cloud_clients.get(key)
                if client is None or not client.is_connected():
                    continue
                # CloudOut's float / int setting (2026-12-01), as in NTK:
                # int rounds to a whole number, float sends the value as
                # it is. A patch saved before the setting has none and is
                # float, as NTK sends it (this used to always round).
                if values.get('valueType') == 'int':
                    payload = str(int(round(out_value)))
                else:
                    payload = str(out_value)
                # Feedback-loop guard, same rule as CloudModel.js's
                # set(): don't publish a value that has just arrived on
                # this same topic. Without it a CloudIn wired (directly
                # or not) into a CloudOut on the same feed would bounce
                # each value back to the broker forever.
                received = self._cloud_last_received.get((key, topic))
                if received is not None and (now - received[1]) < _CLOUD_ECHO_GUARD_S and _num(received[0], None) == float(payload):
                    continue
                try:
                    client.publish(topic, payload)
                    # Recorded BEFORE any echo could come back, so the
                    # message handler's suppression check (see
                    # _make_cloud_message_handler) is guaranteed to see
                    # this value already in place.
                    self._cloud_last_published[(key, topic)] = (payload, time.monotonic())
                except Exception as e:
                    print("standalone_interpreter: Cloud publish failed:", e)
                    self._drop_cloud_client(key)

    def monitor_fields(self, wid):
        """(field_name, numeric_value) pairs worth reporting to a
        monitoring client for one widget - same "walk the declared
        ins/outs port lists" convention print_values() uses for its
        unreached-widget dump, so this only ever reports real I/O
        fields (out1, in2, ...), never noise like title/offsetLeft/
        deviceType that dict(w) (see load()) also copied in wholesale.
        Non-numeric values (a bool, a string - e.g. IfThen's text-
        comparison mode) are skipped; a monitoring client has no
        concept of anything but numeric widget fields yet.

        Also includes this widget type's own OUTS_BY_TYPE (from, to)
        field names (e.g. AnalogIn's 'in') even with no matching graph
        port - those don't come from another widget's wire, they're
        fed directly by hardware reads/the client's own UI (a source
        widget's raw pin value, a knob drag), so they never appear in
        'ins'/'outs' port lists at all. Skipping them left a source
        widget's in-canvas knob frozen during monitor mode: its numeric
        readout (bound to 'out') updated fine, but nothing ever pushed
        'in', which is what the knob's own visual position is bound to
        - found via hands-on testing 2026-09-21."""
        w = self.widgets[wid]
        values = w['values']
        fields = []
        seen = set()
        for port_list in (values.get('ins'), values.get('outs')):
            for port in port_list or []:
                field = port.get('to')
                if not field or field in seen:
                    continue
                seen.add(field)
                value = values.get(field)
                if isinstance(value, (int, float)) and not isinstance(value, bool):
                    fields.append((field, value))
        for from_field, to_field in OUTS_BY_TYPE.get(w['typeID'], ()):
            for field in (from_field, to_field):
                if not field or field in seen:
                    continue
                seen.add(field)
                value = values.get(field)
                if isinstance(value, (int, float)) and not isinstance(value, bool):
                    fields.append((field, value))
        return fields

    def print_values(self):
        """Periodic serial dump of the patch's live values, in the same
        chain layout as print_topology() (e.g.
        'A0 -> AnalogIn(out=499) -> Splitter(out3=0) -> Mix(out1=61) ->
        Servo(out=61) -> D5') - added 2026-09-19, reworked the same day
        to share _trace_paths() with the topology printer rather than a
        separately-maintained flat per-widget dump, so a value can be
        read in the context of which specific wire it's flowing over
        (a widget with several ports, e.g. Splitter/Mix, only shows the
        one field actually relevant to that particular path)."""
        paths, unreached = self._trace_paths()

        def field_and_value(wid, out_field):
            """(field_name, value) for this widget node, resolving a
            terminal node's field via OUTS_BY_TYPE when the path itself
            carried none - a hw_out widget (Servo/AnalogOut/DigitalOut)
            with no further widget-to-widget edge has no 'map' step to
            have supplied a field name, but its own declared output
            field is exactly what FirmataServer actually writes to the
            pin, so use that instead of showing nothing."""
            field = out_field
            if field is None:
                outs = OUTS_BY_TYPE.get(self.widgets[wid]['typeID'])
                field = outs[0][1] if outs else None
            if field is None:
                return None, None
            return field, self.widgets[wid]['values'].get(field)

        def render(path):
            rendered = []
            carry_value = None  # value flowing INTO the current node
            for node in path:
                if node[0] == 'hw':
                    pin = node[1]
                    rendered.append("%s(%s)" % (pin, carry_value) if carry_value is not None else pin)
                elif node[0] == 'loop':
                    rendered.append("(loop back to %s)" % self.widgets[node[1]]['typeID'])
                else:  # 'w'
                    _, wid, out_field = node
                    type_id = self.widgets[wid]['typeID']
                    field, value = field_and_value(wid, out_field)
                    if field is not None:
                        rendered.append("%s(%s=%s)" % (type_id, field, value))
                    else:
                        rendered.append(type_id)
                    carry_value = value
            return " -> ".join(rendered)

        lines = []
        seen = set()
        for path in paths:
            rendered = render(path)
            if rendered not in seen:
                seen.add(rendered)
                lines.append(rendered)

        for wid in unreached:
            w = self.widgets[wid]
            values = w['values']
            type_id = w['typeID']
            bits = []
            seen_fields = set()
            for port_list in (values.get('ins'), values.get('outs')):
                for port in port_list or []:
                    field = port.get('to')
                    if field and field not in seen_fields:
                        seen_fields.add(field)
                        bits.append("%s=%s" % (field, values.get(field)))
            lines.append("(unreached) %s[%s]" % (type_id, ",".join(bits)))

        print("standalone values:")
        for line in lines:
            print(" ", line)

    def _eval_widget(self, w, now):
        type_id = w['typeID']
        values = w['values']
        state = w['state']
        state['now'] = now

        if type_id in BESPOKE_EVAL:
            BESPOKE_EVAL[type_id](values, state, now)

        if type_id == 'GroveIn':
            # Multiple independent readings (e.g. accelerometer x/y/z)
            # share one scale/invert config but need SEPARATE smoother/
            # easing state each - matches GroveIn.js's own
            # per-axis axisStates. outs[] comes from the saved widget
            # itself (set by GroveIn.js's remapSensor(), a real
            # model attribute), not a hardcoded table - it already
            # describes exactly the {from,to} pairs for whichever sensor
            # is selected.
            axis_states = state.setdefault('axis_state', {})
            chain = CHAIN_FUNCTIONS_BY_TYPE['AnalogIn']
            for pair in values.get('outs') or []:
                from_field, to_field = pair.get('from'), pair.get('to')
                if not from_field or not to_field:
                    continue
                axis_state = axis_states.setdefault(to_field, {})
                axis_state['now'] = now
                values[to_field] = _run_chain(chain, _num(values.get(from_field), 0.0), values, axis_state)
        elif type_id in CHAIN_TYPES:
            chain = CHAIN_FUNCTIONS_BY_TYPE[type_id]
            for from_field, to_field in OUTS_BY_TYPE[type_id]:
                if from_field == to_field:
                    continue  # computed by the type's own eval (Encoder's delta)
                values[to_field] = _run_chain(chain, _num(values.get(from_field), 0.0), values, state)
            if type_id == 'DigitalIn':
                _digitalin_done(values, state, now)
        elif type_id in OUTS_BY_TYPE:
            for from_field, to_field in OUTS_BY_TYPE[type_id]:
                if from_field != to_field:
                    values[to_field] = values.get(from_field)


def load_patch_file(path):
    try:
        with open(path) as f:
            return json.load(f)
    except (OSError, ValueError) as e:
        print("standalone_interpreter: couldn't load", path, ":", e)
        return None
