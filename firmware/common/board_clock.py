"""
The board's clock - plans/board-clock.md.

One clock, the chip's own (rtc.RTC(), what time.localtime() reads), set
from the best source there is:

1. NTK, when it connects (SET_TIME_REQUEST, firmata_server.py) - the
   Mac's local time, with its UTC offset, which is kept for the
   internet sync below.
2. The PCF8563 clock chip on the Seeed XIAO expansion board, at boot,
   when it's fitted and its time is valid.
3. An internet time server (NTP), at boot and every 2 hours after, when
   WiFi has internet access and a UTC offset is known (from NTK, or
   NTK_UTC_OFFSET in settings.toml). Each sync prints how far the clock
   had drifted.

The PCF8563 is written whenever NTK or the internet sets the clock and
the chip's time is invalid or more than 2 s off, so it's right after a
power cut. Shared by every board; on one with no I2C clock chip the
chip steps are skipped.
"""

import os
import time

try:
    import rtc
except ImportError:
    rtc = None

try:
    import microcontroller
    _nvm = microcontroller.nvm
except Exception:
    _nvm = None

# What set the clock last: "none", "ntk", "chip" or "internet".
source = "none"
# time.monotonic() when the clock was last set, and by NTK.
_set_at = None
_ntk_set_at = None

SYNC_INTERVAL_S = 2 * 60 * 60   # Phil, 2026-12-19
_RETRY_S = 60                   # after a failed try
_FIRST_RETRY_S = 10             # the first try after boot usually misses (network not ready)
_REPLY_WAIT_S = 3
_NTK_WINS_S = 2 * 60 * 60       # a sync doesn't overwrite NTK's time for this long
_CHIP_TOLERANCE_S = 2
NTP_SERVER = "pool.ntp.org"
_NTP_TO_UNIX = 2208988800

# microcontroller.nvm bytes 9 and 10 (0, 1 and 8 are used elsewhere):
# the UTC offset NTK last sent, in quarter hours + 64, and a marker.
_NVM_OFFSET = 9
_NVM_OFFSET_MARK = 10
_MARK = 0x5A

_PCF8563 = 0x51


# ---------------- the chip clock ----------------

def is_set():
    return source != "none"


def read_hms():
    """[hour, minute, second] - GroveIn's Clock reading. All 0 until
    something has set the clock."""
    if not is_set():
        return [0, 0, 0]
    t = time.localtime()
    return [t.tm_hour, t.tm_min, t.tm_sec]


def _set(t, how):
    global source, _set_at
    if rtc is None:
        return False
    rtc.RTC().datetime = t
    source = how
    _set_at = time.monotonic()
    return True


def _text(t):
    return "%04d-%02d-%02d %02d:%02d:%02d" % (t.tm_year, t.tm_mon, t.tm_mday, t.tm_hour, t.tm_min, t.tm_sec)


# ---------------- UTC offset ----------------

def utc_offset_minutes():
    """The local time zone's offset from UTC, in minutes: the one NTK
    last sent, else NTK_UTC_OFFSET (hours) in settings.toml, else None."""
    if _nvm is not None:
        try:
            if _nvm[_NVM_OFFSET_MARK] == _MARK:
                return (_nvm[_NVM_OFFSET] - 64) * 15
        except Exception:
            pass
    setting = os.getenv("NTK_UTC_OFFSET")
    if setting is not None:
        try:
            return int(round(float(setting) * 60))
        except (TypeError, ValueError):
            print("NTK_UTC_OFFSET in settings.toml isn't a number of hours:", setting)
    return None


def _store_offset(minutes):
    if _nvm is None:
        return
    quarters = int(round(minutes / 15)) + 64
    if not 0 <= quarters <= 127:
        return
    try:
        # Written only when it changes - nvm is flash.
        if _nvm[_NVM_OFFSET] != quarters or _nvm[_NVM_OFFSET_MARK] != _MARK:
            _nvm[_NVM_OFFSET] = quarters
            _nvm[_NVM_OFFSET_MARK] = _MARK
    except Exception as e:
        print("Couldn't keep the UTC offset:", e)


# ---------------- PCF8563 ----------------

def _bcd(b):
    return (b >> 4) * 10 + (b & 0x0F)


