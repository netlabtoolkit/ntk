/**
 * FormatTemplate - fills in a format string's <n> placeholders, for the
 * widgets with a "format" field (Display, Concat). The number is one of
 * the widget's inputs, top to bottom:
 *   <2>     input 2, as the widget formats it (decimals etc.)
 *   <2.1>   a number with 1 decimal place (0-4), whatever the
 *           widget's decimals setting
 *   <2:2>   the same, with a number's whole part padded with zeros to
 *           at least 2 digits (5 -> "05") - what a clock needs. One
 *           digit, 1-9; text values are never padded.
 *   <2+>    a number always carries a sign, so a value that changes
 *           sign doesn't shift the line: "+5", "-5", and " 0" - a space
 *           where the sign goes - for zero. Combines with padding:
 *           <2+:2> -> "+05".
 * They combine in that order: <2+.1:2> -> "+05.0".
 * Anything else in the string is kept as typed. The standalone
 * interpreter's _fill_format mirrors this exactly.
 */
define([], function() {
	'use strict';

	// v with `places` decimals, rounded half away from zero: 2.5 -> "3",
	// -2.5 -> "-3", 23.45 -> "23.5" at 1 place. Plain toFixed works
	// on the binary value (23.45 is 23.4499..., so "23.4"); the board's
	// Python rounds exact halves to even. Built from whole numbers so
	// both sides give the same text - the standalone interpreter's
	// _fixed mirrors this. A value that rounds to zero has no "-".
	function toFixed(v, places) {
		var f = Math.pow(10, places);
		var x = Number((Math.abs(v) * f).toPrecision(12));   // drop float noise
		var r = Math.floor(x + 0.5);
		var whole = String(Math.floor(r / f));
		var frac = String(r % f);
		while(frac.length < places) { frac = '0' + frac; }
		return (v < 0 && r !== 0 ? '-' : '') + whole + (places > 0 ? '.' + frac : '');
	}

	// "5" -> "+5", "-5" unchanged, "0" -> " 0". Decided on the
	// formatted text, so a value that rounds to zero ("-0.00") is shown
	// as zero, not as a negative.
	function withSign(text) {
		var n = parseFloat(text);
		if(n > 0) { return '+' + text; }
		if(n < 0) { return text; }
		return ' ' + text.replace('-', '');
	}

	// "5" -> "05", "5.25" -> "05.25", "-5" -> "-05" for width 2.
	function zeroPad(text, width) {
		var negative = text.charAt(0) === '-';
		var body = negative ? text.slice(1) : text;
		var dot = body.indexOf('.');
		var whole = dot === -1 ? body : body.slice(0, dot);
		var rest = dot === -1 ? '' : body.slice(dot);
		while(whole.length < width) { whole = '0' + whole; }
		return (negative ? '-' : '') + whole + rest;
	}

	/**
	 * fill - the format with its placeholders filled in.
	 *
	 * @param {string} format
	 * @param {number} count - how many inputs (placeholders <1>..<count>)
	 * @param {function} valueOf - n -> {value: raw value, text: formatted
	 *                    with the widget's own decimals}
	 * @return {string}
	 */
	function fill(format, count, valueOf) {
		var re = new RegExp('<([1-' + count + '])(\\+)?(?:\\.(\\d))?(?::(\\d))?>', 'g');
		return String(format).replace(re, function(match, n, sign, places, pad) {
			var input = valueOf(parseInt(n, 10));
			var text = input.text;
			var isNumber = typeof input.value === 'number' && text !== '';
			if(places !== undefined && places !== '' && isNumber) {
				text = toFixed(input.value, Math.min(parseInt(places, 10), 4));
			}
			if(pad && isNumber) { text = zeroPad(text, parseInt(pad, 10)); }
			if(sign && isNumber) { text = withSign(text); }
			return text;
		});
	}

	/**
	 * fixed - a number with a set count of decimals (capped at 4), or the
	 * value as text. decimals that isn't a number gives fallback, which
	 * may be null for "as it arrives".
	 */
	function fixed(v, decimals, fallback) {
		if(v === undefined || v === null || v === '') { return ''; }
		if(typeof v === 'number') {
			var places = parseInt(decimals, 10);
			if(isNaN(places) || places < 0) { places = fallback; }
			if(places === null || places === undefined) { return String(v); }
			return toFixed(v, Math.min(places, 4));
		}
		return String(v);
	}

	return {fill: fill, fixed: fixed, toFixed: toFixed, zeroPad: zeroPad, withSign: withSign};
});
