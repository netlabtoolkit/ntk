"""
NTK Firmata bridge for the Raspberry Pi Pico 2 W, running CircuitPython.

Written and hardware-checked on the original Pico W (RP2040), now
supported on the Pico 2 W (RP2350) only. Notes below marked "Pico W"
or "RP2040" are from that board and not yet re-checked on the Pico 2 W.

Speaks the same byte-level Firmata protocol as Arduino's official
"StandardFirmataWiFi" sketch, over a plain TCP socket on port 3030 - so
this is a drop-in replacement for a WiFi Firmata board as far as NTK is
concerned (see server/modules/nlHardware/NetworkModel.js in the NTK
repo, which already expects exactly this).

Setup:
1. Copy code.py, this file, firmata_server.py, and pins.py onto the
   CIRCUITPY drive, and copy settings-example.toml to settings.toml
   (also on CIRCUITPY) with your own WiFi credentials filled in.
2. Watch the serial console for the IP address DHCP assigns this board.
3. In NTK, add an AnalogIn/AnalogOut/DigitalIn/DigitalOut/Servo widget,
   set its Device dropdown to "Network", and enter that IP with port
   3030.

WiFi mode (settings.toml, NTK_WIFI_MODE) - both actually joined/started
over in code.py, before this module is ever imported; see the comment
at the top of that file for why:
  "station" (default) - join the WiFi named in NTK_WIFI_SSID, as
    above; the board's address comes from that network's DHCP.
  "ap" - the board makes its OWN WiFi network (SoftAP) and is always
    reachable at a fixed 192.168.4.1, port 3030. Use this when there's no
    usable router (workshops, demos, locked-down guest WiFi). The computer
    joins the board's network and loses its normal WiFi/internet while
    joined, and range is shorter than station mode. Configure the network
    name/password with NTK_AP_SSID / NTK_AP_PASSWORD.
"""

import errno
import gc
import json
import os
import sys
import supervisor
import time
import wifi
import socketpool
import microcontroller
import oled_display
import neopixel_output

try:
    import watchdog as _watchdog
except ImportError:  # not every CircuitPython build ships it
    _watchdog = None


# ---------------------------------------------------------------------------
# Status LED
# ---------------------------------------------------------------------------
# The Pico 2 W's on-board user LED (board.LED) is driven as a coarse
# "what is the firmware doing" indicator you can read across a room
# with no serial console attached:
#
#   boot / wake-up ............ one fast 4-blink burst
#   working on WiFi .......... slow steady blink (~1s period)
#   WiFi up, no client yet ... a quick double-pulse every ~2s
#   client connected ......... solid on
#
# All best-effort: if the LED pin can't be claimed (a board without one,
# or the pin already in use) every call below is a silent no-op.
# Hardware-verified 2026-09-30: this board's LED is active-HIGH (pin
# high = lit) - the opposite of the XIAO ESP32-C6's active-low LED -
# hence no inversion in _led_write() here.

_led = None

# Non-blocking background patterns: a tuple of (lit?, hold_seconds) steps,
# cycled forever by led_tick(). led_wake_blink() is the one blocking one
# (a short burst, only at boot, before anything time-sensitive).
_LED_CONNECTING = ((True, 0.5), (False, 0.5))
_LED_WAITING = ((True, 0.05), (False, 0.2), (True, 0.05), (False, 2.0))
# A single, steady pulse once a second - a "heartbeat" - while the
# standalone interpreter is actively driving hardware on its own
# (whether idle-waiting for a client, or being watched by one in
# monitor mode). Deliberately a different RHYTHM (one blink, not two)
# from _LED_WAITING, not just a different rate, so the two read as
# different states at a glance rather than "waiting, but faster/slower" -
# added 2026-09-21 so standalone-vs-normal-handoff is visible without
# needing the serial console open.
_LED_STANDALONE_RUNNING = ((True, 0.15), (False, 0.85))
# Two even pulses a second - a client is watching (Monitor Device) but
# NOT in control; the interpreter is still driving hardware itself,
# same as _LED_STANDALONE_RUNNING, just with an extra pulse to show
# someone's watching. Deliberately reuses that one-pulse rhythm's
# timing rather than inventing a new one, so the two read as "the same
# state, plus one" rather than unrelated patterns - added 2026-09-21
# alongside _LED_STANDALONE_RUNNING, same reasoning.
_LED_MONITORING = ((True, 0.15), (False, 0.15), (True, 0.15), (False, 0.55))
# Three quick blinks, then a pause - gave up on the WiFi network and
# stays offline (#141). Unlike every other pattern, so "no WiFi" can't
# be mistaken for "still connecting".
_LED_NO_WIFI = ((True, 0.08), (False, 0.15), (True, 0.08), (False, 0.15), (True, 0.08), (False, 1.5))

_led_pattern = None
_led_step = 0
_led_next_change = 0.0
_led_solid = False  # led_solid_on() is in effect - see led_reclaim()


def _led_init():
    global _led
    try:
        import board
        import digitalio

        _led = digitalio.DigitalInOut(board.LED)
        _led.direction = digitalio.Direction.OUTPUT
        _led_write(False)
    except Exception as e:
        print("(status LED unavailable:", e, ")")
        _led = None


def _led_write(lit):
    if _led is not None:
        try:
            _led.value = lit  # active-high: pin high = lit
        except Exception:
            pass


def led_wake_blink():
    """Boot signal: a short fast burst the instant the firmware starts,
    before any WiFi work - "the board woke up and is running code.py"."""
    for _ in range(4):
        _led_write(True)
        time.sleep(0.06)
        _led_write(False)
        time.sleep(0.1)


def led_set_pattern(pattern):
    """Select the non-blocking background blink pattern (None leaves the
    LED as-is). Cheap to call every loop - only re-arms on a change."""
    global _led_pattern, _led_step, _led_next_change, _led_solid
    _led_solid = False
    if pattern is not _led_pattern:
        _led_pattern = pattern
        _led_step = 0
        _led_next_change = 0.0  # take effect on the next led_tick()


def led_tick():
    """Advance the current background pattern. Call often - returns
    immediately until the next step is actually due, so it's safe to
    drop into any poll loop next to feed()."""
    global _led_step, _led_next_change
    if _led is None or _led_pattern is None:
        return
    now = time.monotonic()
    if now < _led_next_change:
        return
    lit, hold = _led_pattern[_led_step]
    _led_write(lit)
    _led_step = (_led_step + 1) % len(_led_pattern)
    _led_next_change = now + hold


def led_solid_on():
    """Client connected - stop blinking and hold the LED on."""
    global _led_solid
    led_set_pattern(None)
    _led_solid = True
    _led_write(True)


def led_release():
    """A widget wants the board LED as a pin (24 - see pins.py and
    firmata_server.status_led_pin): stop the status light and free the
    pin. The patterns carry on being chosen while it's released, but
    nothing is shown."""
    global _led
    if _led is not None:
        try:
            _led.deinit()
        except Exception:
            pass
        _led = None


def led_reclaim():
    """The widget let go of the board LED: take it back for the status
    light and show the current state straight away."""
    global _led_next_change
    if _led is None:
        _led_init()
        _led_next_change = 0.0
        if _led_solid:
            _led_write(True)


# ---------------------------------------------------------------------------
# Hang recovery
# ---------------------------------------------------------------------------
# The failure this guards against: this module is running, the board
# looks dead, and neither Ctrl-C nor Thonny's Stop button gets a REPL
# back - because the hang is inside a C-level call (board.I2C() probing
# a bus with no pull-ups, a wedged socket) where the CircuitPython VM
# never runs to service an interrupt.
#
# Two layers here (a third, the escape hatch, runs earlier - in code.py,
# before this module is even imported - see that file's own comment):
#   1. Hardware watchdog (RESET mode) - if the main loop stops feeding
#      it, the chip hard-resets. RESET is the only mode that recovers a
#      C-level hang; WatchDogMode.RAISE needs the VM, which is exactly
#      what's stuck. feed() is called after each boot milestone and every
#      server-loop iteration.
#   2. Reset-loop guard - if the last few resets were all the watchdog
#      firing, something is persistently wedged; stop rebooting into it
#      and sit at the REPL so it can be fixed.
#
# A related but separate problem, NOT a hang: the WiFi radio silently
# dropping off the network (station mode) while this module keeps
# running and polling normally, with nothing here able to notice on its
# own - see _check_wifi_still_connected()'s own docstring for the
# hardware-verified failure and its own bounded reset-and-rejoin fix.

_NVM_WDT_COUNT = 0           # microcontroller.nvm byte index for layer 2
_MAX_WDT_RESETS = 3

_NVM_WIFI_RECONNECT_COUNT = 1  # separate nvm byte - see _check_wifi_still_connected()
_MAX_WIFI_RECONNECT_RESETS = 5
# Set once _check_wifi_still_connected() stops checking for good (no
# WiFi name set, or it gave up) - see that function.
_wifi_check_off = False

_wdt = None


def _reset_loop_guard():
    """Layer 2. Runs first. If we just came back from a watchdog reset,
    bump a counter in NVM; once it hits _MAX_WDT_RESETS in a row, clear
    it and drop to the REPL instead of booting the server again. Any
    other reset reason (power-on, RESET button, soft reboot) clears the
    counter. Silently skipped if this build has no usable nvm."""
    try:
        was_watchdog = (
            microcontroller.cpu.reset_reason is microcontroller.ResetReason.WATCHDOG
        )
        if was_watchdog:
            count = microcontroller.nvm[_NVM_WDT_COUNT] + 1
            microcontroller.nvm[_NVM_WDT_COUNT] = count
            print("Recovered from a watchdog reset (%d in a row)." % count)
            if count >= _MAX_WDT_RESETS:
                microcontroller.nvm[_NVM_WDT_COUNT] = 0
                print(
                    "\n*** %d watchdog resets in a row - something is stuck.\n"
                    "*** Firmata NOT started so you can get in and fix it.\n"
                    "*** The REPL is available now.\n" % _MAX_WDT_RESETS
                )
                sys.exit()
        elif microcontroller.nvm[_NVM_WDT_COUNT] != 0:
            # Only write on a real change - nvm is flash, and this runs
            # every boot.
            microcontroller.nvm[_NVM_WDT_COUNT] = 0
        # A WiFi-drop reset is a SOFTWARE reset; anything else (RESET
        # button, power-on, a fresh plug-in) starts the WiFi retries
        # over, which is what "press reset to try again" means.
        if (microcontroller.cpu.reset_reason is not microcontroller.ResetReason.SOFTWARE
                and microcontroller.nvm[_NVM_WIFI_RECONNECT_COUNT] != 0):
            microcontroller.nvm[_NVM_WIFI_RECONNECT_COUNT] = 0
    except Exception:
        pass