def _to_bcd(n):
    return ((n // 10) << 4) | (n % 10)


def _with_i2c(fn):
    """Run fn(i2c) with the shared bus locked; None if there's no bus,
    no chip, or the bus stays busy."""
    try:
        import board
        # No clock chip on a Pico: CircuitPython 11 gives it a board.I2C(),
        # on pins that are widget pins on the Grove shield. Leave them be
        # (CircuitPython 10 has no board.I2C() there at all).
        if board.board_id.startswith('raspberry_pi_pico'):
            return None
        i2c = board.I2C()
    except Exception:
        return None
    for _ in range(200):
        if i2c.try_lock():
            break
        time.sleep(0.001)
    else:
        return None
    try:
        if _PCF8563 not in i2c.scan():
            return None
        return fn(i2c)
    except Exception as e:
        print("Clock chip:", e)
        return None
    finally:
        i2c.unlock()


def _chip_read(i2c):
    raw = bytearray(7)
    i2c.writeto_then_readfrom(_PCF8563, bytes([0x02]), raw)
    if raw[0] & 0x80:  # "voltage low": lost power since it was set
        return False
    return time.struct_time((2000 + _bcd(raw[6]), _bcd(raw[5] & 0x1F), _bcd(raw[3] & 0x3F),
                             _bcd(raw[2] & 0x3F), _bcd(raw[1] & 0x7F), _bcd(raw[0] & 0x7F),
                             raw[4] & 0x07, -1, -1))


def _chip_write_if_needed(t):
    """Write t to the PCF8563 if its time is invalid or more than 2 s off."""
    def write(i2c):
        current = _chip_read(i2c)
        if current and abs(time.mktime(current) - time.mktime(t)) <= _CHIP_TOLERANCE_S:
            return False
        i2c.writeto(_PCF8563, bytes([0x00, 0x00]))  # make sure it's running
        i2c.writeto(_PCF8563, bytes([0x02, _to_bcd(t.tm_sec), _to_bcd(t.tm_min), _to_bcd(t.tm_hour),
                                     _to_bcd(t.tm_mday), t.tm_wday % 7, _to_bcd(t.tm_mon),
                                     _to_bcd(t.tm_year % 100)]))
        return True
    if _with_i2c(write):
        print("Clock chip set:", _text(t))


# ---------------- sources ----------------

def set_from_ntk(year, month, day, hour, minute, second, weekday, offset_minutes):
    """SET_TIME_REQUEST from NTK: the Mac's local time and UTC offset."""
    global _ntk_set_at, _next_sync, _no_offset_said
    t = time.struct_time((year, month, day, hour, minute, second, weekday, -1, -1))
    was = time.time() if is_set() else None
    if not _set(t, "ntk"):
        return
    _ntk_set_at = time.monotonic()
    if offset_minutes is not None:
        _store_offset(offset_minutes)
        # A board that had no time zone put its internet sync off for
        # 2 hours; now it has one, check soon (found on the Pico,
        # 2026-12-19).
        if _no_offset_said and _last_sync is None:
            _no_offset_said = False
            _next_sync = time.monotonic() + _FIRST_RETRY_S
    drift = "" if was is None else " (was %s)" % _drift_text(time.mktime(t) - was)
    print("Clock set by NTK:", _text(t) + drift)
    _chip_write_if_needed(t)


def boot():
    """At boot: take the time from the PCF8563 if it has a valid one.
    The internet sync starts from tick()."""
    t = _with_i2c(_chip_read)
    if t:
        _set(t, "chip")
        print("Clock set from the clock chip:", _text(t))
    elif t is False:
        print("Clock chip has no valid time (it lost power); NTK or the internet will set it")


def _drift_text(seconds):
    if abs(seconds) < 1:
        return "on time"
    return "%d s %s" % (abs(seconds), "slow" if seconds > 0 else "fast")


# ---------------- internet sync ----------------

_next_sync = 0          # time.monotonic() of the next try; 0 = at the first tick
_last_sync = None       # time.monotonic() of the last good sync
_tries = 0              # failed tries since the last good sync
_waiting = None         # (socket, packet, deadline) while a request is out
_address = None
_pool = None
_no_offset_said = False
enabled = True          # off in SoftAP mode (no internet) - ntk_firmata_main.py


def tick():
    """Called often from every main loop (ntk_firmata_main.feed()).
    Cheap until a sync is due; then one UDP request, read back on later
    ticks without blocking."""
    global _next_sync, _waiting
    now = time.monotonic()
    if _waiting is not None:
        _poll(now)
        return
    if not enabled or now < _next_sync:
        return
    _next_sync = now + _RETRY_S  # until this try succeeds
    try:
        import wifi
        if not wifi.radio.connected:
            return
    except Exception:
        return
    if utc_offset_minutes() is None:
        global _no_offset_said
        if not _no_offset_said:
            _no_offset_said = True
            print("Clock: no time zone yet for the internet time - connect NTK once, or set NTK_UTC_OFFSET in settings.toml")
        _next_sync = now + SYNC_INTERVAL_S
        return
    _send(now)


def _send(now):
    global _waiting, _address, _pool
    try:
        if _pool is None:
            import socketpool
            import wifi
            _pool = socketpool.SocketPool(wifi.radio)
        if _address is None:
            _address = _pool.getaddrinfo(NTP_SERVER, 123)[0][4]
        sock = _pool.socket(_pool.AF_INET, _pool.SOCK_DGRAM)
        sock.settimeout(0)
        packet = bytearray(48)
        packet[0] = 0x1B  # client, NTP version 3
        sock.sendto(packet, _address)
        _waiting = (sock, packet, now + _REPLY_WAIT_S)
    except Exception as e:
        _address = None  # look it up again next time
        print("Clock: no internet time this time:", e)


def _poll(now):
    global _waiting, _next_sync, _tries, _last_sync
    sock, packet, deadline = _waiting
    try:
        n = sock.recvfrom_into(packet)[0]
    except OSError:
        n = 0
    if not n:
        if now < deadline:
            return
        _tries += 1
        # The first try after boot usually misses: try again soon, and
        # only mention it if that one misses too.
        wait = _FIRST_RETRY_S if _tries == 1 else _RETRY_S
        _next_sync = now + wait
        if _tries > 1:
            print("Clock: no answer from", NTP_SERVER, "- trying again in %d s" % wait)
    else:
        _apply(int.from_bytes(packet[40:44], "big") - _NTP_TO_UNIX)
        _next_sync = now + SYNC_INTERVAL_S
        _last_sync = now
        _tries = 0
    try:
        sock.close()
    except Exception:
        pass
    _waiting = None


def _apply(utc_seconds):
    offset = utc_offset_minutes()
    if offset is None:
        return
    t = time.localtime(utc_seconds + offset * 60)
    if is_set():
        print("Clock synced: was %s after %.1f h" % (_drift_text(time.mktime(t) - time.time()), (time.monotonic() - _set_at) / 3600))
    if _ntk_set_at is not None and time.monotonic() - _ntk_set_at < _NTK_WINS_S:
        return  # NTK set it recently: its time stands
    first = not is_set()
    _set(t, "internet")
    if first:
        print("Clock set from the internet:", _text(t), "(UTC%+g)" % (offset / 60))
    _chip_write_if_needed(t)
