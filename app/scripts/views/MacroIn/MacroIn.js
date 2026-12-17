// MacroIn (plans/macro-widget.md, 2026-12-17): one inlet of the macro
// it's inside. Whatever arrives at the macro's inlet comes out of this
// widget's outlet (Macro.onModelChange sets `in`). Its title is the
// inlet's label on the closed macro, and its place top to bottom sets
// the inlet's order. `macroPort` (1, 2...) is the macro field it stands for
// (in1, in2...), kept for life so cables survive reordering; Patcher.
// refreshMacroPorts gives it one.
//
// The dial lets you try what's inside without anything connected
// outside (CLAUDE.md: test without hardware).
define([
	'backbone',
	'rivets',
	'views/item/WidgetMulti',
	'text!./template.js',
	'jqueryknob',
],
function(Backbone, rivets, WidgetView, Template){
	'use strict';

	return WidgetView.extend({
		typeID: 'MacroIn',
		className: 'macroin',
		categories: ['logic'],
		template: _.template(Template),
		sources: [],

		ins: [],
		outs: [
			{title: 'out', from: 'in', to: 'out'},
		],

		initialize: function(options) {
			WidgetView.prototype.initialize.call(this, options);
			this.model.set({
				title: 'in',
				in: 0,
				out: 0,
			});
		},

		onRender: function() {
			var self = this;
			rivets.binders.knob = function(el, value) {
				if(typeof value === 'string' && value.trim() !== '' && isNaN(value)) { return; }
				el.value = value;
				$(el).val(value);
				$(el).trigger('change');
			};
			WidgetView.prototype.onRender.call(this);
			this.$('.dial').knob({
				'fgColor': '#000000',
				'bgColor': '#ffffff',
				'inputColor': '#000000',
				'angleOffset': -125,
				'angleArc': 250,
				'width': 80,
				'height': 62,
				'font': "'Helvetica Neue', sans-serif",
				'displayInput': false,
				'min': 0,
				'max': 1023,
				'change': function(v) { self.model.set('in', parseInt(v, 10)); },
			});
		},
	});
});
