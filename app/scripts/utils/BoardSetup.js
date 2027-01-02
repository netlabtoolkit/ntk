/**
 * BoardSetup - Device > Set Up Board... (plans/installer-and-firmware-
 * update.md, section 3; plans/road-to-2.0.md alpha.7, step 1).
 *
 * Brings a board with a USB drive (XIAO ESP32-S3, Pico 2 W) up to the
 * CircuitPython and NTK firmware this NTK carries, in one window:
 *
 * 1. Restart into the BOOT drive, if CircuitPython isn't the bundled
 *    version: over Web Serial, the REPL is told to reset into its UF2
 *    bootloader. If that doesn't work, the window says which button to
 *    press and carries on when the BOOT drive appears.
 * 2. Install CircuitPython: its .uf2 onto the BOOT drive. The board's
 *    files are kept.
 * 3. Copy NTK's firmware onto CIRCUITPY, code.py last, never touching
 *    settings.toml (the board's WiFi and name).
 *
 * A board with no USB drive - a XIAO ESP32-C6, or a XIAO ESP32-S3 that has
 * never had CircuitPython - is set up over USB serial instead
 * (runSerial): esptool-js writes CircuitPython's .bin (C6) or TinyUF2
 * (S3, which then carries on through its BOOT drive), and the C6's files
 * go through its REPL (utils/BoardSerial.js).
 *
 * The file work is in the main process (server/boardSetup.js, through
 * window.ntkBoardSetup from server/preload.js); it also picks the port
 * navigator.serial.requestPort() gets. Each step shows while it runs, so
 * a slow step doesn't look stuck (docs/design-principles.md).
 */
