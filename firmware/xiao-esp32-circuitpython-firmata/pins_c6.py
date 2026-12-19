"""
XIAO ESP32-C6 pin map, in Firmata pin-index order.

Each entry is (board_pin_object_or_None, analog_channel_or_None,
virtual_read_or_None). XIAO boards keep pin names consistent across
variants (D0-D10, with D0-D5 doubling as A0-A5 on the same physical
pins) - this is what that naming is based on. If
`import board; print(dir(board))` at the CircuitPython REPL shows
different names on your specific unit/CircuitPython version, edit this
table to match - nothing else in this project needs to change.

This is the XIAO ESP32-C6 table specifically (S3 Sense, in pins_s3.py,
is the recommended board). Not imported directly by
ntk_firmata_main.py - pins.py in this same directory auto-detects
which board this actually is (a direct hardware probe - does D3
support analogio.AnalogIn - not a board.board_id string match; see
its own docstring) and imports whichever of this file/pins_s3.py
actually matches. Deploy both files unchanged onto every board - no
renaming, no picking the right one by hand (this replaced a manual
"copy the right file and rename it" convention 2026-10-02, once that
turned out to be a genuinely awkward extra step on the C6 specifically,
which needs Thonny's file transfer rather than a plain CIRCUITPY
drag-and-drop, and Thonny can't rename a file as part of uploading it).

A pin with board_pin=None is "virtual" - not a real GPIO, just a
sensor reading exposed through Firmata's ordinary analog-pin reporting
(see firmata_server.py's _VirtualAnalogIn). virtual_read is then a
zero-arg function returning a raw 16-bit value (0-65535); it's what
makes that work. See the Grove LIS3DHTR block below for the first one.

Firmata pin index -> XIAO pin:
  0-2  -> D0-D2 (also usable as ANALOG IN, via the same physical pins)
  3-10 -> D3-D10 (digital/PWM/servo only)

D3-D5 are marked as digital-only here (analog_channel=None) even though
they're physically the same dual-purpose pins as D0-D2, for two
reasons specific to this board unit: (1) analogio.AnalogIn actually
raised "Invalid pin" on D3/D4/D5 on real hardware - they don't work as
analog input here regardless of what this table says; (2) NTK's own
StandardFirmataModel.js (server/modules/nlHardware/, not part of
Firmata itself) sorts every pin the device reports as analog-capable
into inputs-only at connect time (addDefaultPins()), permanently
excluding it from ever being available as a Servo/AnalogOut/DigitalOut
target - a real NTK-side limitation, not a Firmata protocol one (see
the CircuitPython Firmata firmware memory note for the fuller story).
Marking D3-D5 as digital-only works around both issues at once and
costs nothing on this unit, since they didn't work as analog input
anyway. If you need analog input specifically on D3-D5 on a different
board/unit where they DO work, restore their channel numbers here, but
they'll then be unavailable as output targets in NTK until that host-
side limitation is fixed properly.

Hardware note: the ESP32-C6 has 6 PWM (LEDC) channels total, so at most
6 pins can be configured as PWM or SERVO at the same time - trying to
add a 7th will raise an error from pwmio.
"""

import board
import time

# GroveIn widget catalog (see firmata_server.py's GROVE_SENSOR_REQUEST/
# GROVE_SENSOR_REPLY) - sensor_id -> {"read": fn() -> list of floats,
# "min_interval_ms": int}. Deliberately separate from PIN_TABLE/
# analog_channel: this is a newer, less constrained path (real physical
# units, not squeezed into Firmata's 0-1023 analog convention) for
# sensors added from now on. Starts empty; populated below only for
# sensors actually found attached, same graceful-skip-if-absent pattern
# as everything else in this file.
GROVE_SENSOR_CATALOG = {}

# The I2C sensors below are each found by a _probe_*() function, run by
# scan_grove_sensors() (bottom of this file): once at boot, and again
# whenever a client asks for a sensor the board hasn't found, or 'g' is
# pressed on the console - so a sensor plugged in after boot is found
# without resetting the board. A probe raises when its sensor isn't
# there, which is the everyday case, not an error worth printing.

