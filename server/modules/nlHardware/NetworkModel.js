
module.exports = function(attributes) {
	// Trimmed: a stray space around an IP makes Node treat it as a
	// hostname ("getaddrinfo ENOTFOUND 192.168.x.x"). The client trims
	// too (WidgetMulti.js, ToolBar.js) - this covers patches saved
	// before that.
	var argHostPort = [typeof attributes.address === 'string' ? attributes.address.trim() : attributes.address, attributes.port];

	var EtherPortClient = require("etherport-client").EtherPortClient;

	// etherport-client hardcodes a 5000ms connect timeout in its own
	// _connect() (node_modules/etherport-client/index.js) - too short
	// for an mDNS ".local" hostname on macOS. net.Socket.connect() does
	// its own DNS resolution internally, and dns.lookup('somename.local')
	// reliably takes ~5s to resolve via getaddrinfo() here (confirmed
	// empirically 2026-09-26: 5007ms against this library's 5000ms
	// timeout - always loses the race by a hair). A plain IP address
	// resolves instantly and is unaffected.
	// Patched on the shared prototype, not just this instance - the
	// constructor calls this._connect() synchronously as its last
	// statement, before `new EtherPortClient(...)` below ever returns
	// control here, so an instance-level override would miss that first
	// attempt and only take effect on the next 15s auto-retry (meaning
	// every FIRST connection to an mDNS hostname would appear to fail
	// for ~20s before silently succeeding on retry).
	EtherPortClient.prototype._connect = function () {
		this._tcp.setNoDelay(true);
		this._tcp.setTimeout(10000);
		this._tcp.connect(this.port, this.host);
	};

	var _ = require('underscore'),
		five = require("johnny-five"),
		net = require("net"),
		firmata = require("firmata"),
		events = require('events'),
		networkHost = argHostPort !== undefined ? argHostPort[0] : "192.168.1.113", // This default is based on the default in StandardFirmataWifi
		networkPort = argHostPort !== undefined ? parseInt(argHostPort[1],10) : 3030;

	var constructor = function() {
		this.type = "network";
		var self = this;

		// Load in the Standard Firmata model
		var standardFirmataModel = require("./StandardFirmataModel")(five);
		_.extend(constructor.prototype, standardFirmataModel);

		// How long a connection may sit open without completing the
		// Firmata handshake before it's given up on - see handshakeTimer.
		// The handshake normally takes well under a second.
		var HANDSHAKE_TIMEOUT_MS = 8000;

		// Heartbeat for an established connection - see heartbeatTimer.
		var HEARTBEAT_INTERVAL_MS = 5000;
		var HEARTBEAT_TIMEOUT_MS = 15000;
		var REPORT_VERSION = 0xF9;

		console.log('Connecting to ...', networkHost, networkPort);
		//var client = net.connect({host: networkHost, port: networkPort}, function() {
			//var socketClient = this;

			//var io = new firmata.Board(socketClient);
			var etherPortClient = new EtherPortClient({
				host: networkHost,
				port: networkPort
			});

			// etherport-client's own _tcp 'error'/'timeout' handlers just
			// call its internal _reconnect() (every 15s, forever - see
			// self.close's own comment above) and never emit anything
			// publicly themselves - a bad/unset IP failed completely
			// silently, everywhere in the stack, with no way for a user
			// to tell "still connecting" from "will never connect"
			// (found from a real user report 2026-09-22: forgot to set
			// the IP, had no way to tell anything was wrong). Node
			// EventEmitters support multiple listeners per event, so
			// this taps the SAME raw socket's own 'error'/'timeout'
			// alongside etherport-client's internal ones, without
			// needing any change to that library. Reported once per
			// "not yet ever connected" streak, not on every 15s retry -
			// nlMultiClientSync.js relays this to the client as
			// server:hardwareConnectionFailed.
			var reportedConnectionFailure = false;
			function reportConnectionFailureOnce(err) {
				if (self.connected || reportedConnectionFailure) return;
				reportedConnectionFailure = true;
				self.emit('connectionFailed', {
					host: networkHost,
					port: networkPort,
					error: err && err.message ? err.message : String(err),
				});
			}
			etherPortClient._tcp.on('error', reportConnectionFailureOnce);

			// The TCP connection opened but the board never completed
			// the Firmata handshake. Happens when the connection lands
			// on a board that's on its way down (it was accepted, then
			// the board reset): the board that comes back knows nothing
			// about this socket, nothing more is ever sent on it, so no
			// error ever arrives either - it just sits there looking
			// connected. Seen 2026-10-05, right after a board reset: NTK
			// held a connection for minutes with no "Connected Firmata".
			// Treated the same as a dropped connection (see 'ready'
			// below): give up on this instance so the widgets try again
			// with a new one. A connection that never opens at all (bad
			// address) is NOT this case - that stays with
			// connectionFailed above and etherport-client's own retry.
			// The same silence is what a board that's already serving
			// another client gives (it only serves one at a time, and
			// leaves the next connection waiting unanswered) - flagged
			// noHandshake so nlMultiClientSync.js can tell the user when
			// it keeps happening.
			var handshakeTimer = null;
			etherPortClient._tcp.once('connect', function() {
				handshakeTimer = setTimeout(function() {
					if (self._closing || self.connected) { return; }
					console.log('No Firmata handshake from', networkHost, networkPort, 'after', HANDSHAKE_TIMEOUT_MS / 1000, 's - dropping the connection to retry');
					self.emit('connectionLost', {host: networkHost, port: networkPort, noHandshake: true});
				}, HANDSHAKE_TIMEOUT_MS);
			});
			etherPortClient._tcp.on('timeout', function() {
				reportConnectionFailureOnce(new Error('connection timed out'));
			});

			// A board that loses power or WiFi without closing the
			// connection sends nothing, so the socket never closes and
			// the 'close' listener in 'ready' below never fires:
			// etherport-client turns the socket timeout off once
			// connected, and nothing else checks. NTK kept that dead
			// connection as live - the device status bar said
			// "Controlled" for a board that was off (2026-10-29). OS TCP
			// keepalive would take ~10 minutes on macOS to notice. So ask
			// the board for its version (it answers at once, and so does
			// Arduino Firmata) and give the connection up if nothing at
			// all comes back for HEARTBEAT_TIMEOUT_MS - same as a dropped
			// connection: nlMultiClientSync.js drops it and the widgets
			// reconnect.
			var heartbeatTimer = null;
			var lastHeardAt = 0;
			etherPortClient.on('data', function() {
				lastHeardAt = Date.now();
			});

			// nlMultiClientSync.js calls this (if present) when no widget
			// references this device any more. etherport-client exposes no
			// public teardown of its own (see server/node_modules/
			// etherport-client/index.js) - every socket 'close'/'error'/
			// 'timeout' event calls its internal _reconnect(), forever, with
			// no way to opt out via its public API. Without this, the
			// connection (and its reconnect loop) outlived every widget that
			// ever referenced it for the lifetime of the server process.
			self.close = function() {
				// Switch off the pins NTK was driving while the connection
				// still works (see StandardFirmataModel's releaseOutputPin).
				var releasedPins = 0;
				try { releasedPins = self.releaseAllOutputPins(); } catch (e) { /* best effort */ }

				// Before anything else - tells the 'close' listener below
				// this teardown is deliberate, not a dropped connection.
				self._closing = true;
				self.connected = false;
				clearTimeout(handshakeTimer);
				clearInterval(heartbeatTimer);

				// Stop the johnny-five Sensor poll timers that addDefaultPins()
				// (in StandardFirmataModel.js) started for every analog pin.
				// Without this they keep firing forever after the widget is
				// gone - and because those timers were being routed to
				// whichever NetworkModel was created most recently, a fresh
				// widget added for the same device saw this dead connection's
				// stale/zero readings interleaved with its own live ones (the
				// value visibly oscillated). Also drop the shared sysex
				// handler this instance registered.
				try {
					_.each(self.inputs || {}, function(input) {
						if (input && input.pin && typeof input.pin.disable === 'function') {
							input.pin.disable();
						}
					});
				} catch (e) { /* best effort - instance is going away */ }

				// Detach this connection from the shared sysex handlers
				// (StandardFirmataModel.addDefaultPins): they route each
				// reply by its board's ntkModel, so replies from this dead
				// board are now ignored. Don't clearSysexResponse() here -
				// the handler is shared by every board in the process, and
				// clearing it when a discarded connection closed left the
				// live one with no Grove handler: readings arrived and were
				// dropped (found 2026-12-09, GroveIn on ntk-01).
				try {
					if (self.board && self.board.io) {
						self.board.io.ntkModel = null;
					}
				} catch (e) { /* best effort */ }

				etherPortClient._reconnectTimeoutSecs = 0;
				if (etherPortClient._reconnectTimer) {
					clearTimeout(etherPortClient._reconnectTimer);
					etherPortClient._reconnectTimer = null;
				}
				if (etherPortClient._tcp) {
					// destroy() drops anything not yet sent, so when pins
					// were just switched off, end() first (sends them,
					// then closes) and destroy a moment later in case the
					// board never answers.
					var tcp = etherPortClient._tcp;
					if (releasedPins > 0) {
						tcp.end();
						setTimeout(function() { tcp.destroy(); }, 500);
					}
					else {
						tcp.destroy();
					}
				}
				self.board = undefined;
			};

			var io = new firmata.Board(etherPortClient, {
				// firmata-io's default is 5000ms - it only starts
				// querying the board's firmware/capabilities/analog
				// mapping once this "haven't heard a version yet" timer
				// expires (see firmata-io/lib/firmata.js), so the whole
				// connection sits idle for that long by default. A WiFi
				// socket connection is already fully established well
				// before this fires, unlike a serial port waiting on an
				// Arduino DTR-reset reboot, so there's no reason to wait
				// nearly as long here.
				reportVersionTimeout: 300
			});

			io.once('ready', function() {
				self.board = new five.Board({
					io: io,
					repl: false,
				});

				self.board.on("ready", function() {
					// The board's LED pin, for the "LED" pin name
					// (StandardFirmataModel.resolvePin). Firmware before
					// 2.0.0-alpha.5 doesn't say: those are XIAOs, D11.
					var ledMatch = /\[led\s+(D?\d+)\]/i.exec((io.firmware && io.firmware.name) || '');
					self.ledPin = ledMatch ? ledMatch[1].toUpperCase() : null;
					self.defaultLedPin = 'D11';
					self.connected = true;
					self.addDefaultPins.call(self);
					self.emit('connected', {host: networkHost, port: networkPort});
					// What firmware the board runs ("CircuitPythonFirmata
					// NTK 2.0.0-alpha.5 (...)"), for the client's firmware
					// check (utils/FirmwareCheck.js, 2026-12-19).
					self.emit('status', {firmware: {name: (io.firmware && io.firmware.name) || '', host: networkHost}, onOffPins: self.onOffPins ? self.onOffPins() : []});

					// Set the board's clock from the Mac's local time, with
					// the UTC offset for its internet sync (board_clock.py,
					// plans/board-clock.md). Every connect: it corrects any
					// drift. Old firmware ignores it.
					try {
						var now = new Date(),
							offset = -now.getTimezoneOffset() + 8192;
						io.sysexCommand([0x0F, // SET_TIME_REQUEST
							now.getFullYear() & 0x7F, (now.getFullYear() >> 7) & 0x7F,
							now.getMonth() + 1, now.getDate(), now.getHours(), now.getMinutes(), now.getSeconds(),
							(now.getDay() + 6) % 7, // 0 = Monday
							offset & 0x7F, (offset >> 7) & 0x7F]);
					} catch(e) {
						console.log('Setting the board clock failed:', e.message);
					}

					// The socket this session was established on closing
					// by itself means the board went away (reset, power,
					// WiFi) - reported once; nlMultiClientSync.js drops
					// this instance and has the clients reconnect. Not
					// attached any earlier: before 'ready' a close is a
					// failed connection ATTEMPT, already covered by
					// connectionFailed above and etherport-client's own
					// retry.
					var establishedSocket = etherPortClient._tcp;
					if (establishedSocket) {
						establishedSocket.once('close', function() {
							if (self._closing || !self.connected) { return; }
							self.connected = false;
							self.emit('connectionLost', {host: networkHost, port: networkPort});
						});
					}

					lastHeardAt = Date.now();
					clearInterval(heartbeatTimer);
					heartbeatTimer = setInterval(function() {
						if (self._closing || !self.connected) {
							clearInterval(heartbeatTimer);
							return;
						}
						if (Date.now() - lastHeardAt > HEARTBEAT_TIMEOUT_MS) {
							clearInterval(heartbeatTimer);
							console.log('No reply from', networkHost, networkPort, 'for', HEARTBEAT_TIMEOUT_MS / 1000, 's - treating the connection as lost');
							self.connected = false;
							self.emit('connectionLost', {host: networkHost, port: networkPort});
							return;
						}
						etherPortClient.write(Buffer.from([REPORT_VERSION]));
					}, HEARTBEAT_INTERVAL_MS);
				});
				self.board.on('error', function(err) {
					console.log(err);
				});
			});
		//});


	};

	// Add event handling
	events.EventEmitter.call(constructor.prototype);
	_.extend(constructor.prototype, events.EventEmitter.prototype);


	// Add any attributes that were passed in
	_.extend(constructor.prototype, attributes);

	var newObj = new constructor();
	return newObj;
};
