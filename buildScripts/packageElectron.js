#!/usr/bin/env node
'use strict';

// Packages the Electron app and, on macOS, signs + notarizes it with
// Apple Developer ID so the built .app runs without a Gatekeeper warning.
//
// One-time setup on a machine that will run this script:
//  1. Install the "Developer ID Application" certificate (and its private
//     key) for the team below into the login keychain.
//  2. Generate an app-specific password at https://appleid.apple.com
//     ("Sign-In and Security" > "App-Specific Passwords"), then store
//     notarization credentials once (never committed to the repo):
//       xcrun notarytool store-credentials NTK-notarize \
//         --apple-id "<your Apple ID email>" \
//         --team-id 2E2K9GSX37 \
//         --password "<the app-specific password>"
//
// Signing is skipped automatically if the identity below isn't found in
// the keychain (e.g. a machine that only needs an unsigned dev build), or
// forced off with --no-sign. Notarization is skipped with --no-notarize,
// or automatically if the keychain profile above hasn't been set up.

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { packager } = require('@electron/packager');
const pkg = require('../package.json');

const TEAM_ID = '2E2K9GSX37'; // used only in the setup message below
const SIGN_IDENTITY = 'Developer ID Application: Commotion New Media, Inc (2E2K9GSX37)';
const NOTARIZE_KEYCHAIN_PROFILE = 'NTK-notarize';
const ENTITLEMENTS = path.join(__dirname, 'entitlements.mac.plist');

// Bundled into every release zip alongside NTK.app, so someone who only
// downloaded the app still has everything needed to set up a board: the
// zip's CircuitPython/ folder holds one subfolder per supported board
// (BOARD_FIRMWARE below). See firmware/xiao-esp32-circuitpython-firmata/
// README.md for the full dev-facing version of the XIAO readme.
const FIRMWARE_SRC_DIR = path.join(__dirname, '..', 'firmware', 'xiao-esp32-circuitpython-firmata');
const PICO2W_FIRMWARE_SRC_DIR = path.join(__dirname, '..', 'firmware', 'pico2w-circuitpython-firmata');
// firmware/common/ holds everything verbatim-identical across every
// firmware tree (confirmed via diff 2026-10-02, when it was split out of
// what had been two hand-synced copies) - only the genuinely board-
// specific files (code.py, ntk_firmata_main.py, pins.py, oled_display.py)
// still live under FIRMWARE_SRC_DIR above.
const COMMON_FIRMWARE_SRC_DIR = path.join(__dirname, '..', 'firmware', 'common');
// standalone_interpreter, withrottle and scene_script are shipped
// compiled like everything else (see NEVER_COMPILED below); before
// 2026-12-28 they were the only ones, from .mpy files kept in the repo.
// pins.py auto-detects which XIAO board this actually is at boot and
// imports whichever of pins_s3.py/pins_c6.py matches (see pins.py's
// own docstring) - all three are bundled unchanged; nothing here picks
// one on the dev machine's behalf.
const FIRMWARE_FILES = ['code.py', 'ntk_firmata_main.py', 'oled_display.py', 'pins.py', 'pins_s3.py', 'pins_c6.py'];
const PICO2W_FIRMWARE_FILES = ['code.py', 'ntk_firmata_main.py', 'oled_display.py', 'pins.py'];
// Compiled from firmware/common/ and the same for every board, so every
// board's bundle takes them from the XIAO folder - one source, so the
// boards can't drift apart (the Pico's copy had fallen two changes
// behind by 2026-11-29).
const COMMON_FIRMWARE_FILES = ['boot.py', 'board_clock.py', 'firmata_server.py', 'neopixel_output.py', 'settings-example.toml',
	'standalone_interpreter.py', 'withrottle.py', 'scene_script.py'];
