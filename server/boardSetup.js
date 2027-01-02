'use strict';

// Device > Set Up Board... - the main-process half (plans/installer-and-
// firmware-update.md, section 3; built 2026-12-29 from the Windows spike in
// plans/alpha-6.md). This side does the file work on a board's drives:
// finds CIRCUITPY and BOOT drives, writes CircuitPython's .uf2 onto a
// BOOT drive, and copies NTK's firmware onto CIRCUITPY. The page side
// (app/scripts/utils/BoardSetup.js) shows the steps and restarts a board
// into its BOOT drive over Web Serial; select-serial-port here picks the
// port it asks for.
//
// The logic follows firmware/tools/reference/load_board.py (the old command-line
// loader): the same board matching, files, and never overwriting the
// board's settings.toml.

const fs = require('fs');
const path = require('path');
const fsp = fs.promises;
const dns = require('dns');
const net = require('net');
const { execFile, execFileSync } = require('child_process');

// The CircuitPython the bundled firmware is compiled for and tested on.
const CP_VERSION = '11.0.1';

// boot_out.txt's Board ID -> folder of the bundled firmware, and the
// name shown. Matched as substrings, lower case, with _ and - removed
// (load_board.py's BOARD_FOLDERS).
const BOARDS = [
	{ key: 'xiaoesp32s3', folder: 'XIAO', name: 'XIAO ESP32-S3', uf2: 'adafruit-circuitpython-seeed_xiao_esp32_s3_sense-en_US-' + CP_VERSION + '.uf2', bootHelp: 'double-press its R (reset) button' },
	{ key: 'pico2w', folder: 'Pico 2 W', name: 'Pico 2 W', uf2: 'adafruit-circuitpython-raspberry_pi_pico2_w-en_US-' + CP_VERSION + '.uf2', bootHelp: 'unplug it, then hold its BOOTSEL button while plugging it back in' },
];
// Boards with no BOOT drive, set up over USB serial by the page with
// esptool-js (they show up with Espressif's own vendor ID, 0x303A): a
// XIAO ESP32-C6 gets CircuitPython's .bin at 0x0; a XIAO ESP32-S3 with
// no CircuitPython (new, or erased) gets TinyUF2 once, then its BOOT
// drive takes the .uf2 like any other S3.
const SERIAL_IMAGES = {
	c6: 'adafruit-circuitpython-seeed_xiao_esp32c6-en_US-' + CP_VERSION + '.bin',
	tinyuf2: 'tinyuf2-seeed_xiao_esp32s3-0.35.0-combined.bin',
};
const ESPRESSIF_VID = 0x303A;

// Never copied from the bundle: readme.md is for people, and the board's
// own settings.toml holds its WiFi and name.
const SKIP_FILES = ['readme.md', 'settings.toml'];
// Old files a current board shouldn't have (load_board.py's LEGACY_FILES).
const LEGACY_FILES = ['settings.toml.example'];

// The bundled CircuitPython folder: server/dist/CircuitPython, made by
// npm run build (buildScripts/packageElectron.js --firmware-only) and
// packaged inside the app with the rest of dist.
function firmwareDir() {
	return path.join(__dirname, 'dist', 'CircuitPython');
}

function boardFor(id) {
	const t = String(id || '').toLowerCase().replace(/[_-]/g, '');
	return BOARDS.find((b) => t.indexOf(b.key) !== -1) || null;
}

// INFO_UF2.TXT on a BOOT drive (load_board.py's bootloader_folder).
function boardForBootloader(info) {
	const t = String(info || '').toUpperCase().replace(/[_-]/g, '');
	if (t.indexOf('XIAO') !== -1 && t.indexOf('S3') !== -1) return BOARDS[0];
	if (t.indexOf('RP2350') !== -1) return BOARDS[1];   // also a plain Pico 2: the only RP2350 NTK supports
	return null;
}

function readText(file) {
	try { return fs.readFileSync(file, 'utf8'); } catch (e) { return null; }
}

