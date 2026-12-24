define([
	'backbone',
	'rivets',
	'utils/SignalChainFunctions',
	'utils/SignalChainClasses',
	'views/item/WidgetMulti',
	'views/WidgetSettings',
	'text!./template.js',
	'./sensorCatalog',
	'jqueryknob',
],
function(Backbone, rivets, SignalChainFunctions, SignalChainClasses, WidgetView, WidgetSettingsView, Template, sensorCatalog, jqueryknob){
	'use strict';

	// How long a subscribe may go unanswered before it is sent again (see
	// subscribeSensor). Longer than the slowest sensor's first reading
	// (DHT11, 1-2s) and than the ~5s a ".local" device address takes to
	// resolve before the connection is even up.
	var RESUBSCRIBE_AFTER_MS = 6000;
	// While the device connection behind the widget is down, try to
	// re-establish it at most this often - see onModelChange.
	var RECONNECT_GAP_MS = 2000;

	// Compact display of one scaled reading: whole number when it's
	// effectively an integer (the usual 0-1023 case), one decimal
	// otherwise (real-unit readings like DHT11 °C).
	// Whole numbers only, so the readout doesn't jump between "21" and
	// "21.3" (asked for 2026-12-03, accelerometer). Only the readout -
	// the outlet values themselves are unchanged. Each reading is its
	// own column (.reading: label left, number right-aligned in
	// tabular digits, see Widget.scss), so the numbers hold still and
	// can't run into the next label - plain spaced text did, in the
	// 94px body.
	function formatReading(v) {
		if(typeof v !== 'number' || isNaN(v)) { return '–'; }
		return String(Math.round(v));
	}
	function escapeHtml(s) {
		return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
	}

	return WidgetView.extend({
		widgetEvents: {
			'change .sensorSelect': 'sensorChanged',
			'click .invert': 'toggleInvert',
			'click .smoothing': 'toggleSmoothing',
			'click .easing': 'toggleEasing',
			'change .smoothingAmount': 'smoothingAmtChange',
			'change .pinInput': 'pinChanged',
			'change .modeSelect': 'modeChanged',
			// Drag a bar to fake that reading (see simulateReading).
			'mousedown .bar': 'barDown',
		},
		ins: [],
		outs: [
			// Rebuilt per-sensor by remapSensor() - this default only
			// matters for the very first render, before remapSensor()
			// runs once from initialize().
		],
		typeID: 'GroveIn',
		deviceMode: 'INPUT',
		className: 'groveIn',
		categories: ['I/O'],
		description: 'Read a Grove sensor, such as distance, movement, light or temperature.',
		template: _.template(Template),
		sensorCatalog: sensorCatalog,

		initialize: function(options) {
			// Call the superclass constructor
			WidgetView.prototype.initialize.call(this, options);

			var firstSensorId = this.model.get('sensor') || Object.keys(this.sensorCatalog)[0];
			var firstSensorEntry = this.sensorCatalog[firstSensorId];

			// Must exist BEFORE the model.set() below - that set() fires
			// 'change' synchronously, which WidgetMulti's base initialize()
			// (already called above) has bound directly to
			// processSignalChain, and processSignalChain reads
			// this.axisStates via getAxisState(). Same gotcha CLAUDE.md
			// documents for onModelChange: internal state a change-time
			// callback reads must be set up before the triggering .set(),
			// not after, or construction throws.
			this.axisStates = {};
			// See onModelChange's reconnect - read there, so also before
			// the set().
			this.lastReconnectAt = 0;

			this.model.set({
				// Kept short (matching AnalogIn/DigitalIn's length) so it
				// fits the fixed-width widgetTop title bar next to the
				// remove (x) button - 'GroveIn' is long enough to wrap
				// the title text onto a second line, pushing the remove
				// button out of the visible title bar entirely.
				title: 'GroveIn',
				sensor: firstSensorId,
				active: false,
				sensorStatus: 'idle',
				// The board's answer to a subscribe, mapped from its
				// grove-<id>-status field (see remapSensor): 2 = it doesn't
				// have this sensor, or couldn't start it. 0 until then.
				boardStatus: 0,
				// Tooltip for the readout - the full "not on board" story.
				readingTitle: '',
				// 'dial' (one reading), 'bars' (two or three) or 'hint'
				// (sensor not found) - see updateReadingReadout().
				displayMode: '',
				// The numbers in the dial's middle: the reading as it
				// arrives (small, on top) and as it goes out - AnalogIn's
				// in/out pair.
				dialText: '',
				dialInText: '',
				easing: false,
				easingAmount: 30,
				smoothingAmount: 500,
				// deviceType/server/port are deliberately NOT defaulted
				// here, matching AnalogIn - getDeviceModelType()/
				// getDeviceServerName()/getDeviceServerPort() below supply
				// fallbacks (ArduinoUno/'auto'/3030) when unset, and
				// Patcher.js's applyDefaultDeviceToModel() stamps the left
				// panel's Settings > Device default onto this model right
				// after creation when that default is Network. A Grove
				// sensor reading only actually arrives over this custom
				// sysex extension's CircuitPython WiFi firmware, but the
				// widget still offers the same Serial/Network choice as
				// every other hardware widget for consistency - pointed at
				// a serial device that doesn't implement this extension,
				// it just sits at "waiting" instead of erroring.
				// Raw sensor readings (e.g. accelerometer m/s^2) aren't in
				// NTK's usual 0-1023 convention and can go negative - scaled
				// through the same SignalChainFunctions.scale mechanism
				// AnalogIn uses (pushed onto signalChainFunctions below).
				// inputFloor/inputCeiling are seeded from the selected
				// sensor's catalog range (see remapSensor()) since that's a
				// property of the sensor, not something the user should
				// have to look up. outputFloor/outputCeiling default to
				// NTK's normal 0-1023 convention, UNLESS the catalog entry
				// declares its own outputRange (e.g. DHT11's, which
				// matches its input range 1:1 so readings show real
				// temperature/humidity numbers instead of the 0-1023
				// convention) - either way, still user-adjustable in the
				// "more" panel afterward like every other scaled widget.
				inputFloor: firstSensorEntry.range.floor,
				inputCeiling: firstSensorEntry.range.ceiling,
				outputFloor: this.model.get('outputFloor') === undefined ? (firstSensorEntry.outputRange || {floor: 0}).floor : this.model.get('outputFloor'),
				outputCeiling: this.model.get('outputCeiling') === undefined ? (firstSensorEntry.outputRange || {ceiling: 1023}).ceiling : this.model.get('outputCeiling'),
				// Just the outlet shape for this very first render - the
				// actual hardware mapping + subscribe happens afterward,
				// once this widget is on the canvas (Patcher.js's creation
				// branch calls remapSensor() there, the same place other
				// hardware widgets' initial mapToModel call happens -
				// remapSensor() ends in a render(), which would fire
				// before this view is even attached to the DOM if called
				// from here instead). from is the raw hardware-mapped
				// field, to is the public, scaled outlet - same split as
				// AnalogIn's {from: 'in', to: 'out'}.
				outs: _.map(firstSensorEntry.readings, function(reading) {
					return {title: reading.label, from: reading.key + '_raw', to: reading.key};
				}),
				// Shown under the sensor dropdown (template.js) - the
				// specific chip, not the generic catalog label (e.g.
				// "LIS3DHTR", not "Accelerometer") - see sensorCatalog.js.
				deviceId: this.getDeviceIdLabel(firstSensorEntry),
				// Most sensors are on the shared I2C bus and need no pin
				// info from the widget at all - needsPin (from the
				// catalog) shows a pin field in the "more" panel only for
				// sensors that do (e.g. a single-wire digital DHT11 -
				// there's no bus to find it on, so the widget has to say
				// which GPIO it's wired to). See remapSensor()/
				// subscribeSensor() and template.js's pinField.
				needsPin: !!firstSensorEntry.needsPin,
				// Single-wire sensors (DHT11, Ultrasonic) default to D7 -
				// D0-D2 are reserved for analog input on this board, so
				// D7 is a safe out-of-the-way pick and means the sensor
				// works without the user having to open the "more" panel
				// and type one. remapSensor() re-applies this on a switch
				// to another needs-pin sensor.
				pin: firstSensorEntry.needsPin ? 'D7' : '',
				// Same idea as needsPin, but for a sensor with several
				// different REAL readings selectable from one dropdown
				// instead of a physical wiring choice (e.g. TSL2561's
				// infrared/full-spectrum/visible-lux) - see
				// remapSensor()/subscribeSensor() and template.js's
				// modeField.
				needsMode: !!firstSensorEntry.needsMode,
				mode: firstSensorEntry.modes ? firstSensorEntry.modes[0].value : undefined,
			});

			// AnalogIn's scale/invert/smoothing/easing chain assumes a
			// single in->out pair, keeping one Smoother instance and one
			// pair of easingNew/easingLast fields on the view itself. This
			// widget drives 3 independent signals (x/y/z) through the same
			// controls, so each needs its OWN smoother and easing state -
			// tracked in this.axisStates (initialized above), keyed by the
			// outlet's public field name (e.g. 'x'), lazily created by
			// getAxisState(). processSignalChain (overridden below) applies
			// scale/invert/easing/smoothing per axis directly, instead of
			// going through the shared this.signalChainFunctions array
			// AnalogIn uses (which has no way to keep 3 independent
			// smoothers straight).
			// Seed the body readout for the first render (plain labels -
			// no data yet); processSignalChain keeps it live after that.
			this.updateReadingReadout();

			this.localProcessSignalChain = function() {
				this.processSignalChain();
			}.bind(this);
			window.app.timingController.registerFrameCallback(this.localProcessSignalChain, this);

			this.localTimeKeeperFunc = function(frameCount) {
				this.timeKeeper(frameCount);
			}.bind(this);
			window.app.timingController.registerFrameCallback(this.localTimeKeeperFunc, this);
		},

		/**
		 * getAxisState - lazily create the per-axis smoothing/easing state
		 * for one outlet field (e.g. 'x'). Kept separate per axis since
		 * this widget can report several readings (x/y/z) at once through
		 * one shared set of invert/smoothing/easing controls - see the
		 * comment in initialize().
		 *
		 * @param {string} field the outlet's public (to) field name
		 * @return {object} {smoother, easingNew, easingLast}
		 */
		getAxisState: function(field) {
			if(!this.axisStates[field]) {
				this.axisStates[field] = {
					smoother: new SignalChainClasses.Smoother({
						tolerance: this.model.get('smoothingAmount'),
						active: this.model.get('smoothing'),
					}),
					easingNew: 0,
					easingLast: 0,
				};
			}

			return this.axisStates[field];
		},

		/**
		 * processSignalChain - overrides WidgetMulti's version (which
		 * assumes a single shared this.signalChainFunctions array applied
		 * to every output identically - fine for AnalogIn's one in->out
		 * pair, not enough here since each axis needs its own smoothing/
		 * easing state). Runs scale -> invert -> easing -> smoothing per
		 * axis, same processing AnalogIn does, then writes the result to
		 * the outlet's public field.
		 *
		 * @return {void}
		 */
		processSignalChain: function() {
			// While this widget is being monitored its outlet values are
			// the BOARD's, written straight into the model by
			// MonitorController - don't recompute them here from the
			// widget's own raw readings, which stopped arriving when
			// monitoring took over the connection. This override lacked
			// the guard WidgetMulti's own processSignalChain has (see its
			// comment), so every monitored value was immediately
			// overwritten with a stale one: GroveIn's outlets, and
			// everything wired to them, froze in Monitor mode while the
			// board itself carried on (found 2026-10-09 with the Clock
			// feeding a Display).
			if (window.app.monitoring && window.app.monitoring.active &&
				window.app.monitoring.wids && window.app.monitoring.wids[this.model.get('wid')]) {
				return;
			}

			var outputs = this.model.get('outs');

			if(!outputs) { return; }

			_.each(outputs, function(output) {
				var state = this.getAxisState(output.to);
				var value = this.model.get(output.from);
				// No reading since the last subscribe (subscribeSensor sets
				// the raw fields to null): leave the outlet as it is rather
				// than sending NaN downstream and into the smoother.
				if(value === null) { return; }

				// clampOutput=true - a raw hardware sensor reading landing
				// outside its configured range (e.g. a ToF sensor's "no
				// target" sentinel, an accelerometer spike) should pin to
				// the output extreme, not extrapolate past it and spike
				// whatever's wired downstream. See SignalChainFunctions.js's
				// scale() comment for why this isn't the default everywhere.
				value = SignalChainFunctions.scale(value, this.model.attributes, true);
				value = SignalChainFunctions.invert(value, this.model.attributes);

				state.easingNew = value;
				if(this.model.get('easing')) {
					if(isNaN(state.easingLast)) { state.easingLast = state.easingNew; }
					value = state.easingLast;
				}

				// Follow the model's smo/smooth on every reading, not only
				// on the toggle/field handlers: a patch's readings can
				// start before its saved smoothing:true is applied, and a
				// smoother created then stayed off for good while the
				// button showed on (found 2026-12-03). AnalogIn does the
				// same through syncSmootherWithModel.
				var smoothOn = !!this.model.get('smoothing');
				if(state.smoother.active !== smoothOn) {
					state.smoother.active = smoothOn;
					state.smoother.reset();
				}
				var smoothAmount = this.model.get('smoothingAmount');
				if(String(state.smoother.amount) !== String(smoothAmount)) {
					state.smoother.setBufferLength(smoothAmount);
				}
				state.smoother.setRangeFrom(this.model.attributes);
				value = state.smoother.smoothInput(value);

				this.model.set(output.to, value);
			}, this);

			this.updateReadingReadout();
		},

		/**
		 * updateReadingReadout - builds the body line shown under the
		 * status dot: the reading labels, each with its current scaled
		 * value appended once data is flowing ("Distance 1234",
		 * "X 512   Y 480   Z 600"). Before any real reading (idle /
		 * waiting / error) it's just the plain labels, same as before.
		 * Called from processSignalChain (values just updated), from
		 * onModelChange when the status flips, and from remapSensor.
		 *
		 * @return {void}
		 */
		updateReadingReadout: function() {
			var outs = this.model.get('outs') || [];
			var floor = parseFloat(this.model.get('outputFloor')) || 0,
				ceiling = parseFloat(this.model.get('outputCeiling'));
			if(isNaN(ceiling)) { ceiling = 1023; }
			// Where a value sits in the output range, 0-1 (dial and bars).
			var fraction = function(v) {
				if(typeof v !== 'number' || isNaN(v) || ceiling === floor) { return 0; }
				return Math.max(0, Math.min(1, (v - floor) / (ceiling - floor)));
			};
			var mode = outs.length === 1 ? 'dial' : 'bars';
			var text = '';

			// One reading: a dial, like AnalogIn's, with the number in its
			// middle. Two or three: a bar each, label and number above it
			// (Phil, 2026-12-19). Both show whatever the outlets hold -
			// live readings, or ones faked by dragging (simulateReading).
			if(mode === 'dial') {
				var v = this.model.get(outs[0].to);
				this.setDial(fraction(v));
				if(formatReading(v) !== this.model.get('dialText')) { this.model.set('dialText', formatReading(v)); }
				var raw = formatReading(this.model.get(outs[0].from));
				if(raw !== this.model.get('dialInText')) { this.model.set('dialInText', raw); }
			}
			else {
				text = '<span class="bars">' + _.map(outs, function(out, i) {
					var v = this.model.get(out.to);
					return '<span class="bar" data-i="' + i + '"><span class="barLabel">' + escapeHtml(out.title) +
						'</span><span class="barValue">' + formatReading(v) + '</span><span class="barTrack"><span class="barFill" style="width:' +
						Math.round(fraction(v) * 100) + '%"></span></span></span>';
				}, this).join('') + '</span>';
			}

			// Two lines at most fit (see styles.scss's .outletLabels) - the
			// whole story is in the tooltip.
			var title = '';
			if(this.model.get('sensorStatus') === 'error') {
				mode = 'hint';
				// Say which socket: an I2C sensor in a digital socket is
				// an easy mistake (Phil, 2026-12-19), and the board can't
				// see it there at all.
				var entry = this.sensorCatalog[this.model.get('sensor')] || {},
					pin = String(this.model.get('pin') || '').toUpperCase();
				if(entry.needsPin) {
					text = '<span class="groveHint">Not found: plug into ' + escapeHtml(pin || 'a digital socket') + '</span>';
					title = 'This sensor plugs into a digital Grove socket, and the widget\'s pin (in the more panel) must name that socket' + (pin ? ' - now ' + pin : '') + '. Check the cable, and that the socket and the pin match.';
				}
				else {
					text = '<span class="groveHint">Not found: plug into I2C</span>';
					title = 'This sensor plugs into the board\'s I2C Grove socket - in any other socket the board can\'t see it. The board looks for it every few seconds, and readings start once it\'s found. If they don\'t, check the cable, or reset the board.';
				}
			}
			if(title !== this.model.get('readingTitle')) {
				this.model.set('readingTitle', title);
			}
			// Straight into the page, never through the model: it's HTML,
			// and a model field can be set by a patch file or a cable, so
			// a doctored patch could have run a script here (2026-12-23).
			if(text !== this.readoutHtml) {
				this.readoutHtml = text;
				this.$('.outletLabels').html(text);
			}
			if(mode !== this.model.get('displayMode')) {
				this.model.set('displayMode', mode);
			}
		},

		/**
		 * setDial - moves the dial to a 0-1 position, unless the user is
		 * turning it (then it's already there, and a live value arriving
		 * mid-drag would fight the mouse).
		 */
		setDial: function(f) {
			if(this.simulatingAt && Date.now() - this.simulatingAt < 400) { return; }
			var v = Math.round(f * 1000);
			if(v === this.lastDialValue) { return; }
			this.lastDialValue = v;
			this.$('.groveKnob').val(v).trigger('change');
		},

		/**
		 * simulateReading - fakes reading i at a 0-1 position in the
		 * output range, by setting the raw field the board would set
		 * (the input value that scales to it), so smoothing, easing and
		 * the outlets all behave as with a real sensor. Lets a patch be
		 * tried with no sensor or board (design principles: test
		 * without hardware). A live reading replaces it.
		 */
		simulateReading: function(i, f) {
			var out = (this.model.get('outs') || [])[i];
			if(!out) { return; }
			if(this.model.get('invert')) { f = 1 - f; }
			var inFloor = parseFloat(this.model.get('inputFloor')) || 0,
				inCeiling = parseFloat(this.model.get('inputCeiling'));
			if(isNaN(inCeiling)) { inCeiling = 1023; }
			this.simulatingAt = Date.now();
			this.model.set(out.from, inFloor + f * (inCeiling - inFloor));
		},

		barDown: function(e) {
			e.preventDefault();
			e.stopPropagation();
			var self = this,
				i = parseInt($(e.currentTarget).attr('data-i'), 10),
				// The track is rebuilt as values change; its row isn't.
				rect = e.currentTarget.getBoundingClientRect(),
				move = function(ev) {
					self.simulateReading(i, Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width)));
				};
			move(e);
			$(document).on('mousemove.groveBar', move).on('mouseup.groveBar', function() {
				$(document).off('.groveBar');
			});
		},

		/**
		 * timeKeeper - runs every frame (registered in initialize()),
		 * easing each axis's state.easingLast toward its state.easingNew
		 * target. Same easeOutExpo tween AnalogIn's timeKeeper uses, just
		 * looped over every tracked axis instead of one pair of fields.
		 *
		 * @param {number} frameCount
		 * @return {void}
		 */
		timeKeeper: function(frameCount) {
			_.each(this.axisStates, function(state) {
				if(this.model.get('easing')) {
					state.easingLast = this.easeOutExpo(0.17, state.easingLast, (state.easingNew - state.easingLast), this.model.get('easingAmount'));
					if(Math.abs(state.easingLast - state.easingNew) < 0.4) { state.easingLast = state.easingNew; }
					if(isNaN(state.easingLast)) { state.easingLast = state.easingNew; }
				}
				else {
					state.easingLast = state.easingNew;
				}
			}, this);
		},

		easeOutExpo: function(t, b, c, d) {
			return c * (-Math.pow(2, -10 * t/d) + 1) + b;
		},

		toggleInvert: function(e) {
			e.preventDefault();
			e.stopPropagation();
			this.model.set('invert', !this.model.get('invert'));
		},

		/**
		 * toggleSmoothing - toggle on/off signal smoothing for every axis
		 * at once (one shared control, same as AnalogIn's single toggle).
		 *
		 * @return {void}
		 */
		toggleSmoothing: function(e) {
			e.preventDefault();
			e.stopPropagation();

			var newState = !this.model.get('smoothing');
			_.each(this.axisStates, function(state) {
				state.smoother.active = newState;
			});
			this.model.set('smoothing', newState);
		},

		toggleEasing: function(e) {
			e.preventDefault();
			e.stopPropagation();
			this.model.set('easing', !this.model.get('easing'));
		},

		smoothingAmtChange: function(e) {
			var amount = this.model.get('smoothingAmount');
			_.each(this.axisStates, function(state) {
				state.smoother.setBufferLength(amount);
			});
		},

		onRender: function() {
			// Must be registered before WidgetView.prototype.onRender below -
			// see CLAUDE.md's Rivets/Backbone gotcha. Drives the status dot
			// declaratively (see template.js) rather than imperative
			// this.$(...).css(...) calls, per CLAUDE.md's stated preference.
			rivets.formatters.isGroveStatus = function(value, expected) {
				return value === expected;
			};

			// Comma-joined outlet labels (e.g. "X, Y, Z" or "Temp,
			// Humidity"), shown under the status readout (template.js) so
			// it's clear which outlet nub (top to bottom) is which
			// reading without needing to hover each one for its tooltip.
			// Derived straight from widget:outs rather than a separate
			// model field, since outs already has exactly this
			// information and stays in sync automatically.
			rivets.formatters.outletTitles = function(outs) {
				return _.pluck(outs || [], 'title').join(', ');
			};

			// Shared with every other hardware widget's Device dropdown
			// (AnalogIn etc.) - re-registered here too since GroveIn
			// may be the only hardware widget on the canvas, in which case
			// nothing else would have defined it yet.
			if(!app.server) {
				rivets.formatters.isNetworkDeviceType = function(deviceType) {
					return deviceType === 'network';
				};
			}

			WidgetView.prototype.onRender.call(this);

			this.populateSensorSelect();
			this.populateModeSelect();
			// A new, empty element after every render.
			this.readoutHtml = undefined;

			// One-reading sensors' dial (see updateReadingReadout) -
			// AnalogIn's look. It runs 0-1000 (a position in the output
			// range); turning it fakes a reading.
			var self = this;
			this.$('.groveKnob').knob({
				'fgColor': '#000000',
				'bgColor': '#ffffff',
				'angleOffset': -125,
				'angleArc': 250,
				// Smaller than AnalogIn's 80x62, to fit the body's 110px
				// with the menu and status above it.
				'width': 66,
				'height': 52,
				'displayInput': false,
				'min': 0,
				'max': 1000,
				'change': function(v) { self.simulateReading(0, v / 1000); }
			});
			this.lastDialValue = null;
			this.updateReadingReadout();
		},

		/**
		 * getDeviceIdLabel - the text shown under the sensor dropdown:
		 * the catalog entry's deviceId (e.g. "LIS3DHTR"), with "
		 * (untested)" appended for a sensor not yet confirmed against
		 * real hardware. Previously this suffix was on the dropdown
		 * option itself; moved here so it sits next to the specific chip
		 * instead of the generic sensor kind.
		 *
		 * @param {object} catalogEntry
		 * @return {string}
		 */
		getDeviceIdLabel: function(catalogEntry) {
			return catalogEntry.deviceId + (catalogEntry.tested ? '' : ' (untested)');
		},

		/**
		 * populateSensorSelect - fill the sensor <select> from the shared
		 * catalog. Not data-bound via rv-each (rivets' <option> support
		 * for a plain id->object map is awkward) - built once here instead,
		 * same as how AnalogIn/DigitalIn populate their serial port <select>
		 * imperatively rather than declaratively.
		 *
		 * @return {void}
		 */
		populateSensorSelect: function() {
			var $select = this.$('.sensorSelect'),
				currentSensorId = this.model.get('sensor');

			$select.empty();

			_.each(this.sensorCatalog, function(entry, sensorId) {
				// "(untested)" now shows next to the device ID line
				// instead (see initialize()/remapSensor()'s deviceId
				// assignment) - the dropdown itself just shows the plain
				// sensor label.
				$select.append('<option value="' + sensorId + '">' + entry.label + '</option>');
			});

			$select.val(currentSensorId);
		},

		/**
		 * populateModeSelect - fill the mode <select> (only shown/relevant
		 * for a "needsMode" sensor, e.g. TSL2561's infrared/full-spectrum/
		 * visible-lux) from the currently-selected catalog entry's own
		 * `modes` list. Unlike populateSensorSelect (built once, the
		 * sensor list itself never changes), this needs rebuilding
		 * whenever the selected sensor changes - see remapSensor() - since
		 * a different sensor's `modes` list is a completely different set
		 * of options, not just a different current value within the same
		 * list.
		 *
		 * @return {void}
		 */
		populateModeSelect: function() {
			var $select = this.$('.modeSelect'),
				catalogEntry = this.sensorCatalog[this.model.get('sensor')],
				currentMode = this.model.get('mode');

			$select.empty();

			if(!catalogEntry || !catalogEntry.modes) { return; }

			_.each(catalogEntry.modes, function(modeOption) {
				$select.append('<option value="' + modeOption.value + '">' + modeOption.label + '</option>');
			});

			$select.val(currentMode);
		},

		sensorChanged: function(e) {
			this.remapSensor(this.$('.sensorSelect').val());
		},

		/**
		 * pinChanged - the "more" panel's pin field (only shown/relevant
		 * for a "needsPin" sensor, e.g. DHT11) changed - re-subscribe so
		 * the new pin actually takes effect, instead of waiting for some
		 * other trigger (sensor switch, reconnect) to happen to pick it up.
		 *
		 * @return {void}
		 */
		pinChanged: function(e) {
			// Same "don't connect before the checkbox is on" reasoning
			// as remapSensor()'s own subscribeSensor() gate - this call
			// bypasses remapSensor() entirely (goes straight to
			// subscribeSensor()), so it needs its own active check.
			// Found 2026-09-25, same session as that fix: editing the
			// pin field while inactive triggered a live subscribe
			// anyway.
			if(this.model.get('active')) {
				this.subscribeSensor(this.model.get('sensor'));
			}
		},

		/**
		 * modeChanged - the "more" panel's mode dropdown (only shown/
		 * relevant for a "needsMode" sensor, e.g. TSL2561) changed -
		 * mirrors pinChanged exactly, just for the other kind of extra
		 * per-sensor parameter (see StandardFirmataModel.js's setIOMode).
		 *
		 * @return {void}
		 */
		modeChanged: function(e) {
			this.model.set('mode', parseInt(this.$('.modeSelect').val(), 10));
			// See pinChanged's identical comment above.
			if(this.model.get('active')) {
				this.subscribeSensor(this.model.get('sensor'));
			}
		},

		/**
		 * remapSensor - switch this widget over to a different catalog
		 * entry: tear down whatever hardware mappings it currently has,
		 * rebuild the outlets to match the new sensor's readings, and
		 * (re-)subscribe on the device.
		 *
		 * @param {string} sensorId key into sensorCatalog
		 * @return {void}
		 */
		remapSensor: function(sensorId, loading) {
			var catalogEntry = this.sensorCatalog[sensorId];

			if(!catalogEntry) { return; }

			// remapSensor() is also called (with the sensor UNCHANGED) when
			// restoring a saved patch and when re-establishing mappings
			// after a reconnect - only a genuine switch to a *different*
			// sensor should stomp inputFloor/inputCeiling back to that
			// sensor's catalog range, otherwise a user's saved/adjusted
			// scale settings would be silently reset every time the patch
			// reloads or the device reconnects.
			var isActualSensorSwitch = this.model.get('sensor') !== sensorId;

			this.model.set('sensor', sensorId);
			this.unMapAllHardwareInlets();

			var newAttrs = {
				outs: _.map(catalogEntry.readings, function(reading) {
					return {title: reading.label, from: reading.key + '_raw', to: reading.key};
				}),
				// Shown under the sensor dropdown (template.js) - see
				// sensorCatalog.js/initialize()'s identical comment.
				deviceId: this.getDeviceIdLabel(catalogEntry),
				// See initialize()'s identical comment.
				needsPin: !!catalogEntry.needsPin,
				needsMode: !!catalogEntry.needsMode,
			};

			// inputFloor/inputCeiling are a property of the sensor itself
			// (e.g. an accelerometer's +/-2g range in m/s^2), so these are
			// only re-seeded from the catalog on an actual sensor switch -
			// same for outputFloor/outputCeiling when the catalog entry
			// declares its own outputRange (e.g. DHT11's 1:1 passthrough).
			// A sensor with no outputRange falls back to NTK's normal
			// 0-1023 convention here too, same as switching serial ports
			// doesn't reset AnalogIn's output range - this only fires on
			// an actual switch, so a user's own adjustment in the "more"
			// panel still survives a reconnect/patch reload either way.
			// mode follows the same "only reset on an actual switch"
			// reasoning - a different sensor's modes list means a
			// previously-chosen mode value likely doesn't even mean the
			// same thing (or exist at all) for the new sensor.
			if(isActualSensorSwitch) {
				newAttrs.inputFloor = catalogEntry.range.floor;
				newAttrs.inputCeiling = catalogEntry.range.ceiling;
				newAttrs.outputFloor = (catalogEntry.outputRange || {floor: 0}).floor;
				newAttrs.outputCeiling = (catalogEntry.outputRange || {ceiling: 1023}).ceiling;
				newAttrs.mode = catalogEntry.modes ? catalogEntry.modes[0].value : undefined;

				// Switching to a single-wire sensor means it's on some
				// GPIO now; default that to D7 (see initialize()) unless
				// the user already typed a pin. Switching to an I2C
				// sensor: clear it, the field is hidden and unused anyway.
				if(catalogEntry.needsPin) {
					if(!this.model.get('pin')) { newAttrs.pin = 'D7'; }
				} else {
					newAttrs.pin = '';
				}

				// Per-axis smoother/easing state is tied to whichever
				// physical sensor was previously selected - drop it on an
				// actual switch so a new sensor doesn't inherit smoothing
				// history from a different signal. Re-created lazily by
				// getAxisState() as readings come in.
				this.axisStates = {};
			}

			this.model.set(newAttrs);

			// The mode dropdown's OPTIONS (not just its current value) are
			// specific to whichever sensor is now selected - rebuild them
			// every time, not just on first render (see populateModeSelect's
			// own comment for why this differs from populateSensorSelect).
			this.populateModeSelect();

			// WidgetMulti.syncWithSource only applies an incoming value if
			// the widget model ALREADY has the destination field defined
			// (`thisWidgetModel.attributes[mapping.destinationField] !==
			// undefined`) - without seeding each reading's raw field here,
			// every received reading is silently skipped and the widget
			// sits on "waiting" forever even though data is flowing.
			_.each(catalogEntry.readings, function(reading) {
				if(this.model.get(reading.key + '_raw') === undefined) {
					this.model.set(reading.key + '_raw', 0);
				}
			}, this);

			// mapToModel() below just establishes data-flow ROUTING
			// (this.sources, so an incoming reading knows which widget
			// field to land on) - it doesn't itself make the device
			// start sending anything, and inactiveModelsExist() (see
			// onModelChange's reconnect-on-active-flip logic) depends
			// on this.sources already being populated to even notice a
			// reconnect is needed. So this stays unconditional, same as
			// it always was - only the actual device-level subscribe
			// trigger below is gated on active.
			var server = this.getDeviceServerName() + ":" + this.getDeviceServerPort();

			// The board's status for this sensor - before the readings, so
			// a reading stays the last hardware mapping (see Encoder.js's
			// remapEncoder on which one a saved patch keeps). The
			// standalone interpreter skips it (not a reading index).
			app.Patcher.Controller.mapToModel({
				view: this,
				modelType: this.getDeviceModelType(),
				IOMapping: {sourceField: 'grove-' + sensorId + '-status', destinationField: 'boardStatus'},
				server: server,
			}, true);

			_.each(catalogEntry.readings, function(reading, index) {
				app.Patcher.Controller.mapToModel({
					view: this,
					modelType: this.getDeviceModelType(),
					IOMapping: {sourceField: 'grove-' + sensorId + '-' + index, destinationField: reading.key + '_raw'},
					server: server,
				}, true);
			}, this);

			// Sent to the server - see Encoder.js's remapEncoder() for
			// why (same bug: the connection got closed and reopened).
			if(!loading) {
				window.app.vent.trigger('updateModelMappings', window.app.Patcher.Controller.widgetMappings);
			}

			// subscribeSensor() is what actually tells the device to
			// start reporting (Widget:hardwareSwitch) - THIS is what
			// needs gating on active, not the mapToModel loop above.
			// Found 2026-09-25: remapSensor() is called unconditionally
			// both from Patcher.js's widget-creation bootstrap and from
			// setFromModel() below (patch load), neither of which
			// checked active first - meaning a freshly-dragged or just-
			// loaded GroveIn widget subscribed on the device
			// immediately, with its own connect checkbox still
			// unchecked. (First attempt at this fix gated the
			// mapToModel loop too, which broke reconnecting via the
			// checkbox entirely - inactiveModelsExist() had nothing to
			// find with this.sources never populated. Gating only the
			// subscribe call avoids that.) mapToModel() above already
			// re-renders the view once per call (reflecting the outs/
			// mappings already set above by the time the last one
			// runs) - no need to render again here either way.
			if(this.model.get('active')) {
				this.subscribeSensor(sensorId);
			}
		},

		/**
		 * unMapAllHardwareInlets - like AnalogIn's unMapHardwareInlet, but
		 * for every current source, not just sources[0] - a GroveIn
		 * widget can have one mapping per reading (3 for the accelerometer).
		 *
		 * @return {void}
		 */
		unMapAllHardwareInlets: function() {
			var sourcesToRemove = this.sources;
			this.sources = [];

			_.each(sourcesToRemove, function(source) {
				window.app.vent.trigger('Widget:removeMapping', source, this.model.get('wid'));
			}, this);
		},

		/**
		 * subscribeSensor - tell the server (and from there, the device)
		 * to start reporting this sensor's readings. Unlike a normal pin,
		 * a Grove sensor id isn't something addDefaultPins() already knows
		 * about, so this always goes through the explicit
		 * Widget:hardwareSwitch path (mirrors DigitalIn's switchToInputMode
		 * this session, including the same "sources[0] not populated yet"
		 * guard - mapToModel above runs synchronously so it should be, but
		 * cheap to check).
		 *
		 * @param {string} sensorId
		 * @return {void}
		 */
		subscribeSensor: function(sensorId) {
			if(this.sources[0] === undefined) { return; }

			// A "needs_pin" sensor (e.g. DHT11) needs a pin to read.
			// initialize()/remapSensor() default it to D7, but a patch
			// saved before that default existed can still arrive here with
			// none - fall back to D7 rather than parking the status on
			// "error" and making the user open the "more" panel.
			var catalogEntry = this.sensorCatalog[sensorId];
			if(catalogEntry && catalogEntry.needsPin && !this.model.get('pin')) {
				this.model.set('pin', 'D7');
			}

			// An error stays shown while asking again (see the retry
			// below) - flipping to "waiting" every 6 s would just blink.
			if(this.model.get('sensorStatus') !== 'error') {
				this.model.set('sensorStatus', 'waiting');
			}
			// Each subscribe gets its own answer - the board repeats the
			// same error status, which Backbone wouldn't see as a change.
			this.model.set('boardStatus', 0, {silent: true});

			// The same for readings: "waiting" turns to "ok" only on a
			// change to a raw field, and a sensor that keeps sending one
			// value - a ToF pointing at nothing (its 1200 mm maximum) or
			// at something touching it (0) - never changed anything, so
			// the widget said "waiting" forever while readings arrived
			// (found 2026-12-09). Forget the last value on both sides -
			// the board's model here and this widget's raw fields - so
			// the next reading, whatever it is, counts as one arriving.
			// null, not undefined: syncWithSource skips undefined fields.
			var readingField = new RegExp('^grove-' + sensorId + '-\\d+$');
			_.each(this.sources, function(source) {
				if(source && source.map && source.model && readingField.test(source.map.sourceField)) {
					source.model.unset(source.map.sourceField, {silent: true});
					this.model.set(source.map.destinationField, null, {silent: true});
				}
			}, this);

			// Ask again for as long as nothing has come back. The request
			// is a one-shot message with no acknowledgement, and it can be
			// lost: on a patch load the server creates and discards a
			// couple of connections to the device before one sticks, and
			// a subscribe addressed to a discarded one never reaches the
			// board - the widget then sat on "waiting" forever (found
			// 2026-10-09 reloading a patch with the Clock sensor). A
			// repeat is harmless: the firmware drops the old subscription
			// and starts a fresh one. Stops as soon as a reading arrives
			// (sensorStatus leaves 'waiting'), the widget is switched off
			// or removed, or a different sensor is picked.
			var self = this;
			clearTimeout(this.resubscribeTimer);
			this.resubscribeTimer = setTimeout(function() {
				if(self.removed || self.model.get('active') !== true) { return; }
				// Also after the board said it doesn't have the sensor: a
				// reset with it plugged in fixes that, and the new
				// connection needs asking again (found 2026-10-31: it
				// stayed "not on board" after the reset).
				var status = self.model.get('sensorStatus');
				if(status !== 'waiting' && status !== 'error') { return; }
				if(String(self.model.get('sensor')) !== String(sensorId)) { return; }
				// The board was reset or dropped off: its old connection
				// is gone, and a subscribe would go nowhere. Reconnect
				// (which subscribes) - the same as onModelChange does,
				// but nothing changes on this widget to make that run.
				if(self.inactiveModelsExist()) {
					self.lastReconnectAt = Date.now();
					self.remapSensor(sensorId);
					self.enableDevice();
					return;
				}
				self.subscribeSensor(sensorId);
			}, RESUBSCRIBE_AFTER_MS);

			window.app.vent.trigger('Widget:hardwareSwitch', {
				deviceType: this.sources[0].model.get('type') + ":" + this.getDeviceServerName() + ":" + this.getDeviceServerPort(),
				port: sensorId,
				mode: 'GROVE_SENSOR',
				hasInput: true,
				// Only meaningful for a "needsPin" sensor - see
				// StandardFirmataModel.js's setIOMode, which only reads
				// this for GROVE_SENSOR mode and otherwise ignores it.
				pin: this.model.get('pin'),
				// Only meaningful for a "needsMode" sensor (e.g. TSL2561) -
				// same idea as pin above, but NOT named "mode": this
				// object already has a `mode` key above (the Firmata IO-
				// mode string, 'GROVE_SENSOR') - reusing that name here
				// would silently overwrite it instead of adding a second
				// value, since this is one flat object, not two. See
				// StandardFirmataModel.js's setIOMode for where this is
				// read back out.
				sensorMode: this.model.get('mode'),
			});
		},

		onModelChange: function(model) {
			var changed = model.changedAttributes();

			if(changed) {
				if(changed.server || changed.port) {
					this.model.set('active', false);
				}

				if(changed.deviceType) {
					this.model.set({deviceType: changed.deviceType, active: false});
					// Network vs. serial field visibility is handled
					// declaratively in the template (rv-class-networkmode),
					// so it's correct on every render regardless of
					// whether this 'change' handler happens to fire. No
					// serial port list to request here - unlike AnalogIn
					// etc., GroveIn's serial mode shows a fixed
					// "doesn't support serial" message instead of a real
					// port picker (see template.js's .serialPortPicker).

					// 'server'/'port' are only ever seeded from the left
					// panel's Device default once, at widget creation (see
					// Patcher.js's applyDefaultDeviceToModel) - manually
					// switching an already-placed widget's dropdown to
					// Network afterward never goes through that, so
					// 'server' can still be completely unset here. Left
					// unset, the ip field's rv-value binding just shows
					// blank, which reads as the field being missing
					// entirely rather than empty - seed it so switching to
					// Network always shows something.
					if(changed.deviceType === 'network' && !this.model.get('server')) {
						this.model.set('server', '192.168.4.1');
					}
				}

				// A real reading for the currently-selected sensor arrived -
				// flip from "waiting" to "ok" (CLAUDE.md: actively show the
				// user something is working, not just accept silently).
				//
				// Keyed off the RAW fields ('x_raw', what the hardware
				// mapping writes), not the outlets ('x'). An outlet also
				// changes with no new reading at all - when Monitor mode
				// ends, processSignalChain resumes and recomputes every
				// outlet from the last raw value it had, replacing the
				// board's monitored value. That counted as "a reading
				// arrived", flipped the status to ok, and stopped
				// subscribeSensor's ask-again timer before the board had
				// actually been re-subscribed - GroveIn (and a Display fed
				// by it) then sat frozen after leaving Monitor mode
				// (found 2026-10-09).
				var currentReadingKeys = _.pluck(this.model.get('outs') || [], 'from');
				var statusNow = this.model.get('sensorStatus');
				// null is subscribeSensor clearing the raw fields, not a
				// reading - counting it flipped the status to ok, the
				// re-fired change subscribed again (waiting), and the two
				// alternated forever, freezing NTK (2026-12-09).
				if((statusNow === 'waiting' || statusNow === 'error') && !(this.simulatingAt && Date.now() - this.simulatingAt < 400) && _.some(currentReadingKeys, function(key) { return changed[key] !== undefined && changed[key] !== null; })) {
					this.model.set('sensorStatus', 'ok');
				}

				// The board doesn't have this sensor (or couldn't start
				// it) - this used to sit on "waiting" with no explanation
				// (2026-10-31). Say so; see updateReadingReadout for the
				// hint. subscribeSensor's retry keeps asking, and the board
				// looks for the sensor again each time (firmata_server.py's
				// grove_rescan), so plugging it in is enough.
				if(Number(changed.boardStatus) === 2 && this.model.get('active') === true) {
					this.model.set('sensorStatus', 'error');
				}

				// Status flipped (-> ok shows values, -> anything else
				// drops back to plain labels) or the sensor was remapped.
				if(changed.sensorStatus !== undefined || changed.outs !== undefined) {
					this.updateReadingReadout();
				}

				var inactiveModels = this.inactiveModelsExist();

				// Also on the widget's own switch-on, not only when its
				// device connection is inactive: when another widget (e.g.
				// an AnalogIn) has already connected the same device, the
				// shared connection is active, so switching GroveIn on
				// never subscribed the sensor - it sat with no readings.
				// Found 2026-10-16 (Clock picked, then switched on, with an
				// AnalogIn already running).
				//
				// While the connection is down this ran on EVERY change to
				// this model, re-subscribing the sensor each time - the
				// same burst the Encoder had (found there 2026-10-31: ~20
				// attaches in one session). Switching on goes straight
				// through; a connection that's down is retried at most
				// every RECONNECT_GAP_MS.
				if((inactiveModels || changed.active === true) && this.model.get('active') == true) {
					var now = Date.now();
					if(changed.active === true || now - this.lastReconnectAt >= RECONNECT_GAP_MS) {
						this.lastReconnectAt = now;
						this.remapSensor(this.model.get('sensor'));
						this.enableDevice();
					}
				}
			}
		},

		getDeviceModelType: function() { return this.model.get('deviceType') === undefined ? 'ArduinoUno' : this.model.get('deviceType'); },
		getDeviceServerName: function() {
			var server = this.model.get('server');
			if(server !== undefined && server !== true) return server;
			// 192.168.4.1 matches the CircuitPython Firmata firmware's SoftAP
			// mode fixed IP - a reasonable default now that boards can be
			// reached that way with nothing to discover. Note this is the
			// only device with a real Grove sensor implementation right
			// now - pointed at a serial ('auto') device, this widget will
			// just sit at "waiting" since standard Firmata doesn't
			// implement this sysex extension.
			return this.getDeviceModelType() === 'ArduinoUno' ? 'auto' : '192.168.4.1';
		},
		getDeviceServerPort: function() { return this.model.get('port') == undefined ? 3030 : this.model.get('port'); },

		/**
		 * setFromModel - called when loading a saved patch (see
		 * WidgetMulti.setFromModel, which this extends). The base
		 * behavior alone (position + enableDevice()) doesn't restore this
		 * widget's actual sensor subscription - remapSensor() does the
		 * mapping+subscribe work already, so just re-run it with
		 * whichever sensor the saved patch had selected.
		 *
		 * @param {object} model
		 * @return {GroveInView} this view
		 */
		setFromModel: function(model) {
			WidgetView.prototype.setFromModel.call(this, model);
			// Patches saved before 2026-12-23 hold the readout's HTML.
			this.model.unset('readingReadout');
			this.remapSensor(this.model.get('sensor'), true);
			return this;
		},

		inactiveModelsExist: function checkForInactiveModels() {
			var inactiveModels = false;

			if(this.sources.length > 0) {
				for(var i = this.sources.length - 1; i >= 0; i--) {
					if(!this.sources[i].model.active) {
						inactiveModels = true;
					}
				}
			}

			return inactiveModels;
		},

		/**
		 * onRemove - Called when the widget is removed. Used for cleanup.
		 *
		 * @return {void}
		 */
		onRemove: function() {
			this.removed = true;
			clearTimeout(this.resubscribeTimer);
			window.app.timingController.removeFrameCallback(this.localProcessSignalChain, this);
			window.app.timingController.removeFrameCallback(this.localTimeKeeperFunc, this);
			this.unMapAllHardwareInlets();
		},

		enableDevice: function enableHardware() {
			var switchBack = false;
			if(window.app.serverMode == true) {
				window.app.serverMode = false;
				switchBack = true;
			}

			var modelType = this.getDeviceModelType() + ":" + this.getDeviceServerName() + ":" + this.getDeviceServerPort();

			window.app.vent.trigger('sendDeviceModelUpdate', {modelType: modelType, model: this.model.attributes});

			(switchBack === true) && (window.app.serverMode = true);
		},
	});
});
