/**
 * CleanHtml - HTML that can't run code (plans/patch-code-warning.md;
 * decided by Phil 2026-12-30: the HTML widget never runs code).
 *
 * The HTML widget shows its HTML box through this, and so is every
 * value arriving at one of its inputs set to the "html" property (from
 * CloudIn, an LLM, OSC...). Without it, `<img onerror=...>`, an SVG's
 * onload, an iframe, or a `<script>` in an "html" value (jQuery's
 * .html() runs scripts) all ran in NTK's window.
 *
 * An allowlist, not a blocklist: only the tags and attributes below are
 * kept, so a trick nobody thought of is dropped rather than let through.
 * An unknown tag is unwrapped (its text and allowed children stay); the
 * tags in DROP go with everything inside them. Links and image sources
 * keep only http(s), mailto (links) and relative addresses: no
 * javascript:, no data:. The style attribute stays - the widget's CSS
 * box can already restyle the window, on purpose.
 *
 * Parsed with DOMParser, whose document is inert: nothing in it loads
 * or runs while it's being cleaned.
 */
define([], function() {
	'use strict';

	var TAGS = toSet(
		'a abbr b blockquote br caption center cite code dd del div dl dt em figcaption figure font ' +
		'h1 h2 h3 h4 h5 h6 hr i img ins kbd label li mark ol p pre q s small span strike strong ' +
		'sub sup table tbody td tfoot th thead time tr u ul ' +
		// SVG shapes, for drawn bars and gauges (no use, image, script,
		// foreignObject or animate - those can load or run things).
		'svg g rect circle ellipse line polyline polygon path text tspan'
	);
	// Dropped with all they contain.
	var DROP = toSet('script style iframe frame frameset object embed applet template noscript ' +
		'textarea select option button input form link meta base title head ' +
		'math foreignobject use image animate animatemotion animatetransform set video audio source track canvas');

	var ATTRS = toSet(
		'class id style title alt width height align valign dir lang colspan rowspan border ' +
		'cellpadding cellspacing color face size href src target datetime cite ' +
		// SVG
		'viewbox x y x1 y1 x2 y2 cx cy r rx ry d points fill stroke stroke-width stroke-linecap ' +
		'stroke-linejoin stroke-dasharray fill-opacity stroke-opacity opacity transform ' +
		'font-size font-family font-weight text-anchor dominant-baseline xmlns preserveaspectratio'
	);
	var URL_ATTRS = toSet('href src cite');

	function toSet(words) {
		var set = {};
		words.split(/\s+/).forEach(function(w) { if(w) { set[w] = true; } });
		return set;
	}

	// http(s), mailto, or relative ("images/a.png", "/x", "#top", "?q").
	function safeUrl(value, attr) {
		var v = String(value).replace(/[\u0000-\u0020\u007f-\u009f]/g, '');
		var scheme = /^([a-z][a-z0-9+.-]*):/i.exec(v);
		if(!scheme) { return true; }
		var s = scheme[1].toLowerCase();
		return s === 'http' || s === 'https' || (s === 'mailto' && attr === 'href');
	}

	function cleanNode(node) {
		var children = Array.prototype.slice.call(node.childNodes);
		children.forEach(function(child) {
			if(child.nodeType === 3) { return; }                 // text
			if(child.nodeType !== 1) { child.remove(); return; } // comments etc.
			var tag = child.localName.toLowerCase();
			if(DROP[tag]) { child.remove(); return; }
			cleanNode(child);
			if(!TAGS[tag]) {
				while(child.firstChild) { node.insertBefore(child.firstChild, child); }
				child.remove();
				return;
			}
			Array.prototype.slice.call(child.attributes).forEach(function(attr) {
				var name = attr.name.toLowerCase();
				var keep = ATTRS[name] || /^data-[a-z0-9_-]+$/.test(name) || /^aria-[a-z]+$/.test(name);
				if(keep && URL_ATTRS[name] && !safeUrl(attr.value, name)) { keep = false; }
				if(!keep) { child.removeAttribute(attr.name); }
			});
			// A link that opens a page mustn't be able to reach back into NTK.
			if(tag === 'a' && child.getAttribute('target')) { child.setAttribute('rel', 'noopener noreferrer'); }
		});
	}

	var CleanHtml = {
		/**
		 * clean - the HTML with everything that could run code taken out.
		 *
		 * @param {*} html
		 * @return {string}
		 */
		clean: function(html) {
			if(html === undefined || html === null) { return ''; }
			var text = String(html);
			if(!/[<&]/.test(text)) { return text; }
			var doc = new DOMParser().parseFromString('<!DOCTYPE html><html><body>' + text + '</body></html>', 'text/html');
			cleanNode(doc.body);
			return doc.body.innerHTML;
		},
	};

	return CleanHtml;
});