// "Firmware build: ..." in code.py (load_board.py's firmware_stamp).
function firmwareStamp(text) {
	const m = String(text || '').match(/Firmware build:"\s*,\s*"([^"]+)"/);
	return m ? m[1].trim() : null;
}

// On Windows, a drive letter that is really a network share - Parallels
// shows the Mac's CIRCUITPY to Windows as \\Mac\CIRCUITPY, which looks
// exactly like a board (Windows spike, 2026-12-29).
let networkDrives = null, networkDrivesAt = 0;
function isNetworkDrive(letter) {
	try {
		if (/^\\\\/.test(fs.realpathSync.native(letter + ':\\'))) return true;
	} catch (e) { /* not mounted */ }
	if (!networkDrives || Date.now() - networkDrivesAt > 10000) {
		networkDrives = {};
		networkDrivesAt = Date.now();
		try {
			const out = execFileSync('net', ['use'], { encoding: 'utf8', timeout: 3000, windowsHide: true });
			out.split(/\r?\n/).forEach((line) => {
				const m = line.match(/\s([A-Za-z]):\s+\\\\/);
				if (m) networkDrives[m[1].toUpperCase()] = true;
			});
		} catch (e) { /* no net command: realpath above is the check */ }
	}
	return !!networkDrives[letter.toUpperCase()];
}

function driveRoots() {
	if (process.platform === 'win32') {
		const out = [];
		for (const l of 'DEFGHIJKLMNOPQRSTUVWXYZ') {
			const root = l + ':\\';
			if ((fs.existsSync(root + 'boot_out.txt') || fs.existsSync(root + 'INFO_UF2.TXT')) && !isNetworkDrive(l)) out.push(root);
		}
		return out;
	}
	const base = process.platform === 'darwin' ? '/Volumes' : '/media/' + (process.env.USER || '');
	try {
		return fs.readdirSync(base).map((n) => path.join(base, n));
	} catch (e) { return []; }
}

// Espressif USB serial devices on a Mac (ioreg; the page finds them with
// Web Serial on Windows - asking Web Serial on a Mac can bring up a
// Bluetooth question, so not just to look).
function macEspressifDevices() {
	if (process.platform !== 'darwin') return [];
	let out;
	try {
		out = execFileSync('ioreg', ['-r', '-c', 'IOUSBHostDevice', '-l', '-w0'], { encoding: 'utf8', timeout: 5000 });
	} catch (e) { return []; }
	const found = [];
	for (const block of out.split(/\n(?=\+-o )/)) {
		if (parseInt((block.match(/"idVendor" = (\d+)/) || [])[1], 10) !== ESPRESSIF_VID) continue;
		const dev = (block.match(/"IOCalloutDevice" = "([^"]+)"/) || [])[1];
		found.push({ kind: 'SERIAL', root: dev || '', label: dev ? path.basename(dev) : 'USB serial' });
	}
	return found;
}

// Every board drive plugged in, with what's on it.
function scan() {
	const boards = [];
	for (const root of driveRoots()) {
		const bootOut = readText(path.join(root, 'boot_out.txt'));
		if (bootOut !== null) {
			const id = (bootOut.match(/Board ID:\s*(\S+)/) || [])[1] || '';
			const cp = (bootOut.match(/CircuitPython (\d+\.\d+\.\d+\S*)/) || [])[1] || '';
			const b = boardFor(id);
			boards.push({
				kind: 'CIRCUITPY', root: root, label: path.basename(root) || root,
				boardId: id, folder: b && b.folder, name: b ? b.name : (id || 'an unknown board'),
				circuitPython: cp, circuitPythonCurrent: cp === CP_VERSION,
				firmware: firmwareStamp(readText(path.join(root, 'code.py'))),
				// WiFi settings, not just the file: CircuitPython makes an
				// empty settings.toml on a new board.
				hasSettings: /^\s*NTK_WIFI_SSID\s*=\s*"(?!your-wifi-name")[^"]+"/m.test(readText(path.join(root, 'settings.toml')) || ''),
				bootHelp: b && b.bootHelp,
			});
			continue;
		}
		const info = readText(path.join(root, 'INFO_UF2.TXT'));
		if (info !== null) {
			const b = boardForBootloader(info);
			boards.push({ kind: 'BOOT', root: root, label: path.basename(root) || root,
				folder: b && b.folder, name: b ? b.name : 'an unknown board', bootloader: info.split(/\r?\n/)[0] });
		}
	}
	const dir = firmwareDir();
	const bundled = {};
	for (const b of BOARDS) {
		bundled[b.folder] = firmwareStamp(readText(path.join(dir, b.folder, 'code.py')));
	}
	return { boards: boards.concat(macEspressifDevices()), bundled: bundled, circuitPython: CP_VERSION,
		firmwareFound: fs.existsSync(dir), platform: process.platform };
}

// Async throughout: NTK's server runs in this process too, so a
// blocking copy would stall every board connection for its 20 s.
async function writeSynced(dst, data) {
	let fh;
	try {
		fh = await fsp.open(dst, 'w');
	} catch (e) {
		// Windows won't open a hidden file for writing (EPERM - a ._ file
		// the Mac left on a board, Windows spike): delete it, then write.
		// Not every time: a delete costs 2 s a file on a Mac (2026-12-29).
		if (e.code !== 'EPERM' && e.code !== 'EACCES') throw e;
		await fsp.unlink(dst);
		fh = await fsp.open(dst, 'w');
	}
	try {
		await fh.writeFile(data);
		await fh.sync();
	} finally { await fh.close(); }
}

// True when the board already has exactly this file: an update then
// writes only what changed (writing is about 1 s a file on a Mac, reading
// is quick).
async function sameFile(dst, data) {
	try {
		const st = await fsp.stat(dst);
		if (st.size !== data.length) return false;
		return Buffer.compare(await fsp.readFile(dst), data) === 0;
	} catch (e) { return false; }
}

// Copies CircuitPython's .uf2 onto a BOOT drive. The board restarts as
// soon as it has all of it, so the drive can vanish under the last
// write: that's the install working, not an error.
async function installCircuitPython(root, folder) {
	const b = BOARDS.find((x) => x.folder === folder);
	if (!b) throw new Error('No CircuitPython for this board');
	const src = path.join(firmwareDir(), 'images', b.uf2);
	if (!fs.existsSync(src)) throw new Error('CircuitPython ' + CP_VERSION + ' is missing from NTK (' + b.uf2 + ')');
	const data = await fsp.readFile(src);
	try {
		const fh = await fsp.open(path.join(root, b.uf2), 'w');
		try { await fh.writeFile(data); await fh.sync(); } finally { await fh.close().catch(() => {}); }
	} catch (e) {
		if (fs.existsSync(path.join(root, 'INFO_UF2.TXT'))) throw e;   // still there: a real failure
	}
	return { ok: true, bytes: data.length };
}

function walk(dir, base) {
	let out = [];
	for (const name of fs.readdirSync(dir)) {
		if (name.startsWith('.')) continue;
		const full = path.join(dir, name);
		if (fs.statSync(full).isDirectory()) out = out.concat(walk(full, base));
		else if (SKIP_FILES.indexOf(name.toLowerCase()) === -1 || path.dirname(full) !== base) out.push(path.relative(base, full));
	}
	return out;
}

// Set by Cancel in the page: the copy stops after the file it's on.
let copyCancelled = false;

// Copies the board's firmware folder onto its CIRCUITPY drive, code.py
// last (CircuitPython restarts the board each time a file changes, and
// code.py is what it runs), then removes .py files that would load
// instead of an .mpy and old files, and checks every file's size.
async function copyFirmware(root, folder, progress) {
	const src = path.join(firmwareDir(), folder);
	if (!fs.existsSync(path.join(src, 'code.py'))) throw new Error('NTK\'s firmware for this board is missing (' + src + ')');
	let files = walk(src, src).sort();
	files = files.filter((f) => f !== 'code.py').concat(['code.py']);
	let skipped = 0;
	copyCancelled = false;
	for (let i = 0; i < files.length; i++) {
		const dst = path.join(root, files[i]);
		const data = await fsp.readFile(path.join(src, files[i]));
		// code.py always: writing it is what restarts the board on the new files.
		if (files[i] !== 'code.py' && await sameFile(dst, data)) {
			skipped++;
		} else {
			// Not for the drive itself: Windows refuses mkdir 'E:\' with
			// EPERM instead of saying it exists (Windows test 2026-12-29).
			const dir = path.dirname(dst);
			if (path.resolve(dir) !== path.resolve(root)) await fsp.mkdir(dir, { recursive: true });
			await writeSynced(dst, data);
		}
		if (progress) progress(i + 1, files.length, files[i]);
		if (copyCancelled && i < files.length - 1) {
			throw Object.assign(new Error('cancelled'), { copied: i + 1 });
		}
	}
	const removed = [];
	for (const f of files) {
		if (!f.endsWith('.mpy')) continue;
		const py = path.join(root, f.slice(0, -4) + '.py');
		if (fs.existsSync(py)) { fs.unlinkSync(py); removed.push(f.slice(0, -4) + '.py'); }
	}
	for (const f of LEGACY_FILES) {
		if (fs.existsSync(path.join(root, f))) { fs.unlinkSync(path.join(root, f)); removed.push(f); }
	}
	const bad = files.filter((f) => fs.statSync(path.join(root, f)).size !== fs.statSync(path.join(src, f)).size);
	if (bad.length) throw new Error('These files didn\'t copy whole - the board may be full: ' + bad.join(', '));
	if (process.platform !== 'win32') {
		await new Promise((r) => execFile('sync', () => r()));
	}
	return { files: files.length, unchanged: skipped, removed: removed, firmware: firmwareStamp(readText(path.join(src, 'code.py'))) };
}

// The firmware files for the page to copy over serial: code.py last,
// settings.toml and readme.md left out (as copyFirmware).
async function firmwareFiles(folder) {
	const src = path.join(firmwareDir(), folder);
	let files = walk(src, src).sort();
	files = files.filter((f) => f !== 'code.py').concat(['code.py']);
	const out = [];
	for (const f of files) out.push({ path: f.split(path.sep).join('/'), data: new Uint8Array(await fsp.readFile(path.join(src, f))) });
	return { files: out, firmware: firmwareStamp(readText(path.join(src, 'code.py'))) };
}

// An image for esptool-js (SERIAL_IMAGES).
async function serialImage(which) {
	const name = SERIAL_IMAGES[which];
	if (!name) throw new Error('No such image');
	const file = path.join(firmwareDir(), 'images', name);
	if (!fs.existsSync(file)) throw new Error('Missing from NTK: ' + name);
	return new Uint8Array(await fsp.readFile(file));
}

// A board's settings.toml (WiFi and name), for the page's WiFi form.
// Returns null when there is none.
async function readSettings(root) {
	try { return await fsp.readFile(path.join(root, 'settings.toml'), 'utf8'); } catch (e) { return null; }
}
async function writeSettings(root, text) {
	await writeSynced(path.join(root, 'settings.toml'), Buffer.from(text, 'utf8'));
	return true;
}
// The bundle's settings-example.toml: the start of a new board's settings.
function exampleSettings() {
	return readText(path.join(firmwareDir(), 'XIAO', 'settings-example.toml')) || '';
}

// Waits for <hostname>.local to answer on NTK's board port (3030): the
// board has joined WiFi and its firmware is running. Resolves its address,
// or null after ms.
function findBoard(hostname, ms) {
	const end = Date.now() + ms;
	const tryOnce = () => new Promise((resolve) => {
		dns.lookup(hostname + '.local', { family: 4 }, (err, address) => {
			if (err || !address) return resolve(null);
			const sock = net.connect({ host: address, port: 3030, timeout: 2000 });
			const done = (ok) => { sock.destroy(); resolve(ok ? address : null); };
			sock.once('connect', () => done(true));
			sock.once('timeout', () => done(false));
			sock.once('error', () => done(false));
		});
	});
	return (async function loop() {
		for (;;) {
			const address = await tryOnce();
			if (address || Date.now() > end) return address;
			await new Promise((r) => setTimeout(r, 2000));
		}
	})();
}

// Whether any device on the network already answers to hostname.local
// (not only an NTK board): its address, or null. mDNS lookups of a name
// nobody has can take a few seconds, so it gives up after ms.
function nameInUse(hostname, ms) {
	return Promise.race([
		new Promise((resolve) => {
			dns.lookup(hostname + '.local', { family: 4 }, (err, address) => resolve(err || !address ? null : address));
		}),
		new Promise((resolve) => setTimeout(() => resolve(null), ms || 4000)),
	]);
}

// USB vendor IDs of a board running CircuitPython: Seeed (XIAO S3),
// Adafruit (Pico 2 W), Raspberry Pi.
const CIRCUITPY_VIDS = [0x2886, 0x239A, 0x2E8A];

// The serial devices of boards running CircuitPython, on a Mac: from
// ioreg, each USB device's vendor ID and its /dev/cu.* callout device.
function macBoardSerialDevices() {
	let out;
	try {
		out = execFileSync('ioreg', ['-r', '-c', 'IOUSBHostDevice', '-l', '-w0'], { encoding: 'utf8', timeout: 5000 });
	} catch (e) { return []; }
	const devices = [];
	for (const block of out.split(/\n(?=\+-o )/)) {
		const vid = parseInt((block.match(/"idVendor" = (\d+)/) || [])[1], 10);
		if (CIRCUITPY_VIDS.indexOf(vid) === -1) continue;
		const re = /"IOCalloutDevice" = "([^"]+)"/g;
		let m;
		while ((m = re.exec(block))) if (devices.indexOf(m[1]) === -1) devices.push(m[1]);
	}
	return devices;
}

