/**
 * Property inputs (plans/property-inputs.md): an input with a property
 * menu in the "more" panel instead of one fixed job, so the same slot can
 * drive x, y, opacity, font size and so on. Text is the first widget to
 * use this module (its two middle inputs, 2026-12-12); HTML has its own
 * older version of the idea, to move here next, then Image, Video, Audio.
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
		x: { label: 'x', convert: function(v) { var n = num(v); return n === null ? null : Math.round(n); } },
		y: { label: 'y', convert: function(v) { var n = num(v); return n === null ? null : Math.round(n); } },
		opacity: { label: 'opacity', convert: function(v) { var n = num(v); return n === null ? null : Math.max(0, Math.min(100, n)); } },
		fontSize: {
			label: 'font size',
			convert: function(v) { var n = num(v); return n === null ? null : Math.max(1, Math.round(n)) + 'px'; },
			show: function(v) { return parseInt(v, 10); },
		},
		// Text ("red", "#00ff00") is used as it is; a number picks a hue
		// around the colour wheel (0-1023), so a sensor can drive it.
		color: {
			label: 'colour',
			convert: function(v) {
				if (v === undefined || v === null || v === '') { return null; }
				var n = num(v);
				if (n === null || isNaN(Number(v))) { return String(v).trim(); }
				var hue = Math.round(((n % 1024) + 1024) % 1024 / 1023 * 360);
				return 'hsl(' + hue + ', 80%, 45%)';
			},
		},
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

		/** The current value of property's field, for the body display. */
		current: function(model, fieldMap, property) {
			var p = PROPERTIES[property], field = fieldMap[property];
			if (!p || !field) { return ''; }
			var v = model.get(field);
			return p.show ? p.show(v) : v;
		},
	};
});
