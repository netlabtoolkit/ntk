"""
A Firmata protocol server, implemented from scratch for CircuitPython.

Scope is deliberately narrow - digital I/O, analog input, PWM output, and
servo output - matching exactly what NTK's AnalogIn/AnalogOut/DigitalIn/
DigitalOut/Servo widgets use. Not implemented: generic I2C/one-wire
passthrough, stepper, string data, serial-passthrough. Instead, one small
custom sysex extension (GROVE_SENSOR_REQUEST/GROVE_SENSOR_REPLY, see
below) lets a NTK GroveIn widget subscribe to specific sensors that
this firmware already knows how to read (see pins.py's
GROVE_SENSOR_CATALOG) using their existing CircuitPython drivers -
deliberately not a generic register-level passthrough, which would mean
reimplementing every sensor's driver logic in JavaScript on the host
instead of reusing the CircuitPython ones already here. Most catalog
entries are I2C sensors sharing the one board.I2C() bus (no pin needed),
but the same mechanism also covers single-wire digital sensors (e.g. a
DHT11) that need to know which GPIO pin they're wired to - see the
"needs_pin" catalog entries below.

Every byte sequence here was checked against server/node_modules/
firmata-io/lib/firmata.js in the NTK repo - the actual host-side parser
this talks to - rather than working from a general memory of the
Firmata spec, since subtle mismatches (wrong resolution byte, wrong
sysex framing) would silently fail to interoperate rather than raising
a clear error.
"""

import os
import time

# Set to True to print every incoming pin-mode/digital/analog-write
# command as it's dispatched - useful when a widget's commands don't
# seem to be reaching a pin the way expected. Left False normally since
# analog writes can arrive at up to ~50/sec per pin and flood the
# console.
DEBUG_WIRE = False

# ---- Firmata wire protocol constants (byte-for-byte match to
# firmata-io's own constants - see module docstring) ----
DIGITAL_MESSAGE = 0x90
ANALOG_MESSAGE = 0xE0
REPORT_ANALOG = 0xC0
REPORT_DIGITAL = 0xD0
SET_PIN_MODE = 0xF4
REPORT_VERSION = 0xF9
SYSTEM_RESET = 0xFF
START_SYSEX = 0xF0
END_SYSEX = 0xF7

ANALOG_MAPPING_QUERY = 0x69
ANALOG_MAPPING_RESPONSE = 0x6A
CAPABILITY_QUERY = 0x6B
CAPABILITY_RESPONSE = 0x6C
PIN_STATE_QUERY = 0x6D
PIN_STATE_RESPONSE = 0x6E
EXTENDED_ANALOG = 0x6F
SERVO_CONFIG = 0x70
SAMPLING_INTERVAL = 0x7A
QUERY_FIRMWARE = 0x79
STRING_DATA = 0x71

# Rotary encoders - the standard ConfigurableFirmata "EncoderFirmata"
# extension, not a custom one, so an Arduino running ConfigurableFirmata
# speaks the same protocol to NTK's Encoder widget. Counting happens
# here on the device (rotaryio, a hardware pulse counter on ESP32) -
# polling two digital pins over WiFi would miss most steps.
#   attach:  F0 61 00 enc pinA pinB F7
#   report:  F0 61 01 enc F7
#   reset:   F0 61 03 enc F7
#   auto:    F0 61 04 0|1 F7
#   detach:  F0 61 05 enc F7
#   reply:   F0 61 [enc | sign<<6] b0 b1 b2 b3 F7  (abs position, 7 bits per byte, LSB first)
# Positions are raw quadrature edges (ConfigurableFirmata's convention
# too) - the widget converts edges to clicks. One deliberate
# difference: with auto-report on, ConfigurableFirmata
# sends every encoder's position every sampling interval; this sends
# one only when it changed (plus once on attach), to keep WiFi traffic
# down. Errors (e.g. a pin pair rotaryio rejects) go out as a standard
# STRING_DATA message "ENCODER_ERROR <enc> <reason>".
ENCODER_DATA = 0x61
ENCODER_ATTACH = 0x00
ENCODER_REPORT_POSITION = 0x01
ENCODER_REPORT_POSITIONS = 0x02
ENCODER_RESET_POSITION = 0x03
ENCODER_REPORT_AUTO = 0x04
ENCODER_DETACH = 0x05

# Custom sysex extension (not part of the Firmata spec) - from the
# range Firmata reserves for user-defined commands (0x01-0x0F), since
# every other sysex ID above is a real standard Firmata code. Lets a
# GroveIn widget subscribe to one of pins.py's GROVE_SENSOR_CATALOG
# entries and receive its readings, without a generic I2C passthrough -
# see the module docstring for why.
GROVE_SENSOR_REQUEST = 0x01  # host -> device
GROVE_SENSOR_REPLY = 0x02  # device -> host

GROVE_SUBSCRIBE = 1
GROVE_UNSUBSCRIBE = 2

GROVE_READINGS = 1
GROVE_STATUS = 2

GROVE_STATUS_OK = 1
GROVE_STATUS_ERROR = 2

# Looks for Grove sensors plugged in after boot - pins.py's
# scan_grove_sensors(), set by ntk_firmata_main.py (None: nothing to
# look for). Called when a client, or the standalone interpreter, asks
# for a sensor the board hasn't found; it adds what it finds to the
# same GROVE_SENSOR_CATALOG dict every FirmataServer holds. A GroveIn
# asks again every 6 s while its sensor is missing, so that's how often
# this runs then. Returns the names it found.
grove_rescan = None

# The board's own LED (board.LED), which the firmware normally uses as
# its status light. Set by ntk_firmata_main.py: status_led_pin is that
# pin, status_led_release() stops the status light and frees the pin,
# status_led_reclaim() takes it back. A pin-table entry for this pin is
# left to the status light until a widget actually asks for it (a pin
# mode other than ANALOG/IGNORE); it goes back to the status light when
# the widget's connection or standalone patch lets go of its pins. The
# XIAO's LED lights when its pin is LOW, so a widget's output is
# inverted - on/1023 lights it, as on any other pin; the Pico W's lights
# when HIGH (status_led_active_low False). All None on a board without
# a status LED in its pin table.
status_led_pin = None
# That pin's name in NTK's pin field ("D11" on the XIAO, "D24" on the
# Pico 2 W). Sent to NTK with the firmware name and the status reply,
# so a new AnalogOut or DigitalOut starts on this board's own LED
# (Phil, 2026-12-20).
status_led_name = None
# False when the board LED can't be dimmed (the Pico W's, on the WiFi
# chip). The capability report then leaves PWM and SERVO off that pin,
# so NTK's AnalogOut switches it on at the middle of its range instead
# of dimming it, without gamma (Phil, 2026-12-21).
status_led_dimmable = True
status_led_release = None
status_led_reclaim = None
status_led_active_low = True


class _OnOffPWM:
    """PWMOut stand-in for a board LED that can't be dimmed - the Pico
    W's is on the WiFi chip, which has no PWM. Half brightness and
    above lights it; below, it's off."""

    def __init__(self, io):
        self._io = io
        self._duty = 0

    @property
    def duty_cycle(self):
        return self._duty

    @duty_cycle.setter
    def duty_cycle(self, duty):
        self._duty = duty
        self._io.value = duty >= 32768

    def deinit(self):
        self._io.deinit()


class _ActiveLowOut:
    """A digital output that is on when its pin is LOW - the board LED.
    Same value/deinit as digitalio, so every path that writes .value
    (live and standalone) lights it the right way round."""

    def __init__(self, io):
        self._io = io

    @property
    def value(self):
        return not self._io.value

    @value.setter
    def value(self, on):
        self._io.value = not on

    def deinit(self):
        self._io.deinit()


class _ActiveLowPWM:
    """PWMOut for an active-LOW LED: a higher duty_cycle is brighter."""

    def __init__(self, io):
        self._io = io

    @property
    def duty_cycle(self):
        return 65535 - self._io.duty_cycle

    @duty_cycle.setter
    def duty_cycle(self, duty):
        self._io.duty_cycle = 65535 - duty

    def deinit(self):
        self._io.deinit()


def forget_grove_sensor(catalog, sensor_id):
    """A sensor whose read failed: if a rescan can find it again (pins.py
    marks those "rescan"), drop it from the catalog, so the next ask -
    GroveIn's every 6 s, or the interpreter's retry - finds it and sets
    it up afresh. Without this a sensor unplugged and plugged back in
    kept its old driver object, set up for a chip that had since lost
    power (2026-12-19). Returns True if it was dropped."""
    entry = catalog.get(sensor_id)
    if entry is None or not entry.get("rescan"):
        return False
    del catalog[sensor_id]
    return True


def rescan_grove_sensors():
    """Run grove_rescan, if there is one, and say what it found."""
    if grove_rescan is None:
        return []
    found = grove_rescan()
    if found:
        print("Grove sensor plugged in:", ", ".join(found))
    return found