PIN_TABLE = [
    (board.D0, 0, None),
    (board.D1, 1, None),
    (board.D2, 2, None),
    (board.D3, None, None),
    (board.D4, None, None),
    (board.D5, None, None),
    (board.D6, None, None),
    (board.D7, None, None),
    (board.D8, None, None),
    (board.D9, None, None),
    (board.D10, None, None),
    # D11 - the board's own LED (also the status light; a widget gets it
    # when it asks for the pin - see firmata_server.status_led_pin).
    # Before the optional sensors below, so it's D11 whatever is attached.
    (board.LED, None, None),
]

# Optional: Grove - 3-Axis Digital Accelerometer (LIS3DHTR), I2C. Exposed
# as three "virtual" analog pins (X/Y/Z, no real board_pin) using analog
# channels 3-5 - unused by any real pin above (D3-D5 are digital-only on
# this unit, see the comment above), so no collision. A widget just wires
# up to A3/A4/A5 like any other analog input; nothing else in NTK or the
# rest of this firmware needs to know these aren't real ADC pins.
#
# Entirely optional and silently skipped if the sensor isn't attached
# or the bus lacks pull-ups - PIN_TABLE just ends up three entries
# shorter, same as if this whole block were never here.
def _probe_accelerometer(at_boot):
    import adafruit_lis3dh

    _accel_i2c = board.I2C()
    try:
        _accelerometer = adafruit_lis3dh.LIS3DH_I2C(_accel_i2c, address=0x18)
    except (ValueError, OSError):
        _accelerometer = adafruit_lis3dh.LIS3DH_I2C(_accel_i2c, address=0x19)

    # LIS3DH defaults to its +/-2g range; acceleration.value is in m/s^2,
    # so full scale is ~19.6 (2 * standard gravity). Mapped onto the same
    # raw 16-bit range a real analogio.AnalogIn would report, so the
    # existing ANALOG polling/scaling code in firmata_server.py's
    # update() needs no changes at all: -2g -> 0, 0g (flat, at rest) ->
    # ~32768 (the middle of NTK's usual 0-1023 range), +2g -> 65535.
    _ACCEL_FULL_SCALE_MS2 = 19.6

    def _make_accel_axis_reader(axis_index):
        def read():
            g = _accelerometer.acceleration[axis_index]
            raw16 = (g / _ACCEL_FULL_SCALE_MS2) * 32767 + 32768
            return int(min(max(raw16, 0), 65535))
        return read

    # Boot only: PIN_TABLE is fixed once the board is running,
    # so a rescan adds the GroveIn entry below and not these.
    if at_boot:
        PIN_TABLE.append((None, 3, _make_accel_axis_reader(0)))  # A3 = accel X
        PIN_TABLE.append((None, 4, _make_accel_axis_reader(1)))  # A4 = accel Y
        PIN_TABLE.append((None, 5, _make_accel_axis_reader(2)))  # A5 = accel Z

    # Also reachable as GroveIn catalog entry 0 - same underlying
    # sensor object, just real m/s^2 units instead of squeezed into
    # Firmata's 0-1023 analog convention. Both paths can be used at once
    # (e.g. while transitioning existing AnalogIn widgets over to a
    # dedicated GroveIn widget) - reading .acceleration doesn't
    # change any state, so there's no conflict between them.
    GROVE_SENSOR_CATALOG[0] = {
        "read": lambda: list(_accelerometer.acceleration),
        "min_interval_ms": 20,
    }
    return "LIS3DHTR accelerometer"