// Restarts a board running CircuitPython into its BOOT drive: Ctrl-C to
// stop code.py, then on_next_reset(UF2) and a reset (load_board.py does
// the same). On a Mac this writes straight to the board's /dev/cu.*
// device: the page's Web Serial would do it too, but Chromium also
// looks at Bluetooth serial ports, which makes macOS ask for Bluetooth
// access (2026-12-29). Windows asks nothing, so there the page uses Web
// Serial: returns {handled: false}.
async function resetToBoot() {
	if (process.platform === 'win32') return { handled: false };
	const devices = process.platform === 'darwin' ? macBoardSerialDevices() : [];
	const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
	let sent = 0;
	for (const dev of devices) {
		let fh;
		try {
			fh = await fsp.open(dev, fs.constants.O_RDWR | fs.constants.O_NOCTTY | fs.constants.O_NONBLOCK);
			for (const [text, wait] of [['\x03', 100], ['\x03', 300], ['\r', 300],
				['import microcontroller; microcontroller.on_next_reset(microcontroller.RunMode.UF2); microcontroller.reset()\r', 500]]) {
				await fh.write(text);
				await sleep(wait);
			}
			sent++;
		} catch (e) { /* gone mid-reset, or busy (Thonny): the page asks for the button */ }
		if (fh) await fh.close().catch(() => {});
	}
	return { handled: true, devices: devices.length, sent: sent };
}