# Custom sysex extension for standalone-interpreter monitoring (see
# plans/standalone-patch-export.md) - lets a client watch a running
# standalone patch's live widget values without taking over from it
# (the normal explicit-handoff behavior - see run_server()'s own
# comments). Same reserved user-defined range as the Grove ones above,
# next free IDs after them.
STANDALONE_MONITOR_REQUEST = 0x03  # host -> device, sent right after connecting
STANDALONE_MONITOR_REPLY = 0x04  # device -> host, one message per widget per push

# Custom sysex extension for pushing/pulling the whole standalone patch
# over the SAME live connection NTK already has open for normal control
# (see plans/standalone-patch-export.md's "Push/Pull standalone patch"
# section) - next free IDs after the two pairs above. Handling actually
# lives in ntk_firmata_main.py's run_server() loop, not here - writing
# standalone_patch.json and resetting the board are system-level
# concerns outside what FirmataServer otherwise does (pins/sensors).
# This class only decodes the request and exposes it via a flag/field
# for that loop to notice and act on, same separation of concerns as
# STANDALONE_MONITOR_REQUEST's monitor_requested flag above.
PUSH_PATCH_REQUEST = 0x05  # host -> device, patch JSON as a standard Firmata string payload
PUSH_PATCH_REPLY = 0x06  # device -> host, ack or error
PULL_PATCH_REQUEST = 0x07  # host -> device, empty payload
PULL_PATCH_REPLY = 0x08  # device -> host, patch JSON, or PULL_PATCH_NONE if the device has none

PUSH_PATCH_OK = 1
PUSH_PATCH_ERROR = 2
PULL_PATCH_FOUND = 1
PULL_PATCH_NONE = 2

# For when standalone_patch.json was written some OTHER way than a
# normal PUSH_PATCH_REQUEST over this connection - specifically NTK's
# local-CIRCUITPY-mount Push fallback (StandardFirmataModel.js, macOS
# only), which writes the file directly through the host filesystem
# with no signal to the device at all otherwise. Empty payload, same
# shape as PULL_PATCH_REQUEST - just tells the device "re-read and
# reload whatever's on disk now." Added 2026-09-25 alongside making
# PUSH_PATCH_REQUEST itself reload in place instead of rebooting (see
# ntk_firmata_main.py's _load_standalone_patch()).
RELOAD_STANDALONE_REQUEST = 0x09  # host -> device, empty payload
RELOAD_STANDALONE_REPLY = 0x0A  # device -> host, ack or error

RELOAD_STANDALONE_OK = 1
RELOAD_STANDALONE_ERROR = 2

# Custom sysex extension for the Display widget - lets NTK push up to
# three composed text lines to the device's OLED (see oled_display.py's
# set_lines()). Host -> device only, no reply - a failed/no-display
# write is low-stakes (worst case the screen just doesn't update),
# same "silently no-op if absent" convention oled_display.py already
# uses throughout. Payload is a JSON array of strings, encoded as a
# standard Firmata string payload (same shape PUSH_PATCH_REQUEST uses
# for patch JSON). Next free ID after RELOAD_STANDALONE_REPLY.
DISPLAY_TEXT_REQUEST = 0x0B  # host -> device, JSON array of strings

# Lightweight "is anything already running on this device" probe -
# added 2026-09-30 after a real, confusing debugging session where a
# standalone patch was left loaded on a device and nobody in NTK could
# tell before connecting for real. Same early-peek pattern as
# STANDALONE_MONITOR_REQUEST (see run_server()'s _peek_for_special_
# request()), but unlike that one, this works even with no standalone
# patch loaded, and never touches hardware or releases anything - it's
# purely a status snapshot, answered once, connection then closed by
# the host. Deliberately does NOT report "controlled"/"monitored" -
# those mean some OTHER connection already holds the device's single
# connection slot, so a status probe can't even get through to ask
# (see the design discussion this was built from - NTK's own banner/
# widget state already covers those cases when NTK itself is that
# other connection).
DEVICE_STATUS_REQUEST = 0x0C  # host -> device, sent right after connecting, empty payload
DEVICE_STATUS_REPLY = 0x0D  # device -> host, status byte (DEVICE_STATUS_WAITING or DEVICE_STATUS_STANDALONE), then the board LED's pin name

DEVICE_STATUS_WAITING = 1  # no standalone patch loaded
DEVICE_STATUS_STANDALONE = 2  # a standalone patch is loaded (running or paused)

# Custom sysex extension for the NeoPixel widget - lets NTK configure
# an addressable LED strip's pin/pixel-count/format/mode/speed/color/
# brightness (and, in "vu" mode, a live meter level) in one message.
# Host -> device only, no reply - same low-stakes "a failed/absent
# strip just doesn't light up" rationale DISPLAY_TEXT_REQUEST already
# uses. Payload is a JSON object, same byte-pair string encoding
# DISPLAY_TEXT_REQUEST/patch JSON already use. Last free ID in the
# 0x01-0x0F custom range.
NEOPIXEL_REQUEST = 0x0E  # host -> device, JSON object

# NTK sets the board's clock when it connects (board_clock.py,
# plans/board-clock.md). Payload, 7-bit bytes: year (low, high), month,
# day, hour, minute, second, weekday (0 = Monday), then the UTC offset in
# minutes + 8192 (low, high). No reply. The last free ID in the custom
# range - a later setting needs a sub-command scheme. Old firmware
# ignores it.
SET_TIME_REQUEST = 0x0F

# Pin modes - matches board.MODES in firmata-io exactly (these values are
# part of the wire protocol, not an internal implementation detail).
INPUT = 0x00
OUTPUT = 0x01
ANALOG = 0x02
PWM = 0x03
SERVO = 0x04
ENCODER = 0x09
PULLUP = 0x0B
IGNORE = 0x7F

FIRMWARE_NAME = "CircuitPythonFirmata"
# The firmware's build, e.g. "2.0.0-alpha.5 (packaged 2026-12-19)" - set
# by code.py from its own "Firmware build" stamp before the server runs,
# and sent after the name ("CircuitPythonFirmata NTK <build>") so NTK can
# tell when a board's firmware is older than it needs (2026-12-19,
# app/scripts/utils/FirmwareCheck.js). Empty: name only, as before.
FIRMWARE_BUILD = ""
FIRMATA_MAJOR_VERSION = 2
FIRMATA_MINOR_VERSION = 6

DEFAULT_SAMPLING_INTERVAL_MS = 19  # matches firmata-io's own default

SERVO_PWM_FREQUENCY = 50  # standard hobby-servo update rate
SERVO_MIN_PULSE_US_DEFAULT = 544
SERVO_MAX_PULSE_US_DEFAULT = 2400

# Reported to the host via CAPABILITY_RESPONSE, and used here to scale
# CircuitPython's native 16-bit analogio/pwmio values down to match -
# these specific numbers (10-bit ADC, 8-bit PWM) mimic a classic Arduino
# Uno so this behaves exactly like a real Firmata device from NTK's side,
# rather than requiring NTK to know anything about ESP32-specific
# resolutions.
ADC_RESOLUTION_BITS = 10
PWM_RESOLUTION_BITS = 8


def _encode_fixed_point21(value):
    # Fixed-point: x100 for 2 decimal places, then packed as 3x 7-bit
    # bytes LSB-first (21-bit signed range, +/-10485.76). Same encoding
    # _encode_grove_value used (module-level here instead of a
    # FirmataServer method, since standalone-monitor replies are sent
    # over a plain socket with no FirmataServer instance involved - see
    # encode_standalone_monitor_reply below).
    fixed = int(round(value * 100))
    fixed &= 0x1FFFFF  # wrap into 21 bits rather than raise on overflow
    return (fixed & 0x7F, (fixed >> 7) & 0x7F, (fixed >> 14) & 0x7F)


def _encode_sysex_string(s):
    """Encodes a UTF-8 byte string as pairs of 7-bit sysex bytes (each
    raw byte's low 7 bits, then its 8th bit alone) - the same general
    byte-pair-splitting idea real Firmata's STRING_DATA sysex command
    (0x71, not otherwise implemented here - see this file's module
    docstring) uses for its own UTF-16 payloads, applied to raw UTF-8
    bytes instead since that's what a patch JSON actually is. Custom
    protocol between this firmware and NTK's own JS decoder
    (decodeSysexString in StandardFirmataModel.js) - not real Firmata
    STRING_DATA, just borrowing its encoding shape."""
    data = []
    for byte in s.encode("utf-8") if isinstance(s, str) else s:
        data.append(byte & 0x7F)
        data.append((byte >> 7) & 0x7F)
    return data


def _decode_sysex_string(payload):
    """Reverse of _encode_sysex_string."""
    raw = bytearray()
    for i in range(0, len(payload) - 1, 2):
        raw.append((payload[i] | (payload[i + 1] << 7)) & 0xFF)
    return raw.decode("utf-8")


