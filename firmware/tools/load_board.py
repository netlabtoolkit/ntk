#!/usr/bin/env python3
"""
load_board.py - put NTK's firmware on a CircuitPython board (a CIRCUITPY drive).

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
     don't all answer to ntk-device.local
  7. check every copied file's size, flush the drive, and eject it

With --circuitpython it also installs CircuitPython itself on a board in
its UF2 bootloader (a BOOT drive: double-tap reset on a XIAO ESP32-S3,
hold BOOTSEL while plugging in a Pico 2 W), then loads the NTK firmware
when the board restarts as CIRCUITPY. A XIAO that has never had the
TinyUF2 bootloader needs it once: --install-tinyuf2 (uses esptool, erases
the board).

Standard library only (esptool for --install-tinyuf2). macOS mainly (volumes under /Volumes); Windows
drive letters work too. The XIAO ESP32-C6 has no CIRCUITPY drive, so
this can't load it - use Thonny for a C6.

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
"""

import argparse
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

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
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
# .mpy files are compiled with (~/bin/mpy-cross, 10.3.1).
CP_VERSION = '10.3.1'
CP_BUILDS = {'XIAO': 'seeed_xiao_esp32_s3_sense', 'Pico 2 W': 'raspberry_pi_pico2_w'}
CP_URL = 'https://downloads.circuitpython.org/bin/{b}/en_US/adafruit-circuitpython-{b}-en_US-{v}.uf2'
TINYUF2_URL = ('https://adafruit-circuit-python.s3.amazonaws.com/bootloaders/esp32/'
               'seeed_xiao_esp32s3/tinyuf2-seeed_xiao_esp32s3-0.35.0-combined.bin')
CACHE_DIR = os.path.join(os.path.expanduser('~'), 'Library', 'Caches', 'ntk-load-board') \
    if sys.platform == 'darwin' else os.path.join(os.path.expanduser('~'), '.cache', 'ntk-load-board')
EXPECTED_CP_MAJOR = 10              # the .mpy files are compiled for CircuitPython 10.x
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


def read_boot_out(root):
    with open(os.path.join(root, 'boot_out.txt'), encoding='utf-8', errors='replace') as f:
        text = f.read()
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


def firmware_stamp(code_py):
    try:
        with open(code_py, encoding='utf-8', errors='replace') as f:
            for line in f:
                m = re.search(r'Firmware build:"\s*,\s*"([^"]+)"', line)
                if m:
                    return m.group(1).strip()
    except OSError:
        pass
    return None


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


def plan_settings(board_root, src_folder, args, hostname):
    """Returns (new_text or None, description)."""
    path = os.path.join(board_root, 'settings.toml')
    exists = os.path.isfile(path)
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
        with open(path, encoding='utf-8', errors='replace') as f:
            m = re.search(r'^\s*NTK_WIFI_SSID\s*=\s*"([^"]*)"', f.read(), re.M)
            has_wifi = bool(m and m.group(1).strip() and m.group(1) != 'your-wifi-name')
    needs_wifi = (not has_wifi or args.replace_wifi) and not args.no_wifi
    if needs_wifi and (args.ssid is None or args.password is None):
        if args.dry_run:
            pass        # a dry run doesn't ask; it says below what would happen
        else:
            ask_wifi(args)
    if exists:
        with open(path, encoding='utf-8', errors='replace') as f:
            text = f.read()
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


