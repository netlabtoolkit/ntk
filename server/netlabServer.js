
module.exports = function(options) {
'use strict';

	return new Promise( (resolve, reject)  => {
// Create hardware device factory
var nlHardware = require('./modules/nlHardware/Hardware'),
	// The window's messages come over Electron IPC (socket.io until
	// 2026-12: plans/socketio-removal.md). NTK only runs inside
	// Electron now - no npm start / browser access.
	IpcTransport = require('./modules/nlMultiClientSync/IpcTransport');

// Some options
var serverPort = parseInt(process.env.NTK_PORT, 10) || 9001;   // NTK_PORT: see electronApp.js

// The currently selected/attached hardware devices, instantiated on demand
// per deviceType:address:port key (see nlMultiClientSync.js registerClient)
var deviceControllers = {};

// Create a WEB SERVER then create a transport tied to the webserver
var nlWebServer = new require('./modules/nlWebServer/nlWebServer')({port: serverPort});

nlWebServer.start()
	.then(function(server) {
		var io = IpcTransport(require('electron').ipcMain);

		// Passing the deviceControllers model to the clientSync before having the server specific version
		var clientSync = require('./modules/nlMultiClientSync/nlMultiClientSync')({transport: io, models: deviceControllers });
		// Starts unlocked (Edit ON) -- the Electron window is always the sole client,
		// so there's no autonomous headless system to hand control back and forth with.
		var serverActivated = false;

		// Import (the toolbar button and File > Import): the uploaded
		// patch replaces the window's and is saved.
		nlWebServer.on('loadPatch', function(options) {
			clientSync.importPatch(options);
		});

		// Toggle editing control between the autonomous server and this web-based client
		// (drives the "Edit ON"/"Edit OFF" button and the canvas RestrictiveOverlay lock)
		clientSync.on('toggleServer', function() {
			if(serverActivated) {
				console.log('client takes over, standalone system stopping');
				serverActivated = false;
				for(var deviceType in deviceControllers) {
					deviceControllers[deviceType].setPollSpeed('fast');
				}
				clientSync.emit('notify:serverActive', false);
			}
			else {
				console.log('client rescinds control, standalone system starting');
				serverActivated = true;
				for(var deviceType in deviceControllers) {
					deviceControllers[deviceType].setPollSpeed('slow');
				}
				clientSync.emit('notify:serverActive', true);
			}
		});

		resolve();
	})
	.catch((err) => {
		console.log('error:', err);

		resolve();
	});

});
};
