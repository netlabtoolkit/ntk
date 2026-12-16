/**
 * Property inputs (plans/property-inputs.md): an input with a property
 * menu in the "more" panel instead of one fixed job, so the same slot can
 * drive x, y, opacity, font size and so on. Used by Text, Image, Video,
 * Audio and SpeechOut (2026-12-12); HTML has its own version of the idea (each input
 * sets a property of the elements with a class) and uses only the number
 * dragging here (enableScrub without a fieldMap).
 *
 * A widget lists its property inputs and which of its own model fields
 * each property sets, e.g. Text's {x: 'left', y: 'top', ...}. A value
 * arriving at an input is converted for its property and set on that
 * field, so everything already bound to the field (the box's position,
 * size, font) follows, and dragging the box by hand still works - the
 * next input value moves it again.
 */
define([], function() {
	'use strict';

	function num(value) {
		var n = parseFloat(value);
		return isNaN(n) ? null : n;
	}

	// Every property, in the order menus list them. convert() turns an
	// incoming value into what the model field holds; null means "ignore
	// this value" (e.g. text arriving at x). show() is the body's display
	// of the field's current value.
	var PROPERTIES = {
		x: { label: 'x', scrubMin: 0, convert: function(v) { var n = num(v); return n === null ? null : Math.round(n); } },
		y: { label: 'y', scrubMin: 0, convert: function(v) { var n = num(v); return n === null ? null : Math.round(n); } },
		opacity: { label: 'opacity', scrubStep: 1, scrubMin: 0, scrubMax: 100, convert: function(v) { var n = num(v); return n === null ? null : Math.max(0, Math.min(100, n)); } },
		fontSize: {
			label: 'font size',
			scrubStep: 0.25,
			convert: function(v) { var n = num(v); return n === null ? null : Math.max(1, Math.round(n)) + 'px'; },
			show: function(v) { return parseInt(v, 10); },
		},
		// Text ("red", "#00ff00") is used as it is; a number picks a hue
		// around the color wheel (0-1023), so a sensor can drive it.
		color: {
			label: 'color',
			// A hue from a number shows as that number (0-1023), so it
			// can be dragged; a named or #rrggbb color is dragged from 0.
			show: function(v) {
				var m = /^hsl\(\s*([\d.]+)/.exec(String(v || ''));
				return m ? Math.round(parseFloat(m[1]) / 360 * 1023) : v;
			},
			scrubStep: 4,
			scrubFrom: 0,
			convert: function(v) {
				if (v === undefined || v === null || v === '') { return null; }
				var n = num(v);
				if (n === null || isNaN(Number(v))) { return String(v).trim(); }
				var hue = Math.round(((n % 1024) + 1024) % 1024 / 1023 * 360);
				return 'hsl(' + hue + ', 80%, 45%)';
			},
		},
		// The image's width in pixels; its height follows (Image).
		scale: { label: 'scale', convert: function(v) { var n = num(v); return n === null ? null : Math.max(10, Math.round(n)); } },
		// Degrees clockwise.
		rotation: { label: 'rotation', convert: function(v) { var n = num(v); return n === null ? null : Math.round(n * 10) / 10; } },
		// Playback speed in percent: 100 is normal, 50 half, 200 double.
		speed: { label: 'speed', scrubMin: 0, convert: function(v) { var n = num(v); return n === null ? null : Math.max(0, Math.min(1600, n)); } },
		// Where to play from, 0-1023 across the whole clip.
		time: { label: 'time', scrubStep: 4, scrubMin: 0, scrubMax: 1023, convert: function(v) { var n = num(v); return n === null ? null : Math.max(0, Math.min(1023, n)); } },
		// 0 (silent) to 100 (full).
		volume: { label: 'volume', scrubStep: 1, scrubMin: 0, scrubMax: 100, convert: function(v) { var n = num(v); return n === null ? null : Math.max(0, Math.min(100, n)); } },
		// Speaking rate, 0-100: 50 is natural, 0 the slowest Apple allows
		// (SpeechOut). The model holds 0-1.
		rate: {
			label: 'rate', scrubStep: 1, scrubMin: 0, scrubMax: 100,
			convert: function(v) { var n = num(v); return n === null ? null : Math.max(0, Math.min(100, n)) / 100; },
			show: function(v) { return Math.round((parseFloat(v) || 0) * 100); },
		},
		// Voice pitch, 0-100 with 50 normal, like rate and volume
		// (SpeechOut). The model holds a multiplier, 0.5-2: 0-50 covers
		// 0.5-1 (an octave down), 50-100 covers 1-2 (an octave up). The
		// Mac speech helper pitch-shifts the audio itself for this.
		pitch: {
			label: 'pitch', scrubStep: 1, scrubMin: 0, scrubMax: 100,
			convert: function(v) {
				var n = num(v);
				if (n === null) { return null; }
				n = Math.max(0, Math.min(100, n));
				return n < 50 ? 0.5 + n / 100 : n / 50;
			},
			show: function(v) {
				var m = parseFloat(v);
				if (isNaN(m)) { return ''; }
				return Math.round(m < 1 ? (m - 0.5) * 100 : m * 50);
			},
		},
		// NeoPixel (2026-12-14). All four take NTK's usual 0-1023, so a
		// pot wired straight in uses its whole turn. level: the VU meter
		// level in VU meter mode, brightness in the others. brightness
		// and speed: their more-panel fields hold 0-100, so the value is
		// scaled to that, and the body shows it back on 0-1023. hue: a
		// number picks a color around the wheel; text is a color name
		// or #hex.
		brightness: {
			label: 'brightness', scrubStep: 4, scrubMin: 0, scrubMax: 1023,
			convert: function(v) { var n = num(v); return n === null ? null : Math.round(Math.max(0, Math.min(1023, n)) / 1023 * 100); },
			show: function(v) { return Math.round((parseFloat(v) || 0) * 10.23); },
		},
		patternSpeed: {
			label: 'speed', scrubStep: 4, scrubMin: 0, scrubMax: 1023,
			convert: function(v) { var n = num(v); return n === null ? null : Math.round(Math.max(0, Math.min(1023, n)) / 1023 * 100); },
			show: function(v) { return Math.round((parseFloat(v) || 0) * 10.23); },
		},
		hue: {
			label: 'color', scrubStep: 4, scrubMin: 0, scrubMax: 1023, scrubFrom: 0,
			convert: function(v) {
				if (v === undefined || v === null || v === '') { return null; }
				var n = num(v);
				return (n === null || isNaN(Number(v))) ? String(v).trim() : n;
			},
		},
		level: { label: 'level', scrubStep: 4, scrubMin: 0, scrubMax: 1023, convert: function(v) { var n = num(v); return n === null ? null : Math.max(0, Math.min(1023, n)); } },
		width: { label: 'width', convert: function(v) { var n = num(v); return n === null ? null : Math.max(10, Math.round(n)); } },
		height: { label: 'height', convert: function(v) { var n = num(v); return n === null ? null : Math.max(10, Math.round(n)); } },
	};

	return {
		PROPERTIES: PROPERTIES,

		label: function(property) {
			return PROPERTIES[property] ? PROPERTIES[property].label : String(property || '');
		},

		/**
		 * Set the model field that property maps to (fieldMap) from an
		 * input's value. Returns false if the value doesn't suit the
		 * property (nothing is set).
		 */
		apply: function(model, fieldMap, property, value) {
			var p = PROPERTIES[property], field = fieldMap[property];
			if (!p || !field) { return false; }
			var converted = p.convert(value);
			if (converted === null) { return false; }
			var attrs = {};
			attrs[field] = converted;
			model.set(attrs);
			return true;
		},

		/**
		 * Run from a widget's onModelChange (with changedAttributes()) and
		 * onRender (with {}). inputs lists each property input as
		 * {field, prop, shown, label}: the inlet's field, the model field
		 * holding its chosen property, and the fields the body shows (the
		 * property's current value and its name). A new value at an inlet
		 * sets its property; the display and the inlet's tooltip follow
		 * the menu and the property's field (e.g. dragging changes x).
		 * view.lastPropIns must exist before the widget's defaults are set.
		 */
		update: function(view, inputs, fieldMap, changed) {
			var self = this, model = view.model;
			_.each(inputs, function(inp) {
				var property = model.get(inp.prop);
				// Act only on a new value: onModelChange runs again with
				// the same changedAttributes() during a nested set.
				if (changed[inp.field] !== undefined && changed[inp.field] !== view.lastPropIns[inp.field]) {
					view.lastPropIns[inp.field] = changed[inp.field];
					self.apply(model, fieldMap, property, changed[inp.field]);
				}
				var label = self.label(property),
					shown = self.current(model, fieldMap, property);
				if (model.get(inp.label) !== label) { model.set(inp.label, label); }
				if (model.get(inp.shown) !== shown) { model.set(inp.shown, shown); }
				if (!app.server) { view.$('.inlet[data-field="' + inp.field + '"]').attr('title', label); }
			});
		},

		/**
		 * From a widget's setFromModel: a patch's saved last values aren't
		 * applied again on load (the element may have been dragged since).
		 */
		remember: function(view, inputs, savedModel) {
			if (!savedModel) { return; }
			_.each(inputs, function(inp) { view.lastPropIns[inp.field] = savedModel[inp.field]; });
		},

		/**
		 * Drag a property input's number in the body up or down to change
		 * it, without anything wired in - a way to try a widget out before
		 * any hardware is connected. 2 per pixel (a property's scrubStep
		 * where that suits it better: opacity 1, font size 0.25), 10 times
		 * that with Shift held. The
		 * number's element needs class "propScrub" and data-input = the
		 * input's index in inputs. Call once from onRender; the number is
		 * highlighted while it's being dragged. Color drags through the
		 * hues (4 per pixel, 0-1023 around the wheel).
		 */
		enableScrub: function(view, inputs, fieldMap) {
			if (app.server) { return; }
			var self = this;
			view.$el.on('mousedown', '.propScrub', function(e) {
				var inp = inputs[parseInt($(this).attr('data-input'), 10)];
				if (!inp || e.button !== 0) { return; }
				// inp.property: a fixed property (NeoPixel's level);
				// inp.prop: the model field holding the chosen one;
				// inp.scrub: just the drag's step and limits, for an input
				// that isn't a property (Pulse's in and time).
				var property = inp.property || view.model.get(inp.prop);
				var p = inp.scrub || PROPERTIES[property];
				// Without a fieldMap (HTML) the drag sets the input's own
				// value, as if it had come in through a cable.
				var start = parseFloat(fieldMap ? self.current(view.model, fieldMap, property) : view.model.get(inp.field));
				if (!p) { return; }
				if (isNaN(start) && !fieldMap) { start = 0; }
				if (isNaN(start)) {
					if (p.scrubFrom === undefined) { return; }
					start = p.scrubFrom;
				}
				e.preventDefault();
				e.stopPropagation();
				// A text field (Pulse's time) is dragged too, but a click
				// that doesn't move still puts the cursor in it to type.
				var field = this.tagName === 'INPUT' ? this : null, moved = false;
				var $num = $(this).addClass('scrubbing'), startY = e.clientY;
				var move = function(ev) {
					if (!moved && Math.abs(ev.clientY - startY) < 3) { return; }
					moved = true;
					var step = (p.scrubStep || 2) * (ev.shiftKey ? 10 : 1);
					var value = start + (startY - ev.clientY) * step;
					// Dragging doesn't take x or y off the screen; a wired-in
					// value still can (to slide something in from off-screen).
					if (p.scrubMin !== undefined) { value = Math.max(p.scrubMin, value); }
					if (p.scrubMax !== undefined) { value = Math.min(p.scrubMax, value); }
					if (fieldMap) { self.apply(view.model, fieldMap, property, value); }
					else { view.model.set(inp.field, Math.round(value)); }
				};
				var up = function() {
					$num.removeClass('scrubbing');
					if (field && !moved) { field.focus(); field.select(); }
					document.removeEventListener('mousemove', move);
					document.removeEventListener('mouseup', up);
				};
				document.addEventListener('mousemove', move);
				document.addEventListener('mouseup', up);
			});
		},

		/** The current value of property's field, for the body display. */
		current: function(model, fieldMap, property) {
			var p = PROPERTIES[property], field = fieldMap[property];
			if (!p || !field) { return ''; }
			var v = model.get(field);
			return p.show ? p.show(v) : v;
		},
	};
});
