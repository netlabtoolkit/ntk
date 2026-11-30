/**
 * SameDevice - tells whether two addresses name the same board, when one
 * is a name (ntk-c6.local) and the other its IP (192.168.178.211).
 *
 * NTK keys each board connection by the address text a widget was given,
 * so comparing text alone treats those two as different boards. The
 * device status check did that: with the toolbar's ip set to the name
 * and the widgets to the IP, it didn't see the widgets' connection and
 * probed the board every 10s - and a board serves one connection at a
 * time, so a probe landing while a widget reconnected held the board
 * for up to 8s and made the widget's reconnect wait or fail (found
 * 2026-11-27, two boards, one with flaky WiFi).
 *
 * resolve() looks a name up once and caches the answer, because an mDNS
 * ".local" lookup takes about 5s on macOS (see NetworkModel.js). A
 * failed lookup is cached only briefly, so a board that comes online is
 * found on the next check.
 */
var dns = require('dns');
var net = require('net');

var CACHE_MS = 300000;  // 5 min: a lookup costs ~5s, and boards rarely change address
var FAILED_CACHE_MS = 5000;
var LOOKUP_TIMEOUT_MS = 7000;

var cache = {};    // host -> {address, until}
var pending = {};  // host -> [callbacks] while a lookup is in flight

function clean(host) {
	return String(host == null ? '' : host).trim().toLowerCase();
}

function resolve(host, callback) {
	host = clean(host);
	if (!host) { return callback(null); }
	if (net.isIP(host)) { return callback(host); }
	if (host === 'localhost') { return callback('127.0.0.1'); }

	var hit = cache[host];
	if (hit && hit.until > Date.now()) { return callback(hit.address); }

	if (pending[host]) { pending[host].push(callback); return; }
	pending[host] = [callback];

	var done = false;
	var finish = function(address) {
		if (done) { return; }
		done = true;
		clearTimeout(timer);
		cache[host] = {address: address, until: Date.now() + (address ? CACHE_MS : FAILED_CACHE_MS)};
		var waiting = pending[host];
		delete pending[host];
		waiting.forEach(function(cb) { cb(address); });
	};
	var timer = setTimeout(function() { finish(null); }, LOOKUP_TIMEOUT_MS);
	dns.lookup(host, {family: 4}, function(err, address) {
		finish(err ? null : address);
	});
}

// Resolves every host in the list (duplicates looked up once) and calls
// back with a function same(hostA, hostB) that is true when the two are
// the same text or resolve to the same address.
function resolveAll(hosts, callback) {
	var unique = {};
	hosts.forEach(function(h) { if (clean(h)) { unique[clean(h)] = true; } });
	var names = Object.keys(unique);
	var addresses = {};
	var left = names.length;
	var same = function(a, b) {
		a = clean(a); b = clean(b);
		if (!a || !b) { return false; }
		if (a === b) { return true; }
		return !!addresses[a] && addresses[a] === addresses[b];
	};
	if (!left) { return callback(same); }
	names.forEach(function(name) {
		resolve(name, function(address) {
			addresses[name] = address;
			if (--left === 0) { callback(same); }
		});
	});
}

module.exports = {resolve: resolve, resolveAll: resolveAll};
