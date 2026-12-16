define([], function() {
	'use strict';

	/**
	 * IpcSocket - the window side of NTK's window <-> server messages,
	 * over Electron IPC instead of socket.io (plans/socketio-removal.md).
	 * It has the parts of a socket.io client socket that SocketAdapter.js
	 * uses - on, once, emit, plus 'connect' - so SocketAdapter's message
	 * names stay as they were. The server side is
	 * server/modules/nlMultiClientSync/IpcTransport.js; the two talk
	 * through window.ntkBridge (server/preload.js).
	 *
	 * Data goes as JSON text, as socket.io sent it.
	 */
	var IpcSocket = function() {
		var self = this,
			bridge = window.ntkBridge;
		this.handlers = {};
		this.connected = false;
		if(!bridge) {
			console.error('IpcSocket: no ntkBridge - NTK must run in its own window (Electron)');
			return;
		}
		bridge.onMessage(function(name, json) {
			var data;
			try { data = json === undefined || json === null ? undefined : JSON.parse(json); }
			catch(e) { console.error('IpcSocket: bad message', name, e); return; }
			self.receive(name, data);
		});
		bridge.send('ntk:hello');
		// As socket.io: 'connect' comes after the handlers are set up,
		// in the same turn SocketAdapter binds them.
		setTimeout(function() {
			self.connected = true;
			self.receive('connect');
		}, 0);
	};

	IpcSocket.prototype = {
		on: function(name, fn) {
			(this.handlers[name] = this.handlers[name] || []).push(fn);
			return this;
		},
		once: function(name, fn) {
			var self = this,
				wrapper = function() {
					self.off(name, wrapper);
					fn.apply(this, arguments);
				};
			return this.on(name, wrapper);
		},
		off: function(name, fn) {
			var list = this.handlers[name];
			if(list) {
				var i = list.indexOf(fn);
				if(i !== -1) { list.splice(i, 1); }
			}
			return this;
		},
		emit: function(name, data) {
			if(!window.ntkBridge) { return this; }
			window.ntkBridge.send(name, data === undefined ? undefined : JSON.stringify(data));
			return this;
		},
		receive: function(name, data) {
			var list = (this.handlers[name] || []).slice();
			for(var i = 0; i < list.length; i++) {
				try { list[i].call(this, data); }
				catch(e) { console.error('IpcSocket: error handling "' + name + '"', e); }
			}
		},
	};

	return IpcSocket;
});
