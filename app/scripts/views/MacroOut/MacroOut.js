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
		description: 'Add an outlet to a macro. Use it inside the macro.',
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
				// The macro's next (its title bar's right port). One per
				// macro, as MacroIn's isTrigger.
				isNext: false,
			});
		},

		onModelChange: function(model) {
			var c = model.changedAttributes();
			if(c && c.isNext === true) {
				var p = window.app.Patcher && window.app.Patcher.Controller,
					me = this;
				_.each(p ? p.macroMembers(this.model.get('macro')) : [], function(v) {
					if(v !== me && v.typeID === 'MacroOut' && v.model.get('isNext')) { v.model.set('isNext', false); }
				});
			}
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