def _use_existing_watchdog():
    """code.py's _connect_station() already armed the hardware watchdog
    for every station-mode boot (the default path, and AP mode's own
    fallback if start_ap() failed - see that file's module docstring)
    before this module was ever imported. This just points feed()
    (called throughout this module) at that same watchdog, rather than
    re-arming it: hardware-verified 2026-09-19 - re-setting mode/timeout
    on an already-armed watchdog raises "Invalid argument" on this
    CircuitPython build, which was silently leaving _wdt as None and
    starving the already-running watchdog of feed() calls for the rest
    of the session (a real, live bug - the watchdog was still armed and
    counting down with nothing feeding it)."""
    global _wdt
    if _watchdog is None:
        return
    try:
        _wdt = microcontroller.watchdog
    except Exception as e:
        print("(watchdog unavailable:", e, ")")
        _wdt = None


def feed():
    """Pet the watchdog. Safe to call anywhere, any number of times;
    does nothing if the watchdog isn't armed. Also the board clock's
    internet sync (board_clock.tick(), cheap until a sync is due), since
    every loop on the board calls this."""
    if _wdt is not None:
        try:
            _wdt.feed()
        except Exception:
            pass
    try:
        board_clock.tick()
    except Exception as e:
        print("Clock sync:", e)


def clear_reset_loop_count():
    """Called once the server has been healthy for a while - a real
    successful run, so forget any earlier watchdog resets AND any
    earlier WiFi-drop-triggered resets (see
    _check_wifi_still_connected() - a real recovery deserves a clean
    slate for both counters, not just the watchdog one)."""
    try:
        if microcontroller.nvm[_NVM_WDT_COUNT] != 0:
            microcontroller.nvm[_NVM_WDT_COUNT] = 0
            print("Healthy run - watchdog-reset counter cleared.")
        if microcontroller.nvm[_NVM_WIFI_RECONNECT_COUNT] != 0:
            microcontroller.nvm[_NVM_WIFI_RECONNECT_COUNT] = 0
            print("Healthy run - WiFi-reconnect counter cleared.")
    except Exception:
        pass


def _check_wifi_still_connected():
    """Hardware-verified 2026-09-19: the WiFi radio can silently drop
    off the network (wifi.radio.connected goes False) while this board
    is just sitting in run_server()'s accept-wait loop, with nothing in
    that loop able to notice - it just keeps polling accept() forever,
    genuinely believing it's still reachable, until someone physically
    power-cycles it. An "ugly hack" fix rather than a real root cause:
    if the radio's dropped, just reset the whole board - the exact same
    boot path already proven to reconnect cleanly every time (see
    code.py's own module docstring) is far more reliable than trying to
    patch together a live reconnect from inside this module, which
    risks the same heap-fragmentation failure documented there for
    wifi.radio.connect()/start_ap() calls made from in here.

    Bounded via its own nvm counter (separate from the watchdog one) so
    a genuinely unreachable network (router down, wrong password) can't
    turn into an infinite fast reboot loop - after
    _MAX_WIFI_RECONNECT_RESETS in a row with no healthy run in between,
    this gives up and leaves the board sitting disconnected instead of
    keeps resetting. Station mode only - in AP mode this board IS the
    access point, so wifi.radio.connected (the station-side property)
    doesn't apply the same way. Skipped entirely on a build with no
    usable nvm.

    Tried 2026-09-30 (Pico W/RP2040): bracketing the property read below
    with a freshly armed short watchdog (arm, read wifi.radio.connected,
    disarm), on the theory that this call - like wifi.radio.ap_info,
    see _print_rssi()'s comment - might hang rather than raise on this
    platform. Reverted: it broke the Display widget's live (non-
    standalone) updates to the physical OLED, which worked before this
    change was deployed and stopped working once it was - not yet
    reconfirmed working again post-revert. microcontroller.watchdog is
    very likely the SAME underlying object this module's shared feed()
    calls throughout the live per-connection loop (see
    _use_existing_watchdog()) - arming
    then disarming it from inside this periodic idle-loop check most
    likely left it in a state that interfered with those calls once a
    client connected, even though this function itself only ever runs
    from the idle accept-wait loop. Left unguarded again; the ap_info
    hang this was modeled on remains fixed (that one's cosmetic-only,
    so it was safe to just remove outright instead)."""
    global _wifi_check_off
    if _ap_mode_active or _wifi_check_off or wifi.radio.connected:
        return
    # 2026-12-03: two endless reset loops fixed here (each reset pops
    # "Disk Not Ejected Properly" on the Mac it's plugged into):
    # - no WiFi name in settings.toml: there's nothing to reconnect to,
    #   so a reset can never help - it reset every 5 s, forever.
    # - giving up used to set the counter back to 0 and return, so the
    #   next check 5 s later started a new round of 5 resets. Now the
    #   counter stays at the limit (cleared by a RESET-button press or
    #   power-on, see _reset_loop_guard) and checking stops.
    if not os.getenv("NTK_WIFI_SSID"):
        _wifi_check_off = True
        print("No WiFi name (NTK_WIFI_SSID) in settings.toml - not resetting to reconnect.")
        return
    try:
        count = microcontroller.nvm[_NVM_WIFI_RECONNECT_COUNT] + 1
        if count > _MAX_WIFI_RECONNECT_RESETS:
            _wifi_check_off = True
            print(
                "\n*** WiFi dropped %d times in a row with no healthy run "
                "in between - giving up on auto-reconnect.\n"
                "*** Staying disconnected; press RESET to try again.\n"
                % _MAX_WIFI_RECONNECT_RESETS
            )
            return
        microcontroller.nvm[_NVM_WIFI_RECONNECT_COUNT] = count
        print("WiFi dropped - resetting to reconnect (%d in a row)." % count)
    except Exception:
        # No usable nvm on this build - reset anyway rather than silently
        # staying disconnected forever, just without the loop-guard bound.
        print("WiFi dropped - resetting to reconnect.")
    microcontroller.reset()


# pins.py probes each configured Grove I2C sensor (LIS3DHTR, VL53L0X) at
# import time, via board.I2C() calls that can hang at the C driver level
# rather than raising quickly if that bus currently has no pull-ups, a
# disconnected sensor mid-transaction, or similar - a hang like that
# blocks before CircuitPython's VM ever gets a chance to check for a
# Ctrl-C, and can even keep Thonny's Stop button from working. The
# watchdog, armed in run() below before this happens, is what recovers
# that now - it'll reset the board, and the reset-loop guard breaks the
# cycle if it keeps happening.
from firmata_server import (
    FirmataServer,
    START_SYSEX,
    END_SYSEX,
    STANDALONE_MONITOR_REQUEST,
    encode_standalone_monitor_reply,
    DEVICE_STATUS_REQUEST,
    DEVICE_STATUS_WAITING,
    DEVICE_STATUS_STANDALONE,
    encode_device_status_reply,
)
from pins import PIN_TABLE, GROVE_SENSOR_CATALOG, scan_grove_sensors
import firmata_server
# A Grove sensor plugged in after boot is found when something asks for
# it - see firmata_server.grove_rescan.
firmata_server.grove_rescan = scan_grove_sensors
# The board's clock (plans/board-clock.md): from the clock chip now, if
# fitted; NTK and the internet set it later.
import board_clock
board_clock.boot()
# The board LED doubles as pin 24 for widgets - see
# firmata_server.status_led_pin. It's active-high here, and on the WiFi
# chip, so it can't be dimmed: AnalogOut turns it on at half and above.
try:
    import board as _board
    firmata_server.status_led_pin = _board.LED
    firmata_server.status_led_name = "D24"
    firmata_server.status_led_dimmable = False
    firmata_server.status_led_release = led_release
    firmata_server.status_led_reclaim = led_reclaim
    firmata_server.status_led_active_low = False
except AttributeError:
    pass

# Boot-time default: every digital-capable pin driven LOW rather than
# left floating, for the window before ANYTHING has claimed the board
# (no standalone patch loaded, no client connected yet) - found
# 2026-09-25 that FirmataServer._drive_unclaimed_pins_low() (see
# firmata_server.py) only runs when a FirmataServer actually gets
# constructed, which does NOT happen at all during this idle window
# (neither the standalone interpreter's own instance nor a per-
# connection one exists yet), so a pin left HIGH by a PREVIOUS session
# (e.g. an AnalogOut widget) stayed HIGH indefinitely with nothing here
# to notice or correct it - exactly the "boots with a pin on" symptom
# this fixes. A plain digitalio list here, not a FirmataServer, since
# there's no per-pin mode/reporting bookkeeping needed for this
# temporary role - just "hold everything low until a real owner takes
# over". Released (see _release_boot_default_pins) right before
# whichever real owner claims the board next, so there's no lasting
# pin-conflict with FirmataServer's own claim.
_boot_default_pins = []


def _claim_boot_default_pins():
    import board
    import digitalio
    for (board_pin, _analog_channel, _virtual_read) in PIN_TABLE:
        # The board LED is the status light until a widget asks for it.
        if board_pin is None or board_pin is firmata_server.status_led_pin:
            continue
        try:
            io = digitalio.DigitalInOut(board_pin)
            io.switch_to_output(value=False)
            _boot_default_pins.append(io)
        except Exception:
            pass


def _release_boot_default_pins():
    """Safe to call more than once (e.g. on every new client connection,
    not just the first) - a no-op once the list is already empty from
    an earlier release."""
    while _boot_default_pins:
        io = _boot_default_pins.pop()
        try:
            io.deinit()
        except Exception:
            pass


