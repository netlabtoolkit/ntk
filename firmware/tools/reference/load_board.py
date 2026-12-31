#!/usr/bin/env python3
"""
load_board.py - put NTK's firmware on a CircuitPython board (a CIRCUITPY drive).

NO LONGER SUPPORTED (Phil, 2026-12-30): Device > Set Up Board in NTK does
this now, and the script is no longer in NTK's download or kept up to date.
Kept for reference, for classroom tools in 2.1 - see README.md beside it.

The steps the release notes ask people to do by hand, and a trial of the
planned Device > Update Board Firmware menu item
(plans/installer-and-firmware-update.md):

  1. find the board's drive (a mounted volume with boot_out.txt)
  2. identify the board from boot_out.txt's "Board ID:" line
     (XIAO ESP32-S3 -> the XIAO folder, Pico 2 W -> the Pico 2 W folder)
  3. show the firmware version on the board and the one being installed
  4. copy everything from that board's folder except the readme, never
     overwriting settings.toml
  5. delete any .py with the same name as a copied .mpy (a stray .py
     shadows the .mpy - it degraded WiFi before), and files from earlier
     releases that have been replaced (settings.toml.example)
  6. create or update settings.toml: WiFi details and the board's own
     network name (NTK_MDNS_HOSTNAME), so several boards on one network
     don't all answer to ntk-01.local
  7. check every copied file's size, flush the drive, and eject it

With --circuitpython it also installs CircuitPython itself on a board in
its UF2 bootloader (a BOOT drive: double-tap reset on a XIAO ESP32-S3,
hold BOOTSEL while plugging in a Pico 2 W), then loads the NTK firmware
when the board restarts as CIRCUITPY. On a board already running a
different CircuitPython (10.x and 11.x both work), it restarts the board
into its BOOT drive over the serial port (or, failing that, asks for a
double-tap) and installs there - a .uf2 replaces only CircuitPython, so the
board's files stay. A XIAO that has never had the
TinyUF2 bootloader needs it once: --install-tinyuf2 (uses esptool, erases
the board).

Boards with no CIRCUITPY drive (the XIAO ESP32-C6, whose USB is a serial
port only) load over the serial connection instead: --serial copies the
same files through CircuitPython's raw REPL, the way Thonny and mpremote
do, and --serial --circuitpython first installs CircuitPython on a C6 with
esptool. A new C6 is erased first; one already running CircuitPython keeps
its files (--erase for a clean start). The plain command finds a C6 by
itself: no drive, but an Espressif serial port. The serial route works for any board, as a
fallback when its drive doesn't mount - but a board WITH a drive only lets
the computer write files while the drive is mounted, so use the drive
route for those.

Standard library only for the drive route; esptool for --install-tinyuf2
and a C6's CircuitPython, pyserial for --serial (pip3 install esptool
brings both). macOS mainly (volumes under /Volumes); Windows drive letters
and COM ports work too.

Usage examples. In a downloaded release, run it from the CircuitPython
folder (it finds the board folders next to it). From the repo, it uses the
last `npm run package` build; --source points it anywhere else.

  # one board, see what it would do
  python3 firmware/tools/load_board.py --dry-run

  # one board, with a name; asks for the WiFi details if the board has none
  python3 firmware/tools/load_board.py --hostname ntk-01

  # a stack of workshop boards: plug in one after another; each gets the
  # next name (ntk-01, ntk-02, ...) and a line in boards.csv. With
  # --circuitpython, a board double-tapped into its BOOT drive gets
  # CircuitPython first, then the firmware.
  # The WiFi details are asked for once, at the first board without them.
  python3 firmware/tools/load_board.py --watch --circuitpython \
      --hostname-base ntk --start 1 --log boards.csv

  # once per XIAO ESP32-S3 that has no BOOT drive on double-tap
  python3 firmware/tools/load_board.py --install-tinyuf2

  # a XIAO ESP32-C6 (no drive): over its serial port
  python3 firmware/tools/load_board.py --serial --hostname ntk-01
  # a new C6: install CircuitPython first (erases it), then load
  python3 firmware/tools/load_board.py --serial --circuitpython
  # any board: change CircuitPython version, keeping the board's files
  python3 firmware/tools/load_board.py --circuitpython --cp-version 11.0.0
  # a stack of C6 boards, one after another
  python3 firmware/tools/load_board.py --serial --watch --circuitpython \
      --hostname-base ntk --start 1 --log boards.csv
"""

import argparse
import base64
import csv
import getpass
import datetime
import os
import re
import shutil
import string
import subprocess
import sys
import time
import urllib.request
import zlib

HERE = os.path.dirname(os.path.abspath(__file__))
# firmware/tools/reference/ -> the repo root, three levels up.
REPO = os.path.dirname(os.path.dirname(os.path.dirname(HERE)))
# Run from a release's CircuitPython folder (the packager puts this script
# there), the board folders are next to it; run from the repo, use the
# last `npm run package` build.
DEFAULT_SOURCE = HERE if os.path.isdir(os.path.join(HERE, 'XIAO')) \
    else os.path.join(REPO, 'packaged', 'NTK-darwin-arm64', 'CircuitPython')

# Board ID (from boot_out.txt) -> folder in the CircuitPython bundle.
# Matched as substrings with underscores removed, lower case, since
# CircuitPython names the XIAO S3 build seeed_xiao_esp32_s3_sense (one
# build for the plain S3 and the Sense). CHECK against real boards.
BOARD_FOLDERS = [
    ('xiaoesp32s3', 'XIAO'),
    ('xiaoesp32c6', 'XIAO'),        # no CIRCUITPY drive on a C6, but if one appears, it's this folder
    ('pico2w', 'Pico 2 W'),
]

# CircuitPython to install with --circuitpython: the version the firmware's
# .mpy files are compiled with (~/bin/mpy-cross-11, 11.0.1 - see
# buildScripts/packageElectron.js's compileFirmware).
CP_VERSION = '11.0.1'
CP_BUILDS = {'XIAO': 'seeed_xiao_esp32_s3_sense', 'Pico 2 W': 'raspberry_pi_pico2_w'}
CP_URL = 'https://downloads.circuitpython.org/bin/{b}/en_US/adafruit-circuitpython-{b}-en_US-{v}.uf2'
# Boards with no UF2 bootloader get CircuitPython as a .bin written with
# esptool at 0x0. Chip (as esptool reports it) -> CircuitPython build.
# CHECK on first use: the .bin's address and that 0x0 is right for this build.
CP_BIN_URL = 'https://downloads.circuitpython.org/bin/{b}/en_US/adafruit-circuitpython-{b}-en_US-{v}.bin'
CP_SERIAL_BUILDS = {'ESP32-C6': 'seeed_xiao_esp32c6'}
# USB vendor IDs of serial ports that may be a CircuitPython board:
# Espressif (an ESP32-C6's built-in USB serial), Adafruit (CircuitPython),
# Raspberry Pi, Seeed.
SERIAL_VIDS = {0x303A, 0x239A, 0x2E8A, 0x2886}
TINYUF2_URL = ('https://adafruit-circuit-python.s3.amazonaws.com/bootloaders/esp32/'
               'seeed_xiao_esp32s3/tinyuf2-seeed_xiao_esp32s3-0.35.0-combined.bin')
CACHE_DIR = os.path.join(os.path.expanduser('~'), 'Library', 'Caches', 'ntk-load-board') \
    if sys.platform == 'darwin' else os.path.join(os.path.expanduser('~'), '.cache', 'ntk-load-board')
