// Macro (plans/macro-widget.md, 2026-12-17): a group of widgets shown
// as one box. The widgets inside stay ordinary widgets in the patch,
// each with a `macro` attribute holding this macro's wid; the canvas
// shows one level at a time (Patcher.applyLevel), and double-clicking
// this box goes inside.
//
// Its ports come from the MacroIn / MacroOut widgets inside (Patcher.
// refreshMacroPorts): one inlet per MacroIn, top to bottom in their
// order on the canvas, labeled with their titles. A value arriving at
// inlet K is handed to the MacroIn whose `macroPort` is K; a MacroOut sets
// this macro's outK itself. Ordinary cables everywhere else, so save,
// undo, copy / paste and board pins need nothing new.
define([
	'backbone',
	'rivets',
	'views/item/WidgetMulti',
	'text!./template.js',
],
function(Backbone, rivets, WidgetView, Template){
	'use strict';

	return WidgetView.extend({
		typeID: 'Macro',
		className: 'macro',
		categories: ['logic'],
		template: _.template(Template),
		sources: [],

		// Filled in from the MacroIn / MacroOut widgets inside.
		ins: [],
		outs: [],

		widgetEvents: {
			'dblclick .widgetBody': 'open',
		},

		initialize: function(options) {
			WidgetView.prototype.initialize.call(this, options);
			this.model.set({
				title: 'Macro',
				memberCount: 0,
			});
		},

		onModelChange: function(model) {
			var c = model.changedAttributes();
			if(!c) { return; }
			var patcher = window.app.Patcher && window.app.Patcher.Controller;
			if(!patcher || !patcher.macroMembers) { return; }
			// A value at inlet K goes out of the MacroIn(s) with port K.
			// Handed on only when it differs from what's there, so the
			// repeat 'change' of a nested set (CLAUDE.md) does nothing.
			_.each(c, function(value, key) {
				var m = /^in(\d+)$/.exec(key);
				if(!m) { return; }
				_.each(patcher.macroMembers(this.model.get('wid')), function(view) {
					if(view.typeID === 'MacroIn' && String(view.model.get('macroPort')) === m[1] && view.model.get('in') !== value) {
						view.model.set('in', value);
					}
				});
			}, this);
		},

		open: function(e) {
			if(e) { e.stopPropagation(); e.preventDefault(); }
			var patcher = window.app.Patcher && window.app.Patcher.Controller;
			patcher && patcher.enterMacro(this.model.get('wid'));
		},

		/**
		 * portOffsetY - where a cable meets a port, from the port's
		 * element. A macro's ports change as MacroIns / MacroOuts are
		 * added, moved and removed, so it's always worked out (not only
		 * for header ports, as in WidgetMulti). Null while the macro is
		 * hidden (on another level): the saved position stands until
		 * syncPortCables runs on the level it's on.
		 */
		portOffsetY: function(field, kind) {
			if(!this.el.offsetParent) { return null; }
			var el = this.$('.' + kind + 's .' + kind + '[data-field="' + field + '"]').first();
			return el.length ? this.unzoomed(el.position()).top + 12 : null;
		},

		/**
		 * syncPortCables - redraw the cables to and from this macro's
		 * ports where the ports are now.
		 */
		syncPortCables: function() {
			var self = this,
				patcher = window.app.Patcher && window.app.Patcher.Controller,
				left = parseFloat(this.model.get('offsetLeft')) || 0,
				top = parseFloat(this.model.get('offsetTop')) || 0;
			if(!this.el.offsetParent) { return; }
			_.each(this.cables, function(c) {
				var y = c.map && self.portOffsetY(c.map.destinationField, 'inlet');
				if(y === null || !c.offsets || !c.cable) { return; }
				c.offsets.destination.y = y;
				c.cable.updateCoordinates({to: {x: left + c.offsets.destination.x, y: top + y}});
			});
			_.each(patcher ? patcher.widgets : [], function(view) {
				_.each(view.cables, function(c) {
					if(c.model !== self.model || !c.offsets || !c.cable || !c.map) { return; }
					var y = self.portOffsetY(c.map.sourceField, 'outlet');
					if(y === null) { return; }
					c.offsets.source.y = y;
					c.cable.updateCoordinates({from: {x: left + c.offsets.source.x, y: top + y}});
				});
			});
		},
	});
});