# Standalone patch execution (see plans/standalone-patch-export.md) - v1,
# not on every board yet, so this whole feature is optional. Deliberately
# checks for standalone_patch.json's presence FIRST, before ever
# importing standalone_interpreter - hardware-verified 2026-09-20:
# importing that module (even as compiled bytecode, even completely
# unused) is not free, and an ordinary live-connected session with no
# standalone patch should never pay any part of that cost. See
# standalone_interpreter.py's own module docstring for why it MUST be
# deployed as standalone_interpreter.mpy (compiled via mpy-cross), never
# as raw .py source - that was the actual root cause of a real WiFi
# reliability regression, not just a style preference.
STANDALONE_PATCH_PATH = "standalone_patch.json"


# Key NTK adds to a pushed patch to ask for the save-across-a-restart
# path - see _handle_push_patch_request. Must match
# StandardFirmataModel.js's SAVE_AFTER_RESTART_KEY.
_SAVE_AFTER_RESTART_KEY = "__ntkSaveAfterRestart"

# microcontroller.nvm layout for a stashed patch. Bytes 0 and 1 are the
# watchdog/WiFi counters above. boot.py reads the flag byte too (same
# index and value, hardcoded there - it can't import this module).
_NVM_STASH_FLAG = 8          # _NVM_STASH_MAGIC while a stash is waiting
_NVM_STASH_LENGTH = 9        # 4 bytes, big-endian; 0 = erase the patch
_NVM_STASH_DATA = 13
_NVM_STASH_MAGIC = 0xA5


def _patch_stash_problem(patch_json, is_erase):
    """None if this patch can be stashed in non-volatile memory, else a
    short reason (goes into the push reply)."""
    try:
        capacity = len(microcontroller.nvm) - _NVM_STASH_DATA
    except Exception:
        return "this board has no non-volatile memory to save through"
    size = 0 if is_erase else len(patch_json.encode("utf-8"))
    if size > capacity:
        return "too large to save without USB: %d bytes, limit %d" % (size, capacity)
    return None


def _stash_patch_for_save(patch_json, is_erase):
    data = b"" if is_erase else patch_json.encode("utf-8")
    nvm = microcontroller.nvm
    nvm[_NVM_STASH_DATA:_NVM_STASH_DATA + len(data)] = data
    nvm[_NVM_STASH_LENGTH:_NVM_STASH_LENGTH + 4] = len(data).to_bytes(4, "big")
    nvm[_NVM_STASH_FLAG] = _NVM_STASH_MAGIC  # last: only valid once the rest is in place


def _finish_stashed_patch_save():
    """Second half of the save-across-a-restart path: called once at
    import time, before the standalone patch is loaded. If boot.py found
    a stash it has mounted the filesystem writable-from-code for this
    boot; write (or erase) the patch file, clear the stash, and restart
    again so the board comes back in its normal mode, where a computer
    can write to the CIRCUITPY drive. The flag is cleared whatever
    happens, so a failure here can never turn into a restart loop."""
    try:
        nvm = microcontroller.nvm
        if nvm is None or nvm[_NVM_STASH_FLAG] != _NVM_STASH_MAGIC:
            return
    except Exception:
        return
    try:
        length = int.from_bytes(bytes(nvm[_NVM_STASH_LENGTH:_NVM_STASH_LENGTH + 4]), "big")
        if length == 0:
            try:
                os.remove(STANDALONE_PATCH_PATH)
            except OSError as e:
                if getattr(e, "errno", None) != errno.ENOENT:
                    raise
            print("Stashed push: standalone patch erased")
        else:
            with open(STANDALONE_PATCH_PATH, "wb") as f:
                f.write(bytes(nvm[_NVM_STASH_DATA:_NVM_STASH_DATA + length]))
            print("Stashed push: standalone patch saved (%d bytes)" % length)
    except Exception as e:
        print("Stashed push: could NOT save the patch:", e)
    try:
        nvm[_NVM_STASH_FLAG] = 0
    except Exception as e:
        print("Stashed push: couldn't clear the stash flag:", e)
        return  # don't restart on a flag that would bring us straight back here
    print("Restarting into normal mode...")
    microcontroller.reset()


def _load_standalone_patch(for_live_client=False, patch_from_memory=None):
    """(Re)loads STANDALONE_PATCH_PATH into a fresh StandaloneInterpreter
    and sets the module-level _standalone to it (None if no file exists,
    it's malformed, or it's rejected as incompatible). Called once at
    import time below, and again - safely, without a reboot - by
    _handle_push_patch_request and _handle_reload_standalone_request
    whenever a new patch lands on disk.

    Safe to call at ANY time, not just at boot: this only ever runs
    while _standalone (if any) is already in its released state -
    either never claimed yet (first boot), or released because a real
    client is currently connected (always true when a push/reload
    request is in flight, since that's the only way either message can
    arrive at all - see run_server()'s explicit-handoff release_hardware()
    call right after accept()). Building a fresh interpreter and
    swapping it in has nothing to conflict with. The new interpreter is
    NOT claimed here - that happens naturally the next time a client
    disconnects (run_server()'s own claim_hardware()/release_hardware()
    handoff), exactly like a boot-time-loaded one. This is what makes a
    reboot unnecessary for either request - found 2026-09-25, replacing
    an earlier version of both handlers that called microcontroller.reset()
    unconditionally, on the mistaken assumption that _standalone being a
    module-level object built once meant it could never be swapped
    while running."""
    global _standalone
    _standalone = None
    # patch_from_memory: an already-parsed patch to run WITHOUT it being
    # on disk - see _handle_push_patch_request's read-only fallback.
    if patch_from_memory is None:
        try:
            os.stat(STANDALONE_PATCH_PATH)
            has_patch = True
        except OSError:
            has_patch = False

        if not has_patch:
            return

    print("Loading standalone patch...")

    # This file must ship as standalone_interpreter.mpy only (see that
    # file's own module docstring) - but CircuitPython's import prefers
    # a same-named .py over a .mpy when BOTH exist in the same
    # directory, so a stray .py (e.g. left over from Thonny, or an old
    # dev deploy) silently shadows every .mpy update from then on, with
    # no error and nothing in the console to suggest why. Hit for real
    # 2026-09-28: a stale .py from days earlier shadowed several rounds
    # of .mpy updates - `import standalone_interpreter` kept returning
    # code from the wrong file, only caught by directly querying
    # PORTABLE_TYPE_IDS over the REPL. Self-heal here instead of
    # silently misbehaving again: a .py with this exact name should
    # never legitimately exist on a deployed device, so just remove it.
    try:
        os.stat("standalone_interpreter.py")
        print("WARNING: standalone_interpreter.py found on device - this shadows standalone_interpreter.mpy and should never exist here. Deleting it.")
        try:
            os.remove("standalone_interpreter.py")
        except OSError as e:
            # Expected on a default (host-writable) setup - this board
            # is read-only from code unless NTK_REMOUNT_FOR_CODE_WRITES
            # is set (see boot.py). Delete it yourself via Finder/Thonny
            # instead - it'll keep shadowing every .mpy update until
            # then.
            print("WARNING: couldn't delete it (%s) - delete standalone_interpreter.py yourself via Finder/Thonny, or every future .mpy update will keep being silently ignored." % e)
    except OSError:
        pass  # normal case - no stray .py present

    try:
        from standalone_interpreter import StandaloneInterpreter, load_patch_file
    except ImportError:
        print("Standalone patch present but standalone_interpreter import failed")
        return

    if patch_from_memory is not None:
        patch = patch_from_memory
    else:
        patch = load_patch_file(STANDALONE_PATCH_PATH)
    if patch is None:
        return

    candidate = StandaloneInterpreter(PIN_TABLE, GROVE_SENSOR_CATALOG)
    if candidate.load(patch):
        _standalone = candidate
        # Only "ready to run... when NTK disconnects" from the push/
        # reload callers below (called while a client is always
        # connected already, at that exact moment - see this
        # function's own docstring) - at boot (the module-level call
        # right after this function's definition), run_server() claims
        # it and starts ticking immediately, no client ever having been
        # connected to disconnect FROM, so that phrasing would be
        # backwards there. Callers pass explicitly rather than this
        # function guessing from context.
        if for_live_client:
            print("Standalone patch loaded and compatible:", STANDALONE_PATCH_PATH, "- ready to run standalone once NTK disconnects or switches to Monitor")
        else:
            print("Standalone patch loaded and compatible:", STANDALONE_PATCH_PATH)
    else:
        print("Standalone patch present but rejected:", candidate.error)


_standalone = None
_finish_stashed_patch_save()  # may restart the board - see its docstring
_load_standalone_patch()  # for_live_client=False: boot-time, no client ever connected yet


