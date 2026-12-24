define([
	'backbone',
	'rivets',
	'views/item/WidgetMulti',
	'utils/FormatTemplate',
	'text!./template.js',
],
function(Backbone, rivets, WidgetView, FormatTemplate, Template){
	'use strict';

	return WidgetView.extend({
		typeID: 'Concat',
		className: 'concat',
		categories: ['logic'],
		description: 'Join pieces of text or numbers into one line or sentence.',
		template: _.template(Template),
		sources: [],

		ins: [
			// Numbered to match the format field's <1> to <4>.
			{title: 'in 1', to: 'in1'},
			{title: 'in 2', to: 'in2'},
			{title: 'in 3', to: 'in3'},
			{title: 'in 4', to: 'in4'},
		],
		outs: [
			{title: 'out', from: 'out1', to: 'out1'},
		],

		widgetEvents: {
			// rivets 0.6.10's value binder only publishes on 'change'
			// (blur) - push separator edits to the model live instead.
			'input .separator': 'onSeparatorInput',
			'input .concatFormat': 'onFormatInput',
			'input .concatDecimals': 'onDecimalsInput',
		},

		onSeparatorInput: function(e) {
			this.model.set('separator', e.currentTarget.value);
		},
		onFormatInput: function(e) {
			this.model.set('format', e.currentTarget.value);
		},
		onDecimalsInput: function(e) {
			this.model.set('decimals', e.currentTarget.value);
		},

		initialize: function(options) {
			WidgetView.prototype.initialize.call(this, options);

			this.model.set({
				title: 'Concat',
				in1: '',
				in2: '',
				in3: '',
				in4: '',
				// Text between each value. Default comma + space; clear it
				// for no separator at all.
				separator: ', ',
				// Optional: replaces the join - text with <1> to <4> where
				// the inputs go (utils/FormatTemplate, as in Display).
				format: '',
				// Decimal places for numbers in the join, 0-4; empty
				// shows them as they arrive (512.5 stays 512.5), as
				// before. A format sets its own (<1.2>).
				decimals: '',
				out1: '',
			});
			// The model.set above fires onModelChange synchronously, which
			// runs rebuild() - no explicit first call needed.
		},

		onModelChange: function(model) {
			var c = model.changedAttributes();
			if(!c) { return; }
			// Recompute the output on ANY model change - an input arriving
			// on a-d, the separator being edited, etc. The one thing that
			// must NOT re-trigger is our own write to out1 (that would be a
			// pointless second pass), so skip when out1 is all that moved.
			if(_.keys(c).length === 1 && c.out1 !== undefined) { return; }
			this.rebuild();
		},

		// Connecting a cable only binds syncWithSource to the source's
		// *future* changes - the value already sitting on the source is
		// never pushed. Pull it now so a freshly wired input shows up in
		// the output immediately instead of only after it next changes.
		addInputMap: function(map) {
			WidgetView.prototype.addInputMap.call(this, map);
			if(map && map.model) {
				this.syncWithSource(map.model);
			}
			this.rebuild();
		},

		// Disconnecting a cable doesn't clear the model field it was
		// feeding (the last value just sits there) and doesn't fire a
		// model 'change', so hook both removal paths and recompute. The
		// base unMapInlet handles the click-the-x case; removeMapping
		// (bound to the 'Widget:removeMapping' vent) covers a source
		// widget being deleted.
		unMapInlet: function(e, ui, draggable) {
			WidgetView.prototype.unMapInlet.call(this, e, ui, draggable);
			this.rebuild();
		},

		removeMapping: function(source, modelWID) {
			WidgetView.prototype.removeMapping.call(this, source, modelWID);
			this.rebuild();
		},

		// Join the four inputs with the separator, or fill them into the
		// format when there is one. Only inlets that currently have a
		// live cable contribute - so a disconnected input drops out of
		// the result even though its last value is still in the model
		// (in a format, its placeholder becomes empty). In the join,
		// numbers get the decimals setting, or are stringified as-is
		// when it's empty (512.5 -> "512.5", 0 -> "0"). In the join, empty strings are
		// skipped, so wiring only 1 and 3 gives "1, 3". The standalone
		// interpreter's _eval_concat mirrors this.
		rebuild: function() {
			var self = this;
			var connected = {};
			_.each(this.sources || [], function(s) {
				if(s && s.map) { connected[s.map.destinationField] = true; }
			});
			// decimals is the join's setting, like the separator: a
			// format gives decimals per placeholder (<1.2>), and <1>
			// shows the number as it arrives.
			var format = this.model.get('format');
			var useFormat = typeof format === 'string' && format !== '';
			var decimals = useFormat ? null : this.model.get('decimals');
			var text = function(n) {
				var v = connected['in' + n] ? self.model.get('in' + n) : '';
				return {value: v, text: FormatTemplate.fixed(v, decimals, null)};
			};

			if(useFormat) {
				this.model.set('out1', FormatTemplate.fill(format, 4, text));
				return;
			}

			var sep = this.model.get('separator');
			if(sep == null) { sep = ''; }
			var parts = [];
			for(var i = 1; i <= 4; i++) {
				var t = text(i).text;
				if(t !== '') { parts.push(t); }
			}
			this.model.set('out1', parts.join(sep));
		},

	});
});
