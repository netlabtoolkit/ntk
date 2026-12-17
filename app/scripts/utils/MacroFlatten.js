/**
 * MacroFlatten - a patch with its macros taken out, for a board
 * (plans/macro-widget.md, step 6).
 *
 * A macro is an NTK-only grouping: the board's interpreter
 * (firmware/common/standalone_interpreter.py) knows nothing about
 * Macro, Macro In or Macro Out. So before Push or Export, every cable
 * that runs into a macro, through its ports and out the other side is
 * replaced by one plain cable from the real source to the real
 * destination, and the three macro widget types are dropped. The
 * widgets inside a macro stay as they are, minus their `macro` field.
 *
 * Ports: a macro's inlet `in<K>` passes on to the Macro In whose
 * macroPort is K (its outlet `out`); a Macro Out whose macroPort is K
 * passes on to the macro's outlet `out<K>`. A Macro In with no macro
 * around it passes its own `in` to `out`; a Macro Out with none ends
 * there. Nested macros resolve the same way, level by level.
 */
define([], function() {
	'use strict';

	var PORT_TYPES = {Macro: true, MacroIn: true, MacroOut: true};

	/**
	 * flatten - the patch, without macros.
	 *
	 * @param {object} patch {widgets: [...], mappings: [...]}, as saved
	 * @return {object} {widgets, mappings, flattened: number of macros taken out}
	 */
	function flatten(patch) {
		var widgets = (patch && patch.widgets) || [],
			mappings = (patch && patch.mappings) || [],
			byWid = {};
		widgets.forEach(function(w) { byWid[String(w.wid)] = w; });

		var macros = widgets.filter(function(w) { return w.typeID === 'Macro'; });
		if(!macros.length && !widgets.some(function(w) { return PORT_TYPES[w.typeID]; })) {
			return {widgets: widgets, mappings: mappings, flattened: 0};
		}

		var typeOf = function(wid) { var w = byWid[String(wid)]; return w ? w.typeID : null; },
			// The port widget of macro `macroWid` with number `port`.
			portOf = function(type, macroWid, port) {
				return widgets.filter(function(w) {
					return w.typeID === type && String(w.macro) === String(macroWid) && String(w.macroPort) === String(port);
				})[0];
			},
			// Cables leaving (wid, field).
			from = function(wid, field) {
				return mappings.filter(function(m) {
					return String(m.modelWID) === String(wid) && m.map && m.map.sourceField === field;
				});
			};

		// Where a value arriving at (wid, field) really ends up: a list
		// of {wid, field, offsets}, through any number of macro ports.
		var destinations = function(wid, field, offsets, depth) {
			if(depth > 32) { return []; }   // a loop of ports
			var type = typeOf(wid), next = [];
			if(type === 'Macro') {
				var k = /^in(\d+)$/.exec(field || ''),
					port = k && portOf('MacroIn', wid, k[1]);
				if(port) { next = from(port.wid, 'out'); }
			} else if(type === 'MacroIn') {
				next = from(wid, 'out');
			} else if(type === 'MacroOut') {
				var own = byWid[String(wid)];
				if(own && own.macro !== undefined && own.macro !== null && own.macro !== '') {
					next = from(own.macro, 'out' + own.macroPort);
				}
			} else {
				return byWid[String(wid)] ? [{wid: wid, field: field, offsets: offsets}] : [];
			}
			var out = [];
			next.forEach(function(m) {
				out = out.concat(destinations(m.viewWID, m.map.destinationField, m.offsets, depth + 1));
			});
			return out;
		};

		var flat = [], seen = {};
		mappings.forEach(function(m) {
			if(!m.map || PORT_TYPES[typeOf(m.modelWID)]) { return; }   // only from real sources
			destinations(m.viewWID, m.map.destinationField, m.offsets, 0).forEach(function(d) {
				var key = m.modelWID + ':' + m.map.sourceField + '>' + d.wid + ':' + d.field;
				if(seen[key]) { return; }
				seen[key] = true;
				var map = {sourceField: m.map.sourceField, destinationField: d.field};
				if(m.map.showValue) { map.showValue = true; }
				flat.push({
					viewWID: d.wid,
					modelWID: m.modelWID,
					map: map,
					offsets: {source: (m.offsets || {}).source, destination: (d.offsets || {}).destination},
				});
			});
		});

		var kept = widgets.filter(function(w) { return !PORT_TYPES[w.typeID]; }).map(function(w) {
			if(w.macro === undefined) { return w; }
			var copy = {};
			Object.keys(w).forEach(function(k) { if(k !== 'macro') { copy[k] = w[k]; } });
			return copy;
		});

		return {widgets: kept, mappings: flat, flattened: macros.length};
	}

	return {flatten: flatten};
});
