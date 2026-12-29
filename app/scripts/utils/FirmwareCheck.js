/**
 * FirmwareCheck - tells the user when a board's NTK firmware is older
 * than this NTK (2026-12-19, plans/installer-and-firmware-update.md).
 *
 * The board sends its build with its Firmata name ("CircuitPythonFirmata
 * NTK 2.0.0-alpha.5 (packaged 2026-12-19)", firmware/common/
 * firmata_server.py); the server passes it on as a hardwareStatus
 * {firmware: {name, host}} when the board connects
 * (nlHardware/NetworkModel.js). Two levels:
 *
 * - needed: older than MIN_FIRMWARE, the oldest firmware this NTK works
 *   with. Raise MIN_FIRMWARE in the release that stops working with
 *   older boards (a protocol change, a widget whose board side changed
 *   shape). Shown every time that board connects.
 * - available: older than this NTK's own version (the firmware in its
 *   CircuitPython folder), or too old to say which build it is. Shown
 *   once per board for each NTK version, until dismissed.
 *
 * Push asks beforePush() first: a board with older firmware gets the
 * same notice, with Push anyway / Cancel. It goes by what the board said
 * when it last connected in this session. A board not seen yet gets the
 * connect notice when Push connects to it.
 *
 * Boards that aren't NTK's CircuitPython firmware (an Arduino running
 * StandardFirmata) are left alone.
 */