// Wires Set Up Board into the main window: IPC for the page, and Web
// Serial's port choice (Electron asks the app which port to give
// navigator.serial.requestPort(); there is no picker of its own).
function attach(ipcMain, win) {
	let want = null;   // vendor IDs the page asked for, until its next requestPort
	const ses = win.webContents.session;
	ses.on('select-serial-port', (event, portList, webContents, callback) => {
		event.preventDefault();
		const vids = want || [];
		want = null;
		const port = portList.find((p) => vids.indexOf(parseInt(p.vendorId, 10)) !== -1);
		callback(port ? port.portId : '');
	});
	// A new main window (the Mac reopening one) attaches again.
	['board-setup-scan', 'board-setup-settings-read', 'board-setup-settings-write', 'board-setup-example', 'board-setup-find', 'board-setup-files', 'board-setup-image', 'board-setup-cancel', 'board-setup-reset', 'board-setup-want-port', 'board-setup-install', 'board-setup-copy'].forEach((n) => ipcMain.removeHandler(n));
	ipcMain.handle('board-setup-scan', () => scan());
	ipcMain.handle('board-setup-settings-read', (e, root) => readSettings(root));
	ipcMain.handle('board-setup-settings-write', (e, root, text) => writeSettings(root, text));
	ipcMain.handle('board-setup-example', () => exampleSettings());
	ipcMain.handle('board-setup-find', (e, hostname, ms) => findBoard(hostname, ms));
	ipcMain.handle('board-setup-name-in-use', (e, hostname, ms) => nameInUse(String(hostname), ms));
	ipcMain.handle('board-setup-files', (e, folder) => firmwareFiles(folder));
	ipcMain.handle('board-setup-image', (e, which) => serialImage(which));
	ipcMain.handle('board-setup-cancel', () => { copyCancelled = true; return true; });
	ipcMain.handle('board-setup-reset', () => resetToBoot());
	ipcMain.handle('board-setup-want-port', (e, kind) => { want = kind === 'circuitpython' ? CIRCUITPY_VIDS : kind === 'espressif' ? [ESPRESSIF_VID] : []; return true; });
	ipcMain.handle('board-setup-install', (e, root, folder) => installCircuitPython(root, folder));
	ipcMain.handle('board-setup-copy', (e, root, folder) => copyFirmware(root, folder, (n, total, file) => {
		if (!e.sender.isDestroyed()) e.sender.send('board-setup-progress', { n: n, total: total, file: file });
	}));
}

module.exports = { attach, scan, copyFirmware, installCircuitPython, CP_VERSION };
