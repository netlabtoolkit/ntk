define([
	'application',
	'utils/PatchFormat',
],
function(app, PatchFormat){

	var PatchLoader = function(options) {
		this.serverAddress = options.serverAddress,
		this.addFunction = options.addFunction,
		this.mapFunction = options.mapFunction,
		this.updateLargestCID = options.updateLargestCID;
	};

	PatchLoader.prototype = {
		save: function(collection, mappings) {
			//var saveWindow = window.open(),
				//saveConfig = {
					//widgets: collection,
					//mappings: mappings,
				//}

			//saveWindow.document.write(JSON.stringify(saveConfig));
		},
		loadJSON: function(JSONString, save) {
			var loadConfig = JSON.parse(JSONString);
			// An export with macros: the flat widgets / mappings are for
			// the board, ntkPatch is the patch as made (Patcher.exportPatch).
			if(loadConfig && loadConfig.ntkPatch && loadConfig.ntkPatch.widgets) {
				loadConfig = loadConfig.ntkPatch;
			}

			var widgets = loadConfig.widgets,
				mappings = loadConfig.mappings,
				widgetViews = [];

			if(save) {
				window.app.vent.trigger('savePatchToServer', {collection: widgets, mappings: mappings});
			}
			else {
				window.app.vent.trigger('loadPatchFileToServer', PatchFormat.stamp({widgets: widgets, mappings: mappings}));
			}

			this.addToPatch(widgets, mappings);
		},
		/**
		 * addToPatch - build these widgets and their cables in the patch
		 * that's open, without clearing it first. loadJSON uses it for a
		 * whole patch, Duplicate for one widget.
		 *
		 * @param {array} widgets - saved widget models
		 * @param {array} mappings - saved mappings
		 * @return {array} the new widget views
		 */
		addToPatch: function(widgets, mappings) {
			var widgetViews = [];

			// Bump the Patcher's own id counter (not this PatchLoader
			// instance - it never adds widgets itself, so a counter
			// scoped to it would be dead code, which is exactly what
			// used to be here) past every id this file uses, before any
			// widget is actually added. Without this, a widget added
			// after loading this patch can mint an id ("n" + counter)
			// that collides with one already in the file - see
			// Patcher.js's updateLargestCID for the fuller story.
			if(this.updateLargestCID) {
				for(var c=widgets.length-1; c>=0; c--) {
					this.updateLargestCID(widgets[c].wid);
				}
			}
			// Add all widgets
			// In the saved order, which is the order they're stacked in:
			// building them backwards flipped which widget was on top at
			// every save and load (and every undo).
			for(var i=0; i<widgets.length; i++) {
				// GroveIn's type was GroveSensor until 2.0.0-alpha.5; older
				// patches load as GroveIn and save with the new name.
				if(widgets[i].typeID === 'GroveSensor') { widgets[i].typeID = 'GroveIn'; }
				var newWidget = this.addFunction(widgets[i].typeID, true, widgets[i].wid);
				// after adding the widget, duplicate the settings by passing them to the widget's own method for doing that
				newWidget.setFromModel(widgets[i]);
				// A patch saved before a widget's inputs were renamed
				// (renamedInlets) also saved the old input list, which
				// setFromModel just put back: the inlets then carried the
				// old names while their cables (renamed below) had the
				// new ones, so a cable couldn't be pulled off (NeoPixel,
				// 2026-12-14). Rename the list's inputs too.
				var renamedIns = newWidget.renamedInlets, savedIns = newWidget.model.get('ins');
				if(renamedIns && _.isArray(savedIns) && _.some(savedIns, function(inlet) { return renamedIns[inlet.to]; })) {
					newWidget.model.set('ins', _.map(savedIns, function(inlet) {
						return renamedIns[inlet.to] ? _.extend({}, inlet, {to: renamedIns[inlet.to]}) : inlet;
					}));
				}

				// A patch saved before a widget gained inputs saved the
				// shorter list, which setFromModel just put back - Display
				// kept three inlets after it got a fourth (2026-12-19).
				// When the saved list is the start of the widget's own,
				// use the widget's own. A list that differs otherwise
				// (inputs a widget makes itself) is left alone.
				var ownIns = newWidget.ins, nowIns = newWidget.model.get('ins');
				if(_.isArray(ownIns) && _.isArray(nowIns) && nowIns.length < ownIns.length &&
				   _.every(nowIns, function(inlet, k) { return inlet && ownIns[k] && inlet.to === ownIns[k].to; })) {
					newWidget.model.set('ins', ownIns.slice());
				}

				widgetViews.push(newWidget);
			}

			// Add all mappings
			for(var i=mappings.length-1; i>=0; i--) {
				// Find the actual model that matches the widget ID (wid)
				var modelSourceView = _.find(widgetViews, function(view) {return mappings[i].modelWID == view.model.get('wid')} ),
					widgetView = _.find(widgetViews, function(view) {return mappings[i].viewWID == view.model.get('wid')} )

				// A mapping for a widget the patch doesn't have - skip it
				// rather than let mapToModel throw on the missing view,
				// which aborted the whole load (every mapping after it
				// was never made). Seen 2026-10-29 in the server's copy
				// after a Pull: mappings with no widgets at all.
				if(!widgetView) {
					console.warn('PatchLoader: skipping a mapping for widget', mappings[i].viewWID, '- not in this patch');
					continue;
				}

				// A cable saved to an input that has since been renamed
				// (Text's X / Y became property inputs, 2026-12-12) goes
				// to the input's new field. Changed in place, so the next
				// save has the new name.
				var renamed = widgetView.renamedInlets && mappings[i].map && widgetView.renamedInlets[mappings[i].map.destinationField];
				if(renamed) { mappings[i].map.destinationField = renamed; }

				// If we have both it means that we are looking at a widget to widget mapping (not a device model)
				if(modelSourceView && widgetView) {

					// A cable to a port that has since moved to a
					// widget's header is drawn to where the port is
					// now, not where the patch saved it (see
					// WidgetMulti's portOffsetY).
					var offsets = mappings[i].offsets;
					if(offsets) {
						var destY = widgetView.portOffsetY ? widgetView.portOffsetY(mappings[i].map.destinationField, 'inlet') : null,
							srcY = modelSourceView.portOffsetY ? modelSourceView.portOffsetY(mappings[i].map.sourceField, 'outlet') : null;
						if(destY !== null || srcY !== null) {
							offsets = JSON.parse(JSON.stringify(offsets));
							if(destY !== null) { offsets.destination.y = destY; }
							if(srcY !== null) { offsets.source.y = srcY; }
						}
					}

					this.mapFunction({
						model: modelSourceView.model,
						IOMapping: mappings[i].map,
						view: widgetView,
						inletOffsets: offsets,
						server: window.location.host == "localhost:9001" ? "127.0.0.1:9001" : window.location.host
					}, true);
				}
				// Otherwise we must be mapping a widget to a device model
				else {

					var typeServerPort = mappings[i].modelWID.split(":");
					var modelType = typeServerPort[0],
						server = typeServerPort[1],
						port = typeServerPort[2];

					this.mapFunction({
						view: widgetView,
						modelType: modelType, // Expectin modeWID to be a descriptive string in this case
						IOMapping: mappings[i].map,
						server: server + ":" + port
					}, true);
				}

			}

			return widgetViews;
		},

	};

	return PatchLoader;
});