def _handle_push_patch_request(firmata):
    """Called from run_server()'s main per-connection loop when
    firmata.pending_push_patch is set (see firmata_server.py's
    PUSH_PATCH_REQUEST handling) - writes the received JSON to
    STANDALONE_PATCH_PATH and reloads it via _load_standalone_patch(),
    in place, no reboot. NTK's own StandaloneCompatibility.js check
    already runs host-side before a push is ever sent, but this still
    does its own json.loads() sanity check before writing/acking - a
    truncated or corrupted transmission (unlikely, but not otherwise
    caught anywhere in this path) would otherwise silently overwrite a
    good patch with something _load_standalone_patch() then rejects,
    with no feedback that anything went wrong.

    A patch with zero widgets is a deliberate ERASE, not a real push
    (added 2026-09-23, reusing this same request rather than a separate
    command) - deletes STANDALONE_PATCH_PATH instead of writing a
    valid-but-inert empty patch to it, then reloads (which just sets
    _standalone back to None, since the file's gone).

    Real bug, hardware-verified 2026-09-30: os.remove() on a read-only
    filesystem (this board's own boot.py default - see this function's
    outer except below) raises OSError with errno 30 (EROFS), same as
    open(..., "w") does in the normal-push branch below - but this
    branch used to catch ANY OSError here and treat it as "nothing was
    saved", silently swallowing EROFS along with the genuine ENOENT
    (file doesn't exist) case. Result: the erase silently failed on a
    read-only setup, but still replied success and reloaded whatever
    was already on disk - unchanged, since it was never actually
    deleted. Only ENOENT is treated as "nothing to erase" now;
    anything else (EROFS included) re-raises into the outer except,
    which already knows how to fall back to NTK's local-CIRCUITPY-mount
    write path for a real push - the erase case needs that exact same
    fallback, not a silently-ignored failure."""
    patch_json = firmata.pending_push_patch
    firmata.pending_push_patch = None
    parsed = None
    save_after_restart = False
    try:
        parsed = json.loads(patch_json)  # raises ValueError if malformed - caught below
        # NTK adds this key when it re-sends a push the board has just
        # said it can't save directly - see the read-only fallback in
        # the except branch below. It's an instruction, not part of the
        # patch, so it's removed before anything is stored.
        if parsed.pop(_SAVE_AFTER_RESTART_KEY, False):
            save_after_restart = True
            patch_json = json.dumps(parsed)
        if not parsed.get("widgets"):
            try:
                os.remove(STANDALONE_PATCH_PATH)
                print("Standalone patch erased (empty patch received)")
            except OSError as e:
                if getattr(e, "errno", None) == errno.ENOENT:
                    print("Standalone patch erase requested, but none was saved")
                else:
                    raise
            firmata.send_push_patch_reply(True)
            _load_standalone_patch(for_live_client=True)
            return

        with open(STANDALONE_PATCH_PATH, "w") as f:
            f.write(patch_json)
        firmata.send_push_patch_reply(True)
        print("Standalone patch received (%d bytes) - reloading it" % len(patch_json))
        _load_standalone_patch(for_live_client=True)
    except Exception as e:
        # errno 30 (EROFS) is the expected, routine outcome whenever
        # this board's boot.py hasn't remounted for code writes (its
        # own default - see boot.py's docstring) - NOT a real failure
        # by itself, since NTK's local-CIRCUITPY-mount push fallback
        # (StandardFirmataModel.js, macOS only) picks up from exactly
        # this reply and completes the write a different way. Only
        # printed calmly here for that reason; any OTHER exception
        # still prints as a real failure, since those aren't expected
        # or handled by that fallback. Added 2026-09-25 after this
        # printing as "Push patch failed" made a normal, working push
        # look broken from the device's own console.
        if getattr(e, "errno", None) == 30 and parsed is not None:
            is_erase = not parsed.get("widgets")
            # First choice: make the filesystem writable from code just
            # for this write. CircuitPython allows that at runtime
            # whenever no computer has the CIRCUITPY drive mounted - a
            # board on a charger or battery - which is exactly the case
            # NTK's own CIRCUITPY-drive fallback can't help with (found
            # 2026-10-05: an S3 with its USB drive enabled, running on
            # its own, refused every push as "read-only").
            if _save_patch_with_remount(patch_json, is_erase):
                try:
                    firmata.send_push_patch_reply(True)
                except Exception:
                    pass
                print("Standalone patch %s over the network (filesystem remounted for the write) - reloading" % ("erased" if is_erase else "saved"))
                _load_standalone_patch(for_live_client=True)
                return
            # The runtime remount was refused. That is NOT only "a
            # computer has the drive": CircuitPython refuses it on a board
            # that has never had its drive mounted since power-up too,
            # i.e. the normal WiFi-only deployment (hardware-observed
            # 2026-10-05, right after the remount attempt above was
            # added - the push was still not saved with no USB attached
            # at all). The one place a remount always works is boot.py.
            # So the save is done across a restart: stash the patch in
            # non-volatile memory, restart, boot.py sees the stash and
            # mounts the filesystem writable-from-code, and
            # _finish_stashed_patch_save() writes the file and restarts
            # once more into the normal (computer-writable) mode.
            #
            # Only done when NTK explicitly asks (save_after_restart).
            # On the first, plain push this branch just runs the patch
            # from memory and says what's possible in the reply - NTK may
            # have this board's drive mounted itself, in which case it
            # saves the file that way and no restart is needed at all.
            # The phrases in the reply are what StandardFirmataModel.js's
            # pushPatch() looks for.
            stash_problem = _patch_stash_problem(patch_json, is_erase)
            if save_after_restart and stash_problem is None:
                _stash_patch_for_save(patch_json, is_erase)
                try:
                    firmata.send_push_patch_reply(True)
                except Exception:
                    pass
                print("Standalone patch stashed - restarting to save it")
                time.sleep(0.5)  # let the reply leave before the radio goes down
                microcontroller.reset()
            try:
                _load_standalone_patch(for_live_client=True, patch_from_memory=None if is_erase else parsed)
                if stash_problem is None:
                    e = "%s (running from memory, not saved; can save after restart)" % e
                else:
                    e = "%s (running from memory, not saved; %s)" % (e, stash_problem)
            except Exception as load_error:
                print("Couldn't run the pushed patch from memory:", load_error)
            print("Receiving standalone patch... can't save it directly; running it from memory")
        elif getattr(e, "errno", None) == 30:
            print("Receiving standalone patch... NTK will send it via the CIRCUITPY drive")
        else:
            print("Push patch failed:", e)
        try:
            firmata.send_push_patch_reply(False, str(e))
        except Exception:
            pass  # connection may already be in a bad state - nothing more to do


def _save_patch_with_remount(patch_json, is_erase):
    """Writes (or, for an erase, deletes) STANDALONE_PATCH_PATH after
    remounting the filesystem writable-from-code, then hands write
    access back to the host side. Returns True if the file ended up as
    asked. storage.remount() raises when the CIRCUITPY drive is mounted
    by a computer - the one situation this can't be used in - and
    that's reported as False, not an error."""
    import storage
    try:
        storage.remount("/", readonly=False)
    except Exception:
        return False
    try:
        if is_erase:
            try:
                os.remove(STANDALONE_PATCH_PATH)
            except OSError as e:
                if getattr(e, "errno", None) != errno.ENOENT:
                    raise
        else:
            with open(STANDALONE_PATCH_PATH, "w") as f:
                f.write(patch_json)
        return True
    except Exception as e:
        print("Push patch: write failed even after remounting:", e)
        return False
    finally:
        # Back to the default (see boot.py): writable from a computer,
        # read-only from code - so plugging the board in later still
        # gives normal Finder/Thonny access.
        try:
            storage.remount("/", readonly=True)
        except Exception:
            pass


def _handle_reload_standalone_request(firmata):
    """Called from run_server()'s main per-connection loop when
    firmata.reload_standalone_requested is set (see firmata_server.py's
    RELOAD_STANDALONE_REQUEST handling). For when standalone_patch.json
    was written some OTHER way than a normal Push over this connection -
    specifically, NTK's local-CIRCUITPY-mount Push fallback
    (StandardFirmataModel.js, macOS only), which writes the file
    directly through the host filesystem with no signal to the device
    at all otherwise. Just re-reads and reloads - doesn't write
    anything itself, unlike _handle_push_patch_request above."""
    firmata.reload_standalone_requested = False
    try:
        _load_standalone_patch(for_live_client=True)
        firmata.send_reload_standalone_reply(True)
    except Exception as e:
        print("Reload standalone patch failed:", e)
        try:
            firmata.send_reload_standalone_reply(False, str(e))
        except Exception:
            pass


_display_last_lines = None
_display_last_sent = 0.0
# The newest text the Display widget asked for, whether or not it has
# been written yet - see _flush_display_text().
_display_wanted_lines = None
# Minimum time between OLED writes for Display widget text (each one is
# a real, blocking I2C write). Was 1.0s, then 0.3s (an Encoder's value
# visibly lagged the knob, 2026-10-29); standalone_interpreter.py's
# display_out step uses the same value.
_DISPLAY_MIN_INTERVAL_S = 0.1

# Standalone patches with any of these steps get extra ticks between
# accept() polls - see run_server().
_EXTRA_TICK_STEPS = ('neopixel_out', 'enc_in', 'display_out')


def _accept_timeout():
    """How long each accept() poll waits while no client is connected -
    the standalone patch ticks once per poll. 1s with no patch; 100ms for
    a patch; 34ms (the NeoPixel throttle's ~30Hz) for a patch with a
    NeoPixel, Encoder or Display, which need smooth, frequent frames."""
    if _standalone is None:
        return 1
    if any(step[0] in _EXTRA_TICK_STEPS for step in _standalone.steps):
        return 0.034
    return 0.1


def _handle_display_text_request(firmata):
    """Called from run_server()'s main per-connection loop when
    firmata.pending_display_text is set (see firmata_server.py's
    DISPLAY_TEXT_REQUEST handling) - decodes the JSON array of up to
    three strings the Display widget sent and forwards it to
    oled_display.set_lines(). No reply sent (see DISPLAY_TEXT_REQUEST's
    own comment in firmata_server.py for why) - a malformed payload or
    an absent display are both silently harmless, same as every other
    oled_display call in this firmware.

    Change-detection + a minimum interval (_DISPLAY_MIN_INTERVAL_S), same guard
    standalone_interpreter.py's own display_out step already applies
    (see its comment) and for the exact same reason: hardware-verified
    2026-09-30 - this call site had NO throttle at all before, unlike
    standalone's deliberate one, so a live connection could drive
    oled_display.set_lines() as fast as the Display widget's own
    inlets changed (every value tick, potentially many times a
    second) - a real, blocking I2C write each time, exactly the "would
    measurably slow things down" risk oled_display.py's own docstring
    warns about. Reusing the same 1.0s floor keeps live and standalone
    mode behaving consistently instead of live mode being silently
    unthrottled."""
    global _display_wanted_lines
    payload = firmata.pending_display_text
    firmata.pending_display_text = None
    try:
        _display_wanted_lines = list(json.loads(payload))
        _flush_display_text()
    except Exception as e:
        print("Display widget: bad DISPLAY_TEXT_REQUEST payload:", e)


def _reset_display_text_state():
    """Forget what the Display widget last asked for and what was last
    written. Called when a client takes over: the standalone patch
    writes to the same OLED lines directly, so what this module thinks
    is on screen may no longer be - and a first request that happened
    to equal the old one would be skipped as "already showing"."""
    global _display_last_lines, _display_wanted_lines
    _display_last_lines = None
    _display_wanted_lines = None
    # And blank them: whatever the standalone patch or the last session
    # left there isn't this client's. A Display widget in the client's
    # patch sends its own lines as soon as it connects; a patch without
    # one now shows nothing rather than stale text.
    oled_display.set_lines([])