# The .mpy files are compiled for CircuitPython 11.x; 10 reads the same .mpy
# format (v6.3), but the firmware is tested on 11 since 2026-12-28.
EXPECTED_CP_MAJORS = (10, 11)
SKIP_FILES = {'readme.md', 'settings.toml'}   # never copied
SHADOW_CHECK_DIRS = ['', 'lib']     # where a stray .py could shadow a copied .mpy
# Files earlier releases put on the board that are now replaced by
# something else - removed so the board matches the release.
LEGACY_FILES = {
    'settings.toml.example': 'replaced by settings-example.toml',
}


def say(msg=''):
    print(msg, flush=True)


# --- finding and identifying the board -----------------------------------

def candidate_roots():
    """Mounted volumes that might be a CircuitPython board."""
    roots = []
    if sys.platform == 'darwin':
        base = '/Volumes'
        if os.path.isdir(base):
            roots = [os.path.join(base, v) for v in sorted(os.listdir(base))]
    elif sys.platform.startswith('win'):
        roots = ['%s:\\' % d for d in string.ascii_uppercase if os.path.exists('%s:\\' % d)]
    else:
        for base in ('/media', '/run/media'):
            if os.path.isdir(base):
                for user in os.listdir(base):
                    p = os.path.join(base, user)
                    if os.path.isdir(p):
                        roots += [os.path.join(p, v) for v in os.listdir(p)]
    return roots


def find_boards():
    boards, bootloaders = [], []
    for root in candidate_roots():
        try:
            if os.path.isfile(os.path.join(root, 'boot_out.txt')):
                boards.append(root)
            elif os.path.isfile(os.path.join(root, 'INFO_UF2.TXT')):
                bootloaders.append(root)
        except OSError:
            pass
    return boards, bootloaders


def read_boot_out(fs):
    board_id, cp_version, cp_major, first = parse_boot_out(fs.read_text('boot_out.txt') or '')
    if isinstance(fs, SerialBoard):
        # boot_out.txt can name the CircuitPython from before an esptool
        # install; the REPL knows what is really running.
        running = running_cp_version(fs)
        if running and running != cp_version:
            first = first.replace(cp_version, running) if cp_version else first
            cp_version, cp_major = running, int(running.split('.')[0])
    return board_id, cp_version, cp_major, first


def parse_boot_out(text):
    m = re.search(r'Board ID:\s*(\S+)', text)
    board_id = m.group(1) if m else ''
    m = re.search(r'CircuitPython (\d+)\.(\d+)\.(\d+)', text)
    cp_version = m.group(0).split(' ', 1)[1] if m else ''
    cp_major = int(m.group(1)) if m else None
    return board_id, cp_version, cp_major, text.strip().splitlines()[0] if text.strip() else ''


def folder_for(board_id):
    b = board_id.lower().replace('_', '').replace('-', '')
    for key, folder in BOARD_FOLDERS:
        if key in b:
            return folder
    return None


def firmware_stamp(code_py_text):
    for line in (code_py_text or '').splitlines():
        m = re.search(r'Firmware build:"\s*,\s*"([^"]+)"', line)
        if m:
            return m.group(1).strip()
    return None


def read_local(path):
    try:
        with open(path, encoding='utf-8', errors='replace') as f:
            return f.read()
    except OSError:
        return None


# --- the board's files: a mounted drive, or the serial REPL ------------------
# load() works through one of these, so the same steps (identify, compare
# versions, copy, remove shadowing files, settings.toml, verify) serve both
# routes. Paths are relative to the board's root, with / separators.

class DriveBoard:
    """A board mounted as a drive (CIRCUITPY)."""

    def __init__(self, root):
        self.root = root
        self.label = root

    def _p(self, rel):
        return os.path.join(self.root, *rel.split('/'))

    def read_text(self, rel):
        return read_local(self._p(rel))

    def exists(self, rel):
        return os.path.isfile(self._p(rel))

    def size(self, rel):
        try:
            return os.path.getsize(self._p(rel))
        except OSError:
            return -1

    def write_file(self, rel, src):
        write_file(self._p(rel), src)

    def write_text(self, rel, text):
        write_file(self._p(rel), text, is_text=True)

    def remove(self, rel):
        os.remove(self._p(rel))

    def finish(self, args, new):
        if sys.platform != 'win32':
            subprocess.run(['sync'])
        if args.eject and sys.platform == 'darwin':
            r = subprocess.run(['diskutil', 'eject', self.root], capture_output=True, text=True)
            say('Ejected:      ' + ('yes - unplug the board' if r.returncode == 0 else 'no (%s)' % r.stderr.strip()))
        say('Done. Press reset, or unplug and replug (a Pico 2 W has no reset button - and needs that real restart: a soft reload can leave its WiFi stuck); the board prints "Firmware build: %s" when it starts.' % new)


class RemoteError(Exception):
    pass


# Run once on the board after entering the raw REPL: helpers the later
# commands use. Feeding NTK's watchdog on every command keeps a watchdog
# that code.py started from resetting the board halfway through a copy.
# _W writes like Thonny's __W: write, flush, sync, and count the bytes the
# board actually wrote. _sum is a CRC-32 of a file on the board (a simple
# byte sum if this CircuitPython has no binascii.crc32), compared with the
# same sum of the file on the computer.
_BOARD_HELPERS = """
import os, binascii
try:
    import microcontroller
except ImportError:
    microcontroller = None
def _feed():
    try:
        microcontroller.watchdog.feed()
    except Exception:
        pass
def _mkdirs(p):
    cur = ''
    for part in p.split('/')[:-1]:
        if part:
            cur += '/' + part
            try:
                os.mkdir(cur)
            except OSError:
                pass
def _size(p):
    try:
        return os.stat(p)[6]
    except OSError:
        return -1
def _W(b):
    global _n
    _feed()
    _n += _f.write(binascii.a2b_base64(b))
    _f.flush()
    if hasattr(os, 'sync'):
        os.sync()
def _sum(p):
    _feed()
    try:
        f = open(p, 'rb')
    except OSError:
        return 'none'
    crc = hasattr(binascii, 'crc32')
    s = 0
    while True:
        b = f.read(1024)
        if not b:
            break
        if crc:
            s = binascii.crc32(b, s)
        else:
            for x in b:
                s += x
    f.close()
    return ('crc:%d' if crc else 'sum:%d') % (s & 0xffffffff)
_feed()
"""


def local_sum(path, kind):
    """The same checksum as _sum on the board, for a file on the computer."""
    with open(path, 'rb') as f:
        data = f.read()
    if kind == 'crc':
        return 'crc:%d' % (zlib.crc32(data) & 0xffffffff)
    return 'sum:%d' % (sum(data) & 0xffffffff)


