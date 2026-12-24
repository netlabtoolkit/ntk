define([
	'backbone',
    'rivets',
	'views/item/WidgetMulti',
	'text!./template.js',

	// If you would like signal processing classes and functions include them here
	'utils/SignalChainFunctions',
	'utils/SignalChainClasses',
	// and any other imported libraries you like should go here
    'jqueryknob',
],
function(Backbone, rivets, WidgetView, Template, SignalChainFunctions, SignalChainClasses, jqueryknob){
    'use strict';

	// Servo calibration and limits (the "more" panel). Fields are
	// strings from text inputs; a blank or bad one means its default.
	// The board's interpreter (standalone_interpreter.py's
	// _servo_settings) reads the same fields the same way.
	var PULSE_DEFAULT = [600, 2400];   // johnny-five's own default pwmRange
	var PULSE_BOUNDS = [300, 3000];

	function fieldNumber(value, fallback) {
		var n = parseFloat(value);
		return isNaN(n) ? fallback : n;
	}

	function servoSettings(attrs) {
		var lo = Math.max(0, Math.min(180, fieldNumber(attrs.servoAngleMin, 0)));
		var hi = Math.max(0, Math.min(180, fieldNumber(attrs.servoAngleMax, 180)));
		if(lo > hi) { var t = lo; lo = hi; hi = t; }
		var pulseMin = Math.round(fieldNumber(attrs.servoPulseMin, PULSE_DEFAULT[0]));
		var pulseMax = Math.round(fieldNumber(attrs.servoPulseMax, PULSE_DEFAULT[1]));
		var pulseOk = pulseMin >= PULSE_BOUNDS[0] && pulseMax <= PULSE_BOUNDS[1] && pulseMin < pulseMax;
		var speed = fieldNumber(attrs.servoMaxSpeed, 0);
		return {
			angleMin: lo,
			angleMax: hi,
			pulse: pulseOk ? [pulseMin, pulseMax] : PULSE_DEFAULT.slice(),
			pulseOk: pulseOk,
			maxSpeed: speed > 0 ? speed : 0,   // degrees/s, 0 = no limit
		};
	}

	return WidgetView.extend({
		// Define the inlets
		ins: [
			// title is decorative, to: <widget model field being set by inlet>
			{title: 'in', to: 'in'},
		],
		outs: [
			// title is decorative, from: <widget model field>, to: <widget model field being listened to>
			{title: 'out', from: 'in', to: 'out'},
		],
        // Any custom DOM events should go here (Backbone style)
        widgetEvents: {
            'mousedown .serialPortPicker': 'requestSerialPorts',
        },
		// typeID us the unique ID for this widget. It must be a unique name as these are global.


		typeID: 'Servo',
		deviceMode: 'SERVO',
		categories: ['I/O'],
		description: 'Turn a servo motor to an angle, 0 to 180 degrees.',
		className: 'servo',
		pinMode: 4,
		template: _.template(Template),

		initialize: function(options) {
			// Where the servo is heading and where it's been sent so far -
			// they differ only while a max speed is catching it up. Set
			// before the model.set below, which runs the signal chain.
			this.motion = {target: undefined, position: undefined, lastFrame: undefined};
			this.lastPulseSent = undefined;

			// Call the superclass constructor
			WidgetView.prototype.initialize.call(this, options);

            // Call any custom DOM events here

			var keep = function(field, fallback) {
				var v = this.model.get(field);
				return v === undefined ? fallback : v;
			}.bind(this);

            this.model.set({
				servoAngleMin: keep('servoAngleMin', 0),
				servoAngleMax: keep('servoAngleMax', 180),
				servoMaxSpeed: keep('servoMaxSpeed', ''),
				servoPulseMin: keep('servoPulseMin', PULSE_DEFAULT[0]),
				servoPulseMax: keep('servoPulseMax', PULSE_DEFAULT[1]),
				servoPulseError: false,
				title: 'Servo',
				outputMapping: options.outputMapping,
                activeOut: false,
				port: this.model.get('port') || 3030,
			});

            // If you want to register your own signal processing function, push them to signalChainFunctions
			this.signalChainFunctions.push(this.limitRange);
			this.signalChainFunctions.push(this.limitSpeed);

			// Moves the servo on toward its target, at the max speed.
			this.motionFrameFunc = this.motionFrame.bind(this);
			window.app.timingController.registerFrameCallback(this.motionFrameFunc, this);

			// Likewise, if you need to register an instance-based processor
			//this.smoother = new SignalChainClasses.Smoother({tolerance: 50});
			//this.signalChainFunctions.push(this.smoother.getChainFunction());

			// If you would like to register any function to be called at frame rate (60fps)
			//window.app.timingController.registerFrameCallback(this.processSignalChain, this);

			// This is here because this widget effectively does not output (only outputs to hardware and then, only on server)
			// So we go ahead and process so the output can be shown in the widget
			//if(!app.server) {
				this.model.on('change', this.processSignalChain, this);
			//}
			//window.setTimeout(function() {
				//this.deviceType = "ArduinoUno";
			//}.bind(this), 3000);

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
			window.app.timingController.removeFrameCallback(this.motionFrameFunc, this);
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

				if(changed.servoPulseMin !== undefined || changed.servoPulseMax !== undefined) {
					var pulseOk = servoSettings(this.model.attributes).pulseOk;
					if(pulseOk === this.model.get('servoPulseError')) { this.model.set('servoPulseError', !pulseOk); }
					// A new range for a servo that's already running -
					// sendPulseRange only sends it if it really changed.
					if(this.model.get('activeOut') == true) { this.sendPulseRange(); }
				}

				var inactiveModels = this.inactiveModelsExist();

				// A newly-added Servo widget is auto-mapped to a placeholder
				// output pin (destinationField "") until the real pin is
				// chosen - inactiveModels alone used to be the only trigger
				// for replacing that placeholder with the real one, but it
				// checks the SHARED hardware-model instance's active flag,
				// not anything specific to this widget's own mapping. If
				// another widget (e.g. AnalogIn) already connected to the
				// same device first, that shared instance is already
				// active by the time this widget's own source is set up,
				// so inactiveModels is false from the start and stays that
				// way forever - the placeholder mapping never gets fixed
				// up to the real pin no matter what's typed/checked
				// afterward, and setHardwarePin("") on the server silently
				// no-ops (no matching output field, so no error either) -
				// looking exactly like the servo just doesn't work, with
				// nothing to point at why. Re-map whenever this widget's
				// own current mapping doesn't match what it's actually
				// supposed to be, regardless of the shared model's state.
				// Finds the HARDWARE entry specifically (destinationField a
				// pin name, never the literal string 'in') rather than
				// assuming this.sources[0] - this.sources can ALSO hold a
				// widget-to-widget cable mapping (destinationField 'in'), and
				// which one lands at index 0 depends on creation order (e.g.
				// wiring a cable to this Servo BEFORE connecting it to
				// hardware puts the cable at index 0). See unMapHardwareInlet's
				// own comment below for the fuller story - found 2026-09-25
				// fixing that same ordering assumption there.
				var hardwareSource = _.find(this.sources, function(s) { return s.map.destinationField !== 'in'; });
				var mappingStale = hardwareSource !== undefined
					&& hardwareSource.map.destinationField !== this.model.get('outputMapping');

				// If we haven't made the hardware model yet, then we should bind everything together.
				// changed.activeOut === true also directly captures "the user just
				// turned this on" - same fix as AnalogOut.js/DigitalOut.js, for the
				// case where neither inactiveModels nor mappingStale catches a
				// re-toggle after e.g. fixing a bad IP on an already-fully-mapped Servo.
				if( (inactiveModels || mappingStale || changed.activeOut === true) && this.model.get("activeOut") == true ) {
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
		/**
		 * Called when widget is rendered
		 * Most of your custom binding and functionality will happen here
		 *
		 * @return {void}
		 */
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

            var self = this;

			this.$('.dial').knob({
				'fgColor':'#000000',
				'bgColor':'#ffffff',
				'inputColor' : '#000000',
				'angleOffset':-90,
				'angleArc':180,
				'width':80,
				'height':62,
				'font':"'Helvetica Neue', sans-serif",
				'displayInput':false,
				'min': 0,
				'max': 180,
				'change' : function (v) { self.model.set('in', parseInt(v)); }
			});


			rivets.binders.knob = function(el, value) {
				// Text (a CloudIn/CloudOut message) leaves every dial alone: this
				// binder is one global that the last widget rendered redefines.
				if(typeof value === 'string' && value.trim() !== '' && isNaN(value)) { return; }
				el.value = value;
				$(el).val(value);
				$(el).trigger('change');
			};

      this.init = false;

        },

        //onModelChange: function(model) {
            //var deviceMode = this.deviceMode;
            //var port = this.model.get('outputMapping');
            //var deviceType = this.deviceType;
            
            //if (!this.init && !app.serverMode && deviceMode !== undefined && port != '' && deviceType !== undefined) {
              ////console.log('servo trigger hardwareSwitch');
              ////console.log(deviceMode, port, deviceType, app.serverMode);
              //window.app.vent.trigger('Widget:hardwareSwitch', {
                //deviceType: deviceType,
                //port: port,
                //mode: deviceMode,
                //hasInput: true
              //});
             //this.init = true;
            //}
		//},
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
			// Only removes the HARDWARE mapping - see AnalogOut.js's
			// identical method for the full explanation. Same copy-
			// pasted bug, fixed identically. Root-caused 2026-09-25.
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
		//enableDevice: function enableHardware() {
			//var modelType = this.getDeviceModelType() + ":" + this.getDeviceServerName() + ":" + this.getDeviceServerPort();

			//window.app.vent.trigger('sendDeviceModelUpdate', {modelType: modelType, model: this.model.attributes, modeRequested: 4});
		//},
		enableDevice: function enableHardware() {
			var modelType = this.getDeviceModelType() + ":" + this.getDeviceServerName() + ":" + this.getDeviceServerPort();

			var outputModel = {};
			outputModel[this.model.get('outputMapping')] = this.model.get("out");
			//window.app.vent.trigger('sendDeviceModelUpdate', {modelType: modelType, model: this.model.attributes, modeRequested: 4});
			var hasInput = (this.deviceMode == 'in');

			var pwmRange = servoSettings(this.model.attributes).pulse;
			this.lastPulseSent = pwmRange.join('-') + '@' + this.model.get('outputMapping');
			window.app.vent.trigger('Widget:hardwareSwitch', {
				deviceType: this.getDeviceModelType() + ":" + this.getDeviceServerName() + ":" + this.getDeviceServerPort(),
				port: this.model.get("outputMapping"),
				mode: this.deviceMode,
				hasInput: hasInput,
				// The pulse widths (us) for 0 and 180 degrees - see
				// StandardFirmataModel.js's SERVO case.
				pwmRange: pwmRange,
			});

			window.app.vent.trigger('sendDeviceModelUpdate', {modelType: modelType, model: outputModel, modeRequested: 4});
		},

		// The pulse range again, for a servo already running - only if
		// it changed (onModelChange can see the same change more than
		// once, see CLAUDE.md).
		sendPulseRange: function() {
			var pwmRange = servoSettings(this.model.attributes).pulse;
			var key = pwmRange.join('-') + '@' + this.model.get('outputMapping');
			if(key === this.lastPulseSent) { return; }
			this.lastPulseSent = key;
			window.app.vent.trigger('Widget:hardwareSwitch', {
				deviceType: this.getDeviceModelType() + ":" + this.getDeviceServerName() + ":" + this.getDeviceServerPort(),
				port: this.model.get("outputMapping"),
				mode: this.deviceMode,
				hasInput: false,
				pwmRange: pwmRange,
			});
		},


		// Any custom function can be attached to the widget like this "limitRange" function
		// and can be accessed via this.limitRange();
        // 0-180, then the "more" panel's angle limits.
        limitRange: function(input, attrs) {
            var settings = servoSettings(attrs || this.model.attributes);
            var output = Number(input);
            output = Math.max(output, settings.angleMin);
            output = Math.min(output, settings.angleMax);
            return output;
        },

        // With a max speed: out is where the servo has got to, which
        // motionFrame moves toward the target each frame. Without one
        // (or before there's any position yet): straight to the target.
        limitSpeed: function(input, attrs) {
            if(isNaN(input)) { return input; }
            var m = this.motion;
            m.target = input;
            if(!servoSettings(attrs || this.model.attributes).maxSpeed || m.position === undefined || isNaN(m.position)) {
                m.position = input;
            }
            return m.position;
        },

        motionFrame: function() {
            var now = Date.now();
            var m = this.motion;
            var dt = m.lastFrame === undefined ? 0 : Math.min(250, now - m.lastFrame) / 1000;
            m.lastFrame = now;
            if(m.target === undefined || m.position === undefined || m.position === m.target) { return; }
            var speed = servoSettings(this.model.attributes).maxSpeed;
            if(!speed) { m.position = m.target; }
            else {
                var step = speed * dt;
                m.position = m.target > m.position ? Math.min(m.target, m.position + step) : Math.max(m.target, m.position - step);
            }
            this.processSignalChain();
        },

	});
});