def _flush_display_text():
    """Writes _display_wanted_lines to the OLED if it differs from what's
    showing and the minimum interval has passed. Called when a request
    arrives AND on every pass of run_server()'s per-connection loop.

    The second call is the point. The throttle used to live entirely in
    _handle_display_text_request(): a request arriving inside the
    interval was simply dropped. If that happened to be the LAST one -
    the value the input finally settled on - the OLED kept showing an
    intermediate value until something changed again. With a jittery
    input something always did, within a second; once AnalogIn's
    smoothing was good enough to hold a reading still (2026-10-05) the
    display visibly lagged or stuck on a stale number. Now a request
    that can't be written yet is kept and written as soon as it can be."""
    global _display_last_lines, _display_last_sent
    if _display_wanted_lines is None or _display_wanted_lines == _display_last_lines:
        return
    now = time.monotonic()
    if (now - _display_last_sent) < _DISPLAY_MIN_INTERVAL_S:
        return
    _display_last_lines = list(_display_wanted_lines)
    _display_last_sent = now
    oled_display.set_lines(_display_last_lines)


def _handle_neopixel_request(firmata):
    """Called from run_server()'s main per-connection loop when
    firmata.pending_neopixel_config is set (see firmata_server.py's
    NEOPIXEL_REQUEST handling) - decodes the JSON config object the
    NeoPixel widget sent and hands it to neopixel_output.set_config().
    No reply sent, no throttle here - the widget itself throttles its
    own vu-mode stream (the only mode that sends anywhere near often),
    same division of responsibility DIGITAL_MESSAGE/ANALOG_MESSAGE
    already have (firmware just applies whatever it's sent, the sender
    paces itself)."""
    payload = firmata.pending_neopixel_config
    firmata.pending_neopixel_config = None
    try:
        config = json.loads(payload)
        neopixel_output.set_config(firmata, config)
    except Exception as e:
        print("NeoPixel widget: bad NEOPIXEL_REQUEST payload:", e)


def _handle_pull_patch_request(firmata):
    """Called from run_server()'s main per-connection loop when
    firmata.pull_patch_requested is set. Deliberately re-reads
    STANDALONE_PATCH_PATH from disk rather than reflecting _standalone's
    in-memory state, so a pull always reports the actual file - which
    could in principle differ from what _standalone loaded at boot
    (there's no code path that writes this file other than a push
    today, but reading the live file is the more honest answer to "what
    would this device run if rebooted right now" regardless)."""
    firmata.pull_patch_requested = False
    try:
        with open(STANDALONE_PATCH_PATH, "r") as f:
            patch_json = f.read()
        firmata.send_pull_patch_reply(patch_json)
    except OSError:
        firmata.send_pull_patch_reply(None)

# Filled in by run() - needed by run_server() below, but only known once
# code.py hands off (it owns FIRMATA_PORT so the SoftAP success message
# over there can mention the same port number).
FIRMATA_PORT = 3030
_ap_mode_active = False  # set by run() - gates the RSSI log in run_server()

# Not necessarily defined in every CircuitPython build's errno module, so
# hardcoded rather than referenced as errno.ENOTCONN. Seen empirically on
# real XIAO ESP32-C6 hardware: recv_into() can spuriously raise this right
# after accept() returns, before the underlying lwIP connection state has
# finished settling - the connection is actually fine. Only tolerated for
# a brief window after connecting (see CONNECTION_GRACE_PERIOD_S) so a
# genuine later disconnect via this same errno still gets caught.
ENOTCONN = 128
CONNECTION_GRACE_PERIOD_S = 2

# A client that sends nothing for this long is gone (#162). NTK sends a
# version request every 5 s as a heartbeat (NetworkModel.js), so a live
# NTK is never this quiet. A Mac that goes to sleep - or loses WiFi -
# leaves its connection open but silent, and with nothing for the board
# to send it either (no inputs reporting), the board waited on it
# forever, still "controlled": NTK's reconnect after waking was never
# answered ("in use by another computer"), as a board serves one client
# at a time. Shorter than NTK's own 15 s (HEARTBEAT_TIMEOUT_MS), so the
# board has always let go by the time NTK gives up and reconnects; still
# two missed heartbeats plus margin, so a WiFi hiccup doesn't drop it.
CLIENT_SILENCE_TIMEOUT_S = 12


# How long send_all() will keep retrying on EAGAIN (ordinary
# backpressure - see below) before giving up and treating the
# connection as dead. Hardware-verified 2026-09-19: EAGAIN doesn't
# reliably flip to a real disconnect error (ECONNRESET/EPIPE) when the
# peer vanishes mid-send on this socket implementation - the retry loop
# below can spin on EAGAIN forever, watchdog-fed the whole time (so it
# never even resets), with the connection silently dead. From NTK's
# side this looked exactly like "widget connects, gets one reading,
# then nothing ever again" - not a WiFi/DHCP issue as first suspected,
# a real bug in this loop's own missing bound.
SEND_RETRY_TIMEOUT_S = 5


def send_all(conn, data, on_wait=None):
    # socket.send() returns the number of bytes actually accepted, same
    # as POSIX send() - it can legitimately send fewer than requested
    # (especially right after accept(), before this appears to have
    # caused problems on this hardware) and raising no exception either
    # way, so a bare conn.send(data) can silently drop bytes. This loops
    # until every byte is confirmed sent.
    sent_total = 0
    view = memoryview(data)
    retry_deadline = None
    while sent_total < len(data):
        try:
            n = conn.send(view[sent_total:])
        except OSError as e:
            if e.errno == errno.EAGAIN:
                # Non-blocking socket (conn.settimeout(0)): send() can
                # raise EAGAIN when the outgoing TCP buffer is
                # momentarily full - ordinary backpressure, not a real
                # error. Seen on real hardware: a burst of rapid analog
                # reporting eventually outran what the link could
                # drain. Busy-poll until there's room instead of giving
                # up - but pet the watchdog on every spin (a real bug
                # until this fix: wiring an AnalogIn straight into a
                # Servo/output creates exactly this sustained rapid-
                # report burst, this loop was the only potentially-long
                # wait anywhere in the whole run_server() loop with no
                # feed() of its own, and outrunning the watchdog's 20s
                # here hard-reset the board mid-send - looking like a
                # random crash, not backpressure).
                feed()
                if retry_deadline is None:
                    retry_deadline = time.monotonic() + SEND_RETRY_TIMEOUT_S
                elif time.monotonic() > retry_deadline:
                    # Stuck on EAGAIN this long - treat the peer as
                    # gone rather than spinning forever (see this
                    # function's own module-level comment above).
                    raise OSError(errno.ECONNRESET, "send_all() gave up after %ds of EAGAIN" % SEND_RETRY_TIMEOUT_S)
                # Also keep servicing INCOMING data (on_wait, when given -
                # see run_server()) while stuck waiting for outgoing room.
                # Without this, a sustained flood on the outgoing side
                # (e.g. that same AnalogIn->Servo wiring, which reports
                # fast enough to keep this retry loop busy for a while)
                # starves recv_into() of ever running again until the
                # current send fully drains - incoming Servo/output
                # writes pile up unprocessed the whole time, looking
                # exactly like "the servo stopped working" even though
                # the watchdog fix above already stops it from crashing.
                if on_wait is not None:
                    on_wait()
                # Give the WiFi stack time to drain the buffer rather
                # than spinning on send() (see the XIAO firmware's copy).
                time.sleep(0.005)
                continue
            # Anything else (e.g. ECONNRESET/EPIPE because the peer
            # closed the connection) is a real failure - let it
            # propagate so run_server()'s loop notices and reports the
            # disconnect, instead of retrying forever on a socket that
            # will never accept data again.
            raise
        if n == 0:
            raise OSError("send() accepted 0 bytes")
        sent_total += n


_RSSI_EVERY_S = 60   # idle only: a scan holds the board for about 0.7 s


def _scan_rssi():
    """Our network's signal from a WiFi scan, or None. wifi.radio.ap_info
    raises NotImplementedError on the Pico 2 W (CircuitPython 10.3.1);
    a scan took 0.7 s and kept the connection (2026-12-19)."""
    me = os.getenv("NTK_WIFI_SSID")
    best = None
    try:
        for n in wifi.radio.start_scanning_networks():
            if n.ssid == me and (best is None or n.rssi > best):
                best = n.rssi
    except Exception as e:
        print("(WiFi signal check failed:", e, ")")
    try:
        wifi.radio.stop_scanning_networks()
    except Exception:
        pass
    return best


def _print_rssi():
    if not _ap_mode_active:
        print("(WiFi RSSI:", _scan_rssi(), ")")
        return
    # Old note: wifi.radio.ap_info is disabled entirely on this board - hardware-
    # verified 2026-09-30 (Pico W/RP2040): not just the empty-message
    # exception this used to catch and print ("(RSSI check failed: )"),
    # but a real hang - correlated live with a Pull-patch request that
    # connected, then the board became unreachable (network AND serial
    # console both unresponsive) until physically power-cycled. Unlike
    # a quick exception, a genuine C-level hang can't be caught from
    # Python, and this board's watchdog can't safely wrap it either
    # (see code.py's own comment on the 8s RP2040 cap fighting the 10s
    # WiFi connect timeout - same class of problem here). Simplest safe
    # fix: never call it on this board, rather than trying to make an
    # unreliable blocking call "safe" after the fact.
    print("(WiFi RSSI: not available on this board)")


