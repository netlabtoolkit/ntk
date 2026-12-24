define([
	'backbone',
	'rivets',
	'views/item/WidgetMulti',
	'utils/FormatTemplate',
	'text!./template.js',
],
function(Backbone, rivets, WidgetView, FormatTemplate, Template){
	'use strict';

	// How many lines the widget has (inlets in1..in4, line<n> settings).
	var LINE_COUNT = 4;

	// Screens a board can have. rows x cols of the built-in font;
	// statusRows the board keeps for itself; keepRows of those it never
	// gives up (name, IP). Only the 0.96" OLED so far - bigger screens
	// add a profile here and the board says which it has
	// (plans/bigger-displays.md).
	var SCREEN_PROFILES = {
		oled128x64: {rows: 6, cols: 21, statusRows: 3, keepRows: 2},
	};

	return WidgetView.extend({
		typeID: 'Display',
		deviceMode: 'out',
		categories: ['I/O'],
		description: 'Show text or numbers on a small OLED screen on your board.',
		className: 'displayWidget',
		template: _.template(Template),
		widgetEvents: {
			'mousedown .serialPortPicker': 'requestSerialPorts',
		},

		// Four lines. The OLED has six; the top three are the board's
		// status (name, IP, signal + mode). Lines 1-3 go on the bottom
		// three; while line 4 has text, the four take the bottom four
		// and the signal + mode line gives way (Phil, 2026-12-19) - see
		// set_lines() in oled_display.py.
		ins: [
			{title: 'line 1', to: 'in1'},
			{title: 'line 2', to: 'in2'},
			{title: 'line 3', to: 'in3'},
			{title: 'line 4', to: 'in4'},
		],
		sources: [],

		initialize: function(options) {
			WidgetView.prototype.initialize.call(this, options);

			this.model.set({
				title: 'Display',
				activeOut: false,
				port: this.model.get('port') || 3030,
				in1: this.model.get('in1') || '',
				in2: this.model.get('in2') || '',
				in3: this.model.get('in3') || '',
				in4: this.model.get('in4') || '',
				line1Prepend: this.model.get('line1Prepend') || '',
				line1Append: this.model.get('line1Append') || '',
				line2Prepend: this.model.get('line2Prepend') || '',
				line2Append: this.model.get('line2Append') || '',
				line3Prepend: this.model.get('line3Prepend') || '',
				line3Append: this.model.get('line3Append') || '',
				line4Prepend: this.model.get('line4Prepend') || '',
				line4Append: this.model.get('line4Append') || '',
				// Decimal places a NUMBER on each line is shown with (see
				// formatValue). 2 is the long-standing behaviour; 0 is
				// for whole-number values such as a clock's hour.
				line1Decimals: this.model.get('line1Decimals') === undefined ? 2 : this.model.get('line1Decimals'),
				line2Decimals: this.model.get('line2Decimals') === undefined ? 2 : this.model.get('line2Decimals'),
				line3Decimals: this.model.get('line3Decimals') === undefined ? 2 : this.model.get('line3Decimals'),
				line4Decimals: this.model.get('line4Decimals') === undefined ? 2 : this.model.get('line4Decimals'),
				// Optional per-line format (see composeFormat). When set
				// it replaces that line's prepend + value + append, and
				// can use any of the three inputs: "<1:2>:<2:2>:<3:2>"
				// turns hour/minute/second into "14:05:09" on one line.
				// Per-line "blank" checkbox: the line shows nothing, whatever
				// is wired into its inlet. For an inlet that is only there
				// to feed another line's format (minute and second in the
				// time readout above would otherwise also appear on lines
				// 2 and 3).
				line1Blank: this.model.get('line1Blank') === true,
				line2Blank: this.model.get('line2Blank') === true,
				line3Blank: this.model.get('line3Blank') === true,
				line4Blank: this.model.get('line4Blank') === true,
				line1Format: this.model.get('line1Format') || '',
				line2Format: this.model.get('line2Format') || '',
				line3Format: this.model.get('line3Format') || '',
				line4Format: this.model.get('line4Format') || '',
			});

			// Composes the initial line1Text/line2Text/line3Text so the
			// widget's own preview (and a device already active) show
			// the right thing immediately, not just after the first
			// inlet change.
			this.rebuild();

			this.onSerialPortList = function(ports) {
				this.updateSerialPortOptions(ports);
			}.bind(this);
			window.app.vent.on('serialPortList', this.onSerialPortList);

			if(this.getDeviceModelType() === 'ArduinoUno') {
				this.requestSerialPorts();
			}
		},
		requestSerialPorts: function() {
			window.app.vent.trigger('listSerialPorts');
		},
		updateSerialPortOptions: function(ports) {
			var $select = this.$('.serialPortSelect'),
				currentValue = this.model.get('server');

			$select.find('option.detectedPort').remove();

			_.each(ports, function(port) {
				var label = port.manufacturer ? port.path + ' (' + port.manufacturer + ')' : port.path;
				$select.append('<option class="detectedPort" value="' + port.path + '">' + label + '</option>');
			});

			if(ports.length === 1 && (currentValue === undefined || currentValue === 'auto')) {
				this.model.set('server', ports[0].path);
			}

			$select.val(this.model.get('server') || 'auto');
		},
		onRemove: function() {
			window.app.vent.off('serialPortList', this.onSerialPortList);
		},

		onModelChange: function(model) {
			for(var i=this.sources.length-1; i>=0; i--) {
				this.syncWithSource(this.sources[i].model);
			}

			var changed = model.changedAttributes();
			if(!changed) { return; }

			if(changed.server) {
				this.model.set({server: changed.server, activeOut: false});
			}
			if(changed.port) {
				this.model.set({port: changed.port, activeOut: false});
			}
			if(changed.deviceType) {
				this.model.set({deviceType: changed.deviceType, activeOut: false});
				if(!app.server && changed.deviceType !== "network") {
					this.requestSerialPorts();
				}
			}

			// Recompute composed lines on any relevant change - same
			// pattern as Concat.js's rebuild(). Skip when ONLY our own
			// computed line*Text fields moved (avoid a pointless
			// second pass from our own write below).
			var onlyComputedChanged = true;
			for(var key in changed) {
				if(!/^(line[1-4](Text|Value)|screenRows)$/.test(key)) {
					onlyComputedChanged = false;
					break;
				}
			}
			if(!onlyComputedChanged) {
				this.rebuild();
			}

			var inactiveModels = this.inactiveModelsExist();

			// Same "changed.activeOut === true directly captures the
			// user just turned this on" reasoning as AnalogOut.js's own
			// onModelChange - see its comment for the fuller history.
			if( (inactiveModels || changed.activeOut === true) && this.model.get("activeOut") == true ) {
				var modelType = this.getDeviceModelType();

				this.unMapHardwareInlet();

				var server = this.getDeviceServerName();
				var port = this.getDeviceServerPort();

				app.Patcher.Controller.mapToModel({
					view: this,
					modelType: modelType,
					// destinationField is a sentinel, not a real pin -
					// Display has no pin (see DISPLAY_TEXT_REQUEST in
					// firmata_server.py). Kept in the same shape as
					// every other hardware-output widget's mapping
					// purely for this.sources/widgetMappings bookkeeping
					// consistency (cable rendering, reconnect detection).
					IOMapping: {sourceField: "out", destinationField: 'display'},
					server: server + ":" + port,
				}, true);

				this.enableDevice();
			}
			else if(this.model.get('activeOut') === true &&
				(changed.line1Text !== undefined || changed.line2Text !== undefined || changed.line3Text !== undefined || changed.line4Text !== undefined)) {
				// Already connected - push ongoing changes too. AnalogOut/
				// DigitalOut/Servo get this for free from WidgetMulti.js's
				// checkOutputMappingUpdate (keys off a single 'out' field
				// changing); Display has three composed fields instead of
				// one, so that generic mechanism never fires for it -
				// handled directly here instead, same intent.
				this.enableDevice();
			}
		},
		getDeviceModelType: function() {return this.model.get('deviceType') === undefined ? 'ArduinoUno' : this.model.get('deviceType')},
		getDeviceServerName: function() {
			var server = this.model.get('server');
			if(server !== undefined && server !== true) return server;
			return this.getDeviceModelType() === 'ArduinoUno' ? 'auto' : '192.168.4.1';
		},
		getDeviceServerPort: function() {return this.model.get('port') == undefined ? 3030 : this.model.get('port')},
		inactiveModelsExist: function checkForInactiveModels() {
			var inactiveModels = false;

			if(this.sources.length > 0) {
				for(var i=this.sources.length-1; i>=0; i--) {
					var source = this.sources[i];

					if(source.model.active === false) {
						inactiveModels = true;
					}
				}
			}

			return inactiveModels;
		},
		unMapHardwareInlet: function unMapHardwareInlet() {
			// Same cable-orphan fix as AnalogOut/DigitalOut/Servo (see
			// their identical comment for the fuller history) - only
			// removes the HARDWARE mapping. Inverted from those widgets'
			// version: they keep the one real inlet name ('in') and
			// remove everything else; Display has three real inlet
			// names (in1/in2/in3), so it's simpler to recognize the one
			// hardware sentinel ('display') and remove only that.
			var kept = [];
			for(var i=0; i<this.sources.length; i++) {
				if(this.sources[i].map.destinationField === 'display') {
					window.app.vent.trigger('Widget:removeMapping', this.sources[i], this.model.get('wid'));
				}
				else {
					kept.push(this.sources[i]);
				}
			}
			this.sources = kept;
		},
		enableDevice: function enableHardware() {
			var hardwareKey = this.getDeviceModelType() + ":" + this.getDeviceServerName() + ":" + this.getDeviceServerPort();

			// No Widget:hardwareSwitch trigger here (unlike AnalogOut/
			// DigitalOut/Servo) - that sets a PIN's mode, and Display has
			// no pin to set one on (DISPLAY_TEXT_REQUEST is a standalone
			// sysex message, mode-agnostic). Widget:sendDisplayText's own
			// server-side handler (nlMultiClientSync.js) already creates
			// the hardware model on demand if it doesn't exist yet, same
			// as Push/Pull do, so there's no lost benefit from skipping it.
			window.app.vent.trigger('Widget:sendDisplayText', {
				hardwareKey: hardwareKey,
				lines: [
					this.model.get('line1Text') || '',
					this.model.get('line2Text') || '',
					this.model.get('line3Text') || '',
					this.model.get('line4Text') || '',
				],
			});
		},
		onRender: function() {
			if(!app.server) {
				rivets.formatters.isNetworkDeviceType = function(deviceType) {
					return deviceType === 'network';
				};
			}

			WidgetView.prototype.onRender.call(this);

			if(this.getDeviceModelType() === 'ArduinoUno') {
				this.requestSerialPorts();
			}
		},

		// An input with no cable shows nothing. Its value is whatever was
		// last wired in when the patch was saved (a stale 0 showed as
		// "0.00" on the OLED, 2026-10-31); a line's prepend / append
		// text still shows, so a fixed label needs no input.
		inputValue: function(n) {
			return this.isWired('in' + n) ? this.model.get('in' + n) : '';
		},
		isWired: function(destinationField) {
			for(var i=0; i<this.sources.length; i++) {
				if(this.sources[i].map.destinationField === destinationField) { return true; }
			}
			return false;
		},

		// A cable added or removed changes what's shown, even when the
		// value itself doesn't change - so the lines are composed again
		// (and sent, if active - see onModelChange).
		addInputMap: function(map) {
			WidgetView.prototype.addInputMap.apply(this, arguments);
			this.rebuild();
		},
		unMapInlet: function() {
			WidgetView.prototype.unMapInlet.apply(this, arguments);
			this.rebuild();
		},
		removeMapping: function() {
			WidgetView.prototype.removeMapping.apply(this, arguments);
			this.rebuild();
		},

		// Composes each line as prepend + value + append and stores it
		// on line1Text/line2Text/line3Text - both what the widget's own
		// preview renders (rv-text in the template) and what
		// enableDevice() actually sends.
		rebuild: function() {
			for(var i = 1; i <= LINE_COUNT; i++) {
				var prepend = this.model.get('line' + i + 'Prepend') || '';
				var append = this.model.get('line' + i + 'Append') || '';
				var v = this.inputValue(i);
				var vText = this.formatValue(v, this.model.get('line' + i + 'Decimals'));
				// line<i>Value is the formatted value on its own - the
				// more panel's preview between the prepend/append fields
				// binds to it, so the preview and what is sent can't
				// disagree about the number of decimals.
				this.model.set('line' + i + 'Value', vText);
				var format = this.model.get('line' + i + 'Format');
				var text = (typeof format === 'string' && format !== '') ?
					this.composeFormat(format) : prepend + vText + append;
				if(this.model.get('line' + i + 'Blank') === true) { text = ''; }
				this.model.set('line' + i + 'Text', text);
			}
			this.buildScreen();
		},

		// The preview as the board's screen lays it out (Phil,
		// 2026-12-19; see set_lines() in oled_display.py): the board's
		// own status on the top rows, dimmed, then the widget's lines.
		// Lines that don't fit below the status borrow status rows from
		// the bottom up, never the first keepRows. Driven by a screen
		// profile so a bigger display is a new profile, not new code -
		// plans/bigger-displays.md. NTK doesn't know the WiFi signal,
		// so the mode row shows only the mode.
		buildScreen: function() {
			var profile = SCREEN_PROFILES[this.model.get('screenProfile')] || SCREEN_PROFILES.oled128x64,
				server = String(this.model.get('server') || ''),
				isIp = /^\d+\.\d+\.\d+\.\d+$/.test(server),
				status = [isIp ? '' : server, isIp ? server : '', this.model.get('activeOut') ? 'controlled' : 'waiting...'].slice(0, profile.statusRows),
				texts = [], used = 0;
			for(var i = 1; i <= LINE_COUNT; i++) {
				texts.push(this.model.get('line' + i + 'Text') || '');
				if(texts[i - 1] !== '') { used = i; }
			}
			var userRows = profile.rows - profile.statusRows,
				shown = Math.min(Math.max(userRows, used), profile.rows - profile.keepRows),
				rows = [];
			status.slice(0, profile.rows - shown).forEach(function(t) { rows.push({text: t, status: true}); });
			texts.slice(0, shown).forEach(function(t) { rows.push({text: t, status: false}); });
			this.model.set('screenRows', rows);
		},

		// A line's format string, with its placeholders filled in -
		// <1> to <4> are this widget's four INPUTS (not lines), each
		// formatted with its own line's decimals. See utils/FormatTemplate
		// for <2:2> padding and <2+> signs; the standalone interpreter's
		// _fill_format mirrors it.
		composeFormat: function(format) {
			var self = this;
			return FormatTemplate.fill(format, 4, function(n) {
				var v = self.inputValue(n);
				return {value: v, text: self.formatValue(v, self.model.get('line' + n + 'Decimals'))};
			});
		},

		// Numeric inputs are shown to a FIXED number of decimal places,
		// set per line in the "more" panel (default 2). Fixed, rather
		// than "as many as the number happens to have": a wired-in
		// value is often a raw sensor/computed reading with many more
		// digits than the OLED has room for, and a constant precision
		// (5 -> "5.00") keeps a line from jumping width as the value
		// changes. 0 gives whole numbers (14, not 14.00) for values
		// that are whole by nature - a clock's hour, a count. A missing
		// or unusable setting falls back to 2; more than 4 is capped.
		// Non-numeric values (strings) pass through unchanged. The
		// standalone interpreter's _eval_display mirrors this.
		formatValue: function(v, decimals) {
			return FormatTemplate.fixed(v, decimals, 2);
		},
	});
});
