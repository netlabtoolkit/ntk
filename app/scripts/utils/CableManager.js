/**
 * CableManager - draws the patch cables (2026-12-14, plans/README.md
 * "Canvas editing order" step 5). Was bower_components/cable-manager,
 * which drew each cable as a straight grey line and isn't tracked in
 * git; this is that module, moved here and grown:
 *
 * - Curves: each cable leaves its outlet and reaches its inlet
 *   horizontally (a cubic Bezier), as in Max / Pure Data / Node-RED.
 *   Drawn through a list of points (from, joints..., to), so joints
 *   can be added later without redoing this.
 * - Styling is CSS (.cable in patcher.scss), so dark mode and states
 *   are classes: .flowing while values pass through it, .related when
 *   it touches a selected widget, .selected when it's clicked.
 * - Each cable has a wider invisible twin (.cableHit) that takes the
 *   clicks, so a 2px line is easy to hit.
 * - And a third path on top (.cableDots): while values flow, dots
 *   travel along it from outlet to inlet, as in the promo video
 *   (a CSS dash animation, patcher.scss).
 *
 * The SVG layer itself stays pointer-events: none (Patcher.setupCanvas
 * moves it onto the panning canvas); only the hit paths take clicks.
 */
define([
],
function() {

	var SVG_NS = 'http://www.w3.org/2000/svg';

	var CableManager = function PatchCablesConstructor(options) {
		if(options && options.el) {
			this.parentEl = options.el;
		}
		else {
			this.parentEl = document.createElementNS(SVG_NS, 'svg');
			document.body.appendChild(this.parentEl);
		}
		this.parentEl.style.pointerEvents = 'none';
		this.connections = [];
		this.nextID = 0;
	};

	CableManager.prototype = {
		createConnection: function(coords) {
			var hit = document.createElementNS(SVG_NS, 'path'),
				path = document.createElementNS(SVG_NS, 'path'),
				dots = document.createElementNS(SVG_NS, 'path');
			hit.setAttribute('class', 'cableHit');
			path.setAttribute('class', 'cable');
			dots.setAttribute('class', 'cableDots');
			this.parentEl.appendChild(hit);
			this.parentEl.appendChild(path);
			this.parentEl.appendChild(dots);

			var cable = new Cable({
				el: path,
				hitEl: hit,
				dotsEl: dots,
				id: this.nextID++,
				from: coords.from,
				to: coords.to,
				points: coords.points,
			});
			hit.ntkCable = cable;
			cable.updateCoordinates(coords);
			this.connections.push(cable);
			return cable;
		},
		removeConnection: function removeConnection(id) {
			this.connections = this.connections.filter(function(c) { return c.id !== id; });
		},
	};

	var Cable = function(options) {
		this.el = options.el;
		this.hitEl = options.hitEl;
		this.dotsEl = options.dotsEl;
		this.id = options.id;
		this.from = options.from;
		this.to = options.to;
		this.points = options.points || [];
	};

	// Horizontal pull of a curve's ends: more for longer cables, and
	// enough to loop round when the inlet is left of the outlet.
	function pull(a, b) {
		var dx = b.x - a.x,
			dy = Math.abs(b.y - a.y);
		if(dx < 0) {
			return Math.min(160, 40 + Math.abs(dx) / 3 + dy / 4);
		}
		return Math.max(25, Math.min(150, dx / 2 + dy / 6));
	}

	function pathThrough(points) {
		var p = points[0],
			d = 'M ' + p.x + ',' + p.y;
		for(var i=1; i<points.length; i++) {
			var a = points[i-1], b = points[i], k = pull(a, b);
			d += ' C ' + (a.x + k) + ',' + a.y + ' ' + (b.x - k) + ',' + b.y + ' ' + b.x + ',' + b.y;
		}
		return d;
	}

	Cable.prototype = {
		updateCoordinates: function(coords) {
			if(!this.el) { return; }
			if(coords.from) { this.from = coords.from; }
			if(coords.to) { this.to = coords.to; }
			if(coords.points) { this.points = coords.points; }
			var d = pathThrough([this.from].concat(this.points, [this.to]));
			this.el.setAttribute('d', d);
			this.hitEl.setAttribute('d', d);
			if(this.dotsEl) { this.dotsEl.setAttribute('d', d); }
		},
		/**
		 * pulse - a value just went through: the cable shows it while
		 * values keep coming, and a moment after the last.
		 */
		pulse: function() {
			if(!this.el) { return; }
			var el = this.el;
			if(!this.flowing) {
				this.flowing = true;
				el.classList.add('flowing');
			}
			clearTimeout(this.flowTimer);
			this.flowTimer = setTimeout(function() {
				this.flowing = false;
				el.classList.remove('flowing');
			}.bind(this), 250);
		},
		// Hidden while either end is on another level (a macro's
		// inside, Patcher.applyLevel): the line and its click target.
		setHidden: function(hidden) {
			[this.el, this.hitEl, this.dotsEl].forEach(function(el) {
				if(el) { el.classList.toggle('levelHidden', !!hidden); }
			});
		},
		setState: function(name, on) {
			this.el && this.el.classList.toggle(name, !!on);
		},
		remove: function() {
			clearTimeout(this.flowTimer);
			this.el && this.el.parentNode && this.el.parentNode.removeChild(this.el);
			this.hitEl && this.hitEl.parentNode && this.hitEl.parentNode.removeChild(this.hitEl);
			this.dotsEl && this.dotsEl.parentNode && this.dotsEl.parentNode.removeChild(this.dotsEl);
			this.from = this.to = this.el = this.hitEl = this.dotsEl = undefined;
			return this.id;
		},
	};

	return CableManager;
});
