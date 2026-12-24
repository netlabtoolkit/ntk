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
		description: 'Add an inlet to a macro. Use it inside the macro.',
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
				// The macro's trigger (its title bar's left port), not
				// an inlet in its body. One per macro: ticking it here
				// unticks any other (onModelChange).
				isTrigger: false,
			});
		},

		onModelChange: function(model) {
			var c = model.changedAttributes();
			if(c && c.isTrigger === true) {
				var patcher = window.app.Patcher && window.app.Patcher.Controller,
					self = this;
				_.each(patcher ? patcher.macroMembers(this.model.get('macro')) : [], function(v) {
					if(v !== self && v.typeID === 'MacroIn' && v.model.get('isTrigger')) { v.model.set('isTrigger', false); }
				});
			}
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
