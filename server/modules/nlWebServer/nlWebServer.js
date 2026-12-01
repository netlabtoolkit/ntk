module.exports = function(options) {
	// Last resort
	process.on('uncaughtException', (err) => {
		console.log('error:', err, new Error().stack);
	});

	var express = require('express');
		_ = require('underscore'),
		http = require('http'),
		path = require('path'),
		fs = require('fs'),
		events = require('events'),
		formidable = require('formidable'),
		router = require("./routes");


	events.EventEmitter.call(this);
	_.extend(this, events.EventEmitter.prototype);

	var port = options.port || '9001';
	this.port = port;


	app = express();

	// Setup routes
	app.use(router(this));

	this.server = http.createServer(app);

	WebServer = {
		/**
		 * start the server listening and return a Promise
		 *
		 * @return {Promise}
		 */
		start: function() {
			var server = this.server,
				port = this.port;

			return new Promise(function(resolve, reject) {
				// A test launch (NTK_SCRATCH_PATCH, see CLAUDE.md) with
				// another NTK already running can't get the port - and
				// its window then loads from the running NTK's server
				// and edits that patch, not the scratch one (2026-11-05:
				// a test widget landed in the user's open patch). Quit
				// instead.
				server.on('error', function(err) {
					if(err.code === 'EADDRINUSE' && process.env.NTK_SCRATCH_PATCH) {
						console.error('NTK test launch: port ' + port + ' is in use - another NTK is running. Quitting so this window cannot edit its patch.');
						process.exit(1);
					}
				});
				// This computer only (2026-12-01). With no address it listened
				// on every network interface, so anyone on the same WiFi -
				// e.g. a workshop - could reach port 9001 and the 2014-era
				// socket.io behind it. Nothing needs it from outside: NTK
				// connects out to the boards, never the other way round.
				// The window still loads http://localhost:9001 (its browser
				// storage is tied to that address); Chromium reaches
				// 127.0.0.1 for localhost.
				server.listen(port, '127.0.0.1', function(){
					console.log('Webserver has started!');

					resolve(server);
				});
			});
		},
	}


	_.extend(this, WebServer);
	return this;
};