def _check_keypress():
    """Non-blocking serial keystroke check for on-demand diagnostic
    prints - same serial_bytes_available pattern as code.py's escape
    hatch, just polled here instead of at boot. Called from both
    run_server()'s accept-wait loop and its while-connected loop, so
    these work regardless of whether a real client is currently
    connected. 'v' prints the standalone interpreter's live inlet/outlet
    values, 't' reprints its patch topology (both silently a no-op with
    no standalone patch loaded), 'r' prints the current WiFi RSSI
    (silently a no-op in AP mode), 'm' prints current free memory.
    Replaces the old automatic every-10s RSSI log, which printed
    constantly whether anyone was looking at the console or not.

    'm' specifically exists so free-memory checks (relevant to this
    board's real, previously-hit heap-fragmentation crashes - see
    code.py's own module docstring) can be read from INSIDE the normal
    running loop, undisturbed - checking via a Ctrl-C/REPL interrupt
    instead changes the very state being measured (unwinds whatever
    stack frames were active, and can itself drop the WiFi connection
    or trigger a watchdog reset - both hardware-verified elsewhere this
    session), so a reading taken that way doesn't reflect real steady-
    state operation. gc.collect() first so this reports genuinely-
    reclaimed free memory, not memory that's dead but not yet swept -
    a HIGHER number after collect() than before would itself indicate
    reclaimable garbage was piling up between passes."""
    if not supervisor.runtime.serial_bytes_available:
        return
    key = sys.stdin.read(1)
    if key == "v" and _standalone is not None:
        _standalone.print_values()
    elif key == "t" and _standalone is not None:
        _standalone.print_topology()
    elif key == "r":
        _print_rssi()
    elif key == "m":
        gc.collect()
        print("Free memory:", gc.mem_free(), "bytes")
    elif key == "g":
        # Look for Grove sensors plugged in since boot, then start any
        # the standalone patch was waiting for.
        found = firmata_server.rescan_grove_sensors()
        if not found:
            print("Grove rescan: nothing new")
        if _standalone is not None:
            _standalone.retry_grove_sensors()
    elif key == "d" and _standalone is not None:
        tracing = _standalone.toggle_dcc_trace()
        if tracing is None:
            print("No DCC widgets in this patch")
        else:
            print("DCC trace", "on - every line to (>) and from (<) the station" if tracing else "off")


_MONITOR_REQUEST_BYTES = bytes([START_SYSEX, STANDALONE_MONITOR_REQUEST, END_SYSEX])
_STATUS_REQUEST_BYTES = bytes([START_SYSEX, DEVICE_STATUS_REQUEST, END_SYSEX])
_MONITOR_PEEK_WINDOW_S = 0.3
_MONITOR_PUSH_INTERVAL_S = 0.3


def _peek_for_special_request(conn):
    """Non-blocking peek at a freshly-accepted connection for an
    immediate STANDALONE_MONITOR_REQUEST or DEVICE_STATUS_REQUEST sysex
    - either lets a client ask something about this device without
    taking over from a running standalone patch (see
    plans/standalone-patch-export.md for monitor mode; DEVICE_STATUS_
    REQUEST is a newer, lighter one-shot "is anything already running
    here" probe, added 2026-09-30). Must run BEFORE the normal explicit-
    handoff release_hardware() call, in the narrow window right after
    accept() - once that release happens the interpreter has already
    given up its pins, so there would be nothing live left to monitor
    (status doesn't care either way, but shares this same early window
    since both are recognized the same way).

    Bounded to a short window (not the 5s a normal firmata-io client
    silently sits for before starting its own handshake - see
    FirmataServer.on_connect's comment) so every ordinary connection
    only ever pays this as a brief, fixed delay, not something that
    scales with a slow/absent handshake.

    Returns (request_type, leftover_bytes) - request_type is "monitor",
    "status", or None. Real bug, hardware-found 2026-09-21: this reads
    bytes off the socket to check them, and a normal (non-special)
    client's own opening handshake bytes can land in that same window -
    discarding them (the original behavior) silently desynced that
    connection's Firmata byte stream from the very first read, breaking
    every widget on it, recovering only once it disconnected and a
    fresh connection/tick cycle began. The caller must feed
    leftover_bytes into the real FirmataServer once it's constructed,
    for any bytes read here that turned out not to be a special
    request."""
    conn.settimeout(0)
    peek_buffer = bytearray(8)
    buf = bytearray()
    deadline = time.monotonic() + _MONITOR_PEEK_WINDOW_S
    while time.monotonic() < deadline:
        try:
            n = conn.recv_into(peek_buffer)
        except OSError:
            n = 0
        if n:
            buf.extend(peek_buffer[:n])
            prefix = bytes(buf[:3])
            if prefix == _MONITOR_REQUEST_BYTES:
                return "monitor", b""
            if prefix == _STATUS_REQUEST_BYTES:
                return "status", b""
            if len(buf) >= 3:
                return None, bytes(buf)  # some other client - hand back what we read
        time.sleep(0.01)
    return None, bytes(buf)


def _serve_status_connection(conn, addr):
    """Alternate to both the normal per-connection takeover AND monitor
    mode - answers a single DEVICE_STATUS_REQUEST with whether a
    standalone patch is currently loaded, then closes. Never touches
    _standalone (no release_hardware(), no claim_hardware()) and works
    even when no standalone patch is loaded at all (unlike monitor mode,
    which only makes sense once one is) - purely a status snapshot for
    NTK to poll before deciding whether to connect for real. See
    firmata_server.py's DEVICE_STATUS_REQUEST comment for why this
    can't also report "controlled"/"monitored" - those mean some OTHER
    connection already holds the device's one connection slot, so this
    probe can't get through to ask in the first place."""
    status = DEVICE_STATUS_STANDALONE if _standalone is not None else DEVICE_STATUS_WAITING
    try:
        send_all(conn, encode_device_status_reply(status))
    except OSError:
        pass
    try:
        conn.close()
    except Exception:
        pass


def _serve_monitor_connection(conn, addr):
    """Alternate to the normal per-connection FirmataServer takeover -
    the standalone interpreter keeps ticking and owning every pin
    exactly as if nothing connected at all; this just periodically
    reports its live widget values to the monitoring client instead.
    Any incoming bytes from this client (e.g. a dragged widget trying
    to write a value) are read and silently discarded - a monitoring
    connection can't affect the running patch, by design (see the
    write-while-monitoring design decision in the session that added
    this)."""
    print("Client connected from", addr, "(monitor mode)")
    oled_display.set_mode("monitored")
    led_set_pattern(_LED_MONITORING)
    read_buffer = bytearray(64)
    # Fixed-cadence schedule (next_push += interval), not "elapsed
    # since last push, then reset from now" - the latter drifts: any
    # one push that takes longer than usual (a slow WiFi send is
    # common, not rare) permanently shifts every push after it later
    # by that same amount, compounding into visibly uneven gaps over
    # time instead of a steady rhythm - reported as "choppy" timing via
    # hands-on testing 2026-09-22, once monitor mode's other bugs were
    # fixed enough to actually see it.
    next_push = time.monotonic() + _MONITOR_PUSH_INTERVAL_S
    try:
        while True:
            feed()
            led_tick()
            _standalone.tick()
            _check_keypress()
            now = time.monotonic()
            if now >= next_push:
                next_push += _MONITOR_PUSH_INTERVAL_S
                if next_push <= now:
                    # Fell more than one full interval behind (e.g. a
                    # send stalled this loop for a while) - catching up
                    # one interval at a time here would fire a burst of
                    # queued pushes back to back instead. Snap forward
                    # to resume cleanly at the normal cadence.
                    next_push = now + _MONITOR_PUSH_INTERVAL_S
                for wid in _standalone.widgets:
                    fields = _standalone.monitor_fields(wid)
                    if not fields:
                        continue
                    try:
                        send_all(conn, encode_standalone_monitor_reply(wid, fields))
                    except OSError as e:
                        print("(monitor disconnect reason: send errno", e.errno, "args", e.args, ")")
                        return
            try:
                n = conn.recv_into(read_buffer)
                if n == 0:
                    print("(monitor disconnect reason: recv_into returned 0)")
                    return
            except OSError as e:
                if e.errno != errno.EAGAIN:
                    print("(monitor disconnect reason: recv_into errno", e.errno, "args", e.args, ")")
                    return
    finally:
        try:
            conn.close()
        except Exception:
            pass
        print("Monitor client disconnected")
        # Monitor mode only ever exists while a standalone patch is
        # already running (see this function's own docstring) - it
        # resumes that same state on disconnect, never "waiting".
        oled_display.set_mode("standalone")
        led_set_pattern(_LED_STANDALONE_RUNNING)


