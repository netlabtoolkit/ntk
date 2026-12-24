define([],
function () {
	'use strict';

	// typeIDs the v1 on-device interpreter can evaluate: pure math/logic/
	// timers/GPIO, no browser API dependency. See plans/standalone-patch-
	// export.md's "Grounding facts" section for the full classification.
	//
	// This list is hardcoded rather than derived from each widget's own
	// `categories` field - category alone isn't a reliable signal. Code
	// is tagged 'logic' but is arbitrary user-authored JavaScript (eval'd
	// via CodeMirror), which no CircuitPython interpreter can run; it's
	// deliberately left out despite the category match.
	var PORTABLE_TYPE_IDS = [
		'AnalogIn', 'AnalogOut', 'DigitalIn', 'DigitalOut', 'Servo', 'GroveIn',
		'IfThen', 'Boolean', 'Gate', 'Mix', 'Splitter', 'Process', 'Count', 'Concat', 'Watch',
		'Pulse', 'Sequence', 'Tween', 'Data', 'OSCIn', 'OSCOut', 'CloudIn', 'CloudOut',
		'Display', 'NeoPixel', 'Encoder', 'DCCThrottle', 'DCCFunction', 'Scene', 'Cases',
	];

	// Canvas-only widgets: with no cable they do nothing on a board (a
	// Text note, a picture), so Push and the standalone Export leave
	// them out instead of refusing the patch (Phil, 2026-12-21). A
	// wired Text still counts - it passes values along.
	var CANVAS_ONLY_TYPE_IDS = ['Text', 'Image'];

	return {
		PORTABLE_TYPE_IDS: PORTABLE_TYPE_IDS,

		/**
		 * dropNotes - {widgets, mappings} without the unwired
		 * canvas-only widgets (CANVAS_ONLY_TYPE_IDS).
		 */
		dropNotes: function(widgets, mappings) {
			var wired = {};
			for(var i = 0; i < mappings.length; i++) {
				wired[mappings[i].viewWID] = true;
				wired[mappings[i].modelWID] = true;
			}
			var kept = widgets.filter(function(w) {
				return !(CANVAS_ONLY_TYPE_IDS.indexOf(w.typeID) !== -1 && !wired[w.wid]);
			});
			return {widgets: kept, mappings: mappings};
		},

		/**
		 * checkPatch - which widgets in a saved/exported patch (the same
		 * {widgets, mappings} shape Patcher#exportPatch/PatchLoader#loadJSON
		 * use) the v1 standalone interpreter can't run.
		 *
		 * @param {object} patch {widgets: [...], mappings: [...]}
		 * @return {object} {compatible: boolean, unsupportedWidgets: [{wid, typeID, title}]}
		 */
		checkPatch: function(patch) {
			var widgets = (patch && patch.widgets) || [],
				unsupportedWidgets = [];

			for(var i = 0; i < widgets.length; i++) {
				var widget = widgets[i];

				if(PORTABLE_TYPE_IDS.indexOf(widget.typeID) === -1) {
					unsupportedWidgets.push({
						wid: widget.wid,
						typeID: widget.typeID,
						title: widget.title,
					});
				}
			}

			return {
				compatible: unsupportedWidgets.length === 0,
				unsupportedWidgets: unsupportedWidgets,
			};
		},
	};
});
