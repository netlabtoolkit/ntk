/**
 * IpcTransport - the server side of NTK's window <-> server messages,
 * over Electron IPC instead of socket.io (plans/socketio-removal.md,
 * step 1). It has the few parts of socket.io's API that
 * nlMultiClientSync.js uses, so that file and its ~40 message names
 * stay as they were:
 *
 *   transport.on('connection', fn(socket))   a window connected
 *   transport.emit(name, data)               to every window
 *   transport.sockets.emit(name, data)       the same
 *   socket.id
 *   socket.on(name, fn) / socket.once(name, fn)
 *   socket.emit(name, data)                  to that window
 *   socket.broadcast.emit(name, data)        to every other window
 *   socket.on('disconnect', fn)              window closed or reloaded
 *
 * The window side is app/scripts/IpcSocket.js, through the ntkBridge
 * in server/preload.js. Messages go as JSON text, as socket.io sent
 * them: a value socket.io quietly dropped (a function, undefined)
 * would make Electron's own copying throw.
 *
 * A window "connects" with its first message (IpcSocket sends
 * 'ntk:hello' as soon as it's made), and disconnects when it reloads
 * or closes - socket.io did the same, and nlMultiClientSync stops a
 * monitor and resumes OSC on disconnect.
 */
'use strict';

var events = require('events');

var TO_WINDOW = 'ntk:toWindow',
	TO_SERVER = 'ntk:toServer';

module.exports = function IpcTransport(ipcMain) {
	var transport = new events.EventEmitter(),
		sockets = {},   // by webContents id
		watched = {},   // windows whose reload/close is watched
		emitEvent = events.EventEmitter.prototype.emit;

	transport.setMaxListeners(0);

	var send = function(contents, name, data) {
		if(!contents || contents.isDestroyed()) { return; }
		contents.send(TO_WINDOW, name, data === undefined ? undefined : JSON.stringify(data));
	};

	var others = function(id) {
		return Object.keys(sockets).filter(function(k) { return String(k) !== String(id); }).map(function(k) { return sockets[k]; });
	};

	var Socket = function(contents) {
		var socket = new events.EventEmitter();
		socket.setMaxListeners(0);
		socket.id = 'ipc-' + contents.id;
		socket.contents = contents;
		// Incoming messages are emitted on the socket itself (as
		// socket.io did), so socket.emit is kept for the ones going out.
		socket.receive = function(name, args) {
			emitEvent.apply(socket, [name].concat(args));
		};
		socket.emit = function(name, data) {
			send(contents, name, data);
			return true;
		};
		socket.broadcast = {
			emit: function(name, data) {
				others(contents.id).forEach(function(s) { s.emit(name, data); });
				return true;
			},
		};
		return socket;
	};

	var disconnect = function(id) {
		var socket = sockets[id];
		if(!socket) { return; }
		delete sockets[id];
		socket.receive('disconnect', []);
	};

	var connect = function(contents) {
		var id = contents.id;
		if(sockets[id]) { return sockets[id]; }
		var socket = sockets[id] = Socket(contents);
		// A reload is a new page: the old one disconnects, and the new
		// page's hello connects again. Watched once per window, however
		// often it reloads.
		if(!watched[id]) {
			watched[id] = true;
			contents.on('did-start-navigation', function(details) {
				if(details && (details.isMainFrame === false || details.isSameDocument)) { return; }
				disconnect(id);
			});
			contents.once('destroyed', function() {
				delete watched[id];
				disconnect(id);
			});
		}
		emitEvent.call(transport, 'connection', socket);
		return socket;
	};

	ipcMain.on(TO_SERVER, function(event, name, json) {
		var contents = event.sender;
		// Each page says hello first (IpcSocket). A hello is always a
		// new page, so it connects afresh even if the old one's
		// disconnect hasn't been seen yet.
		if(name === 'ntk:hello') {
			disconnect(contents.id);
			connect(contents);
			return;
		}
		var socket = sockets[contents.id];
		// No hello since the last reload: the old page's last words as
		// it unloads. socket.io dropped those too, once it had
		// disconnected; taking them as a new page connecting sent the
		// patch to the page on its way out, and the new one opened
		// empty (found in testing, 2026-12-16).
		if(!socket) { return; }
		var args = json === undefined || json === null ? [] : [JSON.parse(json)];
		socket.receive(name, args);
	});

	// To every window.
	transport.emit = function(name, data) {
		Object.keys(sockets).forEach(function(k) { sockets[k].emit(name, data); });
		return true;
	};
	transport.sockets = {emit: transport.emit};

	return transport;
};