class SerialBoard:
    """A board reached over its serial port, through CircuitPython's raw
    REPL, done the way Thonny does it (its bare_metal_backend.py): each
    command goes in raw-paste mode, where the board sets a window size and
    asks for more with \\x01, so nothing is sent faster than it can take;
    if the board doesn't offer raw paste, plain raw mode in 127-byte blocks
    with 10 ms between them. Files go in 1 KB blocks, each flushed and
    synced, with the bytes written counted on the board.

    On top of Thonny: each file is written to a temporary name and renamed
    when complete (a reset mid-file leaves the old file, not half a new
    one), checked by checksum, retried up to 3 times (re-entering the REPL
    after a timeout), and skipped if the board already has it exactly."""

    FILE_BLOCK = 1024           # bytes of a file per command, as Thonny
    RAW_BLOCK = 127             # plain raw mode: bytes per write, as Thonny
    RAW_DELAY = 0.01            # ... and the pause between them
    TRIES = 3

    def __init__(self, port):
        serial = need_pyserial()
        self.label = port
        self.ser = serial.Serial(port, 115200, timeout=0.1)
        self.raw_paste = True
        self.sum_kind = None
        self.buf = b''
        self._start()

    def _start(self):
        self._enter_raw()
        self.run(_BOARD_HELPERS)
        self.sum_kind = self.run('print(_sum("/boot_out.txt"))').strip().split(':')[0]

    # -- talking to the board

    # Reads go through self.buf, so bytes that arrive after the ones asked
    # for (the next reply) are kept for the next read, never lost.
    def _fill(self, deadline):
        chunk = self.ser.read(max(1, self.ser.in_waiting))
        if chunk:
            self.buf += chunk
            return True
        return time.time() < deadline

    def _read_until(self, ending, timeout):
        deadline = time.time() + timeout
        while True:
            i = self.buf.find(ending)
            if i >= 0:
                data, self.buf = self.buf[:i + len(ending)], self.buf[i + len(ending):]
                return data
            if not self._fill(deadline):
                raise TimeoutError('no answer from the board (waited %ds); got %r' % (timeout, self.buf[-80:]))

    def _read_exact(self, n, timeout):
        deadline = time.time() + timeout
        while len(self.buf) < n:
            if not self._fill(deadline):
                raise TimeoutError('no answer from the board; got %r' % self.buf)
        data, self.buf = self.buf[:n], self.buf[n:]
        return data

    def _enter_raw(self):
        """Stop whatever is running and get the raw REPL prompt. Ctrl-C at
        0, 0.1 and 0.2 s, as Thonny; CircuitPython then says "Press any key
        to enter the REPL", so a key; then Ctrl-A."""
        for _ in range(6):
            for delay in (0, 0.1, 0.1):
                time.sleep(delay)
                self.ser.write(b'\x03')
            time.sleep(0.3)
            self.ser.write(b'\r')
            time.sleep(0.3)
            self.ser.reset_input_buffer()
            self.buf = b''
            self.ser.write(b'\x01')
            try:
                self._read_until(b'raw REPL; CTRL-B to exit\r\n>', 2)
                return
            except TimeoutError:
                continue
        raise RuntimeError('no CircuitPython REPL on %s - is CircuitPython installed, and nothing else '
                           '(Thonny, screen) using the port?' % self.label)

    def _send_raw_paste(self, data):
        """Raw-paste mode. Returns False if the board doesn't offer it."""
        self.ser.write(b'\x05A\x01')
        resp = self._read_exact(2, 3)
        if resp != b'R\x01':
            # R\x00 (not allowed) or an old board answering as plain raw
            # mode: it is then still waiting at the raw prompt.
            if resp != b'R\x00':
                self._read_until(b'>', 1)
            return False
        hdr = self._read_exact(2, 3)
        window = hdr[0] | hdr[1] << 8
        remain = window
        i = 0
        while i < len(data):
            while remain == 0 or self.buf or self.ser.in_waiting:
                c = self._read_exact(1, 10)
                if c == b'\x01':
                    remain += window
                elif c == b'\x04':            # the board stopped early (syntax error)
                    self.ser.write(b'\x04')
                    return True
                else:
                    raise RemoteError('unexpected %r from the board during raw paste' % c)
            piece = data[i:i + remain]
            self.ser.write(piece)
            remain -= len(piece)
            i += len(piece)
        self.ser.write(b'\x04')
        self._read_until(b'\x04', 10)          # the board has all of it
        return True

    def run(self, code, timeout=30):
        """Run code on the board; returns what it printed."""
        data = code.encode('utf-8')
        pasted = self.raw_paste and self._send_raw_paste(data)
        if not pasted:
            self.raw_paste = False
            for i in range(0, len(data), self.RAW_BLOCK):
                self.ser.write(data[i:i + self.RAW_BLOCK])
                time.sleep(self.RAW_DELAY)
            self.ser.write(b'\x04')
            if self._read_exact(2, 5) != b'OK':
                raise RemoteError('the board didn\'t accept the command')
        resp = self._read_until(b'\x04>', timeout)
        out, _, err = resp[:-2].partition(b'\x04')
        if err.strip():
            raise RemoteError(err.decode('utf-8', 'replace').strip())
        return out.decode('utf-8', 'replace')

    # -- files

    @staticmethod
    def _abs(rel):
        return '/' + rel.replace('\\', '/').lstrip('/')

    def read_text(self, rel):
        out = self.run('_feed()\ntry:\n    _f = open(%r, "rb")\nexcept OSError:\n    print("NONE")\nelse:\n'
                       '    print(binascii.b2a_base64(_f.read()).decode(), end="")\n    _f.close()\n' % self._abs(rel))
        if out.strip() == 'NONE':
            return None
        return base64.b64decode(''.join(out.split())).decode('utf-8', 'replace')

    def exists(self, rel):
        return self.size(rel) >= 0

    def size(self, rel):
        return int(self.run('print(_size(%r))' % self._abs(rel)).strip())

    def checksum(self, rel):
        return self.run('print(_sum(%r))' % self._abs(rel)).strip()

    def _write_once(self, path, data):
        tmp = path + '.tmp'
        self.run('_feed()\n_mkdirs(%r)\n_f = open(%r, "wb")\n_n = 0' % (path, tmp))
        try:
            for i in range(0, len(data), self.FILE_BLOCK):
                self.run('_W(%r)' % base64.b64encode(data[i:i + self.FILE_BLOCK]).decode('ascii'))
        finally:
            self.run('_f.close()')
        written = int(self.run('print(_n)').strip())
        if written != len(data):
            raise RemoteError('the board wrote %d of %d bytes' % (written, len(data)))
        self.run('try:\n    os.remove(%r)\nexcept OSError:\n    pass\nos.rename(%r, %r)\n'
                 'if hasattr(os, "sync"):\n    os.sync()' % (path, tmp, path))

    def _write_bytes(self, rel, data, local_path=None):
        path = self._abs(rel)
        last = None
        for attempt in range(1, self.TRIES + 1):
            try:
                self._write_once(path, data)
                if local_path and self.checksum(rel) != local_sum(local_path, self.sum_kind):
                    raise RemoteError('checksum differs after copying')
                return
            except RemoteError as e:
                if 'Errno 30' in str(e) or 'Read-only' in str(e) or 'Errno 28' in str(e):
                    raise                           # read-only or full: retrying won't help
                last = e
            except (TimeoutError, OSError) as e:
                last = e
            say('    retrying %s (%s)' % (rel, last))
            try:
                self._start()                       # get the REPL back
            except Exception as e:
                last = e
        raise RemoteError('%s failed %d times: %s' % (rel, self.TRIES, last))

    def write_file(self, rel, src):
        """Copy src to the board, unless it already has exactly this file.
        Returns False when skipped."""
        if self.checksum(rel) == local_sum(src, self.sum_kind):
            return False
        with open(src, 'rb') as f:
            self._write_bytes(rel, f.read(), local_path=src)
        return True

    def write_text(self, rel, text):
        self._write_bytes(rel, text.encode('utf-8'))

    def remove(self, rel):
        self.run('os.remove(%r)' % self._abs(rel))

    def finish(self, args, new):
        # Leave the raw REPL and reset the board for real, so code.py
        # starts - then show what the board says while it starts up and
        # joins WiFi. Not a soft reset (Ctrl-D): on CircuitPython 11 a
        # C6's WiFi then joins and gets an IP but answers nothing
        # (2026-12-28), as a Pico 2 W's can after one.
        self.ser.write(b'\x02')
        self._wait_for(b'>>> ', 3)
        self.ser.write(b'import microcontroller; microcontroller.reset()\r')
        time.sleep(0.5)
        port = self.ser.port
        try:
            self.ser.close()
        except Exception:
            pass
        say('Restarted.    Watching the board start (up to 40 s) ...')
        serial = need_pyserial()
        end, buf, shown = time.time() + 40, b'', 0
        time.sleep(1.5)
        while time.time() < end:            # the port comes back after the reset
            try:
                self.ser = serial.Serial(port, 115200, timeout=0.1)
                break
            except Exception:
                time.sleep(0.5)
        else:
            say('  (the serial port didn\'t come back - open the serial console to see what it prints)')
            say('Done. The board is running firmware %s.' % new)
            return
        keys = ('Firmware build', 'IP address', 'Connected', 'listening', 'Error', 'error', 'WiFi', 'AP')
        while time.time() < end:
            buf += self.ser.read(512)
            lines = buf.split(b'\n')
            buf = lines.pop()
            for line in lines:
                s = line.decode('utf-8', 'replace').strip()
                if any(k in s for k in keys):
                    say('  board:      ' + s)
                    shown += 1
                if 'listening' in s:
                    end = 0
        if not shown:
            say('  (nothing heard - open the serial console to see what it prints)')
        self.ser.close()
        say('Done. The board is running firmware %s.' % new)

    def close(self):
        """Leave the raw REPL and restart code.py, if finish() hasn't."""
        if self.ser.is_open:
            self.ser.write(b'\x02')
            # Ctrl-D only restarts code.py from the normal >>> prompt; sent
            # before that prompt is up it was lost, leaving a C6 sitting in
            # the REPL instead of running NTK (2026-12-04). Wait for the
            # prompt, then for the restart to start, retrying once.
            self._wait_for(b'>>> ', 3)
            for _ in range(2):
                self.ser.write(b'\x04')
                if self._wait_for(b'soft reboot', 3):
                    break
            time.sleep(0.5)
            self.ser.close()

    def _wait_for(self, text, timeout):
        """Read until text shows up; True if it did."""
        end, seen = time.time() + timeout, b''
        while time.time() < end:
            seen += self.ser.read(256)
            if text in seen:
                return True
        return False