def load(board_root, args, hostname=None):
    """Load one board. Returns a dict for the log, or None if skipped."""
    board_id, cp_version, cp_major, first_line = read_boot_out(board_root)
    folder = args.board or folder_for(board_id)
    say('Board:        %s' % board_root)
    say('              %s' % first_line)
    say('Board ID:     %s' % (board_id or '(none in boot_out.txt)'))
    if not folder:
        say('!! Unknown board - not loading. Use --board XIAO or --board "Pico 2 W" if you are sure.')
        return None
    src_folder = os.path.join(args.source, folder)
    if not os.path.isdir(src_folder):
        say('!! No "%s" folder in %s' % (folder, args.source))
        return None
    if cp_major is not None and cp_major != EXPECTED_CP_MAJOR:
        say('!! CircuitPython %s on the board, but the .mpy files are for %d.x - update CircuitPython first,'
            ' or the board will report "Incompatible .mpy file".' % (cp_version, EXPECTED_CP_MAJOR))
        say('   To update: run with --circuitpython and double-tap reset (XIAO) or hold BOOTSEL while'
            ' plugging in (Pico 2 W) to bring up its BOOT drive.')
        if not args.force:
            return None
    old = firmware_stamp(os.path.join(board_root, 'code.py'))
    new = firmware_stamp(os.path.join(src_folder, 'code.py'))
    say('Firmware:     on board %s -> installing %s  (%s folder)' % (old or 'none / unknown', new or '?', folder))

    files = files_to_copy(src_folder)
    shadows = []
    for rel in files:
        if rel.endswith('.mpy'):
            py = os.path.join(board_root, rel[:-4] + '.py')
            if os.path.isfile(py):
                shadows.append(os.path.relpath(py, board_root))
    legacy = [name for name in LEGACY_FILES if os.path.isfile(os.path.join(board_root, name))]
    settings_text, settings_note = plan_settings(board_root, src_folder, args, hostname)

    say('Copy:         %d files%s' % (len(files), '' if args.settings else ' (settings.toml never overwritten)'))
    if shadows:
        say('Remove:       %s (would shadow the .mpy)' % ', '.join(shadows))
    for name in legacy:
        say('Remove:       %s (old file, %s)' % (name, LEGACY_FILES[name]))
    say('Settings:     %s' % settings_note)
    if args.dry_run:
        say('(dry run - nothing written)')
        return None

    for rel in files:
        write_file(os.path.join(board_root, rel), os.path.join(src_folder, rel))
    for rel in shadows + legacy:
        os.remove(os.path.join(board_root, rel))
    if settings_text is not None:
        write_file(os.path.join(board_root, 'settings.toml'), settings_text, is_text=True)

    # Verify sizes.
    bad = [rel for rel in files
           if os.path.getsize(os.path.join(board_root, rel)) != os.path.getsize(os.path.join(src_folder, rel))]
    if sys.platform != 'win32':
        subprocess.run(['sync'])
    if bad:
        say('!! Size mismatch after copying: %s - the drive may be full or failing. Copy again.' % ', '.join(bad))
        return None
    say('Verified:     all %d files match in size' % len(files))

    if args.eject and sys.platform == 'darwin':
        r = subprocess.run(['diskutil', 'eject', board_root], capture_output=True, text=True)
        say('Ejected:      ' + ('yes - unplug the board' if r.returncode == 0 else 'no (%s)' % r.stderr.strip()))
    say('Done. Press reset (or unplug and replug); the board prints "Firmware build: %s" when it starts.' % new)
    return {'time': datetime.datetime.now().isoformat(timespec='seconds'), 'hostname': hostname or '',
            'board_id': board_id, 'circuitpython': cp_version, 'firmware': new or '', 'volume': board_root}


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


def install_tinyuf2(args):
    """Write the TinyUF2 bootloader to a XIAO ESP32-S3 with esptool. Erases the board."""
    esptool = shutil.which('esptool') or shutil.which('esptool.py')
    cmd = [esptool] if esptool else [sys.executable, '-m', 'esptool']
    if not esptool:
        try:
            subprocess.run(cmd + ['version'], capture_output=True, check=True)
        except Exception:
            sys.exit('esptool not found. Install it with:  pip3 install esptool')
    say('This installs the TinyUF2 bootloader on a XIAO ESP32-S3, so it can take CircuitPython as a .uf2.')
    say('It ERASES EVERYTHING on the board. Only one board plugged in.')
    say('Put the board in ROM bootloader mode: hold BOOT, press and release RESET, release BOOT.')
    if not args.yes:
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


# --- main ------------------------------------------------------------------

def main():
    ap = argparse.ArgumentParser(description='Put NTK firmware on a CircuitPython board (CIRCUITPY drive).')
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
    ap.add_argument('--force', action='store_true', help='load even if the CircuitPython version looks wrong')
    ap.add_argument('--circuitpython', action='store_true',
                    help='install CircuitPython %s on a board that appears as a BOOT drive, then load it' % CP_VERSION)
    ap.add_argument('--cp-version', default=CP_VERSION, help='CircuitPython version to install (default %(default)s)')
    ap.add_argument('--install-tinyuf2', action='store_true',
                    help='once per XIAO ESP32-S3: write the TinyUF2 bootloader with esptool (erases the board)')
    ap.add_argument('--yes', action='store_true', help='don\'t ask before --install-tinyuf2')
    args = ap.parse_args()

    if args.install_tinyuf2:
        install_tinyuf2(args)
        return

    if not os.path.isdir(args.source):
        sys.exit('No firmware folder at %s - run `npm run package` first, or pass --source <release>/CircuitPython' % args.source)
    if args.hostname and args.watch:
        sys.exit('--hostname names one board; with --watch use --hostname-base')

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
                sys.exit('No CircuitPython board found. Plug one in (a XIAO ESP32-C6 has no drive - use Thonny).')
            if len(boards) > 1:
                sys.exit('More than one board: %s - choose one with --volume' % ', '.join(boards))
        row = load(boards[0], args, args.hostname)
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
                row = load(root, args, hostname)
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