# Optional: Grove - Time of Flight Distance Sensor (VL53L0X), I2C, fixed
# address 0x29 (41 decimal) - no address-pin strap to try alternates,
# unlike the LIS3DH above. GroveIn catalog entry 1 only - no
# virtual-analog-pin fallback for this one (that path was the earlier,
# now-superseded approach; every sensor added from here on only needs
# the GroveIn catalog). Single reading (distance in mm), so
# GROVE_SENSOR_CATALOG's "read" returns a one-element list rather than
# LIS3DH's three, matching however many readings the widget-side
# sensorCatalog.js entry declares.
#
# Hardware-verified: readings come back in mm as expected via the
# GroveIn widget. Entirely optional and silently skipped if not
# attached, same graceful-skip pattern as the accelerometer above.
#
# Measured calibration offset: this particular module reads a
# consistent ~50mm FAR of actual distance in its normal operating range
# (150mm measured as ~200mm, 250mm measured as ~300mm - the same ~50mm
# both times, not a percentage error), so it's corrected here with a
# flat subtraction rather than in sensorCatalog.js/the widget, since
# it's a property of this specific sensor module, not something NTK
# should have to know about. Adafruit's adafruit_vl53l0x driver exposes
# no built-in offset-calibration call (unlike some other ToF libraries),
# so this is the only place to apply one. Right at contact (~0mm actual)
# the raw reading jumps to ~80mm instead of following that same ~50mm
# pattern - a known VL53L0X near-field limitation (optical crosstalk
# between the emitter and receiver dominates the return signal at very
# short range), not something a flat offset can correct; readings well
# under ~50mm actual distance should be treated as unreliable regardless
# of this correction. Re-measure and adjust this constant if a
# different physical module/housing is ever swapped in.
_VL53L0X_OFFSET_MM = 50

# Measured: with nothing in range at all, the sensor doesn't report an
# error or a small/zero value - it returns a large sentinel-ish raw
# reading (~7030mm here, well past its ~1200mm rated max), which is
# normal VL53L0X "no valid target" behavior, not a fault. Left
# uncorrected, that would sail straight through sensorCatalog.js's
# scale-to-0-1023 conversion (SignalChainFunctions.js's scale() does a
# plain linear transform with NO clamping to the configured
# inputCeiling) and spike the outlet to several times the normal 0-1023
# range - clamped here instead so "nothing in range" reads the same as
# "an object sitting right at the sensor's rated max distance", which
# is the conventional way ToF sensors handle this case.
_VL53L0X_MAX_RANGE_MM = 1200  # matches sensorCatalog.js's declared ceiling

def _probe_distance(at_boot):
    import adafruit_vl53l0x

    _tof_i2c = board.I2C()
    _tof_sensor = adafruit_vl53l0x.VL53L0X(_tof_i2c)

    GROVE_SENSOR_CATALOG[1] = {
        "read": lambda: [min(_VL53L0X_MAX_RANGE_MM, max(0, _tof_sensor.range - _VL53L0X_OFFSET_MM))],
        # VL53L0X's default measurement_timing_budget is ~33ms per
        # reading - polling much faster than that would just re-send the
        # same stale reading.
        "min_interval_ms": 50,
    }
    return "VL53L0X distance sensor"

# Optional: Grove - Temperature & Humidity Sensor (DHT11), single-wire
# digital - NOT I2C, so unlike every entry above it isn't on the shared
# bus and can't be probed at boot: it needs to know which GPIO pin it's
# wired to. "needs_pin": True tells firmata_server.py to wait for a pin
# number in the widget's own subscribe request (see GroveIn.js's pin
# field) instead of reading eagerly - "make_read" is called with the
# real board pin object once that arrives, returning (read_fn,
# cleanup_fn); cleanup_fn releases the sensor's PulseIn claim on that
# pin when the widget unsubscribes, switches sensors, or picks a
# different pin (see firmata_server.py's _unsubscribe_grove_sensor).
#
# Hardware-verified end-to-end (subscribe/pin-field/readings all the
# way through the GroveIn widget), wired to D7 on this unit - avoid
# D0-D2, which NTK's server claims automatically as analog inputs the
# moment it connects (see the addDefaultPins() limitation noted at the
# top of this file), conflicting with the DHT11's own pin claim.
try:
    import adafruit_dht

    def _make_dht11_read(pin):
        sensor = adafruit_dht.DHT11(pin)

        def read():
            return [sensor.temperature, sensor.humidity]

        def cleanup():
            sensor.exit()

        return read, cleanup

    GROVE_SENSOR_CATALOG[2] = {
        "needs_pin": True,
        "make_read": _make_dht11_read,
        # DHT11 can only be read reliably every ~1-2s; faster than that
        # raises a checksum/timing error rather than returning bad data
        # (see test_dht11.py's comment) - firmata_server.py already
        # reports that as a normal per-read GROVE_STATUS_ERROR rather
        # than dropping the connection, so this is just pacing, not
        # error-avoidance.
        "min_interval_ms": 2000,
    }
    # Not added to _found_sensors below - unlike the I2C sensors above,
    # this only confirms the adafruit_dht library imported, not that a
    # DHT11 is actually wired up (that isn't knowable until a widget
    # subscribes with a real pin - see needs_pin above).
