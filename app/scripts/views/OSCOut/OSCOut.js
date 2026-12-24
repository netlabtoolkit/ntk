define([
	'backbone',
    'rivets',
	'views/item/WidgetMulti',
	'text!./template.js',
    'jqueryknob',

	'utils/SignalChainFunctions',
],
function(Backbone, rivets, WidgetView, Template, jqueryknob, SignalChainFunctions){
	'use strict';

	return WidgetView.extend({
		typeID: 'OSCOut',
		deviceMode: 'out',
		categories: ['network'],
		description: 'Send values to other software or devices on your network, using OSC.',
		className: 'oscOut',
		template: _.template(Template),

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
				title: "OSCOut",
                server: "127.0.0.1",
                port: 9000,
				messageName: options.outputMapping,
				outputMapping: options.outputMapping,
                activeOut: false,
                valueType: 'float',
			});

            //this.signalChainFunctions.push(this.limitRange);
            this.signalChainFunctions.push(SignalChainFunctions.roundToInt);

			// This is here because this widget effectively does not output (only outputs to hardware and then, only on server)
			// So we go ahead and process so the output can be shown in the widget
			this.model.on('change', this.processSignalChain, this);
			this.model.on('change', function(model) {
				var changed = model.changedAttributes();

				if(changed.server !== undefined
				   || changed.port !== undefined
				   || changed.messageName !== undefined
				   || changed.valueType !== undefined) {

					   for(var i=this.sources.length-1; i>=0; i--) {
						   // ":int" on the end tells the server (nlHardware/OSC.js) to
						   // send an OSC integer; without it, an OSC float. node-osc
						   // used to choose by itself, so with "float" ticked a whole
						   // number such as 700 still went out as an integer
						   // (2026-12-01). Float, the default, keeps the old key, so
						   // saved patches' mappings are unchanged.
						   var destination = model.get('messageName') + ":" + model.get( 'server' ) + ":" + model.get( 'port' ) +
							   (model.get('valueType') === 'int' ? ':int' : '');
						   this.sources[i].destinationField = destination;
						   model.set('outputMapping', destination);
					   }
			   }
			}, this);
		},

		getDeviceModelType: function() {return this.model.get('deviceType') === undefined ? 'OSC' : this.model.get('deviceType')},
		getDeviceServerName: function() {return ((this.model.get('server') == undefined) || (this.model.get('server') === true) ) ? '127.0.0.1' : this.model.get('server')},
		getDeviceServerPort: function() {return this.model.get('port') == undefined ? 9000 : this.model.get('port')},
		// this.model's "server"/"port" are the OUTBOUND message target (e.g. SuperCollider),
		// not something to open a receiving socket on. The hardware-model instance this widget
		// routes through (for sendDeviceModelUpdate/hardwareSwitch bookkeeping only - the actual
		// send target is parsed out of the outputMapping field string, independent of this key)
		// must instead match OSCIn's default receiving key, so OSCOut/OSCIn widgets share one
		// server-side instance instead of each opening their own UDP socket.
		getReceivingDeviceKey: function() {return this.getDeviceModelType() + ':' + this.RECEIVING_SERVER},
		RECEIVING_SERVER: '127.0.0.1:9000',
		// The shared instance behind getReceivingDeviceKey(), created if it doesn't exist yet.
		// It can legitimately not exist when enableDevice() runs: loading a patch applies each
		// widget's saved attributes (which fires enableDevice() for an OSCOut saved with its
		// output on) BEFORE the patch's mappings are restored, and a patch saved when the
		// default receiving port was still 57190 restores its mapping under that old key, never
		// this one. Reading hardwareModelInstances[key].model directly threw in both cases
		// (2026-10-03: "Cannot read properties of undefined (reading 'model')" on load).
		getReceivingHardwareModel: function() {
			return window.app.Patcher.Controller.getHardwareModelInstance(this.getDeviceModelType(), this.RECEIVING_SERVER);
		},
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
		enableDevice: function enableHardware() {
			var modelType = this.getReceivingDeviceKey();

			var outputModel = {};
			outputModel[this.model.get('outputMapping')] = this.model.get("out");
			window.app.vent.trigger('sendDeviceModelUpdate', {modelType: modelType, model: outputModel, modeRequested: 3});
			//window.app.vent.trigger('sendDeviceModelUpdate', {modelType: modelType, model: this.model.attributes, modeRequested: 3});
			var hasInput = (this.deviceMode == 'in');

			window.app.vent.trigger('Widget:hardwareSwitch', {
				deviceType: this.getReceivingDeviceKey(),
				port: this.model.get("outputMapping"),
				mode: this.deviceMode,
				hasInput: hasInput
			});


			var messageAddress = this.model.get('outputMapping');
			var receivingModel = this.getReceivingHardwareModel();
			receivingModel.attributes.outputs[messageAddress] = this.model.get('in');
			receivingModel.attributes[messageAddress] = this.model.get('in');
		},
		unMapHardwareInlet: function unMapHardwareInlet() {

			this.sourceToRemove = this.sources[0];
			this.sources.length = 0;
			this.sources = [];

			if(this.sourceToRemove) {
				window.app.vent.trigger('Widget:removeMapping', this.sourceToRemove, this.model.get('wid') );
			}
		},
		onModelChange: function(model) {
			for(var i=this.sources.length-1; i>=0; i--) {
				this.syncWithSource(this.sources[i].model);
			}

			var changed = model.changedAttributes();

			if(changed) {

				var inactiveModels = this.inactiveModelsExist();

				if(changed.server) {
					this.model.set({server: changed.server, activeOut: false});
				}
				if(changed.port) {
					this.model.set({port: changed.port, activeOut: false});
				}


				// If we haven't made the hardware model yet, then we should bind everything together
				if( inactiveModels && this.model.get("activeOut") == true ) {
					var sourceField = this.sources[0] !== undefined ? this.sources[0].map.sourceField : this.model.get('inputMapping'),
						modelType = this.getDeviceModelType();

					this.unMapHardwareInlet();

					var server = this.getDeviceServerName();
					var port = this.getDeviceServerPort();

					// We do NOT pass a "model" attribute indicating hardware widget
					app.Patcher.Controller.mapToModel({
						view: this,
						modelType: modelType,
						IOMapping: {sourceField: "out", destinationField: this.model.get('outputMapping')},
						server: server + ":" + port,
					}, true);

					this.enableDevice();

					//if(changed['messageName'] !== undefined || changed.server !== undefined || changed.port !== undefined) {
						// add the message to the outputs of the OSC hardware device
					//}
				}

				if(app.Patcher.Controller.hardwareModelInstances[this.getReceivingDeviceKey()] !== undefined) {
					if((changed['messageName'] !== undefined) || (changed.server !== undefined) || (changed.port !== undefined) ) {
						// add the message to the outputs of the OSC hardware device
						var messageAddress = this.model.get('outputMapping');

						app.Patcher.Controller.hardwareModelInstances[this.getReceivingDeviceKey()].model.attributes.outputs[messageAddress] = this.model.get('in');
						app.Patcher.Controller.hardwareModelInstances[this.getReceivingDeviceKey()].model.attributes[messageAddress] = this.model.get('in');
					}
				}

				// A new widget is created with its full default mapping
				// ("/ntk/out/N:127.0.0.1:9000", see Patcher.js) as its
				// message name - the field itself should show just the
				// OSC address part.
				var defaultMapping = /^(\/ntk\/out\/\d+):127\.0\.0\.1:9000$/.exec(changed.messageName);
				if(defaultMapping) {
					this.model.set('messageName', defaultMapping[1]);
				}
			}
		},
        onRender: function() {
			// always call the superclass
			WidgetView.prototype.onRender.call(this);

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
				'change' : function (v) { this.model.set('in', parseFloat(v)); }.bind(this)
			});

			rivets.binders.knob = function(el, value) {
				// Text (a CloudIn/CloudOut message) leaves every dial alone: this
				// binder is one global that the last widget rendered redefines.
				if(typeof value === 'string' && value.trim() !== '' && isNaN(value)) { return; }
				el.value = value;
				$(el).val(value);
				$(el).trigger('change');
			};

			// SGC: OK, small hack for async issues
			window.setTimeout(function() {
			   window.app.vent.trigger('Widget:hardwareSwitch', {deviceType: 'OSC', mode: 'out', port: this.model.get('outputMapping'), hasInput: false });
			}.bind(this), 200);
        },

	});
});
