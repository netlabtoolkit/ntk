define([
	'backbone',
	'rivets',
	'utils/SignalChainFunctions',
	'utils/SignalChainClasses',
	'views/item/WidgetMulti',
	'views/WidgetSettings',
	'text!./template.js',
	'jqueryknob',
],
function(Backbone, rivets, SignalChainFunctions, SignalChainClasses, WidgetView, WidgetSettingsView, Template, jqueryknob){
	'use strict';

	// done stays at 1023 this long - long enough to see, like Audio's.
	var DONE_MS = 200;

	return WidgetView.extend({
		widgetEvents: {
			'click .invert': 'toggleInvert',
			'click .smoothing': 'toggleSmoothing',
            'click .easing': 'toggleEasing',
            'change .smoothingAmount': 'smoothingAmtChange',
            'mousedown .serialPortPicker': 'requestSerialPorts',
            'change .settings input': 'switchToInputMode',
		},
		ins: [
			//{
				//title: 'in',
				//to: 'outblah',
			//}
		],
		outs: [
			// title is decorative, from: <widget model field>, to: <widget model field being listened to>
			{title: 'out', from: 'in', to: 'out'},
			// A header port (plans/control-flow.md): pulses 1023 for
			// DONE_MS each time the input turns on - out rising past the
			// middle of its range - so a button press can start a
			// Scene/Audio/SpeechOut... with one pulse rather than a hold.
			// With inv on, that's when it turns off. noChain: set by
			// pulseDone, not by scale/invert/smoothing.
			{title: 'next', from: 'done', to: 'done', header: true, noChain: true},
		],
		typeID: 'DigitalIn',
		deviceMode: 'INPUT',
		className: 'digitalIn',
		pinMode: 3,
		categories: ['I/O'],
		description: 'Read a button, switch or other on/off sensor on a board.',
		template: _.template(Template),
		initialize: function(options) {
			// Call the superclass constructor
			WidgetView.prototype.initialize.call(this, options);

			// Read by onModelChange, which the set below already fires.
			// Whether out was last on; checkDone doesn't count changes
			// while a patch is loading, so one saved with the input on
			// doesn't pulse.
			this.lastOutOn = false;
			this.doneTimer = null;

			this.model.set({
				title: 'DigitalIn',
				done: 0,
				easing: false,
				easingAmount: 30,
				smoothingAmount: 250,
				active: false,
				port: this.model.get('port') || 3030,
				// On (the default, 2026-10-31): the pin's pull-up resistor,
				// for a button wired to GND - read inverted, so pressed is
				// still high. Off: its pull-down, for a button wired to
				// 3.3V. A patch saved before the option existed gets the
				// default too.
				pullup: this.model.get('pullup') !== false,
			});

			this.easingLast = 0;

			this.signalChainFunctions.push(SignalChainFunctions.scale);
			this.signalChainFunctions.push(SignalChainFunctions.invert);
            this.signalChainFunctions.push(this.easing);

			// Create a Smoother instance that averages values over time
			// then push its processing function onto the stack
			this.smoother = new SignalChainClasses.Smoother({tolerance: this.model.get('smoothingAmount')});
			this.signalChainFunctions.push(this.smoother.getChainFunction());
			// The smoother object is separate from the model's
			// 'smoothing'/'smoothingAmount' fields, and used to be
			// updated only by this widget's own click/typing handlers.
			// A loaded or pulled patch sets the fields directly, so the
			// "smo" button showed as on while the smoother itself stayed
			// off at the default amount (found 2026-10-05: "I did a pull.
			// Smoothing seems to not be working").
			this.model.on('change:smoothing change:smoothingAmount', this.syncSmootherWithModel, this);

			// Register the signal chain to be updated at frame rate
			this.localProcessSignalChain = function() {
				this.processSignalChain();
			}.bind(this);

			// Register the signal chain to be updated at frame rate
			window.app.timingController.registerFrameCallback(this.localProcessSignalChain, this);

            // If you would like to register any function to be called at frame rate (60fps)
			this.localTimeKeeperFunc = function(frameCount) {
				this.timeKeeper(frameCount);
			}.bind(this);

			window.app.timingController.registerFrameCallback(this.localTimeKeeperFunc, this);

			// Unlike an analog pin (which addDefaultPins() on the server
			// already configures unconditionally for every analog-capable
			// pin the device reports, so it's already readable the moment
			// you point a widget at it), a digital pin only becomes
			// readable once the server explicitly calls
			// setIOMode(pin, 'INPUT') to swap it for a five.Button - that
			// round-trip has to be triggered here. Delayed so this.sources
			// is populated (mapToModel runs after initialize()) and a
			// loaded patch's saved checkbox has been applied: like every
			// pin-mode request, it only goes out while the checkbox is on
			// (see switchToInputMode).
			window.setTimeout(function() {
				this.switchToInputMode();
			}.bind(this), 3000);

			this.onSerialPortList = function(ports) {
				this.updateSerialPortOptions(ports);
			}.bind(this);
			window.app.vent.on('serialPortList', this.onSerialPortList);

			if(this.getDeviceModelType() === 'ArduinoUno') {
				this.requestSerialPorts();
			}
		},
		/**
		 * switchToInputMode - tell the server to configure the currently
		 * mapped pin as a digital INPUT (see the comment in initialize()).
		 * Re-run whenever the mapped pin changes (the 'change .settings
		 * input' widgetEvent), not just once at creation, since editing
		 * that field only updates this.sources[0].map.sourceField - it
		 * isn't a Backbone model attribute, so WidgetMulti's generic
		 * checkOutputMappingUpdate (which only reacts to inputMapping/
		 * outputMapping model changes) never sees it.
		 *
		 * @return {void}
		 */
		switchToInputMode: function() {
			if(this.sources[0] === undefined) { return; }
			// The request makes the server open a connection to the
			// device, so a DigitalIn with its checkbox off connected
			// anyway - 3s after it was added, or when its pin or pull-up
			// changed - and with the device off, NTK said it couldn't
			// reach it (2026-11-05). enableDevice sends it when the
			// checkbox is ticked, as AnalogOut's does.
			if(this.model.get('active') !== true) { return; }

			window.app.vent.trigger('Widget:hardwareSwitch', {
				// Must be the full "type:host:port" hardware key (matching
				// WidgetMulti.checkOutputMappingUpdate) - the server looks
				// this up directly in its hardwareModels map, and a bare
				// type string (e.g. "network") never matches, silently
				// dropping the mode switch.
				deviceType: this.sources[0].model.get('type') + ":" + this.getDeviceServerName() + ":" + this.getDeviceServerPort(),
				port: this.sources[0].map.sourceField,
				mode: 'INPUT',
				hasInput: true,
				pullup: this.model.get('pullup') !== false,
			});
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

		onModelChange: function(model) {
			var changed = model.changedAttributes();

			if(changed && changed.out !== undefined) {
				this.checkDone();
			}

			if(changed) {
				if(changed.server) {
					this.model.set({server: changed.server, active: false});
				}
				if(changed.port) {
					this.model.set({port: changed.port, active: false});
				}
				if(changed.pullup !== undefined) {
					this.switchToInputMode();
				}

				if(changed.deviceType) {
					this.model.set({deviceType: changed.deviceType, active: false});
					// Network vs. serial field visibility is handled declaratively
					// in the template (rv-class-networkmode on widget:deviceType),
					// so it's correct on every render - not just when deviceType
					// happens to fire as a Backbone "change" event, which used to
					// leave a freshly-rendered Network-mode widget showing the
					// serial picker instead of the ip/port fields (CSS's static
					// default) until the user touched deviceType again. Serial
					// port enumeration still needs an explicit request, though -
					// rivets can't trigger that.
					if(!app.server && changed.deviceType !== "network") {
						this.requestSerialPorts();
					}
				}

				// Check if there are any inactive models that we will need to activate
				var inactiveModels = this.inactiveModelsExist();

				if( inactiveModels && this.model.get("active") == true ) {
					var sourceField = this.sources[0] !== undefined ? this.sources[0].map.sourceField : this.model.get('inputMapping'),
						modelType = this.getDeviceModelType();

					//this.unMapHardwareInlet();

					var server = this.getDeviceServerName();
					var port = this.getDeviceServerPort();

					app.Patcher.Controller.mapToModel({
						view: this,
						modelType: modelType,
						IOMapping: {sourceField: sourceField, destinationField: 'in'},
						server: server + ":" + port,
					}, true);

					this.enableDevice();

				}

			}
		},
		/**
		 * checkDone - pulse done when out crosses the middle of the
		 * output range going up. Compared with the last state seen, not
		 * just "out is listed as changed": Backbone fires onModelChange
		 * again with the same changes after a nested set (CLAUDE.md).
		 *
		 * @return {void}
		 */
		checkDone: function() {
			if(app.server) { return; }
			var floor = parseFloat(this.model.get('outputFloor')),
				ceiling = parseFloat(this.model.get('outputCeiling'));
			if(isNaN(floor)) { floor = 0; }
			if(isNaN(ceiling)) { ceiling = 1023; }
			var out = parseFloat(this.model.get('out'));
			if(isNaN(out)) { return; }
			var mid = (floor + ceiling) / 2,
				on = ceiling >= floor ? out > mid : out < mid,
				wasOn = this.lastOutOn,
				controller = window.app.Patcher && window.app.Patcher.Controller;
			this.lastOutOn = on;
			if(controller && controller.loadingPatch) { return; }
			if(!wasOn && on) { this.pulseDone(); }
		},
		/**
		 * setFromModel - a patch saved mid-pulse stores done at 1023,
		 * with no timer left to bring it back down, so done always
		 * loads as 0.
		 *
		 * @param {object} model
		 * @return {WidgetView} this view
		 */
		setFromModel: function(model) {
			var result = WidgetView.prototype.setFromModel.call(this, model);
			this.model.set('done', 0);
			return result;
		},
		/**
		 * pulseDone - done goes to 1023 and back to 0 after DONE_MS.
		 *
		 * @return {void}
		 */
		pulseDone: function() {
			var self = this;
			clearTimeout(this.doneTimer);
			this.model.set('done', 1023);
			this.doneTimer = setTimeout(function() { self.model.set('done', 0); }, DONE_MS);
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

					//if(!source.model.get("active") ) {
					if(!source.model.active ) {
						inactiveModels = true;
					}
				}
			}

			return inactiveModels;
		},
		unMapHardwareInlet: function unMapHardwareInlet() {

			this.sourceToRemove = this.sources[0];
			this.sources.length = 0;
			this.sources = [];

			if(this.sourceToRemove) {
				window.app.vent.trigger('Widget:removeMapping', this.sourceToRemove, this.model.get('wid') );
			}
		},
		onRender: function() {
			// Must be registered before WidgetView.prototype.onRender below -
			// see CLAUDE.md's Rivets/Backbone gotcha.
			if(!app.server) {
				rivets.formatters.isNetworkDeviceType = function(deviceType) {
					return deviceType === 'network';
				};
			}

			WidgetView.prototype.onRender.call(this);
			var self = this;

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
				'max': 1023,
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



		},
		/**
		 * onRemove  - Called when the widget is removed. Used for cleanup.
		 *
		 * @return {void}
		 */
		onRemove: function() {
			clearTimeout(this.doneTimer);
			window.app.timingController.removeFrameCallback(this.localProcessSignalChain, this);
            window.app.timingController.removeFrameCallback(this.localTimeKeeperFunc, this);
			window.app.vent.off('serialPortList', this.onSerialPortList);
		},
		toggleInvert: function(e) {
			e.preventDefault();
			e.stopPropagation();
			this.model.set('invert', !this.model.get('invert'));
		},
		syncSmootherWithModel: function() {
			var on = !!this.model.get('smoothing');
			if(this.smoother.active !== on) {
				this.smoother.active = on;
				this.smoother.reset();
			}
			var amount = this.model.get('smoothingAmount');
			if(String(this.smoother.amount) !== String(amount)) {
				this.smoother.setBufferLength(amount);
			}
		},
		/**
		 * toggleSmoothing - toggle on/off signal smoothing
		 *
		 * @return
		 */
		toggleSmoothing: function(e) {
			e.preventDefault();
			e.stopPropagation();
			this.smoother.toggleActive();
			this.model.set('smoothing', this.smoother.active);
		},

        toggleEasing: function(e) {
			e.preventDefault();
			e.stopPropagation();
			this.model.set('easing', !this.model.get('easing'));
		},

		easing: function(input) {
			this.easingNew = input;
			if (this.model.get('easing')) {
				if (isNaN(this.easingLast)) {
					this.easingLast = this.easingNew;
				}
				return this.easingLast;
			} else {
				return input;
			}
		},

		easeOutExpo: function(t, b, c, d) {
			return c * (-Math.pow(2, -10 * t/d) + 1) + b;
		},

		timeKeeper: function(frameCount) {
			if (this.model.get('easing')) {
				this.easingLast = this.easeOutExpo (0.17,this.easingLast,(this.easingNew - this.easingLast), this.model.get('easingAmount'));
				if (Math.abs(this.easingLast - this.easingNew) < 0.4) this.easingLast = this.easingNew;
				if (isNaN(this.easingLast)) {
					this.easingLast = this.easingNew;
				}
			} else {
				this.easingLast = this.easingNew;
			}
		},

		smoothingAmtChange: function(e) {
			this.smoother.setBufferLength(this.model.get('smoothingAmount'));
		},

		enableDevice: function enableHardware() {
			console.log('ENABLE DEVICE');
			// TODO: Hack for now due to hardware usually being triggered from edit mode.
			// Temporarily dipping into edit mode for now. See SocketAdapter:registerOutboundClientEvents
			var switchBack = false;
			if(window.app.serverMode == true) {
				window.app.serverMode = false;
				switchBack = true;
			}

			var modelType = this.getDeviceModelType() + ":" + this.getDeviceServerName() + ":" + this.getDeviceServerPort();

			//var outputModel = {};
			//outputModel[this.model.get('outputMapping')] = this.model.get("out");
			//window.app.vent.trigger('sendDeviceModelUpdate', {modelType: modelType, model: outputModel });
			window.app.vent.trigger('sendDeviceModelUpdate', {modelType: modelType, model: this.model.attributes});
			this.switchToInputMode();

			(switchBack === true) && (window.app.serverMode = true);
		},
	});
});


