/**
 * BoardLed - which pin is the board's own LED, per board, so a new
 * AnalogOut or DigitalOut starts on it (Phil, 2026-12-20;
 * plans/monday-2026-12-21.md "Pico board LED").
 *
 * The board says (firmware/common/firmata_server.py, status_led_name):
 * after the status byte of its DEVICE_STATUS_REPLY (the left panel's
 * background check, server/modules/nlHardware/DeviceStatusCheck.js),
 * and as "[led D11]" at the end of its firmware name when NTK connects
 * (FirmwareCheck). Remembered per address in localStorage, so it's known
 * at the next launch with the board off.
 *
 * Default when a board hasn't said: D11, the XIAO's LED (the
 * recommended board). Over Serial (an Arduino running StandardFirmata):
 * D13.
 */
define([], function() {
	'use strict';

	var ON_OFF_KEY = 'ntkBoardOnOffPins',
		KEY = 'ntkBoardLed',
		DEFAULT_NETWORK = 'D11',
		DEFAULT_SERIAL = 'D13';

	function load() {
		try { return JSON.parse(window.localStorage.getItem(KEY)) || {}; } catch(e) { return {}; }
	}

	function hostOf(server) {
		return String(server || '').trim().replace(/:\d+$/, '').toLowerCase();
	}

	function remember(host, pin) {
		host = hostOf(host);
		if(!host || !/^D?\d+$/i.test(String(pin || ''))) { return; }
		var all = load();
		if(all[host] === pin) { return; }
		all[host] = pin;
		try { window.localStorage.setItem(KEY, JSON.stringify(all)); } catch(e) { /* storage full or off */ }
	}

	// Pins a board reports without PWM - on/off only (the Pico W's LED).
	// AnalogOut switches them instead of dimming (2026-12-21).
	function loadOnOff() {
		try { return JSON.parse(window.localStorage.getItem(ON_OFF_KEY)) || {}; } catch(e) { return {}; }
	}

	return {
		/** Can this board's pin only switch on and off? */
		isOnOff: function(server, pin) {
			var pins = loadOnOff()[hostOf(server)];
			return !!(pins && pin && pins.indexOf(String(pin).toUpperCase()) !== -1);
		},
		/** The LED pin name in a board's firmware name, or null. */
		fromFirmwareName: function(name) {
			var m = String(name || '').match(/\[led ([^\]]+)\]\s*$/);
			return m ? m[1] : null;
		},
		remember: remember,
		/**
		 * pinFor - the default pin for a new AnalogOut / DigitalOut,
		 * from the left panel's Device default.
		 */
		pinFor: function(defaultDevice) {
			if(!defaultDevice || defaultDevice.deviceType !== 'network') { return DEFAULT_SERIAL; }
			return load()[hostOf(defaultDevice.server)] || DEFAULT_NETWORK;
		},
		start: function() {
			var self = this;
			window.app.vent.on('deviceStatusResult', function(result) {
				if(result && result.ledPin) { remember(result.host, result.ledPin); }
			});
			window.app.vent.on('hardwareStatus', function(data) {
				var fw = data && data.info && data.info.firmware,
					pin = fw && self.fromFirmwareName(fw.name);
				if(pin) { remember(fw.host, pin); }
				var onOff = data && data.info && data.info.onOffPins;
				if(fw && onOff) {
					var all = loadOnOff(), host = hostOf(fw.host),
						list = onOff.map(function(p) { return String(p).toUpperCase(); });
					if(JSON.stringify(all[host] || []) !== JSON.stringify(list)) {
						all[host] = list;
						try { window.localStorage.setItem(ON_OFF_KEY, JSON.stringify(all)); } catch(e) { /* storage off */ }
					}
					window.app.vent.trigger('BoardLed:onOffPins', host);
				}
			});
		},
	};
});