// Every firmware .py is shipped compiled to .mpy (Phil, 2026-12-28),
// except these: code.py and boot.py are what CircuitPython runs by name,
// and each board's KEEP_AS_SOURCE below. Compiling a .py on the board
// takes far more memory than the module keeps - firmata_server.py keeps
// 22 KB but took 98 KB - and on a XIAO ESP32-C6 (no PSRAM) that memory
// is taken from WiFi for good: it left WiFi 9-11 KB at boot and dropped
// NTK's connections. Shipped as .mpy, WiFi had 133 KB (plans/alpha-6.md).
const NEVER_COMPILED = ['code.py', 'boot.py'];
// mpy-cross from the CircuitPython the firmware is shipped for: an .mpy
// only loads on a CircuitPython that reads its format. Set NTK_MPY_CROSS
// to use another copy.
const MPY_CROSS = process.env.NTK_MPY_CROSS || path.join(require('os').homedir(), 'bin', 'mpy-cross-11');
const MPY_CROSS_CP_MAJOR = 11;
// Run-once utility scripts from firmware/test that a user of the
// download needs, not just a developer with the repo - copied in beside
// the firmware files. They are NOT part of the firmware: nothing imports
// them and they only do anything when run by hand from the REPL/Thonny
// (see the readme's "Clock" entry). test_rtc.py is the only way to set
// the expansion board's clock chip, which GroveIn's Clock sensor reads.
const FIRMWARE_UTILITY_SRC_DIR = path.join(__dirname, '..', 'firmware', 'test');
const FIRMWARE_UTILITY_FILES = ['test_rtc.py'];
// The XIAO readme is its README.md in the repo (issue #133: the bundled
// copy and the repo's had drifted apart) - one source for GitHub and the
// download. Developer notes live beside it in DEVELOPMENT.md, not bundled.
const CIRCUITPYTHON_README = fs.readFileSync(path.join(FIRMWARE_SRC_DIR, 'README.md'), 'utf8');

// The Pico 2 W's readme is its README.md in the repo - one source for
// GitHub and the download.
const PICO2W_README = fs.readFileSync(path.join(PICO2W_FIRMWARE_SRC_DIR, 'README.md'), 'utf8');

// One subfolder of the zip's CircuitPython/ folder per supported board.
// keepAsSource: files left as .py on top of NEVER_COMPILED - the Pico's
// pins.py, which its readme says to edit to match your hardware (the
// Pico has the memory to compile it). Utilities are run by hand, so
// they stay .py too.
const BOARD_FIRMWARE = [
	{ folder: 'XIAO', srcDir: FIRMWARE_SRC_DIR, files: FIRMWARE_FILES, utilities: FIRMWARE_UTILITY_FILES, readme: CIRCUITPYTHON_README, keepAsSource: [] },
	{ folder: 'Pico 2 W', srcDir: PICO2W_FIRMWARE_SRC_DIR, files: PICO2W_FIRMWARE_FILES, utilities: [], readme: PICO2W_README, keepAsSource: ['pins.py'] },
];
const FIRMWARE_INDEX_README = `# NTK board firmware

One folder per board - open the one for yours and follow its readme.md.

- **XIAO** - Seeed XIAO ESP32-S3 and ESP32-C6
- **Pico 2 W** - Raspberry Pi Pico 2 W

**load_board.py** puts the firmware on a board for you - a XIAO ESP32-S3
or Pico 2 W through its \`CIRCUITPY\` drive, a XIAO ESP32-C6 over its
serial port (found by itself - the same command for every board). It can
install or change CircuitPython too (keeping the board's files), asks for
your WiFi, and can load a stack of boards for a class one after another.
Start with \`python3 load_board.py --circuitpython\` in Terminal from
this folder; each board's readme has the details, and
\`python3 load_board.py --help\` lists everything.

**Updating a board:** always install the whole firmware - run
load_board.py again, or copy the board's whole folder with code.py last.
Never copy single files: the board reports its version from code.py, and
a missing file stops it. Your WiFi settings are kept.
`;

// Release zips carry the version and platform in their name
// (NTK-2026.21.0-mac-arm64.zip, NTK-2026.21.0-win-x64.zip), and unzip to
// a folder named for the version (NTK-2026.21.0/), so a Downloads folder
// or an unzipped copy shows which NTK it is. Replaced 2026-12-14 a fixed
// zip name plus an empty "NTK-<version>" marker file inside it. NTK's
// update check and the website find the zips by platform, not by name.
const PLATFORM_LABEL = { darwin: 'mac', win32: 'win', linux: 'linux' };
function releaseName(platform, arch) {
	return `NTK-${pkg.version}-${PLATFORM_LABEL[platform] || platform}-${arch}`;
}

