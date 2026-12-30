/**
 * BoardSerial - a board's CircuitPython REPL over Web Serial, for Set Up
 * Board's serial route (utils/BoardSetup.js): a XIAO ESP32-C6 has no
 * USB drive, so its files go through the REPL.
 *
 * A port of firmware/tools/reference/load_board.py's SerialBoard, by way of the
 * Windows spike (plans/alpha-6.md: 47 files in 36 s): the raw REPL,
 * raw-paste mode when the board offers it, each file sent in 1 KB base64
 * blocks to a .tmp file, its byte count checked, renamed into place, and
 * its CRC-32 compared with ours.
 *
 * Plain ES5 with promises: the build's minifier (r.js uglify2) reads
 * nothing newer.
 */
define([], function() {
	'use strict';

	var HELPERS = [
		'import os, binascii',
		'def _mkdirs(p):',
		'    cur = ""',
		'    for part in p.split("/")[:-1]:',
		'        if part:',
		'            cur += "/" + part',
		'            try:',
		'                os.mkdir(cur)',
		'            except OSError:',
		'                pass',
		'def _W(b):',
		'    global _n',
		'    _n += _f.write(binascii.a2b_base64(b))',
		'    _f.flush()',
		'    if hasattr(os, "sync"):',
		'        os.sync()',
		'def _sum(p):',
		'    try:',
		'        f = open(p, "rb")',
		'    except OSError:',
		'        return "none"',
		'    s = 0',
		'    while True:',
		'        b = f.read(1024)',
		'        if not b:',
		'            break',
		'        s = binascii.crc32(b, s)',
		'    f.close()',
		'    return "crc:%d" % (s & 0xffffffff)',
		'def _wifi():',
		'    try:',
		'        with open("/settings.toml") as f:',
		'            t = f.read()',
		'        i = t.find("NTK_WIFI_SSID")',
		'        return i >= 0 and t[i:].split("\\n")[0].split("=", 1)[-1].strip().strip(\'"\') not in ("", "your-wifi-name")',
		'    except OSError:',
		'        return False',
		''
	].join('\n');

	var enc = new TextEncoder();
	var dec = new TextDecoder();
	function sleep(ms) { return new Promise(function(r) { setTimeout(r, ms); }); }

	var CRC_TABLE = (function() {
		var t = [], c, n, k;
		for(n = 0; n < 256; n++) {
			c = n;
			for(k = 0; k < 8; k++) { c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; }
			t[n] = c >>> 0;
		}
		return t;
	})();
	function crc32(bytes) {
		var crc = 0xffffffff;
		for(var i = 0; i < bytes.length; i++) { crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8); }
		return (crc ^ 0xffffffff) >>> 0;
	}
	function base64(bytes) {
		var s = '';
		for(var i = 0; i < bytes.length; i += 0x8000) { s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); }
		return btoa(s);
	}
	function py(s) { return JSON.stringify(s); }

	function Board(port) {
		this.port = port;
		this.buf = new Uint8Array(0);
		this.rawPaste = true;
		this.lost = null;
		this.wake = null;
	}

	Board.prototype.open = function() {
		var self = this;
		return this.port.open({ baudRate: 115200 }).then(function() {
			self.reader = self.port.readable.getReader();
			self.writer = self.port.writable.getWriter();
			self.reading = (function pump() {
				return self.reader.read().then(function(r) {
					if(r.done) { return; }
					var b = new Uint8Array(self.buf.length + r.value.length);
					b.set(self.buf);
					b.set(r.value, self.buf.length);
					self.buf = b;
					if(self.wake) { var w = self.wake; self.wake = null; w(); }
					return pump();
				});
			})().catch(function(e) {
				self.lost = e || new Error('port lost');
				if(self.wake) { var w = self.wake; self.wake = null; w(); }
			});
		});
	};

	Board.prototype.close = function() {
		var self = this;
		try { this.writer.releaseLock(); } catch(e) {}
		return Promise.resolve(this.reader && this.reader.cancel()).catch(function() {})
			.then(function() { return self.reading; })
			.then(function() { try { self.reader.releaseLock(); } catch(e) {} return self.port.close(); })
			.catch(function() {});
	};

	Board.prototype.write = function(s) {
		return this.writer.write(typeof s === 'string' ? enc.encode(s) : s);
	};

	// Resolves when bytes arrive or 200 ms pass; false once the deadline is gone.
	Board.prototype.waitData = function(deadline) {
		var self = this;
		if(this.lost) { return Promise.reject(new Error('The board\'s USB connection closed')); }
		var left = deadline - Date.now();
		if(left <= 0) { return Promise.resolve(false); }
		return new Promise(function(r) {
			self.wake = r;
			setTimeout(r, Math.min(left, 200));
		}).then(function() { return true; });
	};

	Board.prototype.find = function(seq) {
		outer: for(var i = 0; i + seq.length <= this.buf.length; i++) {
			for(var j = 0; j < seq.length; j++) { if(this.buf[i + j] !== seq[j]) { continue outer; } }
			return i;
		}
		return -1;
	};

	Board.prototype.readUntil = function(ending, secs) {
		var self = this;
		var seq = typeof ending === 'string' ? enc.encode(ending) : ending;
		var deadline = Date.now() + secs * 1000;
		return (function check() {
			var i = self.find(seq);
			if(i >= 0) {
				var d = self.buf.slice(0, i + seq.length);
				self.buf = self.buf.slice(i + seq.length);
				return Promise.resolve(d);
			}
			return self.waitData(deadline).then(function(more) {
				if(!more) { throw new Error('No answer from the board (waited ' + secs + ' s)'); }
				return check();
			});
		})();
	};

	Board.prototype.readExact = function(n, secs) {
		var self = this;
		var deadline = Date.now() + secs * 1000;
		return (function check() {
			if(self.buf.length >= n) {
				var d = self.buf.slice(0, n);
				self.buf = self.buf.slice(n);
				return Promise.resolve(d);
			}
			return self.waitData(deadline).then(function(more) {
				if(!more) { throw new Error('No answer from the board'); }
				return check();
			});
		})();
	};

	// Stops whatever runs and gets the raw REPL: Ctrl-C three times, a
	// key (CircuitPython says "Press any key to enter the REPL"), Ctrl-A.
	// Resolves false if there's no CircuitPython REPL after `tries`.
	Board.prototype.enterRaw = function(tries) {
		var self = this;
		var left = tries || 6;
		return (function attempt() {
			return self.write('\x03').then(function() { return sleep(100); })
				.then(function() { return self.write('\x03'); }).then(function() { return sleep(100); })
				.then(function() { return self.write('\x03'); }).then(function() { return sleep(300); })
				.then(function() { return self.write('\r'); }).then(function() { return sleep(300); })
				.then(function() { self.buf = new Uint8Array(0); return self.write('\x01'); })
				.then(function() { return self.readUntil('raw REPL; CTRL-B to exit\r\n>', 2); })
				.then(function() { return true; }, function(e) {
					if(self.lost) { throw e; }
					return --left > 0 ? attempt() : false;
				});
		})();
	};

	Board.prototype.sendRawPaste = function(data) {
		var self = this;
		return this.write('\x05A\x01').then(function() { return self.readExact(2, 3); }).then(function(resp) {
			if(!(resp[0] === 0x52 && resp[1] === 1)) {
				return (resp[1] !== 0 ? self.readUntil('>', 1).catch(function() {}) : Promise.resolve()).then(function() { return false; });
			}
			return self.readExact(2, 3).then(function(hdr) {
				var win = hdr[0] | (hdr[1] << 8), remain = win, i = 0;
				return (function sendMore() {
					if(i >= data.length) {
						return self.write('\x04').then(function() { return self.readUntil('\x04', 10); }).then(function() { return true; });
					}
					if(remain === 0 || self.buf.length) {
						return self.readExact(1, 10).then(function(c) {
							if(c[0] === 1) { remain += win; return sendMore(); }
							if(c[0] === 4) { return self.write('\x04').then(function() { return true; }); }
							throw new Error('Unexpected byte ' + c[0] + ' from the board');
						});
					}
					var piece = data.subarray(i, i + remain);
					remain -= piece.length;
					i += piece.length;
					return self.write(piece).then(sendMore);
				})();
			});
		});
	};

	// Runs code on the board; resolves with what it printed.
	Board.prototype.run = function(code, secs) {
		var self = this;
		var data = enc.encode(code);
		var sent = this.rawPaste ? this.sendRawPaste(data) : Promise.resolve(false);
		return sent.then(function(pasted) {
			if(pasted) { return; }
			self.rawPaste = false;
			var i = 0;
			return (function more() {
				if(i >= data.length) {
					return self.write('\x04').then(function() { return self.readExact(2, 5); }).then(function(ok) {
						if(dec.decode(ok) !== 'OK') { throw new Error('The board didn\'t take the command'); }
					});
				}
				var piece = data.subarray(i, i + 127);
				i += 127;
				return self.write(piece).then(function() { return sleep(10); }).then(more);
			})();
		}).then(function() {
			return self.readUntil('\x04>', secs || 30);
		}).then(function(resp) {
			var body = dec.decode(resp.subarray(0, resp.length - 2));
			var k = body.indexOf('\x04');
			var err = body.slice(k + 1).trim();
			if(err) { throw new Error('The board said: ' + err); }
			return body.slice(0, k);
		});
	};

	Board.prototype.start = function() {
		return this.run(HELPERS);
	};

	// What the board is: {circuitPython: '11.0.1', boardId, hasSettings}.
	Board.prototype.identify = function() {
		return this.run('import sys, board\nprint(".".join(str(x) for x in sys.implementation.version[:3]))\nprint(board.board_id)\nprint(_wifi())')
			.then(function(out) {
				var lines = out.trim().split(/\r?\n/);
				return { circuitPython: lines[0], boardId: lines[1], hasSettings: lines[2] === 'True' };
			});
	};

	// Copies one file unless the board has it exactly. Resolves true if written.
	Board.prototype.writeFile = function(rel, data) {
		var self = this;
		var p = '/' + rel;
		var want = 'crc:' + crc32(data);
		return this.run('print(_sum(' + py(p) + '))').then(function(have) {
			if(have.trim() === want && rel !== 'code.py') { return false; }
			var tmp = p + '.tmp';
			var i = 0;
			return self.run('_mkdirs(' + py(p) + ')\n_f = open(' + py(tmp) + ', "wb")\n_n = 0').then(function more() {
				if(i >= data.length) { return; }
				var block = data.subarray(i, i + 1024);
				i += 1024;
				return self.run('_W("' + base64(block) + '")').then(more);
			}).then(function() {
				return self.run('_f.close()\nprint(_n)');
			}).then(function(n) {
				if(parseInt(n, 10) !== data.length) { throw new Error(rel + ': the board wrote ' + n.trim() + ' of ' + data.length + ' bytes'); }
				return self.run('try:\n    os.remove(' + py(p) + ')\nexcept OSError:\n    pass\nos.rename(' + py(tmp) + ', ' + py(p) + ')\nif hasattr(os, "sync"):\n    os.sync()\nprint(_sum(' + py(p) + '))');
			}).then(function(sum) {
				if(sum.trim() !== want) { throw new Error(rel + ': the copy on the board differs'); }
				return true;
			});
		});
	};

	// A text file from the board, or null.
	Board.prototype.readText = function(rel) {
		return this.run('try:\n    with open(' + py('/' + rel) + ', "rb") as f:\n        print(binascii.b2a_base64(f.read()).decode(), end="")\nexcept OSError:\n    print("NONE")')
			.then(function(out) {
				out = out.replace(/\s+/g, '');
				if(out === 'NONE') { return null; }
				var bin = atob(out), bytes = new Uint8Array(bin.length);
				for(var i = 0; i < bin.length; i++) { bytes[i] = bin.charCodeAt(i); }
				return dec.decode(bytes);
			});
	};

	Board.prototype.writeText = function(rel, text) {
		return this.writeFile(rel, enc.encode(text));
	};

	Board.prototype.remove = function(paths) {
		return this.run('r = []\nfor p in ' + JSON.stringify(paths) + ':\n    try:\n        os.remove(p)\n        r.append(p)\n    except OSError:\n        pass\nprint(",".join(r))')
			.then(function(out) { return out.trim() ? out.trim().split(',') : []; });
	};

	// Leaves the raw REPL and restarts the board for real (load_board.py:
	// on CircuitPython 11 a C6 soft-reloaded with Ctrl-D joins WiFi but
	// answers nothing).
	Board.prototype.reset = function() {
		var self = this;
		return this.write('\x02').then(function() { return sleep(200); })
			.then(function() { return self.write('import microcontroller; microcontroller.reset()\r'); })
			.then(function() { return sleep(500); });
	};

	return { Board: Board, crc32: crc32 };
});
