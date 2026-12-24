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
 *
 * "show as graph" (more panel, Phil 2026-12-16) draws the numbers over
 * the last graphSeconds instead of listing them: a step line, since a
 * value holds until the next arrives, scrolling with time so a steady
 * value is a flat line. The scale is 0-1023 and widens to fit values
 * outside it. Text isn't drawn.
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
	var GRAPH_KEEP = 4000;   // numbers remembered for the graph

	return WidgetView.extend({
		typeID: 'Watch',
		className: 'watch',
		categories: ['UI'],
		description: 'See the values passing along a cable, to find out what\'s going on.',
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
			this.samples = [];        // [{t, v}] numbers for the graph, oldest first
			this.graphTimer = null;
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
				showTime: false,      // ms since the value before
				count: 0,
				inTrigger: 0,
				graph: false,         // draw the numbers instead of listing them
				graphSeconds: 10,
			});
			this.lastTrigger = 0;
		},

		onRender: function() {
			WidgetView.prototype.onRender.call(this);
			this.draw();
			this.updateGraphTimer();
		},

		// Removed from the patch (the timer also stops itself once the
		// widget is no longer on the page).
		onRemove: function() {
			this.stopGraphTimer();
			WidgetView.prototype.onRemove && WidgetView.prototype.onRemove.apply(this, arguments);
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
			if(c.showTime !== undefined) {
				this.scheduleDraw();
			}
			if(c.graph !== undefined || c.paused !== undefined) {
				this.updateGraphTimer();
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
			if(typeof value === 'number' && isFinite(value)) {
				this.samples.push({t: now, v: value});
				if(this.samples.length > GRAPH_KEEP) { this.samples.splice(0, this.samples.length - GRAPH_KEEP); }
			}
			this.model.set('count', (this.model.get('count') || 0) + 1);
			if(!this.model.get('paused')) { this.scheduleDraw(); }
		},

		clearLog: function() {
			this.log = [];
			this.samples = [];
			this.drawGraph();
			this.lastAt = 0;
			this.model.set('count', 0);
			this.draw();
		},

		togglePause: function() {
			this.pausedAt = this.model.get('paused') ? null : Date.now();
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
				// Orange, as a cable carrying text (no quotes, 2026-12-17);
				// empty text still shows, as "".
				return v === '' ? '""' : v;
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

		// The graph scrolls with time, so it's redrawn ~20 times a second
		// while it shows and isn't paused - not only when a value arrives.
		updateGraphTimer: function() {
			this.stopGraphTimer();
			if(window.app.server || !this.model.get('graph')) { return; }
			this.drawGraph();
			if(this.model.get('paused')) { return; }
			var self = this;
			this.graphTimer = setInterval(function() {
				if(!self.el.isConnected) { self.stopGraphTimer(); return; }
				self.drawGraph();
			}, 50);
		},
		stopGraphTimer: function() {
			if(this.graphTimer) { clearInterval(this.graphTimer); this.graphTimer = null; }
		},

		drawGraph: function() {
			var canvas = this.$('.watchGraph')[0];
			if(!canvas || !this.model.get('graph')) { return; }
			var ctx = canvas.getContext('2d'),
				W = canvas.width, H = canvas.height,
				dark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches,
				secs = Math.max(1, parseFloat(this.model.get('graphSeconds')) || 10),
				now = this.model.get('paused') && this.pausedAt ? this.pausedAt : Date.now(),
				from = now - secs * 1000,
				samples = this.samples;
			// Older than the window: no longer needed, except the last one
			// before it, which the line starts from.
			var first = 0;
			while(first < samples.length - 1 && samples[first + 1].t <= from) { first++; }
			if(first > 0 && !this.model.get('paused')) { samples.splice(0, first); first = 0; }
			var shown = samples.slice(first);
			var lo = 0, hi = 1023;
			shown.forEach(function(s) { if(s.v < lo) { lo = s.v; } if(s.v > hi) { hi = s.v; } });
			var pad = 14,   // room for the labels, in canvas pixels (2x)
				x = function(t) { return Math.max(0, (t - from) / (now - from)) * W; },
				y = function(v) { return pad + (1 - (v - lo) / (hi - lo || 1)) * (H - 2 * pad); };
			ctx.clearRect(0, 0, W, H);
			// Grid: the bottom, middle and top of the scale.
			ctx.strokeStyle = dark ? '#3a3d44' : '#e4e4e4';
			ctx.lineWidth = 1;
			[lo, (lo + hi) / 2, hi].forEach(function(v) {
				var yy = Math.round(y(v)) + 0.5;
				ctx.beginPath(); ctx.moveTo(0, yy); ctx.lineTo(W, yy); ctx.stroke();
			});
			ctx.font = '16px sans-serif';
			ctx.fillStyle = dark ? '#888' : '#999';
			ctx.textBaseline = 'top';
			ctx.fillText(this.short(hi), 2, 0);
			ctx.textBaseline = 'bottom';
			ctx.fillText(this.short(lo), 2, H);
			if(!shown.length) {
				ctx.textBaseline = 'middle';
				ctx.fillText('waiting for a number', 6, H / 2);
				return;
			}
			// A step line: each value holds until the next.
			ctx.strokeStyle = dark ? '#8ab4f8' : '#1565c0';
			ctx.lineWidth = 3;
			ctx.lineJoin = 'round';
			ctx.beginPath();
			ctx.moveTo(x(shown[0].t), y(shown[0].v));
			for(var i = 1; i < shown.length; i++) {
				ctx.lineTo(x(shown[i].t), y(shown[i - 1].v));
				ctx.lineTo(x(shown[i].t), y(shown[i].v));
			}
			ctx.lineTo(W, y(shown[shown.length - 1].v));
			ctx.stroke();
			// The current value, top right.
			ctx.fillStyle = dark ? '#ddd' : '#000';
			ctx.textBaseline = 'top';
			ctx.textAlign = 'right';
			ctx.font = 'bold 18px sans-serif';
			ctx.fillText(this.short(shown[shown.length - 1].v), W - 2, 0);
			ctx.textAlign = 'left';
		},

		// A label: whole numbers as they are, others to 2 decimal places.
		short: function(v) {
			return v === Math.round(v) ? String(v) : FormatTemplate.toFixed(v, 2).replace(/\.?0+$/, '');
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