def encode_standalone_monitor_reply(wid, fields):
    """One sysex message reporting a single widget's current field
    values, for a client that asked to monitor a running standalone
    patch (STANDALONE_MONITOR_REQUEST) instead of taking over from it -
    see plans/standalone-patch-export.md. `fields` is an ordered list of
    (field_name, numeric_value) pairs - non-numeric values (e.g. IfThen's
    text-comparison mode) are the caller's responsibility to filter out
    first, not handled here.

    Wire format (all ASCII bytes, since every wid/field name in
    practice is a plain identifier - "n5", "out1", etc. - safely below
    0x80 already, so no 7-bit-pair splitting is needed the way a
    generic UTF-8 string sysex would require):

        START_SYSEX, STANDALONE_MONITOR_REPLY,
        <wid bytes>, 0x00,
        <field count>,
        (<field name bytes>, 0x00, <3-byte fixed-point value>) * field count,
        END_SYSEX
    """
    data = [START_SYSEX, STANDALONE_MONITOR_REPLY]
    data.extend(ord(ch) for ch in wid)
    data.append(0x00)
    data.append(len(fields) & 0x7F)
    for field_name, value in fields:
        data.extend(ord(ch) for ch in field_name)
        data.append(0x00)
        data.extend(_encode_fixed_point21(value))
    data.append(END_SYSEX)
    return bytes(data)


def encode_device_status_reply(status):
    """One sysex message answering DEVICE_STATUS_REQUEST - status is
    DEVICE_STATUS_WAITING or DEVICE_STATUS_STANDALONE, then the board
    LED's pin name in 7-bit ASCII (status_led_name; none if unset).
    Older NTKs read only the status byte."""
    name = (status_led_name or "").encode("ascii", "ignore")
    return bytes([START_SYSEX, DEVICE_STATUS_REPLY, status & 0x7F] + [b & 0x7F for b in name] + [END_SYSEX])


class _Pin:
    """One Firmata pin's live state - which CircuitPython object (if any)
    currently owns the physical pin, its Firmata mode, and cached value."""

    def __init__(self, board_pin, analog_channel=None, virtual_read=None):
        self.board_pin = board_pin  # None for a "virtual" pin - see virtual_read
        self.analog_channel = analog_channel  # None if not analog-capable
        # For a pin with no real board_pin (e.g. one axis of an I2C sensor
        # exposed as if it were an analog input - see pins.py and
        # _VirtualAnalogIn below): a zero-arg function returning a raw
        # 16-bit value (0-65535), called instead of sampling analogio.
        self.virtual_read = virtual_read
        self.mode = None
        self.io = None  # the live digitalio/analogio/pwmio/_VirtualAnalogIn object, or None
        self.report = False
        self.value = 0
        self.servo_min_us = SERVO_MIN_PULSE_US_DEFAULT
        self.servo_max_us = SERVO_MAX_PULSE_US_DEFAULT
        # The first position after a pin becomes a servo is printed on
        # the console, so "servo doesn't move" shows whether NTK's
        # positions are reaching the board at all.
        self.servo_first_write = True
        # The board LED, shared with the status light - see status_led_pin.
        self.status_led = board_pin is not None and board_pin is status_led_pin
        self.status_led_held = False


def _software_encoders_default():
    """Whether encoders are decoded in software (_SoftwareEncoder) on
    this board: on the XIAO ESP32-C6 under CircuitPython 10, whose
    rotaryio doesn't count (fixed in 11 - CircuitPython #11917), or
    as NTK_SOFTWARE_ENCODERS = 1 / 0 in settings.toml says. Decided here,
    not by the caller, so live connections and standalone patches (which
    make their own FirmataServer) both get it."""
    try:
        import os
        value = os.getenv("NTK_SOFTWARE_ENCODERS")
        if value is not None:
            return str(value).strip() not in ("0", "false", "False", "")
        import board
        import sys
        return "c6" in board.board_id.lower() and sys.implementation.version[0] < 11
    except Exception:
        return False


class _SoftwareEncoder:
    """A rotary encoder decoded in Python - same position/deinit as
    rotaryio.IncrementalEncoder(divisor=1). For boards whose rotaryio
    doesn't work: on the XIAO ESP32-C6 (CircuitPython 10.3.1) both pins
    switch but rotaryio's count only ever went 0, 1, 0, 1 - counting one
    pin's edges and taking the other's as a step back (found 2026-11-19).

    keypad scans the two pins in the background every millisecond and
    queues each change in order; poll() decodes the queue. Reading the
    pins from the firmware's own loop didn't work: on the C6 that loop
    only came round every 16-30 ms (its 1 ms sleep lasts a whole 10 ms
    scheduler tick, and WiFi sends add more), while one click's four pin
    changes come within a few ms even on a slow turn - clicks were lost
    turning slowly and on every change of direction.

    Counts every change of either pin, 4 per full cycle, through the
    usual quadrature table. Contact bounce flips one pin back and forth,
    which counts as +1, -1 and cancels out."""

    # Index: previous state << 2 | new state, a state being A << 1 | B.
    _STEPS = (0, -1, 1, 0, 1, 0, 0, -1, -1, 0, 0, 1, 0, 1, -1, 0)

    def __init__(self, pin_a, pin_b):
        import digitalio
        import keypad
        # Where the pins are now: keypad starts out assuming both high
        # ("released") and queues a change for any pin that isn't -
        # counted from a wrong starting state, those would be counts.
        state = 0
        for pin, bit in ((pin_a, 2), (pin_b, 1)):
            io = digitalio.DigitalInOut(pin)
            io.switch_to_input(pull=digitalio.Pull.UP)
            if io.value:
                state |= bit
            io.deinit()
        self._state = state
        self.position = 0
        # Pull-ups like rotaryio's: a bare encoder only ever pulls its
        # pins to ground, so "pressed" is low.
        self._keys = keypad.Keys((pin_a, pin_b), value_when_pressed=False, pull=True,
                                 interval=0.001, max_events=128)
        self._event = keypad.Event()

    def poll(self):
        events = self._keys.events
        ev = self._event
        while events.get_into(ev):
            bit = 2 if ev.key_number == 0 else 1
            state = (self._state & ~bit) if ev.pressed else (self._state | bit)
            self.position += self._STEPS[(self._state << 2) | state]
            self._state = state
        if events.overflowed:
            # 128 changes (32 clicks) queued since the last poll - the
            # firmware was held up through a long fast turn (a standalone
            # patch reads it only 10-30 times a second). Those are lost;
            # carry on.
            events.clear()

    def deinit(self):
        self._keys.deinit()


class _VirtualAnalogIn:
    """Duck-types analogio.AnalogIn's read-only 16-bit `.value` property
    and its deinit(), computed by calling a pin's virtual_read() instead
    of sampling a real ADC - lets update()'s existing ANALOG polling loop
    (and release_all_pins()) treat a sensor-derived reading exactly like a
    real analog pin, with no special-casing anywhere except
    _handle_report_analog, where this gets constructed."""

    def __init__(self, virtual_read):
        self._virtual_read = virtual_read

    @property
    def value(self):
        return self._virtual_read()

    def deinit(self):
        pass  # nothing to release - not a real hardware peripheral


