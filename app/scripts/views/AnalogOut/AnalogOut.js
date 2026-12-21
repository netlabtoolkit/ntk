define([
	'backbone',
    'rivets',
	'views/item/WidgetMulti',
	'text!./template.js',
    'jqueryknob',
	'utils/BoardLed',

],
function(Backbone, rivets, WidgetView, Template, jqueryknob, BoardLed){
	'use strict';

	return WidgetView.extend({
		typeID: 'AnalogOut',
		deviceMode: 'PWM',
		pinMode: 3,
		categories: ['I/O'],
		className: 'analogOut',
		template: _.template(Template),
		widgetEvents: {
			'mousedown .serialPortPicker': 'requestSerialPorts',
		},

		ins: [
			{title: 'input', to: 'in'},
		],
		outs: [
			{title: 'output', from: 'in', to: 'out'},
		],
		sources: [],
		initialize: function(options) {
			// Call the superclass constructor
			WidgetView.prototype.initialize.call(this, options);
			this.model.set({
				title: 'AnalogOut',
				outputMapping: options.outputMapping,
				activeOut: false,
				port: this.model.get('port') || 3030,
				// On by default now (was off) - `|| true` would ignore a
				// saved `false` (false || true is still true), so this
				// checks "was anything saved at all" instead.
				gammaCorrect: this.model.get('gammaCorrect') !== undefined ? this.model.get('gammaCorrect') : true,
				gammaValue: this.model.get('gammaValue') || 2.8,
			});

            this.signalChainFunctions.push(this.limitRange);
            this.signalChainFunctions.push(this.gammaCorrect);

			// This is here because this widget effectively does not output (only outputs to hardware and then, only on server)
			// So we go ahead and process so the output can be shown in the widget
			//if(!app.server) {
				this.model.on('change', this.processSignalChain, this);
			//}

			this.onSerialPortList = function(ports) {
				this.updateSerialPortOptions(ports);
			}.bind(this);
			window.app.vent.on('serialPortList', this.onSerialPortList);
			// A pin the board can only switch on and off (BoardLed.isOnOff):
			// re-checked when the board reports its pins.
			window.app.vent.on('BoardLed:onOffPins', this.refreshOnOff, this);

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
			window.app.vent.off('BoardLed:onOffPins', this.refreshOnOff, this);
		},

		onModelChange: function(model) {
			for(var i=this.sources.length-1; i>=0; i--) {
				this.syncWithSource(this.sources[i].model);
			}

			var changed = model.changedAttributes();

			if(changed) {
				if(changed.server) {
					this.model.set({server: changed.server, activeOut: false});
				}
				if(changed.port) {
					this.model.set({port: changed.port, activeOut: false});
				}

				if(changed.deviceType) {
					this.model.set({deviceType: changed.deviceType, activeOut: false});
					// Network vs. serial field visibility is handled declaratively
					// in the template (rv-class-networkmode on widget:deviceType) -
					// see AnalogIn.js for why this can't be an imperative
					// $(...).show()/hide() toggle here (Rivets' own rv-show/rv-hide
					// can't reveal an element whose CSS default is display:none).
					// Serial port enumeration still needs an explicit request,
					// though - rivets can't trigger that.
					if(!app.server && changed.deviceType !== "network") {
						this.requestSerialPorts();
					}
				}

				var inactiveModels = this.inactiveModelsExist();

				// inactiveModelsExist() checks this.sources, which is
				// NEVER populated for a hardware OUTPUT mapping in the
				// first place - Patcher.Controller.mapToModel's hardware
				// branch pushes to ITS OWN widgetMappings, not this
				// view's this.sources (that's only for widget-to-widget/
				// hardware-INPUT inlet connections via addInputMap). So
				// inactiveModels is always false here, and this branch
				// was structurally unreachable via re-toggling activeOut
				// after fixing a bad IP - found via hands-on testing
				// 2026-09-22 (editing the IP then re-toggling activeOut
				// silently did nothing at all, no reconnect attempt of
				// any kind). changed.activeOut === true directly
				// captures "the user just turned this on" instead.
				if( (inactiveModels || changed.activeOut === true) && this.model.get("activeOut") == true ) {
					var modelType = this.getDeviceModelType();

					this.unMapHardwareInlet();

					var server = this.getDeviceServerName();
					var port = this.getDeviceServerPort();

					// We do NOT pass a "model" attribute indicating hardware widget
					app.Patcher.Controller.mapToModel({
						view: this,
						modelType: modelType,
						//IOMapping: {sourceField: "out", destinationField: 'D3'},
						IOMapping: {sourceField: "out", destinationField: this.model.get('outputMapping')},
						server: server + ":" + port,
					}, true);

					this.enableDevice();
				}
			}
		},
		getDeviceModelType: function() {return this.model.get('deviceType') === undefined ? 'ArduinoUno' : this.model.get('deviceType')},
		getDeviceServerName: function() {
			var server = this.model.get('server');
			if(server !== undefined && server !== true) return server;
			// 192.168.4.1 matches the CircuitPython Firmata firmware's SoftAP
			// mode fixed IP - a reasonable default now that boards can be
			// reached that way with nothing to discover.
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
			// Only removes the HARDWARE mapping (destinationField is a
			// pin name like 'D3', never the literal string 'in') -
			// this.sources can ALSO hold a widget-to-widget cable
			// mapping (destinationField 'in', from this widget's own
			// `ins` declaration), added via the SAME addInputMap() call
			// Patcher.js's mapToModel makes for a hardware connection
			// (see mapToModel's `if(view) { view.addInputMap(...) }`,
			// unconditional on which branch built mappingObject).
			// Previously wiped this.sources ENTIRELY regardless of
			// which kind of entry was in it - silently destroyed a live
			// widget-to-widget cable (e.g. AnalogIn -> AnalogOut) the
			// instant this widget connected to hardware: syncWithSource
			// had nothing left to iterate (values stopped flowing), and
			// unMapInlet's own lookup into the now-empty this.sources
			// found nothing to remove (the cable looked visually fine
			// but was stuck/undraggable - its drawn position comes from
			// cached coordinates, independent of this.sources).
			// Root-caused 2026-09-25 via hands-on testing (XIAO
			// ESP32-S3 bring-up); same copy-pasted bug existed in
			// DigitalOut.js/Servo.js too, fixed there identically.
			var kept = [];
			for(var i=0; i<this.sources.length; i++) {
				if(this.sources[i].map.destinationField === 'in') {
					kept.push(this.sources[i]);
				}
				else {
					window.app.vent.trigger('Widget:removeMapping', this.sources[i], this.model.get('wid'));
				}
			}
			this.sources = kept;
		},
		enableDevice: function enableHardware() {
			var modelType = this.getDeviceModelType() + ":" + this.getDeviceServerName() + ":" + this.getDeviceServerPort();

			//window.app.vent.trigger('sendDeviceModelUpdate', {modelType: modelType, model: this.model.attributes, modeRequested: 3});
			var outputModel = {};
			outputModel[this.model.get('outputMapping')] = this.model.get("out");

			var hasInput = (this.deviceMode == 'in');

			window.app.vent.trigger('Widget:hardwareSwitch', {
				deviceType: this.getDeviceModelType() + ":" + this.getDeviceServerName() + ":" + this.getDeviceServerPort(),
				port: this.model.get("outputMapping"),
				mode: this.deviceMode,
				hasInput: hasInput
			});

			window.app.vent.trigger('sendDeviceModelUpdate', {modelType: modelType, model: outputModel, modeRequested: 3});
		},
        onRender: function() {
			// Must be registered before WidgetView.prototype.onRender below -
			// see CLAUDE.md's Rivets/Backbone gotcha. Same formatter name/
			// definition as AnalogIn.js - reusing it here is harmless since
			// rivets.formatters is a single global registry.
			if(!app.server) {
				rivets.formatters.isNetworkDeviceType = function(deviceType) {
					return deviceType === 'network';
				};
			}

			// always call the superclass
            WidgetView.prototype.onRender.call(this);

			if(this.getDeviceModelType() === 'ArduinoUno') {
				this.requestSerialPorts();
			}

            this.$('.dial').knob({
				'fgColor':'#000000',
				'bgColor':'#ffffff',
				'inputColor' : '#000000',
				'angleOffset':-125,
				'angleArc':250,
				'width':80,
				'height':62,
				'font':"'Helvetica Neue', sans-serif",
				'displayInput':false,
				'min': 0,
				'max': 255,
				'change' : function (v) { this.model.set('in', parseInt(v)); }.bind(this)
			});

			rivets.binders.knob = function(el, value) {
				// Text (a CloudIn/CloudOut message) leaves every dial alone: this
				// binder is one global that the last widget rendered redefines.
				if(typeof value === 'string' && value.trim() !== '' && isNaN(value)) { return; }
				el.value = value;
				$(el).val(value);
				$(el).trigger('change');
			};
        },

        limitRange: function(input) {
            var output = input;
            output = Math.max(output, 0);
            output = Math.min(output, 255);
            return Number(output);
        },

        // Runs after limitRange, so input is already a clamped 0-255
        // number here. On by default (gammaCorrect: true in
        // initialize(), per Phil's own call - most AnalogOut use is
        // driving an LED) - uncheck it in the more panel for something
        // that isn't an LED (a motor speed controller, for instance),
        // where linear PWM is correct instead. See _applyGamma below
        // for the actual curve.
        gammaCorrect: function(input, attrs) {
            // A pin that can only switch on and off (the Pico W's LED):
            // on from the middle of the range, no gamma - gamma would
            // move the switch point to about 78% of the dial (Phil,
            // 2026-12-21). The board's interpreter does the same
            // (onOffPin in standalone_interpreter.py).
            if (this.refreshOnOff()) {
                var onOff = input >= 127.5 ? 255 : 0;
                if (this.model.get('ledOpacity') !== onOff / 255 * 100) {
                    this.model.set('ledOpacity', onOff / 255 * 100);
                }
                return onOff;
            }
            var output = attrs.gammaCorrect ? this._applyGamma(input, attrs) : input;
            // Simulated LED brightness (template's .simLED, bound to
            // widget:ledOpacity via rv-style-opacity) - set here, not
            // read back from widget:out in onModelChange, to avoid a
            // signal-chain listener-ordering issue (see git history for
            // that dead end). rv-style-* is a CUSTOM binder (see
            // WidgetMulti.js's setWidgetBinders) that divides by 100
            // itself (el.style.setProperty(prop, value/100)) - every
            // rv-style-* value in this app is expected on a 0-100
            // scale, not CSS's native 0-1 (matches style-activecontrol's
            // own identical /100 for its 'opacity' case, and Knob.js's
            // widget:opacity field) - hence the *100 below.
            //
            // Deliberately from `input` (pre-gamma), not `output` -
            // Phil's own hands-on comparison 2026-09-30: with gamma
            // correction on, the simulated LED (driven from `output`,
            // like a first attempt at this did) looked LESS like a real
            // LED than a plain linear mapping does, not more. Makes
            // sense once you consider CSS opacity isn't physical light
            // intensity - a browser's own alpha-blending against the
            // background, plus how the eye reads partial transparency,
            // already has its own non-linear-feeling response; stacking
            // the PWM-tuned gamma curve (tuned for how a REAL LED's
            // light intensity vs. duty cycle looks) on top of that
            // double-compresses it. The gammaCorrect checkbox still
            // fully controls the real `out` value sent to actual
            // hardware, unchanged - this only decouples the on-screen
            // simulation's own curve from it.
            var ledOpacity = Math.max(0, Math.min(100, (input / 255) * 100));
            if (this.model.get('ledOpacity') !== ledOpacity) {
                this.model.set('ledOpacity', ledOpacity);
            }
            return output;
        },

        // Runs after limitRange, so input is already a clamped 0-255
        // number here. Standard LED brightness gamma curve - PWM duty
        // cycle vs. perceived brightness isn't linear (the eye is far
        // more sensitive to changes at low duty cycles), so a linear
        // "in" value looks like it jumps straight to bright and then
        // barely changes for the rest of the dial's range unless
        // compressed like this.
        // The board pin this widget is cabled to, e.g. "D24".
        hardwarePin: function() {
            for (var i = 0; i < this.sources.length; i++) {
                var map = this.sources[i].map;
                if (map && map.sourceField === 'out' && map.destinationField) { return String(map.destinationField); }
            }
            return this.model.get('outputMapping') || '';
        },
        // Sets onOffPin (the body's "on/off" tag, the more panel's note)
        // and returns it.
        refreshOnOff: function() {
            var onOff = this.model.get('deviceType') === 'network' &&
                BoardLed.isOnOff(this.model.get('server'), this.hardwarePin());
            if (this.model.get('onOffPin') !== onOff) { this.model.set('onOffPin', onOff); }
            return onOff;
        },

        _applyGamma: function(input, attrs) {
            // rv-value binds a text input as a string (see CLAUDE.md's
            // Rivets gotcha) - parseFloat before using it arithmetically.
            var gamma = parseFloat(attrs.gammaValue);
            if (!gamma || gamma <= 0) gamma = 2.8;
            return Math.round(255 * Math.pow(input / 255, gamma));
        },
	});
});