def need_pyserial():
    try:
        import serial
        import serial.tools.list_ports  # noqa: F401
        return serial
    except ImportError:
        sys.exit('The serial route needs pyserial:  pip3 install pyserial   (pip3 install esptool brings it too)')


def serial_ports():
    """Serial ports that may be a CircuitPython board."""
    need_pyserial()
    import serial.tools.list_ports
    return sorted(p.device for p in serial.tools.list_ports.comports() if p.vid in SERIAL_VIDS)


# --- settings.toml ---------------------------------------------------------

def toml_set(text, key, value):
    """Set key = "value" in a flat settings.toml, replacing an existing
    (even commented-out) line, or appending."""
    line = '%s="%s"' % (key, value.replace('\\', '\\\\').replace('"', '\\"'))
    pattern = re.compile(r'^\s*#?\s*%s\s*=.*$' % re.escape(key), re.M)
    if pattern.search(text):
        return pattern.sub(line, text, count=1)
    if text and not text.endswith('\n'):
        text += '\n'
    return text + line + '\n'


def ask_wifi(args):
    """Ask for the WiFi details not given on the command line - once; the
    answers are kept in args for every later board (--watch). The password
    is typed hidden: on the command line it would end up in the shell's
    history and be visible to other programs while the script runs."""
    if not sys.stdin.isatty():
        say('')
        say('WiFi:         CAN\'T ASK - this isn\'t a terminal window, so the WiFi name and')
        say('              password can\'t be typed in. The board gets no WiFi. Run this in')
        say('              Terminal to be asked, or add --ssid NAME (you\'re then asked only')
        say('              for the password, which also needs Terminal).')
        return
    try:
        if args.ssid is None:
            say('')
            args.ssid = input('WiFi network name for the board(s): ').strip() or None
        if args.ssid and args.password is None:
            # CircuitPython refuses a password outside 8-64 characters
            # with a ValueError at startup (a 103-character paste did that,
            # 2026-12-03) - check here and ask again instead.
            while True:
                args.password = getpass.getpass('WiFi password for "%s" (hidden, Enter for none): ' % args.ssid)
                if args.password == '' or 8 <= len(args.password) <= 64:
                    break
                say('That was %d characters - a WiFi password is 8 to 63 (or 64 hex). Try again.' % len(args.password))
    except (EOFError, KeyboardInterrupt):
        sys.exit('\nStopped - nothing written to this board.')
    say('')


def plan_settings(board, src_folder, args, hostname):
    """Returns (new_text or None, description)."""
    current = board.read_text('settings.toml')
    exists = current is not None
    if args.settings:
        # Every board gets this whole file (e.g. two networks, one
        # commented out), with only its own network name changed.
        with open(args.settings, encoding='utf-8') as f:
            text = f.read()
        notes = ['copied from %s' % os.path.basename(os.path.dirname(os.path.abspath(args.settings))) + '/' + os.path.basename(args.settings)]
        if hostname:
            text = toml_set(text, 'NTK_MDNS_HOSTNAME', hostname)
            notes.append('network name %s.local' % hostname)
        return text, ('replaced settings.toml: ' if exists else 'created settings.toml: ') + ', '.join(notes)
    # A fresh CircuitPython makes its own settings.toml, so its existence
    # doesn't mean WiFi is set: ask unless it already has an NTK WiFi name.
    has_wifi = False
    if exists:
        m = re.search(r'^\s*NTK_WIFI_SSID\s*=\s*"([^"]*)"', current, re.M)
        has_wifi = bool(m and m.group(1).strip() and m.group(1) != 'your-wifi-name')
    needs_wifi = (not has_wifi or args.replace_wifi) and not args.no_wifi
    if needs_wifi and (args.ssid is None or args.password is None):
        if args.dry_run:
            pass        # a dry run doesn't ask; it says below what would happen
        else:
            ask_wifi(args)
    if exists:
        text = current
    else:
        example = os.path.join(src_folder, 'settings-example.toml')
        with open(example, encoding='utf-8') as f:
            text = f.read()
    original = text
    notes = []
    if needs_wifi and args.ssid is None and args.dry_run:
        notes.append('would ask for the WiFi details')
    if args.ssid and needs_wifi:
        text = toml_set(text, 'NTK_WIFI_SSID', args.ssid)
        text = toml_set(text, 'NTK_WIFI_PASSWORD', args.password or '')
        notes.append('WiFi set to "%s"' % args.ssid)
    elif args.ssid and has_wifi:
        notes.append('kept the WiFi already in settings.toml (use --replace-wifi to change it)')
    elif needs_wifi and not args.ssid and not args.dry_run:
        notes.append('NO WiFi set')
    if hostname:
        text = toml_set(text, 'NTK_MDNS_HOSTNAME', hostname)
        notes.append('network name %s.local' % hostname)
    if not exists and not args.ssid:
        if args.dry_run and not args.no_wifi:
            return None, 'no settings.toml on the board: would ask for the WiFi details and create one'
        return None, 'no settings.toml on the board and no WiFi given: the board will have no WiFi until one is added'
    if text == original:
        return None, 'settings.toml unchanged'
    return text, ('created settings.toml: ' if not exists else 'updated settings.toml: ') + ', '.join(notes)