class FirmataServer:
    def __init__(self, pin_table, grove_sensor_catalog=None):
        """pin_table: list of (board_pin_object_or_None, analog_channel_or_None,
        virtual_read_or_None) tuples, in Firmata pin-index order - index 0
        is Firmata pin 0, etc. board_pin is None for a "virtual" pin (see
        pins.py), which must then supply virtual_read instead.

        grove_sensor_catalog: dict of sensor_id -> {"read": fn() -> list
        of floats, "min_interval_ms": int}, see pins.py's
        GROVE_SENSOR_CATALOG - the sensors reachable via
        GROVE_SENSOR_REQUEST/GROVE_SENSOR_REPLY."""
        self.pins = [_Pin(bp, ac, vr) for (bp, ac, vr) in pin_table]
        num_ports = (len(self.pins) + 7) // 8
        self.port_state = [0] * num_ports
        self.sampling_interval_ms = DEFAULT_SAMPLING_INTERVAL_MS
        # Floor for client-requested sampling intervals - set by the
        # board firmware (see set_min_sampling_interval) on boards whose
        # WiFi can't keep up with NTK's 19ms default.
        self.min_sampling_interval_ms = 1
        self._last_report_ms = 0
        self._send = None
        self._rx_buffer = bytearray()
        self._in_sysex = False
        # The same dict as pins.py's, never a copy - and not `or {}`,
        # which swapped an empty one (no sensors at boot) for a new dict:
        # sensors found later by a rescan never showed up here.
        self.grove_sensor_catalog = grove_sensor_catalog if grove_sensor_catalog is not None else {}
        # Grove sensor ids a client has subscribed to, each mapped to
        # when it was last reported so update() can honor that sensor's
        # own min_interval_ms.
        self._grove_subscriptions = {}
        # Set by STANDALONE_MONITOR_REQUEST (see _dispatch_sysex below) -
        # run_server() checks this right after accept(), before deciding
        # whether to release the standalone interpreter's hardware claim,
        # so a monitoring client can watch a running patch without taking
        # over from it. Only meaningful if checked early, in that specific
        # window - this flag has no effect once a connection has already
        # gone through the normal explicit-handoff takeover.
        self.monitor_requested = False
        # Set by PUSH_PATCH_REQUEST/PULL_PATCH_REQUEST (see
        # _dispatch_sysex below) - consumed and reset by
        # ntk_firmata_main.py's run_server() main per-connection loop,
        # which is where the actual file write / reset() / file read
        # happens (system-level concerns outside what this class
        # otherwise does). pending_push_patch holds the decoded JSON
        # string once a push request has fully arrived; pull_patch_requested
        # is a plain flag since a pull request carries no payload.
        self.pending_push_patch = None
        self.pull_patch_requested = False
        # Set by RELOAD_STANDALONE_REQUEST (see _dispatch_sysex below) -
        # same plain-flag shape as pull_patch_requested, since this
        # carries no payload either.
        self.reload_standalone_requested = False
        # Set by DISPLAY_TEXT_REQUEST (see _dispatch_sysex below) - same
        # shape as pending_push_patch (holds the decoded raw string,
        # None until one arrives), consumed/reset by ntk_firmata_main.py's
        # run_server() loop, which is where JSON parsing and the actual
        # oled_display.set_lines() call happen (system-level concern
        # outside what this class otherwise does, same reasoning as
        # pending_push_patch's own comment above).
        self.pending_display_text = None
        # Set by NEOPIXEL_REQUEST (see _dispatch_sysex below) - same
        # shape/reasoning as pending_display_text above (holds the
        # decoded raw JSON string, None until one arrives; JSON parsing
        # and the actual neopixel_output.set_config() call happen in
        # ntk_firmata_main.py's run_server() loop).
        self.pending_neopixel_config = None
        # Attached rotary encoders, keyed by the encoder number the host
        # chose - {"io": rotaryio.IncrementalEncoder, "pins": (a, b),
        # "last": last reported position or None}. See ENCODER_DATA.
        self._encoders = {}
        self._encoder_auto_report = True
        # Decode encoders in Python (_SoftwareEncoder) instead of with
        # rotaryio - see _software_encoders_default.
        self.software_encoders = _software_encoders_default()
        self._software_encoder_list = []

        self._drive_unclaimed_pins_low()

    # ---------------- connection lifecycle ----------------

    def on_connect(self, send):
        """Call once right after a client connects. `send` must be a
        function(bytes) that writes to the socket.

        Deliberately does NOT send REPORT_VERSION proactively. Reading
        server/node_modules/firmata-io/lib/firmata.js directly: its
        Board constructor only ever calls queryFirmware() (which is
        what starts queryCapabilities -> queryAnalogMapping -> the
        "ready" event) from a one-shot 5-second "haven't heard a
        version yet" fallback timer, gated on `versionReceived ===
        false` at that moment. If we answer with our version
        immediately on connect, versionReceived flips true well before
        that timer fires, its guard is false, it does nothing, and
        nothing else in that file ever calls queryFirmware - so
        "ready" (and therefore every widget, which all wait on it)
        never fires, even though the TCP connection looks fine.
        Staying silent lets that 5-second timeout be the thing that
        kicks off the whole handshake, which our REPORT_VERSION byte
        handler in _feed_byte and QUERY_FIRMWARE sysex handler in
        _dispatch_sysex already answer correctly."""
        self._send = send

    def set_min_sampling_interval(self, ms):
        self.min_sampling_interval_ms = max(1, ms)
        self.sampling_interval_ms = max(self.sampling_interval_ms, self.min_sampling_interval_ms)

    # ---------------- incoming byte stream ----------------

    def feed(self, data):
        """Feed raw bytes as they arrive from the socket. Safe to call
        with partial messages split across TCP packets - state persists
        across calls."""
        for byte in data:
            self._feed_byte(byte)

    def _feed_byte(self, byte):
        # Deliberately never mutates self._rx_buffer in place to "empty"
        # it (neither .clear() nor del buf[:] are supported by
        # CircuitPython's bytearray - confirmed on real hardware).
        # Reassigning a fresh bytearray() is the one approach that's
        # universally safe.
        if self._in_sysex:
            self._rx_buffer.append(byte)
            if byte == END_SYSEX:
                payload = bytes(self._rx_buffer[1:-1])
                self._rx_buffer = bytearray()
                self._in_sysex = False
                self._dispatch_sysex(payload)
            return

        if byte == START_SYSEX:
            self._rx_buffer = bytearray([byte])
            self._in_sysex = True
            return

        if byte == REPORT_VERSION:
            self._send_report_version()
            return

        if byte == SYSTEM_RESET:
            self._handle_system_reset()
            return

        if not self._rx_buffer:
            if byte >= 0x80:
                self._rx_buffer = bytearray([byte])
            # else: stray data byte with no command in progress - ignore,
            # a bad read shouldn't be able to wedge the parser forever.
            return

        self._rx_buffer.append(byte)
        expected_len = self._expected_length(self._rx_buffer[0])
        if expected_len and len(self._rx_buffer) >= expected_len:
            command = bytes(self._rx_buffer)
            self._rx_buffer = bytearray()
            self._dispatch_command(command)

    def _expected_length(self, first_byte):
        if first_byte == SET_PIN_MODE:
            return 3
        top = first_byte & 0xF0
        if top == 0x90 or top == 0xE0:  # DIGITAL_MESSAGE, ANALOG_MESSAGE
            return 3
        if top == 0xC0 or top == 0xD0:  # REPORT_ANALOG, REPORT_DIGITAL
            return 2
        return None

    def _dispatch_command(self, buf):
        first = buf[0]
        if first == SET_PIN_MODE:
            if DEBUG_WIRE:
                print("DEBUG SET_PIN_MODE pin", buf[1], "mode", buf[2])
            self._apply_pin_mode(buf[1], buf[2])
            return
        top = first & 0xF0
        if top == 0x90:
            if DEBUG_WIRE:
                print("DEBUG DIGITAL_MESSAGE port", first & 0x0F, "value", buf[1] | (buf[2] << 7))
            self._handle_digital_message(first & 0x0F, buf[1] | (buf[2] << 7))
        elif top == 0xE0:
            if DEBUG_WIRE:
                print("DEBUG ANALOG_MESSAGE(write) pin", first & 0x0F, "value", buf[1] | (buf[2] << 7))
            self._handle_analog_write(first & 0x0F, buf[1] | (buf[2] << 7))
        elif top == 0xC0:
            self._handle_report_analog(first & 0x0F, buf[1])
        elif top == 0xD0:
            self._handle_report_digital(first & 0x0F, buf[1])

    def _dispatch_sysex(self, payload):
        if not payload:
            return
        cmd = payload[0]
        if cmd == QUERY_FIRMWARE:
            self._send_query_firmware_response()
        elif cmd == CAPABILITY_QUERY:
            self._send_capability_response()
        elif cmd == ANALOG_MAPPING_QUERY:
            self._send_analog_mapping_response()
        elif cmd == PIN_STATE_QUERY:
            self._send_pin_state_response(payload[1])
        elif cmd == SERVO_CONFIG:
            pin_index = payload[1]
            min_us = payload[2] | (payload[3] << 7)
            max_us = payload[4] | (payload[5] << 7)
            self._handle_servo_config(pin_index, min_us, max_us)
        elif cmd == EXTENDED_ANALOG:
            pin_index = payload[1]
            value = 0
            for i, b in enumerate(payload[2:]):
                value |= (b & 0x7F) << (7 * i)
            self._handle_analog_write(pin_index, value)
        elif cmd == SAMPLING_INTERVAL:
            interval = payload[1] | (payload[2] << 7)
            self.sampling_interval_ms = max(self.min_sampling_interval_ms, interval)
        elif cmd == GROVE_SENSOR_REQUEST:
            self._handle_grove_sensor_request(payload[1:])
        elif cmd == ENCODER_DATA:
            self._handle_encoder_request(payload[1:])
        elif cmd == STANDALONE_MONITOR_REQUEST:
            self.monitor_requested = True
        elif cmd == PUSH_PATCH_REQUEST:
            try:
                self.pending_push_patch = _decode_sysex_string(payload[1:])
            except Exception as e:
                # Malformed payload (shouldn't happen from NTK's own
                # encoder, but a corrupted send is possible) - report it
                # the same way a device-side write failure would, rather
                # than silently dropping the request with no feedback.
                self.send_push_patch_reply(False, "decode failed: %s" % e)
        elif cmd == PULL_PATCH_REQUEST:
            self.pull_patch_requested = True
        elif cmd == RELOAD_STANDALONE_REQUEST:
            self.reload_standalone_requested = True
        elif cmd == DISPLAY_TEXT_REQUEST:
            try:
                self.pending_display_text = _decode_sysex_string(payload[1:])
            except Exception as e:
                print("DISPLAY_TEXT_REQUEST decode failed:", e)
        elif cmd == NEOPIXEL_REQUEST:
            try:
                self.pending_neopixel_config = _decode_sysex_string(payload[1:])
            except Exception as e:
                print("NEOPIXEL_REQUEST decode failed:", e)
        elif cmd == SET_TIME_REQUEST:
            d = payload[1:]
            if len(d) >= 8:
                try:
                    import board_clock
                    offset = ((d[8] | (d[9] << 7)) - 8192) if len(d) >= 10 else None
                    board_clock.set_from_ntk(d[0] | (d[1] << 7), d[2], d[3], d[4], d[5], d[6], d[7], offset)
                except Exception as e:
                    print("SET_TIME_REQUEST failed:", e)
        # Anything else (generic I2C/string/one-wire/stepper) - out of scope, ignore.

    # ---------------- outgoing responses ----------------

    def _send_report_version(self):
        self._send(bytes([REPORT_VERSION, FIRMATA_MAJOR_VERSION, FIRMATA_MINOR_VERSION]))

    def _send_query_firmware_response(self):
        data = [START_SYSEX, QUERY_FIRMWARE, FIRMATA_MAJOR_VERSION, FIRMATA_MINOR_VERSION]
        name = FIRMWARE_NAME + (" NTK " + FIRMWARE_BUILD if FIRMWARE_BUILD else "")
        # CircuitPython's version, so NTK can say when it's older than the
        # one NTK installs (FirmwareCheck.js). Before [led], which stays last.
        try:
            name += " [cp %s]" % os.uname().release
        except Exception:
            pass
        if status_led_name:
            name += " [led %s]" % status_led_name
        for ch in name:
            code = ord(ch)
            data.append(code & 0x7F)
            data.append((code >> 7) & 0x7F)
        data.append(END_SYSEX)
        self._send(bytes(data))

    def can_dim(self, index):
        """Can this pin be dimmed (PWM)? Not the board LED where
        status_led_dimmable is False."""
        if index is None or index < 0 or index >= len(self.pins):
            return False
        pin = self.pins[index]
        return not (pin.status_led and not status_led_dimmable)

    def _send_capability_response(self):
        data = [START_SYSEX, CAPABILITY_RESPONSE]
        for i, pin in enumerate(self.pins):
            data.append(INPUT)
            data.append(1)
            data.append(OUTPUT)
            data.append(1)
            data.append(PULLUP)
            data.append(1)
            if self.can_dim(i):
                data.append(PWM)
                data.append(PWM_RESOLUTION_BITS)
                data.append(SERVO)
                data.append(14)
            if pin.analog_channel is not None:
                data.append(ANALOG)
                data.append(ADC_RESOLUTION_BITS)
            data.append(0x7F)  # terminates this pin's mode list
        data.append(END_SYSEX)
        self._send(bytes(data))

    def _send_analog_mapping_response(self):
        data = [START_SYSEX, ANALOG_MAPPING_RESPONSE]
        for pin in self.pins:
            data.append(pin.analog_channel if pin.analog_channel is not None else 0x7F)
        data.append(END_SYSEX)
        self._send(bytes(data))

    def _send_pin_state_response(self, pin_index):
        if pin_index < 0 or pin_index >= len(self.pins):
            return
        pin = self.pins[pin_index]
        mode = pin.mode if pin.mode is not None else INPUT
        state = pin.value
        self._send(bytes([
            START_SYSEX, PIN_STATE_RESPONSE, pin_index, mode,
            state & 0x7F, (state >> 7) & 0x7F, (state >> 14) & 0x7F,
            END_SYSEX,
        ]))

    def _send_digital_port(self, port):
        value = self.port_state[port]
        self._send(bytes([DIGITAL_MESSAGE | port, value & 0x7F, (value >> 7) & 0x7F]))

    def _send_analog_value(self, pin_index):
        pin = self.pins[pin_index]
        self._send(bytes([
            ANALOG_MESSAGE | pin.analog_channel,
            pin.value & 0x7F,
            (pin.value >> 7) & 0x7F,
        ]))

    def _encode_grove_value(self, value):
        # +/-10485.76 range comfortably covers anything in
        # GROVE_SENSOR_CATALOG. See _encode_fixed_point21's own comment
        # for the encoding itself.
        return _encode_fixed_point21(value)

    def _send_grove_reading(self, sensor_id, values):
        data = [GROVE_SENSOR_REPLY, GROVE_READINGS, sensor_id & 0x7F, (sensor_id >> 7) & 0x7F, len(values)]
        for value in values:
            data.extend(self._encode_grove_value(value))
        self._send(bytes([START_SYSEX]) + bytes(data) + bytes([END_SYSEX]))

    def _send_grove_status(self, sensor_id, status):
        self._send(bytes([
            START_SYSEX, GROVE_SENSOR_REPLY, GROVE_STATUS,
            sensor_id & 0x7F, (sensor_id >> 7) & 0x7F, status,
            END_SYSEX,
        ]))

    def _send_encoder_position(self, enc_num, position):
        magnitude = abs(int(position))
        self._send(bytes([
            START_SYSEX, ENCODER_DATA,
            (enc_num & 0x3F) | (0x40 if position < 0 else 0),
            magnitude & 0x7F, (magnitude >> 7) & 0x7F,
            (magnitude >> 14) & 0x7F, (magnitude >> 21) & 0x7F,
            END_SYSEX,
        ]))

    def _send_string(self, text):
        # Standard STRING_DATA: each character as two 7-bit bytes.
        data = [START_SYSEX, STRING_DATA]
        for ch in text:
            code = ord(ch)
            data.append(code & 0x7F)
            data.append((code >> 7) & 0x7F)
        data.append(END_SYSEX)
        self._send(bytes(data))

    def send_push_patch_reply(self, ok, error_message=""):
        """Called by ntk_firmata_main.py's run_server() loop once it's
        actually tried to write pending_push_patch to disk. Public (no
        leading underscore), unlike this file's other _send_* helpers -
        called from outside this class, same as release_all_pins()."""
        data = [START_SYSEX, PUSH_PATCH_REPLY, PUSH_PATCH_OK if ok else PUSH_PATCH_ERROR]
        if not ok and error_message:
            data.extend(_encode_sysex_string(error_message))
        data.append(END_SYSEX)
        self._send(bytes(data))

    def send_pull_patch_reply(self, patch):
        """patch: the device's standalone_patch.json as an open binary
        file (or a string), or None if it has none. Called by
        run_server()'s loop once it's actually tried to open the file -
        see send_push_patch_reply's own comment on why this is public.

        Sent in pieces as the file is read: building the whole reply
        first (a list of two ints per byte) took ~100 KB for an ordinary
        patch, which stalled a XIAO ESP32-C6 past its watchdog
        (alpha.6 hardware check, 2026-12-29). Each piece is encoded the
        same way as _encode_sysex_string."""
        if patch is None:
            self._send(bytes([START_SYSEX, PULL_PATCH_REPLY, PULL_PATCH_NONE, END_SYSEX]))
            return
        self._send(bytes([START_SYSEX, PULL_PATCH_REPLY, PULL_PATCH_FOUND]))
        chunk = 512
        raw = bytearray(chunk)
        out = bytearray(chunk * 2)
        if isinstance(patch, str):
            patch = patch.encode("utf-8")
        pos = 0
        while True:
            if isinstance(patch, (bytes, bytearray)):
                n = min(chunk, len(patch) - pos)
                raw[:n] = patch[pos:pos + n]
                pos += n
            else:
                n = patch.readinto(raw)
            if not n:
                break
            for i in range(n):
                b = raw[i]
                out[2 * i] = b & 0x7F
                out[2 * i + 1] = (b >> 7) & 0x7F
            self._send(bytes(out[:2 * n]))
        self._send(bytes([END_SYSEX]))

    def send_reload_standalone_reply(self, ok, error_message=""):
        """Called by ntk_firmata_main.py's run_server() loop once it's
        actually tried to reload standalone_patch.json from disk - same
        shape as send_push_patch_reply's own comment on why this is
        public."""
        data = [START_SYSEX, RELOAD_STANDALONE_REPLY, RELOAD_STANDALONE_OK if ok else RELOAD_STANDALONE_ERROR]
        if not ok and error_message:
            data.extend(_encode_sysex_string(error_message))
        data.append(END_SYSEX)
        self._send(bytes(data))

    # ---------------- pin mode / hardware resource management ----------------

    def _release_pin_io(self, pin):
        # CircuitPython requires a pin's previous digitalio/analogio/pwmio
        # object to be explicitly deinit'd before the same physical pin
        # can be claimed by a new one - unlike Arduino, where pin mode is
        # just a register write.
        if pin.io is not None:
            try:
                pin.io.deinit()
            except Exception:
                pass
            pin.io = None

    def release_all_pins(self):
        """Call this once a connection ends. Each TCP connection gets a
        fresh FirmataServer with no memory of what a previous connection
        claimed - without this, a pin an earlier connection put into
        ANALOG/PWM/SERVO/etc. mode stays claimed at the CircuitPython
        runtime level forever (deinit is never implicit on garbage
        collection here), and the next connection's claim attempt fails
        as "in use" even though nothing is currently using it."""
        for pin in self.pins:
            self._release_pin_io(pin)
            self._return_status_led(pin)

        # A "needs_pin" Grove sensor (e.g. DHT11) claims its pin through
        # its own driver object, not pin.io, so the loop above doesn't
        # reach it - without this, its pin stays claimed after a dropped
        # connection, same "in use" failure the comment above describes.
        for sensor_id in list(self._grove_subscriptions.keys()):
            self._unsubscribe_grove_sensor(sensor_id)

        # Same for encoders - rotaryio holds both pins itself.
        for enc_num in list(self._encoders.keys()):
            self._detach_encoder(enc_num)

    def _board_led_out(self):
        """The board LED as a digital output, off, the right way round
        (see status_led_active_low)."""
        import digitalio
        io = digitalio.DigitalInOut(status_led_pin)
        if status_led_active_low:
            io.switch_to_output(value=True)  # HIGH = LED off
            return _ActiveLowOut(io)
        io.switch_to_output(value=False)
        return io

    def _return_status_led(self, pin):
        """Give the board LED back to the status light, if a widget had it."""
        if pin.status_led_held:
            pin.status_led_held = False
            pin.mode = None
            if status_led_reclaim is not None:
                try:
                    status_led_reclaim()
                except Exception as e:
                    print("(status LED reclaim failed:", e, ")")

    def _drive_unclaimed_pins_low(self):
        """Called once, at the end of __init__ - every real (non-virtual)
        pin starts as a digital output driven LOW, rather than left
        floating (CircuitPython/the MCU's own reset state for an
        unclaimed pin, not actively driven either way). A floating pin
        picks up noise/capacitive coupling from neighboring signals and
        can read as an inconsistent "medium" voltage rather than a
        clean 0V - confirmed via hands-on measurement 2026-09-25 (found
        as "boots with digital ports at a medium level, not full high").

        Harmless to whatever a real widget configures afterward:
        _apply_pin_mode() already deinits a pin's existing io object
        (see _release_pin_io) before reconfiguring it for INPUT/PWM/
        SERVO/etc, so this never conflicts with real configuration - it
        only matters for the window before anything has explicitly
        claimed a given pin.

        Applies on every FirmataServer construction, not just the
        board's true power-on boot - a fresh instance is built for
        every new TCP connection (see run_server()'s per-connection
        loop) and for the standalone interpreter's own persistent one
        (see standalone_interpreter.py's __init__). Deliberate
        trade-off: a pin a PREVIOUS connection had driven HIGH (e.g. an
        LED/relay left on) will glitch LOW for a moment on reconnect,
        before whatever widget owns it re-asserts its real state - an
        acceptable cost for guaranteeing every unclaimed pin has a
        clean, defined level rather than an ambiguous floating one
        (arguably the safer default regardless, e.g. for anything
        driving a MOSFET gate, where floating is the more dangerous
        state of the two)."""
        import digitalio
        for pin in self.pins:
            # The board LED stays the status light until a widget asks
            # for it (see status_led_pin).
            if pin.board_pin is None or pin.status_led:
                continue
            try:
                io = digitalio.DigitalInOut(pin.board_pin)
                io.switch_to_output(value=False)
                pin.io = io
                pin.mode = OUTPUT
            except Exception:
                pass

    def _apply_pin_mode(self, pin_index, mode):
        if pin_index < 0 or pin_index >= len(self.pins):
            return
        pin = self.pins[pin_index]
        # Already a servo with a live PWM output: nothing to rebuild.
        # Releasing and re-creating it (below) restarts the output at
        # zero duty, i.e. drops the servo's control pulse - harmless
        # once, but a client that re-sends the pin mode or servo config
        # with every position (NTK's server did, until 2026-10-05) turned
        # that into dozens of dropouts a second and the servo could
        # barely follow. Any new min/max pulse width from a servo config
        # has already been stored by the caller and applies from the
        # next write.
        if mode == SERVO and pin.mode == SERVO and pin.io is not None:
            return
        # Same for OUTPUT on the board LED: rebuilding it for every value
        # (an NTK that re-sends the mode with each write) floods the Pico
        # W's WiFi chip, where that LED lives, until WiFi stalls
        # (2026-12-21).
        if mode == OUTPUT and pin.status_led and pin.mode == OUTPUT and pin.io is not None:
            return
        # A pin an encoder is using: ANALOG/IGNORE are what NTK sends
        # for every analog-capable pin at connect whether the patch uses
        # it or not, so those must not take the pin away. Any other mode
        # is a widget actually asking for this pin - it wins, and the
        # encoder is detached.
        enc_num = self._encoder_owning(pin_index)
        if enc_num is not None:
            if mode in (ANALOG, IGNORE):
                return
            self._detach_encoder(enc_num)
        self._release_pin_io(pin)
        pin.mode = mode
        pin.report = False

        if pin.board_pin is None:
            # A "virtual" pin (e.g. one axis of an I2C sensor - see
            # pins.py) has no real pin to put into INPUT/OUTPUT/PWM/SERVO
            # mode. ANALOG is the only mode that makes sense for it, and
            # that's handled entirely in _handle_report_analog, not here -
            # so just ignore anything else instead of crashing on
            # digitalio.DigitalInOut(None).
            if mode not in (ANALOG, IGNORE):
                print("Pin", pin_index, "has no physical pin - mode", mode, "not applicable")
                pin.mode = None
            return

        import digitalio

        if pin.status_led:
            if mode in (ANALOG, IGNORE):
                self._return_status_led(pin)
                return
            if not pin.status_led_held:
                if status_led_release is not None:
                    status_led_release()
                pin.status_led_held = True
                print("Board LED is now pin", pin_index, "- the status light is off until it's released")

        try:
            if mode == INPUT:
                io = digitalio.DigitalInOut(pin.board_pin)
                io.switch_to_input(pull=digitalio.Pull.DOWN)
                pin.io = io
            elif mode == PULLUP:
                io = digitalio.DigitalInOut(pin.board_pin)
                io.switch_to_input(pull=digitalio.Pull.UP)
                pin.io = io
            elif mode == OUTPUT:
                pin.io = self._board_led_out() if pin.status_led else digitalio.DigitalInOut(pin.board_pin)
                if not pin.status_led:
                    pin.io.switch_to_output(value=False)
            elif mode == PWM:
                import pwmio
                if pin.status_led:
                    try:
                        if status_led_active_low:
                            pin.io = _ActiveLowPWM(pwmio.PWMOut(pin.board_pin, frequency=1000, duty_cycle=65535))
                        else:
                            pin.io = pwmio.PWMOut(pin.board_pin, frequency=1000, duty_cycle=0)
                    # The Pico W's LED is on the WiFi chip: PWMOut raises
                    # TypeError ("not CywPin"), which crashed the board
                    # before it was caught here (2026-12-21).
                    except (ValueError, RuntimeError, TypeError):
                        pin.io = _OnOffPWM(self._board_led_out())
                        print("Board LED can't be dimmed on this board - it lights at half and above")
                else:
                    pin.io = pwmio.PWMOut(pin.board_pin, frequency=1000, duty_cycle=0)
            elif mode == SERVO:
                import pwmio
                pin.io = pwmio.PWMOut(pin.board_pin, frequency=SERVO_PWM_FREQUENCY, duty_cycle=0)
                pin.servo_first_write = True
                print("Pin", pin_index, "is now a servo output (", SERVO_PWM_FREQUENCY, "Hz, pulses",
                      pin.servo_min_us, "-", pin.servo_max_us, "us)")
            # mode == ANALOG is deliberately not handled here - see
            # _handle_report_analog for why.
            # mode == IGNORE (0x7F) or anything else: leave the pin unclaimed.
        except (ValueError, RuntimeError, TypeError) as e:
            # A pin can legitimately be unusable in a given mode on real
            # hardware (no PWM/LEDC channel free, not a valid pin for
            # this peripheral, etc.) - keep the connection alive instead
            # of crashing the whole server over one pin.
            print("Pin", pin_index, "rejected for mode", mode, "on this board:", e)
            pin.mode = None

    def _handle_digital_message(self, port, port_value):
        # The host always sends a whole port's 8-bit value, not a single
        # pin - apply it to whichever pins in that port are OUTPUTs and
        # leave the rest alone, same as a real Firmata device would.
        base = port * 8
        for bit in range(8):
            pin_index = base + bit
            if pin_index >= len(self.pins):
                break
            pin = self.pins[pin_index]
            if pin.mode == OUTPUT and pin.io is not None:
                bit_value = (port_value >> bit) & 0x01
                pin.io.value = bool(bit_value)
                pin.value = bit_value

    def _handle_analog_write(self, pin_index, value):
        if pin_index < 0 or pin_index >= len(self.pins):
            return
        pin = self.pins[pin_index]
        pin.value = value
        if pin.mode == PWM and pin.io is not None:
            duty = int(min(max(value, 0), 255) / 255 * 65535)
            pin.io.duty_cycle = duty
        elif pin.mode == SERVO and pin.io is not None:
            # johnny-five's own Servo component (what NTK's Servo widget
            # uses under the hood) converts degrees to a microsecond pulse
            # width itself before sending - server/node_modules/
            # johnny-five/lib/servo.js maps degrees through its pwmRange
            # (600-2400us by default) and calls servoWrite() with THAT
            # microsecond value, not the raw 0-180 angle. Re-interpreting
            # it as an angle here (the previous behavior) clamped every
            # write to the 0-180 range, so a value like 1500 (a valid
            # mid-range microsecond pulse) became angle=180 every time -
            # the servo jumped to one extreme and then never moved again
            # regardless of the actual dial position. Treat the incoming
            # value as the pulse width directly instead.
            pulse_us = min(max(value, pin.servo_min_us), pin.servo_max_us)
            period_us = 1000000 / SERVO_PWM_FREQUENCY
            pin.io.duty_cycle = int(pulse_us / period_us * 65535)
            if pin.servo_first_write:
                pin.servo_first_write = False
                print("Servo on pin", pin_index, "first position:", value, "us asked,", pulse_us, "us sent")
        elif pin.mode == SERVO and pin.servo_first_write:
            # Once, not on every position of a dial drag.
            pin.servo_first_write = False
            print("Servo positions for pin", pin_index, "ignored - its servo output wasn't set up")

    def _handle_report_analog(self, channel, enabled):
        # Unlike every other mode, ANALOG is never set via SET_PIN_MODE -
        # firmata-io's pinMode(ANALOG) is pure local bookkeeping on the
        # host side and sends nothing over the wire. What actually
        # arrives here is REPORT_ANALOG, sent when analogRead() is first
        # called - so pin setup has to happen here instead.
        pin_index = None
        for i, p in enumerate(self.pins):
            if p.analog_channel == channel:
                pin_index = i
                break
        if pin_index is None:
            return
        if self._encoder_owning(pin_index) is not None:
            # NTK asks for analog reports on every analog-capable pin at
            # connect (see _apply_pin_mode's encoder comment) - leave an
            # encoder's pin alone.
            return
        pin = self.pins[pin_index]
        print(("Client requested" if enabled else "Client stopped") + " analog readings from A" + str(channel))
        if enabled:
            self._release_pin_io(pin)
            if pin.board_pin is None:
                # Virtual pin (e.g. an accelerometer axis - see pins.py) -
                # value comes from virtual_read(), not a real analogio
                # channel. Absent entirely (not even attempted) if the
                # sensor wasn't found at boot - see pins.py.
                if pin.virtual_read is not None:
                    pin.io = _VirtualAnalogIn(pin.virtual_read)
                    pin.mode = ANALOG
                    pin.report = True
                else:
                    print("Pin", pin_index, "(analog channel", channel, ") has no physical pin and no virtual reader - nothing to report")
                    pin.mode = None
                    pin.report = False
                return
            import analogio
            try:
                pin.io = analogio.AnalogIn(pin.board_pin)
                pin.mode = ANALOG
                pin.report = True
            except ValueError as e:
                # Two distinct, known causes end up here, both harmless
                # (leave the pin unclaimed, keep the connection alive
                # rather than crashing the whole server over one pin):
                # (1) some pins listed as analog-capable in pins.py don't
                # actually have a working ADC channel on this specific
                # chip ("Invalid pin" - seen on the XIAO ESP32-C6's
                # D3-D5, see that board's own pins.py); (2) the pin is
                # already claimed by something else, most commonly the
                # onboard I2C bus ("<pin> in use") - D4/D5 on XIAO boards
                # double as SDA/SCL, so they're unavailable for anything
                # else the whole time an OLED display or Grove I2C
                # sensor is attached and active. NTK requests reports
                # from every analog-capable pin at connect time
                # regardless of what's actually wired in the patch (see
                # addDefaultPins() in StandardFirmataModel.js), so this
                # is routine even when nothing in the patch uses this
                # channel - not a sign anything is actually wrong.
                reason = str(e)
                if "in use" in reason:
                    reason += " - probably the onboard I2C bus (OLED display / Grove I2C sensor), not a wiring problem"
                print("Pin", pin_index, "(analog channel", channel, ") not available:", reason)
                pin.mode = None
                pin.report = False
        else:
            self._release_pin_io(pin)
            pin.mode = None
            pin.report = False

    def _handle_report_digital(self, port, enabled):
        print(("Client requested" if enabled else "Client stopped") + " digital readings from port " + str(port))
        base = port * 8
        for bit in range(8):
            pin_index = base + bit
            if pin_index >= len(self.pins):
                break
            self.pins[pin_index].report = bool(enabled)

    def _handle_grove_sensor_request(self, data):
        if len(data) < 3:
            return
        subcmd = data[0]
        sensor_id = data[1] | (data[2] << 7)

        if subcmd == GROVE_SUBSCRIBE:
            entry = self.grove_sensor_catalog.get(sensor_id)
            if entry is None and rescan_grove_sensors():
                entry = self.grove_sensor_catalog.get(sensor_id)
            if entry is None:
                print("Client subscribed to unknown Grove sensor", sensor_id)
                self._send_grove_status(sensor_id, GROVE_STATUS_ERROR)
                return

            # Release whatever this sensor was previously using first -
            # matters for a "needs_pin" sensor being re-subscribed on a
            # different pin (the widget's pin field changed), so the old
            # pin claim doesn't linger.
            self._unsubscribe_grove_sensor(sensor_id)

            if entry.get("needs_pin"):
                # 4th byte is a Firmata pin index (see pins.py's PIN_TABLE/
                # self.pins) - added for sensors that aren't on the shared
                # I2C bus and need to know which GPIO they're wired to.
                if len(data) < 4 or data[3] >= len(self.pins) or self.pins[data[3]].board_pin is None:
                    print("Grove sensor", sensor_id, "needs a real pin, none given")
                    self._send_grove_status(sensor_id, GROVE_STATUS_ERROR)
                    return
                # make_read() below constructs the sensor's own driver
                # (e.g. adafruit_dht.DHT11) directly on this pin, bypassing
                # _apply_pin_mode()/pin.io entirely - so it needs this
                # pin's existing io object (if any) released first, or the
                # driver's own claim collides with it ("pin in use").
                # Every pin normally has one after __init__'s
                # _drive_unclaimed_pins_low() (see its own comment) -
                # found 2026-09-25 the first time a "needs_pin" sensor was
                # actually tested after that fix landed.
                self._release_pin_io(self.pins[data[3]])
                try:
                    read_fn, cleanup_fn = entry["make_read"](self.pins[data[3]].board_pin)
                except Exception as e:
                    print("Grove sensor", sensor_id, "failed to start on pin", data[3], ":", e)
                    self._send_grove_status(sensor_id, GROVE_STATUS_ERROR)
                    return
            elif entry.get("needs_mode"):
                # 4th byte is a small integer selecting which of this
                # sensor's several reading modes to use (e.g. TSL2561's
                # infrared/full-spectrum/visible-lux) - unlike needs_pin,
                # this never claims an exclusive hardware resource, so
                # make_read() always returns a cleanup_fn of None. Missing
                # entirely (rather than an error, unlike needs_pin above)
                # falls back to mode 0 - every needs_mode sensor so far
                # treats that as a sensible default rather than an error
                # case, since (unlike a pin) there's always SOME valid
                # mode to read even if the widget hasn't sent one yet.
                mode = data[3] if len(data) >= 4 else 0
                try:
                    read_fn, cleanup_fn = entry["make_read"](mode)
                except Exception as e:
                    print("Grove sensor", sensor_id, "failed to start in mode", mode, ":", e)
                    self._send_grove_status(sensor_id, GROVE_STATUS_ERROR)
                    return
            else:
                read_fn, cleanup_fn = entry["read"], None

            # last_ms=0 forces update() to report on its very next pass,
            # rather than waiting a full min_interval_ms for the first
            # reading.
            self._grove_subscriptions[sensor_id] = {
                "last_ms": 0,
                "read": read_fn,
                "min_interval_ms": entry["min_interval_ms"],
                "cleanup": cleanup_fn,
            }
            print("Client subscribed to Grove sensor", sensor_id)
        elif subcmd == GROVE_UNSUBSCRIBE:
            if self._unsubscribe_grove_sensor(sensor_id):
                print("Client unsubscribed from Grove sensor", sensor_id)

    def _unsubscribe_grove_sensor(self, sensor_id):
        """Remove sensor_id's subscription, if any, releasing whatever
        pin/resource a "needs_pin" sensor's cleanup function claimed.
        Returns True if there was actually a subscription to remove."""
        subscription = self._grove_subscriptions.pop(sensor_id, None)
        if subscription is None:
            return False
        cleanup_fn = subscription.get("cleanup")
        if cleanup_fn is not None:
            try:
                cleanup_fn()
            except Exception:
                pass
        return True

    def _refresh_software_encoders(self):
        self._software_encoder_list = [e["io"] for e in self._encoders.values()
                                       if isinstance(e["io"], _SoftwareEncoder)]

    def poll_encoders(self):
        """Decode what software-decoded encoders have queued - cheap,
        and a no-op when there are none. update() calls it on every
        call; anything that can hold up the loop for long can call it
        too, so the queue doesn't fill."""
        for io in self._software_encoder_list:
            io.poll()

    def _encoder_owning(self, pin_index):
        for enc_num, encoder in self._encoders.items():
            if pin_index in encoder["pins"]:
                return enc_num
        return None

    def _handle_encoder_request(self, data):
        if not data:
            return
        subcmd = data[0]

        if subcmd == ENCODER_ATTACH:
            if len(data) < 4:
                return
            enc_num, pin_a, pin_b = data[1], data[2], data[3]
            self._attach_encoder(enc_num, pin_a, pin_b)
        elif subcmd == ENCODER_REPORT_POSITION:
            if len(data) >= 2 and data[1] in self._encoders:
                self._send_encoder_position(data[1], self._encoders[data[1]]["io"].position)
        elif subcmd == ENCODER_REPORT_POSITIONS:
            for enc_num, encoder in self._encoders.items():
                self._send_encoder_position(enc_num, encoder["io"].position)
        elif subcmd == ENCODER_RESET_POSITION:
            if len(data) >= 2 and data[1] in self._encoders:
                self._encoders[data[1]]["io"].position = 0
        elif subcmd == ENCODER_REPORT_AUTO:
            if len(data) >= 2:
                self._encoder_auto_report = bool(data[1])
        elif subcmd == ENCODER_DETACH:
            if len(data) >= 2 and self._detach_encoder(data[1]):
                print("Client detached encoder", data[1])

    def _attach_encoder(self, enc_num, pin_a, pin_b):
        def fail(reason):
            print("Encoder", enc_num, "failed on pins", pin_a, pin_b, ":", reason)
            # Pins included so a repeat failure after a pin change still
            # reads as a new message on the host side. No host to tell
            # when the standalone interpreter is the one attaching.
            if self._send is None:
                return
            self._send_string("ENCODER_ERROR %d D%d/D%d: %s" % (enc_num, pin_a, pin_b, reason))

        for p in (pin_a, pin_b):
            if p >= len(self.pins) or self.pins[p].board_pin is None:
                fail("pin %d is not a real pin on this board" % p)
                return
        if pin_a == pin_b:
            fail("pin A and pin B are the same pin")
            return

        # Re-attaching (the widget asks again after a pin change or a
        # lost request) starts clean - drop this encoder number's old
        # claim, and any other encoder sitting on either pin.
        self._detach_encoder(enc_num)
        for p in (pin_a, pin_b):
            other = self._encoder_owning(p)
            if other is not None:
                self._detach_encoder(other)

        # Every pin starts claimed as a driven-low output (see
        # _drive_unclaimed_pins_low), or as whatever a widget last put
        # it in - rotaryio needs both released first.
        for p in (pin_a, pin_b):
            self._release_pin_io(self.pins[p])
            self.pins[p].report = False

        try:
            if self.software_encoders:
                io = _SoftwareEncoder(self.pins[pin_a].board_pin, self.pins[pin_b].board_pin)
            else:
                import rotaryio
                # divisor=1: report every count, like ConfigurableFirmata
                # does. Counts per click vary by encoder and board (a KY-040-
                # style encoder on the XIAO ESP32-S3 gives 1 per click), so
                # the widget groups counts into clicks with its own setting -
                # a fixed divisor=4 here made that encoder need several
                # clicks per count (found 2026-10-27).
                io = rotaryio.IncrementalEncoder(self.pins[pin_a].board_pin, self.pins[pin_b].board_pin, divisor=1)
        except Exception as e:
            for p in (pin_a, pin_b):
                self.pins[p].mode = None
            fail(str(e))
            return

        for p in (pin_a, pin_b):
            self.pins[p].mode = ENCODER
        # last=None makes update() report the starting position on its
        # very next pass, so the widget hears back right away.
        self._encoders[enc_num] = {"io": io, "pins": (pin_a, pin_b), "last": None}
        self._refresh_software_encoders()
        print("Client attached encoder", enc_num, "on pins", pin_a, pin_b,
              "(decoded in software)" if self.software_encoders else "")

    def _detach_encoder(self, enc_num):
        """Release enc_num's rotaryio object and its two pins. Returns
        True if there was an encoder to remove."""
        encoder = self._encoders.pop(enc_num, None)
        if encoder is None:
            return False
        self._refresh_software_encoders()
        try:
            encoder["io"].deinit()
        except Exception:
            pass
        for p in encoder["pins"]:
            self.pins[p].mode = None
            self.pins[p].io = None
        return True

    def _handle_servo_config(self, pin_index, min_us, max_us):
        if pin_index < 0 or pin_index >= len(self.pins):
            return
        pin = self.pins[pin_index]
        pin.servo_min_us = min_us
        pin.servo_max_us = max_us
        print("Client set pin", pin_index, "to servo, pulses", min_us, "-", max_us, "us")
        self._apply_pin_mode(pin_index, SERVO)

    def _handle_system_reset(self):
        for enc_num in list(self._encoders.keys()):
            self._detach_encoder(enc_num)
        for pin in self.pins:
            self._release_pin_io(pin)
            pin.mode = None
            pin.report = False
            pin.value = 0
        self.port_state = [0] * len(self.port_state)
        self._rx_buffer = bytearray()
        self._in_sysex = False

    # ---------------- periodic reporting ----------------

    def update(self):
        """Call this frequently (every loop iteration) - handles
        periodic analog/digital reporting at the configured sampling
        interval. A no-op between intervals."""
        # Every call, ahead of the sampling interval check, so a
        # software-decoded encoder's position is current when reported.
        if self._software_encoder_list:
            self.poll_encoders()
        now_ms = time.monotonic() * 1000
        if now_ms - self._last_report_ms < self.sampling_interval_ms:
            return
        self._last_report_ms = now_ms

        # Collect this tick's reports into one buffer and send it once,
        # instead of one socket send (one tiny TCP packet) per pin.
        # Found 2026-11-02 on a XIAO ESP32-C6: per-pin sends at NTK's
        # 19ms default (~50 packets/s per pin) stalled its WiFi link
        # within seconds, and it never recovered without a reboot. The
        # S3 copes with the same traffic.
        real_send = self._send
        batch = bytearray()
        self._send = batch.extend
        try:
            self._collect_reports(now_ms)
        finally:
            self._send = real_send
        if batch and real_send is not None:
            real_send(bytes(batch))

    def _collect_reports(self, now_ms):
        for i, pin in enumerate(self.pins):
            if pin.mode == ANALOG and pin.report and pin.io is not None:
                try:
                    raw16 = pin.io.value  # 0-65535
                    pin.value = raw16 >> (16 - ADC_RESOLUTION_BITS)
                    self._send_analog_value(i)
                except OSError:
                    # A real send failure (peer gone, socket error) - let
                    # it propagate so run_server()'s loop notices the
                    # disconnect, same as every other socket write here.
                    raise
                except Exception as e:
                    # Anything else (e.g. a transient ADC read glitch) -
                    # one bad pin shouldn't silently kill the whole
                    # connection and stop every OTHER pin's reporting too.
                    # Previously uncaught here: an exception from a single
                    # pin.io.value read would propagate all the way out of
                    # run_server()'s per-client loop, past its own
                    # OSError-only handling, ending the connection with no
                    # clear cause - looked exactly like "gets one reading
                    # then silently stops".
                    print("Analog read failed on pin", i, "- skipping this tick:", e)

        # StandardFirmata reports a whole port every sampling tick when
        # any pin in it has reporting enabled, not just on change.
        for port in range(len(self.port_state)):
            base = port * 8
            any_reporting = False
            port_value = 0
            for bit in range(8):
                pin_index = base + bit
                if pin_index >= len(self.pins):
                    break
                pin = self.pins[pin_index]
                if pin.mode in (INPUT, PULLUP) and pin.report and pin.io is not None:
                    any_reporting = True
                    bit_value = 1 if pin.io.value else 0
                    pin.value = bit_value
                    if bit_value:
                        port_value |= (1 << bit)
            if any_reporting:
                try:
                    self.port_state[port] = port_value
                    self._send_digital_port(port)
                except OSError:
                    raise
                except Exception as e:
                    print("Digital report failed on port", port, "- skipping this tick:", e)

        for sensor_id, subscription in list(self._grove_subscriptions.items()):
            if now_ms - subscription["last_ms"] < subscription["min_interval_ms"]:
                continue
            try:
                values = subscription["read"]()
                self._send_grove_reading(sensor_id, values)
            except Exception as e:
                # A sensor read can legitimately fail transiently (I2C bus
                # hiccup, sensor not ready yet, or - for a "needs_pin"
                # sensor like DHT11 - a routine checksum/timing miss) -
                # report it to the client instead of crashing the whole
                # connection over one bad read, matching this file's
                # existing "keep the connection alive" convention (see
                # _apply_pin_mode's except clause).
                print("Grove sensor", sensor_id, "read failed:", e)
                self._send_grove_status(sensor_id, GROVE_STATUS_ERROR)
                if forget_grove_sensor(self.grove_sensor_catalog, sensor_id):
                    self._unsubscribe_grove_sensor(sensor_id)
                    continue
            subscription["last_ms"] = now_ms

        if self._encoder_auto_report:
            for enc_num, encoder in self._encoders.items():
                position = encoder["io"].position
                if position != encoder["last"]:
                    encoder["last"] = position
                    self._send_encoder_position(enc_num, position)
