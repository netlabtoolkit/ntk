"""
NTK Webhook board test - does a web call fit on this board, and how long
does it hold everything else up?

Runs in place of NTK's code.py. It joins WiFi with the board's own
settings.toml, then calls a Shelly plug, a Shelly bulb, IFTTT and an
address where nothing answers. It does that twice: with little else
loaded, and again with NTK's own modules in memory, as in real use.
A third round calls the plug, the bulb and the address that doesn't
answer in small steps, the way NTK's loop could, to see how short the
longest freeze gets. The table at the end is the result.

Add to the board's settings.toml (leave a line out to skip that test):

    TEST_PLUG_IP = "192.168.1.50"
    TEST_BULB_IP = "192.168.1.51"
    TEST_DEAD_IP = "192.168.1.250"     # an address nothing uses
    TEST_IFTTT_EVENT = "your_event"
    TEST_IFTTT_KEY = "your-key"        # never printed
"""
import errno
import gc
import os
import sys
import time

TIMEOUT_S = 3       # how long one call may wait for an answer
BULB_STEPS = 10     # color changes, one a second (Webhook's min time)

results = []        # (round, test, outcome, ms, (Python free, ESP block) while open, Python free after)


def free_mem():
    gc.collect()
    return gc.mem_free()


def idf_free():
    """(free, largest block) of the ESP32's own heap, where encrypted
    connections get their memory. None on the Pico, or if the board
    doesn't report it."""
    try:
        import espidf
        return espidf.heap_caps_get_free_size(), espidf.heap_caps_get_largest_free_block()
    except Exception:
        return None


def memory_now():
    """(Python heap free, largest ESP heap block or None), in bytes."""
    idf = idf_free()
    return free_mem(), (idf[1] if idf else None)


def clean(text):
    """Error text without the IFTTT key."""
    text = str(text)
    key = os.getenv("TEST_IFTTT_KEY")
    return text.replace(key, "(key)") if key else text