# --- copying ---------------------------------------------------------------

def files_to_copy(src_folder):
    out = []
    for dirpath, dirnames, filenames in os.walk(src_folder):
        dirnames[:] = [d for d in dirnames if not d.startswith('.')]
        for name in filenames:
            if name.startswith('.') or name.lower() in SKIP_FILES:
                continue
            full = os.path.join(dirpath, name)
            out.append(os.path.relpath(full, src_folder))
    return sorted(out)


def write_file(dst, data_or_src, is_text=False):
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    if is_text:
        with open(dst, 'w', encoding='utf-8', newline='\n') as f:
            f.write(data_or_src)
            f.flush()
            os.fsync(f.fileno())
    else:
        with open(data_or_src, 'rb') as fsrc, open(dst, 'wb') as fdst:
            shutil.copyfileobj(fsrc, fdst)
            fdst.flush()
            os.fsync(fdst.fileno())


def load(board, args, hostname=None):
    """Load one board (a DriveBoard or SerialBoard). Returns a dict for
    the log, or None if skipped."""
    board_id, cp_version, cp_major, first_line = read_boot_out(board)
    folder = args.board or folder_for(board_id)
    say('Board:        %s' % board.label)
    say('              %s' % first_line)
    say('Board ID:     %s' % (board_id or '(none in boot_out.txt)'))
    if not folder:
        say('!! Unknown board - not loading. Use --board XIAO or --board "Pico 2 W" if you are sure.')
        return None
    src_folder = os.path.join(args.source, folder)
    if not os.path.isdir(src_folder):
        say('!! No "%s" folder in %s' % (folder, args.source))
        return None
    if cp_major is not None and cp_major not in EXPECTED_CP_MAJORS:
        # A warning, not a stop (Phil, 2026-12-04): new CircuitPython
        # versions usually still read these .mpy files. Only the .mpy
        # parts (standalone patches, scenes, DCC) are at risk.
        say('NOTE: CircuitPython %s on the board; NTK was tested with %s. Loading anyway - it usually works.'
            % (cp_version, ' and '.join('%d.x' % v for v in EXPECTED_CP_MAJORS)))
        say('      If standalone patches, scenes or DCC report "Incompatible .mpy file", install %s:'
            % args.cp_version)
        if isinstance(board, SerialBoard):
            say('      run again with --circuitpython (the board\'s files are kept).')
        else:
            say('      run again with --circuitpython and double-tap reset (XIAO) or hold BOOTSEL while'
                ' plugging in (Pico 2 W) to bring up its BOOT drive.')
    old = firmware_stamp(board.read_text('code.py'))
    new = firmware_stamp(read_local(os.path.join(src_folder, 'code.py')))
    say('Firmware:     on board %s -> installing %s  (%s folder)' % (old or 'none / unknown', new or '?', folder))

    files = [rel.replace(os.sep, '/') for rel in files_to_copy(src_folder)]
    shadows = [rel[:-4] + '.py' for rel in files if rel.endswith('.mpy') and board.exists(rel[:-4] + '.py')]
    legacy = [name for name in LEGACY_FILES if board.exists(name)]
    settings_text, settings_note = plan_settings(board, src_folder, args, hostname)

    say('Copy:         %d files%s' % (len(files), '' if args.settings else ' (settings.toml never overwritten)'))
    if shadows:
        say('Remove:       %s (would shadow the .mpy)' % ', '.join(shadows))
    for name in legacy:
        say('Remove:       %s (old file, %s)' % (name, LEGACY_FILES[name]))
    say('Settings:     %s' % settings_note)
    if args.dry_run:
        say('(dry run - nothing written)')
        return None

    serial_route = isinstance(board, SerialBoard)
    skipped = 0
    try:
        for n, rel in enumerate(files, 1):
            copied = board.write_file(rel, os.path.join(src_folder, *rel.split('/')))
            if copied is False:
                skipped += 1
            if serial_route:
                say('  %3d/%d  %s%s' % (n, len(files), rel, '' if copied is not False else '  (already there)'))
        for rel in shadows + legacy:
            board.remove(rel)
        if settings_text is not None:
            board.write_text('settings.toml', settings_text)
    except (RemoteError, RuntimeError) as e:
        if 'Errno 30' in str(e) or 'Read-only' in str(e):
            say('!! The board won\'t let the serial REPL write files: it has a USB drive, which owns its files'
                ' while connected. Load it through the drive instead (without --serial).')
        else:
            say('!! Copying stopped: %s' % e)
            say('   Run the same command again - files already on the board are checked and skipped.')
        return None

    # Verify. Over serial each file was already checked by checksum as it
    # was copied (or found identical); on a drive, compare sizes.
    if serial_route:
        say('Verified:     all %d files match by checksum (%d copied, %d already there)'
            % (len(files), len(files) - skipped, skipped))
    else:
        bad = [rel for rel in files
               if board.size(rel) != os.path.getsize(os.path.join(src_folder, *rel.split('/')))]
        if bad:
            say('!! Size mismatch after copying: %s - the board may be full or failing. Copy again.' % ', '.join(bad))
            return None
        say('Verified:     all %d files match in size' % len(files))
    board.finish(args, new)
    return {'time': datetime.datetime.now().isoformat(timespec='seconds'), 'hostname': hostname or '',
            'board_id': board_id, 'circuitpython': cp_version, 'firmware': new or '', 'volume': board.label}


# --- installing CircuitPython ----------------------------------------------

def download(url):
    """Download once into the cache; returns the local path."""
    os.makedirs(CACHE_DIR, exist_ok=True)
    path = os.path.join(CACHE_DIR, os.path.basename(url))
    if not os.path.isfile(path) or os.path.getsize(path) < 100000:
        say('Downloading   %s' % os.path.basename(url))
        tmp = path + '.part'
        with urllib.request.urlopen(url, timeout=60) as r, open(tmp, 'wb') as f:
            shutil.copyfileobj(r, f)
        if os.path.getsize(tmp) < 100000:
            os.remove(tmp)
            raise RuntimeError('download too small - check the address: %s' % url)
        os.replace(tmp, path)
    return path


def read_info_uf2(root):
    with open(os.path.join(root, 'INFO_UF2.TXT'), encoding='utf-8', errors='replace') as f:
        return f.read()


def bootloader_folder(info):
    """Which board a BOOT drive belongs to, from INFO_UF2.TXT."""
    t = info.upper().replace('_', '').replace('-', '')
    if 'XIAO' in t and 'S3' in t:
        return 'XIAO'
    if 'RP2350' in t:
        return 'Pico 2 W'          # also a plain Pico 2 - the only RP2350 board NTK supports
    return None


def install_circuitpython(boot_root, args):
    """Copy CircuitPython's .uf2 onto a BOOT drive. Returns True when written."""
    info = read_info_uf2(boot_root)
    folder = args.board or bootloader_folder(info)
    say('BOOT drive:   %s' % boot_root)
    for line in info.strip().splitlines()[:3]:
        say('              %s' % line.strip())
    if not folder:
        say('!! Can\'t tell which board this is - not installing. Use --board XIAO or --board "Pico 2 W".')
        return False
    url = CP_URL.format(b=CP_BUILDS[folder], v=args.cp_version)
    say('Installing:   CircuitPython %s (%s)' % (args.cp_version, CP_BUILDS[folder]))
    if args.dry_run:
        say('(dry run - nothing written)')
        return False
    uf2 = download(url)
    try:
        write_file(os.path.join(boot_root, os.path.basename(uf2)), uf2)
    except OSError:
        pass        # the board restarts as soon as the file is in; the drive can vanish mid-close
    if sys.platform != 'win32':
        subprocess.run(['sync'])
    say('Written.      The board restarts into CircuitPython and comes back as CIRCUITPY (a few seconds).')
    return True


