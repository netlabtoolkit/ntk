define([
	'IpcSocket',
	'utils/PatchFormat',
],
function( IpcSocket, PatchFormat ) {
	'use strict';

	var SocketAdapter = function() {
		this.bindToSocketServer();
		window.app.serverMode = true;
	};


	SocketAdapter.prototype = {
		bindToSocketServer: function() {
			// Electron IPC (IpcSocket.js), socket.io until 2026-12
			// (plans/socketio-removal.md). Same calls, same message names.
			var self = this;
			var socket = this.socket = new IpcSocket();

			this.registerInboundServerEvents(socket);
			this.registerOutboundClientEvents(socket);

		},
		registerInboundServerEvents: function registerInboundServerEvents(socket) {
			socket.on("loadPatchFromServer", function(data) {
				window.app.vent.trigger('ToolBar:loadPatch', data);
			});

			socket.on("serverActive", function(serverActive) {
				window.app.serverMode = serverActive;
				window.app.vent.trigger('serverActive', serverActive);
			});

			socket.on("connect", function() {
				self.connected = true;
				window.app.vent.trigger("socket:connected");
			});

			socket.on("error", function(err){
				console.log("ERROR: ", err);
			});

			// MODEL AND PATCH UPDATES
			
			// MODEL UPDATE
			socket.on("server:clientModelUpdate", function(data){
				window.app.vent.trigger('updateWidgetModelFromServer', data);
			});

			// MAPPING UPDATE
			socket.on('server:clientMappingUpdate', function(data) {
				window.app.vent.trigger('updateWidgetMappingFromServer', JSON.parse( data ));
			});

			// DEVICE UPDATE
			socket.on("receivedModelUpdate", function(data){
				if(window.app && window.app.vent) {
					window.app.vent.trigger("receivedDeviceModelUpdate", data);
				}
			});
			//END MODEL AND PATCH UPDATES

			// A hardware connection (any Network device) failed to
			// connect at all - a bad/unset IP, wrong port, or an
			// unreachable device generally. See NetworkModel.js's own
			// comment for why this used to fail completely silently.
			// An established device connection dropped (see
			// nlMultiClientSync.js's connectionLost) - MonitorController
			// owns the "make this device's widgets reconnect" logic.
			socket.on("server:hardwareConnectionLost", function(info) {
				window.app.vent.trigger('hardwareConnectionLost', info);
			});

			// The server wrote currentPatch.ntk (File > Save).
			socket.on("server:patchSaved", function(result) {
				if(result && result.ok) {
					window.app.patchDirty = false;
				}
			});

			// For electronApp.js's "Save changes?" on quit: save, and
			// resolve true once the server confirms the file is written
			// (false if it fails or doesn't answer in 5s), so the window
			// isn't closed before the save lands.
			window.app.savePatchAndWait = function() {
				return new Promise(function(resolve) {
					var settled = false;
					var finish = function(ok) {
						if(settled) { return; }
						settled = true;
						resolve(ok);
					};
					socket.once("server:patchSaved", function(result) {
						finish(!!(result && result.ok));
					});
					// Nothing is written while a newer NTK's patch is open
					// (savePatchToServer) - quitting goes ahead.
					if(window.app.patchTooNew) { finish(true); return; }
					setTimeout(function() { finish(false); }, 5000);
					window.app.vent.trigger('ToolBar:savePatch');
				});
			};

			socket.on("server:hardwareConnectionFailed", function(info) {
				window.app.vent.trigger('hardwareConnectionFailed', info);
			});

			// The device accepts the connection but never answers -
			// almost always because it's serving another client (see
			// nlMultiClientSync.js's connectionLost).
			socket.on("server:hardwareInUse", function(info) {
				window.app.vent.trigger('hardwareInUse', info);
			});

			// Generic hardware-model status channel (see
			// nlMultiClientSync.js's bindModelToTransport) - currently
			// only CloudModel.js emits this, for CloudIn/CloudOut's
			// connected/disconnected indicator, but any future hardware
			// model can reuse it the same way.
			socket.on("server:hardwareStatus", function(data) {
				window.app.vent.trigger('hardwareStatus', data);
			});

			// What a hardware model actually published, separate from
			// incoming values - currently only CloudOut.js listens, to
			// show what really went out (matters with averaging/
			// throttling on, where it can differ from the current dial).
			socket.on("server:hardwarePublished", function(data) {
				window.app.vent.trigger('hardwarePublished', data);
			});

			// List of currently connected serial ports, for the Serial device port picker
			socket.on("serialPortList", function(ports) {
				window.app.vent.trigger('serialPortList', ports);
			});

			socket.on("disconnect", function() {
				self.connected = false;
			});

			// Monitor mode (see MonitorController.js) - the server relays
			// StandaloneMonitor's 'value'/status events. server:monitorValue
			// is a BATCHED array of {wid, fields} (nlMultiClientSync.js
			// coalesces everything that arrived within a short window into
			// one emit, not one emit per widget - see its own comment for
			// why: this exact old socket.io version choked on several
			// synchronous same-tick emits).
			socket.on("server:monitorValue", function(batch) {
				for (var i = 0; i < batch.length; i++) {
					window.app.vent.trigger('monitorValue', batch[i]);
				}
			});
			socket.on("server:monitorStatus", function(status) {
				window.app.vent.trigger('monitorStatus', status);
			});

			// Push/pull the standalone patch (see plans/standalone-
			// patch-export.md's "Push/Pull standalone patch" section) -
			// Patcher.js's pushPatchToDevice/pullPatchFromDevice trigger
			// the client: side below, this relays the hardware model's
			// pushPatch()/pullPatch() callback result back.
			socket.on("server:pushPatchResult", function(result) {
				window.app.vent.trigger('pushPatchResult', result);
			});
			socket.on("server:pullPatchResult", function(result) {
				window.app.vent.trigger('pullPatchResult', result);
			});

			// Background "is this device idle with a standalone patch
			// loaded" poll (see DeviceStatus.js) - result.status is
			// 'waiting', 'standalone', 'in-use', or null (unreachable).
			socket.on("server:deviceStatusResult", function(result) {
				window.app.vent.trigger('deviceStatusResult', result);
			});

		},
		registerOutboundClientEvents: function registerClientEvents(socket) {
			// MODEL AND PATCH UPDATES
			var deviceUpdateThrottleID = undefined;

			// MODEL
			window.app.vent.on('widgetUpdate', function(options){
				if(window.app.server || !window.app.serverMode) {
					socket.emit('client:sendModelUpdate', options);
				}
			});

			var sendQueue = [];
			// DEVICE MODEL
			window.app.vent.on('sendDeviceModelUpdate', function(options) {

				if(window.app.server || !window.app.serverMode) {

					// Queue and package multiple messages
					var field = _.keys(options.model);

					// Replace an older queued value for the same pin ON THE
					// SAME DEVICE only - without the modelType check, two
					// boards each driving a pin with the same name dropped
					// each other's pending update. The newer value goes to
					// the end of the queue, after anything queued in between.
					// (A "previouslyQueued" check before this called
					// _.findWhere with a function, which underscore 1.4.4
					// treats as no condition and answers null - it never did
					// anything, so it's gone.)
					sendQueue = _.reject(sendQueue, function(entry) {
						return entry.modelType === options.modelType && entry.model[field] !== undefined;
					});

					sendQueue.push(options);

					// THROTTLE THESE
					// A throttle, not a debounce: if a send is already
					// scheduled, leave it alone - the queue above already
					// holds the newest value for it to pick up. This used
					// to cancel and re-arm the 10ms timer on every update,
					// so a stream of updates arriving less than 10ms apart
					// kept pushing the send back and NOTHING went out until
					// the stream paused. Dragging a dial on a 120Hz display
					// produces updates every ~8ms: the servo (or any
					// output) sat still for the whole drag and only moved
					// once the mouse stopped (found 2026-10-05: "it is slow
					// when I drag the dial"). At 60Hz the gap is ~16ms, so
					// the timer always fired in between and this never
					// showed.
					if(deviceUpdateThrottleID !== undefined) {
						return;
					}

					deviceUpdateThrottleID = setTimeout(function() {
						// In the order they happened. This loop used to run
						// backwards, newest first: a DCC Throttle's speed and
						// an emergency stop in the same 10ms reached the
						// station as stop, then speed - and the train started
						// again (found 2026-10-31).
						for(var i=0; i<sendQueue.length; i++) {
							socket.emit('sendModelUpdate', sendQueue[i]);
						}

						deviceUpdateThrottleID = undefined;

						sendQueue.length = 0;
					}.bind(this), 10);
				}
			});



			// MAPPING
			// Takes the current mappings and pushes them ALL to the server
			window.app.vent.on('updateModelMappings', function(mappings) {
				if(window.app.server || !window.app.serverMode) {
					socket.emit('client:updateModelMappings', JSON.stringify( mappings ));
				}
			});

			// Updates the source mappings directly from the model, MERGING changes for that model only
			window.app.vent.on('Widget:updateSourceMappings', function(wid, sources) {
				if(window.app.server || !window.app.serverMode) {
					var options = {
						wid: wid,
						mappings: sources
					};

					socket.emit('client:sendSourceMappingUpdate', JSON.stringify( options ));
				}
			});



			// Options here are the wid of the model
			window.app.vent.on('addWidget', function(widgetModel) {
				if(window.app.server || !window.app.serverMode) {
					socket.emit('client:addWidget', JSON.stringify( widgetModel ));
				}
			});
			window.app.vent.on('removeWidget', function(widgetWID) {
				if(window.app.server || !window.app.serverMode) {
					socket.emit('client:removeWidget', widgetWID);
				}
			});

			// END MODEL AND PATCH UPDATES


			// Import (ToolBar.loadPatch): the patch, its code already
			// paused, replaces the window's and is saved.
			window.app.vent.on('ToolBar:importPatch', function(patchJSON) {
				if(window.app.server || !window.app.serverMode) {
					socket.emit('client:importPatch', patchJSON);
				}
			});
			window.app.vent.on('clearPatch', function(patch) {
				if(window.app.server || !window.app.serverMode) {
					socket.emit('client:clearPatch', JSON.stringify( patch ));
				}
			});
			window.app.vent.on('Widget:hardwareSwitch', function(portAndMode) {
				if(window.app.server || !window.app.serverMode) {
					socket.emit('client:changeIOMode', JSON.stringify( portAndMode ));
				}
			});

			window.app.vent.on('Widget:pushPatchToDevice', function(options) {
				if(window.app.server || !window.app.serverMode) {
					socket.emit('client:pushPatchToDevice', JSON.stringify( options ));
				}
			});
			// Display widget's three composed OLED lines - not a pin
			// write (see StandardFirmataModel.js's sendDisplayText), so
			// it's its own event rather than going through
			// sendDeviceModelUpdate below.
			window.app.vent.on('Widget:sendDisplayText', function(options) {
				if(window.app.server || !window.app.serverMode) {
					socket.emit('client:sendDisplayText', JSON.stringify( options ));
				}
			});
			// NeoPixel widget's config message - same non-pin-write shape
			// as Widget:sendDisplayText above (see StandardFirmataModel
			// .js's sendNeoPixelConfig).
			window.app.vent.on('Widget:sendNeoPixelConfig', function(options) {
				if(window.app.server || !window.app.serverMode) {
					socket.emit('client:sendNeoPixelConfig', JSON.stringify( options ));
				}
			});
			window.app.vent.on('Widget:pullPatchFromDevice', function(options) {
				if(window.app.server || !window.app.serverMode) {
					socket.emit('client:pullPatchFromDevice', JSON.stringify( options ));
				}
			});

			window.app.vent.on('loadPatchFileToServer', function(patch) {
				if(window.app.server || !window.app.serverMode) {
					socket.emit('loadPatchFile', {patch: JSON.stringify(patch)});
				}
			});

			window.app.vent.on('savePatchToServer', function(options) {

				var collection = options.collection,
				mappings = options.mappings;

				// A patch from a newer NTK is open (Patcher.loadPatch): don't
				// write over it. Answer as saved, so quitting isn't held up.
				if(window.app.patchTooNew) {
					if(window.app.Patcher && window.app.Patcher.Controller && window.app.Patcher.Controller.showToast) {
						window.app.Patcher.Controller.showToast('Not saved: this patch is from a newer NTK');
					}
					return;
				}
				var saveConfig = PatchFormat.stamp({
					widgets: collection.toJSON(),
					mappings: mappings,
				});
				// Where the canvas is panned, so the patch opens there
				// again (Patcher.restoreView).
				var patcher = window.app.Patcher && window.app.Patcher.Controller;
				if(patcher && patcher.gridOrigin) {
					var origin = patcher.gridOrigin();
					saveConfig.view = {x: Math.round(origin.x), y: Math.round(origin.y)};
					// The toolbar's Stage button (Patcher.setStageHidden) -
					// as it was before zooming out, which hides the stage.
					var zoomedOut = (patcher.zoom || 1) < 1;
					if(zoomedOut ? patcher.stageHiddenBeforeZoom : patcher.stageHidden) { saveConfig.view.stageHidden = true; }
					if(zoomedOut) { saveConfig.view.zoomedOut = true; }
				}

				saveConfig = {patch: saveConfig};
				socket.emit('saveCurrentPatch', JSON.stringify(saveConfig));
			});

			window.app.vent.on('ToolBar:toggleServer', function(options) {
				socket.emit('client:toggleServer');
				window.app.serverMode = !window.app.serverMode;
			});

			window.app.vent.on('listSerialPorts', function() {
				socket.emit('client:listSerialPorts');
			});

			window.app.vent.on('startMonitor', function(options) {
				socket.emit('client:startMonitor', options);
			});
			window.app.vent.on('stopMonitor', function() {
				socket.emit('client:stopMonitor');
			});

			window.app.vent.on('checkDeviceStatus', function(options) {
				socket.emit('client:checkDeviceStatus', JSON.stringify(options));
			});

			window.app.vent.on('closeHardwareConnection', function(options) {
				socket.emit('client:closeHardwareConnection', JSON.stringify(options));
			});
		},
	};

	return SocketAdapter;
});