// A release must never carry a patch: `npm run build` copies the empty
// patch over server/currentPatch.ntk, and ./server is what's packaged.
// Stop if that ever stops being true (a build step changed, or packaging
// was run without the build).
function checkNoPatchBundled() {
	const current = path.join(__dirname, '..', 'server', 'currentPatch.ntk');
	const empty = path.join(__dirname, '..', 'server', 'emptyPatch.ntk');
	if (fs.existsSync(current) && !fs.readFileSync(current).equals(fs.readFileSync(empty))) {
		throw new Error('server/currentPatch.ntk is not the empty patch - it would ship in the release. ' +
			'Run `npm run build` first (it resets it), after saving a copy of any patch you want to keep.');
	}
}

// NTK.app's creation date: Electron's prebuilt app has every file dated
// 1 January 1980 (for reproducible builds) and the packager keeps it.
// Set it to now; the creation date isn't part of the signature.
function setCreationDateNow(appPath) {
	if (!fs.existsSync('/usr/bin/SetFile')) return;
	const d = new Date();
	const two = (n) => String(n).padStart(2, '0');
	const stamp = `${two(d.getMonth() + 1)}/${two(d.getDate())}/${d.getFullYear()} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
	try { execFileSync('/usr/bin/SetFile', ['-d', stamp, appPath]); } catch (e) { /* cosmetic only */ }
}

// The Mac disk image: the standard drag-to-install window - NTK.app on
// the left, an arrow to the Applications alias on the right, and the
// CircuitPython folder below them.
// Signed and notarized like the app (a DMG needs only the Developer ID
// Application certificate; a .pkg would need a separate Installer one).
// Built from the same staged folder as the zip, so both hold the same.
function makeDmg(stageDir, dmgPath, { sign, notarize }) {
	// dmgbuild writes the window layout (icon positions, background
	// arrow) into the image's .DS_Store itself, without scripting Finder.
	// Settings and background: buildScripts/dmg/. It lives in its own
	// Python venv, made here the first time.
	const dmgDir = path.join(__dirname, 'dmg');
	const venv = path.join(__dirname, '.venv-dmg');
	const dmgbuild = path.join(venv, 'bin', 'dmgbuild');
	if (!fs.existsSync(dmgbuild)) {
		console.log('Installing dmgbuild into buildScripts/.venv-dmg...');
		execFileSync('python3', ['-m', 'venv', venv], { stdio: 'inherit' });
		execFileSync(path.join(venv, 'bin', 'pip'), ['install', '-q', 'dmgbuild'], { stdio: 'inherit' });
	}
	fs.rmSync(dmgPath, { force: true });
	execFileSync(dmgbuild, ['-s', path.join(dmgDir, 'dmgSettings.py'),
		'-D', `app=${path.join(stageDir, 'NTK.app')}`,
		'-D', `firmware=${path.join(stageDir, 'CircuitPython')}`,
		'-D', `background=${path.join(dmgDir, 'background.png')}`,
		`NTK ${pkg.version}`, dmgPath], { stdio: 'inherit' });
	if (sign) {
		execFileSync('codesign', ['--sign', SIGN_IDENTITY, '--timestamp', dmgPath], { stdio: 'inherit' });
	}
	if (notarize) {
		console.log('Notarizing the disk image (a few minutes)...');
		execFileSync('xcrun', ['notarytool', 'submit', dmgPath, '--keychain-profile', NOTARIZE_KEYCHAIN_PROFILE, '--wait'], { stdio: 'inherit' });
		execFileSync('xcrun', ['stapler', 'staple', dmgPath], { stdio: 'inherit' });
	}
	console.log('Disk image:', dmgPath);
}

function bundleCircuitPythonFirmware(destDir) {
	fs.mkdirSync(destDir, { recursive: true });
	for (const board of BOARD_FIRMWARE) {
		bundleBoardFirmware(board, path.join(destDir, board.folder));
	}
	fs.writeFileSync(path.join(destDir, 'readme.md'), FIRMWARE_INDEX_README);
	// The board loader (see the XIAO readme's Install section). Run from
	// here, it finds the board folders next to itself.
	fs.copyFileSync(path.join(__dirname, '..', 'firmware', 'tools', 'load_board.py'), path.join(destDir, 'load_board.py'));
	bundleCircuitPythonImages(path.join(destDir, 'images'));
}

// CircuitPython itself, for Device > Set Up Board (server/boardSetup.js):
// the .uf2 for each board with a BOOT drive. Bundled, not downloaded by
// NTK, so a classroom without internet can still set up boards. Taken
// from load_board.py's download cache, or downloaded once into it.
const CP_VERSION = '11.0.1';
// The XIAO ESP32-C6 has no BOOT drive: its CircuitPython is a .bin that
// Set Up Board writes with esptool-js, as is TinyUF2 for a XIAO S3 that
// has never had CircuitPython.
const CP_IMAGES = [
	...['seeed_xiao_esp32_s3_sense', 'raspberry_pi_pico2_w'].map((b) => ({
		file: `adafruit-circuitpython-${b}-en_US-${CP_VERSION}.uf2`,
		url: `https://downloads.circuitpython.org/bin/${b}/en_US/adafruit-circuitpython-${b}-en_US-${CP_VERSION}.uf2`,
	})),
	{ file: `adafruit-circuitpython-seeed_xiao_esp32c6-en_US-${CP_VERSION}.bin`,
		url: `https://downloads.circuitpython.org/bin/seeed_xiao_esp32c6/en_US/adafruit-circuitpython-seeed_xiao_esp32c6-en_US-${CP_VERSION}.bin` },
	{ file: 'tinyuf2-seeed_xiao_esp32s3-0.35.0-combined.bin',
		url: 'https://adafruit-circuit-python.s3.amazonaws.com/bootloaders/esp32/seeed_xiao_esp32s3/tinyuf2-seeed_xiao_esp32s3-0.35.0-combined.bin' },
];
const CP_IMAGE_CACHE = path.join(require('os').homedir(), 'Library', 'Caches', 'ntk-load-board');
function bundleCircuitPythonImages(destDir) {
	fs.mkdirSync(destDir, { recursive: true });
	for (const image of CP_IMAGES) {
		const cached = path.join(CP_IMAGE_CACHE, image.file);
		if (!fs.existsSync(cached)) {
			fs.mkdirSync(CP_IMAGE_CACHE, { recursive: true });
			console.log('Downloading', image.url);
			execFileSync('curl', ['-fsSL', '-o', cached + '.part', image.url], { stdio: 'inherit' });
			fs.renameSync(cached + '.part', cached);
		}
		fs.copyFileSync(cached, path.join(destDir, image.file));
	}
}