def wait_for_new_board(before, timeout=90):
    """Wait for a CIRCUITPY drive that wasn't there before."""
    end = time.time() + timeout
    while time.time() < end:
        boards, _ = find_boards()
        new = [b for b in boards if b not in before]
        if new:
            time.sleep(2)
            return new[0]
        time.sleep(1)
    return None


def esptool_cmd():
    esptool = shutil.which('esptool') or shutil.which('esptool.py')
    cmd = [esptool] if esptool else [sys.executable, '-m', 'esptool']
    if not esptool:
        try:
            subprocess.run(cmd + ['version'], capture_output=True, check=True)
        except Exception:
            sys.exit('esptool not found. Install it with:  pip3 install esptool')
    return cmd


def run_esptool(cmd, port, command, *rest, capture=False):
    """esptool 5 spells its commands with hyphens (write-flash), 4.x with
    underscores (write_flash): try one, then the other."""
    for name in (command, command.replace('-', '_')):
        r = subprocess.run(cmd + ['--port', port, name] + list(rest), capture_output=True, text=True)
        if 'invalid choice' not in (r.stderr or ''):
            if not capture:
                sys.stdout.write(r.stdout)
                sys.stderr.write(r.stderr)
            return r
    return r


def serial_build_for_chip(chip):
    """The CircuitPython build for an esptool chip name, or None. Newer
    esptool adds the package variant ("ESP32-C6FH4"), so a name counts when
    it starts with a known chip and the next character isn't a digit
    (ESP32-C61 is a different chip from the ESP32-C6)."""
    for name, build in CP_SERIAL_BUILDS.items():
        rest = chip[len(name):]
        if chip.startswith(name) and not rest[:1].isdigit():
            return build
    return None


def say_c6_boot_instructions():
    """How to put a new XIAO ESP32-C6 into download mode, so esptool can
    write CircuitPython to it."""
    say('New XIAO ESP32-C6: start it in download mode.')
    say('  1. Unplug the C6.')
    say('  2. Hold down its BOOT button - a very small button labeled B, next to the USB-C connector.')
    say('  3. Keep holding B while you plug in the USB cable, then let go.')
    say('  (Use a data cable: a charge-only cable shows nothing on the Mac.)')
    say('')


def c6_boot_prompt(args):
    """Show the download-mode steps, and wait for Enter when someone is at
    the keyboard. Returns True if it waited (the board may have been
    replugged, under another port name)."""
    say_c6_boot_instructions()
    if args.yes or not sys.stdin.isatty():
        return False
    input('Press Enter when it is plugged in ... ')
    return True


def espressif_serial_ports():
    """Serial ports of Espressif's built-in USB (vendor 0x303A): how a XIAO
    ESP32-C6 shows up, raw or running CircuitPython. A XIAO ESP32-S3 running
    CircuitPython shows a drive instead."""
    need_pyserial()
    import serial.tools.list_ports
    return sorted(p.device for p in serial.tools.list_ports.comports() if p.vid == 0x303A)


def install_circuitpython_serial(port, args, erase=False):
    """Write CircuitPython's .bin to a board with no UF2 bootloader (XIAO
    ESP32-C6) with esptool. Returns True when written. Without erase, the
    board's files survive: the image ends before the user_fs partition
    (C6 10.3.1: image to 0x1f2990, files from 0x210000), and write-flash
    only erases the sectors it writes - the same as Adafruit's web
    installer with its erase box unticked."""
    cmd = esptool_cmd()
    say('Checking chip on %s ...' % port)
    r = run_esptool(cmd, port, 'chip-id', capture=True)
    m = re.search(r'(?:Chip is|Chip type:)\s*(ESP32-[A-Z0-9]+)', (r.stdout or '') + (r.stderr or ''))
    if not m:
        say('!! esptool couldn\'t talk to the board. Unplug it, hold the tiny B button next to USB-C while plugging it back in, then try again.')
        return False
    chip = m.group(1)
    build = serial_build_for_chip(chip)
    if not build:
        if chip.startswith('ESP32-S3'):
            # A new XIAO S3 (or one erased) has no TinyUF2, so no BOOT
            # drive to take the .uf2 - found on a factory S3, 2026-12-29.
            say('!! This is a XIAO ESP32-S3 without CircuitPython or its TinyUF2 bootloader (a new board,')
            say('   or an erased one). Install TinyUF2 once - it erases the board:')
            say('     python3 load_board.py --install-tinyuf2')
            say('   then press R and run with --circuitpython: the BOOT drive takes it from there.')
        else:
            say('!! %s: CircuitPython over serial is only set up for the XIAO ESP32-C6. A XIAO ESP32-S3'
                ' or Pico 2 W gets it through its BOOT drive: --circuitpython without --serial.' % chip)
        return False
    if erase:
        say('Installing:   CircuitPython %s (%s) - this ERASES the board' % (args.cp_version, build))
    else:
        say('Installing:   CircuitPython %s (%s) - the board\'s files are kept' % (args.cp_version, build))
    if args.dry_run:
        say('(dry run - nothing written)')
        return False
    if erase and not args.yes and sys.stdin.isatty():
        if input('Erase the board on %s and install CircuitPython? Type yes: ' % port).strip().lower() != 'yes':
            say('Stopped - nothing written.')
            return False
    binfile = download(CP_BIN_URL.format(b=build, v=args.cp_version))
    if (erase and run_esptool(cmd, port, 'erase-flash').returncode != 0) or \
            run_esptool(cmd, port, 'write-flash', '0x0', binfile).returncode != 0:
        say('!! esptool failed. Unplug the board, hold the tiny B button next to USB-C while plugging it back in, then try again.')
        return False
    say('Written.      The board restarts into CircuitPython.')
    return True


def wait_for_serial_board(port, timeout=60):
    """After a restart: wait for the port to come back with a REPL."""
    end = time.time() + timeout
    while time.time() < end:
        time.sleep(3)
        # A replug can bring the board back under another port name.
        ports = serial_ports()
        candidates = [port] + [p for p in ports if p != port] if len(ports) <= 1 else [port]
        for candidate in candidates:
            try:
                return SerialBoard(candidate)
            except Exception:
                continue
    return None


def running_cp_version(board):
    """The CircuitPython version the board is running, asked over the REPL.
    boot_out.txt can be stale: after an esptool install it still named the
    old version (C6, 2026-12-04), so it isn't trusted for this."""
    try:
        out = board.run('import sys;print("%d.%d.%d" % sys.implementation.version[:3])')
    except Exception:
        return ''
    m = re.search(r'\d+\.\d+\.\d+', out or '')
    return m.group(0) if m else ''


