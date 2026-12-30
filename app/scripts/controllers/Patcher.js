define([
	'application',
	'backbone',
	'communicator',
	'SocketAdapter',
	'controllers/MonitorController',
	'cableManager',
	'controllers/PatchLoader',
	'controllers/Timing',
	'views/composite/Widgets',
	'collections/Widgets',
	'models/ArduinoUno',
	'models/ModelMap',
	'views/WidgetMap',
	'models/WidgetConfig',
	'models/OSC',
	'views/AnalogIn/AnalogIn',
	'views/AnalogOut/AnalogOut',
	'views/DigitalIn/DigitalIn',
	'views/DigitalOut/DigitalOut',
	'views/Image/Image',
	'views/Code/Code',
	'views/Blank/Blank',
    'views/Servo/Servo',
    'views/Display/Display',
    'views/OSCIn/OSCIn',
    'views/OSCOut/OSCOut',
    'views/CloudIn/CloudIn',
    'views/CloudOut/CloudOut',
    'views/Splitter/Splitter',
    'views/item/RestrictiveOverlay',
    'views/GroveIn/GroveIn',
    'utils/StandaloneCompatibility',
    'utils/MacroFlatten',
    'utils/PatchFormat',
    'utils/FirmwareCheck',
    'utils/PatchCode',
],
function(app, Backbone, Communicator, SocketAdapter, MonitorController, CableManager, PatchLoader, TimingController, WidgetsView, WidgetsCollection, ArduinoUnoModel, Models, Widgets, WidgetModel, OSCModel, AnalogInView, AnalogOutView, DigitalInView, DigitalOutView, ImageView, CodeView, BlankView, ServoView, DisplayView, OSCInView, OSCOutView, CloudInView, CloudOutView, SplitterView, RestrictiveOverlayView, GroveInView, StandaloneCompatibility, MacroFlatten, PatchFormat, FirmwareCheck, PatchCode){

	var PatcherController = function(region) {
		this.parentRegion = region;
		this.views.mainCanvas = new WidgetsView();
		this.widgetModels = new WidgetsCollection();
		this.hardwareModelInstances = {};

		// New widgets go on a grid, in the first cells nothing on the
		// canvas covers - see placeNewWidget()/findFreeGridSlots().

		// Create a patch loader / saver for reloading in JSON "patches"
		this.patchLoader = new PatchLoader({
			//serverAddress: 'localhost',
			serverAddress: '127.0.0.1',
			addFunction: this.onExternalAddWidget.bind(this),
			mapFunction: this.mapToModel.bind(this),
			updateLargestCID: this.updateLargestCID.bind(this),
		});

		window.OO = this;
	};

	PatcherController.prototype = {
		/**
		 * All structural views associated with this module
		 *
		 * @return {object}
		 */
		views: {},
		/**
		 * All currently active widgets
		 *
		 * @return {Array}
		 */
		widgets: [],
		widgetMappings: [],
		hardwareModelInstances: {},
		largestCID: 1,
		initialize: function() {
			this.attachMainViews();
		},
		/**
		 * Add the main view to the parent region
		 *
		 * @return
		 */
		attachMainViews: function() {
			// Create a timing controller for registering frame-based callbacks
			window.app.timingController = new TimingController();
			// Bind to a socket server
			Communicator.socketAdapter = new SocketAdapter();
			MonitorController.initialize();

			if(this.parentRegion) {
				this.parentRegion.show(this.views.mainCanvas);
				$('#patcherRegion').append(new RestrictiveOverlayView().render().el);
			}

			this.addEventListeners();
		},
        /**
         * add all event listeners for objects this controller is managing
         *
         * @return {void}
         */
		addEventListeners: function() {
			window.app.vent.on('ToolBar:addWidget', this.onExternalAddWidget, this);
			window.app.vent.on('ToolBar:savePatch', this.savePatch, this);
			window.app.vent.on('ToolBar:exportPatch', this.exportPatch, this);
			window.app.vent.on('ToolBar:pushPatchToDevice', this.pushPatchToDevice, this);
			window.app.vent.on('ToolBar:pullPatchFromDevice', this.pullPatchFromDevice, this);
			window.app.vent.on('pushPatchResult', this.onPushPatchResult, this);
			window.app.vent.on('pullPatchResult', this.onPullPatchResult, this);
			window.app.vent.on('ToolBar:loadPatch', this.loadPatch, this);
			window.app.vent.on('ToolBar:clearPatch', this.clearPatch, this);
			this.trackUnsavedEdits();
			window.app.vent.on('receivedDeviceModelUpdate', function(data) {
				data = JSON.parse(data);

				var hardwareModel = this.hardwareModelInstances[data.modelType];

				// A CloudOut in this patch already wrote this value into the
				// shared Cloud model (flagged noRetrigger, so a CloudIn on
				// the same topic skipped it). When the broker sends it back
				// the value hasn't changed, so set() fires nothing and the
				// CloudIn never updated (2026-12-02). Every message from
				// the broker is news, so pass it on regardless.
				if(hardwareModel && /^Cloud:/.test(data.modelType) && hardwareModel.model.get(data.field) === data.value) {
					hardwareModel.model.trigger('change', hardwareModel.model, {});
				}
				hardwareModel && hardwareModel.model.set(data.field, data.value);
				hardwareModel && (hardwareModel.model.active = true);
			}, this);

			window.app.cableManager = new CableManager();
			this.setupCanvas();
			this.setupUndo();
			this.setupSelection();
			this.setupLevels();
			window.app.vent.on('Widget:removeMapping', this.removeMappingFromWidget, this);


			window.app.vent.on('updateWidgetModelFromServer', this.updateWidgetModelFromServer, this);
			window.app.vent.on('updateWidgetMappingFromServer', this.updateWidgetMappingFromServer, this);

		},
		/**
		 * setupUndo - Edit > Undo / Redo for the patch (2026-12-14,
		 * plans/README.md "Canvas editing order" step 2). Snapshots: after
		 * each structural edit - a widget added, deleted or moved, a
		 * display box moved, a cable connected or removed, a patch
		 * cleared, imported or pulled - the patch is kept as Save writes
		 * it; undo loads the one before, redo the one after. Turning a
		 * dial or typing a value isn't an edit on its own (it rides along
		 * in the next snapshot).
		 *
		 * Edits are noticed after every mouse-up (and after each patch
		 * load) by comparing the patch's layout with the last snapshot's,
		 * so no edit needs its own hook.
		 *
		 * @return {void}
		 */
		/**
		 * setupSelection - selecting widgets (2026-12-14,
		 * plans/multi-select.md). Click a widget to select it, Shift-click
		 * to add or take it out, drag on the empty canvas for a rubber
		 * band (Space-drag pans, since 2026-12-16). Selected widgets are
		 * outlined; dragging one moves them all, Delete removes them,
		 * Edit > Duplicate (Cmd+D) copies them with the cables between
		 * them. Clicking the empty canvas clears it.
		 *
		 * @return {void}
		 */
		setupSelection: function() {
			var self = this;
			this.selection = [];
			var isTextField = function(el) {
				return el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT|BUTTON|OPTION)$/.test(el.tagName));
			};
			// A field that takes typed text, where Space is a character.
			var isTypingField = function(el) {
				if(!el) { return false; }
				if(el.isContentEditable || el.tagName === 'TEXTAREA') { return true; }
				return el.tagName === 'INPUT' && /^(text|search|number|email|url|password|tel|)$/i.test(el.getAttribute('type') || '');
			};
			// Capture phase: some widgets stop the mouse-down reaching
			// the document (NeoPixel's).
			document.addEventListener('mousedown', function(e) {
				var region = document.getElementById('patcherRegion');
				if(!region || !region.contains(e.target) || e.button !== 0) { return; }
				// Space held: drag pans, even over a widget, which
				// neither moves nor gets selected.
				if(self.spaceHeld) {
					e.stopPropagation();
					self.startPan(e);
					return;
				}
				if(e.target.ntkCable) {
					self.setSelection([]);
					self.selectCable(e.target.ntkCable);
					e.preventDefault();
					return;
				}
				var el = e.target.closest && e.target.closest('.widget'),
					view = el && _.find(self.widgets, function(v) { return v.el === el; });
				if(view && e.altKey && !e.shiftKey && !isTextField(e.target) &&
				   ((self.zoom || 1) < 1 || $(e.target).closest('.dragHandle').length)) {
					self.altDragCopy(view, e);
					return;
				}
				if(view) {
					if(e.shiftKey && !isTextField(e.target)) {
						// Toggle, and don't start a drag.
						self.setSelection(_.contains(self.selection, view) ? _.without(self.selection, view) : self.selection.concat([view]));
						e.stopPropagation();
						e.preventDefault();
					}
					else if(!_.contains(self.selection, view)) {
						self.setSelection([view]);
					}
				}
				else if(!e.shiftKey && (e.target === region || $(e.target).is('#patcherRegion > .widgets, svg.patchCables'))) {
					self.setSelection([]);
					self.selectCable(null);
				}
			}, true);
			// Edit > Deselect All (Shift+Cmd+A), and Esc: Cmd+D stays
			// Duplicate, as in Keynote / Figma / the Finder (Photoshop
			// uses it to deselect - Phil, 2026-12-15).
			document.addEventListener('contextmenu', function(e) {
				if(e.target && e.target.ntkCable) { self.cableMenu(e.target.ntkCable, e); }
			}, true);
			window.app.deselectAll = function() {
				self.setSelection([]);
				self.selectCable(null);
			};
			// Delete / Backspace removes the selection (not while typing).
			// Hold Space to pan by dragging, as in Figma, Photoshop,
			// Illustrator (Phil, 2026-12-16). Space no longer scrolls the
			// canvas. Not while typing, or on a focused button/menu,
			// where Space is that control's own key.
			var spaceUp = function() {
				self.spaceHeld = false;
				$('#patcherRegion').removeClass('spacePan');
			};
			$(document).on('keydown', function(e) {
				// Only a field you type into keeps Space: a checkbox,
				// radio, button or menu clicked last kept the focus and
				// stopped panning (Watch's graph box, Data's radios -
				// 2026-12-17), so it gives the focus up instead.
				var focused = document.activeElement;
				if(e.key === ' ' && !e.metaKey && !e.ctrlKey && !e.altKey && !isTypingField(focused)) {
					e.preventDefault();
					if(focused && focused !== document.body && isTextField(focused)) { focused.blur(); }
					if(!self.spaceHeld) {
						self.spaceHeld = true;
						$('#patcherRegion').addClass('spacePan');
					}
				}
			});
			$(document).on('keyup', function(e) {
				if(e.key === ' ') { spaceUp(); }
			});
			$(window).on('blur', spaceUp);
			$(document).on('keydown', function(e) {
				if(e.key === 'Escape' && !isTextField(document.activeElement)) {
					// With nothing selected, Escape leaves the macro
					// that's showing.
					if(!self.selection.length && !self.selectedCable && self.level) {
						self.exitMacro();
						return;
					}
					window.app.deselectAll();
					return;
				}
				if(e.key === 'ArrowUp' && e.metaKey && self.level && !isTextField(document.activeElement)) {
					e.preventDefault();
					self.exitMacro();
					return;
				}
				if((e.key === 'Backspace' || e.key === 'Delete') && !isTextField(document.activeElement)) {
					if(self.selectedCable) {
						e.preventDefault();
						self.deleteCable(self.selectedCable);
					}
					else if(self.selection.length) {
						e.preventDefault();
						self.deleteSelection();
					}
				}
			});
			window.app.tidyUp = function() { self.tidyUp(); };
			window.app.arrange = function(kind) { self.arrange(kind); };
			window.app.duplicateSelected = function() {
				var views = _.filter(self.selection, function(v) { return _.contains(self.widgets, v); });
				if(views.length) {
					self.duplicateWidgets(views);
				}
				else {
					self.showToast('Click a widget to duplicate it');
				}
			};
		},
		/**
		 * setupLevels - macros (plans/macro-widget.md, 2026-12-17). The
		 * widgets inside a macro carry its wid in their `macro`
		 * attribute, and the canvas shows one level at a time: the patch
		 * itself (level null) or the inside of one macro. A bar at the
		 * top shows where you are; Esc (with nothing selected) or Cmd+Up
		 * goes back out. Each level remembers where it was panned.
		 *
		 * @return {void}
		 */
		setupLevels: function() {
			var self = this,
				isPort = function(m) { return /^Macro(In|Out)$/.test(m.get('typeID')); };
			this.level = null;
			this.levelViews = {};
			this.widgetModels.on('remove', function(m) {
				if(isPort(m) || m.get('typeID') === 'Macro' || m.get('macro')) { self.scheduleMacroRefresh(); }
			});
			this.widgetModels.on('change:macro', function() { self.scheduleMacroRefresh(); });
			// The map in a macro's body follows what's inside (Macro.drawMap):
			// a widget inside moved, or a cable made or removed.
			this.widgetModels.on('change:offsetLeft change:offsetTop', function(m) {
				if(m.get('macro')) { self.scheduleMacroRefresh(); }
			});
			window.app.vent.on('updateModelMappings', function() { if(self.level) { self.scheduleMacroRefresh(); } });
			// The macro you're in, or else a selected one.
			window.app.exportMacro = function() { self.exportMacro(); };
			window.app.importMacro = function() { self.importMacro(); };
			window.app.insertMacroText = function(text, name) { self.insertMacroText(text, name); };
			window.app.unpackMacro = function() {
				var macro = self.level ? self.findWidget(self.level) : _.find(self.selection, function(v) { return v.typeID === 'Macro'; });
				self.unpackMacro(macro);
			};
			window.app.makeMacro = function() {
				self.makeMacro(_.filter(self.selection, function(v) { return _.contains(self.widgets, v); }));
			};
			this.widgetModels.on('change:title change:offsetTop change:macroPort change:isTrigger change:isNext', function(m) {
				if(isPort(m)) { self.scheduleMacroRefresh(); }
			});
		},
		findWidget: function(wid) {
			if(!wid) { return null; }
			return _.find(this.widgets, function(v) { return v.model.get('wid') === wid; }) || null;
		},
		// The widgets directly inside a macro (not inside macros in it).
		macroMembers: function(wid) {
			if(!wid) { return []; }
			return _.filter(this.widgets, function(v) { return v.model.get('macro') === wid; });
		},
		// The widgets on the level showing.
		levelWidgets: function() {
			return _.filter(this.widgets, function(v) { return !v.$el.hasClass('outsideLevel'); });
		},
		/**
		 * applyLevel - show the widgets and cables of the level showing
		 * and hide the rest. A widget whose macro is gone counts as on
		 * the patch's top level, so nothing can get lost out of sight.
		 *
		 * @return {void}
		 */
		applyLevel: function() {
			var self = this, wids = {};
			_.each(this.widgets, function(v) { wids[v.model.get('wid')] = v; });
			if(this.level && !wids[this.level]) { this.level = null; }
			var level = this.level;
			var on = function(v) {
				var m = v.model.get('macro');
				return (m && wids[m] ? m : null) === level;
			};
			_.each(this.widgets, function(v) { v.$el.toggleClass('outsideLevel', !on(v)); });
			_.each(this.widgets, function(v) {
				var shown = on(v);
				_.each(v.cables, function(c) {
					var src = _.find(self.widgets, function(w) { return w.model === c.model; });
					if(c.cable && c.cable.setHidden) { c.cable.setHidden(!(shown && src && on(src))); }
				});
			});
			this.setSelection(_.filter(this.selection || [], on));
			$('body').toggleClass('insideMacro', !!level);
			this.updateMenuState();
			this.updateMacroBar();
			_.each(this.widgets, function(v) {
				if(v.syncPortCables && on(v)) { v.syncPortCables(); }
			});
		},
		// The widget itself if it's on the level showing, or else the
		// macro holding it that is (null if neither is).
		shownFor: function(view) {
			var guard = 0;
			while(view && view.$el.hasClass('outsideLevel') && guard++ < 50) {
				view = this.findWidget(view.model.get('macro'));
			}
			return view || null;
		},
		enterMacro: function(wid) {
			if(this.findWidget(wid)) { this.goToLevel(wid); }
		},
		// Up one level, with the macro you were in selected.
		exitMacro: function() {
			if(!this.level) { return; }
			var from = this.findWidget(this.level);
			this.goToLevel(from ? (from.model.get('macro') || null) : null);
			if(from) { this.setSelection([from]); }
		},
		goToLevel: function(wid) {
			wid = wid || null;
			if(wid === this.level) { return; }
			if((this.zoom || 1) !== 1) { this.setZoom(1); }
			this.levelViews[this.level || ''] = this.gridOrigin();
			this.selectCable(null);
			this.setSelection([]);
			this.level = wid;
			this.applyLevel();
			this.updateCanvasExtent();
			var saved = this.levelViews[wid || ''],
				scroller = document.getElementById('patcherRegion');
			if(saved && scroller) {
				// Twice, as in restoreView: the canvas grows to the view.
				for(var i=0; i<2; i++) {
					var margin = this.canvasMargin || {x: 0, y: 0};
					this.ignoreScroll = true;
					scroller.scrollLeft = margin.x + saved.x;
					scroller.scrollTop = margin.y + saved.y;
					this.updateCanvasExtent();
				}
			}
			else {
				this.showOverview(true);
			}
		},
		/**
		 * updateMacroBar - "Patch › Light sensor" at the top of the
		 * window while inside a macro; click a name to go back to it.
		 *
		 * @return {void}
		 */
		updateMacroBar: function() {
			var self = this,
				$bar = $('.macroBar');
			if(!this.level) { $bar.remove(); return; }
			if(!$bar.length) { $bar = $('<div class="macroBar"></div>').appendTo(document.body); }
			var path = [], wid = this.level, guard = 0;
			while(wid && guard++ < 50) {
				var v = this.findWidget(wid);
				if(!v) { break; }
				path.unshift(v);
				wid = v.model.get('macro');
			}
			$bar.empty();
			// Back up one level: to the patch, or the macro this one is in.
			var parent = path.length > 1 ? path[path.length - 2] : null;
			$('<button class="macroBack"></button>')
				.text('‹ Back to ' + (parent ? (parent.model.get('title') || 'Macro') : 'Patch'))
				.attr('title', 'Back out of this macro (Esc or Cmd+Up)')
				.on('click', function() { self.exitMacro(); })
				.appendTo($bar);
			$('<button class="macroBack macroUnpack"></button>')
				.text('Unpack')
				.attr('title', 'Take everything out of this macro and remove it (Edit > Unpack Macro, Shift+Cmd+U)')
				.on('click', function() { self.unpackMacro(self.findWidget(self.level)); })
				.appendTo($bar);
			$('<a class="macroCrumb"></a>').text('Patch').on('click', function() { self.goToLevel(null); }).appendTo($bar);
			_.each(path, function(v, i) {
				$('<span class="macroSep">›</span>').appendTo($bar);
				var $crumb = $('<a class="macroCrumb"></a>').text(v.model.get('title') || 'Macro').appendTo($bar);
				if(i < path.length - 1) {
					$crumb.on('click', function() { self.goToLevel(v.model.get('wid')); });
				}
				else {
					$crumb.addClass('current');
				}
			});
		},
		/**
		 * makeMacro - Edit > Make Macro (plans/macro-widget.md step 2):
		 * the selected widgets move inside a new macro, which sits where
		 * they were. Inside, they keep their places and the cables
		 * between them. Each cable crossing the selection's edge is split
		 * at a new Macro In or Macro Out: one Macro In per outside source
		 * (a source feeding several widgets inside is one inlet), one
		 * Macro Out per inside outlet that feeds widgets outside. Pin
		 * connections stay as they are. One undo step.
		 *
		 * @param {array} views - the widgets to put inside
		 * @return {object|null} the new macro's view
		 */
		makeMacro: function(views) {
			var self = this;
			if(window.app.monitoring && window.app.monitoring.active) {
				window.app.vent.trigger('Monitor:blockedEdit');
				return null;
			}
			views = _.filter(views || [], function(v) { return _.contains(self.widgets, v) && !v.$el.hasClass('outsideLevel'); });
			// Inside a macro, a Macro In / Out is a port of that macro: it
			// stays. On the patch's top level it belongs to no macro yet,
			// so it goes in and becomes one of the new macro's ports.
			var ports = this.level ? _.filter(views, function(v) { return /^Macro(In|Out)$/.test(v.typeID); }) : [];
			views = _.difference(views, ports);
			if(!views.length) {
				this.showToast(ports.length ? 'Macro In and Out stay where they are' : 'Select the widgets to put in a macro');
				return null;
			}
			if((this.zoom || 1) !== 1) { this.setZoom(1); }
			var level = this.level,
				num = function(v) { return parseFloat(v) || 0; },
				inside = {}, byWid = {};
			_.each(views, function(v) { inside[v.model.get('wid')] = true; });
			_.each(this.widgets, function(v) { byWid[v.model.get('wid')] = v; });
			var box = {
				left: _.min(_.map(views, function(v) { return num(v.model.get('offsetLeft')); })),
				top: _.min(_.map(views, function(v) { return num(v.model.get('offsetTop')); })),
				right: _.max(_.map(views, function(v) { return num(v.model.get('offsetLeft')) + 148; })),
			};

			// The cables crossing the edge, grouped by where they come from.
			var groups = function(list) {
				var out = [], key = {};
				_.each(list, function(m) {
					var k = m.modelWID + '\u0000' + m.map.sourceField;
					if(!key[k]) { key[k] = {modelWID: m.modelWID, sourceField: m.map.sourceField, to: []}; out.push(key[k]); }
					key[k].to.push({wid: m.viewWID, field: m.map.destinationField, offsets: m.offsets});
				});
				return out;
			};
			var widgetCable = function(m) { return String(m.modelWID).indexOf(':') === -1 && byWid[m.modelWID] && byWid[m.viewWID]; };
			var incoming = groups(_.filter(this.widgetMappings, function(m) { return widgetCable(m) && inside[m.viewWID] && !inside[m.modelWID]; })),
				outgoing = groups(_.filter(this.widgetMappings, function(m) { return widgetCable(m) && inside[m.modelWID] && !inside[m.viewWID]; }));
			// Ports in the order of what they connect to, top to bottom.
			var yOf = function(g, end) {
				return end === 'in' ? _.min(_.map(g.to, function(t) { return num(byWid[t.wid].model.get('offsetTop')); }))
					: num(byWid[g.modelWID].model.get('offsetTop'));
			};
			incoming = _.sortBy(incoming, function(g) { return yOf(g, 'in'); });
			outgoing = _.sortBy(outgoing, function(g) { return yOf(g, 'out'); });

			// Take the crossing cables off, at the inlets they end at.
			var unplug = function(wid, field) {
				var v = byWid[wid];
				v.unMapInlet({target: {dataset: {field: field}}});
				v.$('.inlet[data-field="' + field + '"]').removeClass('connected');
			};
			_.each(incoming.concat(outgoing), function(g) {
				_.each(g.to, function(t) { unplug(t.wid, t.field); });
			});

			// The macro, where the widgets were, and its ports inside.
			var add = function(type, left, top) {
				self.onExternalAddWidget(type);
				var v = self.widgets[self.widgets.length - 1];
				v.$el.css({left: left, top: top});
				v.model.set({offsetLeft: left, offsetTop: top});
				return v;
			};
			this.loadingPatch = true;   // no port refresh / sync until it's all wired
			var macro, ins, outs;
			try {
				macro = add('Macro', box.left, box.top);
				var mwid = macro.model.get('wid');
				_.each(views, function(v) { v.model.set('macro', mwid); });
				// Placed while the new macro's level is set, so they join it.
				this.level = mwid;
				ins = _.map(incoming, function(g, i) {
					var v = add('MacroIn', box.left - 200, yOf(g, 'in'));
					v.model.set({macroPort: i + 1, title: self.portName(byWid[g.modelWID], g.sourceField, 'in')});
					return v;
				});
				outs = _.map(outgoing, function(g, i) {
					var v = add('MacroOut', box.right + 52, yOf(g, 'out'));
					v.model.set({macroPort: i + 1, title: self.portName(byWid[g.modelWID], g.sourceField, 'out')});
					return v;
				});
				// A cable into a widget's trigger makes its Macro In the
				// macro's trigger; one from a widget's next makes its
				// Macro Out the macro's next (the first of each).
				var isHeader = function(list, field) {
					return _.some(list || [], function(port) { return port.to === field && port.header; });
				};
				var trig = _.find(ins, function(v, i) {
					return _.some(incoming[i].to, function(t) { return isHeader(byWid[t.wid].model.get('ins'), t.field); });
				});
				if(trig) { trig.model.set({isTrigger: true, title: 'trigger'}); }
				var nxt = _.find(outs, function(v, i) {
					return isHeader(byWid[outgoing[i].modelWID].model.get('outs'), outgoing[i].sourceField);
				});
				if(nxt) { nxt.model.set({isNext: true, title: 'next'}); }
				// Ports that would sit on top of each other move down.
				_.each([ins, outs], function(list) {
					var last = -Infinity;
					_.each(list, function(v) {
						var t = Math.max(num(v.model.get('offsetTop')), last + 150);
						v.$el.css({top: t});
						v.model.set('offsetTop', t);
						last = t;
					});
				});
				this.level = level;
			}
			finally {
				this.loadingPatch = false;
				this.level = level;
			}
			this.refreshMacroPorts();

			// Inside first (their ports have to be showing to be measured).
			this.level = macro.model.get('wid');
			this.applyLevel();
			_.each(incoming, function(g, i) {
				_.each(g.to, function(t) { self.connectPorts(ins[i], 'out', byWid[t.wid], t.field); });
			});
			_.each(outgoing, function(g, i) {
				self.connectPorts(byWid[g.modelWID], g.sourceField, outs[i], 'in');
			});
			// Then outside.
			this.level = level;
			this.applyLevel();
			_.each(incoming, function(g, i) {
				self.connectPorts(byWid[g.modelWID], g.sourceField, macro, 'in' + ins[i].model.get('macroPort'));
			});
			_.each(outgoing, function(g, i) {
				_.each(g.to, function(t) { self.connectPorts(macro, 'out' + outs[i].model.get('macroPort'), byWid[t.wid], t.field); });
			});
			window.app.vent.trigger('updateModelMappings', this.widgetMappings);
			this.setSelection([macro]);
			this.updateCanvasExtent();
			window.app.patchDirty = true;
			this.recordEdit();
			this.showToast('Made a macro of ' + views.length + (views.length === 1 ? ' widget' : ' widgets') + ' - double-click it to go inside');
			return macro;
		},
		/**
		 * unpackMacro - Edit > Unpack Macro, or Unpack in the bar inside
		 * a macro (plans/macro-widget.md step 4): the reverse of Make
		 * Macro. What's inside comes out onto the macro's level, where
		 * the macro is now; each cable through a Macro In or Out is
		 * joined back into one; the Macro Ins and Outs and the macro
		 * itself go. Macros inside it stay macros. One undo step.
		 *
		 * @param {object} macro - the macro's view
		 * @return {array} the widgets that came out
		 */
		unpackMacro: function(macro) {
			var self = this;
			if(!macro || macro.typeID !== 'Macro') { this.showToast('Select a macro to unpack'); return []; }
			if(window.app.monitoring && window.app.monitoring.active) {
				window.app.vent.trigger('Monitor:blockedEdit');
				return [];
			}
			var mwid = macro.model.get('wid'),
				level = macro.model.get('macro') || null,
				num = function(v) { return parseFloat(v) || 0; },
				byWid = {};
			if(level && !this.findWidget(level)) { level = null; }
			_.each(this.widgets, function(v) { byWid[v.model.get('wid')] = v; });
			var members = this.macroMembers(mwid),
				isPort = function(v) { return /^Macro(In|Out)$/.test(v.typeID); },
				ports = _.filter(members, isPort),
				rest = _.reject(members, isPort),
				portOf = {};
			_.each(ports, function(v) { portOf[v.model.get('wid')] = v; });

			// The cables to make: through each Macro In, from what feeds
			// the macro's inlet to what the Macro In feeds; through each
			// Macro Out, from what feeds it to what the macro's outlet
			// feeds. A Macro In wired straight to a Macro Out joins the
			// two outside ends.
			var outsideTo = function(field) {
				return _.filter(self.widgetMappings, function(m) { return m.modelWID === mwid && m.map.sourceField === field && byWid[m.viewWID]; });
			};
			var joins = [];
			_.each(ports, function(p) {
				var k = p.model.get('macroPort'), pwid = p.model.get('wid');
				if(p.typeID === 'MacroIn') {
					var from = _.find(self.widgetMappings, function(m) { return m.viewWID === mwid && m.map.destinationField === 'in' + k && byWid[m.modelWID]; });
					if(!from) { return; }
					_.each(_.filter(self.widgetMappings, function(m) { return m.modelWID === pwid && byWid[m.viewWID]; }), function(m) {
						var dst = portOf[m.viewWID];
						if(dst && dst.typeID === 'MacroOut') {
							_.each(outsideTo('out' + dst.model.get('macroPort')), function(o) {
								joins.push({src: from.modelWID, sf: from.map.sourceField, dst: o.viewWID, df: o.map.destinationField});
							});
						}
						else if(!dst) {
							joins.push({src: from.modelWID, sf: from.map.sourceField, dst: m.viewWID, df: m.map.destinationField});
						}
					});
				}
				else {
					var into = _.find(self.widgetMappings, function(m) { return m.viewWID === pwid && byWid[m.modelWID] && !portOf[m.modelWID]; });
					if(!into) { return; }
					_.each(outsideTo('out' + k), function(o) {
						joins.push({src: into.modelWID, sf: into.map.sourceField, dst: o.viewWID, df: o.map.destinationField});
					});
				}
			});

			// Out where the macro is now (it may have moved since).
			var dx = 0, dy = 0;
			if(rest.length) {
				dx = num(macro.model.get('offsetLeft')) - _.min(_.map(rest, function(v) { return num(v.model.get('offsetLeft')); }));
				dy = num(macro.model.get('offsetTop')) - _.min(_.map(rest, function(v) { return num(v.model.get('offsetTop')); }));
			}
			if((this.zoom || 1) !== 1) { this.setZoom(1); }
			this.goToLevel(level);
			_.each(ports, function(p) { p.removeWidget(null, false); });
			_.each(rest, function(v) {
				if(level) { v.model.set('macro', level); } else { v.model.unset('macro'); }
			});
			macro.removeWidget(null, false);   // nothing left inside it
			this.applyLevel();
			_.each(rest, function(v) {
				var left = num(v.model.get('offsetLeft')) + dx, top = num(v.model.get('offsetTop')) + dy;
				v.$el.css({left: left, top: top});
				v.model.set({offsetLeft: left, offsetTop: top});
				v.updateCables && v.updateCables();
			});
			_.each(joins, function(j) {
				if(byWid[j.src] && byWid[j.dst] && _.contains(self.widgets, byWid[j.src]) && _.contains(self.widgets, byWid[j.dst])) {
					self.connectPorts(byWid[j.src], j.sf, byWid[j.dst], j.df);
				}
			});
			window.app.vent.trigger('updateModelMappings', this.widgetMappings);
			this.setSelection(rest);
			this.updateCanvasExtent();
			window.app.patchDirty = true;
			this.recordEdit();
			this.showToast('Unpacked ' + rest.length + (rest.length === 1 ? ' widget' : ' widgets'));
			return rest;
		},
		/**
		 * exportMacro - File > Export Macro: the selected macro (or the
		 * one you're inside), with everything in it, to a .ntkmacro
		 * file - the same copy Copy makes, with the macro's name.
		 */
		exportMacro: function() {
			var self = this,
				macro = _.find(this.selection, function(v) { return v.typeID === 'Macro'; }) || this.findWidget(this.level);
			if(!macro || !window.ntkElectron || !window.ntkElectron.saveMacroFile) {
				this.showToast('Select a macro to export');
				return;
			}
			var snapshot = this.copyOf([macro]),
				name = macro.model.get('title') || 'Macro';
			snapshot.ntkMacro = 1;
			PatchFormat.stamp(snapshot);
			snapshot.name = name;
			window.ntkElectron.saveMacroFile({
				defaultName: name.replace(/[\\/:*?"<>|]/g, '-') + '.ntkmacro',
				text: JSON.stringify(snapshot, null, 1),
			}).then(function(r) {
				if(r && r.path) { self.showToast('Exported ' + name); }
				else if(r && r.error) { self.showToast('Could not export: ' + r.error); }
			});
		},
		/**
		 * importMacro - File > Import Macro: a .ntkmacro file's macro
		 * into the patch, on the level showing, as Paste puts it.
		 */
		importMacro: function() {
			var self = this;
			if(!window.ntkElectron || !window.ntkElectron.openMacroFile) { return; }
			window.ntkElectron.openMacroFile().then(function(r) {
				if(!r) { return; }
				if(r.error) { self.showToast('Could not open: ' + r.error); return; }
				self.insertMacroText(r.text, r.name);
			});
		},
		// A .ntkmacro file's text into the patch (Import Macro, and the
		// examples' Macros folder).
		insertMacroText: function(text, name) {
			var snapshot;
			try { snapshot = JSON.parse(text); } catch(e) { snapshot = null; }
			if(!snapshot || snapshot.ntkSelection !== 1) {
				this.showToast((name || 'That file') + " isn't an NTK macro");
				return;
			}
			var tooNew = PatchFormat.tooNew(snapshot);
			if(tooNew) {
				window.alert(tooNew.replace('This patch', 'This macro'));
				return;
			}
			// A macro file is someone's patch too: its code waits for Run
			// code (utils/PatchCode.js).
			PatchCode.pause(snapshot);
			this.pasteWidgets(snapshot);
		},
		/**
		 * portName - a Macro In / Out's title from the port it stands in
		 * for: the outlet's own name, or the widget's when the outlet is
		 * just "out".
		 */
		portName: function(view, field, kind) {
			var outlet = _.find(view.model.get('outs') || [], function(o) { return o.to === field; }),
				name = outlet && outlet.title && !/^(out|output) *[0-9]*$/i.test(outlet.title) ? outlet.title : (view.model.get('title') || view.typeID);
			return String(name).toLowerCase().slice(0, 14);
		},
		/**
		 * connectPorts - a cable from one widget's outlet to another's
		 * inlet, as dropping it by hand makes (WidgetMulti's onDrop).
		 * Both widgets must be showing.
		 */
		connectPorts: function(src, sourceField, dst, destinationField) {
			var $out = src.$('.outlet[data-field="' + sourceField + '"]').first(),
				$in = dst.$('.inlet[data-field="' + destinationField + '"]').first();
			if(!$out.length || !$in.length) { return; }
			var width = parseFloat(src.model.get('width')) || 148;
			this.mapToModel({
				view: dst,
				model: src.model,
				IOMapping: {sourceField: sourceField, destinationField: destinationField},
				inletOffsets: {
					source: {x: width - 8, y: dst.unzoomed($out.position()).top + 12},
					destination: {x: 5, y: dst.unzoomed($in.position()).top + 12},
				},
			});
			$in.addClass('connected');
		},
		scheduleMacroRefresh: function() {
			var self = this;
			clearTimeout(this.macroRefreshTimer);
			this.macroRefreshTimer = setTimeout(function() {
				if(self.loadingPatch) { self.scheduleMacroRefresh(); return; }
				self.refreshMacroPorts();
				self.applyLevel();
			}, 0);
		},
		/**
		 * refreshMacroPorts - each macro's inlets and outlets from the
		 * MacroIn / MacroOut widgets inside it: one port each, top to
		 * bottom by their place on the canvas, labeled with their
		 * titles. Each keeps its `macroPort` number for life; a new one, or
		 * a pasted copy of one already there, gets the next free number.
		 * Cables to a port that's gone are removed.
		 *
		 * @return {void}
		 */
		refreshMacroPorts: function() {
			var self = this,
				num = function(v) { return parseInt(String(v.model.get('wid')).replace(/\D/g, ''), 10) || 0; },
				top = function(v) { return parseFloat(v.model.get('offsetTop')) || 0; };
			_.each(_.filter(this.widgets, function(v) { return v.typeID === 'Macro'; }), function(macro) {
				var members = self.macroMembers(macro.model.get('wid'));
				var portsOf = function(type) {
					var list = _.sortBy(_.filter(members, function(v) { return v.typeID === type; }), num),
						used = {}, needs = [], next = 1;
					// The oldest keeps a number two share (the original
					// over its pasted copy).
					_.each(list, function(v) {
						var p = parseInt(v.model.get('macroPort'), 10);
						if(p > 0 && !used[p]) { used[p] = true; } else { needs.push(v); }
					});
					_.each(needs, function(v) {
						while(used[next]) { next++; }
						used[next] = true;
						v.model.set('macroPort', next);
					});
					return _.sortBy(list, top);
				};
				// A Macro In set as the trigger (Out as next) is the port on
				// the macro's title bar (plans/control-flow.md), not one in
				// its body. The first one set counts.
				var trigger = null, next = null;
				var ins = _.map(portsOf('MacroIn'), function(v) {
					var p = v.model.get('macroPort'), port = {title: v.model.get('title') || ('in ' + p), to: 'in' + p};
					if(v.model.get('isTrigger') && !trigger) { trigger = port; port.header = true; }
					return port;
				});
				var outs = _.map(portsOf('MacroOut'), function(v) {
					var p = v.model.get('macroPort'), port = {title: v.model.get('title') || ('out ' + p), from: 'out' + p, to: 'out' + p};
					if(v.model.get('isNext') && !next) { next = port; port.header = true; }
					return port;
				});
				var defaults = {};
				_.each(ins.concat(outs), function(port) {
					if(macro.model.get(port.to) === undefined) { defaults[port.to] = 0; }
				});
				if(macro.model.get('memberCount') !== members.length) { defaults.memberCount = members.length; }
				if(_.keys(defaults).length) { macro.model.set(defaults); }
				var bodyIns = _.reject(ins, function(p) { return p.header; }),
					bodyOuts = _.reject(outs, function(p) { return p.header; });
				if(JSON.stringify([ins, outs, bodyIns, bodyOuts]) === JSON.stringify([macro.model.get('ins') || [], macro.model.get('outs') || [], macro.model.get('bodyIns') || [], macro.model.get('bodyOuts') || []])) {
					macro.drawMap && macro.drawMap();
					return;
				}
				var inFields = _.pluck(ins, 'to'), outFields = _.pluck(outs, 'to');
				_.each((macro.cables || []).slice(), function(c) {
					if(c.map && !_.contains(inFields, c.map.destinationField)) {
						macro.unMapInlet({target: {dataset: {field: c.map.destinationField}}});
					}
				});
				_.each(self.widgets, function(v) {
					_.each((v.cables || []).slice(), function(c) {
						if(c.model === macro.model && c.map && !_.contains(outFields, c.map.sourceField)) {
							v.unMapInlet({target: {dataset: {field: c.map.destinationField}}});
							v.$('.inlet[data-field="' + c.map.destinationField + '"]').removeClass('connected');
						}
					});
				});
				macro.model.set({
					ins: ins,
					outs: outs,
					bodyIns: bodyIns,
					bodyOuts: bodyOuts,
					triggerField: trigger ? trigger.to : '',
					nextField: next ? next.to : '',
				});
				macro.render();
				macro.syncPortCables();
				// A port that became the trigger or next (or stopped
				// being one): its cables outside change color.
				_.each(self.widgets, function(v) {
					_.each(v.cables || [], function(c) {
						if(c.cable && v.markTriggerCable && (v === macro || c.model === macro.model)) { v.markTriggerCable(c.cable); }
					});
				});
			});
		},
		/**
		 * updateMenuState - dim Make Macro without a selection, and
		 * Unpack / Export Macro without a macro selected or open
		 * (electronApp.js's 'menu-state').
		 */
		updateMenuState: function() {
			if(!window.ntkElectron || !window.ntkElectron.setMenuState) { return; }
			var macro = !!this.level || _.some(this.selection || [], function(v) { return v.typeID === 'Macro'; }),
				state = {makeMacro: !!(this.selection && this.selection.length), unpackMacro: macro, exportMacro: macro},
				key = JSON.stringify(state);
			if(key === this.lastMenuState) { return; }
			this.lastMenuState = key;
			window.ntkElectron.setMenuState(state);
		},
		setSelection: function(views) {
			_.each(this.selection || [], function(v) { v.$el.removeClass('selectedWidget'); });
			this.selection = _.uniq(views);
			this.updateMenuState();
			_.each(this.selection, function(v) { v.$el.addClass('selectedWidget'); });
			if(this.selection.length) { this.selectCable(null); }
			// Cables to and from the selection are highlighted.
			var models = _.map(this.selection, function(v) { return v.model; }),
				selection = this.selection;
			_.each(this.widgets, function(v) {
				_.each(v.cables || [], function(c) {
					c.cable.setState && c.cable.setState('related', _.contains(selection, v) || _.contains(models, c.model));
				});
			});
		},
		/**
		 * selectCable - a clicked cable is highlighted, and Delete /
		 * Backspace removes it (as dragging its inlet end away does).
		 *
		 * @param {Cable|null} cable
		 * @return {void}
		 */
		selectCable: function(cable) {
			if(this.selectedCable && this.selectedCable !== cable && this.selectedCable.setState) {
				this.selectedCable.setState('selected', false);
			}
			this.selectedCable = cable && cable.el ? cable : null;
			if(this.selectedCable) { this.selectedCable.setState('selected', true); }
		},
		/**
		 * cableMenu - right-click on a cable: Show Value (a label with
		 * the last value through it, saved on the mapping) and Delete
		 * Cable. Electron's own menu; the page toggles the value if
		 * there's no Electron.
		 */
		cableMenu: function(cable, e) {
			var self = this;
			e.preventDefault();
			this.setSelection([]);
			this.selectCable(cable);
			var on = !!(cable.map && cable.map.showValue),
				act = function(choice) {
					if(choice === 'toggleValue') { self.toggleCableValue(cable); }
					else if(choice === 'delete') { self.deleteCable(cable); }
				};
			if(window.ntkElectron && window.ntkElectron.cableMenu) {
				window.ntkElectron.cableMenu({showValue: on}).then(act);
			}
			else { act('toggleValue'); }
		},
		toggleCableValue: function(cable) {
			if(!cable || !cable.map || !cable.el) { return; }
			if(cable.map.showValue) { delete cable.map.showValue; }
			else { cable.map.showValue = true; }
			cable.setShowValue(!!cable.map.showValue, cable.sourceModel && cable.sourceModel.get(cable.map.sourceField));
			this.recordEdit();
		},
		deleteCable: function(cable) {
			var view = cable.owner, field = cable.field;
			this.selectCable(null);
			if(!view || !field) { return; }
			view.unMapInlet({target: {dataset: {field: field}}});
			view.$('.inlet[data-field="' + field + '"]').removeClass('connected');
			this.recordEdit();
		},
		// One widget, or none (null).
		selectWidget: function(view) {
			this.setSelection(view ? [view] : []);
		},
		/**
		 * rubberBand - drag on the empty canvas: every widget the box
		 * touches is selected (joins the selection with Shift - without,
		 * the mouse-down already cleared it).
		 *
		 * @param {Event} e - the mouse-down
		 * @return {void}
		 */
		rubberBand: function(e) {
			var self = this,
				x0 = e.clientX, y0 = e.clientY,
				$box = $('<div class="rubberBand"></div>').appendTo(document.body),
				before = this.selection.slice();
			e.preventDefault();
			var rect = function(ev) {
				return {left: Math.min(x0, ev.clientX), top: Math.min(y0, ev.clientY), right: Math.max(x0, ev.clientX), bottom: Math.max(y0, ev.clientY)};
			};
			var move = function(ev) {
				var r = rect(ev);
				$box.css({left: r.left, top: r.top, width: r.right - r.left, height: r.bottom - r.top});
				var hit = _.filter(self.widgets, function(v) {
					if(!v.el.offsetParent) { return false; }   // on another level
					var b = v.el.getBoundingClientRect();
					return b.right > r.left && b.left < r.right && b.bottom > r.top && b.top < r.bottom;
				});
				self.setSelection(before.concat(hit));
			};
			var up = function() {
				$box.remove();
				$(document).off('mousemove', move).off('mouseup', up);
			};
			$(document).on('mousemove', move).on('mouseup', up);
		},
		/**
		 * Group drag: WidgetMulti's own drag calls these, and the other
		 * selected widgets follow the one being dragged.
		 */
		/**
		 * tidyUp - Edit > Tidy Up (plans/canvas-tidy.md): lay widgets out
		 * by signal flow - sources on the left, what they feed to the
		 * right - on the grid. Only the selected widgets (two or more),
		 * from where their top-left already was - never the whole patch
		 * unasked, so arrangements someone cares about elsewhere stay
		 * (Phil, 2026-12-15). Cmd+A first to tidy everything.
		 * Each group of connected widgets is laid out on its own, and the
		 * groups (and unwired widgets) are packed in rows to suit the
		 * window's shape.
		 * Display boxes stay put. One undo step.
		 *
		 * @return {void}
		 */
		tidyUp: function() {
			if(window.app.monitoring && window.app.monitoring.active) {
				window.app.vent.trigger('Monitor:blockedEdit');
				return;
			}
			var self = this,
				GRID = 20,
				CARD_LEFT = 25,        // the card's corner, as Snap to Grid places it (WidgetMulti)
				COL = 180,             // a widget is 148 wide, plus room for cables
				ROW_GAP = 40,
				GROUP_GAP = 60,
				up20 = function(v) { return Math.ceil(v / GRID) * GRID; },
				views = _.filter(this.selection, function(v) {
					return _.contains(self.widgets, v) && v.el && v.el.offsetParent;
				});
			if(views.length < 2) { this.showToast('Select the widgets to tidy (Cmd+A for all)'); return; }

			// The graph: cables between the widgets being tidied.
			var byWid = {}, out = {}, inn = {};
			_.each(views, function(v) {
				var w = String(v.model.get('wid'));
				byWid[w] = v; out[w] = []; inn[w] = [];
			});
			_.each(this.widgetMappings, function(m) {
				var s = String(m.modelWID), d = String(m.viewWID);
				if(byWid[s] && byWid[d] && s !== d && out[s].indexOf(d) === -1) {
					out[s].push(d);
					inn[d].push(s);
				}
			});
			var x = function(w) { return byWid[w].el.offsetLeft; },
				y = function(w) { return byWid[w].el.offsetTop; },
				height = function(w) { return up20(byWid[w].el.offsetHeight + ROW_GAP); },
				// Reading order: widgets within about half a widget's
				// height of each other count as one row, left to right
				// within it - a slightly uneven row keeps its order.
				wids = (function() {
					var byY = _.sortBy(_.keys(byWid), y), rows = [], row = null;
					_.each(byY, function(w) {
						if(!row || y(w) - y(row[0]) > 80) { row = []; rows.push(row); }
						row.push(w);
					});
					return _.flatten(_.map(rows, function(r) { return _.sortBy(r, x); }));
				})();

			// Connected groups, top first.
			var seen = {}, groups = [];
			_.each(wids, function(w) {
				if(seen[w]) { return; }
				var group = [], queue = [w];
				seen[w] = true;
				while(queue.length) {
					var n = queue.shift();
					group.push(n);
					_.each(out[n].concat(inn[n]), function(m) {
						if(!seen[m]) { seen[m] = true; queue.push(m); }
					});
				}
				groups.push(group);
			});

			// One group: columns by the longest cable chain from a source,
			// a loop's back cable set aside; rows ordered to cut crossings.
			var layoutGroup = function(group) {
				var state = {}, edges = [], preds = {}, succs = {}, layer = {};
				_.each(group, function(w) { preds[w] = []; succs[w] = []; layer[w] = 0; });
				var visit = function(w) {
					state[w] = 1;
					_.each(out[w], function(d) {
						if(state[d] === 1) { return; }   // back to a widget on this path: a loop
						edges.push([w, d]);
						preds[d].push(w);
						succs[w].push(d);
						if(!state[d]) { visit(d); }
					});
					state[w] = 2;
				};
				var roots = _.sortBy(group, function(w) { return (inn[w].length ? 1e9 : 0) + y(w); });
				_.each(roots, function(w) { if(!state[w]) { visit(w); } });
				// Longest path: relax until nothing changes (no loops left).
				for(var changed = true, guard = 0; changed && guard < group.length + 1; guard++) {
					changed = false;
					_.each(edges, function(e) {
						if(layer[e[1]] < layer[e[0]] + 1) { layer[e[1]] = layer[e[0]] + 1; changed = true; }
					});
				}
				var cols = [];
				_.each(_.sortBy(group, y), function(w) {
					(cols[layer[w]] = cols[layer[w]] || []).push(w);
				});
				var index = function(col) {
					var at = {};
					_.each(col, function(w, i) { at[w] = i; });
					return at;
				};
				var sortBy = function(c, ref, links) {
					var at = index(cols[ref]), cur = index(cols[c]);
					cols[c] = _.sortBy(cols[c], function(w) {
						var ns = _.filter(links[w], function(n) { return at[n] !== undefined; });
						if(!ns.length) { return cur[w]; }
						return _.reduce(ns, function(sum, n) { return sum + at[n]; }, 0) / ns.length;
					});
				};
				var c;
				for(c = 1; c < cols.length; c++) { sortBy(c, c - 1, preds); }
				for(c = cols.length - 2; c >= 0; c--) { sortBy(c, c + 1, succs); }
				for(c = 1; c < cols.length; c++) { sortBy(c, c - 1, preds); }

				var place = {}, tallest = 0;
				_.each(cols, function(col, ci) {
					var top = 0;
					_.each(col, function(w) {
						place[w] = {x: ci * COL, y: top};
						top += height(w);
					});
					tallest = Math.max(tallest, top);
				});
				// Its footprint: the last column's widget is 148 wide,
				// and the last row needs no gap under it.
				return {place: place, width: (cols.length - 1) * COL + 160, height: tallest - ROW_GAP};
			};

			// The groups (wired ones first, in their top-to-bottom order;
			// unwired widgets after, each on its own), packed in rows
			// across like words in a paragraph. Every row width is tried,
			// and the one whose overall shape best fits the window wins -
			// four separate pairs come out 2 x 2, not one tall column
			// (Phil, 2026-12-15).
			// Groups (and unwired widgets) in reading order of their first
			// widget, so a row of widgets stays in its order.
			var laidOut = [];
			_.each(groups, function(group) {
				if(group.length > 1) { laidOut.push(layoutGroup(group)); }
				else {
					var one = {}; one[group[0]] = {x: 0, y: 0};
					laidOut.push({place: one, width: 160, height: height(group[0]) - ROW_GAP});
				}
			});
			var region = document.getElementById('patcherRegion'),
				usable = this.usableView(region),
				viewW = usable.width, viewH = usable.height,
				pack = function(maxW) {
					var spots = [], rowX = 0, rowY = 0, rowH = 0, w = 0;
					_.each(laidOut, function(g) {
						if(rowX > 0 && rowX + g.width > maxW) { rowY += rowH + GROUP_GAP; rowX = 0; rowH = 0; }
						spots.push({x: rowX, y: rowY});
						rowX += up20(g.width + GROUP_GAP);
						rowH = up20(Math.max(rowH, g.height));
						w = Math.max(w, rowX - GROUP_GAP);
					});
					return {spots: spots, width: w, height: rowY + rowH};
				};
			// The fewest rows that fit across the window: a row stays a
			// row, and wraps only when it's too wide (Phil, 2026-12-15 -
			// picking the most compact block turned a row of four into
			// 2 x 2). If nothing fits across, the narrowest.
			var best = null, widths = [], run = 0;
			_.each(laidOut, function(g) { run += up20(g.width + GROUP_GAP); widths.push(run); });
			_.each(widths, function(maxW) {
				var p = pack(maxW);
				p.fits = p.width <= viewW;
				if(!best ||
				   (p.fits && !best.fits) ||
				   (p.fits && best.fits && p.width > best.width) ||
				   (!p.fits && !best.fits && p.width < best.width)) {
					best = p;
				}
			});

			var left0 = _.min(_.map(wids, x)), top0 = _.min(_.map(wids, y));
			left0 = Math.round((left0 + CARD_LEFT) / GRID) * GRID - CARD_LEFT;
			top0 = Math.round(top0 / GRID) * GRID;
			var target = {};
			_.each(laidOut, function(g, i) {
				var spot = best.spots[i];
				_.each(g.place, function(p, w) { target[w] = {left: left0 + spot.x + p.x, top: top0 + spot.y + p.y}; });
			});

			var moves = [];
			_.each(target, function(t, w) {
				var el = byWid[w].el;
				if(el.offsetLeft !== t.left || el.offsetTop !== t.top) {
					moves.push({view: byWid[w], from: {left: el.offsetLeft, top: el.offsetTop}, to: t});
				}
			});
			if(!moves.length) { this.showToast('Already tidy'); return; }
			this.showToast('Tidied ' + moves.length + ' widget' + (moves.length === 1 ? '' : 's') + ' - Cmd+Z to undo');
			this.slideWidgets(moves);
		},
		/**
		 * arrange - Edit > Align (plans/canvas-tidy.md step 3), for the
		 * selected widgets:
		 *   tops / lefts - line them up on the topmost top / leftmost
		 *     left edge (two or more widgets);
		 *   spreadX / spreadY - equal gaps between them, the outer two
		 *     staying put (three or more).
		 * They slide there, on the grid when Snap to Grid is on. One
		 * undo step.
		 *
		 * @param {string} kind tops, lefts, spreadX or spreadY
		 * @return {void}
		 */
		arrange: function(kind) {
			if(window.app.monitoring && window.app.monitoring.active) {
				window.app.vent.trigger('Monitor:blockedEdit');
				return;
			}
			var self = this,
				spread = kind === 'spreadX' || kind === 'spreadY',
				need = spread ? 3 : 2,
				views = _.filter(this.selection, function(v) {
					return _.contains(self.widgets, v) && v.el && v.el.offsetParent;
				});
			if(views.length < need) {
				this.showToast('Select ' + need + ' or more widgets first');
				return;
			}
			var snap = window.ntkSnapToGrid !== false,
				snapX = function(v) { return snap ? Math.round((v + 25) / 20) * 20 - 25 : Math.round(v); },
				snapY = function(v) { return snap ? Math.round(v / 20) * 20 : Math.round(v); },
				box = function(v) { return {left: v.el.offsetLeft, top: v.el.offsetTop, width: v.el.offsetWidth, height: v.el.offsetHeight}; },
				to = {};
			if(kind === 'tops') {
				var top = _.min(_.map(views, function(v) { return v.el.offsetTop; }));
				_.each(views, function(v) { to[v.cid] = {left: v.el.offsetLeft, top: top}; });
			}
			else if(kind === 'lefts') {
				var left = _.min(_.map(views, function(v) { return v.el.offsetLeft; }));
				_.each(views, function(v) { to[v.cid] = {left: left, top: v.el.offsetTop}; });
			}
			else if(spread) {
				var horiz = kind === 'spreadX',
					pos = horiz ? 'left' : 'top', size = horiz ? 'width' : 'height',
					sorted = _.sortBy(views, function(v) { return box(v)[pos]; }),
					first = box(sorted[0]), last = box(sorted[sorted.length - 1]),
					used = _.reduce(sorted, function(sum, v) { return sum + box(v)[size]; }, 0),
					gap = (last[pos] + last[size] - first[pos] - used) / (sorted.length - 1),
					at = first[pos];
				_.each(sorted, function(v, i) {
					var b = box(v), t = {left: b.left, top: b.top};
					if(i > 0 && i < sorted.length - 1) {
						t[pos] = horiz ? snapX(at) : snapY(at);
					}
					to[v.cid] = t;
					at += b[size] + gap;
				});
			}
			else { return; }
			var moves = [];
			_.each(views, function(v) {
				var t = to[v.cid];
				if(t && (t.left !== v.el.offsetLeft || t.top !== v.el.offsetTop)) {
					moves.push({view: v, from: {left: v.el.offsetLeft, top: v.el.offsetTop}, to: t});
				}
			});
			if(!moves.length) { this.showToast('Already lined up'); return; }
			this.slideWidgets(moves);
		},
		/**
		 * slideWidgets - move widgets to new places over a moment, their
		 * cables following, so it's clear what moved (Tidy Up). Recorded
		 * as one undo step when they arrive. A second slide started
		 * before the first ends finishes the first at once.
		 *
		 * @param {Array} moves [{view, from: {left, top}, to: {left, top}}]
		 * @return {void}
		 */
		SLIDE_MS: 300,
		slideWidgets: function(moves) {
			var self = this;
			if(this.sliding) { this.sliding.finish(); }
			var start = null, frame = null,
				ease = function(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; },
				cablesFollow = function() {
					// Only widgets on show: a hidden one would read its
					// position as 0, 0 (WidgetMulti's updateCables).
					_.each(self.levelWidgets(), function(v) { if(v && v.updateCables) { v.updateCables(); } });
				},
				place = function(k) {
					_.each(moves, function(m) {
						m.view.$el.css({
							left: Math.round(m.from.left + (m.to.left - m.from.left) * k),
							top: Math.round(m.from.top + (m.to.top - m.from.top) * k),
						});
					});
					cablesFollow();
				},
				finish = function() {
					if(frame) { cancelAnimationFrame(frame); frame = null; }
					self.sliding = null;
					place(1);
					self.updateCanvasExtent();
					self.recordEdit();
					window.app.patchDirty = true;
				},
				step = function(now) {
					if(start === null) { start = now; }
					var t = Math.min(1, (now - start) / self.SLIDE_MS);
					if(t >= 1) { finish(); return; }
					place(ease(t));
					frame = requestAnimationFrame(step);
				};
			this.sliding = {finish: finish};
			frame = requestAnimationFrame(step);
		},
		/**
		 * altDragCopy - Option-drag a widget (by its title, or anywhere
		 * on it when zoomed out) to drag off a copy, leaving the original
		 * where it was, cables and all. A selected widget brings the
		 * rest of the selection, with the cables between them (like
		 * Duplicate). Nothing is copied until the mouse moves, so an
		 * Option-click is just a click. One undo step, on the drop.
		 *
		 * @param {object} view the widget pressed on
		 * @param {MouseEvent} e the mousedown
		 * @return {void}
		 */
		altDragCopy: function(view, e) {
			var self = this,
				group = _.contains(this.selection, view) ? this.selection.slice() : [view],
				x0 = e.clientX, y0 = e.clientY;
			// The original mustn't start dragging itself.
			e.stopPropagation();
			e.preventDefault();
			if(!_.contains(this.selection, view)) { this.setSelection([view]); }
			var move = function(ev) {
				if(Math.abs(ev.clientX - x0) + Math.abs(ev.clientY - y0) < 4) { return; }
				done();
				var copies = self.pasteWidgets(self.copyOf(group), {inPlace: true}) || [],
					lead = copies[_.indexOf(group, view)] || copies[0];
				if(!lead) { return; }
				// Hand the drag to the copy: a mouse-down where the press
				// began, on the same spot of the copy (which sits exactly
				// on the original). The mouse moves still coming drag it.
				var grip = (self.zoom || 1) < 1 ? lead.el : (lead.$('.dragHandle')[0] || lead.el),
					down = new MouseEvent('mousedown', {bubbles: true, cancelable: true, view: window,
						clientX: x0, clientY: y0, screenX: e.screenX, screenY: e.screenY, button: 0, buttons: 1});
				grip.dispatchEvent(down);
				grip.dispatchEvent(new MouseEvent('mousemove', {bubbles: true, cancelable: true, view: window,
					clientX: ev.clientX, clientY: ev.clientY, screenX: ev.screenX, screenY: ev.screenY, button: 0, buttons: 1}));
			};
			var done = function() {
				document.removeEventListener('mousemove', move, true);
				document.removeEventListener('mouseup', done, true);
			};
			document.addEventListener('mousemove', move, true);
			document.addEventListener('mouseup', done, true);
		},
		groupDragStart: function(view) {
			this.groupDrag = null;
			if(this.selection.length < 2 || !_.contains(this.selection, view)) { return; }
			// Canvas positions (offsetLeft/Top), not jQuery's position(),
			// which is in screen pixels and shrinks when zoomed out.
			var at = function(v) { return {left: v.el.offsetLeft, top: v.el.offsetTop}; };
			this.groupDrag = {
				start: at(view),
				others: _.map(_.without(this.selection, view), function(v) {
					return {view: v, start: at(v)};
				}),
			};
		},
		groupDragMove: function(view, position) {
			var drag = this.groupDrag;
			if(!drag) { return; }
			var dx = position.left - drag.start.left,
				dy = position.top - drag.start.top;
			_.each(drag.others, function(o) {
				o.view.$el.css({left: o.start.left + dx, top: o.start.top + dy});
				if(o.view.updateCables) { o.view.updateCables(); }
			});
		},
		groupDragEnd: function() {
			this.groupDrag = null;
		},
		deleteSelection: function() {
			if(window.app.monitoring && window.app.monitoring.active) {
				window.app.vent.trigger('Monitor:blockedEdit');
				return;
			}
			var views = this.selection.slice();
			this.setSelection([]);
			_.each(views, function(v) { v.removeWidget(); });
			this.recordEdit();
		},
		/**
		 * copyOf - these widgets as a clipboard snapshot: each one's
		 * model as Save writes it, its pin connections, and the cables
		 * between them (cables from widgets outside it are left out).
		 * The marker field lets Paste tell it from other clipboard text.
		 *
		 * @param {array} views
		 * @return {object} {ntkSelection, widgets, mappings}
		 */
		copyOf: function(views) {
			var ids = {}, self = this;
			// A macro brings what's inside it, and theirs (macro step 3).
			views = views.slice();
			var withInsides = function(v) {
				if(v.typeID !== 'Macro') { return; }
				_.each(self.macroMembers(v.model.get('wid')), function(m) {
					if(!_.contains(views, m)) { views.push(m); withInsides(m); }
				});
			};
			_.each(views.slice(), withInsides);
			var widgets = _.map(views, function(view) {
				var copy = JSON.parse(JSON.stringify(view.model.toJSON()));
				ids[copy.wid] = true;
				// The switch that connects it to the board: the one its
				// checkbox shows - 'activeOut' on an output widget
				// (NeoPixel, Servo...), 'active' on an input one. An
				// output widget's 'active' lets values in through its
				// inlets: switching that off stopped a pasted NeoPixel
				// hearing its AnalogIn.
				if(view.enableDevice !== undefined) {
					copy.deviceSwitch = view.el.querySelector('[rv-checked="widget:activeOut"]') ? 'activeOut' : 'active';
				}
				return copy;
			});
			var mappings = _.chain(this.widgetMappings)
				.filter(function(m) {
					// A pin connection, or a cable between two of these.
					return ids[m.viewWID] && (String(m.modelWID).indexOf(':') !== -1 || ids[m.modelWID]);
				})
				.map(function(m) { return JSON.parse(JSON.stringify(m)); })
				.value();
			return {ntkSelection: 1, widgets: widgets, mappings: mappings};
		},
		duplicateWidgets: function(views) {
			this.pasteWidgets(this.copyOf(views));
		},
		/**
		 * pasteWidgets - new widgets from a copyOf snapshot, with fresh
		 * ids, selected. Built the way a loaded patch is (PatchLoader's
		 * addToPatch). They land 40px (two grid dots) down and right of where they were
		 * copied (past earlier copies), or at the top left of the view
		 * if that's out of sight (pasting into another patch, or after
		 * panning away). Copies of widgets that read or drive the board
		 * come in switched off, so two widgets don't drive one pin; tick
		 * one to connect it (it keeps its pin). Undoable.
		 *
		 * @param {object} snapshot
		 * @return {void}
		 */
		pasteWidgets: function(snapshot, options) {
			options = options || {};
			if(window.app.monitoring && window.app.monitoring.active) {
				window.app.vent.trigger('Monitor:blockedEdit');
				return;
			}
			if(!snapshot || !snapshot.widgets || !snapshot.widgets.length) { return; }
			var self = this,
				STEP = 40,
				num = function(v) { return parseFloat(v) || 0; },
				copiedIds = {};
			_.each(snapshot.widgets, function(w) { copiedIds[w.wid] = true; });
			// Widgets inside a copied macro keep their places inside it;
			// only the rest are placed (macro step 3).
			var isInside = function(w) { return !!(w.macro && copiedIds[w.macro]); };
			var widgets = _.reject(snapshot.widgets, isInside),
				minL = _.min(_.map(widgets, function(w) { return num(w.offsetLeft); })),
				minT = _.min(_.map(widgets, function(w) { return num(w.offsetTop); })),
				maxL = _.max(_.map(widgets, function(w) { return num(w.offsetLeft); })),
				maxT = _.max(_.map(widgets, function(w) { return num(w.offsetTop); }));

			// Past any earlier copies, so pasting twice gives two you can see.
			var lead = widgets[0], dx = STEP, dy = STEP;
			var taken = function(d) {
				return self.widgetModels.some(function(m) {
					return num(m.get('offsetLeft')) === num(lead.offsetLeft) + d && num(m.get('offsetTop')) === num(lead.offsetTop) + d;
				});
			};
			while(taken(dx) && dx < STEP * 20) { dx += STEP; }
			dy = dx;
			// Option-drag (altDragCopy): right where the originals are,
			// to be dragged off.
			if(options.inPlace) { dx = dy = 0; }
			// Out of sight there? Then the top left of the view.
			var region = document.getElementById('patcherRegion'),
				origin = this.gridOrigin(),
				z = this.zoom || 1,
				view = {left: origin.x, top: origin.y, right: origin.x + region.clientWidth / z, bottom: origin.y + region.clientHeight / z};
			if(!options.inPlace && (maxL + dx < view.left || minL + dx > view.right - 100 || maxT + dy < view.top || minT + dy > view.bottom - 100)) {
				dx = origin.x + this.GRID_START_LEFT - minL;
				dy = origin.y + this.GRID_START_TOP - minT;
			}
			// New widgets always land on the grid (Phil, 2026-12-15): the
			// first copy's card corner on a dot, the rest keeping their
			// places relative to it. (Not an Option-drag copy, which sits
			// on its original until dragged, and snaps then.)
			if(!options.inPlace) {
				var leadL = num(lead.offsetLeft) + dx, leadT = num(lead.offsetTop) + dy;
				dx += Math.round((leadL + 25) / 20) * 20 - 25 - leadL;
				dy += Math.round(leadT / 20) * 20 - leadT;
			}

			var newIds = {}, switchedOff = 0;
			// Every new id first: a widget inside a macro can come before
			// its macro in the list.
			_.each(snapshot.widgets, function(w) {
				self.largestCID++;
				newIds[w.wid] = 'n' + self.largestCID;
			});
			var copies = _.map(snapshot.widgets, function(w) {
				var copy = JSON.parse(JSON.stringify(w)), inside = isInside(w);
				copy.wid = newIds[w.wid];
				copy.offsetLeft = num(w.offsetLeft) + (inside ? 0 : dx);
				copy.offsetTop = num(w.offsetTop) + (inside ? 0 : dy);
				// Its display box moves along by the same amount (by the
				// 40px step even when the widgets jump into view: the
				// display is on the screen, not the canvas).
				if(w.left !== undefined && w.top !== undefined) {
					copy.left = num(w.left) + STEP;
					copy.top = num(w.top) + STEP;
				}
				// Inside a macro that's pasted too, or else on the level
				// showing. A pasted Macro In / Out gets a port of its own
				// if its macro already has that one (refreshMacroPorts).
				if(w.macro && newIds[w.macro]) { copy.macro = newIds[w.macro]; }
				else if(self.level) { copy.macro = self.level; }
				else { delete copy.macro; }
				if(copy.deviceSwitch && copy[copy.deviceSwitch]) {
					copy[copy.deviceSwitch] = false;
					switchedOff++;
				}
				delete copy.deviceSwitch;
				return copy;
			});
			var mappings = _.chain(snapshot.mappings || [])
				.filter(function(m) { return newIds[m.viewWID] && (String(m.modelWID).indexOf(':') !== -1 || newIds[m.modelWID]); })
				.map(function(m) {
					var c = JSON.parse(JSON.stringify(m));
					c.viewWID = newIds[m.viewWID];
					if(newIds[m.modelWID]) { c.modelWID = newIds[m.modelWID]; }
					return c;
				})
				.value();

			var newViews;
			this.loadingPatch = true;
			try {
				newViews = this.patchLoader.addToPatch(copies, mappings) || [];
			}
			finally {
				this.loadingPatch = false;
			}
			_.each(newViews, function(v) { window.app.vent.trigger('addWidget', v.model); });
			window.app.vent.trigger('updateModelMappings', this.widgetMappings);
			window.app.patchDirty = true;
			// Insides of pasted macros out of sight; the rest selected.
			this.refreshMacroPorts();
			this.applyLevel();
			newViews = _.filter(newViews, function(v) { return !v.$el.hasClass('outsideLevel'); });
			this.setSelection(newViews);
			this.updateCanvasExtent();
			// An Option-drag is recorded once, when it's dropped.
			if(!options.inPlace) { this.recordEdit(); }
			if(switchedOff) {
				this.showToast(switchedOff === 1 && newViews.length === 1 ?
					'Copy is switched off - tick it to connect' : 'Board widgets copied switched off - tick to connect');
			}
			return newViews;
		},
		/**
		 * clipboardAction - Edit > Cut / Copy / Paste / Select All
		 * (electronApp.js) when they're for the patch: not while typing
		 * in a field, and Copy / Cut only with widgets selected.
		 * electronApp.js does the clipboard itself.
		 *
		 * @param {string} kind - 'copy', 'cut', 'paste' or 'selectAll'
		 * @param {string} [text] - the clipboard's text, for paste
		 * @return {string|boolean} the text to put on the clipboard
		 *   (copy, cut), true if handled, false to leave it to the page
		 */
		clipboardAction: function(kind, text) {
			if(this.editingText()) { return false; }
			var views = _.filter(this.selection, function(v) { return _.contains(this.widgets, v); }, this);
			if(kind === 'copy' || kind === 'cut') {
				if(!views.length) { return false; }
				var snapshot = JSON.stringify(this.copyOf(views), null, 1);
				// Pasting this back in isn't code from somewhere else.
				this.copiedHere = this.copiedHere || [];
				this.copiedHere.push(snapshot);
				if(this.copiedHere.length > 20) { this.copiedHere.shift(); }
				if(kind === 'cut') {
					this.deleteSelection();
				}
				this.showToast((kind === 'cut' ? 'Cut ' : 'Copied ') + views.length + (views.length === 1 ? ' widget' : ' widgets'));
				return snapshot;
			}
			if(kind === 'paste') {
				var snapshot;
				try { snapshot = JSON.parse(text); } catch(e) { snapshot = null; }
				if(!snapshot || snapshot.ntkSelection !== 1) {
					this.showToast('Nothing to paste - copy some widgets first');
					return true;
				}
				// Widgets copied in another NTK, or text from anywhere:
				// their code waits for Run code (utils/PatchCode.js).
				if(!_.contains(this.copiedHere || [], text)) {
					PatchCode.pause(snapshot);
				}
				this.pasteWidgets(snapshot);
				return true;
			}
			if(kind === 'selectAll') {
				this.setSelection(this.levelWidgets());
				return true;
			}
			return false;
		},
		editingText: function() {
			var el = document.activeElement;
			return !!(el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.closest('.CodeMirror')));
		},
		setupUndo: function() {
			var self = this;
			this.undoStack = [];
			this.undoIndex = -1;
			// Clicking anywhere else leaves a text field. Dragging a widget
			// or a cable doesn't move the focus on its own (jQuery UI
			// stops it), so Cmd+Z then went to the field you'd typed in
			// last, not the patch.
			document.addEventListener('mousedown', function(e) {
				var el = document.activeElement;
				if(el && el !== document.body && !el.contains(e.target) && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable)) {
					el.blur();
				}
			}, true);
			// After the click that follows the mouse-up has run too.
			$(document).on('mouseup', function() {
				setTimeout(function() { self.recordEdit(); }, 50);
			});
			// Edit > Undo / Redo (electronApp.js): text fields keep their
			// own undo; anywhere else it's the patch's.
			window.app.clipboardAction = function(kind, text) { return self.clipboardAction(kind, text); };
			window.app.undoOrText = function(kind) {
				var el = document.activeElement,
					editing = el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.closest('.CodeMirror'));
				if(editing) {
					document.execCommand(kind);
				}
				else if(kind === 'redo') {
					self.redo();
				}
				else {
					self.undo();
				}
			};
		},
		/**
		 * patchLayout - what an undoable edit changes: the widgets, where
		 * they and their display boxes are, and the cables.
		 *
		 * @return {string}
		 */
		patchLayout: function() {
			// Sorted: a reload builds the same patch in another order.
			return JSON.stringify({
				widgets: this.widgetModels.map(function(m) {
					return [m.get('wid'), m.get('typeID'), m.get('offsetLeft'), m.get('offsetTop'), m.get('left'), m.get('top'), m.get('macro') || null];
				}).sort(function(a, b) { return String(a[0]) < String(b[0]) ? -1 : 1; }),
				mappings: _.map(this.widgetMappings, function(m) { return JSON.stringify(m); }).sort(),
			});
		},
		recordEdit: function() {
			if(this.loadingPatch || this.restoringUndo || !this.undoStack) { return; }
			var layout = this.patchLayout(),
				last = this.undoStack[this.undoIndex];
			if(last && last.layout === layout) { return; }
			this.undoStack.length = this.undoIndex + 1;   // an edit drops the redos
			this.undoStack.push({
				layout: layout,
				patch: JSON.stringify({widgets: this.widgetModels.toJSON(), mappings: this.widgetMappings}),
			});
			if(this.undoStack.length > 100) { this.undoStack.shift(); }
			this.undoIndex = this.undoStack.length - 1;
		},
		undo: function() {
			this.recordEdit();   // anything not yet noticed
			if(this.undoIndex <= 0) { this.showToast('Nothing to undo'); return; }
			this.undoIndex--;
			this.restoreSnapshot();
			this.showToast('Undo');
		},
		redo: function() {
			if(this.undoIndex >= this.undoStack.length - 1) { this.showToast('Nothing to redo'); return; }
			this.undoIndex++;
			this.restoreSnapshot();
			this.showToast('Redo');
		},
		restoreSnapshot: function() {
			var snapshot = this.undoStack[this.undoIndex];
			this.restoringUndo = true;
			try {
				this.loadPatch(snapshot.patch, false);
			}
			finally {
				this.restoringUndo = false;
			}
			// Differs from the last save (unless it happens to match).
			window.app.patchDirty = true;
			this.updateCanvasExtent();
		},
		/**
		 * showToast - a short note at the bottom of the window ("Undo",
		 * "Nothing to undo"), so the change doesn't happen silently.
		 *
		 * @param {string} text
		 * @return {void}
		 */
		showToast: function(text) {
			var $toast = $('.ntkToast');
			if(!$toast.length) { $toast = $('<div class="ntkToast" role="status"></div>').appendTo(document.body); }
			$toast.text(text).addClass('shown');
			clearTimeout(this.toastTimer);
			this.toastTimer = setTimeout(function() { $toast.removeClass('shown'); }, 1200);
		},
		/**
		 * setupCanvas - the panning canvas (2026-12-14,
		 * plans/infinite-canvas.md). #patcherRegion scrolls; .widgets
		 * inside it is the canvas the widgets are positioned on, and the
		 * cables' SVG moves onto it too (CableManager puts it on
		 * document.body), so cables scroll with their widgets. Pan with
		 * the scrollbars, a trackpad, or by dragging the empty
		 * background.
		 *
		 * @return {void}
		 */
		setupCanvas: function() {
			var self = this,
				scroller = document.getElementById('patcherRegion'),
				canvas = scroller && scroller.querySelector('.widgets'),
				svg = window.app.cableManager.parentEl;

			if(!canvas) { return; }
			this.canvasEl = canvas;
			svg.classList.add('patchCables');
			canvas.appendChild(svg);
			this.updateCanvasExtent();
			window.app.vent.on('Canvas:overview', this.showOverview, this);
			this.stageLayer();
			window.app.vent.on('Canvas:toggleStage', function() { self.setStageHidden(!self.stageHidden); });
			window.app.vent.on('Canvas:toggleZoom', function() { self.toggleZoom(); });
			window.app.canvasZoom = function(kind) {
				if(kind === 'out') { self.zoomOut(); } else if(kind === 'in') { self.zoomIn(); } else { self.toggleZoom(); }
			};
			// Zoomed out: double-click a spot to zoom back in there.
			$(scroller).on('dblclick', function(e) {
				if((self.zoom || 1) < 1) { e.preventDefault(); self.zoomIn({x: e.clientX, y: e.clientY}); }
			});


			// The canvas grows as widgets move out: checked after every
			// mouse-up (a widget dropped or a panel closed), on resize,
			// and when widgets are added or a patch loads.
			var later = function() { setTimeout(function() { self.updateCanvasExtent(); }, 0); };
			$(document).on('mouseup', later);
			$(window).on('resize', later);
			// Trackpad / scrollbar panning extends the canvas as you go.
			var scrollTimer = null;
			$(scroller).on('scroll', function() {
				if(self.ignoreScroll) { self.ignoreScroll = false; return; }
				clearTimeout(scrollTimer);
				scrollTimer = setTimeout(function() { self.updateCanvasExtent(); }, 150);
			});
			window.app.vent.on('ToolBar:loadPatch ToolBar:addWidget', function() {
				setTimeout(function() { self.updateCanvasExtent(); }, 300);
			});

			// Drag the empty background to select with a box (Shift adds
			// to the selection); hold Space and drag to pan (setupSelection).
			// Only a press on the canvas itself counts - not on a widget,
			// a cable end or a display box.
			$(scroller).on('mousedown', function(e) {
				if(e.button !== 0 || self.spaceHeld || (e.target !== scroller && e.target !== canvas && e.target !== svg)) { return; }
				self.rubberBand(e);
			});
		},
		/**
		 * startPan - Space-drag: the canvas follows the mouse until the
		 * button is let go.
		 *
		 * @param {Event} e - the mouse-down
		 * @return {void}
		 */
		startPan: function(e) {
			var self = this,
				scroller = document.getElementById('patcherRegion');
			if(!scroller) { return; }
			var startX = e.clientX, startY = e.clientY,
				left = scroller.scrollLeft, top = scroller.scrollTop;
			e.preventDefault();
			$(scroller).addClass('panning');
			var move = function(ev) {
				scroller.scrollLeft = left - (ev.clientX - startX);
				scroller.scrollTop = top - (ev.clientY - startY);
			};
			var up = function() {
				$(scroller).removeClass('panning');
				self.updateCanvasExtent();
				$(document).off('mousemove', move).off('mouseup', up);
			};
			$(document).on('mousemove', move).on('mouseup', up);
		},
		/**
		 * updateCanvasExtent - size the canvas to reach half a window
		 * past the furthest widget and past the area in view, so there's
		 * always room to pan on or drag a widget further out. Called
		 * after each pan too.
		 *
		 * @return {void}
		 */
		updateCanvasExtent: function(alsoView) {
			var canvas = this.canvasEl,
				scroller = canvas && canvas.parentNode;
			if(!canvas || !scroller) { return; }
			var margin = this.canvasMargin || (this.canvasMargin = {x: 0, y: 0}),
				z = this.zoom || 1,
				// Everything here is in canvas coordinates (see setZoom).
				cw = scroller.clientWidth / z, ch = scroller.clientHeight / z,
				halfX = Math.round(cw / 2), halfY = Math.round(ch / 2),
				// The visible area, in canvas coordinates.
				viewL = scroller.scrollLeft / z - margin.x, viewT = scroller.scrollTop / z - margin.y,
				minL = viewL, minT = viewT, maxR = viewL + cw, maxB = viewT + ch;
			// A view about to be scrolled to (showOverview): room for it
			// now, so the canvas doesn't grow under the smooth scroll and
			// end it short.
			if(alsoView) {
				minL = Math.min(minL, alsoView.left);
				minT = Math.min(minT, alsoView.top);
				maxR = Math.max(maxR, alsoView.left + cw);
				maxB = Math.max(maxB, alsoView.top + ch);
			}
			_.each(this.widgets, function(view) {
				var el = view && view.el;
				if(!el || !el.offsetParent) { return; }
				minL = Math.min(minL, el.offsetLeft);
				minT = Math.min(minT, el.offsetTop);
				maxR = Math.max(maxR, el.offsetLeft + el.offsetWidth);
				maxB = Math.max(maxB, el.offsetTop + el.offsetHeight);
			});
			// Room on every side: half a window past the furthest widget
			// and past what's in view. Up and left that's the margin
			// before the origin, in whole dots so the grid stays put.
			// The margin only grows: shrinking it moved the canvas under a
			// scroll in progress (a pan, or the overview button's smooth
			// scroll) and the two fought.
			var round20 = function(v) { return Math.ceil(v / 20) * 20; },
				mx = Math.max(margin.x, round20(Math.max(0, -minL) + halfX)),
				my = Math.max(margin.y, round20(Math.max(0, -minT) + halfY)),
				width = maxR + halfX,
				height = maxB + halfY;
			// Size first, so the scroll below isn't clamped to the old size.
			if(this.canvasWidth !== width || this.canvasHeight !== height) {
				this.canvasWidth = width;
				this.canvasHeight = height;
				canvas.style.width = Math.max(0, width) + 'px';
				canvas.style.height = Math.max(0, height) + 'px';
				var svg = window.app.cableManager && window.app.cableManager.parentEl;
				if(svg) {
					svg.setAttribute('width', Math.max(1, width));
					svg.setAttribute('height', Math.max(1, height));
				}
			}
			if(mx !== margin.x || my !== margin.y) {
				var dx = mx - margin.x, dy = my - margin.y;
				margin.x = mx; margin.y = my;
				canvas.style.marginLeft = mx + 'px';
				canvas.style.marginTop = my + 'px';
				// The same part of the canvas stays in view.
				this.ignoreScroll = true;
				scroller.scrollLeft += dx * z;
				scroller.scrollTop += dy * z;
			}
			// Dots line up with the origin (scaled with the canvas).
			scroller.style.backgroundPosition = ((margin.x % 20 + 10) * z) + 'px ' + ((margin.y % 20 + 10) * z) + 'px';
		},
		/**
		 * showOverview - scroll so the top-left-most widget sits where
		 * the first widget of a new patch goes (the overview button by
		 * Add Widgets, ToolBar.js).
		 *
		 * @return {void}
		 */
		showOverview: function(instant) {
			var scroller = document.getElementById('patcherRegion'),
				margin = this.canvasMargin || {x: 0, y: 0},
				minL = Infinity, minT = Infinity;
			if(!scroller) { return; }
			_.each(this.widgets, function(view) {
				var el = view && view.el;
				if(!el || !el.offsetParent) { return; }
				minL = Math.min(minL, el.offsetLeft);
				minT = Math.min(minT, el.offsetTop);
			});
			if(minL === Infinity) { minL = this.GRID_START_LEFT; minT = this.GRID_START_TOP; }
			var z = this.zoom || 1;
			// The top-left widget lands GRID_START_LEFT / TOP screen pixels
			// in, zoomed or not: in canvas units that's less when zoomed
			// out, or it sat under the left toolbar (Phil, 2026-12-15).
			var inL = this.GRID_START_LEFT / z, inT = this.GRID_START_TOP / z;
			// Room for that view first, so the canvas doesn't grow under
			// the smooth scroll and end it short.
			this.updateCanvasExtent({left: minL - inL, top: minT - inT});
			margin = this.canvasMargin || margin;
			scroller.scrollTo({
				left: Math.max(0, (margin.x + minL - inL) * z),
				top: Math.max(0, (margin.y + minT - inT) * z),
				behavior: instant === true ? 'auto' : 'smooth',
			});
		},
		/**
		 * stageLayer - the stage (plans/canvas-zoom.md): display boxes
		 * (.detachedEl - Text's display, Image, Video, HTML, Knob's and
		 * Button's controls) live here, beside the canvas rather than on
		 * it, so they never pan or zoom with the patch, and can be hidden
		 * all at once (setStageHidden). Inside #patcherRegion, so Full
		 * Screen still shows them. WidgetMulti.moveBoxToStage puts each
		 * box here.
		 *
		 * @return {jQuery} the .stage element (empty if there's no canvas)
		 */
		stageLayer: function() {
			var $region = $('#patcherRegion'),
				$stage = $region.children('.stage');
			if(!$stage.length && $region.length) {
				$stage = $('<div class="stage"></div>').appendTo($region);
			}
			return $stage;
		},
		/**
		 * setStageHidden - show or hide every display box at once (the
		 * toolbar's Stage button). Each widget's own show/hide setting
		 * (Text's displayVisible) is left alone. Saved with the patch's
		 * view, not part of undo. Full Screen always shows the stage.
		 *
		 * @param {boolean} hidden
		 * @return {void}
		 */
		setStageHidden: function(hidden) {
			this.stageHidden = !!hidden;
			$('body').toggleClass('stageHidden', this.stageHidden);
			$('.toggleStage').toggleClass('pressed', this.stageHidden)
				.attr('title', this.stageHidden ? 'Show the display boxes (Text, Image, Video...)' : 'Hide the display boxes (Text, Image, Video...)');
		},
		/**
		 * restoreView - after a patch opens, scroll to where it was
		 * panned when it was saved (the patch's `view`, the canvas point
		 * at the window's top left - see SocketAdapter's save). A patch
		 * saved without one (older, imported, an example) opens on the
		 * overview if any widget would start out of sight up or left.
		 *
		 * @param {object} view - {x, y}, or nothing
		 * @return {void}
		 */
		restoreView: function(view) {
			var scroller = document.getElementById('patcherRegion');
			if(!scroller) { return; }
			// A patch opens at 100% (zoomed out again below if it was
			// saved that way), with the stage as it was saved.
			if((this.zoom || 1) !== 1) { this.setZoom(1); }
			this.setStageHidden(!!(view && view.stageHidden));
			this.updateCanvasExtent();
			if(view && view.zoomedOut) { this.zoomOut(); return; }
			if(view && isFinite(view.x) && isFinite(view.y)) {
				// Twice: the first scroll can reach past the canvas as
				// it was, and the canvas grows to the view.
				for(var i=0; i<2; i++) {
					var margin = this.canvasMargin || {x: 0, y: 0};
					this.ignoreScroll = true;
					scroller.scrollLeft = margin.x + view.x;
					scroller.scrollTop = margin.y + view.y;
					this.updateCanvasExtent();
				}
				return;
			}
			// No saved view (an example, or a patch from before views
			// were saved): start at the patch's top-left widget. Only
			// checking for widgets left of / above the view missed a
			// patch opened while panned far up and left - its widgets
			// were all off to the right and below, and the canvas
			// looked empty (2026-12-15).
			this.showOverview(true);
		},
		/**
		 * gridOrigin - where the visible part of the canvas starts, in
		 * canvas coordinates: new widgets go on the grid there, not back
		 * at the canvas's top-left while you're panned away.
		 *
		 * @return {object} {x, y}
		 */
		gridOrigin: function() {
			var scroller = document.getElementById('patcherRegion'),
				margin = this.canvasMargin || {x: 0, y: 0},
				z = this.zoom || 1;
			return {x: scroller ? scroller.scrollLeft / z - margin.x : 0, y: scroller ? scroller.scrollTop / z - margin.y : 0};
		},
		/**
		 * Zoom (plans/canvas-zoom.md step 2): two states, 100% and
		 * zoomed out, where the whole patch fits the window (at 25% to
		 * 50%). CSS zoom on .widgets scales the widgets and cables; the
		 * stage (display boxes) is beside it and doesn't scale.
		 *
		 * Canvas coordinates (widget offsetLeft/Top, saved positions,
		 * cable ends) don't change with zoom. Screen measurements do:
		 * #patcherRegion's scroll position and size are screen pixels,
		 * and the canvas's margin is scaled with it, so
		 * canvas x = scrollLeft / zoom - margin.x.
		 *
		 * Zoomed out is for arranging: pan, select, drag (anywhere on a
		 * widget), delete, cut / copy / paste. The widgets' own controls
		 * don't take the mouse (CSS, .zoomedOut), the stage is hidden,
		 * and a double-click zooms back in there.
		 */
		ZOOM_MIN: 0.25,
		ZOOM_MAX_OUT: 0.5,
		/**
		 * fitZoom - the scale that fits every widget in the window, from
		 * ZOOM_MIN to ZOOM_MAX_OUT.
		 *
		 * @return {object} {z, box} box = the widgets' extent in canvas coordinates
		 */
		fitZoom: function() {
			var region = document.getElementById('patcherRegion'),
				box = this.widgetsExtent(),
				usable = this.usableView(region),
				z = this.ZOOM_MAX_OUT;
			if(box) {
				var pad = 40;
				z = Math.min(usable.width / (box.right - box.left + pad * 2), usable.height / (box.bottom - box.top + pad * 2));
				z = Math.max(this.ZOOM_MIN, Math.min(this.ZOOM_MAX_OUT, z));
			}
			return {z: z, box: box};
		},
		// Every widget's extent, in canvas coordinates (null for none).
		widgetsExtent: function() {
			var box = null;
			_.each(this.widgets, function(view) {
				var el = view && view.el;
				if(!el || !el.offsetParent) { return; }
				var l = el.offsetLeft, t = el.offsetTop, r = l + el.offsetWidth, b = t + el.offsetHeight;
				box = box ? {left: Math.min(box.left, l), top: Math.min(box.top, t), right: Math.max(box.right, r), bottom: Math.max(box.bottom, b)}
					: {left: l, top: t, right: r, bottom: b};
			});
			return box;
		},
		// The part of the window the patch can be seen in, in screen
		// pixels from #patcherRegion's top left: right of the toolbar,
		// left of the round buttons (and the Add Widgets panel, when
		// it's open - the buttons sit beside it).
		usableView: function(region) {
			var left = 80,
				right = ($('.addWidgets').hasClass('open') ? 250 : 0) + 80,
				width = Math.max(100, (region ? region.clientWidth : 900) - left - right),
				height = Math.max(100, region ? region.clientHeight : 700);
			return {left: left, width: width, height: height};
		},
		/**
		 * setZoom - change the scale, keeping a screen point over the
		 * same spot on the canvas (or, zooming out, centering the patch).
		 *
		 * @param {number} z new scale (1 = 100%)
		 * @param {object} [anchor] {x, y} screen point to keep in place
		 * @param {object} [box] canvas rect to center instead of an anchor
		 * @return {void}
		 */
		setZoom: function(z, anchor, box) {
			var region = document.getElementById('patcherRegion'),
				canvas = this.canvasEl;
			if(!region || !canvas) { return; }
			var oldZ = this.zoom || 1,
				margin = this.canvasMargin || {x: 0, y: 0},
				rr = region.getBoundingClientRect(),
				ax = anchor ? anchor.x - rr.left : region.clientWidth / 2,
				ay = anchor ? anchor.y - rr.top : region.clientHeight / 2,
				// The canvas point under the anchor before the change.
				px = (region.scrollLeft + ax) / oldZ - margin.x,
				py = (region.scrollTop + ay) / oldZ - margin.y,
				wasOut = oldZ < 1, out = z < 1;

			this.zoom = z;
			canvas.style.zoom = z === 1 ? '' : z;
			$(region).toggleClass('zoomedOut', out);
			$('body').toggleClass('canvasZoomedOut', out);
			$('.toggleZoom').toggleClass('pressed', out)
				.attr('title', out ? 'Zoom back in (Cmd+0, or double-click a spot)' : 'Zoom out to the whole patch (Cmd+-)');
			// Zoomed out, a widget drags from anywhere on it.
			_.each(this.widgets, function(view) {
				if(view && view.$el && view.$el.data('ui-draggable')) {
					view.$el.draggable('option', 'handle', out ? false : '.dragHandle');
				}
			});
			// The stage hides while zoomed out; the eye button can still
			// show it. Back at 100%, it's as it was.
			if(out && !wasOut) {
				this.stageHiddenBeforeZoom = !!this.stageHidden;
				this.setStageHidden(true);
			}
			else if(!out && wasOut) {
				this.setStageHidden(!!this.stageHiddenBeforeZoom);
			}
			// The dot grid scales too.
			var dot = 20 * z;
			region.style.backgroundSize = dot + 'px ' + dot + 'px';

			this.canvasWidth = this.canvasHeight = null;   // re-size for the new scale
			this.updateCanvasExtent();
			margin = this.canvasMargin || margin;
			this.ignoreScroll = true;
			if(box) {
				var usable = this.usableView(region),
					cx = (box.left + box.right) / 2, cy = (box.top + box.bottom) / 2;
				region.scrollLeft = (margin.x + cx) * z - (usable.left + usable.width / 2);
				region.scrollTop = (margin.y + cy) * z - usable.height / 2;
			}
			else {
				region.scrollLeft = (margin.x + px) * z - ax;
				region.scrollTop = (margin.y + py) * z - ay;
			}
			this.updateCanvasExtent();
		},
		// Zoom out to the whole patch.
		zoomOut: function() {
			var fit = this.fitZoom();
			this.setZoom(fit.z, null, fit.box);
		},
		// Back to 100%, keeping the point under anchor (screen) in place.
		zoomIn: function(anchor) {
			if((this.zoom || 1) === 1) { return; }
			this.setZoom(1, anchor);
		},
		toggleZoom: function(anchor) {
			if((this.zoom || 1) < 1) { this.zoomIn(anchor); } else { this.zoomOut(); }
		},
		onExternalAddWidget: function(widgetType, addedFromLoader, wid) {
			// GroveIn was GroveSensor until 2.0.0-alpha.5 (older patches, pastes).
			if (widgetType === 'GroveSensor') { widgetType = 'GroveIn'; }
			// Structural patch edits are blocked while monitoring (see
			// MonitorController.js's blockAndWarn) - a patch loaded from
			// disk/server still needs to go through here uninterrupted,
			// hence the addedFromLoader check.
			if (!addedFromLoader && window.app.monitoring && window.app.monitoring.active) {
				window.app.vent.trigger('Monitor:blockedEdit');
				return;
			}

			// Zoomed out, adding a widget zooms back in first, so it's
			// placed in view and seen at full size.
			if(!addedFromLoader && (this.zoom || 1) < 1) { this.zoomIn(); }

			var newWidget,
				serverAddress = window.location.host;

				if(serverAddress == "localhost:9001") {
					serverAddress = "127.0.0.1:9001";
				}

			var newModel = new WidgetModel();


			this.widgetModels.add(newModel);

			if(widgetType) {

				// Special cases for Hardware interfacing widgets for now
				if(widgetType === 'AnalogIn') {
					var newWidget = new AnalogInView({
						model: newModel,
						inputMapping: 'A0',
					});

					this.addWidgetToStage(newWidget, addedFromLoader);

					if(!addedFromLoader) {
						this.applyDefaultDeviceToModel(newModel);
						var deviceMapping = this.getDefaultDeviceMapping(serverAddress);
						this.mapToModel({
							view: newWidget,
							modelType: deviceMapping.modelType,
							IOMapping: {sourceField: "A0", destinationField: 'in'},
							server: deviceMapping.server,
						}, addedFromLoader);
					}


					return newWidget;
				}
				else if(widgetType === 'AnalogOut') {
					// The board's own LED, so a new AnalogOut shows something
					// with nothing wired to the board (Phil, 2026-12-18). The
					// pin name "LED" is whichever pin that is on the board it
					// connects to - D11 on the XIAO, D24 on the Pico 2 W, D13
					// over Serial (StandardFirmataModel.resolvePin,
					// 2026-12-21). Taken already? The field starts empty.
					var defaultMapping = 'LED';

					var existingMapping = this.existingMappingExists(defaultMapping, "ArduinoUno" );

					// Check if we are already using this output pin, don't use it if we are
					//var existingMapping = _.find(this.widgetMappings, function(map) {
						//return map.map.destinationField === defaultMapping;
					//});

					var defaultOutputMapping = existingMapping ? '' : defaultMapping;

					var newWidget = new AnalogOutView({
						model: newModel,
						outputMapping: defaultOutputMapping,
					});

					this.addWidgetToStage(newWidget, addedFromLoader);

					if(!addedFromLoader) {
						this.applyDefaultDeviceToModel(newModel);
						var deviceMapping = this.getDefaultDeviceMapping(serverAddress);
						this.mapToModel({
							view: newWidget,
							modelType: deviceMapping.modelType,
							IOMapping: {sourceField: "out", destinationField: defaultOutputMapping},
							server: deviceMapping.server,
						}, addedFromLoader);
					}

					return newWidget;
				}
				else if(widgetType === 'Display') {
					var newWidget = new DisplayView({
						model: newModel,
					});

					this.addWidgetToStage(newWidget, addedFromLoader);

					if(!addedFromLoader) {
						this.applyDefaultDeviceToModel(newModel);
						var deviceMapping = this.getDefaultDeviceMapping(serverAddress);
						this.mapToModel({
							view: newWidget,
							modelType: deviceMapping.modelType,
							// 'display' is a sentinel, not a real pin - see
							// Display.js's own onModelChange comment.
							IOMapping: {sourceField: "out", destinationField: 'display'},
							server: deviceMapping.server,
						}, addedFromLoader);
					}

					return newWidget;
				}
				if(widgetType === 'DigitalIn') {
					var newWidget = new DigitalInView({
						model: newModel,
						inputMapping: 'D7',
					});

					this.addWidgetToStage(newWidget, addedFromLoader);

					if(!addedFromLoader) {
						this.applyDefaultDeviceToModel(newModel);
						var deviceMapping = this.getDefaultDeviceMapping(serverAddress);
						this.mapToModel({
							view: newWidget,
							modelType: deviceMapping.modelType,
							IOMapping: {sourceField: "D7", destinationField: 'in'},
							server: deviceMapping.server,
						}, addedFromLoader);
					}


					return newWidget;
				}
				else if(widgetType === 'DigitalOut') {
					// The board's own LED ("LED"), as AnalogOut.
					var defaultMapping = 'LED';

					var existingMapping = this.existingMappingExists(defaultMapping, "ArduinoUno" );

					// Check if we are already using this output pin, don't use it if we are
					//var existingMapping = _.find(this.widgetMappings, function(map) {
						//return map.map.destinationField === defaultMapping;
					//});
					var defaultOutputMapping = existingMapping ? '' : defaultMapping;

					var newWidget = new DigitalOutView({
						model: newModel,
						outputMapping: defaultOutputMapping,
					});

					this.addWidgetToStage(newWidget, addedFromLoader);

					if(!addedFromLoader) {
						this.applyDefaultDeviceToModel(newModel);
						var deviceMapping = this.getDefaultDeviceMapping(serverAddress);
						this.mapToModel({
							view: newWidget,
							IOMapping: {sourceField: "out", destinationField: defaultOutputMapping},
							modelType: deviceMapping.modelType,
							server: deviceMapping.server,
						}, addedFromLoader);
					}

					return newWidget;
				}
                else if(widgetType === 'Servo') {
					var defaultMapping = '';
					// Check if we are already using this output pin, don't use it if we are
					var existingMapping = _.find(this.widgetMappings, function(map) {
						return map.map.destinationField === defaultMapping;
					});
					var defaultOutputMapping = existingMapping ? '' : defaultMapping;

					var newWidget = new ServoView({
						model: newModel,
						outputMapping: defaultOutputMapping,
					});

					this.addWidgetToStage(newWidget, addedFromLoader);

					if(!addedFromLoader) {
						this.applyDefaultDeviceToModel(newModel);
						var deviceMapping = this.getDefaultDeviceMapping(serverAddress);
						this.mapToModel({
							view: newWidget,
							IOMapping: {sourceField: "out", destinationField: defaultMapping},
							modelType: deviceMapping.modelType,
							server: deviceMapping.server,
						}, addedFromLoader);
					}

					return newWidget;
                }
                else if(widgetType === 'OSCIn') {
					var newWidget = new OSCInView({
						model: newModel,
						inputMapping: '/ntk/in/1',
					});

					this.addWidgetToStage(newWidget, addedFromLoader);

					if(!addedFromLoader) {
						// NOT serverAddress (NTK's own web server host) - OSC widgets bind to
						// the actual OSC receiving port (see OSCIn.js/nlHardware/OSC.js), which
						// is unrelated to NTK's own web server address.
						this.mapToModel({
							view: newWidget,
							modelType: 'OSC',
							IOMapping: {sourceField: "/ntk/in/1", destinationField: 'in'},
							server: newWidget.getDeviceServerName() + ":" + newWidget.getDeviceServerPort(),
						}, addedFromLoader);
					}

					return newWidget;
                }
                else if(widgetType === 'OSCOut') {
					// First /ntk/out/N no OSCOut on the canvas is already
					// using. This used to offer only /ntk/out/1 and fall
					// back to an EMPTY mapping when that was taken - so
					// the second OSCOut added came up with a blank
					// message field and sent nothing until one was typed
					// in (found 2026-10-05). Looks at each existing
					// widget's actual message name rather than at
					// widgetMappings, which only lists an OSCOut once its
					// output has been switched on.
					var usedMessageNames = {};
					this.widgetModels.each(function(widgetModel) {
						if(widgetModel.get('typeID') === 'OSCOut') {
							usedMessageNames[String(widgetModel.get('messageName')).split(':')[0]] = true;
						}
					});
					var outputNumber = 1;
					while(usedMessageNames['/ntk/out/' + outputNumber]) {
						outputNumber++;
					}
					var defaultOutputMapping = '/ntk/out/' + outputNumber + ':127.0.0.1:9000';

					var newWidget = new OSCOutView({
						model: newModel,
						outputMapping: defaultOutputMapping,
					});

					this.addWidgetToStage(newWidget, addedFromLoader);

					if(!addedFromLoader) {
						// NOT serverAddress - see getReceivingDeviceKey() in OSCOut.js: this
						// must match OSCIn's default receiving key, not OSCOut's own (outbound
						// target) port, so both share one server-side hardware model instance.
						this.mapToModel({
							view: newWidget,
							IOMapping: {sourceField: "out", destinationField: defaultOutputMapping},
							modelType: 'OSC',
							server: '127.0.0.1:9000',
						}, addedFromLoader);
					}

					return newWidget;
                }
                else if(widgetType === 'CloudIn') {
					// No universal default topic (unlike OSC's /ntk/in/N
					// convention) - host/topic start empty, the user has
					// to configure a real broker. What matters here isn't
					// a meaningful first connection, it's calling
					// mapToModel AT ALL at creation time (mirroring every
					// other hardware widget above) so this.sources gets
					// populated and - critically - so the mapping reaches
					// the server via updateModelMappings when
					// addedFromLoader is false. Without this, CloudIn had
					// NO bootstrap mapToModel call anywhere (its own
					// onModelChange logic all requires this.sources.length
					// > 0 to do anything, a chicken-and-egg gap that let
					// its underlying broker connection get pruned by
					// nlMultiClientSync.js the moment anything else in the
					// patch synced its mappings - found 2026-09-24.
					var newWidget = new CloudInView({
						model: newModel,
					});

					this.addWidgetToStage(newWidget, addedFromLoader);

					if(!addedFromLoader) {
						this.mapToModel({
							view: newWidget,
							modelType: 'Cloud',
							IOMapping: {sourceField: '', destinationField: 'in'},
							server: ':1883',
						}, addedFromLoader);
					}

					return newWidget;
                }
                else if(widgetType === 'CloudOut') {
					// See CloudIn above for why this call exists at all.
					var newWidget = new CloudOutView({
						model: newModel,
					});

					this.addWidgetToStage(newWidget, addedFromLoader);

					if(!addedFromLoader) {
						this.mapToModel({
							view: newWidget,
							modelType: 'Cloud',
							IOMapping: {sourceField: "out", destinationField: ''},
							server: ':1883',
						}, addedFromLoader);
					}

					return newWidget;
                }
                else if(widgetType === 'GroveIn') {
					var newWidget = new GroveInView({
						model: newModel,
					});

					this.addWidgetToStage(newWidget, addedFromLoader);

					if(!addedFromLoader) {
						// Same Settings > Device default stamping every other
						// hardware widget above gets - a no-op when the
						// default is still Serial (GroveIn's own model
						// already defaults there via getDeviceModelType()).
						this.applyDefaultDeviceToModel(newModel);

						// Delegates to the widget's own remapSensor() (mapping
						// + subscribe for whichever sensor it defaults to)
						// rather than duplicating that logic here.
						newWidget.remapSensor(newWidget.model.get('sensor'));
					}

					return newWidget;
                }
                else if(widgetType === 'DCCThrottle' || widgetType === 'DCCFunction') {
					// Same shape as Encoder below: the widget maps itself
					// to its station's session (remapStation).
					var newWidget = new Widgets[widgetType]({
						model: newModel,
					});

					this.addWidgetToStage(newWidget, addedFromLoader);

					if(!addedFromLoader) {
						newWidget.remapStation();
					}

					return newWidget;
                }
                else if(widgetType === 'Encoder') {
					// Same shape as GroveIn above: the widget's own
					// remapEncoder() makes its hardware mappings.
					var newWidget = new Widgets['Encoder']({
						model: newModel,
					});

					this.addWidgetToStage(newWidget, addedFromLoader);

					if(!addedFromLoader) {
						this.applyDefaultDeviceToModel(newModel);
						newWidget.remapEncoder();
					}

					return newWidget;
                }
				else {
					var newWidget = new Widgets[widgetType]({
						model: newModel,
					});
				}


				this.addWidgetToStage(newWidget, addedFromLoader);

				// Every hardcoded branch above does this (see
				// applyDefaultDeviceToModel's own comment) - this
				// generic branch is how any widget with no dedicated
				// branch gets created (Text, Concat, NeoPixel, etc),
				// and a hardware-output one among those (e.g. NeoPixel)
				// deserves the same Settings > Device default stamping
				// the hardcoded ones get, not silently defaulting to
				// Serial while mapping to Network. A no-op for a
				// non-hardware widget - it just gains three unused
				// model attributes, same as this method already does
				// nothing when the default itself is still Serial.
				if(!addedFromLoader) {
					this.applyDefaultDeviceToModel(newModel);
				}

				return newWidget;
			}

			return false;
		},
		/**
		 * getDefaultDeviceMapping - the {modelType, server} pair a freshly
		 * placed hardware widget should map to, based on the left panel's
		 * Settings > Device default (window.app.defaultDevice). Falls back
		 * to the existing ArduinoUno/serverAddress behavior when the
		 * default is still Serial, so nothing changes for that case.
		 *
		 * @param {string} fallbackServerAddress the serverAddress used for
		 *   ArduinoUno (NTK's own web server host, not the device address)
		 * @return {object} {modelType, server}
		 */
		getDefaultDeviceMapping: function(fallbackServerAddress) {
			var defaultDevice = window.app.defaultDevice;

			if(defaultDevice && defaultDevice.deviceType === 'network') {
				return {
					modelType: 'network',
					// 192.168.4.1 matches the CircuitPython Firmata firmware's
					// SoftAP mode fixed IP (see firmware/xiao-esp32c6-
					// circuitpython-firmata/code.py's start_ap()) - a
					// reasonable default landing spot now that boards can be
					// reached that way with nothing to discover.
					server: (defaultDevice.server || '192.168.4.1') + ":" + (defaultDevice.port || 3030),
				};
			}

			return {modelType: 'ArduinoUno', server: fallbackServerAddress};
		},
		/**
		 * applyDefaultDeviceToModel - stamp a freshly created widget's model
		 * with the left panel's Device default so its own Device/ip/port
		 * fields show the same thing that's being mapped, instead of
		 * silently mapping to Network while still displaying Serial. A
		 * no-op when the default is still Serial (the widget's own model
		 * already defaults there).
		 *
		 * @param {object} model the new widget's model
		 * @return {void}
		 */
		applyDefaultDeviceToModel: function(model) {
			var defaultDevice = window.app.defaultDevice;

			if(defaultDevice && defaultDevice.deviceType === 'network') {
				model.set({
					deviceType: 'network',
					server: defaultDevice.server,
					port: defaultDevice.port,
				});
			}
		},
		existingMappingExists: function existingMappingExists(port, deviceType) {
			// Check if we are already using this output pin, don't use it if
			// we are. Any board's mapping counts: matching only
			// "ArduinoUno" missed network boards, so two new outputs both
			// took the default pin.
			var self = this;
			var existingMapping = port && _.find(this.widgetMappings, function(map) {
				return map.map && map.map.destinationField === port && !self.widgetModels.some(function(m) { return m.get("wid") === map.modelWID; });
			});

			return existingMapping;
		},
		/**
		 * updateLargestCID - keeps the counter addWidgetToStage uses to
		 * mint fresh widget ids ("n" + largestCID) ahead of every id a
		 * loaded patch actually uses. Without this, a widget added after
		 * loading a patch can mint an id that collides with one already
		 * in the file (see PatchLoader.loadJSON, which calls this once
		 * per loaded widget before any of them are added to the stage) -
		 * a real bug found 2026-09-19 via a duplicate "n6" in an exported
		 * standalone patch, silently dropping one of the two widgets'
		 * data on the floor.
		 *
		 * @param {string} wid e.g. "n6"
		 * @return {void}
		 */
		updateLargestCID: function(wid) {
			var n = parseInt(String(wid).slice(1), 10);
			if(!isNaN(n) && n > this.largestCID) {
				this.largestCID = n;
			}
		},
		/**
		 * Render a view to the appropriate Canvas DOM element
		 *
		 * @param view
		 * @return {object} this controller
		 */
		addWidgetToStage: function(view, addedFromLoader) {
			this.views.mainCanvas.addView(view);
			this.widgets.push(view);
			if(!view.model.get('wid')) {
				//view.model.set('wid', view.model.cid);
				this.largestCID++;
				// adding the c to maintain backwards compatibility
				view.model.set('wid', "n" + this.largestCID);
			}
			// Loaded-from-patch widgets already carry their own saved
			// position (applied via setFromModel) - only freshly-placed
			// widgets need one, so they don't all stack on top of each
			// other at .widget's static CSS default position.
			if(!addedFromLoader) {
				// A widget added inside a macro belongs to it.
				if(this.level) { view.model.set('macro', this.level); }
				this.placeNewWidget(view);
				window.app.vent.trigger('addWidget', view.model);
			}
			this.widgetModels.add(view.model);
			this.bindModelToServer(view.model);


			return view;
		},
		WIDGETS_WITH_DETACHED_DISPLAY: ['Button', 'Knob', 'Video', 'Image', 'Text'],
		// Image/Video's detached display is a preview that can be
		// arbitrarily large (whatever image/video was loaded) - reserving
		// grid space to avoid ever overlapping it isn't worth it, and it's
		// fine for a new widget to land on top of one. Button/Knob's
		// displays are small and fixed-size, so those still reserve room.
		WIDGETS_RESERVING_EXTRA_GRID_SPACE: ['Button', 'Knob'],
		// Vertical offset from a widget's own box to its detached display,
		// per typeID - Image/Video sit 5px lower than Button/Knob. (Text
		// isn't here - see DETACHED_DISPLAY_BESIDE.)
		DETACHED_DISPLAY_TOP_OFFSET: {
			Button: 150,
			Knob: 150,
			Video: 155,
			Image: 155,
		},
		// Types whose detached display goes to the RIGHT of the widget, level
		// with its top, instead of below it. Below is exactly where the
		// "more" panel opens, and Text's display box sat over the top of its
		// own panel, hiding the "Hide text display" button. `left` clears
		// the widget's 148px box plus its outlet column; the widget reserves
		// the grid cell beside it too (see placeNewWidget), which Text's
		// default box width (see Text.js) is sized to stay inside.
		DETACHED_DISPLAY_BESIDE: {
			Text: {left: 160, top: 47},
		},
		GRID_STEP_X: 200,
		GRID_STEP_Y: 190,
		GRID_START_LEFT: 120,
		GRID_START_TOP: 50,
		/**
		 * getGridColumns - how many grid columns fit in the canvas right
		 * now (recomputed each time in case the window's been resized).
		 * The Add Widgets panel (app/styles/toolBar.scss) is
		 * position:fixed, 250px wide, docked over the right edge of
		 * #patcherRegion rather than shrinking it - #patcherRegion's own
		 * width doesn't know it's there, so it's subtracted here to keep
		 * new widgets from landing underneath it.
		 *
		 * @return {number}
		 */
		getGridColumns: function() {
			var ADD_WIDGETS_PANEL_WIDTH = 250,
				canvasWidth = ($('#patcherRegion').width() || 900) - ADD_WIDGETS_PANEL_WIDTH;

			return Math.max(1, Math.floor((canvasWidth - this.GRID_START_LEFT) / this.GRID_STEP_X));
		},
		/**
		 * placementObstacles - where everything already on the canvas is,
		 * in canvas coordinates: every other widget's box and its
		 * detached display (Knob's dial, Button's button, ...).
		 *
		 * Read from the canvas itself, not from a record of where widgets
		 * were placed: a widget dragged away frees its spot, and widgets
		 * loaded from a patch count too. (A record of placements missed
		 * both - a new widget landed on an AnalogIn that came from the
		 * saved patch, 2026-11-12.)
		 *
		 * @param {object} view the widget being placed (left out)
		 * @return {Array} rects {left, top, right, bottom}
		 */
		placementObstacles: function(view) {
			var canvas = view.el.offsetParent || document.body,
				origin = canvas.getBoundingClientRect(),
				rects = [];

			var add = function(el, panel) {
				var r = el.getBoundingClientRect();
				if(!r.width || !r.height) { return; }   // hidden
				var bottom = r.bottom;
				// An open "more" panel is only there while it's open -
				// counting it made a Text widget's tall panel fill the
				// column, and new widgets went below the bottom of the
				// window, out of reach (2026-11-27).
				if(panel && panel.offsetParent !== null) {
					bottom = Math.min(bottom, panel.getBoundingClientRect().top);
				}
				rects.push({
					left: r.left - origin.left + canvas.scrollLeft,
					top: r.top - origin.top + canvas.scrollTop,
					right: r.right - origin.left + canvas.scrollLeft,
					bottom: bottom - origin.top + canvas.scrollTop,
				});
			};
			_.each(this.widgets, function(other) {
				if(other === view || !other.el) { return; }
				add(other.el, other.$('.widgetBottom .content').get(0));
				other.$('.detachedEl').each(function() { add(this); });
			});
			return rects;
		},
		/**
		 * findFreeGridSlots - the first (row-major, top-left to
		 * bottom-right) block of grid cells big enough for a widthxheight
		 * footprint that nothing on the canvas covers, without wrapping
		 * mid-row.
		 *
		 * @param {number} width footprint width in grid cells
		 * @param {number} height footprint height in grid cells
		 * @param {object} view the widget being placed
		 * @return {Array} slot indices, top-left cell first
		 */
		findFreeGridSlots: function(width, height, view) {
			var cols = this.getGridColumns(),
				obstacles = this.placementObstacles(view),
				self = this;

			// A cell is taken when something covers a real share of the
			// room a widget needs in it - more than a fifth. A widget
			// dragged roughly into the next cell, still overlapping this
			// one's edge, leaves this one free (Phil, 2026-11-12: drop a
			// widget, move it along, and the next one should go where the
			// first one was).
			var origin = this.gridOrigin();
			var taken = function(index) {
				var left = origin.x + self.GRID_START_LEFT + (index % cols) * self.GRID_STEP_X,
					top = origin.y + self.GRID_START_TOP + Math.floor(index / cols) * self.GRID_STEP_Y,
					right = left + self.GRID_STEP_X - 30,
					bottom = top + self.GRID_STEP_Y - 30,
					area = (right - left) * (bottom - top);
				return _.some(obstacles, function(o) {
					var w = Math.min(o.right, right) - Math.max(o.left, left),
						h = Math.min(o.bottom, bottom) - Math.max(o.top, top);
					return w > 0 && h > 0 && w * h > area * 0.2;
				});
			};

			// Rows that fit in the window: the canvas doesn't scroll, so a
			// widget placed below them can't be reached. With no free spot
			// that high, the top-left spot is used, overlapping whatever
			// is there - a widget you can see and move beats one you can't.
			// placeNewWidget then steps it down and right (CASCADE_STEP)
			// past any widget already in that spot, so it doesn't hide
			// exactly under it (Phil, 2026-11-28).
			var canvasHeight = $('#patcherRegion').height() || window.innerHeight || 800,
				maxRows = Math.max(1, Math.floor((canvasHeight - this.GRID_START_TOP - 110) / this.GRID_STEP_Y) + 1);

			for(var start = 0; ; start++) {
				var row0 = Math.floor(start / cols),
					col0 = start % cols;

				if(row0 + height > maxRows) {
					var fallback = [];
					for(var fr = 0; fr < height; fr++) {
						for(var fc = 0; fc < width; fc++) { fallback.push(fr * cols + fc); }
					}
					fallback.noFreeSpot = true;
					return fallback;
				}

				if(col0 + width > cols) {
					continue;
				}

				var candidateSlots = [],
					fits = true;

				for(var r = 0; r < height && fits; r++) {
					for(var c = 0; c < width && fits; c++) {
						var index = (row0 + r) * cols + (col0 + c);

						if(taken(index)) {
							fits = false;
							break;
						}

						candidateSlots.push(index);
					}
				}

				if(fits) {
					return candidateSlots;
				}
			}
		},
		/**
		 * placeNewWidget - claim a free spot in the placement grid for a
		 * freshly-placed widget, so it doesn't land on top of another
		 * widget still on the canvas. Reserves a 2x2 block instead of 1x1
		 * for Button/Knob/Video/Image, which also have a second, floating
		 * "detached" display (the actual big button/dial/player/image,
		 * dragged independently of the small widget box) that can be far
		 * larger than the widget box itself.
		 *
		 * A spot is free when nothing on the canvas covers it right now
		 * (placementObstacles), so a spot left by a widget that was moved
		 * or deleted is used again.
		 *
		 * @param {object} view the widget view, already rendered and in
		 *   the DOM, with its wid already assigned
		 * @return {void}
		 */
		CASCADE_STEP: 20,
		CASCADE_MAX: 12,
		/**
		 * cascadePosition - with no free grid spot, the first spot along a
		 * diagonal from `position` (CASCADE_STEP down and right each time)
		 * that no other widget's top-left corner is sitting on, so each
		 * extra widget shows up offset from the last instead of exactly
		 * hidden under it. Starts over after CASCADE_MAX steps.
		 *
		 * @param {object} position {left, top} the fallback grid spot
		 * @param {object} view the widget being placed (left out)
		 * @return {object} {left, top}
		 */
		cascadePosition: function(position, view) {
			var corners = [], self = this;
			_.each(this.widgets, function(other) {
				if(other === view || !other.el || !other.el.offsetParent) { return; }
				corners.push({left: other.el.offsetLeft, top: other.el.offsetTop});
			});
			for(var n = 0; n < this.CASCADE_MAX; n++) {
				var spot = {left: position.left + n * this.CASCADE_STEP, top: position.top + n * this.CASCADE_STEP};
				var used = _.some(corners, function(c) {
					return Math.abs(c.left - spot.left) < self.CASCADE_STEP / 2 && Math.abs(c.top - spot.top) < self.CASCADE_STEP / 2;
				});
				if(!used) { return spot; }
			}
			return position;
		},
		placeNewWidget: function(view) {
			var hasDetachedDisplay = this.WIDGETS_WITH_DETACHED_DISPLAY.indexOf(view.typeID) !== -1,
				reservesExtraGridSpace = this.WIDGETS_RESERVING_EXTRA_GRID_SPACE.indexOf(view.typeID) !== -1,
				beside = this.DETACHED_DISPLAY_BESIDE[view.typeID],
				cells = reservesExtraGridSpace ? 2 : 1,
				// A display beside the widget takes the next cell along.
				slots = beside ? this.findFreeGridSlots(Math.min(2, this.getGridColumns()), 1, view) : this.findFreeGridSlots(cells, cells, view),
				cols = this.getGridColumns(),
				topLeftRow = Math.floor(slots[0] / cols),
				topLeftCol = slots[0] % cols,
				origin = this.gridOrigin(),
				position = {
					left: origin.x + this.GRID_START_LEFT + topLeftCol * this.GRID_STEP_X,
					top: origin.y + this.GRID_START_TOP + topLeftRow * this.GRID_STEP_Y,
				};

			if(slots.noFreeSpot) {
				position = this.cascadePosition(position, view);
			}
			// Always on the grid, whatever View > Snap to Grid says (Phil,
			// 2026-12-15): the card's corner on a dot, as a snapped drag
			// places it (WidgetMulti's GRID_SNAP / CARD_LEFT).
			position = {
				left: Math.round((position.left + 25) / 20) * 20 - 25,
				top: Math.round(position.top / 20) * 20,
			};

			view.$el.css({left: position.left, top: position.top});
			// width: 148 matches the same hardcoded value WidgetMulti sets
			// on drag (both the whole-widget drag handler and the outlet/
			// inlet drag-stop handlers) - without it here too, a widget's
			// model has no 'width' at all until the user drags it at least
			// once, and connecting a cable from/to it before that makes
			// WidgetMulti's onDrop compute `model.get('width') - 8` as
			// NaN, which CableManager then can't turn into a valid SVG
			// path ("Expected number" for the cable's `d` attribute).
			view.model.set({offsetLeft: position.left, offsetTop: position.top, width: 148});

			// Display boxes are placed on the screen (position:fixed, the
			// stage), not the canvas: take the scroll back off.
			if(beside) {
				view.model.set({left: position.left - origin.x + beside.left, top: position.top - origin.y + beside.top});
			}
			else if(hasDetachedDisplay) {
				// Keep this widget type's traditional offset between its
				// own box and its detached display (originally (120,50)
				// vs (100,200) - 20px left, ~150px down), just relative to
				// wherever this widget actually landed instead of a fixed
				// spot.
				var topOffset = this.DETACHED_DISPLAY_TOP_OFFSET[view.typeID] || 150;
				view.model.set({left: position.left - origin.x - 20, top: position.top - origin.y + topOffset});
			}
		},
        /**
         * updateWidgetModelFromServer
         *
         * @param {object} changedWidgets
         * @return {void}
         */
		updateWidgetModelFromServer: function(changedWidgets) {
			var wid, changedAttributes;

			for(var i=changedWidgets.length-1; i >= 0; i--) {

				var widget = changedWidgets[i];
				wid = widget.wid;
				if(widget.changedAttributes) {
					changedAttributes = widget.changedAttributes;
				}


				// If we find the model in our collection to update, set its attributes with the changes
				var modelToUpdate = this.widgetModels.where({wid: wid});
				if(modelToUpdate.length) {
					var trigger = true;
					//if(window.app.server) { trigger = false;}
					modelToUpdate[0].set(changedAttributes, {updateNoTrigger: trigger});
				}
			}

		},
		bindModelToServer: function(model) {
			model.on('change', function(model, options){
				if(options.updateNoTrigger !== true) {
					window.app.vent.trigger('widgetUpdate', {wid: model.get('wid'), changedAttributes: model.changedAttributes()});
				}
			});
		},
		updateWidgetMappingFromServer: function updateWidgetMappingFromServer(mapping) {
			var widgetView = _.find(this.widgets, function(view) {
				return view.model.get('wid') == mapping.modelWID;
			});

			if(widgetView) {
				var sourceMap = widgetView.sources[0];

				sourceMap.map.destinationField = mapping.map.destinationField;
				sourceMap.map.sourceField = mapping.map.sourceField;
			}
		},
        /**
         * remove a widget from the array of widgets that we are tracking
         *
         * @param {WidgetMulti} widgetView
         * @return {void}
         */
		removeWidget: function(widgetView, calledFromLoader) {
			if (!calledFromLoader && window.app.monitoring && window.app.monitoring.active) {
				window.app.vent.trigger('Monitor:blockedEdit');
				return;
			}

			this.widgets = _.reject(this.widgets, function(view) { return widgetView === view; });
			this.widgetModels.remove(widgetView.model);
			if(this.selection) { this.selection = _.without(this.selection, widgetView); this.updateMenuState(); }


			// Get any mappings related to this widget
			var widgetID = widgetView.model.get('wid');
			var relatedMappings = _.filter(this.widgetMappings, function(mapping) {
				return (mapping.modelWID == widgetID || mapping.viewWID == widgetID);
			});

			// Remove each related mapping found
			for(var i=relatedMappings.length-1; i>=0; i--) {
				this.removeMapping(relatedMappings[i], widgetView.model.get('wid'));
			}

			// Drop any cached hardware-model instance no widget references any
			// more. Without this, its stale active===true flag makes the next
			// widget added for that device think it's still connected and skip
			// enableDevice() - so the server (which DID tear the connection
			// down, see nlMultiClientSync's client:removeWidget handler) is
			// never asked to reconnect, and only an app restart recovers.
			var stillReferenced = _.pluck(this.widgetMappings, 'modelWID');
			_.each(_.keys(this.hardwareModelInstances), function(key) {
				if(!_.contains(stillReferenced, key)) {
					delete this.hardwareModelInstances[key];
				}
			}, this);

			if(!calledFromLoader) {
				window.app.vent.trigger('removeWidget', widgetView.model.get( 'wid' ));
				// A macro goes with what's inside it (and theirs).
				if(widgetView.typeID === 'Macro') {
					_.each(this.macroMembers(widgetID), function(member) {
						member.removeWidget(null, false);
					});
				}
			}
		},
		/**
		 * Assign a model to a view, instantiating the model if one is not instantiated yet
		 * All models are singletons since we are only communicating with one
		 *
		 * @param {object} options
		 * @return {Backbone.View} the view that was passed in
		 */
		mapToModel: function(options, addedFromLoader) {

			var modelType = options.modelType,
				model = options.model,
				IOMapping = options.IOMapping,
				view = options.view,
				server = options.server,
				inletOffsets = options.inletOffsets,
				// Was a bare, undeclared global (no var/let/const) - shared
				// across every widget, not scoped to this call. Reentrant
				// calls to mapToModel() (e.g. triggered synchronously while
				// constructing a hardware model instance below) could
				// overwrite it mid-flight, tagging one widget's mapping
				// entry with a DIFFERENT widget's viewWID - the real cause
				// of two AnalogIn widgets on different device IPs
				// collapsing onto a single shared connection, confirmed
				// 2026-10-02 via live two-device testing.
				viewWID;


			// If we have a view, grab its wid
			if(view) {
				viewWID = view.model.get('wid');
			}


			if(model) {
				var mappingObject = {
					model: model,
					map: IOMapping,
				};

				if(inletOffsets) {
					// Create a new patch cable between the source widget and this widget's inlet
					var cable = window.app.cableManager.createConnection({
						from: {x: model.get('offsetLeft') + inletOffsets.source.x, y: model.get('offsetTop') + inletOffsets.source.y},
						to: {x: view.model.get('offsetLeft') + inletOffsets.destination.x, y: view.model.get('offsetTop') + inletOffsets.destination.y},
					});


					var sourceViewID = undefined;

					for(var i=this.widgets.length-1; i>=0; i--) {
						if(this.widgets[i].model.cid == model.cid) {
							sourceViewID = this.widgets[i].cid;
						}
					}
					view.addCable(cable, model, inletOffsets, IOMapping, sourceViewID);

					model.on('remove destroy', function() {
						view.removeCable(cable);
					});
				}

				// ViewWID listens to ModelWID
				var modelWID = mappingObject.model.get('wid');
				this.widgetMappings.push({
					viewWID: viewWID,
					map: mappingObject.map,
					modelWID: modelWID,
					offsets: inletOffsets,
				});
			}
			// If we don't have a model, it means we are using a "hardware model" so get one of those and use it
			else {
				// Unmap any previous mappings
				this.removeMappingFromHardwareWidget(viewWID, modelType, server);
				var sourceModel = this.getHardwareModelInstance(modelType, server);
				var mappingObject = {
					model: sourceModel,
					map: IOMapping,
				};
				//var modelWID = view.model.get('wid');
				this.widgetMappings.push({
					viewWID: viewWID,
					map: mappingObject.map,
					modelWID: modelType + ":" + server,
					offsets: inletOffsets,
				});

				// Check if deviceMode is set. This indicates an output widget which needs its active field to be true (input)
				// and separates its output "active" field
				if((view.deviceMode === undefined || view.deviceMode === "in") && view.model.get("active") === true) {
					sourceModel.active = true;
					view.enableDevice.bind(view)();
				}
				else if(view.deviceMode !== undefined && view.model.get("activeOut") === true) {
					sourceModel.active = true;
					view.enableDevice.bind(view)();
				}

			}


			// Pass the mapping to the view. The view will handle the event binding
			if(view) {
				view.addInputMap(mappingObject);


				// render the view to reassociate bindings and update any changes
				view.render();
				// Synced whenever a patch isn't loading - not just when
				// !addedFromLoader. Widgets remap their own hardware with
				// addedFromLoader=true (Encoder, GroveIn, Display, every
				// output widget...), and the removal half of that remap
				// (removeMapping) always synced, so the server saw the
				// mapping go and never come back. It then closed the
				// board's connection as unused, mid-handshake, and opened
				// another behind it (2026-10-29). A loading patch syncs
				// once at the end instead - see loadPatch.
				if(!this.loadingPatch) {
					window.app.vent.trigger('updateModelMappings', this.widgetMappings);
				}
			}


			return this;
		},
		/**
		 * Remove a mapping when it is triggered by a widget. Widgets have less access to the info we need to accurately remove a mapping so we search
		 *
		 * @param {object} mapping the mapping passed from the widget
		 * @param {string} wid the WID of the widget which is being unmapped
		 * @return {undefined}
		 */
		removeMappingFromWidget: function removeMappingFromWidget(mapping, wid) {
			var widgetMap = _.find(this.widgetMappings, function(widgetMapping) {
				return widgetMapping.viewWID == wid
					&& widgetMapping.map.destinationField == mapping.map.destinationField
					&& widgetMapping.map.sourceField == mapping.map.sourceField
			});

			if(widgetMap) {
				this.removeMapping(widgetMap);
			}
		},
		removeMappingFromHardwareWidget: function removeMappingFromWidget(wid, deviceType, server) {

			// Find any widgetmapping with this particular id
			var widgetMap = _.find(this.widgetMappings, function(widgetMapping) {
				return widgetMapping.viewWID == wid
				&& (widgetMapping.modelWID.match(":") != null);
			});

			// If you found one, remove it and unbind.
			if(widgetMap) {
				var hardwareDevice = this.getHardwareModelInstance(deviceType, server);
				if(hardwareDevice !== undefined) {
					// TODO: Could the unbinding be the main issue?
					//hardwareDevice.off('change'); // TODO: Make this remove the SPECIFIC listeners instead of all
				}

				// Remove the mapping explicitly here from widgetMappings... it also tries to do it with an event but that has logic for other things.. this ensures that we remove it from the widgetMappings
				this.removeMapping(widgetMap);
				window.app.vent.trigger('Widget:removeMapping', widgetMap, widgetMap.modelWID );
			}
		},
		/**
		 * Remove a mapping from the widgetMappings array
		 *
		 * @param {object} mapping the mapping to remove
		 * @return {undefined}
		 */
		removeMapping: function(mapping) {
			this.widgetMappings.splice(this.widgetMappings.indexOf(mapping), 1);
			if(!this.loadingPatch) {
				window.app.vent.trigger('updateModelMappings', this.widgetMappings);
			}
		},
		/**
		 * Get the singleton model:server instance and if it does not yet exist, create it and return it
		 *
		 * @param {string} modelType
		 * @param {string} server
		 * @return {HardwareModel}
		 */
		getHardwareModelInstance: function(modelType, server) {
			var modelServerQuery = modelType + ":" + server;


			if(this.hardwareModelInstances[modelServerQuery]) {
				return this.hardwareModelInstances[modelServerQuery].model;
			}
			else {
				// 2nd arg is Backbone's own constructor `options` (available
				// to a model's initialize(attributes, options)) - purely
				// additive, every existing model type (ArduinoUno/network/
				// OSC) ignores it. models/Cloud.js reads it to know its own
				// specific "Cloud:host:port" identity, since (unlike OSC's
				// one shared default instance) different Cloud instances
				// can each be a genuinely different broker.
				var newModelInstance = new Models[modelType]({}, {modelServerQuery: modelServerQuery});
				this.hardwareModelInstances[modelServerQuery] = {
					model: newModelInstance,
					server: server,
				};

				// Only the server can update hardware
				//if(window.app.server) {
				var lastChangedAttributes = undefined;

					newModelInstance.on('change', function updateHardwareModel(model) {
						var changedAttributes = model.changedAttributes();

						// Send the server only the OUTPUT pins that changed.
						// This used to send every changed attribute whenever
						// one of them was an output - and with AnalogIn wired
						// into a Servo on the same board, a new A0 reading
						// drives D7 inside the same change event (Backbone
						// 1.1.2 keeps `changed` across a nested set), so A0
						// went along too. The server takes a client's value
						// for an input pin as the new reading and broadcasts
						// it, so a stale A0 kept overwriting the live one:
						// AnalogIn and Servo stuck on an old value, flicking
						// to the real one only when the reading changed
						// (found 2026-11-19 on a XIAO ESP32-S3).
						var outputs = newModelInstance.attributes.outputs || {};
						var outputUpdate = {};
						var anyOutput = false;
						for(var attribute in changedAttributes) {
							if(outputs[attribute] !== undefined) {
								outputUpdate[attribute] = changedAttributes[attribute];
								anyOutput = true;
							}
						}
						if(anyOutput) {
							window.app.vent.trigger('sendDeviceModelUpdate', {modelType: modelServerQuery, model: outputUpdate});
						}
					});
				//}
				return newModelInstance;
			}
		},


		loadPatch: function(JSONString, save) {
			// A patch from a newer NTK (PatchFormat): say so and leave the
			// canvas as it is. Saving stays off until another patch loads,
			// so the newer patch's file isn't overwritten by this NTK.
			var parsed;
			try { parsed = JSON.parse(JSONString); } catch(e) { parsed = null; }
			var tooNew = PatchFormat.tooNew(parsed && parsed.ntkPatch ? parsed.ntkPatch : parsed);
			if(tooNew) {
				window.app.patchTooNew = tooNew;
				window.alert(tooNew + ' Saving is off until you open or clear another patch, so the file is kept as it is.');
				return;
			}
			window.app.patchTooNew = null;
			this.stopMonitorForNewPatch();
			// No mapping syncs while the patch is half torn down / half
			// built - each would hand the server a partial list, and it
			// closes any device connection the list doesn't mention. One
			// sync of the finished list at the end instead.
			if(this.setSelection) { this.setSelection([]); }
			this.loadingPatch = true;
			try {
				// Remove all previous mappings and widgets
				this.widgetMappings.length = 0;
				for(var i=this.widgets.length-1; i>=0; i--) {
					// (event, calledFromLoader)
					this.widgets[i].removeWidget(null, true);
				}
				this.widgets.length = 0;

				// Call patchloader to handle creating new widgets/mappings
				this.patchLoader.loadJSON(JSONString, save);
			}
			finally {
				this.loadingPatch = false;
			}
			// A patch opens at its top level; an undo stays inside the
			// macro showing, if it's still there (applyLevel checks).
			if(!this.restoringUndo) { this.level = null; }
			this.refreshMacroPorts();
			this.applyLevel();
			window.app.vent.trigger('updateModelMappings', this.widgetMappings);
			// Back to where it was panned when saved (not for an undo,
			// which keeps you where you are).
			if(!this.restoringUndo) {
				var savedView = null, patcher = this;
				try { savedView = JSON.parse(JSONString).view; } catch(e) {}
				setTimeout(function() { patcher.restoreView(savedView); }, 50);
			}
			// A patch just loaded (startup, Pull, Import, Open Example,
			// or the reload that follows a Save) - nothing unsaved yet.
			window.app.patchDirty = false;
			// Clear, Import, Pull or an example can be undone (the first
			// load is where undo stops).
			if(!this.restoringUndo) {
				var self = this;
				setTimeout(function() { self.recordEdit(); }, 0);
			}
		},
		savePatch: function() {
			window.app.vent.trigger('savePatchToServer', {collection: this.widgetModels, mappings: this.widgetMappings});
		},
		/**
		 * trackUnsavedEdits - window.app.patchDirty is true once the user
		 * has edited the patch since it was last saved or loaded. Quitting
		 * asks "Save changes?" when it's set (electronApp.js). Edits
		 * used to be lost silently on quit: only File > Save writes
		 * currentPatch.ntk (2026-10-29).
		 *
		 * Set from what the USER does, not from model changes: a running
		 * patch changes its models constantly (sensor values, counts,
		 * status text), and in a saved patch settings and live values
		 * look alike. Native events only, so jQuery's triggered 'change'
		 * (e.g. Encoder's knob binder on every count) doesn't count:
		 * typing / ticking / choosing in a widget, clicking its option
		 * buttons, dragging a widget or a cable end.
		 *
		 * A getter, not a stored flag: dirty when the set of widgets or
		 * cables differs from the last load/save, or a widget that's
		 * still there was edited. So adding widgets and deleting them
		 * again - or editing a widget that's since been deleted - leaves
		 * the patch clean (2026-11-02; it used to ask "Save changes?"
		 * after any add or remove). Setting it false (a load, a confirmed
		 * save) takes a new snapshot; setting it true forces dirty.
		 *
		 * @return {void}
		 */
		trackUnsavedEdits: function() {
			var self = this;
			var cleanKey = '';
			var editedWids = {};
			var forcedDirty = false;
			var structureKey = function() {
				var wids = _.map(self.widgets, function(view) {
					return view.model.get('wid');
				}).sort();
				var cables = _.map(self.widgetMappings, function(m) {
					return m.viewWID + '|' + m.modelWID + '|' + JSON.stringify(m.map);
				}).sort();
				return JSON.stringify([wids, cables]);
			};
			var isDirty = function() {
				if(forcedDirty || structureKey() !== cleanKey) {
					return true;
				}
				return _.some(self.widgets, function(view) {
					return editedWids[view.model.get('wid')];
				});
			};
			var markClean = function() {
				cleanKey = structureKey();
				editedWids = {};
				forcedDirty = false;
			};
			Object.defineProperty(window.app, 'patchDirty', {
				configurable: true,
				get: isDirty,
				set: function(value) {
					if(value) {
						forcedDirty = true;
					}
					else {
						markClean();
					}
				},
			});
			markClean();

			var markEdited = function(target) {
				var el = target && target.closest && target.closest('.widget');
				if(!el) {
					return;
				}
				var view = _.find(self.widgets, function(v) {
					return v.el === el;
				});
				if(view) {
					editedWids[view.model.get('wid')] = true;
				}
				else {
					forcedDirty = true;
				}
			};
			var markIfInWidget = function(e) {
				markEdited(e.target);
			};
			document.addEventListener('input', markIfInWidget, true);
			document.addEventListener('change', markIfInWidget, true);
			document.addEventListener('click', function(e) {
				if(e.target && e.target.closest && e.target.closest('.widget li')) {
					markEdited(e.target);
				}
			}, true);
			// jQuery UI drags: a widget moved, or a cable wired/unwired
			// (dragging an outlet onto an inlet, or an inlet off).
			$(document).on('dragstop', function(e) {
				markEdited(e.target);
			});
		},
    // Filename matches STANDALONE_PATCH_PATH (ntk_firmata_main.py) so
    // an exported patch can be dropped straight onto CIRCUITPY with no
    // rename - exportStandalonePatch() (removed 2026-09-28, was
    // functionally identical to this except for a compatibility
    // pre-check and a different filename) used to be the dedicated way
    // to get that filename. No compatibility check here deliberately -
    // this button is for ANY patch, including ones that were never
    // meant to run standalone (FaceTrack/LLM/HTML/etc, browser-only
    // widgets); the device itself already rejects an incompatible
    // standalone_patch.json with a clear console message (see
    // ntk_firmata_main.py's _load_standalone_patch()) if you do push
    // one that can't run there - Push to Device (pushPatchToDevice,
    // below) still has its own StandaloneCompatibility pre-check, since
    // that action specifically means "run this standalone."
    exportPatch: function() {
      var patch = {
        widgets: this.widgetModels.toJSON(),
        mappings: this.widgetMappings,
      };
      // With macros (plans/macro-widget.md step 6): the board reads the
      // flattened widgets / mappings, NTK's Import the patch as it is,
      // kept under ntkPatch (PatchLoader.loadJSON).
      var flat = MacroFlatten.flatten(patch);
      flat = _.extend(flat, StandaloneCompatibility.dropNotes(flat.widgets, flat.mappings));
      if(flat.flattened || flat.widgets.length !== patch.widgets.length) {
        patch = {widgets: flat.widgets, mappings: flat.mappings, ntkPatch: PatchFormat.stamp(JSON.parse(JSON.stringify(patch)))};
      }
      PatchFormat.stamp(patch);

			this.downloadPatchAsFile(patch, 'standalone_patch.json');
    },
		/**
		 * getActiveNetworkDeviceKey - the hardwareKey (e.g.
		 * "network:192.168.0.145:3030") of the CircuitPython WiFi device
		 * to target for pushPatchToDevice/pullPatchFromDevice. v1 assumes
		 * one device per patch (see plans/standalone-patch-export.md's
		 * "Push/Pull standalone patch" section).
		 *
		 * Prefers an actual live hardware mapping already in this patch,
		 * if one exists - a widget-to-widget mapping's modelWID is just
		 * a plain wid (e.g. "n5"), a hardware mapping's is always
		 * "<deviceType>:<server>" (see mapToModel's hardware branch
		 * above), restricted to "network:" since Push/Pull is WiFi-
		 * firmware-only (a serial ArduinoUno device's model class has no
		 * pushPatch/pullPatch methods). Falls back to window.app.defaultDevice
		 * (the Add Widgets panel's own Device/IP/port fields) if no widget
		 * is wired up yet - same source ToolBar.js's toggleMonitor already
		 * connects from with no widget required either. Added 2026-09-23
		 * after hands-on feedback that requiring a widget first made Pull
		 * (checking what's on a device before building anything) needlessly
		 * redundant - Pull in particular is often exactly what you'd want
		 * to do BEFORE adding any widgets, not after.
		 *
		 * @return {string|null}
		 */
		getActiveNetworkDeviceKey: function() {
			for(var i = 0; i < this.widgetMappings.length; i++) {
				var modelWID = this.widgetMappings[i].modelWID;
				if(modelWID && modelWID.indexOf('network:') === 0) {
					return modelWID;
				}
			}

			var defaultDevice = window.app.defaultDevice;
			if(defaultDevice && defaultDevice.deviceType === 'network' && defaultDevice.server) {
				return 'network:' + defaultDevice.server + ':' + (defaultDevice.port || 3030);
			}

			return null;
		},
		/**
		 * pushPatchToDevice - sends the current patch to the connected
		 * CircuitPython device over the same live connection, so it can
		 * run standalone once NTK disconnects. See getActiveNetworkDeviceKey
		 * and plans/standalone-patch-export.md's "Push/Pull standalone
		 * patch" section.
		 *
		 * @return {void}
		 */
		pushPatchToDevice: function() {
			var hardwareKey = this.getActiveNetworkDeviceKey();
			if(!hardwareKey) {
				alert('No Network device to push to - either wire up a hardware widget, or set the Add Widgets panel\'s Device picker to Network with an IP address.');
				return;
			}

			// Macros flattened to plain cables: the board's interpreter
			// doesn't know them (plans/macro-widget.md step 6). A Pull
			// brings back the flat patch.
			var flat = MacroFlatten.flatten({
					widgets: this.widgetModels.toJSON(),
					mappings: this.widgetMappings,
				}),
				notesOut = StandaloneCompatibility.dropNotes(flat.widgets, flat.mappings),
				patch = PatchFormat.stamp({widgets: notesOut.widgets, mappings: notesOut.mappings});

			// An empty canvas is a deliberate way to ERASE the device's
			// standalone patch entirely, added 2026-09-23 - reuses this
			// same Push plumbing instead of a separate command.
			// ntk_firmata_main.py's _handle_push_patch_request deletes
			// standalone_patch.json on the device when it sees zero
			// widgets, rather than writing a valid-but-inert empty patch
			// (which would still show the device as "standalone
			// running" with nothing to do - not the same as genuinely
			// having none). Gets its own confirm wording - erasing is a
			// meaningfully different, easier-to-trigger-by-accident
			// action than a normal overwrite, so it's called out
			// explicitly rather than folded into the generic message
			// below.
			if(patch.widgets.length === 0) {
				var confirmedErase = confirm(
					'The canvas is empty. Pushing now will ERASE the standalone patch ' +
					'currently saved on the device at ' + hardwareKey.replace('network:', '') + ' ' +
					'- it won\'t run anything when NTK disconnects. Continue?'
				);
				if(!confirmedErase) return;

				// No auto-Monitor after an erase (see onPushPatchResult) -
				// there's nothing left running on the device to watch.
				// _lastErasedHardwareKey (separate from
				// _lastPushHardwareKey, which stays null here) is used
				// instead to close the connection client:pushPatchToDevice
				// creates on demand to actually send the erase over - see
				// onPushPatchResult's own comment for why that has to be
				// closed explicitly here, unlike a real push.
				this._lastPushHardwareKey = null;
				this._lastErasedHardwareKey = hardwareKey;
				window.app.vent.trigger('Widget:pushPatchToDevice', {
					hardwareKey: hardwareKey,
					patch: JSON.stringify(patch),
				});
				return;
			}

			var result = StandaloneCompatibility.checkPatch(patch);
			if(!result.compatible) {
				var widgetList = _.map(result.unsupportedWidgets, function(widget) {
					return (widget.title || widget.typeID) + ' (' + widget.typeID + ')';
				}).join('\n');

				alert(
					'This patch can\'t be pushed to the device - it uses widgets ' +
					'the on-device interpreter doesn\'t support yet:\n\n' + widgetList
				);

				return;
			}

			// Explicit-Deploy-action is the primary safety net (see
			// plans/standalone-patch-export.md) - this confirm is a
			// second, lighter check since a push always overwrites
			// whatever standalone patch the device currently has saved
			// (there's no way to compare against it cheaply from here -
			// see the scoping notes for why this isn't conditioned on
			// "is a patch currently running", which the explicit-handoff
			// design makes impossible to ask meaningfully while Push is
			// even available in the first place).
			var self = this;
			// On the board a Knob sends the value it was left at (Phil,
			// 2026-12-30) - say so, so a fixed value isn't read as broken.
			var knobNote = StandaloneCompatibility.fixedKnobNote(patch.widgets);
			var push = function() {
				var confirmed = confirm(
					'Push this patch to the device at ' + hardwareKey.replace('network:', '') + '?\n\n' +
					'It will replace any standalone patch currently saved on the device ' +
					'and run automatically once NTK disconnects (no restart needed) - ' +
					'NTK will then switch to Monitor mode to watch it run.' +
					(knobNote ? '\n\n' + knobNote : '')
				);
				if(!confirmed) return;

				self._lastPushHardwareKey = hardwareKey;
				self._lastErasedHardwareKey = null;
				window.app.vent.trigger('Widget:pushPatchToDevice', {
					hardwareKey: hardwareKey,
					patch: JSON.stringify(patch),
				});
			};

			// Older firmware on the board: say so first (utils/FirmwareCheck).
			FirmwareCheck.beforePush(hardwareKey.split(':')[1], push);
		},
		/**
		 * pullPatchFromDevice - fetches whatever standalone patch is
		 * currently saved on the connected device and replaces the
		 * canvas with it, so NTK's view matches what the device actually
		 * runs. See getActiveNetworkDeviceKey and plans/standalone-patch-
		 * export.md's "Push/Pull standalone patch" section.
		 *
		 * @return {void}
		 */
		pullPatchFromDevice: function() {
			var hardwareKey = this.getActiveNetworkDeviceKey();
			if(!hardwareKey) {
				alert('No Network device to pull from - either wire up a hardware widget, or set the Add Widgets panel\'s Device picker to Network with an IP address.');
				return;
			}

			this._lastPullHardwareKey = hardwareKey;
			window.app.vent.trigger('Widget:pullPatchFromDevice', {hardwareKey: hardwareKey});
		},
		/**
		 * onPushPatchResult / onPullPatchResult - handle
		 * server:pushPatchResult/server:pullPatchResult, relayed via
		 * SocketAdapter.js from the hardware model's pushPatch()/
		 * pullPatch() callback.
		 */
		onPushPatchResult: function(result) {
			if(result.ok) {
				// No reboot either way as of 2026-09-25 - the device
				// reloads the patch in place (StandaloneInterpreter is
				// swapped for a freshly-loaded one, not rebuilt via a
				// full reset). Network path: ntk_firmata_main.py's
				// _handle_push_patch_request reloads right after writing.
				// Local-CIRCUITPY-mount fallback path (StandardFirmataModel.js's
				// pushPatch, macOS only): the write itself has no signal
				// to the device, so requestStandaloneReload() sends a
				// separate best-effort "please reload" message over the
				// still-live connection right after - usually still
				// effectively immediate, but not GUARANTEED to land (a
				// dropped connection at exactly the wrong moment), hence
				// "should" rather than promising it outright. Generic
				// wording also covers both a normal push and an erase
				// (an empty patch - see pushPatchToDevice's own comment)
				// without being wrong for either; the confirm dialog
				// already said which one this was before the user agreed
				// to it.
				// See StandardFirmataModel.js's pushPatch() for these.
				if(result.error === 'SAVED_AFTER_RESTART') {
					alert('Done - the device is restarting to save the new patch. It restarts twice, so allow about 30 seconds before it is running again.');
				}
				else if(String(result.error || '').indexOf('NOT_SAVED') === 0) {
					var reason = String(result.error).slice('NOT_SAVED'.length).replace(/^[: ]+/, '');
					alert('The device is running the new patch, but could NOT save it' + (reason ? ' (' + reason + ')' : '') + '. The patch will be gone after the device restarts. To save it, connect the device to this computer by USB and push again.');
				}
				else {
					alert('Done - the device should reload the new patch within a few seconds, no restart needed. If it doesn\'t, reset it manually.');
				}

				// Auto-switch to Monitor mode after a real push (not an
				// erase - see pushPatchToDevice's own comment, which
				// leaves _lastPushHardwareKey null for that case) so the
				// device settles into standalone + watched instead of
				// staying "controlled": left as-is, the pushed widgets'
				// own connections would otherwise keep trying to
				// reconnect and take over again (NetworkModel.js's
				// etherport-client auto-reconnects forever), bouncing
				// the device between controlled and standalone in quick
				// succession every time that reconnect landed. Monitor
				// mode's own client:startMonitor handler (nlMultiClientSync.js)
				// already closes any conflicting hardware connection
				// before connecting, so this doesn't need to do that
				// itself - just wait for the device's own "within a few
				// seconds" reload (see the alert above) before asking,
				// rather than racing it.
				if(this._lastPushHardwareKey) {
					var parts = this._lastPushHardwareKey.split(':');
					var host = parts[1], port = parts[2];
					this._lastPushHardwareKey = null;
					setTimeout(function() {
						window.app.vent.trigger('Monitor:start', {host: host, port: port});
					}, 2000);
				}
				// Erase (see pushPatchToDevice's own comment): no patch
				// left to auto-Monitor, but client:pushPatchToDevice
				// still created a real hardware connection on demand
				// just to send the erase over, and nothing else was
				// going to close it - hardware-verified 2026-09-30, the
				// device status bar kept reporting "Controlled" after
				// an erase with no widget anywhere using that
				// connection. Closing it here returns the device to a
				// genuinely idle state.
				else if(this._lastErasedHardwareKey) {
					var erasedParts = this._lastErasedHardwareKey.split(':');
					this._lastErasedHardwareKey = null;
					window.app.vent.trigger('closeHardwareConnection', {
						host: erasedParts[1],
						port: erasedParts[2],
					});
				}
			}
			else {
				alert('Push failed: ' + (result.error || 'unknown error'));
			}
		},
		onPullPatchResult: function(result) {
			if(result.error) {
				alert('Pull failed: ' + result.error);
				return;
			}
			if(!result.patch) {
				alert('No standalone patch is currently saved on this device.');
				return;
			}

			// No dirty-tracking exists anywhere in NTK today to condition
			// this on "are there actually unsaved changes" - always
			// confirming errs toward safety instead, at the cost of one
			// extra click when the canvas was already empty/saved.
			var confirmed = confirm(
				'Replace the current canvas with the patch pulled from the device?\n\n' +
				'Any unsaved local changes will be lost. NTK will then switch to ' +
				'Monitor mode to watch it run.'
			);
			if(!confirmed) return;

			// The board's patch may have been pushed from another NTK.
			if(typeof result.patch === 'string') {
				this.loadPatch(PatchCode.pauseText(result.patch).text);
			}
			else {
				PatchCode.pause(result.patch);
				this.loadPatch(result.patch);
			}

			// Same reasoning as the auto-Monitor-after-Push flow (see
			// onPushPatchResult) - a Pull means "show me what this
			// device is running", and the device is already known to
			// have a real patch here (the !result.patch early-return
			// above already ruled out "nothing to pull"). No reload
			// delay needed first, unlike Push - Pull only READS the
			// device's state, it doesn't change what's running there,
			// so there's nothing to wait for before switching to watch
			// it.
			if(this._lastPullHardwareKey) {
				var parts = this._lastPullHardwareKey.split(':');
				this._lastPullHardwareKey = null;
				window.app.vent.trigger('Monitor:start', {host: parts[1], port: parts[2]});
			}
		},
		/**
		 * downloadPatchAsFile - called by exportPatch.
		 * Built and downloaded entirely client-side (Blob + a throwaway
		 * <a download>), NOT round-tripped through the server's
		 * GET /patch.ntk?patch=<entire JSON as a URL-encoded query
		 * string> the way this used to work - a widget with any real
		 * amount of data (e.g. PoseRecog's recorded training examples)
		 * can push the encoded patch past the request-line length
		 * limit most HTTP servers enforce (Node's own default is well
		 * under 100KB), which fails the request outright. Worse, the
		 * old code drove that GET via window.location.href - a full-
		 * page navigation - so a failed request didn't just fail to
		 * download, it tore down the entire running SPA (blank/white
		 * canvas, "net::ERR_CONNECTION_RESET"). A Blob URL has no such
		 * size ceiling and never leaves the page.
		 *
		 * @param {object} patch {widgets, mappings}
		 * @param {string} filename
		 * @return {void}
		 */
		downloadPatchAsFile: function(patch, filename) {
			var blob = new Blob([JSON.stringify(patch)], {type: 'application/octet-stream'});
			var blobURL = URL.createObjectURL(blob);
			var link = document.createElement('a');
			link.href = blobURL;
			link.download = filename;
			document.body.appendChild(link);
			link.click();
			document.body.removeChild(link);
			URL.revokeObjectURL(blobURL);
		},
		/**
		 * stopMonitorForNewPatch - Monitor shows the board's values in the
		 * canvas's widgets by wid, so a patch replacing the canvas (an
		 * example, Import, Clear) stops it first; the board keeps running
		 * its own patch. Pull starts Monitor again after its load (Phil,
		 * 2026-12-24 - an example opened during Monitor kept it on).
		 */
		stopMonitorForNewPatch: function() {
			if(window.app.monitoring && window.app.monitoring.active) {
				window.app.vent.trigger('Monitor:stop');
			}
		},
		clearPatch: function() {
			var emptyPatch = {"widgets":[],"mappings":[]};
			this.stopMonitorForNewPatch();

			window.app.vent.trigger('clearPatch', {patch: emptyPatch });
			//this.loadPatch(JSON.stringify(emptyPatch), false);
		},
	};

	return PatcherController;
});