def show_mem(label):
    idf = idf_free()
    extra = ("   ESP heap %d KB, largest block %d KB" % (idf[0] // 1024, idf[1] // 1024)) if idf else ""
    print("%s: Python %d KB free%s" % (label, free_mem() // 1024, extra))


def connect():
    import wifi
    ssid = os.getenv("NTK_WIFI_SSID")
    password = os.getenv("NTK_WIFI_PASSWORD")
    if not ssid:
        raise RuntimeError("No NTK_WIFI_SSID in settings.toml")
    for attempt in range(1, 6):
        try:
            print("Joining", ssid, "- try", attempt)
            if password:
                wifi.radio.connect(ssid, password, timeout=10)
            else:
                wifi.radio.connect(ssid, timeout=10)
            break
        except Exception as e:
            print("  ", e)
            if attempt == 5:
                raise
            time.sleep(2)
    try:
        wifi.radio.power_management = wifi.PowerManagement.NONE   # as NTK does
    except Exception:
        pass
    print("Connected:", wifi.radio.ipv4_address)
    return wifi


def call(session, round_name, test, url, quiet=False):
    """One GET. The whole time it takes is time a patch would stand
    still, so that is what's measured."""
    if not quiet:
        print("  %s ..." % test)
    gc.collect()
    start = time.monotonic_ns()
    response = None
    during = None
    measuring = 0
    try:
        response = session.get(url, timeout=TIMEOUT_S, headers={"Connection": "close"})
        # Memory while the connection is open; not counted in the time.
        pause = time.monotonic_ns()
        during = memory_now()
        measuring = time.monotonic_ns() - pause
        status = response.status_code
        body = response.text
        outcome = "ok" if status < 400 else "error %d" % status
        if status >= 400 and not quiet:
            print("    answer:", clean(body)[:100])
    except MemoryError as e:
        outcome = "OUT OF MEMORY"
        print("    ", clean(e))
    except Exception as e:
        outcome = type(e).__name__
        print("    ", type(e).__name__, clean(e))
    ms = (time.monotonic_ns() - start - measuring) // 1000000
    if response is not None:
        try:
            response.close()
        except Exception:
            pass
    response = None
    if during is None:
        during = (free_mem(), None)      # no connection to measure
    after = free_mem()
    if not quiet:
        print("    %s, %d ms" % (outcome, ms))
    return outcome, ms, during, after


def add(round_name, test, got):
    results.append((round_name, test) + got)


def run_round(name, pool):
    import adafruit_requests
    print()
    print("== %s ==" % name)
    show_mem("Before")

    plug = os.getenv("TEST_PLUG_IP")
    bulb = os.getenv("TEST_BULB_IP")
    dead = os.getenv("TEST_DEAD_IP")
    event = os.getenv("TEST_IFTTT_EVENT")
    key = os.getenv("TEST_IFTTT_KEY")

    session = adafruit_requests.Session(pool)
    if plug:
        add(name, "plug on", call(session, name, "plug on", "http://%s/rpc/Switch.Set?id=0&on=true" % plug))
        time.sleep(1)
        add(name, "plug off", call(session, name, "plug off", "http://%s/rpc/Switch.Set?id=0&on=false" % plug))
    if bulb:
        print("  bulb, %d colors, one a second ..." % BULB_STEPS)
        worst = None
        total = 0
        bad = 0
        for i in range(BULB_STEPS):
            red = 255 * i // (BULB_STEPS - 1)
            got = call(session, name, "bulb",
                       "http://%s/rgbcct/0?turn=on&red=%d&green=0&blue=%d&brightness=60" % (bulb, red, 255 - red),
                       quiet=True)
            total += got[1]
            if got[0] != "ok":
                bad += 1
            if worst is None or got[1] > worst[1]:
                worst = got
            time.sleep(max(0, 1 - got[1] / 1000))
        average = total // BULB_STEPS
        print("    average %d ms, slowest %d ms, failed %d" % (average, worst[1], bad))
        add(name, "bulb average", ("ok" if not bad else "%d failed" % bad, average, worst[2], worst[3]))
        add(name, "bulb slowest", worst)
        call(session, name, "bulb off", "http://%s/rgbcct/0?turn=off" % bulb, quiet=True)
    if dead:
        add(name, "no answer", call(session, name, "no answer (an error is right here)", "http://%s/" % dead))

    if event and key:
        # Set up only now, so the http:// tests above run without it.
        try:
            import ssl
            session = adafruit_requests.Session(pool, ssl.create_default_context())
            show_mem("Before https")
            url = "https://maker.ifttt.com/trigger/%s/with/key/%s?value1=NTK%%20test" % (event.replace(" ", "%20"), key)
            for n in (1, 2):
                add(name, "IFTTT %d" % n, call(session, name, "IFTTT %d" % n, url))
                show_mem("    after")
                time.sleep(1)
        except Exception as e:
            print("    https setup failed:", type(e).__name__, clean(e))
            add(name, "IFTTT", (type(e).__name__, 0, (free_mem(), None), free_mem()))
    show_mem("After")


class SteppedGet:
    """One http:// GET that never waits: step() does what it can and
    returns. Call it until .outcome is set.

    A connect with no timeout raises at once and carries on in the
    background (ETIMEDOUT on the ESP32 boards, EINPROGRESS on the Pico),
    so after that the request is offered until the board accepts it."""

    WAITING = tuple(n for n in (
        getattr(errno, name, None) for name in
        ("EAGAIN", "EINPROGRESS", "EALREADY", "ENOTCONN", "ETIMEDOUT")) if n is not None) + (11, 114, 115, 116, 119, 120, 128)

    def __init__(self, pool, host, path):
        self.pool = pool
        self.host = host
        self.request = ("GET %s HTTP/1.1\r\nHost: %s\r\nConnection: close\r\n\r\n" % (path, host)).encode()
        self.sock = None
        self.state = "connect"
        self.reply = b""
        self.buffer = bytearray(256)
        self.outcome = None
        self.deadline = time.monotonic() + TIMEOUT_S

    def step(self):
        if self.outcome:
            return
        try:
            if self.state == "connect":
                self.state = "send"
                self.sock = self.pool.socket(self.pool.AF_INET, self.pool.SOCK_STREAM)
                self.sock.settimeout(0)
                self.sock.connect((self.host, 80))
            elif self.state == "send":
                sent = self.sock.send(self.request)
                self.request = self.request[sent:]
                if not self.request:
                    self.state = "read"
            else:
                count = self.sock.recv_into(self.buffer)
                if count:
                    self.reply += bytes(self.buffer[:count])
                if not count or self._complete():
                    self._finish(self._status())
                    return
        except OSError as e:
            if e.errno not in self.WAITING:
                self._finish("OSError %s" % e.errno)
                return
        if time.monotonic() > self.deadline:
            self._finish("gave up: " + self.state)

    def _complete(self):
        head, gap, body = self.reply.partition(b"\r\n\r\n")
        if not gap:
            return False
        for line in head.split(b"\r\n"):
            if line.lower().startswith(b"content-length:"):
                return len(body) >= int(line.split(b":")[1])
        return False     # no length given: done when the device closes

    def _status(self):
        try:
            status = int(self.reply.split(b" ", 2)[1])
        except (IndexError, ValueError):
            return "no reply"
        return "ok" if status < 400 else "error %d" % status

    def _finish(self, outcome):
        self.outcome = outcome
        if self.sock is not None:
            try:
                self.sock.close()
            except Exception:
                pass
            self.sock = None


def call_in_steps(pool, test, host, path, quiet=False):
    """Runs one SteppedGet as NTK's loop would, a step per pass.
    ms is the whole call; freeze is the longest single step."""
    if not quiet:
        print("  %s ..." % test)
    gc.collect()
    start = time.monotonic_ns()
    longest = 0
    get = SteppedGet(pool, host, path)
    while not get.outcome:
        before = time.monotonic_ns()
        get.step()
        longest = max(longest, time.monotonic_ns() - before)
        time.sleep(0.005)       # the rest of the patch would run here
    ms = (time.monotonic_ns() - start) // 1000000
    freeze = longest // 1000000
    if not quiet:
        print("    %s, %d ms, longest freeze %d ms" % (get.outcome, ms, freeze))
    free = free_mem()
    return get.outcome, ms, (free, None), free, freeze


def run_steps(pool):
    name = "in steps"
    print()
    print("== %s ==" % name)
    plug = os.getenv("TEST_PLUG_IP")
    bulb = os.getenv("TEST_BULB_IP")
    dead = os.getenv("TEST_DEAD_IP")
    if plug:
        add(name, "plug on", call_in_steps(pool, "plug on", plug, "/rpc/Switch.Set?id=0&on=true"))
        time.sleep(1)
        add(name, "plug off", call_in_steps(pool, "plug off", plug, "/rpc/Switch.Set?id=0&on=false"))
    if bulb:
        print("  bulb, %d colors, one a second ..." % BULB_STEPS)
        worst = None
        bad = 0
        for i in range(BULB_STEPS):
            red = 255 * i // (BULB_STEPS - 1)
            got = call_in_steps(pool, "bulb", bulb,
                                "/rgbcct/0?turn=on&red=%d&green=0&blue=%d&brightness=60" % (red, 255 - red), quiet=True)
            if got[0] != "ok":
                bad += 1
            if worst is None or got[4] > worst[4]:
                worst = got
            time.sleep(max(0, 1 - got[1] / 1000))
        print("    worst: %d ms, longest freeze %d ms, failed %d" % (worst[1], worst[4], bad))
        add(name, "bulb worst", ("ok" if not bad else "%d failed" % bad,) + worst[1:])
        call_in_steps(pool, "bulb off", bulb, "/rgbcct/0?turn=off", quiet=True)
    if dead:
        add(name, "no answer", call_in_steps(pool, "no answer (giving up is right here)", dead, "/"))


def load_ntk():
    """NTK's two big modules, loaded but not started. Returns them so
    they stay in memory. A board without NTK's files skips this."""
    loaded = []
    for module in ("firmata_server", "standalone_interpreter"):
        try:
            loaded.append(__import__(module))
            print("Loaded", module)
        except MemoryError:
            print("OUT OF MEMORY loading", module)
        except Exception as e:
            print("Couldn't load", module, "-", type(e).__name__, e)
    return loaded


def table():
    print()
    print("===== RESULT - copy from here =====")
    print(os.uname().machine)
    print("CircuitPython", ".".join(str(n) for n in sys.implementation.version[:3]),
          "- timeout", TIMEOUT_S, "s")
    print("freeze = longest time the patch would stand still")
    print("Free memory in KB. open = while connected, block = largest ESP heap block then")
    print("%-9s %-13s %-16s %6s %6s %6s %6s %6s" % ("round", "test", "outcome", "ms", "freeze", "open", "block", "after"))
    for r in results:
        block = "-" if r[4][1] is None else str(r[4][1] // 1024)
        freeze = r[6] if len(r) > 6 else r[3]       # a library call freezes for all of it
        print("%-9s %-13s %-16s %6d %6d %6d %6s %6d" % (r[0], r[1], r[2], r[3], freeze, r[4][0] // 1024, block, r[5] // 1024))
    print("===== to here =====")


def main():
    # Give a serial console time to open, so nothing is missed.
    time.sleep(5)
    print()
    print("NTK Webhook board test")
    wifi = connect()
    import socketpool
    pool = socketpool.SocketPool(wifi.radio)
    run_round("light", pool)
    print()
    print("Loading NTK's own modules ...")
    ntk = load_ntk()
    if len(ntk) == 2:
        run_round("with NTK", pool)
    else:
        print("Skipping the second round: NTK's modules aren't all there.")
    run_steps(pool)
    table()


try:
    main()
except Exception as e:
    print("Stopped:", type(e).__name__, clean(e))
    if results:
        table()
print("Done. Put NTK's code.py back when you've copied the result.")
while True:
    time.sleep(1)