def load_serial(port, args, hostname=None):
    """The serial route for one board: install CircuitPython if asked and
    needed, then load() it. Returns a dict for the log, or None."""
    board = None
    try:
        board = SerialBoard(port)
    except Exception as e:
        say('Board:        %s - %s' % (port, e))
    if board:
        cp_version = read_boot_out(board)[1]
        if not args.circuitpython or cp_version == args.cp_version:
            try:
                return load(board, args, hostname)
            finally:
                board.close()
        say('Board:        %s has CircuitPython %s - installing %s' % (port, cp_version or '?', args.cp_version))
        board.close()
    elif not args.circuitpython:
        say('!! Run with --circuitpython to install CircuitPython on it first.')
        return None
    # A board with no CircuitPython gets a clean start; one already running
    # it keeps its files (settings.toml, a pushed patch) unless --erase.
    erase = args.erase or not board
    if not board and not args.dry_run and c6_boot_prompt(args):
        ports = serial_ports()
        if port not in ports and len(ports) == 1:
            port = ports[0]
    if not install_circuitpython_serial(port, args, erase=erase):
        return None
    say('')
    say('If it doesn\'t restart by itself: UNPLUG the C6 and plug it back in WITHOUT holding B.')
    say('Waiting for CircuitPython (up to 2 minutes) ...')
    board = wait_for_serial_board(port, timeout=120)
    if not board:
        say('!! No CircuitPython REPL within 2 minutes. Unplug and replug (no B), then run again without --circuitpython.')
        return None
    try:
        return load(board, args, hostname)
    finally:
        board.close()


def reset_to_uf2(boot_out_text):
    """Restart a running board into its UF2 bootloader (the BOOT drive)
    over its serial port, so nobody has to time a double-tap: the REPL's
    microcontroller.on_next_reset(RunMode.UF2), then a reset. The port is
    the one whose USB serial number is the UID or MAC in boot_out.txt, or the
    only CircuitPython port there is. Returns True once the reset is sent;
    False (nothing done) without pyserial or a port to match."""
    try:
        import serial
        import serial.tools.list_ports
    except ImportError:
        return False
    # CircuitPython 10 gives the UID as the USB serial number, 11 (on the
    # XIAO S3 at least) the MAC address without colons; boot_out.txt has both.
    ids = [m.group(1).replace(':', '').upper() for m in
           re.finditer(r'(?:UID|MAC):\s*([0-9A-Fa-f:]+)', boot_out_text)]
    ports = [p for p in serial.tools.list_ports.comports() if p.vid in SERIAL_VIDS]
    match = [p for p in ports if any((p.serial_number or '').replace(':', '').upper().startswith(i) for i in ids)]
    if not match and len(ports) == 1:
        match = ports
    if len(match) != 1:
        return False
    port = match[0].device
    say('Serial:       %s - restarting the board into its BOOT drive' % port)
    try:
        ser = serial.Serial(port, 115200, timeout=0.2)
        for _ in range(2):
            ser.write(b'\x03')
            time.sleep(0.1)
        ser.write(b'\r')
        time.sleep(0.5)
        ser.reset_input_buffer()
        ser.write(b'import microcontroller; '
                  b'microcontroller.on_next_reset(microcontroller.RunMode.UF2); '
                  b'microcontroller.reset()\r')
        ser.flush()
        time.sleep(0.5)
        try:
            ser.close()
        except Exception:
            pass   # the board's reset takes the port away
    except Exception as e:
        say('Serial:       couldn\'t use %s (%s)' % (port, e))
        return False
    return True


def upgrade_drive_board(volume, args):
    """--circuitpython on a board already showing CIRCUITPY: if it runs a
    different CircuitPython, have the user bring up its BOOT drive, install
    there (a .uf2 replaces only CircuitPython - the files stay), and return
    the CIRCUITPY drive that comes back. Exits if that doesn't happen."""
    _, cp_version, _, _ = parse_boot_out(read_local(os.path.join(volume, 'boot_out.txt')) or '')
    if cp_version == args.cp_version:
        return volume
    say('Board:        %s has CircuitPython %s - installing %s (the board\'s files are kept)'
        % (volume, cp_version or '?', args.cp_version))
    if args.dry_run:
        say('(dry run - nothing written)')
        return volume
    bootloaders = []
    if reset_to_uf2(read_local(os.path.join(volume, 'boot_out.txt')) or ''):
        say('Waiting for the BOOT drive ...')
        end = time.time() + 20
        while time.time() < end and not bootloaders:
            time.sleep(1)
            _, bootloaders = find_boards()
        if not bootloaders:
            say('No BOOT drive came up from the serial reset.')
    if not bootloaders:
        say('Bring up its BOOT drive: XIAO - double-tap RESET (two quick taps); '
            'Pico 2 W - hold BOOTSEL while plugging it in.')
        say('Waiting for the BOOT drive (up to 2 minutes) ...')
        end = time.time() + 120
        while time.time() < end:
            time.sleep(2)
            _, bootloaders = find_boards()
            if bootloaders:
                break
        else:
            sys.exit('No BOOT drive appeared. Run again once it shows.')
    if len(bootloaders) > 1:
        sys.exit('More than one BOOT drive: %s - plug in one board at a time' % ', '.join(bootloaders))
    if not install_circuitpython(bootloaders[0], args):
        sys.exit(1)
    say('Waiting for CIRCUITPY ...')
    board = wait_for_new_board([])
    if not board:
        sys.exit('CIRCUITPY didn\'t appear within 90 s. Press reset, then run again without --circuitpython.')
    return board


def install_tinyuf2(args):
    """Write the TinyUF2 bootloader to a XIAO ESP32-S3 with esptool. Erases the board."""
    cmd = esptool_cmd()
    say('This installs the TinyUF2 bootloader on a XIAO ESP32-S3, so it can take CircuitPython as a .uf2.')
    say('It ERASES EVERYTHING on the board. Only one board plugged in.')
    say('A new board is usually ready as it is. Otherwise put it in ROM bootloader mode: hold B,')
    say('press and release R, let go of B.')
    if args.dry_run:
        say('(dry run - nothing written)')
        return
    if not args.yes:
        if not sys.stdin.isatty():
            sys.exit('Stopped - nothing written: this isn\'t a terminal window, so it can\'t ask. Run it in Terminal, or add --yes.')
        if input('Ready? Type yes: ').strip().lower() != 'yes':
            sys.exit('Stopped - nothing written.')
    binfile = download(TINYUF2_URL)
    say('Writing %s ...' % os.path.basename(binfile))
    r = subprocess.run(cmd + ['--chip', 'esp32s3', 'write-flash', '0x0', binfile])
    if r.returncode != 0:
        sys.exit('esptool failed (exit %d). Check the board is in ROM bootloader mode and the only one plugged in.' % r.returncode)
    say('Done. Press RESET: a BOOT drive appears. Then run with --circuitpython (or --watch --circuitpython).')


def log_row(path, row):
    new = not os.path.exists(path)
    with open(path, 'a', newline='') as f:
        w = csv.DictWriter(f, fieldnames=list(row.keys()))
        if new:
            w.writeheader()
        w.writerow(row)


def watch_serial(args):
    """--serial --watch: load each board that appears on a new serial port."""
    number = args.start
    seen = set(serial_ports())
    if seen:
        say('Already connected (not loaded, unplug and replug to load): %s' % ', '.join(sorted(seen)))
    say('Waiting for boards on serial ports. Plug them in one at a time; Ctrl-C to stop.\n')
    try:
        while True:
            current = set(serial_ports())
            for port in sorted(current - seen):
                time.sleep(2)                       # let CircuitPython start
                hostname = '%s-%02d' % (args.hostname_base, number) if args.hostname_base else None
                say('=' * 60)
                row = load_serial(port, args, hostname)
                if row:
                    if args.log:
                        log_row(args.log, row)
                    if hostname:
                        say('LABEL THIS BOARD:  %s' % hostname)
                    number += 1
                say('')
                say('Waiting for the next board...')
            seen = current
            time.sleep(1)
    except KeyboardInterrupt:
        say('\nStopped.')


# --- main ------------------------------------------------------------------