except Exception:
    pass

# Optional: Grove - Digital Light Sensor (TSL2561), I2C, fixed address
# 0x29 on this specific Grove module (per Seeed's own wiki page for it -
# NOT the adafruit_tsl2561 library's own default of 0x39, which is the
# bare TSL2561 chip's floating-ADDR-pin address; the Grove breakout
# hard-wires ADDR to GND instead, no address-select jumper exposed).
# GroveIn catalog entry 3 - single reading, same one-element-list
# shape as VL53L0X's entry 1, but the VALUE that one reading carries
# depends on a "mode" the widget's own dropdown selects (see
# sensorCatalog.js's `modes` and GroveIn.js's needsMode handling) -
# the sensor has two separate photodiodes (one full-spectrum, one
# infrared-only) and Seeed's own docs for this module describe three
# ways to read it: infrared only, full-spectrum only, or "human visible"
# (both diodes combined, calibrated to approximate the eye's response -
# what adafruit_tsl2561's `.lux` property already computes). Hardware-
# verified (address/wiring); the mode-selection wiring below itself is
# new and untested against real hardware yet.
#
# needs_mode mirrors needs_pin (DHT11) below almost exactly - a 4th
# sysex byte the widget sends at SUBSCRIBE time - except it never claims
# an exclusive hardware resource, so make_read() always returns a
# cleanup_fn of None; kept as the same (read_fn, cleanup_fn) tuple shape
# purely so firmata_server.py's subscription bookkeeping doesn't need a
# third code path.
#
# Deliberately numbered so VISIBLE is 0: firmata_server.py's needs_mode
# handling falls back to mode 0 if a subscribe request arrives with no
# mode byte at all (an older/simpler client, or a race before the
# widget's own dropdown value has round-tripped) - lining that fallback
# up with the already-verified-working reading, rather than the generic
# protocol code needing to know anything TSL2561-specific about which
# mode is "the good default".
_TSL2561_MODE_VISIBLE = 0
_TSL2561_MODE_FULL_SPECTRUM = 1
_TSL2561_MODE_INFRARED = 2

# firmata_server.py's _encode_grove_value() packs every reading as a
# fixed-point x100 value into a 21-bit wire field - a hard ceiling of
# +/-10485.76 that every OTHER Grove sensor's natural range happens to
# fit safely under (VL53L0X's ~1200mm, LIS3DHTR's ~+/-20 m/s^2, DHT11's
# 0-100). TSL2561 is the first one that doesn't: lux can reach ~40,000
# per its own datasheet, and raw broadband/infrared channel counts go up
# to 65535 (16-bit). Left uncorrected, a bright-light reading in ANY of
# the three modes could silently wrap into a garbage (or seemingly
# negative) value over the wire instead of erroring - clamped here
# rather than raising the wire format's ceiling itself, which would
# touch every other Grove sensor's encoding, not just this one.
_TSL2561_WIRE_MAX = 10000