function bundleBoardFirmware(board, destDir) {
	fs.mkdirSync(destDir, { recursive: true });
	for (const file of COMMON_FIRMWARE_FILES) {
		fs.copyFileSync(path.join(COMMON_FIRMWARE_SRC_DIR, file), path.join(destDir, file));
	}
	for (const file of board.files) {
		fs.copyFileSync(path.join(board.srcDir, file), path.join(destDir, file));
	}
	for (const file of board.utilities) {
		fs.copyFileSync(path.join(FIRMWARE_UTILITY_SRC_DIR, file), path.join(destDir, file));
	}
	// code.py's own "Firmware build" stamp (a comment at the top of the
	// file, plus a matching print()) is hand-maintained during manual/dev
	// deploys (see its own comment there) - stamp both with the actual
	// package version here instead, so a packaged release prints
	// something meaningful rather than whatever dev timestamp happened
	// to be last committed. Replaces a separate ntk_version.py file that
	// used to be written here (dropped 2026-10-02 as redundant once this
	// same stamp started covering the packaged-release case too).
	const codePyPath = path.join(destDir, 'code.py');
	const buildStamp = `${pkg.version} (packaged ${new Date().toISOString().slice(0, 10)})`;
	let codePy = fs.readFileSync(codePyPath, 'utf8');
	codePy = codePy.replace(/(# Firmware build: ).+?( - update this)/, `$1${buildStamp}$2`);
	codePy = codePy.replace(/print\("Firmware build:", ".+?"\)/, `print("Firmware build:", ${JSON.stringify(buildStamp)})`);
	codePy = codePy.replace(/oled_display\.set_version\(".+?"\)/, `oled_display.set_version(${JSON.stringify(buildStamp)})`);
	codePy = codePy.replace(/firmata_server\.FIRMWARE_BUILD = ".+?"/, `firmata_server.FIRMWARE_BUILD = ${JSON.stringify(buildStamp)}`);
	fs.writeFileSync(codePyPath, codePy);
	compileFirmware(destDir, NEVER_COMPILED.concat(board.keepAsSource, board.utilities));
	// Third-party CircuitPython driver .mpy files (adafruit_dht,
	// adafruit_lis3dh, and their own dependencies) - a real directory
	// tree, not flat files, so copied wholesale rather than listed
	// individually like FIRMWARE_FILES/COMMON_FIRMWARE_FILES above.
	// firmware/common/lib holds everything shared across every firmware
	// tree; a board can also have its own lib/ on top for a driver only
	// it needs (e.g. the Pico's adafruit_httpserver) - copy common's first,
	// then layer the board's own over it if one exists.
	const commonLibDir = path.join(COMMON_FIRMWARE_SRC_DIR, 'lib');
	if (fs.existsSync(commonLibDir)) {
		fs.cpSync(commonLibDir, path.join(destDir, 'lib'), { recursive: true });
	}
	const boardLibDir = path.join(board.srcDir, 'lib');
	if (fs.existsSync(boardLibDir)) {
		fs.cpSync(boardLibDir, path.join(destDir, 'lib'), { recursive: true });
	}
	fs.writeFileSync(path.join(destDir, 'readme.md'), board.readme);
}

// Replaces every .py at the top of destDir, except those in keep, with
// an .mpy from MPY_CROSS (see NEVER_COMPILED). Stops the build if that
// mpy-cross is missing or from another CircuitPython: a bundle of .py
// files would bring back the C6's WiFi failure without any error.
function compileFirmware(destDir, keep) {
	let version;
	try {
		version = execFileSync(MPY_CROSS, ['--version'], { encoding: 'utf8' });
	} catch (err) {
		throw new Error(`mpy-cross not found at ${MPY_CROSS} (set NTK_MPY_CROSS): the firmware must ship compiled`);
	}
	if (!new RegExp(`CircuitPython ${MPY_CROSS_CP_MAJOR}\\.`).test(version)) {
		throw new Error(`${MPY_CROSS} is "${version.trim()}", not CircuitPython ${MPY_CROSS_CP_MAJOR}.x`);
	}
	for (const file of fs.readdirSync(destDir)) {
		if (!file.endsWith('.py') || keep.includes(file)) continue;
		const src = path.join(destDir, file);
		// -s: tracebacks on the board name the file, not the folder it
		// was built in (they showed /private/tmp/... - Windows spike,
		// 2026-12-29).
		execFileSync(MPY_CROSS, ['-s', file, '-o', src.replace(/\.py$/, '.mpy'), src], { stdio: 'inherit' });
		fs.unlinkSync(src);
	}
}

function identityIsAvailable(identity) {
	try {
		const out = execFileSync('security', ['find-identity', '-v', '-p', 'codesigning'], { encoding: 'utf8' });
		return out.includes(identity);
	} catch (err) {
		return false;
	}
}

function notarizeProfileIsAvailable(profile) {
	try {
		execFileSync('xcrun', ['notarytool', 'history', '--keychain-profile', profile], { stdio: 'ignore' });
		return true;
	} catch (err) {
		return false;
	}
}

function getFlagValue(args, name) {
	const eq = args.find((a) => a.startsWith(name + '='));
	if (eq) return eq.slice(name.length + 1);
	const i = args.indexOf(name);
	if (i !== -1 && args[i + 1] && !args[i + 1].startsWith('--')) return args[i + 1];
	return undefined;
}

// afterCopy hook: turn the copied app into a serial-free build. NTK's
// serial (USB Arduino) support pulls in @serialport/bindings, a native
// module that can't be cross-compiled from this machine for Windows /
// Linux - so those targets are always serial-free, and --no-serial can
// also be used for a macOS build. This: (1) removes the real serialport
// packages from the bundle, (2) drops in an inert stub so the lazy
// `require("serialport")` in johnny-five / firmata still resolves (the
// WiFi/Network path never actually uses it), (3) flips the client's
// buildConfig so the UI drops the "Serial" device option and defaults
// new widgets to Network.
function makeSerialFreeAfterCopy() {
	// @electron/packager v20 hook API: one { buildPath, ... } arg, returns
	// a promise (throw to abort). Runs after the app dir is copied,
	// before prune/asar.
	return async ({ buildPath }) => {
		const nodeModules = path.join(buildPath, 'node_modules');
		for (const dir of ['@serialport', 'serialport', 'bindings', 'node-gyp-build', '@mapbox/node-pre-gyp']) {
			fs.rmSync(path.join(nodeModules, dir), { recursive: true, force: true });
		}

		const stubDir = path.join(nodeModules, 'serialport');
		fs.mkdirSync(stubDir, { recursive: true });
		fs.writeFileSync(path.join(stubDir, 'package.json'),
			JSON.stringify({ name: 'serialport', version: '0.0.0-ntk-stub', main: 'index.js' }, null, 2));
		fs.writeFileSync(path.join(stubDir, 'index.js'),
			'"use strict";\n' +
			'// Inert stub for serial-free NTK builds - see buildScripts/packageElectron.js.\n' +
			'const EventEmitter = require("events");\n' +
			'class SerialPort extends EventEmitter {\n' +
			'  constructor() { super(); this.isOpen = false; }\n' +
			'  open(cb) { if (cb) cb(new Error("This NTK build has no serial support")); }\n' +
			'  write() { return false; }\n' +
			'  close(cb) { if (cb) cb(); }\n' +
			'  static list() { return Promise.resolve([]); }\n' +
			'}\n' +
			'module.exports = SerialPort;\n' +
			'module.exports.SerialPort = SerialPort;\n');

		// Flip the client build config that ships in the bundle.
		const clientConfig = path.join(buildPath, 'dist', 'scripts', 'buildConfig.js');
		if (fs.existsSync(clientConfig)) {
			fs.writeFileSync(clientConfig,
				"define([], function() {\n\t'use strict';\n\t// Serial-free build (see buildScripts/packageElectron.js).\n\treturn { serial: false };\n});\n");
		} else {
			console.warn('  (no dist/scripts/buildConfig.js in the bundle - run "npm run build" first)');
		}

		console.log('  serial-free: removed serialport native modules, wrote stub + client buildConfig');
	};
}

async function main() {
	const args = process.argv.slice(2);
	// The firmware folder alone: npm run build puts it in
	// server/dist/CircuitPython, where Set Up Board finds it in a dev
	// build and, packaged, inside the app.
	const firmwareOnly = getFlagValue(args, '--firmware-only');
	if (firmwareOnly) {
		fs.rmSync(firmwareOnly, { recursive: true, force: true });
		bundleCircuitPythonFirmware(firmwareOnly);
		console.log('Bundled CircuitPython firmware:', firmwareOnly);
		return;
	}
	const forceNoSign = args.includes('--no-sign');
	const forceNoNotarize = args.includes('--no-notarize');
	const wantDmg = args.includes('--dmg');   // a DMG from a dev build too

	const platform = getFlagValue(args, '--platform') || 'darwin';
	const arch = getFlagValue(args, '--arch') || (platform === 'darwin' ? 'arm64' : 'x64');
	// Non-macOS targets can't get the @serialport/bindings native module
	// built here, so they're always serial-free. --no-serial also works
	// for a macOS build.
	const noSerial = args.includes('--no-serial') || platform !== 'darwin';
	if (noSerial) console.log(`Building serial-free (${platform}/${arch}).`);

	// Signing / notarization is macOS-only. A Windows build needs a
	// separate Authenticode cert (not set up); it ships unsigned for now,
	// which means a SmartScreen "unknown publisher" prompt on first run.
	const canSign = platform === 'darwin' && !forceNoSign && identityIsAvailable(SIGN_IDENTITY);
	if (platform === 'darwin' && !forceNoSign && !canSign) {
		console.warn(`Signing identity not found in keychain ("${SIGN_IDENTITY}") - building unsigned.`);
	}

	const canNotarize = canSign && !forceNoNotarize && notarizeProfileIsAvailable(NOTARIZE_KEYCHAIN_PROFILE);
	if (canSign && !forceNoNotarize && !canNotarize) {
		console.warn(`Notarization keychain profile "${NOTARIZE_KEYCHAIN_PROFILE}" not found - skipping notarization. Run "xcrun notarytool store-credentials ${NOTARIZE_KEYCHAIN_PROFILE} --team-id ${TEAM_ID} ..." to enable it (see comments at the top of this file).`);
	}

	// electron lives in the root devDependencies, not server/'s - electron-packager
	// can't auto-detect it from the ./server source dir, so read it explicitly.
	const electronVersion = pkg.devDependencies.electron.replace(/^[^0-9]*/, '');

	// SpeechIn's Apple Speech helper - macOS only, no-op elsewhere.
	if (platform === 'darwin') {
		execFileSync(path.join(__dirname, 'buildSpeechHelper.sh'), [], { stdio: 'inherit' });
	}

	// Releases only (notarized): a dev build may carry the open patch.
	if (canNotarize) checkNoPatchBundled();

	// Inside the app, for Device > Set Up Board - fresh, so its code.py
	// carries this build's stamp.
	const appFirmwareDir = path.join(__dirname, '..', 'server', 'dist', 'CircuitPython');
	fs.rmSync(appFirmwareDir, { recursive: true, force: true });
	bundleCircuitPythonFirmware(appFirmwareDir);

	const appPaths = await packager({
		dir: './server',
		name: 'NTK',
		platform,
		arch,
		electronVersion,
		overwrite: true,
		out: 'packaged',
		icon: path.join('server', 'icons', platform === 'win32' ? 'icon.ico' : 'icon.icns'),
		// Windows' .exe version takes at most four numbers, so a
		// prerelease like 2.0.0-alpha.5.1 becomes 2.0.0 there (NTK itself
		// reads package.json, so it still shows the full version).
		appVersion: platform === 'win32' ? pkg.version.replace(/-.*/, '') : pkg.version,
		appCopyright: `Commotion New Media, Inc`,
		// Satisfies @electron/packager's "author required for win32" check
		// (server/package.json has no author field) and sets the .exe's
		// company metadata. Ignored on other platforms.
		win32metadata: { CompanyName: 'Commotion New Media, Inc', FileDescription: 'NTK (NETLab Toolkit)' },
		// macOS TCC needs these to prompt for mic / speech-recognition
		// access for the SpeechIn widget's helper. The helper also carries
		// them in its own embedded Info.plist (belt and suspenders - TCC
		// attribution for a spawned child isn't fully predictable).
		extendInfo: platform === 'darwin' ? {
			NSMicrophoneUsageDescription: "NTK uses the microphone for the SpeechIn widget's speech-to-text.",
			NSSpeechRecognitionUsageDescription: "NTK uses on-device speech recognition for the SpeechIn widget's speech-to-text.",
		} : undefined,
		// The speech helper is a real executable - it can't run from inside
		// app.asar, so keep it (and .node native modules, which packager
		// unpacks by default) out of the archive. electronApp.js resolves
		// the path with an app.asar -> app.asar.unpacked swap.
		asar: { unpack: '{**/*.node,**/speechHelper/speechhelper,**/speechHelper/ttshelper}' },
		afterCopy: noSerial ? [makeSerialFreeAfterCopy()] : [],
		// Top-level osxSign.entitlements/hardenedRuntime are silently ignored by
		// @electron/osx-sign (its per-file codesign pass only reads whatever
		// osxSign.optionsForFile() returns) - so entitlements must be applied
		// through that callback, not as plain osxSign properties.
		osxSign: canSign ? {
			identity: SIGN_IDENTITY,
			optionsForFile: () => ({
				entitlements: ENTITLEMENTS,
				hardenedRuntime: true,
			}),
		} : undefined,
		// Only keychainProfile (nothing else) - @electron/notarize treats the
		// presence of any password-credential field (even alongside
		// keychainProfile) as "use password credentials" and throws.
		osxNotarize: canNotarize ? {
			keychainProfile: NOTARIZE_KEYCHAIN_PROFILE,
		} : undefined,

		// Other platforms/archs, left here for reference (not currently built):
		// --platform=all --arch=arm64
		// --platform=linux --arch=arm64 --icon=server/icons/icon.icns
		// --platform=win32 --arch=x64 --icon=server/icons/icon.ico
	});

	for (const outDir of appPaths) {
		console.log('Packaged:', outDir);

		// Leave a copy directly alongside the unpacked app - convenient
		// for testing straight from outDir without unzipping anything.
		const persistentFirmwareDir = path.join(outDir, 'CircuitPython');
		fs.rmSync(persistentFirmwareDir, { recursive: true, force: true });
		bundleCircuitPythonFirmware(persistentFirmwareDir);
		console.log('Bundled CircuitPython firmware:', persistentFirmwareDir);

		const zipPath = path.join(path.dirname(outDir), `${releaseName(platform, arch)}.zip`);
		// Unzips to NTK-<version>/ (see releaseName).
		const stageDir = path.join(path.dirname(outDir), `NTK-${pkg.version}`);

		if (platform !== 'darwin') {
			// Non-macOS: the whole outDir is the app (NTK.exe + files).
			// Always produce a zip - it's the distributable. No signing.
			fs.rmSync(zipPath, { force: true });
			fs.rmSync(stageDir, { recursive: true, force: true });
			execFileSync('cp', ['-R', '-c', outDir, stageDir]);
			// No macOS metadata (._ files) in a Windows zip.
			execFileSync('ditto', ['-c', '-k', '--norsrc', '--noextattr', '--noacl', '--keepParent', stageDir, zipPath]);
			fs.rmSync(stageDir, { recursive: true, force: true });
			console.log('Zipped:', zipPath);
			continue;
		}

		const appPath = path.join(outDir, 'NTK.app');
		setCreationDateNow(appPath);

		// --dmg on a dev build: make the disk image anyway (unsigned or
		// just signed), to try it out.
		if (!canNotarize && wantDmg) {
			fs.rmSync(stageDir, { recursive: true, force: true });
			fs.mkdirSync(stageDir);
			execFileSync('cp', ['-R', '-c', appPath, stageDir]);
			bundleCircuitPythonFirmware(path.join(stageDir, 'CircuitPython'));
			makeDmg(stageDir, zipPath.replace(/\.zip$/, '.dmg'), { sign: canSign, notarize: false });
			fs.rmSync(stageDir, { recursive: true, force: true });
		}

		if (!canNotarize) {
			// The zip only exists for distributing a signed + notarized
			// macOS release - package:dev always signs too (the identity
			// is present in this machine's keychain regardless), so
			// gating on canSign alone wouldn't actually skip anything for
			// a dev build. canNotarize is what actually distinguishes a
			// real release (npm run package) from an iterative dev build
			// (npm run package:dev, which passes --no-notarize).
			console.log('Not notarized - skipping zip (only needed for a signed + notarized release).');
			continue;
		}

		// ditto's archive mode only accepts a single source path ("Can't
		// archive multiple sources"), so NTK.app and the CircuitPython
		// firmware folder are staged together under one directory first,
		// then that whole directory is zipped - rather than zipping
		// outDir itself, which would also pull in electron-packager's own
		// LICENSE/LICENSES.chromium.html/version files that were never
		// part of this zip before.
		fs.rmSync(stageDir, { recursive: true, force: true });
		fs.mkdirSync(stageDir);
		// -c (macOS-only): clonefile() on APFS, so this is an instant,
		// space-efficient reflink rather than a real duplicate copy of the
		// whole app bundle (falls back to a normal copy if that's
		// unavailable, e.g. a non-APFS destination).
		execFileSync('cp', ['-R', '-c', appPath, stageDir]);
		bundleCircuitPythonFirmware(path.join(stageDir, 'CircuitPython'));

		// Zip with ditto (not Finder/Archive Utility) so the app's
		// signature's extended attributes and resource forks survive for
		// distribution.
		fs.rmSync(zipPath, { force: true });
		execFileSync('ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', stageDir, zipPath]);
		console.log('Zipped:', zipPath);
		makeDmg(stageDir, zipPath.replace(/\.zip$/, '.dmg'), { sign: true, notarize: true });
		fs.rmSync(stageDir, { recursive: true, force: true });
	}

	if (platform !== 'darwin') {
		console.log(`Unsigned ${platform}/${arch} build (serial-free).`);
	} else if (canSign) {
		console.log(canNotarize ? 'Signed and notarized.' : 'Signed (not notarized).');
	} else {
		console.log('Unsigned build.');
	}
}

main().catch((err) => {
	console.error(err);
	process.exit(1);
});