def main():
    ap = argparse.ArgumentParser(description='Put NTK firmware on a CircuitPython board (its drive, or --serial).')
    ap.add_argument('--source', default=DEFAULT_SOURCE,
                    help='the CircuitPython folder of an NTK release (default: %(default)s)')
    ap.add_argument('--volume', help='the board drive to load (default: find it)')
    ap.add_argument('--board', choices=['XIAO', 'Pico 2 W'], help='override the board folder')
    ap.add_argument('--ssid', help='WiFi network name for settings.toml')
    ap.add_argument('--password', help='WiFi password (better left out: you are asked, with hidden typing)')
    ap.add_argument('--settings', help='use this settings.toml for every board (only the hostname is changed); '
                    'replaces the one on the board, nothing is asked')
    ap.add_argument('--no-wifi', action='store_true', help='don\'t write or ask for WiFi details')
    ap.add_argument('--replace-wifi', action='store_true', help='replace WiFi details already in settings.toml')
    ap.add_argument('--hostname', help='the board\'s network name, e.g. ntk-01 (becomes ntk-01.local)')
    ap.add_argument('--hostname-base', help='with --watch: name boards BASE-01, BASE-02, ...')
    ap.add_argument('--start', type=int, default=1, help='with --hostname-base: first number (default 1)')
    ap.add_argument('--watch', action='store_true', help='load each board as it is plugged in, until Ctrl-C')
    ap.add_argument('--log', help='append a line per board to this CSV file')
    ap.add_argument('--no-eject', dest='eject', action='store_false', help='leave the drive mounted afterwards')
    ap.add_argument('--dry-run', action='store_true', help='show what would happen, write nothing')
    ap.add_argument('--force', action='store_true', help='(no longer needed: an unknown CircuitPython version only warns)')
    ap.add_argument('--circuitpython', action='store_true',
                    help='install CircuitPython (default %s) if the board has another version, then load it.'
                    ' The board\'s files are kept; a new C6 is erased first' % CP_VERSION)
    ap.add_argument('--erase', action='store_true',
                    help='with --serial --circuitpython: erase the whole C6 first (files, settings.toml) - a clean start')
    ap.add_argument('--cp-version', default=CP_VERSION, help='CircuitPython version to install (default %(default)s)')
    ap.add_argument('--install-tinyuf2', action='store_true',
                    help='once per XIAO ESP32-S3: write the TinyUF2 bootloader with esptool (erases the board)')
    ap.add_argument('--yes', action='store_true', help='don\'t ask before erasing a board')
    ap.add_argument('--serial', action='store_true',
                    help='load over the board\'s serial port (REPL) instead of its drive - for a XIAO ESP32-C6,'
                    ' which has no drive. With --circuitpython, installs CircuitPython on a C6 first')
    ap.add_argument('--port', help='with --serial: the serial port (default: find it)')
    args = ap.parse_args()

    if args.install_tinyuf2:
        install_tinyuf2(args)
        return

    if not os.path.isdir(args.source):
        sys.exit('No firmware folder at %s - run `npm run package` first, or pass --source <release>/CircuitPython' % args.source)
    if args.hostname and args.watch:
        sys.exit('--hostname names one board; with --watch use --hostname-base')

    if args.serial:
        if args.watch:
            watch_serial(args)
            return
        port = args.port
        if not port and args.circuitpython and not serial_ports():
            c6_boot_prompt(args)
        if not port:
            ports = serial_ports()
            if not ports:
                sys.exit('No board found on a serial port. Plug one in (and close Thonny or any serial console).'
                         + (' A new C6: hold the tiny B button while plugging it in.' if args.circuitpython else ''))
            if len(ports) > 1:
                sys.exit('More than one serial port: %s - choose one with --port' % ', '.join(ports))
            port = ports[0]
        row = load_serial(port, args, args.hostname)
        if row and args.log:
            log_row(args.log, row)
        sys.exit(0 if row or args.dry_run else 1)

    if not args.watch:
        if args.volume:
            boards = [args.volume]
        else:
            boards, bootloaders = find_boards()
            if not boards and bootloaders:
                if not args.circuitpython:
                    sys.exit('Found a board in bootloader mode (%s), not CircuitPython. Run with --circuitpython'
                             ' to install CircuitPython %s on it.' % (', '.join(bootloaders), args.cp_version))
                if len(bootloaders) > 1:
                    sys.exit('More than one BOOT drive: %s - plug in one board at a time' % ', '.join(bootloaders))
                if not install_circuitpython(bootloaders[0], args):
                    sys.exit(0 if args.dry_run else 1)
                say('Waiting for CIRCUITPY ...')
                board = wait_for_new_board([])
                if not board:
                    sys.exit('CIRCUITPY didn\'t appear within 90 s. Press reset, then run again without --circuitpython.')
                boards = [board]
            if not boards:
                c6_ports = espressif_serial_ports()
                if len(c6_ports) == 1:
                    say('No board drive, but %s is an Espressif board with no drive (a XIAO ESP32-C6, or a'
                        ' new XIAO ESP32-S3) - trying it over the serial port.' % c6_ports[0])
                    args.serial = True
                    row = load_serial(c6_ports[0], args, args.hostname)
                    if row and args.log:
                        log_row(args.log, row)
                    sys.exit(0 if row or args.dry_run else 1)
                if len(c6_ports) > 1:
                    sys.exit('No board drive, and more than one serial board: %s - plug in one at a time,'
                             ' or choose one with --serial --port' % ', '.join(c6_ports))
                if args.circuitpython:
                    say('No board found.')
                    say('')
                    say_c6_boot_instructions()
                    sys.exit('Then run this again.')
                sys.exit('No CircuitPython board found. Plug one in (a XIAO ESP32-C6 has no drive - use --serial).')
            if len(boards) > 1:
                sys.exit('More than one board: %s - choose one with --volume' % ', '.join(boards))
        if args.circuitpython:
            boards = [upgrade_drive_board(boards[0], args)]
        row = load(DriveBoard(boards[0]), args, args.hostname)
        if row and args.log:
            log_row(args.log, row)
        sys.exit(0 if row or args.dry_run else 1)

    # --watch: one board after another.
    number = args.start
    seen = set(find_boards()[0])
    seen_boot = set(find_boards()[1])
    if args.circuitpython:
        say('Boards in their BOOT drive get CircuitPython %s first.' % args.cp_version)
    if seen:
        say('Already mounted (not loaded, unplug and replug to load): %s' % ', '.join(sorted(seen)))
    say('Waiting for boards. Plug them in one at a time; Ctrl-C to stop.\n')
    try:
        while True:
            boards, bootloaders = find_boards()
            for root in sorted(set(bootloaders) - seen_boot):
                time.sleep(1.5)
                say('=' * 60)
                if args.circuitpython:
                    install_circuitpython(root, args)
                else:
                    say('Board in bootloader mode at %s - run with --circuitpython to install CircuitPython.' % root)
                say('')
            seen_boot = set(bootloaders)
            current = set(boards)
            for root in sorted(current - seen):
                time.sleep(1.5)                     # let the drive finish mounting
                hostname = '%s-%02d' % (args.hostname_base, number) if args.hostname_base else None
                say('=' * 60)
                row = load(DriveBoard(root), args, hostname)
                if row:
                    if args.log:
                        log_row(args.log, row)
                    if hostname:
                        say('LABEL THIS BOARD:  %s' % hostname)
                    number += 1
                say('')
                say('Waiting for the next board...')
            seen = current
            time.sleep(1)
    except KeyboardInterrupt:
        say('\nStopped.')


if __name__ == '__main__':
    main()