def _probe_light(at_boot):
    import adafruit_tsl2561

    _light_i2c = board.I2C()
    _light_sensor = adafruit_tsl2561.TSL2561(_light_i2c, address=0x29)

    # The TSL2561 starts switched off whenever it gets power, so a sensor
    # unplugged and plugged back in between two reads reads 0 for good
    # (Phil, 2026-12-19). One register read per reading to check.
    def _awake():
        if not _light_sensor.enabled:
            _light_sensor.enabled = True
        return _light_sensor

    def _make_tsl2561_read(mode):
        if mode == _TSL2561_MODE_INFRARED:
            read = lambda: [min(_TSL2561_WIRE_MAX, _awake().infrared)]
        elif mode == _TSL2561_MODE_FULL_SPECTRUM:
            read = lambda: [min(_TSL2561_WIRE_MAX, _awake().broadband)]
        else:
            # Visible/lux is the default (see firmata_server.py's
            # needs_mode handling for what happens with no mode byte at
            # all) - the one of the three already confirmed working.
            #
            # adafruit_tsl2561's own `.lux` property returns None (not a
            # number) in two different situations: genuinely no light at
            # all (ch0 == 0), and sensor saturation (too bright for the
            # current gain/integration settings) - the library doesn't
            # expose a way to tell those apart without inspecting the raw
            # broadband/infrared channel values and replicating its own
            # saturation-threshold logic. Collapsed to 0 here for both
            # cases as a simple starting point (accurate for "no light",
            # misleading for "too bright" - reads as dark instead of
            # blindingly bright) - revisit once real hardware shows which
            # case actually comes up in practice; a bright-light test
            # that reads 0 would confirm it's hitting the saturation
            # case, not genuine darkness.
            read = lambda: [min(_TSL2561_WIRE_MAX, _awake().lux or 0)]
        return read, None

    GROVE_SENSOR_CATALOG[3] = {
        "needs_mode": True,
        "make_read": _make_tsl2561_read,
        # Default integration_time (2/402ms) is the slowest/most precise
        # of the driver's three presets - polling faster than that would
        # just re-send the same stale reading, same reasoning as
        # VL53L0X's min_interval_ms above.
        "min_interval_ms": 500,
    }
    return "TSL2561 light sensor"

# Optional: Grove - Ultrasonic Ranger, single-wire digital (one SIG pin
# doing double duty as trigger output AND echo input) - NOT I2C, same
# "needs_pin" shape as DHT11 above: no shared bus to find it on, so it
# needs to know which GPIO it's wired to, and can't be probed at boot.
# GroveIn catalog entry 4 - single reading (distance in mm), same
# one-element-list shape as VL53L0X's entry 1.
#
# No Adafruit/CircuitPython driver exists for this specific 1-pin Grove
# module (adafruit_hcsr04 is for the 2-pin trigger+echo HC-SR04), so this
# bit-bangs the protocol directly.
#
# Protocol (per Seeed's wiki for this module): pull SIG low briefly, then
# high for >=10us to trigger a ping, then switch the same pin to input
# and time how long it stays high during the echo - that duration times
# the speed of sound (343 m/s), halved for the round trip, is the
# distance.
#
# HARDWARE HISTORY (2026-09-05, several rounds against real hardware):
#   1. First version used pulseio.PulseIn for echo capture - tearing down
#      the trigger's digitalio object and building a brand-new PulseIn
#      (an RMT peripheral) on every read. Pinned at max range always -
#      RMT setup/teardown took long enough that a close object's echo
#      (as short as ~120us) was over before capture even started.
#      Rewritten to reuse ONE persistent digitalio.DigitalInOut object,
#      just flipping .direction between OUTPUT (trigger) and INPUT
#      (echo) and busy-waiting on .value directly - Arduino's pulseIn()
#      technique, spelled out by hand.
#   2. That fixed capture, but close-range readings jittered between ~0
#      and the real value. Tried a pull-down on the echo pin (electrical
#      noise theory) - didn't help. Tried time.monotonic_ns() instead of
#      time.monotonic() (CircuitPython's Python floats are 32-bit, losing
#      precision on sub-millisecond gaps once the board's uptime grows -
#      kept, since it's strictly more correct, but didn't fix the jitter
#      alone either).
#   3. Tried median-of-3 samples per read() (theory: the ESP32's WiFi
#      stack, a separate higher-priority FreeRTOS task, briefly
#      preempting the busy-wait). This stabilized the jitter but
#      introduced a NEW, large, inconsistent-direction error (160mm
#      measured as ~125mm, then ~45mm after adding inter-ping delays -
#      got WORSE, not better) - ruled out as the wrong theory entirely.
#   4. A standalone script (test_ultrasonic.py, single ping every 300ms,
#      none of the median/delay complexity) measured 160mm as 146.5mm -
#      accurate. This isolated the real cause: 60ms between pings (both
#      the inter-sample gap tried in step 3, AND min_interval_ms below)
#      is simply too fast for this transducer's own mechanical ringing
#      to settle - not WiFi preemption, not float precision. Simplified
#      back to a single ping per read() (median-of-3 was solving the
#      wrong problem) with a much longer min_interval_ms below, matching
#      what the standalone test proved works.
_ULTRASONIC_MAX_RANGE_MM = 3500  # Seeed's rated max for this module is ~350cm
_ULTRASONIC_ECHO_TIMEOUT_S = 0.05  # 50ms >> the ~20ms a max-range echo takes

