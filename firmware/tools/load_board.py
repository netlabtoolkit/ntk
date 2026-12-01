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
     shadows the .mpy - it degraded WiFi before)
  6. create or update settings.toml: WiFi details and the board's own
     network name (NTK_MDNS_HOSTNAME), so several boards on one network
     don't all answer to ntk-device.local
  7. check every copied file's size, flush the drive, and eject it

Standard library only. macOS mainly (volumes under /Volumes); Windows
drive letters work too. The XIAO ESP32-C6 has no CIRCUITPY drive, so
this can't load it - use Thonny for a C6.

Usage examples (from the repo, after `npm run package`; or point
--source at the CircuitPython folder of a downloaded release):

  # one board, see what it would do
  python3 firmware/tools/load_board.py --dry-run

  # one board, with WiFi and a name
  python3 firmware/tools/load_board.py --ssid "Workshop" --password "secret" --hostname ntk-01

  # a stack of workshop boards: plug in one after another; each gets the
  # next name (ntk-01, ntk-02, ...) and a line in boards.csv
  python3 firmware/tools/load_board.py --watch --ssid "Workshop" --password "secret" \
      --hostname-base ntk --start 1 --log boards.csv
"""

import argparse
import csv
import datetime
import os
import re
import shutil
import string
import subprocess
import sys
import time

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DEFAULT_SOURCE = os.path.join(REPO, 'packaged', 'NTK-darwin-arm64', 'CircuitPython')

# Board ID (from boot_out.txt) -> folder in the CircuitPython bundle.
# Matched as substrings, lower case. CHECK against real boards: the exact
# strings come from CircuitPython's board definitions.
BOARD_FOLDERS = [
    ('xiao_esp32s3', 'XIAO'),
    ('xiao_esp32c6', 'XIAO'),       # no CIRCUITPY drive on a C6, but if one appears, it's this folder
    ('pico2_w', 'Pico 2 W'),
    ('pico_2_w', 'Pico 2 W'),
]
EXPECTED_CP_MAJOR = 10              # the .mpy files are compiled for CircuitPython 10.x
SKIP_FILES = {'readme.md', 'settings.toml'}   # never copied
SHADOW_CHECK_DIRS = ['', 'lib']     # where a stray .py could shadow a copied .mpy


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
    b = board_id.lower()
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


def plan_settings(board_root, src_folder, args, hostname):
    """Returns (new_text or None, description)."""
    path = os.path.join(board_root, 'settings.toml')
    exists = os.path.isfile(path)
    if exists:
        with open(path, encoding='utf-8', errors='replace') as f:
            text = f.read()
    else:
        example = os.path.join(src_folder, 'settings-example.toml')
        with open(example, encoding='utf-8') as f:
            text = f.read()
    original = text
    notes = []
    if args.ssid and (not exists or args.replace_wifi):
        text = toml_set(text, 'NTK_WIFI_SSID', args.ssid)
        text = toml_set(text, 'NTK_WIFI_PASSWORD', args.password or '')
        notes.append('WiFi set to "%s"' % args.ssid)
    elif args.ssid and exists:
        notes.append('kept the WiFi already in settings.toml (use --replace-wifi to change it)')
    if hostname:
        text = toml_set(text, 'NTK_MDNS_HOSTNAME', hostname)
        notes.append('network name %s.local' % hostname)
    if not exists and not args.ssid:
        return None, 'no settings.toml on the board and no --ssid given: the board will have no WiFi until one is added'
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
    settings_text, settings_note = plan_settings(board_root, src_folder, args, hostname)

    say('Copy:         %d files (settings.toml never overwritten)' % len(files))
    if shadows:
        say('Remove:       %s (would shadow the .mpy)' % ', '.join(shadows))
    say('Settings:     %s' % settings_note)
    if args.dry_run:
        say('(dry run - nothing written)')
        return None

    for rel in files:
        write_file(os.path.join(board_root, rel), os.path.join(src_folder, rel))
    for rel in shadows:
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
    ap.add_argument('--password', help='WiFi password for settings.toml')
    ap.add_argument('--replace-wifi', action='store_true', help='replace WiFi details already in settings.toml')
    ap.add_argument('--hostname', help='the board\'s network name, e.g. ntk-01 (becomes ntk-01.local)')
    ap.add_argument('--hostname-base', help='with --watch: name boards BASE-01, BASE-02, ...')
    ap.add_argument('--start', type=int, default=1, help='with --hostname-base: first number (default 1)')
    ap.add_argument('--watch', action='store_true', help='load each board as it is plugged in, until Ctrl-C')
    ap.add_argument('--log', help='append a line per board to this CSV file')
    ap.add_argument('--no-eject', dest='eject', action='store_false', help='leave the drive mounted afterwards')
    ap.add_argument('--dry-run', action='store_true', help='show what would happen, write nothing')
    ap.add_argument('--force', action='store_true', help='load even if the CircuitPython version looks wrong')
    args = ap.parse_args()

    if not os.path.isdir(args.source):
        sys.exit('No firmware folder at %s - run `npm run package` first, or pass --source <release>/CircuitPython' % args.source)
    if args.hostname and args.watch:
        sys.exit('--hostname names one board; with --watch use --hostname-base')

    if not args.watch:
        if args.volume:
            boards = [args.volume]
        else:
            boards, bootloaders = find_boards()
            if not boards:
                if bootloaders:
                    sys.exit('Found a board in bootloader mode (%s), not CircuitPython. Install CircuitPython first.' % ', '.join(bootloaders))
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
    if seen:
        say('Already mounted (not loaded, unplug and replug to load): %s' % ', '.join(sorted(seen)))
    say('Waiting for boards. Plug them in one at a time; Ctrl-C to stop.\n')
    try:
        while True:
            boards, _ = find_boards()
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