def run_server():
    pool = socketpool.SocketPool(wifi.radio)
    server_socket = pool.socket(pool.AF_INET, pool.SOCK_STREAM)
    try:
        server_socket.setsockopt(pool.SOL_SOCKET, pool.SO_REUSEADDR, 1)
    except Exception:
        pass  # not critical if unsupported on this CircuitPython build
    server_socket.bind(("0.0.0.0", FIRMATA_PORT))
    server_socket.listen(1)
    # Without a timeout, accept() blocks at the C level with no way for
    # CircuitPython to service a keyboard interrupt (Ctrl+C) or the REPL
    # in the meantime - the board looks completely hung until a
    # connection happens to arrive. Polling in a short loop instead
    # keeps the board responsive while idle.
    #
    # A much shorter timeout when a standalone patch is loaded - the
    # accept-wait loop below is also where its tick() runs (see the
    # explicit-handoff design in plans/standalone-patch-export.md), and a
    # full second per accept() poll would cap it at ~1Hz, far too slow
    # for real hardware control (the 2026-09-17 performance spike showed
    # hundreds of Hz achievable). No standalone patch loaded - the
    # existing 1s idle-poll behavior is unchanged.
    #
    # Bisection step 2026-09-21: loosened from 0.02s to 0.1s (10Hz
    # instead of 50Hz) - testing whether the very tight poll/tick loop
    # (real GPIO I/O every cycle, 50x more accept() syscalls than idle)
    # was competing for CPU time against the WiFi stack's own background
    # servicing on this single-core chip. Reliability with a patch
    # actually loaded and ticking measured at 7/12 (~58%) across two
    # trial batches at 0.02s, notably worse than the ~92% measured
    # yesterday with the interpreter merely imported but idle (which
    # never touched this timeout at all, since _standalone was None
    # then) - this is the leading hypothesis for that gap, not yet
    # confirmed. 10Hz is still far above the ~1Hz idle case and should
    # be plenty for pot-turning/button-pressing interaction; revisit if
    # a real use case needs faster response than that.
    current_timeout = _accept_timeout()
    server_socket.settimeout(current_timeout)
    feed()
    print("Firmata server listening on port", FIRMATA_PORT)
    # WiFi is up and we're listening but nobody's connected yet - switch
    # from the "working on WiFi" blink to whichever idle pattern applies.
    led_set_pattern(_LED_STANDALONE_RUNNING if _standalone is not None else _LED_WAITING)

    # Covers the window before ANYTHING else claims the board - see
    # _claim_boot_default_pins's own comment. Released just below (if a
    # standalone patch is about to claim hardware) or later, right
    # before the first real client connection constructs its own
    # FirmataServer (which then holds pins low itself via
    # _drive_unclaimed_pins_low) - never left floating in between.
    _claim_boot_default_pins()

    if _standalone is not None:
        _release_boot_default_pins()
        _standalone.claim_hardware()
        oled_display.set_mode("standalone")
        print("Standalone interpreter running (no client connected)")
        print("Press 'v' for live values, 't' for topology, 'r' for WiFi RSSI, 'm' for free memory, 'g' to look for Grove sensors, 'd' to trace DCC lines, at any time on this console.")
        print("(Click in this pane, press the desired key, and hit Enter.)")
    else:
        oled_display.set_mode("waiting")
        print("Press 'r' for WiFi RSSI, 'm' for free memory, 'g' to look for Grove sensors, 'd' to trace DCC lines, at any time on this console.")
        print("(Click in this pane, press the desired key, and hit Enter.)")

    # Steady-state post-init reading - WiFi up, server listening,
    # standalone interpreter claimed (including any OSC sockets/pins it
    # needed) if present, nobody connected yet. Taken here, after
    # everything above has actually run, so it's the truest "fully
    # booted, ready to serve" snapshot - the baseline to compare later
    # 'm' keypress readings against as the board keeps running. See
    # _check_keypress()'s own comment for why this has to be read from
    # inside the running loop, not via a REPL interrupt, to mean
    # anything.
    gc.collect()
    print("Free memory at boot:", gc.mem_free(), "bytes")

    read_buffer = bytearray(128)

    # If we ran this long without the watchdog firing, this is a healthy
    # boot - forget any earlier watchdog resets so the reset-loop guard
    # starts fresh. Done inside the loop below so a hang that only shows
    # up under load still accumulates toward the guard's limit.
    server_started_at = time.monotonic()
    reset_count_cleared = False
    last_wifi_check = time.monotonic()
    last_rssi_scan = time.monotonic() - 50  # first scan 10 s after the server starts
    # A background device-status poll (see _serve_status_connection)
    # connects, gets one reply, and disconnects almost instantly -
    # without this, each one cycles this outer loop back around to
    # print "Waiting for Client to connect..." again right away, and
    # NTK's own status bar polls every 10-20s, hardware-verified
    # 2026-09-30 to measurably clutter the console with prints that
    # don't reflect anything actually changing. Suppressed only for
    # the one loop iteration immediately following a status check, not
    # generally - a real client connecting still prints normally.
    _suppress_next_waiting_print = False

    while True:
        if not _suppress_next_waiting_print:
            print("Waiting for Client to connect...")
        _suppress_next_waiting_print = False
        conn = None
        while conn is None:
            feed()  # accept() blocks the VM for up to 1s per poll (0.1s - see above - while a standalone patch is loaded)
            led_tick()
            if _standalone is not None:
                _standalone.tick()
                # This loop only reaches tick() once per accept() poll
                # (10Hz - see settimeout()'s own hard-won history just
                # below, NOT to be shortened again) - too slow for a
                # fast NeoPixel chase/rainbow to look smooth (found
                # 2026-10-01: visibly skips LEDs above speed 60, smooth
                # in live/controlled mode where the serving loop has no
                # equivalent ceiling). Squeezing in a few extra ticks
                # here, WITHOUT touching accept()'s own timeout/syscall
                # rate, isolates the one variable (tick() rate) from
                # the one already confirmed to compete with the WiFi
                # stack (accept() syscalls) - not yet independently
                # hardware-verified that this isolation actually holds,
                # only that it doesn't touch the same mechanism.
                # Gated on the patch actually having a NeoPixel step so
                # every other standalone patch keeps its existing 10Hz
                # responsiveness untouched - this trades some of that
                # polling rate away (adds ~100ms per iteration) only
                # when something's actually using it.
                #
                # 0.034s between ticks, not 0.025s (the first attempt,
                # hardware-verified 2026-10-01 to make NO difference) -
                # neopixel_output.tick()'s own internal throttle
                # (_MIN_TICK_INTERVAL_S, 1/30s ~= 0.0333s) silently
                # no-ops any call sooner than that since the last REAL
                # update, so 0.025s-spaced calls were mostly being
                # swallowed rather than producing extra frames at all -
                # this wasn't a "not enough improvement" gap, it was
                # close to zero improvement. Spacing just past the
                # throttle's own floor means every one of these calls
                # should count.
                #
                # Encoder and Display patches too, since 2026-10-29: at
                # 10Hz a knob's value on the OLED visibly lagged the
                # turning. The step outlet's 100ms hold also wants more
                # than one tick to land in.
                #
                # Replaced 2026-12-14: the three extra ticks came in a
                # burst, then accept() held the loop for 100ms, so a
                # NeoPixel animation ran ~100ms and froze ~100ms
                # ("stuttering badly"). Such a patch now polls accept()
                # every 34ms instead (_accept_timeout below), one tick
                # per poll - even frames at the LED throttle's ~30Hz.
                # The 2026-09-21 WiFi unreliability that pushed the poll
                # out to 100ms was later traced to a .py interpreter
                # (not the .mpy), not to the poll rate.
            want_timeout = _accept_timeout()
            if want_timeout != current_timeout:
                server_socket.settimeout(want_timeout)
                current_timeout = want_timeout
            _check_keypress()
            if not reset_count_cleared and time.monotonic() - server_started_at > 30:
                clear_reset_loop_count()
                reset_count_cleared = True
            if time.monotonic() - last_wifi_check > 5.0:
                last_wifi_check = time.monotonic()
                _check_wifi_still_connected()  # resets the board if the radio dropped - see its own docstring
                # wifi.radio.ap_info isn't available here (see
                # _scan_rssi); a scan stands in, once a minute, only
                # with no NTK connected and no standalone patch running,
                # since it holds the board for about 0.7 s.
                if (not _ap_mode_active and _standalone is None and
                        time.monotonic() - last_rssi_scan > _RSSI_EVERY_S):
                    last_rssi_scan = time.monotonic()
                    _rssi = _scan_rssi()
                    if _rssi is not None:
                        oled_display.set_status(rssi=_rssi)
            try:
                conn, addr = server_socket.accept()
            except OSError:
                pass  # timed out with no connection yet - keep polling
        # Peeked for on EVERY connection (not just when a standalone
        # patch is loaded) - DEVICE_STATUS_REQUEST works either way,
        # unlike STANDALONE_MONITOR_REQUEST which only makes sense with
        # a patch actually running. _peek_for_special_request itself
        # still returns "monitor" even with no patch loaded; that case
        # is treated as "not actually special" below and falls through
        # to the normal handoff - but the 3 monitor-request bytes it
        # already consumed have to be restored as leftover first, or
        # they'd be silently dropped, desyncing that connection's
        # Firmata byte stream from its very first read (the exact class
        # of bug _peek_for_special_request's own docstring warns about).
        _peeked_leftover = b""
        _request_type, _peeked_leftover = _peek_for_special_request(conn)
        if _request_type == "status":
            _serve_status_connection(conn, addr)
            _suppress_next_waiting_print = True
            continue
        if _request_type == "monitor" and _standalone is None:
            _peeked_leftover = _MONITOR_REQUEST_BYTES
        if _request_type == "monitor" and _standalone is not None:
            # Monitoring connection - the interpreter keeps every pin
            # and keeps ticking exactly as if nothing connected; see
            # _serve_monitor_connection's own docstring. Explicitly
            # does NOT fall through to the explicit-handoff release
            # below - this is the whole point of monitor mode.
            _serve_monitor_connection(conn, addr)
            continue
        if _standalone is not None:
            # Explicit handoff (plans/standalone-patch-export.md) - a real
            # client is taking over now, so release every pin the
            # interpreter claimed before firmata (below) claims the same
            # physical pins for itself. Without this, its pin-mode setup
            # hits "already in use" and silently fails.
            _standalone.release_hardware()
            print("Standalone interpreter paused (client connected)")
        try:
            # Disables Nagle, so small packets (most Firmata messages are
            # 2-4 bytes) go out immediately instead of waiting to coalesce.
            conn.setsockopt(pool.IPPROTO_TCP, pool.TCP_NODELAY, 1)
        except Exception:
            pass  # not critical if unsupported on this CircuitPython build
        print("Client connected from", addr)
        oled_display.set_mode("controlled")
        # wifi.radio.ap_info disabled on this board - see _print_rssi()'s
        # own comment (hardware-verified 2026-09-30: a real hang, not
        # just an exception, correlated live with a Pull-patch request
        # that connected then made the board unreachable).
        led_solid_on()

        # Releases the boot-default pins (see _claim_boot_default_pins)
        # if they're still held - only actually does anything the FIRST
        # time a client ever connects with no standalone patch loaded;
        # a no-op on every later reconnect, since they were already
        # released by then. FirmataServer's own construction below
        # immediately re-claims every pin LOW itself either way (see
        # _drive_unclaimed_pins_low), so there's no gap where a pin
        # goes back to floating even momentarily.
        _release_boot_default_pins()
        firmata = FirmataServer(PIN_TABLE, GROVE_SENSOR_CATALOG)
        # on_connect() just registers the send callback - it deliberately
        # sends nothing itself (see the comment on FirmataServer.on_connect
        # in firmata_server.py for why: NTK's host-side firmata-io library
        # only kicks off its handshake from its own 5-second "no version
        # yet" fallback timer, so NTK will appear to do nothing for up to
        # 5 seconds after "NTK connected" - that's expected, not a hang.
        def _drain_incoming_once():
            # Best-effort, single non-blocking recv while send_all() is
            # stuck retrying on backpressure (see its own comment) - keeps
            # incoming Servo/output writes flowing even during a sustained
            # outgoing flood, instead of only ever being read once the
            # current send fully drains. Errors (EAGAIN - nothing
            # available right now, or a real disconnect) are deliberately
            # swallowed here; the outer loop's own recv_into() call
            # handles a genuine disconnect on its next iteration same as
            # always.
            try:
                n = conn.recv_into(read_buffer)
                if n:
                    firmata.feed(read_buffer[:n])
            except OSError:
                pass

        firmata.on_connect(lambda data: send_all(conn, data, on_wait=_drain_incoming_once))
        if _peeked_leftover:
            # Bytes read off this connection by _peek_for_special_request
            # while checking whether it was a monitor/status client - it
            # wasn't (or was a monitor request with no patch to monitor),
            # so they're real Firmata protocol bytes this client already
            # sent and is not going to send again. Must be fed in before
            # the main loop below starts its own recv_into, or they're
            # simply gone - see _peek_for_special_request's docstring.
            firmata.feed(_peeked_leftover)
        conn.settimeout(0)
        connected_at = time.monotonic()
        last_heard_at = connected_at
        _reset_display_text_state()

        try:
            while True:
                feed()
                # This loop uses conn.settimeout(0) (fully non-blocking)
                # so it can service both directions of the connection
                # without ever blocking. A tiny sleep here costs nothing
                # perceptible (sampling intervals are milliseconds
                # already) but avoids a pointless 100%-CPU busy-spin
                # between iterations.
                time.sleep(0.001)
                # 'r' on the console prints RSSI on demand (see
                # _check_keypress) - replaces the old automatic every-10s
                # log, which printed constantly regardless of whether
                # anyone was watching the console.
                _check_keypress()
                if not reset_count_cleared and time.monotonic() - server_started_at > 30:
                    clear_reset_loop_count()
                    reset_count_cleared = True
                disconnected = False
                in_grace_period = (time.monotonic() - connected_at) < CONNECTION_GRACE_PERIOD_S
                try:
                    n = conn.recv_into(read_buffer)
                    if n == 0:
                        disconnected = True  # peer closed the connection cleanly
                        print("(disconnect reason: recv_into returned 0)")
                    else:
                        last_heard_at = time.monotonic()
                        firmata.feed(read_buffer[:n])
                except OSError as e:
                    # EAGAIN just means "no data available right now" on
                    # this non-blocking socket - keep looping. ENOTCONN
                    # right after connecting is the spurious lwIP quirk
                    # described above - also not a real disconnect.
                    # Anything else (e.g. ECONNRESET when the server side
                    # forcibly closes the connection, as NTK does when a
                    # widget referencing this device is removed, or
                    # ENOTCONN well after the grace period) is real.
                    if e.errno == errno.EAGAIN:
                        pass
                    elif e.errno == ENOTCONN and in_grace_period:
                        pass
                    else:
                        disconnected = True
                        print("(disconnect reason: recv_into errno", e.errno, "in_grace_period", in_grace_period, ")")

                if not disconnected and time.monotonic() - last_heard_at > CLIENT_SILENCE_TIMEOUT_S:
                    disconnected = True
                    print("(disconnect reason: nothing from NTK for %d s - its computer slept or lost WiFi)" % CLIENT_SILENCE_TIMEOUT_S)

                if not disconnected:
                    try:
                        firmata.update()
                    except OSError as e:
                        if e.errno != errno.EAGAIN:
                            disconnected = True
                            print("(disconnect reason: update() errno", e.errno, "args", e.args, ")")

                if not disconnected:
                    # See firmata_server.py's PUSH_PATCH_REQUEST/
                    # PULL_PATCH_REQUEST/RELOAD_STANDALONE_REQUEST
                    # handling - these flags are only ever set from
                    # inside firmata.feed() above (called via the
                    # recv_into branch earlier this same iteration), so
                    # checking them here is never more than one loop
                    # iteration stale.
                    handled = True
                    if firmata.pending_push_patch is not None:
                        _handle_push_patch_request(firmata)
                    elif firmata.pull_patch_requested:
                        _handle_pull_patch_request(firmata)
                    elif firmata.reload_standalone_requested:
                        _handle_reload_standalone_request(firmata)
                    elif firmata.pending_display_text is not None:
                        _handle_display_text_request(firmata)
                    elif firmata.pending_neopixel_config is not None:
                        _handle_neopixel_request(firmata)
                    else:
                        handled = False
                    # A request (a Push can take a while) came from NTK and
                    # held this loop - not silence.
                    if handled:
                        last_heard_at = time.monotonic()

                # Unconditional, not part of the elif chain above - the
                # strip free-runs its pattern off time.monotonic() every
                # iteration regardless of whether any sysex request
                # arrived this one (see neopixel_output.py's own module
                # docstring for why). Self-throttled internally, so this
                # is a cheap no-op both when nothing's configured yet and
                # on every iteration faster than its own tick interval.
                neopixel_output.tick(firmata)

                # Same shape as the NeoPixel tick above: a Display
                # request that arrived too soon after the last OLED
                # write is waiting here to go out - see
                # _flush_display_text(). A cheap comparison when there's
                # nothing to do.
                _flush_display_text()

                if disconnected:
                    break
        finally:
            firmata.release_all_pins()
            neopixel_output.release()
            try:
                conn.close()
            except Exception:
                pass
            print("Client disconnected")
            # Back to waiting for the next client - or resuming the
            # standalone patch, if one's loaded (see the claim_hardware()
            # call just below).
            oled_display.set_mode("standalone" if _standalone is not None else "waiting")
            # The client's Display text is gone with it - the standalone
            # patch's Display (if any) redraws on its first tick.
            _reset_display_text_state()
            led_set_pattern(_LED_STANDALONE_RUNNING if _standalone is not None else _LED_WAITING)
            if _standalone is not None:
                # Explicit handoff, the other direction - the client that
                # was driving outputs is gone, so the interpreter reclaims
                # the same pins and resumes ticking in the outer loop.
                _standalone.claim_hardware()
                print("Standalone interpreter resumed (client disconnected)")