try:
    _ultrasonic_now_ns = time.monotonic_ns
except AttributeError:
    def _ultrasonic_now_ns():
        return int(time.monotonic() * 1000000000)

def _make_ultrasonic_read(pin):
    import digitalio

    # Created once per subscription, not per read - reused across every
    # call below by flipping .direction, which is a cheap register-level
    # operation. Idles as an input between reads/trigger pulses. Pull.DOWN
    # (not left floating) - cheap hardening against the pin picking up
    # noise during the brief gap before the sensor starts driving its
    # response, though the float-precision issue above (not noise) turned
    # out to be the real cause of the 0mm jitter seen on real hardware.
    io = digitalio.DigitalInOut(pin)
    io.switch_to_input(pull=digitalio.Pull.DOWN)

    def _ping():
        # Trigger: briefly drive the same pin high for >=10us.
        io.switch_to_output(value=False)
        time.sleep(0.000002)
        io.value = True
        time.sleep(0.00001)
        io.value = False
        io.switch_to_input(pull=digitalio.Pull.DOWN)

        # Echo: busy-wait for the pin to go high (echo pulse starts),
        # then busy-wait for it to go low again (echo pulse ends), timing
        # the high duration directly - the same thing Arduino's
        # pulseIn() does, just spelled out by hand, using an integer
        # nanosecond clock (see above) instead of time.monotonic()'s
        # imprecise float.
        timeout_at_ns = _ultrasonic_now_ns() + int(_ULTRASONIC_ECHO_TIMEOUT_S * 1000000000)
        while not io.value:
            if _ultrasonic_now_ns() > timeout_at_ns:
                # No echo ever started - nothing in range (or nothing
                # wired up correctly). Same "read as max distance, not
                # an error" convention as VL53L0X's no-target sentinel
                # above, since this is normal sensor behavior, not a
                # fault.
                return _ULTRASONIC_MAX_RANGE_MM
        pulse_start_ns = _ultrasonic_now_ns()
        while io.value:
            if _ultrasonic_now_ns() > timeout_at_ns:
                return _ULTRASONIC_MAX_RANGE_MM
        pulse_end_ns = _ultrasonic_now_ns()

        echo_us = (pulse_end_ns - pulse_start_ns) / 1000
        return min(_ULTRASONIC_MAX_RANGE_MM, (echo_us * 0.343) / 2)

    def read():
        # Single ping, no median/retry - see the HARDWARE HISTORY note
        # above for why simpler turned out to be more accurate here.
        # Hardware-confirmed accurate 2026-09-05 (via test_ultrasonic.py):
        # 160mm measured as 146.5mm, well within reasonable tolerance.
        return [_ping()]

    def cleanup():
        io.deinit()

    return read, cleanup

GROVE_SENSOR_CATALOG[4] = {
    "needs_pin": True,
    "make_read": _make_ultrasonic_read,
    # Hardware-confirmed 2026-09-05 (see HARDWARE HISTORY above): this
    # transducer's own mechanical ringing needs meaningfully longer than
    # Seeed's own quoted ">=60ms" to fully settle between pings on this
    # unit - 60ms produced large, inconsistent errors; 300ms (matching
    # test_ultrasonic.py, which measured accurately) did not.
    "min_interval_ms": 300,
}
# Not added to _found_sensors below, same reasoning as DHT11 above - this
# entry is always registered (no optional library import to fail), but
# whether a sensor is actually wired up isn't knowable until a widget
# subscribes with a real pin.

