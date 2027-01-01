"""
CloudIn / CloudOut in the standalone interpreter, under CPython - no
board, no internet:

    pip install adafruit-circuitpython-minimqtt==8.1.0
    python3 test/cloud_test.py

A small MQTT broker on a local port, and the real MQTT library (the
version in firmware/common/lib), so reading without waiting, pings and
reconnecting are tested over real sockets. The sockets are wrapped to
raise what CircuitPython's raise. Time is the real clock; the waits are
shortened below.
"""

import errno
import os
import select
import socket
import struct
import sys
import threading
import time
import types

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
for name in ('digitalio', 'analogio', 'pwmio', 'board', 'microcontroller', 'rotaryio'):
    sys.modules.setdefault(name, types.ModuleType(name))
sys.path[:0] = [os.path.join(ROOT, 'firmware', 'common'),
                os.path.join(ROOT, 'firmware', 'xiao-esp32-circuitpython-firmata')]

try:
    import adafruit_minimqtt.adafruit_minimqtt as minimqtt
    if not hasattr(minimqtt, 'MQTT'):
        raise ImportError('not the real library')
except ImportError:
    print('cloud_test: needs adafruit-circuitpython-minimqtt==8.1.0 (see the top of this file)')
    sys.exit(2)

import standalone_interpreter as si  # noqa: E402

failures = 0


def check(name, fn):
    global failures
    broker = Broker()
    try:
        fn(broker)
        print('ok   ' + name)
    except Exception as e:
        failures += 1
        print('FAIL ' + name + '\n     ' + repr(e))
    finally:
        broker.stop()


def truth(value, what):
    if not value:
        raise AssertionError(what)


class Broker:
    """Enough MQTT for one test: one client at a time, QoS 0."""

    def __init__(self):
        self.server = socket.socket()
        self.server.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        self.server.bind(('127.0.0.1', 0))
        self.server.listen(5)
        self.port = self.server.getsockname()[1]
        self.published = []
        self.connects = 0
        self.pings = 0
        self.answer_pings = True
        self.refuse = False
        self.conn = None
        self.subscribed = threading.Event()
        self.running = True
        threading.Thread(target=self._serve, daemon=True).start()

    def _serve(self):
        while self.running:
            try:
                conn, _ = self.server.accept()
            except OSError:
                return
            if self.refuse:
                conn.close()
                continue
            self.conn = conn
            threading.Thread(target=self._client, args=(conn,), daemon=True).start()

    def _exact(self, conn, count):
        data = b''
        while len(data) < count:
            more = conn.recv(count - len(data))
            if not more:
                raise OSError('closed')
            data += more
        return data

    def _client(self, conn):
        try:
            while True:
                kind = self._exact(conn, 1)[0] & 0xF0
                size = shift = 0
                while True:
                    b = self._exact(conn, 1)[0]
                    size |= (b & 0x7F) << shift
                    shift += 7
                    if not b & 0x80:
                        break
                body = self._exact(conn, size)
                if kind == 0x10:
                    self.connects += 1
                    conn.sendall(b'\x20\x02\x00\x00')
                elif kind == 0x80:
                    conn.sendall(b'\x90\x03' + body[:2] + b'\x00')
                    self.subscribed.set()
                elif kind == 0xC0:
                    self.pings += 1
                    if self.answer_pings:
                        conn.sendall(b'\xd0\x00')
                elif kind == 0x30:
                    n = struct.unpack('>H', body[:2])[0]
                    self.published.append((body[2:2 + n].decode(), body[2 + n:].decode()))
                elif kind == 0xE0:
                    return
        except OSError:
            pass

    def send(self, topic, text):
        body = struct.pack('>H', len(topic)) + topic.encode() + text.encode()
        self.conn.sendall(bytes([0x30, len(body)]) + body)

    def drop(self):
        self.conn.shutdown(socket.SHUT_RDWR)
        self.conn.close()

    def stop(self):
        self.running = False
        for s in (self.server, self.conn):
            try:
                s.close()
            except Exception:
                pass


class BoardSocket:
    """A socket that raises OSError(ETIMEDOUT) as CircuitPython's does."""

    def __init__(self):
        self.s = socket.socket()

    def fileno(self):
        return self.s.fileno()

    def settimeout(self, t):
        self.s.settimeout(t)

    def connect(self, address):
        self.s.connect(address)

    def send(self, data):
        return self.s.send(data)

    def recv_into(self, buf, n=0):
        try:
            return self.s.recv_into(buf, n)
        except (socket.timeout, BlockingIOError):
            raise OSError(errno.ETIMEDOUT, 'timed out')

    def close(self):
        self.s.close()


class SocketPool:
    AF_INET = socket.AF_INET
    SOCK_STREAM = socket.SOCK_STREAM

    def __init__(self, radio=None):
        pass

    def getaddrinfo(self, host, port, family=0, kind=0):
        return [(socket.AF_INET, socket.SOCK_STREAM, 0, '', (host, port))]

    def socket(self, *args):
        return BoardSocket()


sys.modules['wifi'] = types.SimpleNamespace(radio=object())
pool_module = types.ModuleType('socketpool')
pool_module.SocketPool = SocketPool
sys.modules['socketpool'] = pool_module
SocketPool.__module__ = 'socketpool'


