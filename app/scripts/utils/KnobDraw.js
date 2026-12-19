define([
	'jquery',
	'jqueryknob',
	'utils/KnobWheelDirection',
],
function($) {
	'use strict';

	// Two stray lines on every jquery-knob dial (2026-11-12): a faint
	// seam across the white ring at the upper right, and a hairline at
	// the dial's start (lower left) when the value is at its minimum.
	//
	// - The library draws the ring backwards (anticlockwise) from its
	//   end angle, which with NTK's -125/250 arc is past 2*PI; Chromium
	//   leaves a seam where that path crosses the 0 angle. Drawn
	//   clockwise from start to end, there's no seam.
	// - The value arc is drawn even at the minimum, as a sliver
	//   0.00001 rad long - which still paints a black hairline.
	//
	// The library lives in the gitignored bower_components, so instead
	// of editing it, every knob gets this as its draw hook (unless a
	// widget passes its own): it draws the dial the same way, minus the
	// two lines, and returns false so the library's own draw is
	// skipped. Same approach as KnobWheelDirection.js.

	// Dark mode (app/styles/darkMode.scss): NTK's dials are a black value
	// arc on a white ring, which on a dark widget reads as a bright white
	// blob at zero and solid black at full - backwards (Phil,
	// 2026-11-30). In dark mode the ring is dark grey and the value arc
	// light, so a dial fills up with light as it turns up. Only the
	// standard black/white pair changes; a dial with its own colors keeps
	// them.
	var darkQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
	var DARK_RING = '#45484f', DARK_VALUE = '#f0f0f0';
	function isDark() { return !!(darkQuery && darkQuery.matches); }
	function themed(color) {
		if(!isDark() || typeof color !== 'string') { return color; }
		var c = color.toLowerCase();
		if(c === '#ffffff' || c === '#fff' || c === 'white') { return DARK_RING; }
		if(c === '#000000' || c === '#000' || c === 'black') { return DARK_VALUE; }
		return color;
	}

	function cleanDraw() {
		// Draw within min-max: a value past the end (AnalogOut's dial runs
		// 0-255, its input can be 1778) drew the arc on round into a
		// near-full circle, cut off by the canvas bottom, until something
		// set the value again (Phil, 2026-12-19).
		var lo = Math.min(this.o.min, this.o.max), hi = Math.max(this.o.min, this.o.max),
			clamp = function(v) { return isNaN(v) ? v : Math.max(lo, Math.min(hi, v)); };
		var c = this.g, a = this.arc(clamp(this.cv)), r = 1;
		var shows = function(arc, cursor) { return cursor || Math.abs(arc.e - arc.s) > 0.0001; };

		c.lineWidth = this.lineWidth;
		c.lineCap = this.lineCap;

		if(this.o.bgColor !== 'none') {
			c.beginPath();
			c.strokeStyle = themed(this.o.bgColor);
			c.arc(this.xy, this.xy, this.radius, this.startAngle, this.endAngle, false);
			c.stroke();
		}

		if(this.o.displayPrevious) {
			var pa = this.arc(clamp(this.v));
			if(shows(pa, this.o.cursor)) {
				c.beginPath();
				c.strokeStyle = this.pColor;
				c.arc(this.xy, this.xy, this.radius, pa.s, pa.e, pa.d);
				c.stroke();
			}
			r = this.cv == this.v;
		}

		if(shows(a, this.o.cursor)) {
			c.beginPath();
			c.strokeStyle = themed(r ? this.o.fgColor : this.fgColor);
			c.arc(this.xy, this.xy, this.radius, a.s, a.e, a.d);
			c.stroke();
		}
		return false;
	}

	// Every dial made, so they can all be redrawn when light/dark mode
	// changes (System Settings, or NTK's View > Appearance).
	var dials = [];

	var knob = $.fn.knob;
	$.fn.knob = function(options) {
		if(options && typeof options === 'object' && !options.draw) {
			options = $.extend({}, options, {draw: cleanDraw});
		}
		this.each(function() { dials.push(this); });
		return knob.call(this, options);
	};

	if(darkQuery) {
		var redrawAll = function() {
			dials = dials.filter(function(el) { return document.body.contains(el); });
			// jquery-knob's 'configure' event with no changes redraws it.
			dials.forEach(function(el) { $(el).trigger('configure', {}); });
		};
		if(darkQuery.addEventListener) { darkQuery.addEventListener('change', redrawAll); }
		else if(darkQuery.addListener) { darkQuery.addListener(redrawAll); }
	}
	$.fn.dial = $.fn.knob;

	return cleanDraw;
});
