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

	return WidgetView.extend({
		widgetEvents: {
			'click .invert': 'toggleInvert',
			'click .smoothing': 'toggleSmoothing',
            'click .easing': 'toggleEasing',
            'change .smoothingAmount': 'smoothingAmtChange',
		},
		ins: [
			{title: 'in', to: 'in'},
		],
		outs: [
			// title is decorative, from: <widget model field>, to: <widget model field being listened to>
			{title: 'out', from: 'in', to: 'out'},
		],
		typeID: 'Process',
		className: 'process',
        categories: ['logic'],
        description: 'Change a value on its way: smooth it, ease it, reverse it, change its range or do math.',
		template: _.template(Template),
		initialize: function(options) {
			// Call the superclass constructor
			WidgetView.prototype.initialize.call(this, options);

			this.model.set({
				title: 'Process',
				easing: false,
				easingAmount: 30,
				smoothingAmount: 250,
				mathOperator: 'none',
				mathOperand: 0,
				numberFromText: false,

			});

			this.easingLast = 0;

			// Applied first, ahead of scale/invert/easing/smoothing - "math
			// on the input" means transforming the raw incoming value
			// before everything else in the chain runs on the result.
			// "number from text" (#160) goes before everything: the rest
			// of the chain works on numbers.
			this.lastTextNumber = NaN;
			this.signalChainFunctions.push(this.numberFromText);
			this.signalChainFunctions.push(SignalChainFunctions.math);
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
		},

		onRender: function() {
			WidgetView.prototype.onRender.call(this);
			var self = this;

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
			window.app.timingController.removeFrameCallback(this.localProcessSignalChain, this);
            window.app.timingController.removeFrameCallback(this.localTimeKeeperFunc, this);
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

		// With "number from text" on (#160), the first number in a text
		// input ("temp: 21.5 C" -> 21.5, "-3 degrees" -> -3) goes on down
		// the chain. Text with no number in it holds the last one found
		// rather than sending NaN. A plain number passes straight through.
		numberFromText: function(input, model) {
			if(!model.numberFromText || typeof input !== 'string') { return input; }
			var match = input.match(/[-+]?(?:\d+(?:\.\d+)?|\.\d+)/);
			if(match) { this.lastTextNumber = parseFloat(match[0]); }
			return this.lastTextNumber;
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

	});
});


