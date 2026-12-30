module.exports = function(five) {
	var pollIntervalMod = 1;

	// Custom sysex extension (not part of the Firmata spec) matching
	// firmware/xiao-esp32-circuitpython-firmata/firmata_server.py's
	// constants of the same name byte-for-byte - lets a GroveIn
	// widget subscribe to an I2C sensor the firmware already knows how
	// to read (see that file's module docstring for why this exists
	// instead of a generic I2C passthrough).
	var GROVE_SENSOR_REQUEST = 0x01;
	var GROVE_SENSOR_REPLY = 0x02;
	var GROVE_SUBSCRIBE = 1;
	var GROVE_UNSUBSCRIBE = 2;
	var GROVE_READINGS = 1;
	var GROVE_STATUS = 2;

	// Rotary encoders - the standard ConfigurableFirmata EncoderFirmata
	// sysex (see firmata_server.py's ENCODER_DATA comment for the wire
	// format). The Encoder widget uses its pin A index as the encoder
	// number, so it's unique per device by construction, and its
	// position lands on field "enc-<number>".
	var ENCODER_DATA = 0x61;
	var ENCODER_ATTACH = 0x00;
	var ENCODER_REPORT_AUTO = 0x04;

	// Push/pull the whole standalone patch over this same live connection
	// (see plans/standalone-patch-export.md's "Push/Pull standalone
	// patch" section) - byte-for-byte match to firmata_server.py's
	// constants of the same name.
	var PUSH_PATCH_REQUEST = 0x05;
	var PUSH_PATCH_REPLY = 0x06;
	var PULL_PATCH_REQUEST = 0x07;
	var PULL_PATCH_REPLY = 0x08;
	var PUSH_PATCH_OK = 1;
	var PUSH_PATCH_ERROR = 2;
	var PULL_PATCH_FOUND = 1;
	var PULL_PATCH_NONE = 2;
	// For telling the device to re-read standalone_patch.json after it
	// was written some OTHER way than a normal push over this
	// connection - specifically the local-CIRCUITPY-mount fallback
	// below, which writes the file directly through the host
	// filesystem with no signal to the device at all otherwise. Empty
	// payload. Byte-for-byte match to firmata_server.py's constants of
	// the same name. Added 2026-09-25 alongside making the device's own
	// push handling reload in place instead of rebooting.
	var RELOAD_STANDALONE_REQUEST = 0x09;
	var RELOAD_STANDALONE_REPLY = 0x0A;
	var RELOAD_STANDALONE_OK = 1;
	var RELOAD_STANDALONE_ERROR = 2;
	// Display widget's three composed OLED lines - byte-for-byte match
	// to firmata_server.py's constant of the same name. Host -> device
	// only, no reply (see that file's own comment for why).
	var DISPLAY_TEXT_REQUEST = 0x0B;
	// NeoPixel widget's config message (pin/pixel count/format/mode/
	// speed/color/brightness/vu-level) - byte-for-byte match to
	// firmata_server.py's constant of the same name. Host -> device
	// only, no reply (same low-stakes rationale DISPLAY_TEXT_REQUEST's
	// own comment already gives).
	var NEOPIXEL_REQUEST = 0x0E;
	// Generous enough to cover a hardwareModel created on demand for
	// this exact call (see nlMultiClientSync.js's create-if-missing
	// fallback, added 2026-09-23 for Push/Pull without a widget already
	// wired up) going through a full connection from scratch - not just
	// the TCP handshake, but firmata-io's own "ready" event, which
	// FirmataServer.on_connect() (firmata_server.py) deliberately
	// doesn't rush: it relies on firmata-io's own 5-second "haven't
	// heard a version yet" fallback timer to kick off the handshake at
	// all (see that function's own comment for why - answering
	// immediately breaks "ready" from ever firing). Real WiFi/TCP
	// latency stacks on top of that 5s floor. 8000ms was too tight for
	// this cold-start case - hands-on testing 2026-09-23 timed out a
	// Pull from a clean canvas (no widget already connected) that would
	// have succeeded with a few more seconds. Doesn't affect the common
	// case (an already-connected widget) - self.connected is already
	// true there, so trySend() below fires on the very next tick either way.
	var PUSH_PULL_TIMEOUT_MS = 15000;

	// Reverse of firmata_server.py's _encode_sysex_string: each raw byte
	// as two 7-bit sysex bytes (low 7 bits, then the 8th bit alone).
	function encodeSysexString(s) {
		var bytes = Buffer.from(s, 'utf8');
		var data = [];
		for(var i = 0; i < bytes.length; i++) {
			data.push(bytes[i] & 0x7F);
			data.push((bytes[i] >> 7) & 0x7F);
		}
		return data;
	}

	function decodeSysexString(data) {
		var bytes = [];
		for(var i = 0; i + 1 < data.length; i += 2) {
			bytes.push((data[i] | (data[i + 1] << 7)) & 0xFF);
		}
		return Buffer.from(bytes).toString('utf8');
	}

	// Push/Pull's local-mount fallback (macOS only for now - see
	// plans/standalone-patch-export.md). CircuitPython's filesystem is
	// writable from the host computer by default and read-only from
	// code running ON the board - the OPPOSITE of what the sysex round-
	// trip path above needs (that writes standalone_patch.json from
	// device code, which only works if boot.py has remounted for code
	// write access, permanently giving up Finder/drag-and-drop editing
	// of the CIRCUITPY drive the whole time it's plugged in). When the
	// board's CIRCUITPY volume happens to also be mounted locally (i.e.
	// it's USB-tethered to the same computer running NTK, the normal
	// dev/testing setup), reading/writing standalone_patch.json directly
	// through the host filesystem needs NONE of that - it uses exactly
	// the write access CircuitPython already grants the host by default,
	// so a board can stay in its default (Finder-writable) state and
	// Push/Pull still both work. Falls back to the network sysex path
	// below when no local mount is found (the real "board deployed on
	// WiFi only, no USB cable" scenario this feature was originally
	// built for).
	//
	// Deliberately does NOT try to match the mounted volume to a
	// specific device (by IP, serial number, etc.) - just checks for
	// ANY mounted CIRCUITPY volume with a real CircuitPython boot_out.txt
	// marker. Fine for the single-board-at-a-time dev/testing case this
	// was built for (2026-09-25); would pick the wrong board if more
	// than one CircuitPython device were mounted locally at once - a
	// known limitation, not a hidden one.
	// Must match the firmware's _SAVE_AFTER_RESTART_KEY - see pushPatch().
	var SAVE_AFTER_RESTART_KEY = '__ntkSaveAfterRestart';

	var LOCAL_CIRCUITPY_PATH = '/Volumes/CIRCUITPY';
	var LOCAL_CIRCUITPY_PATCH_FILE = LOCAL_CIRCUITPY_PATH + '/standalone_patch.json';

	function findLocalCircuitpyMount() {
		if(process.platform !== 'darwin') return null;
		var fs = require('fs');
		try {
			fs.accessSync(LOCAL_CIRCUITPY_PATH + '/boot_out.txt', fs.constants.R_OK);
			return LOCAL_CIRCUITPY_PATH;
		}
		catch(e) {
			return null;
		}
	}

	// pushPatch needs WRITE access specifically, which findLocalCircuitpyMount
	// above does NOT guarantee - CircuitPython's own boot.py (see
	// firmware/xiao-esp32-circuitpython-firmata/boot.py) can remount
	// the filesystem for CODE write access instead of host write access
	// (its default, needed for the original network sysex push path to
	// work at all), which makes the mount READ-ONLY from here despite
	// being present and readable. Found 2026-09-25 immediately after
	// building the fallback above: a push attempt failed with EROFS
	// because the board's boot.py had done exactly that. Checking write
	// access up front lets pushPatch correctly fall through to the
	// network path in that case, instead of failing outright.
	function findWritableLocalCircuitpyMount() {
		var mount = findLocalCircuitpyMount();
		if(!mount) return null;
		var fs = require('fs');
		try {
			fs.accessSync(mount, fs.constants.W_OK);
			return mount;
		}
		catch(e) {
			return null;
		}
	}

	// Decodes one of firmware's 3x-7-bit-byte, x100 fixed-point Grove
	// sensor values (see _encode_grove_value in firmata_server.py) back
	// into a float - the reverse of that exact encoding.
	function decodeGroveValue(b0, b1, b2) {
		var raw = (b0 & 0x7F) | ((b1 & 0x7F) << 7) | ((b2 & 0x7F) << 14);
		if(raw & 0x100000) {
			raw -= 0x200000; // sign-extend from a 21-bit two's complement field
		}
		return raw / 100;
	}

	var StandardFirmataModel = {
		addDefaultPins: function addDefaultPins() {
			// This instance, captured in a closure variable. Callbacks must
			// use it rather than a shared/module-level variable: with two
			// boards in one patch, a shared one points at whichever board
			// connected last, and this board's readings land on the other.
			var boundModel = this;
			// firmata-io keeps ONE sysexResponse handler per command byte
			// for every board in the process (Firmata.SYSEX_RESPONSE is
			// class-level), and calls it with the board the reply came
			// from as `this`. So the handlers below must find their model
			// from that board, not from this closure: the closure is
			// whichever connection registered last - with two boards, the
			// other board; after a board drops and reconnects, possibly a
			// discarded connection, so readings went nowhere (found
			// 2026-12-09: a GroveIn on ntk-01 showed nothing after the
			// board recovered, though the board was sending readings).
			this.board.io.ntkModel = this;
			// Store all pin mode mappings (string -> integer)
			this.PINMODES = this.board.io.MODES;

			var pollFreq = 100;

			for(var index in this.board.pins) {
				var reportedPin = this.board.pins[index];
				// "Has an analog channel" and "can be a digital/PWM/servo
				// output" used to be treated as mutually exclusive here -
				// true on classic Arduino (A0-A5 genuinely can't be
				// outputs there), but not on this project's own
				// CircuitPython firmware, which deliberately makes D0-D5
				// dual-purpose (same physical pins as A0-A5 - see that
				// firmware's README pin table). A pin like D1 having an
				// analog channel meant it was only ever added to `inputs`,
				// never `outputs` - so a Servo/AnalogOut/DigitalOut widget
				// on D1 failed silently with setIOMode's "pin D1 was never
				// reported by this device" (a real bug, not a hardware or
				// wiring problem). Register both; `supportedModes` (learned
				// from the CAPABILITY_QUERY response, checked in
				// setHardwarePin/setIOMode) is what actually gates which
				// modes are usable, so this is harmless for a classic
				// board's genuinely input-only analog pins.
				if(reportedPin.analogChannel < 127) {
					var sensor = new five.Sensor({
						pin: "A"+reportedPin.analogChannel,
						freq: pollFreq,
						// Without an explicit board, johnny-five's Board.mount()
						// hands every Sensor boards[0] - the FIRST board ever
						// created - so a second device's sensors would poll the
						// first (often dead) board. Pin it to this model's board.
						board: this.board,
					});

					sensor.scale([0, 1023]).on("data", function() {
						boundModel.set("A"+this.pin, Math.floor(this.value));
					});

					this.inputs["A"+reportedPin.analogChannel] = {pin: sensor, value: 0};
				}
				this.outputs["D"+index] = {pin: reportedPin, value: 0, supportedModes: reportedPin.supportedModes};
			}

			// Firmata.SYSEX_RESPONSE (inside firmata-io) is a class-level
			// registry shared across every Board instance, not per-board -
			// addDefaultPins() runs again on every reconnect against a
			// brand new Board, so without clearing first, sysexResponse()
			// below throws "already registered" on the second connection
			// onward.
			this.board.io.clearSysexResponse(GROVE_SENSOR_REPLY);
			this.board.io.sysexResponse(GROVE_SENSOR_REPLY, function(data) {
				var boundModel = this && this.ntkModel;   // the board this reply came from (see above)
				if(!boundModel) { return; }   // a closed connection (NetworkModel's close)
				var subType = data[0];
				var sensorId = data[1] | (data[2] << 7);

				if(subType === GROVE_READINGS) {
					var readingCount = data[3];
					for(var i = 0; i < readingCount; i++) {
						var offset = 4 + i * 3;
						var value = decodeGroveValue(data[offset], data[offset + 1], data[offset + 2]);
						// Numeric reading index, not a name - the catalog
						// entry on the client side (sensorCatalog.js) is
						// what maps index -> a human label/outlet.
						var field = "grove-" + sensorId + "-" + i;

						boundModel.inputs[field] = {value: value};
						boundModel.emit('change', {field: field, value: value});
					}
				}
				else if(subType === GROVE_STATUS) {
					var field = "grove-" + sensorId + "-status";
					boundModel.inputs[field] = {value: data[3]};
					boundModel.emit('change', {field: field, value: data[3]});
				}
			});

			// One or more 5-byte position groups per message (one per
			// encoder when the device reports them all at once).
			this.board.io.clearSysexResponse(ENCODER_DATA);
			this.board.io.sysexResponse(ENCODER_DATA, function(data) {
				var boundModel = this && this.ntkModel;   // the board this reply came from (see above)
				if(!boundModel) { return; }   // a closed connection (NetworkModel's close)
				for(var offset = 0; offset + 4 < data.length; offset += 5) {
					var encNum = data[offset] & 0x3F;
					var magnitude = (data[offset + 1] & 0x7F) | ((data[offset + 2] & 0x7F) << 7) |
						((data[offset + 3] & 0x7F) << 14) | ((data[offset + 4] & 0x7F) << 21);
					var position = (data[offset] & 0x40) ? -magnitude : magnitude;
					var field = "enc-" + encNum;

					boundModel.inputs[field] = {value: position};
					boundModel.emit('change', {field: field, value: position});
				}
			});

			// The firmware reports an encoder it couldn't start (e.g. a
			// pin pair rotaryio rejects) as a standard STRING_DATA
			// message - surfaced on "enc-<number>-error" so the widget
			// can show it instead of sitting on "waiting".
			this.board.io.on('string', function(text) {
				var match = /^ENCODER_ERROR (\d+) ?(.*)$/.exec(text);
				if(match) {
					var field = "enc-" + match[1] + "-error";
					boundModel.inputs[field] = {value: match[2] || 'error'};
					boundModel.emit('change', {field: field, value: match[2] || 'error'});
				}
			});

			// Push/pull are one-shot request/reply, not an ongoing
			// stream like Grove above - pushPatch()/pullPatch() stash a
			// callback on the model instance right before sending, and
			// these handlers (registered once here, same reconnect-safe
			// clear-then-register pattern) route the reply to whichever
			// one is currently pending, then clear it. A reply with
			// nothing pending is ignored (e.g. a stray/duplicate).
			this.board.io.clearSysexResponse(PUSH_PATCH_REPLY);
			this.board.io.sysexResponse(PUSH_PATCH_REPLY, function(data) {
				var boundModel = this && this.ntkModel;   // the board this reply came from (see above)
				if(!boundModel) { return; }   // a closed connection (NetworkModel's close)
				var callback = boundModel._pendingPushPatchCallback;
				if(!callback) return;
				boundModel._pendingPushPatchCallback = null;
				var ok = data[0] === PUSH_PATCH_OK;
				var errorMessage = ok ? '' : decodeSysexString(data.slice(1));
				callback(ok, errorMessage);
			});

			this.board.io.clearSysexResponse(PULL_PATCH_REPLY);
			this.board.io.sysexResponse(PULL_PATCH_REPLY, function(data) {
				var boundModel = this && this.ntkModel;   // the board this reply came from (see above)
				if(!boundModel) { return; }   // a closed connection (NetworkModel's close)
				var callback = boundModel._pendingPullPatchCallback;
				if(!callback) return;
				boundModel._pendingPullPatchCallback = null;
				var found = data[0] === PULL_PATCH_FOUND;
				callback(found ? decodeSysexString(data.slice(1)) : null);
			});

			// Best-effort, not request/reply-tracked like push/pull above -
			// by the time requestStandaloneReload() sends this, the local
			// write it followed has ALREADY succeeded (the file is on
			// disk), so there's no user-facing outcome left riding on
			// whether the device actually receives/acts on this in time.
			// Just logged for visibility.
			this.board.io.clearSysexResponse(RELOAD_STANDALONE_REPLY);
			this.board.io.sysexResponse(RELOAD_STANDALONE_REPLY, function(data) {
				var boundModel = this && this.ntkModel;   // the board this reply came from (see above)
				if(!boundModel) { return; }   // a closed connection (NetworkModel's close)
				var ok = data[0] === RELOAD_STANDALONE_OK;
				if(ok) {
					console.log('[Push] device confirmed reload of the newly-pushed standalone patch');
				}
				else {
					console.log('[Push] device failed to reload the newly-pushed standalone patch:', decodeSysexString(data.slice(1)));
				}
			});
		},
		// Tells an already-connected device to re-read standalone_patch.json
		// - see RELOAD_STANDALONE_REQUEST's own comment above for why this
		// exists (the local-CIRCUITPY-mount push fallback below has no
		// other way to make a just-written patch take effect without a
		// manual reset). A no-op if not currently connected - the file is
		// already written either way, so there's nothing to retry here;
		// the device picks it up on its own next natural reload path
		// (a client connect/disconnect cycle, or a manual reset).
		requestStandaloneReload: function requestStandaloneReload() {
			if(!this.connected) return;
			this.board.io.sysexCommand([RELOAD_STANDALONE_REQUEST]);
		},
		// Display widget's send path - genuinely not a pin write (see
		// DISPLAY_TEXT_REQUEST's own comment in firmata_server.py), so
		// it doesn't go through the generic sendDeviceModelUpdate/.set()
		// pin-write pipeline nlMultiClientSync.js otherwise uses; called
		// directly from there instead (see its client:sendDisplayText
		// handler). Retries every 500ms until connected, same shape as
		// set()'s own retry a few lines down and sendNeoPixelConfig's
		// identical fix just above - NOT the "no-op, the widget will
		// send again on its next model change" this used to claim: that
		// only holds if something keeps touching the model after the
		// connection completes, which isn't true for a Display widget
		// whose lines settled before the connection finished (e.g.
		// static text, checkbox flipped once).
		sendDisplayText: function sendDisplayText(lines) {
			var self = this;
			if(!this.board || !this.connected) {
				setTimeout(function() { self.sendDisplayText(lines); }, 500);
				return;
			}
			this.board.io.sysexCommand([DISPLAY_TEXT_REQUEST].concat(encodeSysexString(JSON.stringify(lines))));
		},
		// NeoPixel widget's send path - same non-pin-write shape as
		// sendDisplayText above (called directly from
		// nlMultiClientSync.js's client:sendNeoPixelConfig handler, not
		// through the generic sendDeviceModelUpdate/.set() pipeline).
		// config.pin arrives as NTK's usual "D7"-style name - stripped
		// to the raw Firmata pin index the firmware's pins.py/PIN_TABLE
		// uses, same convention/regex as the GroveIn "needs_pin"
		// case above (setIOMode's extraOptions.pin handling).
		//
		// UNLIKE sendDisplayText, this retries every 500ms until
		// connected, same shape as set()'s own retry a few lines down -
		// found hands-on 2026-10-01: enableDevice() fires the instant
		// the active checkbox is turned on, which is well before the
		// TCP+Firmata handshake to a freshly-mapped device actually
		// completes. sendDisplayText's "no-op, the widget will send
		// again on its next model change" reasoning doesn't hold for a
		// config that isn't still changing (default pin/color/mode,
		// checkbox flipped once) - there's no later trigger to resend
		// it, so the very first config silently never arrived. Real bug,
		// not a device-side problem - caught via "connects fine, strip
		// never lights up."
		sendNeoPixelConfig: function sendNeoPixelConfig(config) {
			var self = this;
			if(!this.board || !this.connected) {
				setTimeout(function() { self.sendNeoPixelConfig(config); }, 500);
				return;
			}
			var wirePin = parseInt(String(config.pin).replace(/^D/i, ''), 10);
			var wireConfig = Object.assign({}, config, {pin: isNaN(wirePin) ? -1 : wirePin});
			this.board.io.sysexCommand([NEOPIXEL_REQUEST].concat(encodeSysexString(JSON.stringify(wireConfig))));
		},
		pushPatch: function pushPatch(patchJson, callback) {
			// Network path is tried FIRST, matching boot.py's own default
			// (host-writable, so Finder/Thonny drag-and-drop keeps
			// working) - the local-mount write below is a FALLBACK for
			// when that default means the device itself can't write its
			// own file (EROFS), not the primary path. See boot.py's own
			// comment for the fuller reasoning (2026-09-25: an earlier
			// version of this had the priority backwards, which meant
			// Push only worked by permanently sacrificing Finder access
			// to the CIRCUITPY drive).
			var self = this;
			this._pushPatchOverNetwork(patchJson, function(ok, errorMessage) {
				if(ok) {
					callback(true, errorMessage);
					return;
				}
				var mount = findWritableLocalCircuitpyMount();
				if(!mount) {
					// The board couldn't save the patch (a computer other
					// than this one has its CIRCUITPY drive) but is
					// running it from memory - see the firmware's
					// _handle_push_patch_request. That's a push that
					// worked, with a caveat the user needs to hear, not a
					// failure. The NOT_SAVED prefix is what Patcher.js's
					// onPushPatchResult looks for.
					//
					// And if the board says it CAN save across a restart
					// (it stashes the patch in non-volatile memory,
					// restarts with its filesystem writable-from-code,
					// writes the file, and restarts back to normal),
					// ask for that by sending the same patch again with
					// SAVE_AFTER_RESTART_KEY set. This is the normal path
					// for a board running on its own power: CircuitPython
					// keeps the filesystem read-only to the board's own
					// code unless it's remounted at boot.
					if(/can save after restart/.test(errorMessage || '')) {
						var marked;
						try {
							marked = JSON.parse(patchJson);
							marked[SAVE_AFTER_RESTART_KEY] = true;
						}
						catch(markErr) { marked = null; }
						if(marked) {
							self._pushPatchOverNetwork(JSON.stringify(marked), function(ok2, errorMessage2) {
								if(ok2) {
									console.log('pushPatch: device is restarting to save the patch itself');
									callback(true, 'SAVED_AFTER_RESTART');
								}
								else if(/running from memory, not saved/.test(errorMessage2 || '')) {
									callback(true, 'NOT_SAVED');
								}
								else {
									callback(false, errorMessage2);
								}
							});
							return;
						}
					}
					if(/running from memory, not saved/.test(errorMessage || '')) {
						var tooLarge = /too large to save without USB[^)]*/.exec(errorMessage);
						callback(true, tooLarge ? 'NOT_SAVED: ' + tooLarge[0] : 'NOT_SAVED');
						return;
					}
					callback(false, errorMessage);
					return;
				}
				var fs = require('fs');
				try {
					// An empty-widgets patch is a deliberate ERASE (see
					// ntk_firmata_main.py's _handle_push_patch_request,
					// which this fallback otherwise mirrors) - deletes
					// the file instead of writing valid-but-inert empty
					// JSON to it, so the device's _standalone genuinely
					// becomes None (reports "Waiting") rather than a
					// technically-loaded-but-empty patch (reports
					// "Standalone"). Real bug, hardware-verified
					// 2026-09-30: this fallback used to write the empty
					// patch JSON unconditionally, same as any other
					// push, silently breaking that distinction whenever
					// an erase happened to hit this fallback (which it
					// does by default - EROFS is this board's normal,
					// expected state, not an edge case).
					var parsedForErase;
					try { parsedForErase = JSON.parse(patchJson); } catch(parseErr) { parsedForErase = null; }
					var isErase = parsedForErase && (!parsedForErase.widgets || parsedForErase.widgets.length === 0);

					if(isErase) {
						try {
							fs.unlinkSync(LOCAL_CIRCUITPY_PATCH_FILE);
							console.log('pushPatch: network path failed (' + errorMessage + ') - erased', LOCAL_CIRCUITPY_PATCH_FILE, 'via local CIRCUITPY mount instead');
						}
						catch(unlinkErr) {
							if(unlinkErr.code !== 'ENOENT') { throw unlinkErr; }
							console.log('pushPatch: erase requested via local CIRCUITPY mount, but no patch file was there to remove');
						}
					}
					else {
						// writeFileSync alone only guarantees the write()
						// syscall returned, not that a USB-MSC-mounted FAT
						// volume has actually flushed it to the device's own
						// flash - found 2026-09-25 via hands-on testing: the
						// device's reload (triggered by requestStandaloneReload
						// below, sent immediately after) read a stale/
						// incomplete file and rejected it with "syntax error
						// in JSON". Opening the same path again and calling
						// fsync() on it forces that flush before the reload
						// signal goes out.
						var fd = fs.openSync(LOCAL_CIRCUITPY_PATCH_FILE, 'w');
						fs.writeSync(fd, patchJson);
						fs.fsyncSync(fd);
						fs.closeSync(fd);
						console.log('pushPatch: network path failed (' + errorMessage + ') - wrote', LOCAL_CIRCUITPY_PATCH_FILE, 'via local CIRCUITPY mount instead');
					}
					// The write/erase succeeded either way (the file's
					// state on disk is now correct), so the user-facing
					// callback fires now regardless of whether this
					// signal actually lands - see requestStandaloneReload's
					// own comment.
					self.requestStandaloneReload();
					callback(true, '');
				}
				catch(e) {
					callback(false, 'Network push failed (' + errorMessage + '), and the local CIRCUITPY fallback also failed: ' + e.message);
				}
			});
		},
		_pushPatchOverNetwork: function _pushPatchOverNetwork(patchJson, callback) {
			if(this._pendingPushPatchCallback) {
				callback(false, 'A push or pull is already in progress on this device.');
				return;
			}
			var self = this;
			// wrappedCallback (not the raw callback) is what actually
			// gets stored below - comparing against that same reference
			// here, not the raw callback, is what makes this timeout's
			// staleness check meaningful. Comparing against `callback`
			// itself (an earlier version of this code's real bug, found
			// via hands-on testing 2026-09-23: pullPatch's equivalent
			// timeout silently never fired, since _pendingPullPatchCallback
			// was reassigned to a wrapper immediately after being set to
			// the raw callback - the two were never `===` again, so this
			// guard always returned early) would mean a lost reply
			// leaves _pendingPushPatchCallback stuck set forever, with
			// no timeout error ever surfacing - just a silently hung UI
			// action and "already in progress" on any later attempt.
			var wrappedCallback = function(ok, errorMessage) {
				clearTimeout(timeoutID);
				callback(ok, errorMessage);
			};
			var timeoutID = setTimeout(function() {
				if(self._pendingPushPatchCallback !== wrappedCallback) return;
				self._pendingPushPatchCallback = null;
				callback(false, 'No response from the device (timed out).');
			}, PUSH_PULL_TIMEOUT_MS);
			this._pendingPushPatchCallback = wrappedCallback;

			// A hardwareModel created on demand for this call (see
			// nlMultiClientSync.js's client:pushPatchToDevice - same
			// create-if-missing fallback client:changeIOMode already
			// uses) won't be connected yet the instant it's constructed -
			// retry until it is, same pattern setIOMode already uses
			// below. Deliberately NOT re-arming the pending callback/
			// timeout on each retry - PUSH_PULL_TIMEOUT_MS above already
			// covers the whole operation, connection time included.
			var trySend = function() {
				// Bail out once this operation is no longer the current
				// pending one - either the timeout above already fired,
				// or (shouldn't happen given the "already in progress"
				// guard at the top) something else claimed the slot.
				// Without this, a device that never actually connects
				// leaves this retrying forever in the background, long
				// after the timeout's own error already reached the user.
				if(self._pendingPushPatchCallback !== wrappedCallback) return;
				if(!self.connected) {
					setTimeout(trySend, 500);
					return;
				}
				self.board.io.sysexCommand([PUSH_PATCH_REQUEST].concat(encodeSysexString(patchJson)));
			};
			trySend();
		},
		pullPatch: function pullPatch(callback) {
			// Network path first, same priority reasoning as pushPatch
			// above - only fall back to a local read on a genuine
			// network FAILURE (timeout, no connection), not on a
			// legitimate "nothing pushed to this board yet" result
			// (patchJson null with no error), which just passes through
			// as-is.
			this._pullPatchOverNetwork(function(patchJson, errorMessage) {
				if(!errorMessage) {
					callback(patchJson, errorMessage);
					return;
				}
				var mount = findLocalCircuitpyMount();
				if(!mount) {
					callback(patchJson, errorMessage);
					return;
				}
				var fs = require('fs');
				try {
					var localPatchJson = fs.readFileSync(LOCAL_CIRCUITPY_PATCH_FILE, 'utf8');
					console.log('pullPatch: network path failed (' + errorMessage + ') - read', LOCAL_CIRCUITPY_PATCH_FILE, 'via local CIRCUITPY mount instead');
					callback(localPatchJson, null);
				}
				catch(e) {
					// ENOENT (no standalone patch saved yet) is the normal
					// "nothing pushed to this board yet" case, not an
					// error - matches PULL_PATCH_NONE's own non-error
					// semantics in the network path. Anything else
					// (permissions, a real I/O error) IS reported, along
					// with the original network failure that led here.
					if(e.code === 'ENOENT') {
						callback(null, null);
					}
					else {
						callback(null, 'Network pull failed (' + errorMessage + '), and the local CIRCUITPY fallback also failed: ' + e.message);
					}
				}
			});
		},
		_pullPatchOverNetwork: function _pullPatchOverNetwork(callback) {
			if(this._pendingPullPatchCallback) {
				callback(null, 'A push or pull is already in progress on this device.');
				return;
			}
			var self = this;
			// See pushPatch's identical comment above - same bug, same fix.
			var wrappedCallback = function(patchJson) {
				clearTimeout(timeoutID);
				callback(patchJson, null);
			};
			var timeoutID = setTimeout(function() {
				if(self._pendingPullPatchCallback !== wrappedCallback) return;
				self._pendingPullPatchCallback = null;
				callback(null, 'No response from the device (timed out).');
			}, PUSH_PULL_TIMEOUT_MS);
			this._pendingPullPatchCallback = wrappedCallback;

			// See pushPatch's identical comment above (both comments -
			// the retry pattern and why it has to check the pending
			// callback reference before each retry).
			var trySend = function() {
				if(self._pendingPullPatchCallback !== wrappedCallback) return;
				if(!self.connected) {
					setTimeout(trySend, 500);
					return;
				}
				self.board.io.sysexCommand([PULL_PATCH_REQUEST]);
			};
			trySend();
		},
		get: function(field) {
			field = field.toUpperCase();
			return this.inputs[field].value;
		},
		set: function(field, value, modeRequested) {
			field = field.toUpperCase();
			value = parseInt(value, 10);


			if(!this.connected) {
				var self = this;
				setTimeout(function() {
					self.set(field, value, modeRequested);
				}, 500);
			}
			else {
				field = this.resolvePin(field);
			}
			if(this.inputs[field] != undefined) {

				if(parseInt(this.inputs[field].value, 10) !== parseInt( value, 10 )) {
					this.inputs[field].value = value;
					this.emit('change', {field: field, value: this.inputs[field].value});
				}
			}
			else if(this.outputs[field] !== undefined) {
				if( (modeRequested !== undefined) || parseInt(this.outputs[field].value,10) !== parseInt(value,10)) {
					this.outputs[field].value = value;

					if(this.connected) {
						this.setHardwarePin(field, value, modeRequested);
					}
				}
			}

			return this;
		},
		/**
		 * resolvePin - the pin name "LED" means the board's own LED, so
		 * one patch blinks on any board (Phil, 2026-12-21): the pin the
		 * firmware names ("[led D24]" after its name, NetworkModel.js),
		 * else D11 for a network board (the XIAO's) or D13 over Serial.
		 */
		resolvePin: function(field) {
			var up = String(field).toUpperCase();
			if(up !== 'LED') { return up; }
			return this.ledPin || this.defaultLedPin || 'D13';
		},
		/**
		 * releaseOutputPin - NTK has stopped driving this pin (its widget
		 * moved to another pin, was unticked or removed, or the patch was
		 * cleared): switch it off. A digital or PWM output is driven low;
		 * a servo is left where it is (0 would swing it to an end), and
		 * an input or a pin never used is left alone. The pin keeps its
		 * mode - switching it to INPUT could fight the firmware's status
		 * light on the board LED pin. Found 2026-12-30: an LED on D7
		 * stayed lit after Clear until the board restarted.
		 *
		 * @param {string} field pin name, e.g. "D7" or "LED"
		 * @return {boolean} whether a pin was switched off
		 */
		releaseOutputPin: function(field) {
			if(!this.connected || !this.board || !this.board.io) { return false; }
			var pin = this.resolvePin(field);
			var output = this.outputs[pin];
			if(!output || !output.pin) { return false; }
			var mode = output.pin.mode;
			if(output.pin.board !== undefined && output.pin.board.pins && output.pin.board.pins[output.pin.pin]) {
				mode = output.pin.board.pins[output.pin.pin].mode;
			}
			var hardwarePin = parseInt(pin.substr(1), 10);
			if(isNaN(hardwarePin)) { return false; }
			try {
				if(mode === this.PINMODES.PWM) {
					this.board.io.analogWrite(hardwarePin, 0);
				}
				else if(mode === this.PINMODES.OUTPUT) {
					this.board.io.digitalWrite(hardwarePin, this.board.io.LOW);
				}
				else {
					return false;
				}
			} catch (e) {
				console.log('[Hardware] releaseOutputPin', pin, 'failed:', e.message);
				return false;
			}
			output.value = 0;
			console.log('[Hardware] released', pin, '- driven low');
			return true;
		},
		/**
		 * releaseAllOutputPins - releaseOutputPin for every pin, before the
		 * connection to the board is closed.
		 */
		releaseAllOutputPins: function() {
			var released = 0;
			for(var pin in this.outputs) {
				if(this.releaseOutputPin(pin)) { released++; }
			}
			return released;
		},
		/**
		 * canDim - does the board say this output pin can do PWM? False
		 * for a pin it reports without PWM (the Pico W's LED, on the
		 * WiFi chip - firmata_server.py's status_led_dimmable). True
		 * while the capabilities aren't known yet.
		 */
		canDim: function(field) {
			var output = this.outputs[String(field).toUpperCase()];
			if(!output || !output.supportedModes) { return true; }
			var pwm = this.PINMODES ? this.PINMODES.PWM : 3;
			for(var i = 0; i < output.supportedModes.length; i++) {
				if(output.supportedModes[i] == pwm) { return true; }
			}
			return false;
		},
		// Output pins the board reports without PWM: AnalogOut switches
		// these on and off (utils/BoardLed.js in the app).
		onOffPins: function() {
			var self = this;
			var pins = Object.keys(this.outputs).filter(function(field) { return !self.canDim(field); });
			if(pins.indexOf(this.resolvePin('LED')) !== -1) { pins.push('LED'); }
			return pins;
		},
		setHardwarePin: function(field, value, modeRequested) {
			field = field.toUpperCase();
			// AnalogOut on a pin that can't dim: switch it instead. The
			// app sends 0 or 255 for such a pin (AnalogOut.js).
			if(this.PINMODES && modeRequested == this.PINMODES.PWM && !this.canDim(field)) {
				modeRequested = this.PINMODES.OUTPUT;
			}

			var outputField = this.outputs[field],
				modeSupported = false;

			if(outputField && outputField.pin) {
				//var pinMode = outputField.pin.mode;
				var pinMode = modeRequested;

				// Check if this mode is supported on this pin
				for(var mode in this.outputs[field].supportedModes) {
					var supportedMode = this.outputs[field].supportedModes[mode];
					// TODO: Casts a string in "supportMode" to an int for loose comparison.
					if(supportedMode == pinMode) {
						modeSupported = true;

						// TODO: PROBLEM. SOmetimes this is undefined
						// TODO Update: Don't need this anymore since it is not set on each "set" command. So just let it go through since it is rare.
						//if(this.outputs[field].pin.board == undefined) {
							//var currentPinModeInteger = this.outputs[field].pin.mode;
						//}
						//else {
							//var currentPinModeInteger = this.outputs[field].pin.board.pins[this.outputs[field].pin.pin].mode;
						//}

						//if(parseInt(supportedMode,10) !== this.outputs[field].pin.mode) {
						//if(parseInt(supportedMode,10) !== currentPinModeInteger) {
							var PINMODESTRINGS = _.invert(this.PINMODES);
							this.setIOMode(field, PINMODESTRINGS[supportedMode] );
						//}
					}
				}


				// Doesn't even try if the pinmode is not supported.
				if(!modeSupported && (pinMode !== undefined) ) { return false; }
			}


			if(outputField !== undefined) {

				// If we don't have the pinmode from the front end, then grab what it was previously
				if(pinMode == undefined) {
					if(outputField.pin.board == undefined) {
						pinMode = outputField.pin.mode;
					}
					else {
						pinMode = outputField.pin.board.pins[outputField.pin.pin].mode;
					}
				}

				// Check which pinmode is set on the pin to detemine which method to call
				if(pinMode === this.PINMODES.PWM) {
					this.outputs[field].pin.brightness(value);
				}
				else if(pinMode === this.PINMODES.OUTPUT) {
					if(value >= 255) {
						this.outputs[field].pin.on();
					}
					else {
						this.outputs[field].pin.off();
					}
				}
				else if(pinMode === this.PINMODES.SERVO) {
					this.outputs[field].pin.to(value);
				}

				// For reference:
				//MODES:
				//{ INPUT: 0,
				//OUTPUT: 1,
				//ANALOG: 2,
				//PWM: 3,
				//SERVO: 4,
				//SHIFT: 5,
				//I2C: 6,
				//ONEWIRE: 7,
				//STEPPER: 8,
				//IGNORE: 127,
				//UNKOWN: 16 },

			}
		},
		setIOMode: function setPinMode(pin, mode, extraOptions) {
			pin = pin.toUpperCase();

			// The device connection (and the Firmata handshake after it)
			// can take several seconds - a request to switch a pin's mode
			// that arrives before then (e.g. DigitalIn's initial
			// INPUT-mode switch, sent right after the widget is created)
			// used to be silently dropped since there was no retry here,
			// unlike set()'s equivalent guard below. Retry until connected
			// instead of giving up.
			if(!this.connected) {
				var retryModel = this;
				// An instance that has been closed will never connect -
				// stop here instead of retrying every 500ms for the life
				// of the server. Loading a patch creates and discards a
				// couple of instances for the same device before one
				// sticks (see nlMultiClientSync.js's
				// pruneOrphanedHardwareModels), and a request that
				// arrived for one of the discarded ones is simply lost;
				// the widget that sent it has to ask again (GroveIn
				// does - see its subscribeSensor).
				if(retryModel._closing) { return; }
				// One waiting request per pin and mode, holding the
				// latest options. Each request used to keep its own retry
				// running, so a widget re-asking while the board was away
				// (Encoder re-attaches every 2 s while its connection is
				// down) had all of them sent the moment it connected - 50
				// "Client attached encoder" in a row after a board
				// reboot, each restarting the board's count (2026-11-20).
				var key = pin + ':' + mode;
				retryModel._pendingIOModes = retryModel._pendingIOModes || {};
				var pending = retryModel._pendingIOModes[key];
				if(pending) {
					pending.extraOptions = extraOptions;
					return;
				}
				pending = retryModel._pendingIOModes[key] = {extraOptions: extraOptions};
				var retry = function() {
					if(retryModel._closing) {
						delete retryModel._pendingIOModes[key];
						return;
					}
					if(!retryModel.connected) {
						setTimeout(retry, 500);
						return;
					}
					delete retryModel._pendingIOModes[key];
					retryModel.setIOMode(pin, mode, pending.extraOptions);
				};
				setTimeout(retry, 500);
				return;
			}

			// "LED" -> this board's LED pin, now that it's connected and
			// has said which one (resolvePin).
			pin = this.resolvePin(pin);
			if(mode === 'PWM' && !this.canDim(pin)) { mode = 'OUTPUT'; }

			if(mode === 'GROVE_SENSOR') {
				// Not a real pin - "pin" here is a GroveIn catalog id
				// (see firmware pins.py's GROVE_SENSOR_CATALOG), so none of
				// the outputs[pin]/supportedModes machinery below applies.
				var sensorId = parseInt(pin, 10);
				var message = [GROVE_SENSOR_REQUEST, GROVE_SUBSCRIBE, sensorId & 0x7F, (sensorId >> 7) & 0x7F];

				// A "needs_pin" sensor (e.g. DHT11 - not on the shared I2C
				// bus, so the firmware can't probe it, only the widget
				// knows which GPIO it's wired to) includes a 4th byte: the
				// Firmata pin index (see pins.py's PIN_TABLE) to read from.
				// extraOptions.pin arrives as NTK's usual "D6"-style pin
				// name (see DigitalIn's own pin field/StandardFirmataModel
				// .js's "D"+index convention in addDefaultPins) - strip the
				// "D" to get the raw index the firmware's self.pins[] uses.
				// Omitted entirely for I2C sensors, which don't need it.
				if(extraOptions && extraOptions.pin) {
					var pinIndex = parseInt(String(extraOptions.pin).replace(/^D/i, ''), 10);
					if(!isNaN(pinIndex)) {
						message.push(pinIndex & 0x7F);
					}
				}
				// A "needs_mode" sensor (e.g. TSL2561 - one I2C sensor
				// with several different readings, selected by the
				// widget's own mode dropdown rather than a physical
				// wiring choice) includes the same 4th byte instead, as a
				// small integer whose meaning is entirely up to that
				// sensor's own pins.py entry (see its needs_mode
				// handling). Named sensorMode, NOT mode - extraOptions IS
				// this whole hardwareSwitch payload (see nlMultiClientSync
				// .js's client:changeIOMode), and `mode` on it already
				// means the Firmata IO-mode string this function's own
				// `mode` parameter holds ('GROVE_SENSOR' here) - reusing
				// that name for a per-sensor value would collide with it.
				// Mutually exclusive with pin above - no sensor needs both
				// today. !== undefined (not a truthy check) since a
				// sensor's own mode 0 can be a real, meaningful selection,
				// not "unset".
				else if(extraOptions && extraOptions.sensorMode !== undefined) {
					var sensorModeValue = parseInt(extraOptions.sensorMode, 10);
					if(!isNaN(sensorModeValue)) {
						message.push(sensorModeValue & 0x7F);
					}
				}

				this.board.io.sysexCommand(message);
				return;
			}

			if(mode === 'ENCODER') {
				// "pin" is pin A ("D8"), extraOptions.pinB is pin B - both
				// stripped to raw Firmata pin indexes, same as the
				// GROVE_SENSOR needs_pin case above. Pin A's index doubles
				// as the encoder number (see ENCODER_DATA's comment).
				var pinA = parseInt(String(pin).replace(/^D/i, ''), 10);
				var pinB = parseInt(String(extraOptions && extraOptions.pinB).replace(/^D/i, ''), 10);
				if(isNaN(pinA) || isNaN(pinB) || pinA > 63) {
					console.log('setIOMode: bad encoder pins', pin, extraOptions && extraOptions.pinB);
					return;
				}
				this.board.io.sysexCommand([ENCODER_DATA, ENCODER_ATTACH, pinA, pinA, pinB]);
				// Real ConfigurableFirmata only streams positions with
				// auto-report on; NTK's firmware has it on already.
				this.board.io.sysexCommand([ENCODER_DATA, ENCODER_REPORT_AUTO, 1]);
				return;
			}

			if(this.outputs[pin] === undefined) {
				// A pin the device never reported (e.g. DigitalIn's D12
				// default on a board that only has D0-D10) - previously
				// this threw here uncaught (crashing the whole app) once
				// the retry above actually got a chance to run against a
				// connected board; nothing to switch modes on, so just
				// give up on this pin quietly instead.
				console.log('setIOMode: pin', pin, 'was never reported by this device - ignoring');
				return;
			}

			if(this.connected == true) {

				// Check if this mode is supported on this pin
				var modeSupported = false;

				var modeInt = this.PINMODES[mode];
				for(var supportedMode in this.outputs[pin].supportedModes) {
					if(this.outputs[pin].supportedModes[supportedMode] == modeInt) {
						modeSupported = true;
					}
				}

				// If we don't support this mode on this pin then immediately return
				if(!modeSupported && mode !== 4) { return false; }

				// Always immediately set an input to a Sensor. If it is already a sensor, then we are resetting it
				if(mode == 'INPUT') {
					var pinExists = (this.inputs[pin] !== undefined || this.outputs[pin] !== undefined);

					if(pinExists) {
						var hardwarePinNumber = parseInt(pin.substr(1), 10);
						var boardIO = this.board.io;

						// delete this pin if it exists in the outputs
						delete this.outputs[pin].pin;

						// Deliberately not five.Button here (unlike five.Led
						// for OUTPUT above, for a different reason) -
						// confirmed via the device's own wire-level debug
						// log that Button's internal reportDigitalPin enable
						// call never actually reached the device, even
						// though its earlier pinMode(INPUT) call did -
						// something about how it resolves its controller on
						// this board/johnny-five combination skips it. Ask
						// the raw board directly instead and mirror the
						// pin's live HIGH/LOW state continuously, which is
						// also a better match for what "DigitalIn" means
						// than Button's press/release-edge abstraction.
						var digitalReadEvent = 'digital-read-' + hardwarePinNumber;
						// DigitalIn's pull-up option: a button wired to GND
						// reads low when pressed, so it's inverted here -
						// pressed is high either way.
						var pullup = !!(extraOptions && extraOptions.pullup);
						// This board's own model, not the module-global
						// `self` (which is whichever board ran
						// addDefaultPins() last) - with two boards in one
						// patch, `self` sent this board's button presses
						// to the other board's widgets.
						var pinModel = this;
						boardIO.removeAllListeners(digitalReadEvent);
						boardIO.on(digitalReadEvent, function(value) {
							if(pullup) { value = !value; }
							pinModel.set(pin, value ? 1023 : 0);
						});

						boardIO.pinMode(hardwarePinNumber, pullup ? this.PINMODES.PULLUP : this.PINMODES.INPUT);
						boardIO.reportDigitalPin(hardwarePinNumber, 1);

						this.inputs[pin] = {
							// setHardwarePin's fallback (see the OUTPUT case
							// above) reads a pin's current mode off this
							// object - harmless to set for an input, but
							// kept for consistency.
							pin: {mode: this.PINMODES.INPUT},
							value: 0,
						};
					}
				}
				else if(mode === 'ANALOG') {
				}
				else if(mode === 'PWM') {
					var pinExists = this.outputs[pin] !== undefined;
					if(pinExists) {
						var currentPin = this.outputs[pin].pin;

						if( !(currentPin instanceof five.Led) ) {
							var hardwarePin = parseInt(pin.substr(1),10);

							// Explicit board: - see the Sensor case above.
							// Without it, johnny-five's Board.mount() hands
							// this Led boards[0] (the first board ever
							// created in this process) instead of this
							// model's own board - a second (or reconnected)
							// device's PWM/AnalogOut writes would silently
							// go to the wrong or a dead board.
							var outputPin = new five.Led({ pin: hardwarePin, board: this.board });
							this.outputs[pin].pin = outputPin;
						}
					}
				}
				else if(mode === 'OUTPUT') {
					var pinExists = this.outputs[pin] !== undefined;
					// Only when the pin isn't an output already, like the
					// PWM and SERVO branches: setHardwarePin() calls this on
					// every write. Re-sending the mode for every value of an
					// AnalogOut on the Pico W's LED (on/off only, on the
					// WiFi chip) rebuilt that pin each time and choked the
					// board's WiFi until it dropped NTK (2026-12-21).
					if(pinExists && this.outputs[pin].pin && this.outputs[pin].pin.mode === this.PINMODES.OUTPUT && this.outputs[pin].pin.on) {
						return;
					}
					if(pinExists) {
						var hardwarePin = parseInt(pin.substr(1),10);
						var boardIO = this.board.io;

						// Deliberately not five.Led here (unlike the PWM
						// case above) - Led's own constructor
						// (server/node_modules/johnny-five/lib/led/led.js)
						// independently decides to prefer PWM mode
						// whenever the pin supports it, regardless of
						// what mode was actually requested here, turning
						// a plain digital on/off into a continuously
						// fading PWM output. Drive the pin directly via
						// the raw board so OUTPUT really means a clean
						// HIGH/LOW, matching a DigitalOut widget's intent.
						boardIO.pinMode(hardwarePin, this.PINMODES.OUTPUT);
						this.outputs[pin].pin = {
							// setHardwarePin's fallback (used whenever
							// modeRequested isn't explicitly passed, which
							// is every ongoing update after the first)
							// reads the pin's current mode straight off
							// this object via `.mode` (or `.board.pins[...]
							// .mode` if `.board` is set) - without this,
							// every update after the first-ever explicit
							// mode request resolved to an undefined
							// pinMode and silently did nothing.
							mode: this.PINMODES.OUTPUT,
							on: function() { boardIO.digitalWrite(hardwarePin, boardIO.HIGH); },
							off: function() { boardIO.digitalWrite(hardwarePin, boardIO.LOW); },
						};
					}
				}
				else if(mode === 'SERVO') {
					var pinExists = this.outputs[pin] !== undefined;

					// Only when the pin isn't a servo already - same guard
					// the PWM branch above has for five.Led. setHardwarePin()
					// calls setIOMode() on EVERY write, so without it every
					// servo position built a brand-new five.Servo, and each
					// one re-sent the pin mode and servo config to the board
					// ahead of the position itself. The CircuitPython
					// firmware answered a pin-mode message by tearing the
					// pin's PWM output down and creating it again at zero
					// duty - twice per write, since the servo config does
					// the same - so during a dial drag the servo's control
					// signal was being rebuilt dozens of times a second and
					// it could barely move (found 2026-10-05: "it still
					// doesn't follow a drag of the dial").
					// The pulse widths for 0 and 180 degrees, from the Servo
					// widget's "more" panel (its hardwareSwitch carries
					// them; the mode switch on every write doesn't, so
					// keep the last one asked for). johnny-five sends
					// them to the board as a servo config, which also
					// sets the range the firmware clamps pulses to.
					var requestedRange = extraOptions && extraOptions.pwmRange;
					if(pinExists && Array.isArray(requestedRange) && requestedRange.length === 2) {
						var lo = parseInt(requestedRange[0], 10), hi = parseInt(requestedRange[1], 10);
						if(lo >= 300 && hi <= 3000 && lo < hi) { this.outputs[pin].servoPwmRange = [lo, hi]; }
					}
					var pwmRange = (pinExists && this.outputs[pin].servoPwmRange) || [600, 2400];

					// Already a servo, with a new range: tell the board,
					// then send the same angle again with the new range.
					if(pinExists && this.outputs[pin].pin instanceof five.Servo) {
						var servo = this.outputs[pin].pin;
						if(servo.pwmRange[0] !== pwmRange[0] || servo.pwmRange[1] !== pwmRange[1]) {
							servo.pwmRange = pwmRange.slice();
							this.board.io.servoConfig(servo.pin, pwmRange[0], pwmRange[1]);
							var last = servo.last;
							if(last && typeof last.target === 'number') {
								last.degrees = undefined;   // or update() skips it as "same angle"
								servo.to(last.target);
							}
						}
					}

					if(pinExists && !(this.outputs[pin].pin instanceof five.Servo)) {
						var hardwarePin = parseInt(pin.substr(1),10);

						// Explicit board: - see the Sensor case above.
						// Without it, johnny-five's Board.mount() hands
						// this Servo boards[0] (the first board ever
						// created in this process) instead of this
						// model's own board - writes would silently go to
						// the wrong or a dead board (no error, no
						// movement) whenever more than one board has ever
						// existed in this server process.
						var outputPin = new five.Servo({
							pin: hardwarePin,
							range: [0,180],
							pwmRange: pwmRange.slice(),
							board: this.board,
						});

						this.outputs[pin].pin = outputPin;
					}
				}
				else if(mode === 'STEPPER') {
				}
				else if(mode === 'I2C') {
				}

			}
		},
		setPollSpeed: function(highLow) {
			if(highLow == 'fast') {
				pollIntervalMod = 1;
			}
			else {
				pollIntervalMod = 30;
			}
		},
		inputs: {},
		outputs: {},
	};

	return StandardFirmataModel;
};