define(['jquery', 'utils/BoardSerial'], function($, BoardSerial) {
	'use strict';

	var api = window.ntkBoardSetup;
	var POLL_MS = 1000;
	var BOOT_WAIT_MS = 15000;          // the serial reset, before asking for the button
	var BUTTON_WAIT_MS = 180000;       // someone pressing the button
	var CIRCUITPY_WAIT_MS = 90000;     // CircuitPython starting after its .uf2
	var REPL_WAIT_MS = 60000;          // a C6 starting CircuitPython after esptool (first start makes its file system)
	var ESPRESSIF_VID = 0x303A;
	var HELP_URL = 'https://www.netlabtoolkit.org/set-up-board/';   // docs/set-up-board.md
	var ESPTOOL_URL = '/esptool/esptool-bundle.js';
	var pollTimer = null;
	var running = false;
	var cancelled = false;
	var copying = false;
	var last = null;
	var wifiOnly = false;   // Device > Change Board WiFi…: only the WiFi form
	var formOpen = false;   // the WiFi form is up: the board list stops redrawing

	function esc(s) {
		return String(s == null ? '' : s).replace(/[&<>"']/g, function(c) { return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]; });
	}
	function sleep(ms) { return new Promise(function(r) { setTimeout(r, ms); }); }
	// The build without its "(packaged ...)" date.
	function shortBuild(b) { return b ? String(b).replace(/\s*\(.*\)\s*$/, '') : null; }

	function $panel() { return $('.ntkBoardSetup'); }

	function close() {
		if(running) { return; }      // never leave a half-copied board behind a closed window
		formOpen = false;
		clearTimeout(pollTimer);
		pollTimer = null;
		$('.ntkBoardSetupShade, .ntkBoardSetup').remove();
		$(document).off('keydown.ntkBoardSetup');
	}

	// opts.wifiOnly: Device > Change Board WiFi… - the same window, with
	// only the WiFi form, for a board that's set up and needs another
	// network or a new password.
	function open(opts) {
		if(!api) { return; }
		if(running) { return; }
		close();
		wifiOnly = !!(opts && opts.wifiOnly);
		var title = wifiOnly ? 'Change Board WiFi' : 'Set Up Board';
		var help = wifiOnly ? HELP_URL + '#WiFi-and-the-board-name' : HELP_URL;
		$('body').append('<div class="ntkUpdateShade ntkBoardSetupShade"></div>' +
			'<div class="ntkUpdatePanel ntkBoardSetup" role="dialog" aria-label="' + title + '">' +
			'<button type="button" class="ntkUpdateClose" title="Close (Esc)">&times;</button>' +
			'<h2>' + title + ' <a class="ntkBoardSetupHelp" href="' + help + '" target="_blank" title="' + title + ' help">help</a></h2>' +
			'<div class="ntkBoardSetupBody"><p class="ntkUpdateHave">Looking for a board…</p></div>' +
			'</div>');
		$('.ntkBoardSetupShade, .ntkBoardSetup .ntkUpdateClose').on('click', close);
		$(document).on('keydown.ntkBoardSetup', function(e) { if(e.key === 'Escape') { close(); } });
		last = null;
		poll();
	}

	function poll() {
		if(!$panel().length || running || formOpen) { return; }
		api.scan().then(addWebSerialBoards).then(function(state) {
			if(!running && !formOpen && $panel().length) { showFound(state); }
		}, function() {}).then(function() {
			if($panel().length && !running && !formOpen) { pollTimer = setTimeout(poll, POLL_MS); }
		});
	}

	// On Windows, boards with no drive are found with Web Serial (a Mac
	// finds them in server/boardSetup.js, without Web Serial).
	function addWebSerialBoards(state) {
		if(state.platform !== 'win32' || !navigator.serial) { return state; }
		return navigator.serial.getPorts().then(function(ports) {
			ports.forEach(function(p) {
				if(p.getInfo().usbVendorId === ESPRESSIF_VID) { state.boards.push({ kind: 'SERIAL', root: '', label: 'USB serial' }); }
			});
			return state;
		}, function() { return state; });
	}

	// What's plugged in, and what Update would do. Redrawn only when it
	// changes, so the button doesn't flicker under the mouse.
	function showFound(state) {
		var key = JSON.stringify(state);
		if(key === last) { return; }
		last = key;
		var boards = state.boards;
		var html;
		if(!state.firmwareFound) {
			html = '<p>NTK\'s board firmware is missing from this copy of NTK. Download NTK again.</p>';
		}
		else if(boards.length === 0) {
			html = '<p>Plug in your board with a USB cable that carries data (some cables only charge).</p>' +
				'<p class="ntkUpdateHow">For a XIAO ESP32-S3, XIAO ESP32-C6 or Pico 2 W - new, or already set up.</p>';
		}
		else if(boards.length > 1) {
			html = '<p>' + boards.length + ' boards are plugged in (' + boards.map(function(b) { return esc(b.label); }).join(', ') +
				'). Unplug all but the one to set up.</p>';
		}
		else {
			html = wifiOnly ? describeWifi(boards[0]) : describe(boards[0], state);
		}
		$panel().find('.ntkBoardSetupBody').html(html);
		$panel().find('.ntkBoardSetupGo').on('click', function() { wifiOnly ? changeWifi(boards[0]) : run(boards[0], state); });
	}

	// Change Board WiFi: the board, and a button to change its WiFi.
	function describeWifi(b) {
		var go = '<ol class="ntkBoardSetupSteps"></ol>' +
			'<div class="ntkUpdateButtons"><button type="button" class="ntkUpdateDownload ntkBoardSetupGo">Change WiFi…</button></div>';
		if(b.kind === 'SERIAL') {
			return '<table class="ntkBoardSetupTable"><tr><th>Board</th><td>on USB serial <span class="ntkBoardSetupDim">(' + esc(b.label) + ')</span></td></tr></table>' +
				'<p>NTK reads the board\'s WiFi settings over USB, then restarts it.</p>' + go;
		}
		if(b.kind === 'BOOT') {
			return '<p>' + esc(b.label) + ' is showing its BOOT drive. ' + (b.folder === 'XIAO' ? 'Press its R button' : 'Unplug it and plug it back in') + ' to start it normally.</p>';
		}
		if(!b.folder || !b.firmware) {
			return '<p>' + esc(b.label) + ' doesn\'t have NTK\'s firmware yet: use <b>Device &gt; Set Up Board…</b> first. It asks for the WiFi at the end.</p>';
		}
		return '<table class="ntkBoardSetupTable"><tr><th>Board</th><td>' + esc(b.name) + ' <span class="ntkBoardSetupDim">(' + esc(b.label) + ')</span></td></tr>' +
			'<tr><th>WiFi settings</th><td>' + (b.hasSettings ? 'on the board' : 'none yet') + '</td></tr></table>' + go;
	}

	// Reads the board's settings.toml and shows the WiFi form, filled in.
	function changeWifi(b) {
		if(running || formOpen) { return; }
		formOpen = true;
		clearTimeout(pollTimer);
		$panel().find('.ntkBoardSetupGo').hide();
		var ready = b.kind === 'SERIAL' ?
			api.wantPort('espressif').then(function() { return navigator.serial.requestPort(); }).then(function() { return {serial: true}; }) :
			Promise.resolve({root: b.root});
		var s = step('Reading the board\'s WiFi settings…');
		running = true;
		ready.then(function(cp) {
			var io = settingsIO(cp);
			return io.read().then(function(text) {
				running = false;
				s.done('WiFi settings read.');
				var $box = $('<div class="ntkBoardSetupWifi"></div>');
				$panel().find('.ntkBoardSetupSteps').after($box);
				showWifiForm($box, io, text || '');
			});
		}).catch(function(err) {
			running = false;
			formOpen = false;
			s.fail('Couldn\'t read the board\'s WiFi settings (' + (err && err.message || err) + '). Close anything else using the board (Thonny), unplug it, plug it back in, and try again.');
			$panel().find('.ntkBoardSetupGo').show();
			last = null;
			pollTimer = setTimeout(poll, 3000);
		});
	}

	function describe(b, state) {
		if(b.kind === 'SERIAL') {
			return '<table class="ntkBoardSetupTable"><tr><th>Board</th><td>on USB serial <span class="ntkBoardSetupDim">(' + esc(b.label) + ')</span></td></tr></table>' +
				'<p>A board with no USB drive: a XIAO ESP32-C6, or a XIAO ESP32-S3 that has never had CircuitPython. NTK checks which it is, then installs CircuitPython ' +
				esc(state.circuitPython) + ' and NTK\'s firmware ' + esc(shortBuild(state.bundled.XIAO)) + ' over USB. WiFi settings already on the board are kept.</p>' +
				(state.platform === 'darwin' ? '<p class="ntkUpdateHow">macOS may ask whether NTK can use Bluetooth: NTK only uses USB here, so either answer is fine.</p>' : '') +
				'<ol class="ntkBoardSetupSteps"></ol>' +
				'<div class="ntkUpdateButtons"><button type="button" class="ntkUpdateDownload ntkBoardSetupGo">Set Up This Board</button></div>';
		}
		if(!b.folder) {
			return '<p>' + esc(b.label) + ' is ' + esc(b.name) + ', which NTK has no firmware for. NTK supports the XIAO ESP32-S3 and the Pico 2 W here.</p>';
		}
		var bundled = state.bundled[b.folder];
		var rows = '<tr><th>Board</th><td>' + esc(b.name) + ' <span class="ntkBoardSetupDim">(' + esc(b.label) + ')</span></td></tr>';
		var action;
		if(b.kind === 'BOOT') {
			rows += '<tr><th>CircuitPython</th><td>ready to install ' + esc(state.circuitPython) + ' (the board is showing its BOOT drive)</td></tr>' +
				'<tr><th>NTK firmware</th><td>' + esc(shortBuild(bundled)) + ' next</td></tr>';
			action = 'Install CircuitPython and NTK';
		}
		else {
			rows += '<tr><th>CircuitPython</th><td>' + esc(b.circuitPython || 'unknown') +
				(b.circuitPythonCurrent ? ' <span class="ntkBoardSetupOk">current</span>' : ' &rarr; ' + esc(state.circuitPython)) + '</td></tr>' +
				'<tr><th>NTK firmware</th><td>' + esc(shortBuild(b.firmware) || 'none') +
				(b.firmware === bundled ? ' <span class="ntkBoardSetupOk">current</span>' : ' &rarr; ' + esc(shortBuild(bundled))) + '</td></tr>' +
				'<tr><th>WiFi settings</th><td>' + (b.hasSettings ? 'kept' : 'none yet - add them after the copy') + '</td></tr>';
			var current = b.circuitPythonCurrent && b.firmware === bundled;
			action = current ? 'Copy the Firmware Again' : b.circuitPythonCurrent ? 'Update the Firmware' : 'Update CircuitPython and NTK';
		}
		return '<table class="ntkBoardSetupTable">' + rows + '</table>' +
			'<ol class="ntkBoardSetupSteps"></ol>' +
			'<div class="ntkUpdateButtons"><button type="button" class="ntkUpdateDownload ntkBoardSetupGo">' + action + '</button></div>';
	}

	// --- the steps

	function step(text, state) {
		var $li = $('<li></li>').text(text).attr('class', state || 'doing');
		$panel().find('.ntkBoardSetupSteps').append($li);
		return {
			done: function(t) { $li.attr('class', 'done'); if(t) { $li.text(t); } },
			fail: function(t) { $li.attr('class', 'failed'); if(t) { $li.text(t); } },
			say: function(t) { $li.text(t); },
		};
	}

	// Waits for the one board's drive of this kind; null after ms.
	function waitForDrive(kind, folder, ms, test) {
		var end = Date.now() + ms;
		return (function check() {
			return api.scan().then(function(state) {
				var b = state.boards.filter(function(x) { return x.kind === kind && (!folder || x.folder === folder) && (!test || test(x)); })[0];
				if(b) { return b; }
				if(cancelled) { throw new Error('cancelled'); }
				if(Date.now() > end || !$panel().length) { return null; }
				return sleep(500).then(check);
			});
		})();
	}

	// Restarts a board running CircuitPython into its BOOT drive: Ctrl-C
	// to stop code.py, then on_next_reset(UF2) and a reset - what
	// load_board.py does. On a Mac the main process writes to the board's
	// serial device (Web Serial there makes macOS ask for Bluetooth). The
	// port vanishes as the board resets; that's it working.
	function serialResetToBoot() {
		return api.resetToBoot().then(function(r) {
			return r.handled ? r.sent > 0 : webSerialResetToBoot();
		});
	}

	// Windows: the same over Web Serial (server/boardSetup.js picks the port).
	function webSerialResetToBoot() {
		if(!navigator.serial) { return Promise.resolve(false); }
		return api.wantPort('circuitpython').then(function() {
			return navigator.serial.requestPort();
		}).then(function(port) {
			return port.open({ baudRate: 115200 }).then(function() {
				var writer = port.writable.getWriter();
				var enc = new TextEncoder();
				var send = function(s) { return writer.write(enc.encode(s)); };
				return send('\x03').then(function() { return sleep(100); })
					.then(function() { return send('\x03'); }).then(function() { return sleep(300); })
					.then(function() { return send('\r'); }).then(function() { return sleep(300); })
					.then(function() { return send('import microcontroller; microcontroller.on_next_reset(microcontroller.RunMode.UF2); microcontroller.reset()\r'); })
					.then(function() { return sleep(500); })
					.then(function() { try { writer.releaseLock(); } catch(e) {} return port.close().catch(function() {}); });
			}).then(function() { return true; }, function() { return true; });
		}, function() { return false; });       // no port: the board isn't talking serial
	}

	function run(board, state) {
		if(running) { return; }
		running = true;
		clearTimeout(pollTimer);
		var folder = board.folder;
		cancelled = false;
		$panel().find('.ntkBoardSetupLast').remove();
		$panel().addClass('ntkBoardSetupRunning').find('.ntkBoardSetupGo').prop('disabled', true)
			.after('<button type="button" class="ntkUpdateLater ntkBoardSetupCancel">Cancel</button>');
		$panel().find('.ntkBoardSetupCancel').on('click', function() {
			cancelled = true;
			$(this).prop('disabled', true);
			if(copying) { api.cancelCopy(); }
		});
		if(board.kind === 'SERIAL') { return runSerial(state); }
		var firmwareOnly = board.kind === 'CIRCUITPY' && board.circuitPythonCurrent;
		var chain = Promise.resolve(board);

		if(board.kind === 'CIRCUITPY' && !firmwareOnly) {
			chain = chain.then(function() {
				var s = step('Restarting the board into its BOOT drive…');
				return serialResetToBoot().then(function() {
					return waitForDrive('BOOT', folder, BOOT_WAIT_MS);
				}).then(function(boot) {
					if(boot) { s.done('Restarted into its BOOT drive.'); return boot; }
					s.say('It didn\'t restart by itself. To put it in BOOT mode, ' + board.bootHelp + '. Waiting for its BOOT drive…');
					return waitForDrive('BOOT', folder, BUTTON_WAIT_MS).then(function(b) {
						if(!b) { s.fail('No BOOT drive appeared.'); throw new Error('stopped'); }
						s.done('Its BOOT drive is up.');
						return b;
					});
				});
			});
		}
		if(!firmwareOnly) {
			chain = chain.then(function(boot) { return installStep(boot, folder, state); });
		}
		finishChain(chain.then(function(cp) { return copyStep(cp, folder); }), folder);
	}

	// CircuitPython's .uf2 onto a BOOT drive; resolves with the CIRCUITPY board.
	function installStep(boot, folder, state) {
		return Promise.resolve().then(function() {
				if(cancelled) { throw new Error('cancelled'); }
				var s = step('Installing CircuitPython ' + state.circuitPython + '…');
				cancelable(false);
				return api.installCircuitPython(boot.root, folder).then(function() {
					cancelable(true);
					s.say('Installing CircuitPython ' + state.circuitPython + '… waiting for the board to start it');
					return waitForDrive('CIRCUITPY', folder, CIRCUITPY_WAIT_MS, function(x) { return x.circuitPythonCurrent; });
				}).then(function(cp) {
					if(!cp) { s.fail('CircuitPython didn\'t start within ' + (CIRCUITPY_WAIT_MS / 1000) + ' seconds. Unplug the board, plug it back in, and try again.'); throw new Error('stopped'); }
					s.done('CircuitPython ' + state.circuitPython + ' installed.');
					return cp;
				});
			});
	}

	// NTK's firmware onto a CIRCUITPY drive.
	function copyStep(cp, folder) {
		return Promise.resolve().then(function() {
			if(cancelled) { throw new Error('cancelled'); }
			copying = true;
			var s = step('Copying NTK\'s firmware…');
			var $bar = $('<progress class="ntkBoardSetupBar" max="1" value="0"></progress>');
			$panel().find('.ntkBoardSetupSteps').after($bar);
			api.onProgress(function(p) {
				s.say('Copying NTK\'s firmware… ' + p.n + ' of ' + p.total + ' files');
				$bar.attr('max', p.total).val(p.n);
			});
			return api.copyFirmware(cp.root, folder).then(function(r) {
				copying = false;
				$bar.remove();
				s.done('NTK firmware ' + shortBuild(r.firmware) + ' copied (' + r.files + ' files' + (r.unchanged ? ', ' + r.unchanged + ' already there' : '') + (r.removed.length ? ', removed ' + r.removed.join(', ') : '') + ').');
				return cp;
			});
		});
	}

	// The end of every route: Done, or what stopped it.
	function finishChain(chain, folder) {
		chain.then(function(cp) {
			step('CircuitPython and NTK\'s firmware are on the board.', 'done');
			finish('Close');
			return wifiSection(cp);
		}).catch(function(err) {
			$panel().find('.ntkBoardSetupBar').remove();
			if(err && /cancelled/.test(err.message) && copying) {
				copying = false;
				$panel().find('.ntkBoardSetupSteps li.doing').attr('class', 'failed');
				step('Cancelled partway through the copy: the board has some of the new files and won\'t run properly until it has them all. Run Set Up Board again to finish - files already copied are skipped.', 'failed');
			}
			else if(err && err.message === 'cancelled') {
				$panel().find('.ntkBoardSetupSteps li.doing').attr('class', 'failed');
				step('Cancelled. If the board is showing its BOOT drive, ' + (folder === 'XIAO' ? 'press its R button' : 'unplug it and plug it back in') +
					' to go back to what it had - nothing on it was changed.', 'failed');
			}
			else if(err && err.message !== 'stopped') { step('Stopped: ' + (err.message || err), 'failed'); }
			stopped();
		});
	}

	// --- boards with no drive (utils/BoardSerial.js)

	// esptool-js is an ES module; r.js can't read import(), so it's hidden from it.
	function loadEsptool() {
		return (new Function('u', 'return import(u)'))(ESPTOOL_URL);
	}

	// The board's Espressif port, once it has been chosen (after a restart
	// the port is a new object; getPorts gives it back without asking).
	function espressifPort() {
		return navigator.serial.getPorts().then(function(ports) {
			return ports.filter(function(p) { return p.getInfo().usbVendorId === ESPRESSIF_VID; })[0] || null;
		});
	}

	// Opens the board's REPL, waiting up to ms for CircuitPython to answer.
	// Resolves an open BoardSerial.Board, or null.
	function openRepl(ms) {
		var end = Date.now() + ms;
		return (function attempt() {
			if(cancelled) { return Promise.reject(new Error('cancelled')); }
			return espressifPort().then(function(port) {
				if(!port) { return null; }
				var b = new BoardSerial.Board(port);
				return b.open().then(function() { return b.enterRaw(2); }).then(function(ok) {
					if(ok) { return b; }
					return b.close().then(function() { return null; });
				}, function() { return b.close().then(function() { return null; }); });
			}).then(function(b) {
				if(b || Date.now() > end) { return b; }
				return sleep(1500).then(attempt);
			});
		})();
	}

	// Writes an image at 0x0 with esptool-js, with the progress bar.
	// Resolves the chip's name. chooseImage(chip) says which image
	// (server/boardSetup.js SERIAL_IMAGES), or null to write nothing.
	function esptoolWrite(port, chooseImage, s) {
		var transport, loader;
		var terminal = { clean: function() {}, writeLine: function() {}, write: function() {} };
		return loadEsptool().then(function(esptool) {
			transport = new esptool.Transport(port, false);
			loader = new esptool.ESPLoader({ transport: transport, baudrate: 460800, terminal: terminal });
			return loader.main();
		}).then(function(chip) {
			return Promise.resolve(chooseImage(chip)).then(function(which) {
				if(!which) { return chip; }
				cancelable(false);
				return api.serialImage(which).then(function(data) {
					var $bar = $('<progress class="ntkBoardSetupBar" max="1" value="0"></progress>');
					$panel().find('.ntkBoardSetupSteps').after($bar);
					return loader.writeFlash({
						fileArray: [{ data: data, address: 0 }], flashSize: 'keep', flashMode: 'keep', flashFreq: 'keep',
						eraseAll: false, compress: true,
						reportProgress: function(index, written, total) { $bar.attr('max', total).val(written); },
					}).then(function() { $bar.remove(); return loader.after('hard_reset'); });
				}).then(function() { cancelable(true); return chip; });
			});
		}).then(function(chip) {
			return transport.disconnect().catch(function() {}).then(function() { return chip; });
		}, function(err) {
			var t = transport ? transport.disconnect().catch(function() {}) : Promise.resolve();
			return t.then(function() { throw err; });
		});
	}

	// A question in the steps, with Continue and Cancel; resolves when continued.
	function ask(text, label) {
		var s = step(text, 'ask');
		return new Promise(function(resolve, reject) {
			var $go = $('<button type="button" class="ntkUpdateDownload ntkBoardSetupAsk">' + esc(label) + '</button>');
			$panel().find('.ntkBoardSetupGo').hide().after($go);
			var stop = setInterval(function() { if(cancelled) { done(); reject(new Error('cancelled')); } }, 200);
			function done() { clearInterval(stop); $go.remove(); $panel().find('.ntkBoardSetupGo').show(); }
			$go.on('click', function() { done(); s.done(); resolve(); });
		});
	}

	function runSerial(state) {
		var info = null;
		var s = step('Connecting to the board over USB…');
		var chain = api.wantPort('espressif').then(function() {
			return navigator.serial.requestPort();
		}).then(null, function() {
			s.fail('NTK couldn\'t open the board\'s USB serial port. Close anything else using it (Thonny, a serial monitor), unplug the board, plug it back in, and try again.');
			throw new Error('stopped');
		}).then(function() {
			s.say('Checking what is on the board…');
			return openRepl(3000);
		}).then(function(b) {
			if(!b) { return null; }
			return b.start().then(function() { return b.identify(); }).then(function(i) {
				return b.close().then(function() { return i; });
			}, function() { return b.close().then(function() { return null; }); });
		}).then(function(i) {
			info = i;
			s.done(i ? 'CircuitPython ' + i.circuitPython + ' on ' + i.boardId + '.' : 'No CircuitPython on the board yet.');
			var c6Current = i && /xiao_esp32c6/.test(i.boardId) && i.circuitPython === state.circuitPython;
			if(c6Current) { return 'c6-current'; }
			if(i && !/xiao_esp32c6/.test(i.boardId)) {
				throw new Error('This board runs CircuitPython for ' + i.boardId + ', which NTK has no firmware for.');
			}
			var w = step('Installing CircuitPython ' + state.circuitPython + '…');
			return espressifPort().then(function(port) {
				return esptoolWrite(port, function(chip) {
					if(/ESP32-C6/.test(chip)) { return 'c6'; }
					if(/ESP32-S3/.test(chip)) {
						w.say('This is a XIAO ESP32-S3 with no CircuitPython.');
						return null;
					}
					throw new Error('This is an ' + chip + ', which NTK has no firmware for.');
				});
			}).then(function(chip) {
				if(/ESP32-S3/.test(chip)) { w.done(); return 's3'; }
				w.done('CircuitPython ' + state.circuitPython + ' installed.');
				return 'c6';
			});
		});

		// A new S3: TinyUF2 once, then its BOOT drive takes over.
		chain = chain.then(function(kind) {
			if(kind !== 's3') { return kind; }
			return ask('NTK installs the S3\'s TinyUF2 bootloader first, which gives it a BOOT drive. This replaces whatever program is on it now.', 'Install TinyUF2').then(function() {
				var t = step('Installing TinyUF2…');
				return espressifPort().then(function(port) {
					return esptoolWrite(port, function() { return 'tinyuf2'; });
				}).then(function() {
					t.say('Installing TinyUF2… waiting for the BOOT drive');
					return waitForDrive('BOOT', 'XIAO', 30000);
				}).then(function(boot) {
					if(!boot) { t.fail('No BOOT drive appeared. Press the board\'s R button, then run Set Up Board again.'); throw new Error('stopped'); }
					t.done('TinyUF2 installed.');
					return installStep(boot, 'XIAO', state).then(function(cp) { return copyStep(cp, 'XIAO'); });
				});
			});
		});

		// A C6: its files through the REPL.
		finishChain(chain.then(function(kind) {
			if(kind !== 'c6' && kind !== 'c6-current') { return kind; }
			return copyOverSerial(info, state);
		}), 'XIAO');
	}

	function copyOverSerial(info, state) {
		var s = step('Waiting for CircuitPython to start…');
		var board;
		return openRepl(REPL_WAIT_MS).then(function(b) {
			if(!b) { s.fail('CircuitPython didn\'t answer. Unplug the board, plug it back in, and run Set Up Board again.'); throw new Error('stopped'); }
			board = b;
			return b.start().then(function() { return b.identify(); });
		}).then(function(i) {
			info = i;
			s.done('CircuitPython ' + i.circuitPython + ' is running.');
			return api.firmwareFiles('XIAO');
		}).then(function(fw) {
			copying = true;
			var c = step('Copying NTK\'s firmware…');
			var $bar = $('<progress class="ntkBoardSetupBar" max="' + fw.files.length + '" value="0"></progress>');
			$panel().find('.ntkBoardSetupSteps').after($bar);
			var n = 0, unchanged = 0;
			return (function next() {
				if(n >= fw.files.length) { return Promise.resolve(); }
				if(cancelled && n > 0) { throw new Error('cancelled'); }
				var f = fw.files[n];
				return board.writeFile(f.path, f.data).then(function(wrote) {
					if(!wrote) { unchanged++; }
					n++;
					c.say('Copying NTK\'s firmware… ' + n + ' of ' + fw.files.length + ' files');
					$bar.val(n);
					return next();
				});
			})().then(function() {
				var shadows = fw.files.filter(function(f) { return /\.mpy$/.test(f.path) && f.path.indexOf('/') === -1; })
					.map(function(f) { return '/' + f.path.replace(/\.mpy$/, '.py'); });
				return board.remove(shadows.concat(['/settings.toml.example']));
			}).then(function(removed) {
				copying = false;
				$bar.remove();
				c.done('NTK firmware ' + shortBuild(fw.firmware) + ' copied (' + fw.files.length + ' files' + (unchanged ? ', ' + unchanged + ' already there' : '') + (removed.length ? ', removed ' + removed.join(', ') : '') + ').');
				return board.reset();
			});
		}).then(function() {
			return board.close().then(function() { return { hasSettings: info.hasSettings, serial: true }; });
		}, function(err) {
			return (board ? board.close() : Promise.resolve()).then(function() { throw err; });
		});
	}

	// Cancel is hidden only while the .uf2 is written (a few seconds). In
	// the copy it stops after the current file (server/boardSetup.js).
	function cancelable(on) {
		$panel().find('.ntkBoardSetupCancel').toggle(on);
	}

	// After a stop or Cancel: the steps stay up, and below them the board
	// as it is now, with its button - so trying again is one click.
	function stopped() {
		running = false;
		$panel().removeClass('ntkBoardSetupRunning').find('.ntkBoardSetupCancel').remove();
		var $steps = $panel().find('.ntkBoardSetupSteps').detach().addClass('ntkBoardSetupLast');
		$panel().find('.ntkBoardSetupBody').before($steps);
		last = null;
		poll();
	}

	function finish(label) {
		running = false;
		$panel().find('.ntkBoardSetupCancel').remove();
		$panel().removeClass('ntkBoardSetupRunning').find('.ntkBoardSetupGo').prop('disabled', false).text(label)
			.off('click').on('click', close);
	}

	// --- WiFi and the board's name (settings.toml)

	// The show-password eye; struck through while the password shows.
	var EYE = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
		'<path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/><line class="ntkWifiSlash" x1="3" y1="3" x2="21" y2="21"/></svg>';

	// settings.toml is flat KEY = "value" lines (load_board.py's toml_set).
	function tomlGet(text, key) {
		var m = new RegExp('^\\s*' + key + '\\s*=\\s*"((?:[^"\\\\]|\\\\.)*)"', 'm').exec(text || '');
		return m ? m[1].replace(/\\(.)/g, '$1') : '';
	}
	function tomlSet(text, key, value) {
		var line = key + ' = "' + String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
		var re = new RegExp('^\\s*#?\\s*' + key + '\\s*=.*$', 'm');
		if(re.test(text)) { return text.replace(re, function() { return line; }); }
		if(text && !/\n$/.test(text)) { text += '\n'; }
		return text + line + '\n';
	}
	function hasWifi(text) {
		var ssid = tomlGet(text, 'NTK_WIFI_SSID');
		return !!ssid && ssid !== 'your-wifi-name';
	}

	// Reads and writes the board's settings.toml, by drive or over serial.
	function settingsIO(cp) {
		if(!cp.serial) {
			return {
				read: function() { return api.readSettings(cp.root); },
				write: function(text) { return api.writeSettings(cp.root, text); },   // CircuitPython restarts code.py by itself
			};
		}
		var withRepl = function(fn) {
			return openRepl(REPL_WAIT_MS).then(function(b) {
				if(!b) { throw new Error('The board\'s REPL didn\'t answer'); }
				return b.start().then(function() { return fn(b); }).then(function(r) {
					return b.close().then(function() { return r; });
				}, function(e) { return b.close().then(function() { throw e; }); });
			});
		};
		return {
			// Restart after reading too: closing the port leaves the board in
			// the raw REPL, where code.py never runs (C6, 2026-12-29).
			read: function() { return withRepl(function(b) { return b.readText('settings.toml').then(function(t) { return b.reset().then(function() { return t; }); }); }); },
			write: function(text) { return withRepl(function(b) { return b.writeText('settings.toml', text).then(function() { return b.reset(); }); }); },
		};
	}

	// After the firmware: the board's WiFi. No WiFi yet: the form. WiFi
	// already set: say which, offer to change it, and watch the board
	// come back on WiFi.
	function wifiSection(cp) {
		var io = settingsIO(cp);
		var $box = $('<div class="ntkBoardSetupWifi"></div>');
		$panel().find('.ntkBoardSetupSteps').after($box);
		return io.read().then(function(text) {
			text = text || '';
			if(hasWifi(text)) {
				var host = tomlGet(text, 'NTK_MDNS_HOSTNAME') || 'ntk-01';
				$box.html('<p>WiFi: <b>' + esc(tomlGet(text, 'NTK_WIFI_SSID')) + '</b>, board name <b>' + esc(host) + '.local</b> ' +
					'<button type="button" class="ntkUpdateLater ntkBoardSetupChangeWifi">Change WiFi…</button></p>');
				$box.find('.ntkBoardSetupChangeWifi').on('click', function() { showWifiForm($box, io, text); });
				return watchBoard(host);
			}
			showWifiForm($box, io, text);
		}, function(err) {
			$box.html('<p>Couldn\'t read the board\'s WiFi settings (' + esc(err.message || err) + ').</p>');
		});
	}

	function showWifiForm($box, io, text) {
		var ssid = tomlGet(text, 'NTK_WIFI_SSID');
		if(ssid === 'your-wifi-name') { ssid = ''; }
		var had = hasWifi(text);
		var host = tomlGet(text, 'NTK_MDNS_HOSTNAME') || 'ntk-01';
		$box.html('<p><b>WiFi for the board</b> - your computer must be on the same network. The board\'s WiFi is 2.4 GHz only.</p>' +
			'<table class="ntkBoardSetupTable ntkBoardSetupForm">' +
			'<tr><th>Network</th><td><input type="text" class="ntkWifiSsid" spellcheck="false" autocomplete="off"></td></tr>' +
			'<tr><th>Password</th><td><input type="password" class="ntkWifiPassword" autocomplete="off"' + (had ? ' placeholder="unchanged"' : '') + '>' +
			'<button type="button" class="ntkWifiShow" title="Show password" aria-label="Show password">' + EYE + '</button></td></tr>' +
			'<tr><th>Board name</th><td><input type="text" class="ntkWifiHost" spellcheck="false" autocomplete="off">.local</td></tr>' +
			'</table>' +
			'<p class="ntkUpdateHow">The board name is how NTK finds it: give each board its own (ntk-01, ntk-02…).</p>' +
			'<div class="ntkUpdateButtons"><button type="button" class="ntkUpdateDownload ntkWifiSave">Save to the Board</button><span class="ntkWifiError"></span></div>');
		$box.find('.ntkWifiSsid').val(ssid).trigger('focus');
		$box.find('.ntkWifiShow').on('click', function() {
			var $pw = $box.find('.ntkWifiPassword');
			var show = $pw.attr('type') === 'password';
			$pw.attr('type', show ? 'text' : 'password');
			$(this).toggleClass('ntkWifiShowing', show).attr('title', show ? 'Hide password' : 'Show password').attr('aria-label', show ? 'Hide password' : 'Show password');
		});
		$box.find('.ntkWifiHost').val(host);
		$panel().find('.ntkBoardSetupGo').hide();
		var allowedName = null;   // a name in use that Save Anyway accepted
		$box.find('.ntkWifiHost').on('input', function() {
			allowedName = null;
			$box.find('.ntkWifiSave').text('Save to the Board');
			$box.find('.ntkWifiError').text('');
		});
		$box.find('.ntkWifiSave').on('click', function() {
			var newSsid = $.trim($box.find('.ntkWifiSsid').val());
			var password = $box.find('.ntkWifiPassword').val();
			var newHost = $.trim($box.find('.ntkWifiHost').val()).toLowerCase().replace(/\.local$/, '');
			var error = !newSsid ? 'Type the WiFi network\'s name.' :
				(!password && !had) ? 'Type the WiFi password.' :
				!/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(newHost) ? 'A board name has letters, numbers and dashes only.' : '';
			if(error) { $box.find('.ntkWifiError').text(error); return; }
			// A new name that another device already answers to: say so
			// once, with a free one to use. The board's own name (it may
			// be on WiFi right now) isn't checked.
			if(newHost !== (had ? host : null) && newHost !== allowedName) {
				$box.find('input, button').prop('disabled', true);
				$box.find('.ntkWifiError').text('Checking that ' + newHost + '.local is free…');
				return api.nameInUse(newHost, 4000).then(function(address) {
					$box.find('input, button').prop('disabled', false);
					if(!address) {
						allowedName = newHost;
						$box.find('.ntkWifiError').text('');
						$box.find('.ntkWifiSave').trigger('click');
						return;
					}
					return freeName(newHost).then(function(free) {
						allowedName = newHost;
						$box.find('.ntkWifiSave').text('Save Anyway');
						$box.find('.ntkWifiError').text(newHost + '.local is already on your network (' + address + '). Two devices with one name get mixed up' +
							(free ? ': try ' + free + '.' : '.') + ' Or click Save Anyway.');
					});
				});
			}
			var t = text || '';
			var base = t ? Promise.resolve(t) : api.exampleSettings();
			$box.find('input, button').prop('disabled', true);
			running = true;
			base.then(function(t2) {
				t2 = tomlSet(t2, 'NTK_WIFI_SSID', newSsid);
				if(password || !had) { t2 = tomlSet(t2, 'NTK_WIFI_PASSWORD', password); }
				t2 = tomlSet(t2, 'NTK_MDNS_HOSTNAME', newHost);
				var s = step('Saving the WiFi settings…');
				return io.write(t2).then(function() {
					s.done('WiFi settings saved: ' + newSsid + ', ' + newHost + '.local.');
					running = false;
					$box.remove();
					$panel().find('.ntkBoardSetupGo').show();
					return watchBoard(newHost);
				});
			}).catch(function(err) {
				running = false;
				$box.find('input, button').prop('disabled', false);
				$box.find('.ntkWifiError').text('Not saved: ' + (err.message || err));
			});
		});
	}

	// The next name in the series nobody answers to: ntk-01 taken gives
	// ntk-02 if that's free. Tries a few; null if none was free.
	function freeName(name) {
		var m = /^(.*?)(\d+)$/.exec(name);
		if(!m) { return Promise.resolve(null); }
		var width = m[2].length;
		var tryN = function(n, left) {
			if(left === 0) { return Promise.resolve(null); }
			var candidate = m[1] + String(n).padStart(width, '0');
			return api.nameInUse(candidate, 3000).then(function(address) {
				return address ? tryN(n + 1, left - 1) : candidate;
			});
		};
		return tryN(parseInt(m[2], 10) + 1, 5);
	}

	// Waits for the board to answer on WiFi, then offers Use This Board.
	function watchBoard(host) {
		var s = step('Waiting for ' + host + '.local to join WiFi…');
		return api.findBoard(host, 90000).then(function(address) {
			if(!$panel().length) { return; }
			if(!address) {
				s.fail(host + '.local didn\'t answer within 90 seconds. Check the network name and password (Change WiFi), that the network is 2.4 GHz, and that this computer is on it.');
				return;
			}
			s.done(host + '.local is on WiFi (' + address + ').');
			var $use = $('<button type="button" class="ntkUpdateDownload ntkBoardSetupUse">Use This Board</button>');
			$panel().find('.ntkBoardSetupGo').before($use).removeClass('ntkUpdateDownload').addClass('ntkUpdateLater');
			$use.on('click', function() {
				useBoard(host + '.local');
				close();
			});
		});
	}

	// Points NTK's Device setting (the toolbar's Add Widgets panel) at the
	// board, as if typed there; new widgets then use it.
	function useBoard(server) {
		var $type = $('.defaultDeviceType');
		if($type.length && $type.val() !== 'network') { $type.val('network').trigger('change'); }
		$('.defaultDevicePortInput').val(3030).trigger('change');
		$('.defaultDeviceAddress').val(server).trigger('change');
	}

	return { open: open, close: close };
});