define(['jquery', 'utils/UpdateCheck'], function($, UpdateCheck) {
	'use strict';

	// TODO alpha.5 release: raise to '2.0.0-alpha.5' - older firmware
	// doesn't know the GroveIn type (GroveSensor before).
	var MIN_FIRMWARE = '2.0.0-alpha.5';
	// The first firmware that says which build it is.
	var FIRST_REPORTED = '2.0.0-alpha.5';
	// The CircuitPython Set Up Board installs: keep in step with
	// CP_VERSION in server/boardSetup.js.
	var CIRCUITPYTHON = '11.0.1';
	var HOW_TO_URL = 'https://www.netlabtoolkit.org/set-up-board/';
	var DISMISSED_KEY = 'ntkFirmwareDismissed';
	var shownThisSession = {};
	var pushedAnyway = {};

	function esc(s) {
		return String(s).replace(/[&<>"']/g, function(c) { return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]; });
	}

	/**
	 * parseName - the build from a board's firmware name.
	 *
	 * @param {string} name - e.g. "CircuitPythonFirmata NTK 2.0.0-alpha.5 (packaged 2026-12-19)"
	 * @return {object|null} {version: '2.0.0-alpha.5', build: '2.0.0-alpha.5 (packaged ...)'},
	 *   {version: null} for NTK firmware too old to say, null for other firmware
	 */
	function parseName(name) {
		// "[led D11]" at the end is the board's LED pin (utils/BoardLed).
		name = String(name || '').replace(/\s*\[led [^\]]*\]\s*$/, '');
		// "[cp 11.0.1]": the board's CircuitPython (firmware from alpha.6).
		var cp = (name.match(/\s*\[cp ([^\]]*)\]\s*$/) || [])[1] || null;
		name = name.replace(/\s*\[cp [^\]]*\]\s*$/, '');
		if(name.indexOf('CircuitPythonFirmata') !== 0) { return null; }
		var m = name.match(/ NTK (\S+)(.*)$/);
		return m ? {version: m[1], build: (m[1] + m[2]).trim(), cp: cp} : {version: null, build: '', cp: cp};
	}

	/**
	 * level - how far behind a board's firmware is.
	 *
	 * @param {string|null} boardVersion - null: too old to report one
	 * @param {string} ntkVersion - this NTK's version
	 * @return {string} 'needed', 'available' or 'ok'
	 */
	function level(boardVersion, ntkVersion) {
		// Too old to report its build, so older than FIRST_REPORTED:
		// 'needed' once this NTK needs that or later, until then it may
		// still work.
		if(!boardVersion) { return UpdateCheck.compare(MIN_FIRMWARE, FIRST_REPORTED) >= 0 ? 'needed' : 'available'; }
		if(UpdateCheck.compare(boardVersion, MIN_FIRMWARE) < 0) { return 'needed'; }
		if(ntkVersion && UpdateCheck.compare(boardVersion, ntkVersion) < 0) { return 'available'; }
		return 'ok';
	}

	function dismissed() {
		try { return JSON.parse(window.localStorage.getItem(DISMISSED_KEY) || '{}'); } catch(e) { return {}; }
	}

	// Updating is Set Up Board's job (Device > Set Up Board…): the notice
	// opens it. Without it (NTK in a browser), the help page instead.
	var HOW = 'Plug the board into this computer with a USB cable, then use Set Up Board. Your WiFi settings and board name are kept.';
	function canSetUp() {
		return !!(window.ntkBoardSetup && window.app && window.app.BoardSetup);
	}
	function updateButton() {
		return canSetUp() ? '<button type="button" class="ntkUpdateDownload ntkOpenSetUp">Set Up Board…</button>' :
			'<a class="ntkUpdateDownload" href="' + esc(HOW_TO_URL) + '" target="_blank">How to update</a>';
	}
	function openSetUp() {
		close();
		window.app.BoardSetup.open();
	}

	// Only CircuitPython is behind: the firmware is current.
	function cpOnly(board) {
		return !!board.cpOld && !!board.version && UpdateCheck.compare(board.version, window.app.version) >= 0;
	}

	// What the board has, for the notices.
	function haveText(board) {
		var fw = board.version ? 'firmware ' + esc(board.version) : 'older NTK firmware, from before boards reported their version';
		return board.cp ? 'CircuitPython ' + esc(board.cp) + ' and ' + fw : fw;
	}

	function close() {
		$('.ntkFirmwarePanel, .ntkFirmwareShade').remove();
	}

	function show(host, board, lvl, ntkVersion) {
		close();
		var have = haveText(board);
		var comes = board.cpOld ? 'CircuitPython ' + CIRCUITPYTHON + ' and firmware ' + esc(ntkVersion) : esc(ntkVersion);
		var html = '<div class="ntkUpdateShade ntkFirmwareShade"></div>' +
			'<div class="ntkUpdatePanel ntkUpdateBrief ntkFirmwarePanel" role="dialog" aria-label="Board firmware">' +
			'<h2>' + (lvl === 'needed' ? 'Update the firmware on ' : cpOnly(board) ? 'New CircuitPython for ' : 'New firmware for ') + esc(host) + '</h2>' +
			'<p class="ntkUpdateHave">It has ' + have + '. This NTK comes with ' + comes + '.' +
			(lvl === 'needed' ? ' This NTK needs ' + esc(MIN_FIRMWARE) + ' or later on the board: some widgets won\'t work with it until it\'s updated.' :
				' Update it to use what\'s new on the board, such as widgets that run in standalone patches.') + '</p>' +
			'<p class="ntkUpdateHow">' + HOW + '</p>' +
			'<div class="ntkUpdateButtons">' +
			updateButton() +
			'<button type="button" class="ntkUpdateLater">Not now</button>' +
			'</div>' +
			'</div>';
		$('body').append(html);
		$('.ntkFirmwarePanel .ntkOpenSetUp').on('click', openSetUp);
		$('.ntkFirmwareShade, .ntkFirmwarePanel .ntkUpdateLater, .ntkFirmwarePanel .ntkUpdateDownload').on('click', function() {
			if(lvl === 'available') {
				var d = dismissed();
				d[host] = ntkVersion;
				try { window.localStorage.setItem(DISMISSED_KEY, JSON.stringify(d)); } catch(e) {}
			}
			close();
		});
	}

	/**
	 * beforePush - warns when the board a patch is about to be pushed to
	 * has older firmware, then goes on. Firmware this NTK can't work with
	 * warns at every push; firmware that's only older, once per session.
	 *
	 * @param {string} host - the board's address
	 * @param {function} go - pushes; called at once when there's nothing
	 *   to warn about, on Push anyway otherwise, and not at all on Cancel
	 */
	function beforePush(host, go) {
		var board = (window.app.boardFirmware || {})[host],
			ntkVersion = window.app.version;
		if(!board || board.level === 'ok' || (board.level === 'available' && pushedAnyway[host])) {
			go();
			return;
		}
		close();
		var have = haveText(board);
		$('body').append('<div class="ntkUpdateShade ntkFirmwareShade"></div>' +
			'<div class="ntkUpdatePanel ntkUpdateBrief ntkFirmwarePanel ntkPushWarning" role="dialog" aria-label="Board firmware">' +
			'<h2>' + esc(host) + (cpOnly(board) ? ' has an older CircuitPython' : ' has older firmware') + '</h2>' +
			'<p class="ntkUpdateHave">When NTK last connected to it, it had ' + have + '. This NTK comes with ' + (board.cpOld ? 'CircuitPython ' + CIRCUITPYTHON + ' and firmware ' : '') + esc(ntkVersion) + '. ' +
			'The patch may not run on the board the way it does in NTK: update the board first, then push.</p>' +
			'<p class="ntkUpdateHow">' + HOW + '</p>' +
			'<div class="ntkUpdateButtons">' +
			updateButton() +
			'<button type="button" class="ntkUpdateLater ntkPushAnyway">Push anyway</button>' +
			'<button type="button" class="ntkUpdateLater ntkPushCancel">Cancel</button>' +
			'</div>' +
			'</div>');
		$('.ntkFirmwareShade, .ntkFirmwarePanel .ntkUpdateDownload, .ntkFirmwarePanel .ntkPushCancel').on('click', close);
		$('.ntkFirmwarePanel .ntkOpenSetUp').on('click', openSetUp);
		$('.ntkFirmwarePanel .ntkPushAnyway').on('click', function() {
			pushedAnyway[host] = true;
			close();
			go();
		});
	}

	/**
	 * onStatus - a board's hardwareStatus; checks it if it carries the
	 * board's firmware.
	 *
	 * @param {object} data - {modelType, info: {firmware: {name, host}}}
	 */
	function onStatus(data) {
		var fw = data && data.info && data.info.firmware;
		if(!fw) { return; }
		var board = parseName(fw.name);
		if(!board) { return; }
		var ntkVersion = window.app.version,
			host = fw.host || data.modelType,
			lvl = level(board.version, ntkVersion);
		// Current firmware on an older CircuitPython: Set Up Board updates it.
		board.cpOld = !!board.cp && UpdateCheck.compare(board.cp, CIRCUITPYTHON) < 0;
		if(lvl === 'ok' && board.cpOld) { lvl = 'available'; }
		window.app.boardFirmware = window.app.boardFirmware || {};
		window.app.boardFirmware[host] = {version: board.version, build: board.build, cp: board.cp, cpOld: board.cpOld, level: lvl};
		if(lvl === 'ok' || shownThisSession[host]) { return; }
		if(lvl === 'available' && dismissed()[host] === ntkVersion) { return; }
		shownThisSession[host] = true;
		show(host, board, lvl, ntkVersion);
	}

	return {
		start: function() { window.app.vent.on('hardwareStatus', onStatus); },
		beforePush: beforePush,
		parseName: parseName,
		level: level,
		MIN_FIRMWARE: MIN_FIRMWARE,
	};
});
