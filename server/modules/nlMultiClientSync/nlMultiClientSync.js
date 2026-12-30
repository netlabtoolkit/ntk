module.exports = function(options) {

	var deviceUpdateThrottleID = undefined;
	var fs = require('fs'),
		_ = require('underscore'),
		events = require('events'),
		nlHardware = require('../nlHardware/Hardware'),
		StandaloneMonitor = require('../nlHardware/StandaloneMonitor'),
		checkDeviceStatus = require('../nlHardware/DeviceStatusCheck'),
		pingHost = require('../nlHardware/HostPing'),
		SameDevice = require('../nlHardware/SameDevice'),
		utils = require('../../utils')(),
		self;

	// Active StandaloneMonitor connections, keyed by socket.id - each
	// browser client can have at most one at a time (see
	// client:startMonitor below). Separate from self.hardwareModels
	// (the normal per-device NetworkModel map) since a monitor
	// connection is a fundamentally different thing: it doesn't claim
	// any pins, doesn't go through the Firmata handshake, and belongs
	// to one specific client's UI session, not the shared patch.
	var activeMonitors = {};
	// How long to wait before retrying a monitor connection that failed
	// or dropped - see client:startMonitor's connectMonitor().
	var MONITOR_RETRY_MS = 3000;
	// See bindModelToTransport's connectionLost/connectionFailed.
	var recentConnectionLoss = {};
	var CONNECTION_LOSS_QUIET_MS = 60000;
	// See client:updateModelMappings - how long a hardware connection
	// may go unreferenced before it's closed.
	var ORPHAN_PRUNE_DELAY_MS = 2000;
	// See bindModelToTransport's noteNoAnswer: failed attempts in a row
	// per device since one got no handshake, and whether the "in use"
	// message went out for this streak. Both cleared when it connects.
	var noHandshakeStreak = {};
	var reportedInUse = {};
	function stopMonitorFor(socketId) {
		var existing = activeMonitors[socketId];
		if (existing) {
			// Deleted BEFORE close() - its 'close' handler checks this
			// map to tell "stopped on purpose" from "dropped".
			delete activeMonitors[socketId];
			clearTimeout(existing.retryTimer);
			existing.close();
		}
	}

	// While a client is in Monitor mode NTK is only WATCHING a board
	// run its own standalone patch - the board is the one receiving
	// and sending that patch's OSC. NTK's own OSC sockets must not stay
	// open alongside it: an OSCIn's listener keeps the UDP port taken
	// on this computer (and keeps consuming anything sent to it), and
	// an OSCOut would send its own copy of every value the board is
	// already sending. Keyed by socket.id like activeMonitors, but
	// tracked separately from it - this follows the client's monitor
	// MODE (start until stop/disconnect), not whether the monitor
	// connection itself happens to be up at the moment. Suspended
	// while any client is monitoring; nothing reopens the sockets
	// here on resume - they're created on demand the next time a
	// widget asks (see MonitorController.js's stop()).
	var oscSuspendedBy = {};
	function isOSCKey(key) {
		return key === 'OSC' || String(key).indexOf('OSC:') === 0;
	}
	function oscSuspended() {
		return !_.isEmpty(oscSuspendedBy);
	}
	function suspendOSC(socketId) {
		oscSuspendedBy[socketId] = true;
		for(var key in self.hardwareModels) {
			if(isOSCKey(key)) {
				console.log('[Monitor] closing OSC sockets for', key, 'while monitoring');
				if(typeof self.hardwareModels[key].close === 'function') {
					self.hardwareModels[key].close();
				}
				delete self.hardwareModels[key];
			}
		}
	}
	function resumeOSC(socketId) {
		delete oscSuspendedBy[socketId];
	}

	// The device being monitored, per client (':host:port', the same
	// suffix match client:startMonitor uses). The board serves one
	// connection at a time and Monitor holds it, so while it's watched
	// nothing may open a NORMAL connection to it - a widget that
	// writes to it (Display redrawing a monitored value, an output pin)
	// otherwise gets "your device isn't responding / in use" (found
	// 2026-10-27, Encoder -> Display in Monitor mode).
	var monitoredBy = {};
	function isMonitoredDevice(hardwareKey) {
		return _.some(monitoredBy, function(suffix) {
			return String(hardwareKey).slice(-suffix.length) === suffix;
		});
	}


	var QueueHandler = utils.QueueHandler;

	// Output-role widget typeIDs - mirrors each widget's own client-side
	// `deviceMode` (see AnalogOut.js/DigitalOut.js/Servo.js/OSCOut.js),
	// which is what picks `active` vs `activeOut` as the flag that
	// actually gates its own connection. The server only ever sees
	// serialized widget JSON (typeID, active, activeOut - see
	// masterPatch.widgets), not the client's view classes, so this list
	// is the server-side equivalent of that same in/out split - needed by
	// pruneHardwareModelIfUnused below, since a widget's `active` field
	// defaults to true forever for every output-role widget (it's simply
	// never touched by that widget's own code - only `activeOut` is),
	// so checking `active` on an output widget would always look "still
	// wanted" even when its connect toggle is off.
	// CloudOut added 2026-09-24 - it was missing here entirely, which is
	// the OPPOSITE failure from what this list normally guards against:
	// CloudOut never sets an `active` field at all (only `activeOut`), so
	// checking `active` on it read as `undefined === true` -> always
	// false -> "not wanted", regardless of the real activeOut state.
	// Where the comment above describes an output widget getting stuck
	// ON forever, this bug pruned a genuinely-active CloudOut connection
	// out from under itself.
	// NeoPixel and Display added 2026-12-14: both gate their connection
	// on activeOut too, so with their checkbox off the board was still
	// held ("controlled") and never went standalone.
	var OUTPUT_TYPE_IDS = {Servo: true, AnalogOut: true, DigitalOut: true, OSCOut: true, CloudOut: true, NeoPixel: true, Display: true};

	function widgetWantsConnection(widget) {
		if (!widget) return false;
		return OUTPUT_TYPE_IDS[widget.typeID] ? widget.activeOut === true : widget.active === true;
	}

	// An OSC hardware-model instance opens a real UDP socket on whatever port its key
	// encodes (see nlHardware/OSC.js), so distinct OSCIn widgets configured with distinct
	// receiving ports correctly get distinct instances/sockets - and OSCIn widgets sharing
	// a port correctly share one instance, since equal key strings hash to the same entry.
	// OSCOut has no receiving-port semantics (its own "port" field is an outbound message
	// target, unrelated to any local socket) - see OSCOut.js's getReceivingDeviceKey(),
	// which reports a fixed key here instead of its own configurable target, so it always
	// routes through the same shared instance as a default-configuration OSCIn rather than
	// opening its own redundant listener.


	var MultiClientSync = function(options) {
		_.extend(this, events.EventEmitter.prototype);
		self = this;

		options.transport ? this.transport = options.transport : undefined;
		options.models ? this.hardwareModels = options.models : undefined;

		// Loop through all devices and bind them
		for(var deviceType in this.hardwareModels) {
			this.bindModelToTransport(this.hardwareModels[deviceType]);
		}


		this.masterPatch = [];
		// Starts unlocked (Edit ON) -- must match netlabServer.js's initial `serverActivated`
		this.serverActive = false;

		this.loadPatchFromServer();
		this.transport.on('connection', this.registerClient);

		this.on('notify:serverActive', function(serverActive) {
			this.serverActive = serverActive;
			this.transport.emit('serverActive', serverActive);
		}, this);


		this.queueHandler = new QueueHandler( this.sendNetworkSet.bind(this) );
		this.queueHandler.interval = 30;
		this.queueHandler.next = function() {
			if(this.queue.length > 0) {

				setTimeout(function() {
					// Snapshot-and-clear right here, synchronously, before
					// sendNetworkSet's own per-item staggered sends even
					// start - NOT inside sendNetworkSet itself (that used
					// to compare a snapshot index against this SAME array's
					// live, still-mutating length to decide when to clear,
					// which almost never matched once anything else pushed
					// into the queue while those staggered sends were still
					// pending - e.g. a real device write arriving while a
					// widget's initial connect happened to enqueue a big
					// batch of unrelated fields all at once. Once that
					// match failed, the queue was never cleared, so
					// addToQueue's "queue.length == 0" check (the only
					// thing that ever calls next() again) never passed
					// again either - every write after that point just sat
					// in the queue being silently replaced forever, with no
					// error and nothing to show it wasn't reaching the
					// device. Clearing here instead means whatever's
					// queued NOW gets a real, timely flush, and the queue
					// is genuinely empty again immediately for the next
					// addToQueue call - regardless of how many items were
					// in this batch or what arrives while it's being sent.
					var batch = this.queue.slice();
					this.queue.length = 0;
					this.sendCallback(batch);
				}.bind(this), this.interval);

			}
		};

	};

	MultiClientSync.prototype = {
		/**
		 * pruneHardwareModelIfUnused - closes and drops a hardware-model
		 * instance (e.g. the NetworkModel/etherport-client behind a
		 * WiFi Firmata device) once no widget currently mapped to it still
		 * wants a live connection.
		 *
		 * Without this, a hardware-model instance - and the real TCP
		 * connection/reconnect-forever loop etherport-client runs behind
		 * it (see NetworkModel.js's own comment on self.close) - only
		 * ever got torn down when a widget was fully REMOVED
		 * (client:removeWidget below), never when a widget's connect
		 * toggle (active/activeOut) simply switched off. That left the
		 * connection silently reconnecting in the background for the
		 * rest of the server process's life, invisible from the UI - a
		 * real bug found 2026-09-19 (NTK connecting to a device on its
		 * own with no widget's toggle showing anything active).
		 *
		 * @param {string} hardwareKey e.g. "network:192.168.0.116:3030"
		 * @return {void}
		 */
		pruneHardwareModelIfUnused: function(hardwareKey) {
			var model = this.hardwareModels[hardwareKey];
			if (!model) return;

			var mappedWidgetIds = _.pluck(_.where(this.masterPatch.mappings, {modelWID: hardwareKey}), 'viewWID');
			var stillWanted = _.some(mappedWidgetIds, function(wid) {
				var widget = _.findWhere(this.masterPatch.widgets, {wid: wid});
				return widgetWantsConnection(widget);
			}, this);

			if (!stillWanted) {
				console.log('[Hardware] closing', hardwareKey, '- no active widget uses it');
				if (hardwareKey.indexOf('Cloud:') === 0) {
					console.log('[Cloud] pruneHardwareModelIfUnused deleting', hardwareKey, '- mappedWidgetIds:', mappedWidgetIds);
				}
				if (typeof model.close === 'function') {
					model.close();
				}
				delete this.hardwareModels[hardwareKey];
			}
		},
		/**
		 * releaseDroppedOutputPins - switch off each board pin that a
		 * mapping in `before` drove and no mapping in `after` does: a
		 * widget moved to another pin, or was removed, or the patch was
		 * cleared (see StandardFirmataModel's releaseOutputPin, which
		 * leaves inputs and servos alone). A board whose connection is
		 * about to close releases all its pins itself, in close().
		 *
		 * @param {Array} before mappings
		 * @param {Array} after mappings
		 * @return {void}
		 */
		releaseDroppedOutputPins: function(before, after) {
			var pinKey = function(m) { return m.modelWID + '|' + String(m.map && m.map.destinationField).toUpperCase(); };
			var kept = {};
			_.each(after || [], function(m) { kept[pinKey(m)] = true; });
			_.each(before || [], function(m) {
				var model = this.hardwareModels[m.modelWID];
				if(!model || typeof model.releaseOutputPin !== 'function' || !m.map || !m.map.destinationField) { return; }
				if(kept[pinKey(m)]) { return; }
				model.releaseOutputPin(m.map.destinationField);
			}, this);
		},
		/**
		 * releaseUnwantedPinsOf - a widget's connect checkbox was just
		 * unticked: switch off the board pins it drove, unless another
		 * ticked widget drives the same pin.
		 *
		 * @param {string} wid
		 * @return {void}
		 */
		releaseUnwantedPinsOf: function(wid) {
			var mappings = this.masterPatch.mappings || [];
			_.each(_.where(mappings, {viewWID: wid}), function(m) {
				var model = this.hardwareModels[m.modelWID];
				if(!model || typeof model.releaseOutputPin !== 'function' || !m.map || !m.map.destinationField) { return; }
				var pin = String(m.map.destinationField).toUpperCase();
				var stillDriven = _.some(mappings, function(other) {
					if(other === m || other.modelWID !== m.modelWID || !other.map) { return false; }
					if(String(other.map.destinationField).toUpperCase() !== pin) { return false; }
					return widgetWantsConnection(_.findWhere(this.masterPatch.widgets, {wid: other.viewWID}));
				}, this);
				if(!stillDriven) { model.releaseOutputPin(m.map.destinationField); }
			}, this);
		},
		/**
		 * pruneOrphanedHardwareModels - closes and drops every
		 * hardware-model instance no longer referenced by
		 * this.masterPatch.mappings (call AFTER masterPatch is updated
		 * to reflect its new state).
		 *
		 * Was previously inlined into client:removeWidget's handler
		 * only, which meant removing a single widget correctly closed
		 * its now-orphaned connection but clearing/loading an entire
		 * new patch (loadPatchFile - used by BOTH Clear Patch and
		 * Import) did not: it only ever replaced masterPatch via
		 * setMaster(), with no equivalent cleanup step, so a device
		 * NTK had been actively driving stayed connected (status LED
		 * staying solid, no "waiting for connection") until the whole
		 * app quit and tore the process down - found via hands-on
		 * testing 2026-09-22.
		 *
		 * @return {void}
		 */
		pruneOrphanedHardwareModels: function() {
			var stillReferencedKeys = _.pluck(this.masterPatch.mappings, 'modelWID');
			for(var key in this.hardwareModels) {
				if(!_.contains(stillReferencedKeys, key)) {
					console.log('[Hardware] closing', key, '- no longer in the patch');
					if (key.indexOf('Cloud:') === 0) {
						console.log('[Cloud] pruneOrphanedHardwareModels deleting', key, '- stillReferencedKeys:', stillReferencedKeys);
					}
					var model = this.hardwareModels[key];
					if(typeof model.close === 'function') {
						model.close();
					}
					delete this.hardwareModels[key];
				}
			}
		},
		setMaster: function(patch) {
			this.masterPatch = patch;
			self.transport.sockets.emit('loadPatchFromServer', JSON.stringify( patch ));
		},
		/**
		 * Add any changes to the master model reference (with no events emitted from this function)
		 *
		 * @param {object} changes
		 * @return {void}
		 */
		updateMaster: function(changes) {
			for(var i=changes.length-1; i >=0; i--) {
				var currentModel = changes[i];
				var masterModel = _.findWhere(this.masterPatch.widgets, {wid: currentModel.wid});
				if(masterModel) {
					_.extend(masterModel, currentModel.changedAttributes);
				}
			}
		},
		updateMappings: function(changes, socket) {
			var currentMap = JSON.parse( changes );
			var masterModel = _.findWhere(this.masterPatch.mappings, {viewWID: currentMap.wid});

			if(masterModel) {
				masterModel.map = currentMap.mappings[0].map;
				// Real bug, found 2026-09-22: this used to re-broadcast
				// the ENTIRE masterPatch (widgets included) just to sync
				// a mappings-only change. The sending client already has
				// the correct mapping state locally (it computed and
				// sent it) - a full reload back to it could race any
				// OTHER in-flight update for the same widget and clobber
				// it with stale masterPatch.widgets data. This race is a
				// real, confirmed bug on its own (verified via a captured
				// stack trace showing exactly this path reconstructing a
				// widget from stale server data) - but it turned out NOT
				// to be the full explanation for a separate "editing a
				// hardware widget's IP then reconnecting reverts to the
				// old value" symptom seen the same day, which persisted
				// even with this fix in place. That symptom's real cause
				// was found the next day: a global parseInt() truncation
				// bug in the rivets<->Backbone adapter (app/scripts/
				// main.js) was silently dropping the IP field's edit
				// before it ever reached the model - see
				// ntk_hardware_ip_edit_revert_open_bug memory. No other
				// client needs a widget-including reload just because
				// one mapping changed, regardless.
			}

		},
		/**
		 * Binds a hardware model to the front-end
		 * Listens to the model 'change' event and brodcasts that change to all clients
		 *
		 * @param model
		 * @return {void}
		 */
		bindModelToTransport: function(model) {
			// Listen for changes made on the hardware to update the front-end
			// model.address is the exact key this instance was created under (see
			// nlHardware/Hardware.js), so broadcasting under it always reaches whichever
			// client-side hardwareModelInstances entry (same key) the change came from -
			// for OSC in particular, that's now the widget's real configured receiving port.
			model.on('change', function(options) {
				this.transport.emit('receivedModelUpdate', JSON.stringify({modelType: model.address, field: options.field, value: options.value}));
			}.bind(this));

			// A bad/unset IP (or an unreachable device generally) used
			// to fail completely silently - see NetworkModel.js's own
			// comment on connectionFailed for the full story. Broadcast
			// to every connected client rather than routing to just
			// whichever socket happened to trigger the connection - NTK
			// has no per-socket ownership of a hardware model, and every
			// connected browser client cares equally that this device
			// isn't reachable.
			// The device isn't answering because it's serving another
			// client (NTK on another computer) - it serves one at a time.
			// Seen as a connection that opens but gets no Firmata
			// handshake (connectionLost's noHandshake), and on the retries
			// after that, alternately as that again or as a connect that
			// times out (the board leaves waiting connections queued, so
			// a retry can't always get in). A single no-handshake is also
			// what a board mid-reset can give, so tell the user on the
			// second failure in a row, once per streak - the widgets keep
			// retrying and connect as soon as the board is free.
			var noteNoAnswer = function(info) {
				var key = model.address;
				noHandshakeStreak[key] = (noHandshakeStreak[key] || 0) + 1;
				if (noHandshakeStreak[key] >= 2 && !reportedInUse[key]) {
					reportedInUse[key] = true;
					this.transport.emit('server:hardwareInUse', {modelType: key, host: info.host, port: info.port});
				}
			}.bind(this);

			model.on('connectionFailed', function(info) {
				// Part of an "in use" streak (see noteNoAnswer) - that
				// message explains it, not "couldn't reach".
				if (noHandshakeStreak[model.address]) {
					noteNoAnswer(info);
					return;
				}
				// A device that just dropped off is expected to be
				// unreachable for a bit (it's most likely restarting) -
				// the client reconnects by itself (see connectionLost
				// below) and doesn't need an alert about each attempt
				// made before the board is back.
				if (Date.now() - (recentConnectionLoss[model.address] || 0) < CONNECTION_LOSS_QUIET_MS) {
					return;
				}
				this.transport.emit('server:hardwareConnectionFailed', info);
			}.bind(this));

			// An ESTABLISHED device connection went away by itself (board
			// reset, power, WiFi) - see NetworkModel.js. Nothing used to
			// notice: the widgets stayed switched on, the client still
			// believed the device was connected, and etherport-client's
			// own socket-level reconnect brought back a TCP connection
			// that the board (a fresh Firmata session per connection, no
			// pins configured) never sent anything on. Drop the dead
			// instance and tell every client, so the widgets re-run their
			// own connect path against a new one.
			model.on('connectionLost', function(info) {
				var key = model.address;
				console.log('[Hardware] connection to', key, 'lost - dropping it so widgets can reconnect');
				recentConnectionLoss[key] = Date.now();
				if (self.hardwareModels[key] === model) {
					delete self.hardwareModels[key];
				}
				if (typeof model.close === 'function') {
					model.close();
				}
				this.transport.emit('server:hardwareConnectionLost', {modelType: key, host: info.host, port: info.port});

				if (info.noHandshake) {
					noteNoAnswer(info);
				}
			}.bind(this));

			model.on('connected', function() {
				delete noHandshakeStreak[model.address];
				delete reportedInUse[model.address];
			});

			// Generic status channel, separate from 'change' (reserved
			// for actual field/value updates) - added for CloudModel.js's
			// connected/disconnected/error reporting, but any hardware
			// model can emit 'status' and get the same relay for free.
			// model.address is the same key used everywhere else here
			// (see the 'change' listener above), so the client can match
			// a status update back to the right widget's own modelType.
			model.on('status', function(info) {
				this.transport.emit('server:hardwareStatus', {modelType: model.address, info: info});
			}.bind(this));

			// What actually got sent, separate from 'change' (incoming
			// topic values) - currently only CloudModel.js emits this,
			// so CloudOut can display the real published value instead
			// of just its own current dial position (matters with
			// averaging/throttling on, where they can differ).
			model.on('published', function(info) {
				this.transport.emit('server:hardwarePublished', {modelType: model.address, field: info.field, value: info.value});
			}.bind(this));
		},
		/**
		 * Loads a patch from a file and sets the patch as our master model reference
		 *
		 * @return {void}
		 */
		loadPatchFromServer: function() {
      var patchFileName = self.getPatchPath();

			// Read the currently stored patch file and push it to the client
			fs.exists(patchFileName, function(exists) {
				if(exists) {
					self.loadFileIntoMasterPatch(patchFileName);
				}
				else {
					// Create the file then load it
					fs.writeFile(patchFileName, '{"widgets":[],"mappings":[]}', function(err) {
						self.loadFileIntoMasterPatch(patchFileName);
					});
				}
			});


		},
		loadFileIntoMasterPatch: function loadFileIntoMasterPatch(patchFileName) {
			fs.readFile(patchFileName, 'utf8', function (err, data) {
				if (err) {
					console.log('Error: ' + err);
          data = '{"widgets":[],"mappings":[]}';
					//return;
				}

				self.setMaster(JSON.parse(data));
			});
		},
		/**
		 * Bind to all events coming from the client
		 *
		 * @param {Socket} socket
		 * @return {void}
		 */
		registerClient: function(socket) {

			socket.emit('serverActive', self.serverActive);
			socket.emit('loadPatchFromServer', JSON.stringify(self.masterPatch));
			socket.on('sendModelUpdate', function(options) {
				// See oscSuspendedBy - would otherwise recreate the
				// instance (reopening its port) and send.
				if(isOSCKey(options.modelType) && oscSuspended()) { return; }
				if(isMonitoredDevice(options.modelType)) { return; }

				var typeAddressPort = options.modelType.split(':');
				var modelType = typeAddressPort[0];
				var hardwareKey = options.modelType;

				for(var field in options.model) {
					//var selectedModel = self.hardwareModels[modelType];
					var selectedModel = self.hardwareModels[hardwareKey];
					// Every device reached over the network gets the send
					// throttle below (latest value per pin, at most one
					// write every 30ms). This used to test whether the
					// address looked like a dotted IP - so a board
					// addressed by NAME (ntk-device.local, the default since
					// mDNS hostnames were added) was not throttled at all:
					// a knob drag sent every intermediate position straight
					// to the board, far faster than it can act on them,
					// and the output trailed further and further behind
					// (found 2026-10-05: "the servo seems very slow to
					// respond"). Keyed on the device TYPE now.
					var networkDevice = modelType === 'network' &&
						typeAddressPort[1] !== '127.0.0.1' && typeAddressPort[1] !== 'localhost';

					// A board's input pins are the board's to report, never
					// a client's to write. A client's value for one is an
					// echo of an earlier reading, and set() would take it
					// as the new reading and broadcast it - a stale A0 that
					// came along with a Servo's D7 kept overwriting the
					// live reading (found 2026-11-19; the client stopped
					// sending it - Patcher.js updateHardwareModel - and
					// this catches any other path). Firmata boards only:
					// Cloud topics can be both in and out.
					if(selectedModel !== undefined && (modelType === 'network' || modelType === 'ArduinoUno') &&
						selectedModel.inputs && selectedModel.inputs[String(field).toUpperCase()] !== undefined) {
						continue;
					}

					// A Cloud connection (CloudOut) can send text as well as
					// numbers: text goes through as it is instead of becoming
					// NaN. Every other device only takes numbers.
					var rawValue = options.model[field];
					var textValue = /^Cloud:/.test(hardwareKey) && typeof rawValue === 'string' && (rawValue.trim() === '' || isNaN(rawValue));

					// If there is no model to update, try to instantiate one
					if(selectedModel == undefined) {

						//self.hardwareModels[modelType] = new nlHardware({deviceType: typeAddressPort[0], address: typeAddressPort[1], port: typeAddressPort[2] }).model;
						self.hardwareModels[hardwareKey] = new nlHardware({deviceType: hardwareKey, address: typeAddressPort[1], port: typeAddressPort[2] }).model;

						console.log('[Hardware] opening', hardwareKey, '- widget value update');
						self.bindModelToTransport(self.hardwareModels[hardwareKey]);
						self.hardwareModels[hardwareKey].set(field, textValue ? rawValue : parseInt(rawValue, 10), options.modeRequested);
					}
					else {
						// Extra throttling for network latency
						if(networkDevice) {
							if(deviceUpdateThrottleID !== undefined) {
								clearTimeout(deviceUpdateThrottleID);
							}

							self.queueHandler.addToQueue({field: field, value: textValue ? rawValue : parseFloat(rawValue, 10), model: selectedModel, modeRequested: options.modeRequested});
						}
						else {
							selectedModel.set(field, textValue ? rawValue : parseFloat(rawValue, 10), options.modeRequested);
						}
					}
				}
			});

			// Enumerate currently connected serial ports, for the Serial device port picker
			socket.on('client:listSerialPorts', function() {
				require('serialport').list().then(function(ports) {
					socket.emit('serialPortList', ports);
				}).catch(function(err) {
					socket.emit('serialPortList', []);
				});
			});

			// Allow the front-end to switch IO modes on the device
			socket.on('client:changeIOMode', function(options) {
				var options = JSON.parse(options),
					modelType = options.deviceType;

				// See oscSuspendedBy.
				if(isOSCKey(modelType) && oscSuspended()) { return; }
				if(isMonitoredDevice(modelType)) { return; }

				if(options.port && options.mode) {
					// Letting go of a loco (DCC Throttle) needs no
					// connection - one closed in the meantime mustn't be
					// reopened just for that.
					if(options.mode === 'release' && self.hardwareModels[modelType] == undefined) { return; }

					// A widget can ask to switch a pin's mode (e.g. DigitalIn
					// right after being created) before its own
					// sendDeviceModelUpdate has round-tripped through
					// SocketAdapter's throttle and actually created the
					// hardware model below - instantiate it here too if
					// needed, same as sendModelUpdate does, so this doesn't
					// silently no-op on that race.
					if(self.hardwareModels[modelType] == undefined) {
						var typeAddressPort = modelType.split(':');
						console.log('[Hardware] opening', modelType, '- pin mode request');
						self.hardwareModels[modelType] = new nlHardware({deviceType: modelType, address: typeAddressPort[1], port: typeAddressPort[2] }).model;
						self.bindModelToTransport(self.hardwareModels[modelType]);
					}

					// 3rd arg carries anything beyond port/mode a specific
					// mode needs - e.g. GroveIn's "needs_pin" sensors
					// (see StandardFirmataModel.js's setIOMode) include
					// which physical pin they're wired to. Every other
					// mode just ignores it.
					self.hardwareModels[modelType].setIOMode(options.port, options.mode, options);
				}

			});

			// Push/pull the standalone patch (see plans/standalone-
			// patch-export.md's "Push/Pull standalone patch" section) -
			// v1 assumes one device per patch, so Patcher.js's caller
			// already resolved which hardwareKey to target
			// (getActiveNetworkDeviceKey), which may come from an actual
			// wired widget OR straight from the Add Widgets panel's own
			// Device/IP fields with nothing wired up yet (added
			// 2026-09-23 - Pull especially wants to work before any
			// widget exists, to check what's already on a device). Same
			// create-if-missing fallback client:changeIOMode above
			// already uses, so this works in the latter case too.
			socket.on('client:pushPatchToDevice', function(data) {
				var options = JSON.parse(data);
				if(self.hardwareModels[options.hardwareKey] == undefined) {
					var typeAddressPort = options.hardwareKey.split(':');
					console.log('[Hardware] opening', options.hardwareKey, '- pushPatchToDevice');
					self.hardwareModels[options.hardwareKey] = new nlHardware({deviceType: options.hardwareKey, address: typeAddressPort[1], port: typeAddressPort[2] }).model;
					self.bindModelToTransport(self.hardwareModels[options.hardwareKey]);
				}
				var hardwareModel = self.hardwareModels[options.hardwareKey];
				if(typeof hardwareModel.pushPatch !== 'function') {
					socket.emit('server:pushPatchResult', {ok: false, error: 'This device type doesn\'t support Push/Pull.'});
					return;
				}
				hardwareModel.pushPatch(options.patch, function(ok, errorMessage) {
					socket.emit('server:pushPatchResult', {ok: ok, error: errorMessage});
				});
			});

			// Display widget's three composed OLED lines - not a pin
			// write, so it doesn't go through the generic
			// 'sendModelUpdate' handler above (see StandardFirmataModel.js's
			// sendDisplayText). No reply expected.
			socket.on('client:sendDisplayText', function(data) {
				var options = JSON.parse(data);
				if(isMonitoredDevice(options.hardwareKey)) { return; }
				if(self.hardwareModels[options.hardwareKey] == undefined) {
					var typeAddressPort = options.hardwareKey.split(':');
					console.log('[Hardware] opening', options.hardwareKey, '- sendDisplayText');
					self.hardwareModels[options.hardwareKey] = new nlHardware({deviceType: options.hardwareKey, address: typeAddressPort[1], port: typeAddressPort[2] }).model;
					self.bindModelToTransport(self.hardwareModels[options.hardwareKey]);
				}
				var hardwareModel = self.hardwareModels[options.hardwareKey];
				if(typeof hardwareModel.sendDisplayText === 'function') {
					hardwareModel.sendDisplayText(options.lines);
				}
			});

			// Same shape as client:sendDisplayText above - see
			// StandardFirmataModel.js's sendNeoPixelConfig for why this
			// bypasses the generic sendDeviceModelUpdate/.set() pin-write
			// pipeline.
			socket.on('client:sendNeoPixelConfig', function(data) {
				var options = JSON.parse(data);
				if(isMonitoredDevice(options.hardwareKey)) { return; }
				if(self.hardwareModels[options.hardwareKey] == undefined) {
					var typeAddressPort = options.hardwareKey.split(':');
					console.log('[Hardware] opening', options.hardwareKey, '- sendNeoPixelConfig');
					self.hardwareModels[options.hardwareKey] = new nlHardware({deviceType: options.hardwareKey, address: typeAddressPort[1], port: typeAddressPort[2] }).model;
					self.bindModelToTransport(self.hardwareModels[options.hardwareKey]);
				}
				var hardwareModel = self.hardwareModels[options.hardwareKey];
				if(typeof hardwareModel.sendNeoPixelConfig === 'function') {
					hardwareModel.sendNeoPixelConfig(options.config);
				}
			});

			socket.on('client:pullPatchFromDevice', function(data) {
				var options = JSON.parse(data);
				if(self.hardwareModels[options.hardwareKey] == undefined) {
					var typeAddressPort = options.hardwareKey.split(':');
					console.log('[Hardware] opening', options.hardwareKey, '- pullPatchFromDevice');
					self.hardwareModels[options.hardwareKey] = new nlHardware({deviceType: options.hardwareKey, address: typeAddressPort[1], port: typeAddressPort[2] }).model;
					self.bindModelToTransport(self.hardwareModels[options.hardwareKey]);
				}
				var hardwareModel = self.hardwareModels[options.hardwareKey];
				if(typeof hardwareModel.pullPatch !== 'function') {
					socket.emit('server:pullPatchResult', {patch: null, error: 'This device type doesn\'t support Push/Pull.'});
					return;
				}
				hardwareModel.pullPatch(function(patchJson, errorMessage) {
					socket.emit('server:pullPatchResult', {patch: patchJson, error: errorMessage});
				});
			});

			// New responder. Anytime a widget changes, notify all other clients
			socket.on('client:sendModelUpdate', function(options) {
				var wid = options.wid,
					changedAttributes = options.changedAttributes;

				self.updateClients([{wid: wid, changedAttributes: changedAttributes}], this);

				// A widget's connect toggle just switched off - check
				// whether any hardware connection it was mapped to should
				// now be closed (see pruneHardwareModelIfUnused above).
				// Runs after updateClients so masterPatch.widgets already
				// reflects this change.
				if (changedAttributes && (changedAttributes.active === false || changedAttributes.activeOut === false)) {
					if (changedAttributes.activeOut === false) {
						self.releaseUnwantedPinsOf(wid);
					}
					var deactivatedHardwareKeys = _.pluck(_.where(self.masterPatch.mappings, {viewWID: wid}), 'modelWID');
					_.each(deactivatedHardwareKeys, function(hardwareKey) {
						self.pruneHardwareModelIfUnused(hardwareKey);
					});
				}
			});

			// When we receive an update to the mappings from the client
			socket.on('client:sendSourceMappingUpdate', function(options) {
				self.updateMappings(options, socket);
			});

			socket.on('client:removeWidget', function(wid) {
				self.masterPatch.widgets = _.reject(self.masterPatch.widgets, function(view) { return wid === view.wid; });
				this.broadcast.emit('loadPatchFromServer', JSON.stringify(self.masterPatch));

				// Release any hardware-model instance (e.g. an OSC listening socket) that no
				// widget references any more - the client already removed this widget's own
				// mappings (see Patcher.js's removeWidget) before sending this event, so
				// masterPatch.mappings reflects what's still in use.
				self.pruneOrphanedHardwareModels();
			});

			socket.on('client:addWidget', function(view) {
				self.masterPatch.widgets.push(JSON.parse(view));
				this.broadcast.emit('loadPatchFromServer', JSON.stringify(self.masterPatch));
			});

			socket.on('client:updateModelMappings', function(mappings) {
				// The mappings before this burst of changes, for
				// releaseDroppedOutputPins once they settle (below).
				if (!self.mappingsBeforeSettle) {
					self.mappingsBeforeSettle = self.masterPatch.mappings || [];
				}
				// We should do the below in the future instead to limit traffic
				//self.masterPatch.mappings.push(JSON.parse(mappings));
				self.masterPatch.mappings = JSON.parse(mappings);
				// No broadcast back - see updateMappings's own comment
				// for the race condition this caused and its real but
				// limited fix (a separate, now also-resolved "IP edit
				// reverts" bug - see ntk_hardware_ip_edit_revert_open_bug
				// memory). The sending client already has the correct
				// mapping state locally.

				// Separately: this is exactly where changing a widget's
				// server/IP (not removing the whole widget) leaves its
				// OLD hardware connection orphaned - masterPatch.mappings
				// now reflects the new address, so the old hardwareKey
				// is no longer referenced and this correctly closes it.
				// Without this, the old connection just kept retrying
				// forever in the background - harmless on its own,
				// except its eventual connectionFailed report (see
				// NetworkModel.js) could still arrive later and show the
				// wrong (old) address. This part IS confirmed working.
				//
				// Not right away, though: Patcher's mapToModel replaces a
				// widget's hardware mapping by removing the old one
				// (sending the mappings without it) and then adding the
				// new one. A widget alone on its device - e.g. an Encoder
				// re-sending its pins when the board comes back - left
				// the device unreferenced for that moment, so its
				// connection was closed mid-handshake and a second one
				// opened behind it, which the board (one connection at a
				// time) left waiting; meanwhile the status bar read the
				// board as "in use by another user" (2026-10-29). Prune
				// once the mappings have settled instead.
				clearTimeout(self.pruneOrphansTimer);
				self.pruneOrphansTimer = setTimeout(function() {
					// Compared after the delay, not per message: Patcher
					// re-maps a pin by removing the mapping and adding it
					// again, and the pin mustn't blink off in between.
					var before = self.mappingsBeforeSettle;
					self.mappingsBeforeSettle = null;
					self.releaseDroppedOutputPins(before, self.masterPatch.mappings);
					self.pruneOrphanedHardwareModels();
				}, ORPHAN_PRUNE_DELAY_MS);
			});

			socket.on('saveCurrentPatch', function(options) {
				self.loadPatch(JSON.parse(options));
			});
			// Import, from the window (ToolBar.loadPatch). It used to be
			// a form upload to /loadPatch, which any program on this
			// computer could send too, skipping the code check.
			socket.on('client:importPatch', function(patchJSON) {
				var patch;
				try {
					patch = JSON.parse(patchJSON);
				} catch (e) {
					console.log('importPatch: unreadable patch -', e.message);
					return;
				}
				if (!patch || typeof patch !== 'object') { return; }
				self.importPatch({patch: patch});
			});
			socket.on('client:clearPatch', function(options) {
				self.loadPatchFile(options);
			});

			// PatchLoader.loadJSON sends every patch it loads (as
			// 'loadPatchFileToServer' -> 'loadPatchFile'), but nothing
			// here listened for it, ever (since 2015). Unnoticed while
			// patches only came FROM the server, but a Pull loads one
			// from the board: the server kept no widgets and only the
			// mappings the client synced separately, and a reload then
			// rebuilt the window from that and threw (2026-10-29). Keep it
			// as the working copy; no broadcast back, since every client
			// sends this for each patch it loads - including the ones the
			// server sends it - so echoing would loop. Not written to
			// currentPatch.ntk: loading isn't saving (Open Example
			// deliberately leaves the last save alone - see
			// electronApp.js); File > Save writes it.
			socket.on('loadPatchFile', function(data) {
				var patch;
				try {
					patch = JSON.parse(data.patch);
				} catch (e) {
					console.log('loadPatchFile: unreadable patch -', e.message);
					return;
				}
				if (!self.mappingsBeforeSettle) {
					self.mappingsBeforeSettle = (self.masterPatch && self.masterPatch.mappings) || [];
				}
				self.masterPatch = patch;
				clearTimeout(self.pruneOrphansTimer);
				self.pruneOrphansTimer = setTimeout(function() {
					var before = self.mappingsBeforeSettle;
					self.mappingsBeforeSettle = null;
					self.releaseDroppedOutputPins(before, self.masterPatch.mappings);
					self.pruneOrphanedHardwareModels();
				}, ORPHAN_PRUNE_DELAY_MS);
			});

			socket.on('client:toggleServer', function() {
				self.emit('toggleServer');
			});

			// Opt-in "monitor mode" (see plans/standalone-patch-export.md
			// and the firmware-monitor-mode branch history) - watches a
			// running standalone patch's live values without taking over
			// from it. One monitor connection per browser client/socket
			// at a time - a second client:startMonitor from the same
			// socket replaces whatever it already had running, same as
			// the reasoning for keying activeMonitors by socket.id below.
			socket.on('client:startMonitor', function(options) {
				if(nlHardware.testRunWithoutHardware()) { return; }
				suspendOSC(socket.id);
				stopMonitorFor(socket.id);

				var host = options.host,
					port = options.port;
				monitoredBy[socket.id] = ':' + host + ':' + port;

				// A monitor connection that fails or drops is retried
				// until the client stops monitoring, rather than
				// reported once and abandoned. The common case is the
				// board restarting right when Monitor starts: a push
				// over the USB-mounted CIRCUITPY drive (the fallback
				// when the board's own filesystem is read-only) makes
				// CircuitPython restart the board's code, and the
				// automatic switch to Monitor 2s after a push then
				// found nothing listening. That left NTK in Monitor
				// mode with no connection of any kind - not monitoring,
				// not controlling - until someone noticed (found
				// 2026-10-05: "the board and ntk say the device is in
				// standalone, but it should be in controlled").
				function connectMonitor() {
					var monitor = StandaloneMonitor(host, port);
					var lastError = null;
					activeMonitors[socket.id] = monitor;

					monitor.on('connected', function() {
						socket.emit('server:monitorStatus', {connected: true, host: host, port: port});
					});
					monitor.on('value', function(update) {
						socket.emit('server:monitorValue', [update]);
					});
					monitor.on('error', function(err) {
						// Reported from 'close' below, which always
						// follows - one status per failed attempt.
						lastError = String(err);
					});
					monitor.on('close', function() {
						// Stopped or replaced (client:stopMonitor, a new
						// client:startMonitor, disconnect) - not ours to
						// report or retry.
						if (activeMonitors[socket.id] !== monitor) {
							return;
						}
						socket.emit('server:monitorStatus', {connected: false, reconnecting: true, error: lastError});
						monitor.retryTimer = setTimeout(function() {
							if (activeMonitors[socket.id] === monitor) {
								connectMonitor();
							}
						}, MONITOR_RETRY_MS);
					});
				}

				// A NORMAL (non-monitoring) hardware connection to this
				// SAME device - e.g. auto-opened because the imported
				// patch's widgets were saved with active:true - has to be
				// closed first. The device only ever calls accept() again
				// once its current connection disconnects (its own
				// monitor-request peek only runs right after a fresh
				// accept()), so without this, the monitor connection just
				// sits unaccepted in the OS-level listen() backlog
				// forever: our own socket still sees 'connected' fire (a
				// raw TCP handshake alone succeeds against that backlog
				// slot) and the banner shows, but the device's console
				// never logs a monitor connection and no values ever
				// arrive - found via hands-on testing 2026-09-22.
				//
				// Matching by host:port suffix, not the literal
				// 'network:host:port' key this block used to check for
				// exactly - a real widget's own hardwareKey is prefixed
				// with whatever deviceType IT was configured with
				// (usually "ArduinoUno", see Display.js's
				// getDeviceModelType()), not necessarily literally
				// "network", so an exact-key check here could silently
				// miss a real conflicting connection - the same class of
				// hardwareKey-mismatch bug chased at length elsewhere
				// this session (see client:checkDeviceStatus above,
				// fixed the same way).
				var suffix = ':' + host + ':' + port;
				var existingKey = _.find(_.keys(self.hardwareModels), function(key) {
					return key.slice(-suffix.length) === suffix;
				});
				var existingHardwareModel = existingKey && self.hardwareModels[existingKey];
				if (existingHardwareModel) {
					console.log('[Hardware] closing', existingKey, '- Monitor is taking over the board');
					if (typeof existingHardwareModel.close === 'function') {
						existingHardwareModel.close();
					}
					delete self.hardwareModels[existingKey];
					// The disconnect has to actually reach the device (a
					// real WiFi round trip) and its own accept loop has to
					// notice before it's ready for a new connection -
					// racing that with an immediate reconnect risked the
					// exact same silently-queued-and-ignored outcome this
					// is fixing. 500ms is comfortably more than the
					// device's own sub-100ms per-connection poll interval.
					setTimeout(connectMonitor, 500);
				} else {
					connectMonitor();
				}
			});

			socket.on('client:stopMonitor', function() {
				resumeOSC(socket.id);
				delete monitoredBy[socket.id];
				stopMonitorFor(socket.id);
				// The monitor's own 'close' no longer reports a
				// deliberate stop (see connectMonitor) - the toolbar's
				// Monitor button resets off this.
				socket.emit('server:monitorStatus', {connected: false});
			});

			// Background poll (app/scripts/views/ToolBar.js's
			// pollDeviceStatus) asking "what's this device doing right
			// now" - see DeviceStatusCheck.js for the raw-probe half of
			// this story. 'controlled'/'monitored' are determined
			// entirely server-side, from connections THIS server
			// already established (self.hardwareModels / activeMonitors)
			// - no need to ask the device at all for those, and no risk
			// of disrupting either one the way client:startMonitor above
			// deliberately does when taking over. Only falls through to
			// the actual device probe (which can't tell 'controlled'
			// from 'monitored' apart - see DeviceStatusCheck.js's own
			// comment - but doesn't need to, since we already ruled both
			// out here) when neither is currently active. Matching by
			// host:port suffix, not exact hardwareKey, since a real
			// widget's own hardwareKey is prefixed with whatever
			// deviceType it's configured with (usually "ArduinoUno", see
			// Display.js's getDeviceModelType()), not literally
			// "network" - an exact-key check here would almost never
			// match a real connection to the same device.
			socket.on('client:checkDeviceStatus', function(data) {
				var options = JSON.parse(data);
				var host = options.host, port = options.port;
				// A test launch doesn't probe the board (see Hardware.js).
				if(nlHardware.testRunWithoutHardware()) {
					socket.emit('server:deviceStatusResult', {host: host, port: port, status: null, error: 'test run: hardware off'});
					return;
				}

				// A widget's connection counts when it's to the same
				// board under another address - the toolbar set to
				// ntk-c6.local, the widget to its IP. Comparing the text
				// alone missed it, and the probe then competed with the
				// widget for the board (see SameDevice.js).
				var networkKeys = _.filter(_.keys(self.hardwareModels), function(key) {
					return key.indexOf('network:') === 0;
				});
				var keyHost = function(key) { return key.split(':')[1]; };
				var keyPort = function(key) { return key.split(':')[2]; };
				var hosts = [host].concat(_.map(networkKeys, keyHost), _.map(_.values(activeMonitors), function(m) { return m.host; }));

				SameDevice.resolveAll(hosts, function(same) {
				var isThisDevice = function(otherHost, otherPort) {
					return String(otherPort) === String(port) && same(otherHost, host);
				};

				var monitored = _.some(_.values(activeMonitors), function(monitor) {
					// .connected - a monitor that's between retries
					// isn't watching anything right now.
					return monitor.connected && isThisDevice(monitor.host, monitor.port);
				});
				if (monitored) {
					socket.emit('server:deviceStatusResult', {host: host, port: port, status: 'monitored'});
					return;
				}

				var controlled = _.some(networkKeys, function(key) {
					var model = self.hardwareModels[key];
					return model && model.connected && isThisDevice(keyHost(key), keyPort(key));
				});
				if (controlled) {
					socket.emit('server:deviceStatusResult', {host: host, port: port, status: 'controlled'});
					return;
				}

				// NTK's own connection is still being made (or retried).
				// Don't probe: the board serves one connection at a time,
				// so the probe would wait behind ours, time out and read
				// as "in use by another user" - and it could take the
				// board's attention away from ours. Board answering a
				// ping means it's there and we're getting through.
				var connecting = _.some(networkKeys, function(key) {
					return self.hardwareModels[key] !== undefined && isThisDevice(keyHost(key), keyPort(key));
				});
				if (connecting) {
					pingHost(host, function(answered) {
						socket.emit('server:deviceStatusResult', {host: host, port: port, status: answered ? 'connecting' : null});
					});
					return;
				}

				checkDeviceStatus(host, port, function(status, error, ledPin) {
					// A device serving another client (NTK on another
					// computer - it serves one at a time) doesn't answer
					// the probe either: it times out, same as a device
					// that's off. If it still answers a ping, it's on the
					// network and busy - 'in-use'. A refused connection
					// is left alone: that's a device whose NTK firmware
					// isn't running, not a busy one.
					if (!status && /timed out|ETIMEDOUT/i.test(error || '')) {
						pingHost(host, function(answered) {
							socket.emit('server:deviceStatusResult', {host: host, port: port, status: answered ? 'in-use' : null, error: error});
						});
						return;
					}
					socket.emit('server:deviceStatusResult', {host: host, port: port, status: status, error: error, ledPin: ledPin});
				});
				});
			});

			// Patcher.js's pushPatchToDevice - only for the erase case
			// (an empty-canvas push, see its own comment). client:
			// pushPatchToDevice above creates its own hardwareModel on
			// demand if nothing was already connected, so a push over
			// an otherwise-idle device leaves that freshly-made
			// connection sitting open afterward with no widget left to
			// use it - hardware-verified 2026-09-30: the device status
			// bar correctly (if confusingly) kept reporting "Controlled"
			// after an erase, because that orphaned connection genuinely
			// was still live. A real push doesn't need this - Patcher.js
			// already switches to Monitor mode after one, which closes
			// any conflicting connection as a side effect of connecting
			// (see client:startMonitor above) - but an erase has nothing
			// to monitor, so nothing else was ever closing it. Matching
			// by host:port suffix, same reasoning as the other handlers
			// here.
			socket.on('client:closeHardwareConnection', function(data) {
				var options = JSON.parse(data);
				var suffix = ':' + options.host + ':' + options.port;
				var existingKey = _.find(_.keys(self.hardwareModels), function(key) {
					return key.slice(-suffix.length) === suffix;
				});
				if (existingKey) {
					console.log('[Hardware] closing', existingKey, '- asked to by the client (erase)');
					var model = self.hardwareModels[existingKey];
					if (typeof model.close === 'function') {
						model.close();
					}
					delete self.hardwareModels[existingKey];
				}
			});

			socket.on('disconnect', function() {
				resumeOSC(socket.id);
				delete monitoredBy[socket.id];
				stopMonitorFor(socket.id);
				self.emit('clientDisconnected');
			});

		},
		sendNetworkSet: function(fieldValues) {
			// fieldValues is now a private snapshot (see next()'s
			// snapshot-and-clear) - no need to touch the live queue here
			// at all, so each item's staggered send is independent of
			// whatever's been queued since this batch was taken.
			for(var i=fieldValues.length-1; i >= 0; i--) {

				var closedFunction = function(i) {
					return function() {
						var field = fieldValues[i].field,
							value = fieldValues[i].value,
							modeRequested = fieldValues[i].modeRequested,
							model = fieldValues[i].model;

						model.set(field, value, modeRequested);
					}
				};

				closedFunction = closedFunction(i);

				setTimeout(closedFunction, 30*(i+1));
			}

		},
		loadPatch: function(options) {
			var patch = options.patch;

			// Save = keep it as the working copy and write the file. No
			// broadcast back: setMaster's 'loadPatchFromServer' made the
			// window rebuild every widget on each save, which switched
			// CloudIn/CloudOut off (they always load off) - #135.
			// Import and Clear Patch still broadcast (loadPatchFile).
			self.masterPatch = patch;
			self.writePatchFile(patch);
		},
		/**
		 * importPatch - Import: the uploaded patch goes to the window and
		 * is saved. It shared loadPatch (Save) until #135 stopped Save
		 * sending the patch back to the window, which left Import
		 * writing the file but showing nothing (2026.21.0 to
		 * 2.0.0-alpha.2, found 2026-12-16).
		 *
		 * @param {object} options - {patch}
		 * @return {void}
		 */
		importPatch: function(options) {
			var patch = options.patch;
			self.setMaster(patch);
			self.writePatchFile(patch);
			self.pruneOrphanedHardwareModels();
		},
		writePatchFile: function(patch) {
			fs.writeFile(self.getPatchPath(), JSON.stringify(patch), function(err) {
				if(err) {
					console.log(err);
				}
				else {
					console.log('file saved');
				}
				// Lets the client clear its unsaved-edits flag, and lets
				// "Save changes?" on quit wait for the file (see
				// SocketAdapter.js's savePatchAndWait).
				self.transport.sockets.emit('server:patchSaved', {ok: !err});
			});
		},
		loadPatchFile: function(options) {
			var patch = JSON.parse(options).patch;

			// Pins the old patch drove and the new one doesn't are
			// switched off - a board left connected (serial, or one the new
			// patch also uses) keeps its pins otherwise.
			var before = (self.masterPatch && self.masterPatch.mappings) || [];
			self.mappingsBeforeSettle = null;
			self.setMaster(patch);
			self.releaseDroppedOutputPins(before, patch.mappings);
			// Used by both Clear Patch and Import - either can drop or
			// replace widgets that were the only thing still referencing
			// a live hardware connection (see pruneOrphanedHardwareModels's
			// own docstring for how this was found).
			self.pruneOrphanedHardwareModels();
		},
		/**
		 * Update all registered clients with a set of changes
		 *
		 * @param {object} changes
		 * @param {Socket} socket
		 * @return {void}
		 */
		updateClients: function(changes, socket) {

			// Check if there are any changes
			var i = changes.length-1,
				changesExist = false;

			// Check if any changes were actually passed to this function
			while(i >= 0) {
				if(changes[i] && changes[i].changedAttributes !== false) {
					changesExist = this.areChangesNew(changes[i]);
					if(changesExist) {
						// short circuit the while loop if we found one
						i = -1;
					}
				}

				i--;
			}

			// If we have a set of changes passed
			if(changesExist) {

				// Update the master model reference and then update the clients
				this.updateMaster(changes);
				if(socket) {
					socket.broadcast.emit('server:clientModelUpdate', changes);
				}
				else {
					this.transport.emit('server:clientModelUpdate', changes);
				}
			}
		},
		areChangesNew: function(widgetChanges) {
			var masterWidget = _.findWhere(this.masterPatch.widgets, {wid: widgetChanges.wid}),
				changesExist = false;

			if(masterWidget) {
				var changedAttributes = widgetChanges.changedAttributes;

				for(var attribute in changedAttributes) {
					// Casting should be fine here since we are dealing with strings converted to numbers, etc. No double equal used for that reason.
					if(masterWidget[attribute] != changedAttributes[attribute]) {
						changesExist = true;
					}
				}
			}
			else {
				// if we don't find a master widget, then it is a new widget and therefore changes are new
				changedExist = true;
			}

			return changesExist;
		},
    getPatchPath: function() {
      // Test launches (NTK_SCRATCH_PATCH=/some/file.ntk) load and save
      // their own file, never the user's patch - see electronApp.js.
      if (process.env.NTK_SCRATCH_PATCH) {
        return process.env.NTK_SCRATCH_PATCH;
      }
      var commandLineDir = "server/modules/nlMultiClientSync";
      var str = __dirname.substr(-1*(commandLineDir.length));

      if (str == commandLineDir) { // running from the command line
        return __dirname + '/../../currentPatch.ntk';
      }
      else if (process.versions.electron) {
        // A packaged build runs out of app.asar, a read-only archive - writing
        // "into" it (e.g. __dirname + '/../../currentPatch.ntk') silently fails
        // (ENOTDIR), so save/load never actually persist. Use Electron's real
        // per-user writable data directory instead.
        return require('electron').app.getPath('userData') + '/currentPatch.ntk';
      }
      else { // running from the built app package outside Electron (e.g. plain node)
        return __dirname + '/../../currentPatch.ntk';
      }
    }
	};

	return new MultiClientSync(options);
};