def start(broker, with_in=True):
    """An interpreter with a CloudOut (and a CloudIn) on the broker."""
    interp = si.StandaloneInterpreter([])
    cloud = {'server': '127.0.0.1', 'host': '127.0.0.1', 'port': broker.port, 'username': '', 'password': ''}
    interp.widgets = {'out': {'typeID': 'CloudOut', 'state': {}, 'values': dict(cloud, topic='t/out', out=1, sendInterval=0)}}
    interp.steps = [('cloud_out', 'out')]
    if with_in:
        interp.widgets['in'] = {'typeID': 'CloudIn', 'state': {}, 'values': dict(cloud, topic='t/in')}
        interp.steps.insert(0, ('cloud_in', 'in'))
    interp.loaded = True
    interp._claim_cloud()
    return interp


def run(interp, seconds, until=None):
    """Ticks for a while. Returns the longest single tick, in seconds."""
    longest = 0
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        t = time.monotonic()
        interp.tick()
        longest = max(longest, time.monotonic() - t)
        if until is not None and until():
            break
        time.sleep(0.002)
    return longest


si.CLOUD_RETRY_FIRST_S = 0.4
si.CLOUD_RETRY_LONGEST_S = 1.6
si.CLOUD_PING_S = 0.3
si.CLOUD_PING_ANSWER_S = 0.5


def no_stall(broker):
    longest = run(start(broker), 3)
    truth(longest < 0.05, 'a tick took %d ms' % (longest * 1000))


def out_only(broker):
    interp = start(broker, with_in=False)
    longest = run(interp, 2.5)
    truth(longest < 0.05, 'a tick took %d ms' % (longest * 1000))
    truth([p[1] for p in broker.published] == ['1.0'], broker.published)


def arrives_at_once(broker):
    interp = start(broker)
    broker.send('t/in', '42')
    values = interp.widgets['in']['values']
    t = time.monotonic()
    run(interp, 2, lambda: values.get('in') == '42')
    truth(values.get('in') == '42', 'nothing arrived')
    truth(time.monotonic() - t < 0.1, 'took %.2f s' % (time.monotonic() - t))


def burst(broker):
    interp = start(broker)
    for i in range(20):
        broker.send('t/in', str(i))
    run(interp, 1, lambda: interp.widgets['in']['values'].get('in') == '19')
    truth(interp.widgets['in']['values'].get('in') == '19', interp.widgets['in']['values'].get('in'))


def pings(broker):
    interp = start(broker)
    run(interp, 1.5)
    truth(broker.pings >= 3, '%d pings' % broker.pings)
    truth(broker.connects == 1, '%d connects' % broker.connects)


def silent_broker(broker):
    interp = start(broker)
    broker.answer_pings = False
    run(interp, 4, lambda: broker.connects >= 2)
    truth(broker.connects >= 2, 'never reconnected')


def reconnects(broker):
    interp = start(broker)
    run(interp, 0.2)
    broker.published.clear()
    broker.drop()
    longest = run(interp, 0.2)
    truth(longest < 0.3, 'losing the connection held a tick for %d ms' % (longest * 1000))
    interp.widgets['out']['values']['out'] = 7     # changes while there's no connection
    run(interp, 3, lambda: broker.connects == 2 and broker.published)
    truth(broker.connects == 2, '%d connects' % broker.connects)
    truth(broker.published and broker.published[-1] == ('t/out', '7.0'), broker.published)
    broker.send('t/in', 'again')
    run(interp, 1, lambda: interp.widgets['in']['values'].get('in') == 'again')
    truth(interp.widgets['in']['values'].get('in') == 'again', 'CloudIn not subscribed again')


def down_at_start(broker):
    broker.refuse = True
    interp = start(broker)
    truth(not interp._cloud_clients, 'connected to a broker that refuses')
    broker.refuse = False
    run(interp, 3, lambda: broker.connects == 1)
    truth(broker.connects == 1, 'never connected')


def backs_off(broker):
    interp = start(broker)
    tries = []
    connect = interp._connect_cloud
    interp._connect_cloud = lambda key: tries.append(time.monotonic()) or connect(key)
    broker.refuse = True
    broker.drop()
    run(interp, 5)
    gaps = [b - a for a, b in zip(tries, tries[1:])]
    truth(len(gaps) >= 2 and gaps[1] > gaps[0] * 1.5, 'gaps %s' % [round(g, 2) for g in gaps])


def release_stops(broker):
    interp = start(broker)
    interp._release_cloud()
    run(interp, 1)
    truth(broker.connects == 1, 'connected again after NTK took over')


check('a quiet CloudIn and CloudOut never hold a tick up', no_stall)
check('a CloudOut on its own never holds a tick up', out_only)
check('a message arrives within 0.1 s', arrives_at_once)
check('twenty messages at once all arrive', burst)
check('pings keep the connection, one connection', pings)
check('a broker that stops answering is reconnected', silent_broker)
check('a dropped connection comes back, and CloudOut sends its new value', reconnects)
check('a broker that was down at the start is connected later', down_at_start)
check('tries get further apart', backs_off)
check('no reconnecting after NTK takes over the board', release_stops)
print('%d failed' % failures if failures else 'all passed')
sys.exit(1 if failures else 0)
