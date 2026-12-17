// MacroOut (plans/macro-widget.md, 2026-12-17): one outlet of the macro
// it's inside. What arrives at its inlet comes out of the macro's
// outlet `out<macroPort>`. Title and place work as MacroIn's.
define([
	'backbone',
	'rivets',
	'views/item/WidgetMulti',
	'text!./template.js',
],
function(Backbone, rivets, WidgetView, Template){
	'use strict';

	return WidgetView.extend({
		typeID: 'MacroOut',
		className: 'macroout',
		categories: ['logic'],
		template: _.template(Template),
		sources: [],

		ins: [
			{title: 'in', to: 'in'},
		],
		outs: [],

		initialize: function(options) {
			WidgetView.prototype.initialize.call(this, options);
			this.model.set({
				title: 'out',
				in: 0,
			});
		},

		onModelChange: function(model) {
			var c = model.changedAttributes();
			if(!c || c.in === undefined) { return; }
			var patcher = window.app.Patcher && window.app.Patcher.Controller,
				macro = patcher && patcher.findWidget && patcher.findWidget(this.model.get('macro')),
				port = this.model.get('macroPort');
			if(!macro || !port) { return; }
			var field = 'out' + port;
			if(macro.model.get(field) !== c.in) {
				macro.model.set(field, c.in);
			}
		},
	});
});
