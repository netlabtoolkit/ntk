define([
	'backbone',
	'rivets',
	'models/WidgetConfig',
	'text!tmpl/item/Widget_tmpl.js',
	'jqueryui',
	'jquerytouchpunch',
	'utils/SignalChainFunctions',
],
function( Backbone, rivets, WidgetConfigModel, WidgetTmpl, jqueryui, jquerytouchpunch, SignalChainFunctions ) {
    'use strict';

    // A "more" panel can be wider than the widget body and overlap a
    // neighbour. Rather than fight over which wins, the widget whose panel
    // is open sinks BELOW the others (Widget.scss gives .widget z-index 4;
    // this drops it to 1) so every other widget stays fully clickable -
    // the panel is just partly covered where a neighbour's small body
    // sits over it, and dragging that neighbour aside reveals it.
    var OPEN_PANEL_Z = 1;

	// The canvas dots are 20 canvas pixels apart (patcher.scss), with one
	// on every multiple of 20 (Patcher.updateCanvasExtent keeps the
	// canvas margin a multiple of 20).
	var GRID_SNAP = 20,
		// The visible card (title + body) starts this far right of the
		// widget's own corner - the inlet column is left of it. Snapping
		// puts the card's top-left corner on a dot.
		CARD_LEFT = 25;

    /**
     * Widget view base class
     *
     * @return {Backbone.Marionette.ItemView}
     */
	return Backbone.Marionette.ItemView.extend({
		events: {
			'click .inlet .unMap': 'unMapInlet',
			'click .remove': 'removeWidget',
			'blur .settings input': 'onChangeSettings',
			'blur input': 'restoreBlankRange',
			'click .inlet.headerPort': 'clickTrigger',
		},
		widgetEvents: {},

		className: 'widget',
		categories: [],
		template: function(serializedModel) {
			return _.template( WidgetTmpl, {server: app.server} );
		},
		// What every widget's own template is rendered with. The
		// templates of widgets with an on-canvas element (Image, Video,
		// Text, Knob, Button, Audio, HTML, the camera widgets) wrap that
		// element in <% if(!server) { %>, where `server` is meant to be
		// the app's headless "server mode" flag. Marionette's default
		// hands the template the model's attributes, and `server` is
		// ALSO the model attribute hardware widgets keep their device
		// address in. That was harmless until 2026-10-01, when every
		// newly added widget started being stamped with the default
		// device (Patcher.js's applyDefaultDeviceToModel in the generic
		// branch): from then on an Image's `server` was e.g.
		// "ntk-device.local", truthy, and the next re-render - which
		// wiring anything into the widget triggers - silently left the
		// on-canvas element out (found 2026-10-06: "when I put any
		// input, the image goes completely off screen"; same for
		// Video). The template's `server` is always the real flag now,
		// whatever the model holds.
		serializeData: function() {
			var data = this.model ? _.clone(this.model.attributes) : {};
			data.server = !!(window.app && window.app.server);
			return data;
		},

		initialize: function(options) {
			// We pass the model to the widget which ends up in options. If we extend options here, we'd end up with a recursive reference so nulling it out for now.
			options.model = undefined;
			// A fresh events map for THIS view. This used to be
			// _.extend(this.events, this.widgetEvents) - but this.events
			// is the one object on the shared prototype, so every widget
			// type's widgetEvents piled into the same map for all types,
			// and where two types use the same selector with different
			// handler names the most recently created type won. With an
			// Image on the canvas, a Video's 'change .displayWidth' was
			// looked up as Image's setImageDimensions, which a Video
			// doesn't have, so its width field did nothing (found
			// 2026-10-06); Text has the same selector, and IfThen/Data
			// clash on their data-type radios.
			this.events = _.extend({}, this.events, this.widgetEvents);
			options = options ? options : {};
			_.extend(options, {ins: this.ins});
			_.extend(options, {outs: this.outs});
			_.extend(options, {typeID: this.typeID});
			this.signalChainFunctions = [];
			this.sources = [];
			this.cables = [];

			//this.model = new WidgetConfigModel(options);
			this.model.set(options);
			this.applyPortLayout();
			this.model.set('server', app.server);

			// A space typed or pasted before/after the device address
			// makes it a hostname to Node, so an IP fails with
			// "getaddrinfo ENOTFOUND <ip>". Bound before the generic
			// 'change' listeners: Backbone fires change:server first, and
			// the nested set means they only ever see the trimmed value.
			this.model.on('change:server', function(model, value) {
				if(typeof value === 'string' && value.trim() !== value) {
					model.set('server', value.trim());
				}
			}, this);

			this.model.on('change', this.processSignalChain, this);
			this.model.on('change', this.onModelChange, this);
			this.model.on('change', this.checkOutputMappingUpdate, this);

			window.app.vent.on('Widget:removeMapping', this.removeMapping, this);

			this.setWidgetBinders();
			this.setTopZIndex();


			this.lastQueuedSyncWithSource = undefined;
		},
		onRender: function() {
			var self = this;
			if(!this.el.className.match(/ widget/)) {
				this.el.className += " widget";
			}

			// Bind/rebind rivets to the models
			rivets.bind(this.$el, {widget: this.model, sources: this.sources});
			// Bound above while still inside the widget; now out to the stage.
			this.moveBoxToStage();

			// The widget's own name, before any rename. A loaded patch's
			// saved title arrives after this first render (setFromModel),
			// so this is always the type's default.
			if(this.defaultTitle === undefined) { this.defaultTitle = this.model.get('title'); }
			this.setupTitleRename();
			// After the widget's own onRender has placed its display box
			// (Text moves it out to the canvas layer).
			_.defer(function() { self.linkDisplayBox(); });

			// Serial-free build (Windows/Linux, or --no-serial): drop the
			// "Serial" option from any Device dropdown and hide the serial
			// port picker. New widgets already default to Network (see
			// application.js's App.defaultDevice).
			if (window.app.buildConfig && window.app.buildConfig.serial === false) {
				this.$('option[value="ArduinoUno"]').remove();
				this.$('.serialPortPicker').hide();
			}

			if(this.sourceModel) {
				this.listenTo(this.sourceModel, 'change', this.syncWithSourceModel);
			}

			this.makeDraggable();

            this.$( ".widgetBottom .content" ).hide();

			// "More" panel tuning fields (scale/invert/easing/etc.) are
			// silently inert while monitoring - the suppressed signal
			// chain never reads them (see processSignalChain's early
			// return) - so block edits there instead of letting them
			// look like they took effect. Always in the DOM; CSS (see
			// body.ntk-monitoring in Widget.scss) is what actually shows/
			// enables it, driven off MonitorController's start/stop, so
			// this can't drift out of sync with the real monitoring
			// state. A widget's primary body (the knob/button a user
			// drags to simulate hardware) is deliberately left alone -
			// see the session that scoped this.
			this.$( ".widgetBottom .content" ).append('<div class="monitorBlockOverlay"></div>');
			this.$( ".monitorBlockOverlay" ).on('mousedown', function(e) {
				window.app.vent.trigger('Monitor:blockedEdit', e);
			});

            this.$( ".widgetBottom .tab" ).click(function() {
				// Widgets in this list manage .deviceIp's visibility
				// declaratively (a rivets rv-class-networkmode binding
				// reacting to deviceType, see Widget.scss) - jQuery's
				// .show()/.hide() here would set an inline style that
				// permanently outlives this click and beats that
				// class-based CSS rule, e.g. a .hide() while still in
				// Serial mode would block the field from ever showing
				// again even after switching to Network. Add a widget's
				// typeID here once it's been converted to that pattern.
				var usesDeclarativeDeviceVisibility = ['AnalogIn', 'Servo', 'AnalogOut', 'DigitalOut', 'GroveIn', 'Display', 'Encoder'].indexOf(self.typeID) !== -1;
				if (!usesDeclarativeDeviceVisibility) {
					if (self.model.get("deviceType") == "network") {
						self.$('.deviceIp').show();
					}
					else {
						self.$('.deviceIp').hide();
					}

					if(self.typeID == 'OSCOut') {
						self.$('.deviceIp').show();
					}
				}

                self.$( ".widgetBottom .content" ).toggle();
                self.restoreStack();
            });

			// Displays the cid on the widget for debugging purposes
			//self.$('.remove').append(' ' + this.model.attributes.wid);

		},
		onModelChange: function(model) {
		},
		/**
		 * Check if a hardware mapping has changed
		 *
		 * @param model
		 * @return {undefined}
		 */
		checkOutputMappingUpdate: function checkOutputMappingUpdate(model) {

			var changed = model.changedAttributes(),
				outputMapping = changed.outputMapping,
				hasInput = (this.deviceMode == 'in');

			// Push every 'out' change to hardware while this widget is an
			// active output device (AnalogOut/DigitalOut/Servo - each
			// defines its own deviceMode and enableDevice()), not just
			// the one snapshot enableDevice() sends when the widget
			// FIRST becomes active. Without this, a continuously
			// changing source (e.g. a free-running Pulse wired into
			// AnalogOut) only ever reaches the physical pin once, at
			// whatever value it happened to be at connect time - found
			// via hands-on testing 2026-09-22 (a blinking Pulse
			// correctly updated the widget's own display the whole
			// time, but the physical LED only ever changed once).
			if (changed.out !== undefined && this.deviceMode !== undefined && this.model.get('activeOut') === true && typeof this.enableDevice === 'function') {
				this.enableDevice();
			}

			// CloudIn/CloudOut are excluded from both blocks below - they
			// manage their own hardware addressing entirely through their
			// own getHardwareKey()/enableDevice() (host+port, not the
			// generic 'server' field getDeviceServerName()/Port() below
			// assume), and mirror their own 'topic' field into
			// outputMapping too (a naming leftover, not a real pin
			// mapping) - so this generic fallback logic doesn't just
			// duplicate their own correct hardware-switch call, it
			// actively sends a WRONG one: getDeviceServerName() falls
			// back to the literal string '127.0.0.1' when there's no
			// 'server' field (which Cloud widgets never have, they use
			// 'host' instead), and the resulting Widget:hardwareSwitch
			// carries no username/password/tls/sendInterval either. That
			// produces a real, spurious MQTT connection attempt to
			// 127.0.0.1 - with reconnectPeriod:5000, retrying forever -
			// the instant a user types into CloudOut/CloudIn's topic
			// field, regardless of what's actually in the host field or
			// whether the widget's own activeOut/active checkbox is even
			// on. Found 2026-09-29 via exactly that symptom in the
			// console. typeof this.getHardwareKey is used as the guard
			// (not a typeID check) since that method is unique to
			// CloudIn/CloudOut - no other widget defines it.
			var managesOwnHardwareAddress = (typeof this.getHardwareKey === 'function');

			// Real bug, reported 2026-09-30 (a widget tried to connect
			// the instant a pin was typed into its output mapping field,
			// before the active checkbox was ever checked) - same class
			// of problem as the CloudIn/CloudOut fix above (a generic
			// base-class path firing a hardware-switch attempt with no
			// regard for whether the widget is actually meant to be
			// live yet), just a DIFFERENT unguarded trigger point that
			// fix didn't touch: THIS block fires on outputMapping/
			// inputMapping changing at all, unconditionally, unlike the
			// changed.out block above (line ~166) which already
			// correctly checks activeOut. Only relevant when this.sources
			// is already populated (a widget wired into this one's inlet)
			// - typing a pin with nothing wired in was already a no-op
			// either way, which is presumably why this was missed for
			// as long as it was.
			var isActive = this.model.get('activeOut') === true;

			// A pin change on a live board output (DigitalOut, AnalogOut,
			// Servo) turns its connection off: the old pin is let go
			// (the server drives it low once its mapping is gone - see
			// nlMultiClientSync.js's releaseDroppedOutputPins) and the
			// checkbox shows the new pin isn't connected until it's
			// ticked again (Phil, 2026-12-29/30: the old pin stayed high
			// and the box stayed ticked). Not while a patch loads or an
			// undo restores - those set the pin and the checkbox together.
			var patcher = window.app && window.app.Patcher && window.app.Patcher.Controller;
			var settingWholeWidget = changed.activeOut !== undefined ||
				(patcher && (patcher.loadingPatch || patcher.restoringUndo));
			if(outputMapping && !managesOwnHardwareAddress && isActive && !settingWholeWidget &&
				(this.deviceMode === 'OUTPUT' || this.deviceMode === 'PWM' || this.deviceMode === 'SERVO') &&
				typeof this.unMapHardwareInlet === 'function') {
				this.unMapHardwareInlet();
				this.model.set('activeOut', false);
				return;
			}

			if(outputMapping && !managesOwnHardwareAddress && isActive) {
				// If a change has occurred make sure to send the change along to the server so we can switch pin modes if needed
				// Do this for all sources and include the address of the source
				for(var i=this.sources.length-1; i>=0; i--) {
					var deviceType = this.sources[i].model.get('type');
					if(deviceType !== undefined) {
						window.app.vent.trigger('Widget:hardwareSwitch', {
							deviceType: deviceType + ":" + this.getDeviceServerName() + ":" + this.getDeviceServerPort(),
							port: outputMapping,
							mode: this.deviceMode,
							hasInput: hasInput
						});
					}
				}
			}

			var inputMapping = model.changedAttributes().inputMapping;
			if(inputMapping && !managesOwnHardwareAddress && isActive) {
				// If a change has occurred make sure to send the change along to the server so we can switch pin modes if needed
				// Do this for all sources and include the address of the source
				for(var i=this.sources.length-1; i>=0; i--) {
					window.app.vent.trigger('Widget:hardwareSwitch', {deviceType: this.sources[i].model.get('type') + ":" + this.getDeviceServerName() + ":" + this.getDeviceServerPort(), port: inputMapping, mode: this.deviceMode} );
				}
			}
		},
		getDeviceModelType: function() {return this.model.get('deviceType') === undefined ? 'ArduinoUno' : this.model.get('deviceType')},
		getDeviceServerName: function() {return ((this.model.get('server') == undefined) || (this.model.get('server') === true) ) ? '127.0.0.1' : this.model.get('server')},
		getDeviceServerPort: function() {return this.model.get('port') == undefined ? 9001 : this.model.get('port')},
		makeDraggable: function() {

			var updateCables = function updateCables(e, object) {
				// update our own stored position (for saving the state of this widget and also for triggering change event to inform any listening widgets attached to this widget)
				if(object !== undefined) {
					//this.model.set({'offsetLeft': object.position.left, 'offsetTop': object.position.top, height: this.$el.height(), width: this.$el.width()});
					this.model.set({'offsetLeft': object.position.left, 'offsetTop': object.position.top, height: this.$el.height(), width: 148});
				}
				else if(this.$el.hasClass('outsideLevel') || !this.el.offsetParent) {
					// Hidden (inside a macro that isn't open): the page
					// reads its position as 0, 0, so keep the saved one -
					// Tidy Up moved every hidden widget to the corner
					// this way (2026-12-17).
				}
				else {
					// If we don't have an object (no object is passed when we are referencing the widget that was dragged), then use this widget's position as a reference
					//this.model.set({'offsetLeft': this.$el.position().left, 'offsetTop': this.$el.position().top, height: this.$el.height(), width: this.$el.width()});
					this.model.set({'offsetLeft': this.unzoomed(this.$el.position()).left, 'offsetTop': this.unzoomed(this.$el.position()).top, height: this.$el.height(), width: 148});
					
				}

				// update any patch cables that are attached to the inlets on this model with our new coordinates
				if(this.cables.length) {
					for(var i=this.cables.length-1; i>=0; i--) {
						if(this.cables[i].offsets) {
							this.cables[i].cable.updateCoordinates( {
								to: {x: this.model.get('offsetLeft') + this.cables[i].offsets.destination.x, y: this.model.get('offsetTop') + this.cables[i].offsets.destination.y},
							});
						}
						else {
							this.cables[i].cable.updateCoordinates( {
								to: {x: this.model.get('offsetLeft'), y: this.model.get('offsetTop')},
							});

						}
					}
				}
			};

			// For a group drag: the other widgets' cables follow too.
			this.updateCables = updateCables.bind(this);

			// Make Widget draggable. Lift it above its neighbours only for
			// the duration of the drag, then drop it back to the shared
			// baseline. (jQuery UI's `stack` option instead rewrites every
			// widget's z-index on every drag and leaves the dragged one on
			// top permanently - that's what kept parking one widget's wide
			// "more" panel over the widget beside it.)
			var patcher = window.app.Patcher && window.app.Patcher.Controller;
			this.$el.draggable({
				// Zoomed out, a widget drags from anywhere on it (its
				// controls don't take the mouse then - Patcher.setZoom).
				handle: (patcher && patcher.zoom < 1) ? false : '.dragHandle',
				// Dragging near the window's edge scrolls the canvas (it
				// pans, 2026-12-14). jQuery UI's default (20px from the
				// edge, 20px a step) ran away with the widget; this only
				// starts right at the edge, and slowly.
				scrollSensitivity: 10,
				scrollSpeed: 6,
				// The other selected widgets follow (Patcher's group drag).
				drag: (function(e, ui) {
					// Zoomed (CSS zoom on the canvas), jQuery UI mixes
					// screen and canvas pixels and the widget falls behind
					// the mouse. Follow the mouse in canvas pixels instead,
					// plus any scrolling since the drag began.
					var d = this.dragZoomStart;
					if(d && d.z !== 1) {
						var sc = document.getElementById('patcherRegion');
						ui.position.left = d.left + (e.clientX - d.x + (sc ? sc.scrollLeft - d.sl : 0)) / d.z;
						ui.position.top = d.top + (e.clientY - d.y + (sc ? sc.scrollTop - d.st : 0)) / d.z;
					}
					// Snap to Grid (View menu, on unless unticked): the
					// card's top-left corner lands on a canvas dot (every
					// 20 canvas pixels). Holding Cmd (Ctrl on Windows) moves it
					// freely - Option is taken: Option-drag copies. In a
					// group drag the others follow by the same amount, so
					// they keep their spacing.
					if(window.ntkSnapToGrid !== false && !e.metaKey && !e.ctrlKey) {
						ui.position.left = Math.round((ui.position.left + CARD_LEFT) / GRID_SNAP) * GRID_SNAP - CARD_LEFT;
						ui.position.top = Math.round(ui.position.top / GRID_SNAP) * GRID_SNAP;
					}
					updateCables.call(this, e, ui);
					window.app.Patcher.Controller.groupDragMove(this, ui.position);
				}).bind(this),
				start: (function(e) {
					var p = window.app.Patcher.Controller,
						sc = document.getElementById('patcherRegion');
					this.dragZoomStart = {z: (p && p.zoom) || 1, x: e.clientX, y: e.clientY,
						left: this.el.offsetLeft, top: this.el.offsetTop,
						sl: sc ? sc.scrollLeft : 0, st: sc ? sc.scrollTop : 0};
					this.$el.css('z-index', 20);
					window.app.Patcher.Controller.groupDragStart(this);
				}).bind(this),
				// jQuery UI 1.11's drag start (_normalizeRightBottom) pins
				// the widget's width and height inline whenever css('right')
				// isn't "auto" - and Chromium reports a computed px value
				// for every absolutely placed element, so every drag froze
				// the widget's box. A widget dragged with its "more" panel
				// open kept that open size after the panel closed: an
				// invisible box over the widgets below it, stealing their
				// clicks (found 2026-11-02 on Scene, whose panel is the
				// biggest). Let the box size itself again.
				stop: (function() {
					window.app.Patcher.Controller.groupDragEnd();
					this.$el.css({width: '', height: ''});
					this.restoreStack();
				}).bind(this),
			});

			this.$el.css({position: 'absolute'});
			// Set the data model on all outlets and make draggable
			this.$('.outlet').draggable({
				revert: true,
				stop: (function(e, ui) {
					updateCables.bind(this)(e);
				}).bind(this),
			}).data('model', this.model);

			// Make all inlets droppable and bind the onDrop handler when one drops onto it
			this.$('.inlet').draggable({
				revert: true,
				revertDuration: 0,
				stop: (function(e, ui) {
					this.unMapInlet(e, ui, this);
				}).bind(this),
			});

			// Only an outlet can be dropped on an inlet. Inlets are
			// draggable too (dragging one off unwires it), and jQuery UI's
			// default accept:'*' took an inlet dragged off over its
			// neighbour - e.g. in1 pulled down across in2 - as a drop
			// there. onDrop then threw on the missing source model, inside
			// jQuery UI's own drag-stop, so its cleanup never ran: the
			// dragged inlet kept ui-draggable-dragging and ignored every
			// later drag, and its cable couldn't be removed until a
			// reload (2026-10-29).
			this.$('.inlet').droppable({
				accept: '.outlet',
				hoverClass: 'hover',
				drop: (function(e, ui) {
					var droppedModel = $(ui.draggable).data('model');
					this.onDrop(e, ui, droppedModel);
				}).bind(this),
			});

			// Trigger ports fire on a click (clickTrigger) - say so.
			this.$('.inlet.headerPort[title]').each(function() {
				var title = this.getAttribute('title');
				if(title.indexOf('click to fire') === -1) {
					this.setAttribute('title', title + ' (or click to fire it)');
				}
			});

		},
		/**
		 * attach custom rivets binders for Widget views
		 *
		 * @return
		 */
		setWidgetBinders: function() {
			var self = this;
			// TODO: Pull out so this is not redefined everytime you create a widget
			rivets.binders.positionx = function(el, value) {
				el.style.left = parseInt( value, 10 ) + "px";
			};
			rivets.binders.positiony = function(el, value) {
				el.style.top = parseInt( value, 10 ) + "px";
			};

			rivets.binders['style-*'] = function(el, value) {
				el.style.setProperty(this.args[0], value/100);
			};
			rivets.binders['style-activecontrol'] = function(el, value) {
				var activeControl = this.model.get('activeControlParameter'),
					constructedValue = value;

				switch(activeControl) {
					case 'top':
					case 'left':
					case 'bottom':
					case 'right':
						constructedValue += 'px';
						break;
					case 'opacity':
						constructedValue /= 100;
					default:
						break;
				}

				el.style[activeControl] = constructedValue;
			};
			rivets.binders.selected = {
				bind: function(el) {
					var callback = function(e) {
						self.model.set(this.keypath.split(':')[1], $(e.currentTarget).find('option:selected').val());
					};

					$(el).on('change', _.bind(callback,this));
				},

				unbind: function(el) {
					$(el).off('change', this.callback);
				},

				routine: function(el, value) {
					self.$('select').val(value);
				}
			}
            // rivets formatters
            // Numbers rounded like 'rounded', text shown as it is
            // (CloudIn/CloudOut carry text as well as numbers, 2026-12-02).
            rivets.formatters.roundedOrText = function (value){
                if (value === undefined || value === null || value === '') return '--';
                if (isNaN(value)) return String(value);
                return Number(value).toFixed(0);
            }
            // A number rounded, or the start of a text value - for a
            // small display that a text input passes through (Process's
            // input, #160): "test200" shows as "test2…".
            rivets.formatters.roundedOrFragment = function (value){
                if (value === undefined || value === null || value === '') return '--';
                if (isNaN(value)) {
                    var text = String(value).replace(/\s+/g, ' ').trim();
                    return text.length > 6 ? text.slice(0, 5) + '\u2026' : text;
                }
                return Number(value).toFixed(0);
            }
            rivets.formatters.rounded = function (value){
                if (isNaN(value)) return '--';
                else return Number(value).toFixed(0);
            }
            rivets.formatters.twodecimals = function (value){
                var output = Number(value);
                if (isNaN(value)) return '--';
                else if (output >= 100) {
                    return output.toFixed(0);
                } else if (output >= 10 && output < 100) {
                    return output.toFixed(1);
                } else {
                    return output.toFixed(2);
                }
            }
		},
		/**
		 * Sets the ZIndex to place the widget at the top of the widget stack
		 *
		 * @return {undefined}
		 */
		// All widgets share one baseline z-index from CSS (.widget { z-index:
		// 4 }); among equal z-indexes the later one in the DOM - i.e. the
		// more recently added widget - paints on top, which is what this
		// used to approximate by hand. Writing an inline z-index here just
		// fought that CSS baseline, so it's now a no-op (kept as a hook).
		setTopZIndex: function setTopZIndex() {
		},

		// The widget's resting z-index: the shared baseline from CSS
		// (.widget { z-index: 4 }) normally, but dropped below the others
		// (OPEN_PANEL_Z) whenever its "more" panel is open so a panel that
		// overlaps a neighbour can't steal that neighbour's clicks. Called
		// after toggling the panel and after a drag ends (the drag lifts
		// the widget to z-index 20 for the duration and must not leave it
		// there, nor forget an open panel).
		restoreStack: function restoreStack() {
			var open = this.$('.widgetBottom .content').is(':visible');
			this.$el.css('z-index', open ? OPEN_PANEL_Z : '');
		},
		/**
		 * Called when you drop onto an inlet. Maps the dropped model w/ parameter to the inlet
		 *
		 * @param {Event} e
		 * @param {element} ui
		 * @param {Backbone.Model} model
		 * @return {void}
		 */
		onDrop: function(e, ui, model) {
			// Not dropped from an outlet - see makeDraggable's accept.
			if(!model) {
				return;
			}

			// Wiring a new cable is a structural patch edit - blocked
			// while monitoring (see MonitorController.js's blockAndWarn).
			if (window.app.monitoring && window.app.monitoring.active) {
				window.app.vent.trigger('Monitor:blockedEdit', e);
				return;
			}

			// REMOVE ANY CURRENTLY MAPPED INLETS
			this.unMapInlet(e, ui);

			var sourceField = ui.draggable[0].dataset.field,
				destinationField = e.target.dataset.field;

			// If the offsets have not been set from dragging, set them manually
			if(!this.model.get('offsetLeft') && !this.model.get('offsetTop')) {
				//this.model.set({'offsetLeft': this.$el.position().left, 'offsetTop': this.$el.position().top, height: this.$el.height(), width: this.$el.width()});
				this.model.set({'offsetLeft': this.unzoomed(this.$el.position()).left, 'offsetTop': this.unzoomed(this.$el.position()).top, height: this.$el.height(), width: 148});
			}

			if(!model.get('offsetLeft') && !model.get('offsetTop')) {
				//model.set({'offsetLeft': $(ui.draggable[0].parentNode.parentNode).position().left, 'offsetTop': $(ui.draggable[0].parentNode.parentNode).position().top, height: this.$el.height(), width: this.$el.width()});
				model.set({'offsetLeft': this.unzoomed($(ui.draggable[0].parentNode.parentNode).position()).left, 'offsetTop': this.unzoomed($(ui.draggable[0].parentNode.parentNode).position()).top, height: this.$el.height(), width: 148});
			}

			// Map the dropped model to this inlet
			app.Patcher.Controller.mapToModel({
				view: this,
				model: model,
				// use ui data-field to map
				IOMapping: {sourceField: sourceField, destinationField: destinationField},
				// the numbers here are to center the cables and visually nudge on the outlet/inlet for visual alignment
				inletOffsets: {source: {x: model.get('width') - 8, y: this.unzoomed(ui.draggable.css({top: 0, left: 0}).position()).top + 12}, destination: {x: 5, y: this.unzoomed($(e.target).position()).top + 12}},
			});

			$(e.target).addClass('connected');
		},
		/**
		 * Remove mapping objects and stop listening to the field. Also remove the cable associated with the inlet
		 *
		 * @param {Event} e
		 * @param {DOM element} ui
		 * @param {DOM element} draggable
		 * @return {void}
		 */
		unMapInlet: function(e, ui, draggable) {
			var inletField = e.target.dataset.field;

			// Find without mutating anything yet - unwiring an existing
			// cable is a structural patch edit, blocked while monitoring
			// (see MonitorController.js's blockAndWarn), but only when
			// there's actually a mapping here to remove; dragging an
			// inlet with nothing mapped to it is a no-op either way and
			// not worth a warning. Checked before this.sources gets
			// mutated below, so a blocked attempt can't desync this.sources
			// from the cable that's still visually there.
			var existingMapping = _.find(this.sources, function(item){ return item.map.destinationField === inletField; });
			if (existingMapping && window.app.monitoring && window.app.monitoring.active) {
				window.app.vent.trigger('Monitor:blockedEdit', e);
				return;
			}

			// Remove all mappings that match this inlet's field
			this.sourceToRemove = existingMapping;
			this.sources = _.reject(this.sources, function(item){ return item.map.destinationField === inletField; });

			if(this.sourceToRemove) {
				// Remove the cable and the reference to the cable from the cables array
				var cableToRemove = _.find(this.cables, function(item) { return item.map.destinationField === inletField});

				window.app.vent.trigger('Widget:removeMapping', this.sourceToRemove, this.model.get('wid') );

				cableToRemove !== undefined && cableToRemove.cable.remove();
				this.cables = _.reject(this.cables, function(item) { return item.map.destinationField === inletField});
			}

		},
		removeMapping: function removeMapping(source, modelWID) {
			if(source.viewWID == this.model.get('wid') ) {
				var modelType = modelWID.split(":")[0];

				if(modelType !== 'ArduinoUno') {
					this.sources = _.reject(this.sources, function(source) {
						return source.model.attributes.wid == modelWID;
					});
				}
				else {
					// IF the model is a hardware model
					this.sources = _.reject(this.sources, function(source) {
						//TODO: This seems sketchy. Doesn't allow for more than one type of device
						return source.model.attributes.type == modelType;
					});
				}
			}
		},
		/**
		 * add a patch cable to this widget so we can update and track it
		 *
		 * @param {Cable} cable
		 * @param {Backbone.Model} fromModel the model that the cable is attached to on the other side
		 * @return {WidgetView} this view
		 */
		addCable: function(cable, fromModel, inletOffsets, mapping, sourceViewID) {
			this.cables.push({ map: mapping, model: fromModel, cable: cable, offsets: inletOffsets, sourceViewID: sourceViewID });
			// So a clicked cable knows whose inlet it ends at (Patcher's
			// cable selection) and where it comes from.
			cable.owner = this;
			cable.field = mapping && mapping.destinationField;
			cable.sourceModel = fromModel;
			cable.map = mapping;
			if(mapping && mapping.showValue && cable.setShowValue) {
				cable.setShowValue(true, fromModel && fromModel.get(mapping.sourceField));
			}
			this.markTriggerCable(cable);
		},
		/**
		 * markTriggerCable - a trigger cable, to a header trigger or from
		 * a header next, is violet (Phil, 2026-12-17). Run again when a
		 * port becomes a header port or stops being one: a macro's, when
		 * trigger or next is ticked inside (Patcher.refreshMacroPorts).
		 *
		 * @param {object} cable - one of this widget's cables (CableManager)
		 */
		markTriggerCable: function(cable) {
			var mapping = cable && cable.map, fromModel = cable && cable.sourceModel;
			if(!mapping || !cable.el) { return; }
			var header = function(ports, key, field) {
				return _.some(ports || [], function(p) { return p.header && p[key] === field; });
			};
			var isTrigger = header(this.model.get('ins') || this.ins, 'to', mapping.destinationField) ||
				header(fromModel && (fromModel.get('outs')), 'to', mapping.sourceField);
			[cable.el, cable.dotsEl].forEach(function(el) { if(el) { el.classList.toggle('triggerCable', !!isTrigger); } });
		},
		/**
		 * Header ports (plans/control-flow.md): an `ins`/`outs` entry
		 * with `header: true` is drawn on the title bar - start on the
		 * left, done on the right - instead of in the body's port
		 * column. Such a widget's template lists `widget:bodyIns` /
		 * `widget:bodyOuts` (the rest) and writes its header ports
		 * itself.
		 *
		 * A saved patch stores each widget's ins/outs, and setFromModel
		 * puts the saved lists back - which would bring back a port
		 * that has since moved to the header. So for a widget with
		 * header ports the class's own lists always win. Widgets
		 * without are left alone: GroveIn's outs come from its sensor
		 * and must load as saved.
		 *
		 * @return {void}
		 */
		applyPortLayout: function() {
			var isHeader = function(port) { return port.header; };
			var ins = this.ins || [], outs = this.outs || [];
			this.hasHeaderPorts = _.some(ins.concat(outs), isHeader);
			if(!this.hasHeaderPorts) { return; }
			this.model.set({
				ins: ins,
				outs: outs,
				bodyIns: _.reject(ins, isHeader),
				bodyOuts: _.reject(outs, isHeader),
			});
		},
		/**
		 * portOffsetY - where a cable meets one of this widget's ports,
		 * worked out from the port's element the same way onDrop does
		 * (its position plus 12). Only for widgets with header ports
		 * (null otherwise): a patch saved before a port moved to the
		 * header stores the old cable position, and PatchLoader uses
		 * this to draw the cable to where the port is now.
		 *
		 * @param {string} field the port's data-field (in1, out1...)
		 * @param {string} kind 'inlet' or 'outlet'
		 * @return {number|null}
		 */
		portOffsetY: function(field, kind) {
			if(!this.hasHeaderPorts) { return null; }
			var el = this.$('.' + kind + '[data-field="' + field + '"]').first();
			return el.length ? this.unzoomed(el.position()).top + 12 : null;
		},
		/**
		 * remove the widget from both the DOM and the controller
		 *
		 * @return {void}
		 */
		removeWidget: function(e, calledFromLoader) {
			// Patcher.Controller.removeWidget blocks+warns and returns
			// without doing its own bookkeeping when this is a user-
			// initiated remove during monitoring, but it can't stop US
			// from continuing on to tear down cables and remove this
			// view's own DOM below - that has to be checked here too, or
			// the widget disappears from the canvas even though the
			// controller never actually removed it from its own state.
			if (!calledFromLoader && window.app.monitoring && window.app.monitoring.active) {
				window.app.vent.trigger('Monitor:blockedEdit', e);
				return;
			}

			app.Patcher.Controller.removeWidget(this, calledFromLoader);

			var IDsToRemove = [];
			for(var i=this.cables.length-1; i>=0; i--) {
				this.cables[i].cable.remove();
				IDsToRemove.push(i);
			}

			for(var i=IDsToRemove.length-1; i>=0; i--) {
				var indexOfID = IDsToRemove.indexOf(
					_.findWhere(this.cables, function(cable) {
						return cable.id = IDsToRemove[i];
					})
				);

				this.cables.splice(indexOfID, 1);
				window.app.cableManager.removeConnection(IDsToRemove[i]);
			}

			this.remove();
			if(this.onRemove) {
				this.onRemove();
			}
		},
		removeCable: function(cable) {

			// Find and remove the cable from the array
			this.cables = _.without(this.cables, _.find(
				this.cables, function(cableMap) {
					return cableMap.cable == cable;
				})
			);

			// Call the remove method on the cable itself
			cable.remove();
			window.app.cableManager.removeConnection(cable.id);
		},
		destinationModels: [],
		onSync: function() {},
		// A min/max range field left blank goes back to its default when
		// it loses focus, so the field shows the value scaling uses (#136).
		restoreBlankRange: function() {
			var model = this.model, defaults = SignalChainFunctions.RANGE_DEFAULTS;
			_.each(defaults, function(defaultValue, field) {
				if(!model.has(field)) return;
				if(isNaN(parseInt(model.get(field), 10))) model.set(field, defaultValue);
			});
		},

		// Clicking a widget's trigger port (the header inlet) fires it,
		// as if a cable had pulsed it - so a chain can be tried without
		// wiring a Button in first (#161). The pulse arrives the way a
		// cable's value does (updateNoTrigger), rises past the widget's
		// threshold, and drops back after a moment; the port flashes
		// for that time. A drag (unwiring) never fires a click - jQuery
		// UI swallows it.
		clickTrigger: function(e) {
			if($(e.target).closest('.unMap').length) { return; }
			var $port = $(e.currentTarget),
				field = $port.attr('data-field'),
				model = this.model;
			if(!field || this.triggerPulsing) { return; }

			var high = 1023;
			_.each(['threshold', 'triggerThreshold'], function(name) {
				var t = parseFloat(model.get(name));
				if(!isNaN(t) && t >= high) { high = t + 1; }
			});
			var before = parseFloat(model.get(field));
			if(isNaN(before)) { before = 0; }

			var self = this,
				set = function(value) {
					var attrs = {};
					attrs[field] = value;
					model.set(attrs, {updateNoTrigger: true});
				};
			this.triggerPulsing = true;
			$port.addClass('ctlflash');
			// Already high (a cable holding it up): drop it first, so the
			// pulse is a real rise.
			if(before >= high - 1) { set(0); }
			set(high);
			setTimeout(function() {
				set(before >= high - 1 ? before : 0);
				$port.removeClass('ctlflash');
				self.triggerPulsing = false;
			}, 200);
		},

		onChangeSettings: function(e) {

			// The field that was edited. There is one .settings input per
			// source, and a cable's (hidden, reading "in") can come before
			// the pin's - with a cable wired in, this read that one, and
			// typing a pin turned the field into "IN" (found 2026-11-27).
			var $input = (e && e.currentTarget) ? this.$(e.currentTarget) : this.$('.settings input:visible').first();
			var inputVal = $input.val();

			if(inputVal !== undefined && inputVal.length !== 0) {

				var allMappingsOtherThanThis = _.reject(window.app.Patcher.Controller.widgetMappings, function(map) {
					return map.viewWID == this.model.get('wid');
				}, this);

				var existingMappings = _.filter(allMappingsOtherThanThis, function(map) {
					return map.map.destinationField === inputVal;
				});

				if(existingMappings.length > 0) {
					this.sources[0].map.destinationField = "";
					this.model.set('outputMapping', "");
					alert('This port cannot be used as it is already in use by another widget.');

					return false;
				}
			}

			if($input.parents('.rightTab').length > 0 ) {
				this.model.set('outputMapping', inputVal);
			}
			else {
				this.model.set('inputMapping', inputVal);
			}

			//var mappings = this.sources.slice(this.sources.length-1);
			var mappings;
			mappings = JSON.parse(JSON.stringify(this.sources));

			for(var i=mappings.length-1; i >= 0; i--) {
				mappings[i].model = undefined;
			}

			window.app.vent.trigger('Widget:updateSourceMappings', this.model.get('wid'), mappings);
		},
		/**
		 * Takes the attributes from the sourceModel and maps them onto the selected attributes of the Widget's model
		 *
		 * @param model
		 * @return
		 */
		addInputMap: function(map) {

			// Check if we already have this mapping in sources
			var duplicate = false;
			for(var i=this.sources.length-1; i>=0; i--) {
				if(
					this.sources[i].map.destinationField === map.map.destinationField 
				   && this.sources[i].map.sourceField === map.map.sourceField
				   && this.sources[i].model.cid === map.model.cid
				   && this.sources[i].model.get('wid') === map.model.get('wid') ) {
					   duplicate = true;
				   }
			}

			if(!duplicate) {
				// A prior mapping to this SAME destination field (e.g.
				// this widget reconnected against a different model
				// instance - its default device at creation vs. the IP
				// it was actually set to, or deactivated/reactivated
				// against a fresh hardware connection) must be fully
				// replaced, not left in place alongside the new one -
				// stop listening to its old model and drop it from
				// sources, instead of only patching its sourceField in
				// place while the stale model reference (and its live
				// 'change' listener) stayed around forever. Root-caused
				// 2026-10-02 via two physical devices: a widget's inlet
				// doubled up and its displayed value flickered between
				// BOTH devices' live readings, because both the old and
				// new source models stayed wired to syncWithSource
				// indefinitely - confirmed by the symptom disappearing
				// the instant the OLDER device was disconnected.
				for(var i=this.sources.length-1; i>=0; i--) {
					if(this.sources[i].map.destinationField === map.map.destinationField) {
						this.stopListening(this.sources[i].model, 'change', this.syncWithSource);
						this.sources.splice(i, 1);
					}
				}

				this.sources.push(map);
				this.listenTo(map.model, 'change', this.syncWithSource);
			}
		},
		syncWithSource: function(externalModel, options) {
			if(options && (options.noRetrigger == true) ) {
				return false;
			}

			var thisWidgetModel = this.model;

			var sourceMappings = _.map(_.where(this.sources, {model: externalModel}), function(source) {
				return source.map;
			});

			// Trying to avoid duplicates caused my mouse events
			if( this.lastQueuedSyncWithSource == JSON.stringify(externalModel.attributes) ) {
				this.lastQueuedSyncWithSource = JSON.stringify(externalModel.attributes);

				//return false;
			}

			this.lastQueuedSyncWithSource = JSON.stringify(externalModel.attributes);

			// Map any incoming data to this model's data
			for(var i=sourceMappings.length-1; i>=0; i--) {
				var mapping = sourceMappings[i];
				if(thisWidgetModel.get('active') && thisWidgetModel.attributes[mapping.destinationField] !== undefined) {
					var value = externalModel.get(mapping.sourceField);
					// A 'change' event on the source model fires for ANY of
					// its attributes, not just this mapping's sourceField -
					// if that specific field happens to be undefined on
					// this particular change (e.g. a stale/unrelated
					// mapping, or a source model that doesn't carry this
					// field), there is no new data to apply. Previously
					// this defaulted to 0, which meant an unrelated change
					// elsewhere on the source could stomp the widget's
					// input to 0 - leave it alone instead.
					if(value !== undefined) {
						var attributes = {};
						attributes[mapping.destinationField] = value;
						// update the input of the widget

						var trigger = true;
						if(this.deviceMode == 'in') {
							trigger = false;
						}

						// updateNoTrigger refers to the widget itself not being updated, while the trigger refers to the model not triggering an update
						thisWidgetModel.set(attributes, {updateNoTrigger: true, trigger: trigger});
						// Show the value going through the cable - only when
						// that value changed: dragging the source widget
						// changes its model too (offsetLeft/Top), and its
						// cables flashed green with nothing flowing.
						for(var c=this.cables.length-1; c>=0 && externalModel.hasChanged(mapping.sourceField); c--) {
							if(this.cables[c].model === externalModel && this.cables[c].map && this.cables[c].map.destinationField === mapping.destinationField) {
								this.cables[c].cable.pulse && this.cables[c].cable.pulse(value);
							}
						}
					}
				}
				//else if(thisWidgetModel.get('active') && thisWidgetModel.get('activeOut') && externalModel.attributes[mapping.destinationField] !== undefined) {
				else if(thisWidgetModel.get('active') && thisWidgetModel.get('activeOut')) {
                    // update the output of the widget where hardware such as Arduino is involved
					if(externalModel.attributes[thisWidgetModel.get('outputMapping')] !== thisWidgetModel.get(mapping.sourceField)) {
						var attributes = {};

						attributes[thisWidgetModel.get('outputMapping')] = thisWidgetModel.get(mapping.sourceField);

						var trigger = true;
						if(this.deviceMode == 'in') {
							trigger = false;
						}

						// SET!
						externalModel.set(attributes, {fromServer: false, trigger: trigger, noRetrigger: true});
					}

				}
			}

			if(externalModel.changedAttributes().offsetLeft || externalModel.changedAttributes().offsetTop ) {
				if(this.cables.length) {
					for(var i=this.cables.length-1; i>=0; i--) {
						var cableObj = this.cables[i];
						if(cableObj.model === externalModel) {
							cableObj.cable.updateCoordinates( {
								from: {x: externalModel.get('offsetLeft') + cableObj.offsets.source.x, y: externalModel.get('offsetTop') + cableObj.offsets.source.y},
							});
						}
					}
				}
			}
		},
		/**
		 * Process any inputs through custom filters
		 *
		 * @return {undefined}
		 */
		processSignalChain: function() {
			// Monitor mode (see MonitorController.js) - scoped per-widget
			// (window.app.monitoring.wids, populated as values actually
			// arrive for each wid), not a blanket "any monitoring session
			// running anywhere" check. A widget actually being monitored
			// just displays whatever MonitorController pushes into its
			// model directly (model.set with updateNoTrigger, which is
			// what rivets renders from) instead of computing its own
			// value locally - skipping this early also means no locally-
			// computed value ever reaches checkOutputMappingUpdate/a real
			// hardware write for THAT widget, the whole point of
			// monitoring instead of controlling it. Originally a global
			// flag (no per-widget scoping at all) - found via hands-on
			// testing 2026-09-23 that this silently froze every OTHER
			// widget on canvas too, including a separately-added live
			// widget (e.g. an OSCOut sender) with nothing to do with the
			// monitored device - the gap this file's own MonitorController
			// docstring already called out as deliberately deferred.
			if (window.app.monitoring && window.app.monitoring.active &&
				window.app.monitoring.wids && window.app.monitoring.wids[this.model.get('wid')]) {
				return;
			}

			var outputs = this.model.get('outs'),
				outputsObj = {};

			if(outputs) {
				for(var i=outputs.length-1; i>=0; i--) {
					var output = outputs[i];
					// An outlet the widget sets itself (DigitalIn's done
					// pulse) skips the chain: scale would rescale it every
					// frame, and it would share the smoother's and
					// easing's state with the real outlet.
					if(output.noChain) { continue; }
					outputsObj[output.to] = this.model.get(output.from);

					var outputField = outputsObj[output.to];
					// Process the input through all signal functions attached to this view's signalChainFunctions array
					_.each(this.signalChainFunctions, function(func) {
						func = _.bind(func, this);
						outputField = func(outputField, this.model.attributes);
					}, this);

					outputsObj[output.to] = outputField;
				}

				for(var processedOutput in outputsObj) {
					var outputField = outputsObj[processedOutput];

					this.model.set(processedOutput, outputsObj[processedOutput]);

				}
			}
		},


		// Double-click a widget's header to rename it (2026-12-03). The
		// name is the model's own title, so it's saved with the patch;
		// clearing it brings back the widget's own name. A renamed header
		// shows the widget type on hover.
		setupTitleRename: function() {
			var self = this,
				$title = this.$('.widgetTop .title').first();
			if(!$title.length) { return; }
			$title.off('dblclick.rename').on('dblclick.rename', function(e) {
				if($(e.target).closest('.remove, input').length) { return; }
				self.startTitleRename($title);
			});
			this.stopListening(this.model, 'change:title', this.updateTitleRenamed);
			this.listenTo(this.model, 'change:title', this.updateTitleRenamed);
			this.updateTitleRenamed();
		},

		// The stage (plans/canvas-zoom.md): a widget's display box
		// (.detachedEl) is moved out of the widget into
		// #patcherRegion > .stage (Patcher.stageLayer), so it stays put
		// while the patch pans or zooms and can be hidden with the rest
		// of the stage. Each render builds a fresh box from the template
		// (Patcher.js's mapToModel re-renders a widget when something is
		// wired in), so the previous one is dropped here.
		//
		// Widget code keeps finding things in its box with this.$(...)
		// (see $ below), and the widget's delegated events
		// ('mouseup .detachedEl', 'mouseup .dragKnob'...) are bound on
		// the box too, since the box is no longer inside this.$el.
		// A box is tagged stage-<widget class> for styles that used to
		// reach it through the widget (.widget.button .theButton).
		moveBoxToStage: function() {
			if(window.app.server) { return; }
			var self = this,
				$box = this.$el.find('.detachedEl').first(),
				patcher = window.app.Patcher && window.app.Patcher.Controller,
				$stage = patcher && patcher.stageLayer ? patcher.stageLayer() : $();
			if(!$box.length || !$stage.length) { return; }
			if(this.$box && this.$box.length && this.$box[0] !== $box[0]) { this.$box.remove(); }
			this.$box = $box;
			var kind = String(_.result(this, 'className') || '').split(/\s+/)[0];
			$box.addClass('stageBox' + (kind ? ' stage-' + kind : '')).appendTo($stage);
			$box.off('.stageEvents');
			_.each(this.events, function(method, key) {
				var m = key.match(/^(\S+)\s+(.+)$/),
					fn = m && (_.isFunction(method) ? method : self[method]);
				if(!fn) { return; }
				var handler = function() { return fn.apply(self, arguments); },
					evt = m[1] + '.stageEvents';
				if($box.is(m[2])) { $box.on(evt, handler); }
				$box.on(evt, m[2], handler);
			});
		},
		// jQuery's position() is in screen pixels, which shrink when the
		// canvas is zoomed out (Patcher.setZoom); this turns one back
		// into canvas pixels.
		unzoomed: function(pos) {
			var p = window.app.Patcher && window.app.Patcher.Controller,
				z = (p && p.zoom) || 1;
			return z === 1 ? pos : {left: pos.left / z, top: pos.top / z};
		},
		// this.$ also searches the display box out on the stage.
		$: function(selector) {
			var $found = this.$el.find(selector),
				$box = this.$box;
			if($box && $box.length && !$.contains(this.el, $box[0])) {
				$found = $found.add($box.filter(selector)).add($box.find(selector));
			}
			return $found;
		},

		// #158: a widget's on-canvas box (Text's display, Image, Video,
		// HTML, Knob, Button - .detachedEl) shows the widget's header
		// name, hovering either one outlines both, and double-clicking
		// the name finds the widget. Text shows the name on its drag bar;
		// the others, whose whole box is the content, on a tag in the
		// corner that appears on hover.
		displayBox: function() {
			return (this.$box && this.$box.length) ? this.$box : this.$('.detachedEl');
		},
		linkDisplayBox: function() {
			var self = this,
				$box = this.displayBox();
			if(!$box.length || window.app.server) { return; }
			var $drag = $box.find('.detachedDrag').first(),
				$name;
			if($drag.length) {
				// After the minimize triangle, before Text's own label.
				$name = $drag.find('.displayName');
				if(!$name.length) {
					$name = $('<span class="displayName"></span>');
					var $collapse = $drag.find('.displayCollapse').first();
					if($collapse.length) { $name.insertAfter($collapse); } else { $name.prependTo($drag); }
				}
			} else {
				// The box can be the content element itself (Image's box
				// is the <img>), so the tag floats on the canvas over its
				// top-left corner instead of inside it.
				if(this.$nameTag) { this.$nameTag.remove(); }
				// A frame loop from the last render follows the old box.
				if(this._tagFrame) { cancelAnimationFrame(this._tagFrame); this._tagFrame = null; }
				// A widget with collapsibleBox (Image) gets a minimize
				// triangle on the tag, before the name (Phil, 2026-12-17).
				if(this.collapsibleBox) {
					this.$nameTag = $('<div class="displayNameTag withCollapse"><span class="displayCollapse" title="minimize">&#9662;</span><span class="tagName"></span></div>').appendTo(document.body);
					$name = this.$nameTag.find('.tagName');
					this.$nameTag.find('.displayCollapse').on('click', function(e) {
						e.stopPropagation();
						self.$nameTag.removeClass('shown');
						self.model.set('displayCollapsed', !self.model.get('displayCollapsed'));
					});
				} else {
					$name = this.$nameTag = $('<div class="displayNameTag"></div>').appendTo(document.body);
				}
			}
			this.$displayName = $name;
			this.stopListening(this.model, 'change:title', this.updateDisplayName);
			this.listenTo(this.model, 'change:title', this.updateDisplayName);
			this.updateDisplayName();

			// Leaving the box for its floating tag mustn't hide the tag,
			// so turning off waits a moment for the next enter.
			var offTimer,
				highlight = function(on) {
					clearTimeout(offTimer);
					if(!on) {
						offTimer = setTimeout(function() { show(!!self.pointerOverBox); }, 150);
						return;
					}
					show(true);
				},
				show = function(on) {
					$box.toggleClass('linkHighlight', on);
					// A widget inside a macro that isn't showing: the macro
					// holding it on the level showing is outlined instead.
					var patcher = window.app.Patcher && window.app.Patcher.Controller,
						host = on && patcher && patcher.shownFor ? patcher.shownFor(self) : self;
					if(self._linkHost && self._linkHost !== host) { self._linkHost.$el.removeClass('linkHighlight'); }
					self._linkHost = on ? host : null;
					self.$el.toggleClass('linkHighlight', on && host === self);
					if(host && host !== self) { host.$el.toggleClass('linkHighlight', on); }
					if(self.$nameTag) {
						var r = $box.get(0).getBoundingClientRect();
						self.$nameTag.css({left: r.left + 'px', top: r.top + 'px'})
							.toggleClass('shown', on && r.width > 0 && !document.fullscreenElement &&
								// Minimized (Image): its bar has the name already.
								!self.model.get('displayCollapsed'));
						if(on) { follow(); }
					}
				},
				// While the tag shows, keep it on the box's corner every
				// frame, so it moves with the box as it's dragged (it
				// used to stay where it was until the next hover).
				follow = function() {
					if(self._tagFrame) { return; }
					var step = function() {
						self._tagFrame = null;
						if(!self.$nameTag || !self.$nameTag.hasClass('shown')) { return; }
						var r = $box.get(0).getBoundingClientRect();
						self.$nameTag.css({left: r.left + 'px', top: r.top + 'px'});
						self._tagFrame = requestAnimationFrame(step);
					};
					self._tagFrame = requestAnimationFrame(step);
				};
			this.$el.off('.displayLink')
				.on('mouseenter.displayLink', function() { highlight(true); })
				.on('mouseleave.displayLink', function() { highlight(false); });
			// The box is on the stage, outside the widget (only Text's
			// drag bar and edges take the mouse).
			$box.add(this.$nameTag || $()).off('.displayLink')
				.on('mouseenter.displayLink', function() { highlight(true); })
				.on('mouseleave.displayLink', function() { highlight(false); });
			// Text's box body lets clicks through to widgets under it
			// (pointer-events: none), so it never gets mouse events - only
			// its bar and edges do. Follow the pointer against its
			// rectangle instead.
			if(this._boxMoveHandler) { document.removeEventListener('mousemove', this._boxMoveHandler); this._boxMoveHandler = null; }
			if($box.css('pointer-events') === 'none') {
				var boxEl = $box.get(0);
				this.pointerOverBox = false;
				this._boxMoveHandler = function(e) {
					var r = boxEl.getBoundingClientRect(),
						inside = r.width > 0 && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
					if(inside !== self.pointerOverBox) {
						self.pointerOverBox = inside;
						highlight(inside);
					}
				};
				document.addEventListener('mousemove', this._boxMoveHandler, {passive: true});
			}
			($drag.length ? $drag : $name).off('dblclick.displayLink').on('dblclick.displayLink', function(e) {
				if($(e.target).closest('.displayCollapse').length) { return; }
				e.stopPropagation();
				self.revealWidget();
			});
		},
		// The floating name tag and the display box live outside
		// this.$el - take them along. this.$box keeps pointing at the
		// removed box, so an onRemove (run after this) can still stop
		// its video or camera.
		remove: function() {
			if(this.$box) { this.$box.remove(); }
			if(this.$nameTag) { this.$nameTag.remove(); this.$nameTag = null; }
			if(this._tagFrame) { cancelAnimationFrame(this._tagFrame); this._tagFrame = null; }
			if(this._boxMoveHandler) { document.removeEventListener('mousemove', this._boxMoveHandler); this._boxMoveHandler = null; }
			return Backbone.Marionette.ItemView.prototype.remove.apply(this, arguments);
		},
		updateDisplayName: function() {
			if(!this.$displayName) { return; }
			var name = this.model.get('title') || this.defaultTitle || '';
			this.$displayName.text(name)
				.attr('title', name + ' - double-click to find the widget');
		},
		// Bring the widget into view and flash it.
		revealWidget: function() {
			var el = this.el,
				patcher = window.app.Patcher && window.app.Patcher.Controller;
			// Inside a macro: go in to it first.
			if(patcher && patcher.goToLevel && this.$el.hasClass('outsideLevel')) {
				patcher.goToLevel(patcher.findWidget(this.model.get('macro')) ? this.model.get('macro') : null);
			}
			// Centred, not just "nearest": the canvas pans, and a widget
			// at the edge of the view sits under the toolbar or the Add
			// Widgets panel.
			if(el.scrollIntoView) { el.scrollIntoView({behavior: 'smooth', block: 'center', inline: 'center'}); }
			this.$el.removeClass('linkFlash');
			void el.offsetWidth;  // restart the animation
			this.$el.addClass('linkFlash');
			clearTimeout(this.linkFlashTimer);
			this.linkFlashTimer = setTimeout(function() { $(el).removeClass('linkFlash'); }, 1300);
		},

		updateTitleRenamed: function() {
			var $title = this.$('.widgetTop .title').first(),
				renamed = this.defaultTitle !== undefined && this.model.get('title') !== this.defaultTitle;
			$title.toggleClass('renamed', renamed);
			// Renamed: the full name (the header may cut it off), then the
			// widget type and how to rename. NTK's tooltips keep the \n.
			$title.attr('title', renamed
				? this.model.get('title') + '\n' + (this.defaultTitle || this.typeID) + ' widget - double-click to rename'
				: 'double-click to rename');
		},

		startTitleRename: function($title) {
			var self = this;
			if($title.find('input.titleRename').length) { return; }
			var $input = $('<input type="text" class="titleRename">').val(this.model.get('title'));
			var done = false;
			var finish = function(save) {
				if(done) { return; }
				done = true;
				var name = $.trim($input.val());
				$input.remove();
				if(save) { self.model.set('title', name || self.defaultTitle); }
			};
			$input.on('keydown', function(e) {
				e.stopPropagation();
				if(e.key === 'Enter') { finish(true); }
				else if(e.key === 'Escape') { finish(false); }
			});
			$input.on('blur', function() { finish(true); });
			$input.on('mousedown dblclick', function(e) { e.stopPropagation(); });
			$title.append($input);
			$input.focus().select();
		},

		/**
		 * Set the attributes of a model based on a passed model
		 * (usually from something like a patch loader or something)
		 *
		 * @param {object} model
		 * @return {WidgetMulti} this view
		 */
		setFromModel: function(model) {
			this.$el.css({top: model.offsetTop, left: model.offsetLeft});
			this.model.set(model);
			this.applyPortLayout();

			// TODO: an eleventh hour hack to make sure that active and activeOut is properly set
			this.model.set('active', model.active);
			this.model.set('activeOut', model.activeOut);

			// Mirror mapToModel's active/activeOut gating (Patcher.js) -
			// only actually connect if this widget was saved as active.
			// Previously unconditional, which reconnected every
			// Network-hardware widget on every patch load regardless of
			// its own active toggle - a real bug found 2026-09-19 (NTK
			// connecting on load with no connect checkbox on).
			if(this.enableDevice !== undefined) {
				var isActiveInput = (this.deviceMode === undefined || this.deviceMode === "in") && this.model.get('active') === true;
				var isActiveOutput = this.deviceMode !== undefined && this.model.get('activeOut') === true;

				if(isActiveInput || isActiveOutput) {
					this.enableDevice();
				}
			}

			return this;
		},
		setAsHardwareOutput: function setAsHardwareOutput() {
			this.onModelChange = function(model) {
				for(var i=this.sources.length-1; i>=0; i--) {
					this.syncWithSource(this.sources[i].model);
				}
			};
		},
	});

});