# Optional: real-time clock (PCF8563), I2C, fixed address 0x51 - the
# battery-backed clock chip on the Seeed XIAO expansion board (coin cell
# on the back), which keeps time with the board unpowered. Not a Grove
# module, but it sits on the same I2C bus and reads the same way, so it
# is offered through the GroveIn widget like the sensors above.
# GroveIn catalog entry 5 - three readings: hour (0-23), minute,
# second.
#
# READ ONLY. Nothing here sets the clock: run firmware/test/test_rtc.py
# once to set it from an internet time server (it also carries the time
# zone - the chip just counts whatever local time it was given, with no
# notion of zones or daylight saving). Until that's been done, or after
# the battery has been out, the chip's own "lost power" flag is set and
# its time is garbage; read() then returns all zeros rather than
# nonsense values.
#
# Driven directly over I2C (three BCD registers from 0x02), no driver
# library - the bus lock is taken per read and released again, since the
# other I2C devices above (and the OLED) share this same bus.
#
# Hardware-verified 2026-10-09 on a XIAO ESP32-S3 Sense with the
# expansion board, through to the GroveIn widget's three outlets,
# and the battery held the time across a few minutes unpowered. Not
# tried on a C6.
_PCF8563_ADDRESS = 0x51

def _probe_clock(at_boot):
    _clock_i2c = board.I2C()
    while not _clock_i2c.try_lock():
        pass
    try:
        _clock_present = _PCF8563_ADDRESS in _clock_i2c.scan()
    finally:
        _clock_i2c.unlock()
    if not _clock_present:
        raise OSError("no PCF8563")

    _clock_raw = bytearray(3)
    _clock_reg = bytes([0x02])  # seconds, then minutes, hours

    def _bcd(value):
        return (value >> 4) * 10 + (value & 0x0F)

    def _read_clock():
        if not _clock_i2c.try_lock():
            # Something else is mid-transaction on the bus - skip this
            # poll rather than wait; firmata_server.py's update() treats
            # a raised read as "no reading this time".
            raise OSError("I2C bus busy")
        try:
            _clock_i2c.writeto_then_readfrom(_PCF8563_ADDRESS, _clock_reg, _clock_raw)
        finally:
            _clock_i2c.unlock()
        if _clock_raw[0] & 0x80:  # "voltage low" flag - time was lost, never set since
            return [0, 0, 0]
        return [_bcd(_clock_raw[2] & 0x3F), _bcd(_clock_raw[1] & 0x7F), _bcd(_clock_raw[0] & 0x7F)]

    GROVE_SENSOR_CATALOG[5] = {
        "read": _read_clock,
        # The seconds reading only changes once a second; 250ms keeps
        # the widget within a quarter second of the chip without
        # spending bus time on re-reading the same value.
        "min_interval_ms": 250,
    }
    return "PCF8563 clock"

# Every I2C sensor above that can be looked for - DHT11 and the
# Ultrasonic Ranger are always registered, since neither can be found
# until a widget names its pin.
_GROVE_PROBES = (
    (0, _probe_accelerometer),
    (1, _probe_distance),
    (3, _probe_light),
    (5, _probe_clock),
)


def scan_grove_sensors(at_boot=False):
    """Look for every I2C sensor not found yet and add the ones that
    answer to GROVE_SENSOR_CATALOG, in place - FirmataServer and the
    standalone interpreter hold this same dict, so a new sensor works
    at once. Returns the names found this time. A few ms per missing
    sensor (each probe is one failed I2C transaction or two)."""
    found = []
    for sensor_id, probe in _GROVE_PROBES:
        if sensor_id in GROVE_SENSOR_CATALOG:
            continue
        try:
            found.append(probe(at_boot))
        except Exception:
            continue
        # Found by a probe, so a rescan can find it again: if its reads
        # start failing (unplugged), firmata_server.forget_grove_sensor
        # drops it, and the next ask sets it up afresh - a replugged
        # sensor has lost the setup its probe gave it.
        if sensor_id in GROVE_SENSOR_CATALOG:
            GROVE_SENSOR_CATALOG[sensor_id]["rescan"] = True
    return found


print("Grove sensors found:", ", ".join(scan_grove_sensors(at_boot=True)) or "none")
