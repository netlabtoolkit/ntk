/**
 * Watch - shows the values passing through it, newest at the top, for
 * debugging a patch (Phil, 2026-12-13: "I'm constantly using a text
 * widget inline for debugging a patch, and it is awkward to have the
 * widget and the text box on the screen"). Put it inline: whatever
 * arrives at in goes straight out of out, unchanged.
 *
 * Text is shown in quotes, so "23" (text) and 23 (a number) look
 * different - a common cause of a patch not doing what you expect.
 * A value that doesn't change sends nothing along a cable - Decide giving
 * the same answer twice, say - so the trigger port adds an entry for the
 * current value whenever it rises (wire Decide's next into it).
 * Called Watch, not Monitor: Monitor is the toolbar's board-monitoring
 * mode.
 */
define([
	'backbone',
	'rivets',
	'views/item/WidgetMulti',
	'utils/FormatTemplate',
	'text!./template.js',
],
function(Backbone, rivets, WidgetView, FormatTemplate, Template){
	'use strict';

	var KEEP = 40;   // values remembered; the body shows as many as fit

	return WidgetView.extend({
		typeID: 'Watch',
		className: 'watch',
		categories: ['logic'],
		template: _.template(Template),
		sources: [],

		ins: [
			{title: 'trigger', to: 'inTrigger', header: true},
			{title: 'in', to: 'in'},
		],
		outs: [
			{title: 'out', from: 'in', to: 'out'},
		],

		widgetEvents: {
			'click .watchClear': 'clearLog',
			'click .watchPause': 'togglePause',
		},

		initialize: function(options) {
			this.log = [];            // [{text, isText, at}], newest first
			this.lastAt = 0;
			this.drawPending = false;
			WidgetView.prototype.initialize.call(this, options);

			this.model.set({
				title: 'Watch',
				// The shared model defaults in to the number 0
				// (WidgetConfig.js); empty until something arrives.
				in: '',
				out: '',
				paused: false,
				quoteText: true,      // text in quotes, numbers without
				showTime: false,      // ms since the value before
				count: 0,
				inTrigger: 0,
			});
			this.lastTrigger = 0;
		},

		onRender: function() {
			WidgetView.prototype.onRender.call(this);
			this.draw();
		},

		onModelChange: function(model) {
			var c = model.changedAttributes();
			if(!c) { return; }
			// Only a value that differs from the last one recorded: a
			// set() during this handler re-runs it with the same
			// changedAttributes (see CLAUDE.md).
			if(c.in !== undefined && !this.sameAsLast(c.in)) {
				this.record(c.in);
			}
			// trigger rising past 512 records the current value again,
			// even when it hasn't changed. On the rise only (see CLAUDE.md).
			if(c.inTrigger !== undefined) {
				var level = parseFloat(this.model.get('inTrigger')) || 0;
				var rose = this.lastTrigger < 512 && level >= 512;
				this.lastTrigger = level;
				// Not when that value has only just arrived on in: a changed
				// answer comes with its next pulse, and would show twice.
				var justIn = this.log.length > 0 && this.sameAsLast(this.model.get('in')) && Date.now() - this.lastAt < 100;
				if(rose && !justIn) { this.record(this.model.get('in'), true); }
			}
			if(c.quoteText !== undefined || c.showTime !== undefined) {
				this.scheduleDraw();
			}
		},

		sameAsLast: function(value) {
			return this.log.length > 0 && this.log[0].value === value && this.log[0].isText === (typeof value === 'string');
		},

		// A freshly wired cable only passes on the source's next change -
		// pull its current value now, so Watch shows it straight away
		// (as Concat does).
		addInputMap: function(map) {
			WidgetView.prototype.addInputMap.call(this, map);
			if(map && map.model) {
				this.syncWithSource(map.model);
			}
		},

		record: function(value, triggered) {
			// Nothing wired yet: the initial empty value isn't a reading.
			if(value === '' && this.log.length === 0 && !triggered) { return; }
			var now = Date.now();
			this.log.unshift({
				value: value,
				isText: typeof value === 'string',
				gap: this.lastAt ? now - this.lastAt : null,
				triggered: !!triggered,
			});
			this.lastAt = now;
			if(this.log.length > KEEP) { this.log.length = KEEP; }
			this.model.set('count', (this.model.get('count') || 0) + 1);
			if(!this.model.get('paused')) { this.scheduleDraw(); }
		},

		clearLog: function() {
			this.log = [];
			this.lastAt = 0;
			this.model.set('count', 0);
			this.draw();
		},

		togglePause: function() {
			this.model.set('paused', !this.model.get('paused'));
			if(!this.model.get('paused')) { this.draw(); }
		},

		// At most one redraw a frame: a sensor can send faster than
		// that, and every value is still recorded.
		scheduleDraw: function() {
			if(this.drawPending || window.app.server) { return; }
			this.drawPending = true;
			var self = this;
			window.requestAnimationFrame(function() {
				self.drawPending = false;
				self.draw();
			});
		},

		show: function(entry) {
			var v = entry.value;
			if(entry.isText) {
				return this.model.get('quoteText') ? '"' + v + '"' : v;
			}
			if(v === null || v === undefined) { return String(v); }
			if(typeof v === 'object') {
				try { return JSON.stringify(v); } catch(e) { return String(v); }
			}
			// Numbers to at most 4 decimal places, without trailing
			// zeros: 0.123456 -> 0.1235, 3.5 stays 3.5.
			if(typeof v === 'number' && isFinite(v) && v !== Math.round(v)) {
				return FormatTemplate.toFixed(v, 4).replace(/\.?0+$/, '');
			}
			return String(v);
		},

		draw: function() {
			var $log = this.$('.watchLog');
			if(!$log.length) { return; }
			var showTime = this.model.get('showTime');
			var html = '';
			for(var i = 0; i < this.log.length; i++) {
				var e = this.log[i];
				html += '<div class="watchLine' + (i === 0 ? ' latest' : '') + (e.isText ? ' text' : '') + (e.triggered ? ' triggered' : '') + '">' +
					(showTime ? '<span class="watchGap">' + (e.gap === null ? '' : '+' + e.gap) + '</span>' : '') +
					_.escape(this.show(e)) + '</div>';
			}
			// Scrolled down to read older values: keep them where they
			// are as new ones arrive at the top.
			var el = $log[0];
			var top = el.scrollTop, height = el.scrollHeight;
			$log.html(html || '<div class="watchEmpty">waiting for a value</div>');
			if(top > 0) { el.scrollTop = top + (el.scrollHeight - height); }
		},
	});
});
