"""
NTK Webhook board test - does a web call fit on this board, and how long
does it hold everything else up?

Runs in place of NTK's code.py. It joins WiFi with the board's own
settings.toml, then calls a Shelly plug, a Shelly bulb, IFTTT and an
address where nothing answers. It does that twice: with little else
loaded, and again with NTK's own modules in memory, as in real use.
The table at the end is the result.

Add to the board's settings.toml (leave a line out to skip that test):

    TEST_PLUG_IP = "192.168.1.50"
    TEST_BULB_IP = "192.168.1.51"
    TEST_DEAD_IP = "192.168.1.250"     # an address nothing uses
    TEST_IFTTT_EVENT = "your_event"
    TEST_IFTTT_KEY = "your-key"        # never printed
"""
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
    print("Free memory in KB. open = while connected, block = largest ESP heap block then")
    print("%-9s %-13s %-16s %6s %6s %6s %6s" % ("round", "test", "outcome", "ms", "open", "block", "after"))
    for r in results:
        block = "-" if r[4][1] is None else str(r[4][1] // 1024)
        print("%-9s %-13s %-16s %6d %6d %6s %6d" % (r[0], r[1], r[2], r[3], r[4][0] // 1024, block, r[5] // 1024))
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