def _run_offline(reason):
    """No WiFi (#141): code.py gave up on the network. Nothing can
    connect, so instead of run_server() just run the standalone patch,
    if there is one, until RESET or power-on - with its own LED pattern,
    and no WiFi-dropped resets (there's nothing to reconnect to)."""
    global _wifi_check_off
    _wifi_check_off = True
    led_set_pattern(_LED_NO_WIFI)
    _claim_boot_default_pins()
    patch = _standalone
    if patch is not None:
        try:
            _release_boot_default_pins()
            patch.claim_hardware()
            oled_display.set_mode("standalone")
            print("Standalone interpreter running (offline - %s)" % reason)
        except Exception as e:
            # A patch step that needs the network (OSC, DCC, Cloud) may
            # not start without it.
            print("Standalone patch couldn't start offline:", e)
            patch = None
    if patch is None:
        print("No standalone patch to run - staying offline (%s). Press RESET to try again." % reason)
    started = time.monotonic()
    cleared = False
    while True:
        feed()
        led_tick()
        if patch is not None:
            patch.tick()
            time.sleep(0.034)
        else:
            time.sleep(0.1)
        _check_keypress()
        if not cleared and time.monotonic() - started > 30:
            clear_reset_loop_count()
            cleared = True


def run(ap_started, firmata_port, wifi_error=None):
    """Called by code.py once it's already decided (and, for AP mode,
    already started) the WiFi mode - see that file's own comment for why
    SoftAP has to start there, before this module (with all its function
    definitions) is ever imported.

    ap_started: True if code.py's own start_ap() attempt already
      succeeded - WiFi is up already, so this skips arming the watchdog
      (see below) and just shows the AP's already-printed status.
      False if code.py already joined a station-mode network instead
      (either the normal default, or AP mode's own fallback if
      start_ap() failed over there) - either way, WiFi is ALREADY up by
      the time this runs; code.py does the joining itself now, for the
      same reason it does start_ap() itself - see that file's module
      docstring.
    firmata_port: the TCP port to listen on - code.py owns the literal
      3030 (its own SoftAP success message needs it too), passed through
      here rather than duplicated.
    """
    global FIRMATA_PORT, _ap_mode_active
    FIRMATA_PORT = firmata_port
    _ap_mode_active = ap_started
    # SoftAP has no internet: no time server to ask.
    board_clock.enabled = not ap_started

    _led_init()
    led_wake_blink()  # "the board woke up" - before anything that could hang
    # Slow steady blink from here until run_server() reports it's
    # listening - covers WiFi join (or the wait below), everything.
    led_set_pattern(_LED_CONNECTING)

    _reset_loop_guard()

    # Hardware-verified 2026-09-19: the watchdog/SoftAP conflict
    # documented in code.py isn't limited to the moment start_ap() is
    # called - having the watchdog armed at ALL during an active AP-mode
    # session degrades the AP itself over time (found via bisection: a
    # bare listening socket plus LED ticking kept a stable, joinable
    # SoftAP indefinitely; adding the armed watchdog on top - nothing
    # else changed - made the AP's SSID stop being visible/joinable
    # within the same test). So AP-mode boots run with no watchdog
    # protection at all for the whole session, not just through
    # start_ap() - a real, accepted safety trade-off specific to AP mode
    # on this board/CircuitPython version. Station-mode boots (ap_started
    # is always False there) are completely unaffected and keep full
    # watchdog protection exactly as before.
    if not ap_started:
        _use_existing_watchdog()

    try:
        if wifi_error:
            _run_offline(wifi_error)
        else:
            run_server()
    except BaseException:
        # Ctrl-C on the console, a reload after a file was saved, or a
        # crash: a train the standalone patch is driving would otherwise
        # keep running until the station's heartbeat stops it (~20 s).
        # Stop and release it now, then exit as before.
        if _standalone is not None:
            try:
                _standalone.release_dcc()
            except Exception as e:
                print("Couldn't stop the DCC locos:", e)
        raise
