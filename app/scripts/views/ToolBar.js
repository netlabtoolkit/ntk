define([
	'application',
	'backbone',
	'text!tmpl/ToolBar_tmpl.js',
	'views/WidgetMap',
	'utils/PatchCode',
],
function( app, Backbone, Template, Widgets, PatchCode ) {
    'use strict';


	return Backbone.View.extend({
		events: {
			'click .savePatch': 'savePatch',
			'click .downloadPatch': 'downloadPatch',
			'click .pushPatchToDevice': 'pushPatchToDevice',
			'click .pullPatchFromDevice': 'pullPatchFromDevice',
			'click .loadPatch': 'showUploadFileDialog',
			'click .clearPatch': 'clearPatch',
            'click .hideWidgets': 'hideWidgets',
            'click .fullScreen': 'fullScreen',
            'click .monitorDevice': 'toggleMonitor',
            'mouseenter .showPinouts': 'showPinouts',
            'click .showPinouts': 'showPinouts',
            'mouseleave .showPinouts': 'hidePinoutsSoon',
            'click .openAddWidgets': 'toggleAddWidgetsPanel',
            'click .showOverview': 'showOverview',
            'click .toggleStage': 'toggleStage',
            'click .toggleZoom': 'toggleZoom',
            'click .openSettings': 'toggleSettingsPanel',
            'change .defaultDeviceType': 'defaultDeviceTypeChange',
            'change .defaultDeviceAddress': 'defaultDeviceServerChange',
            'change .defaultDevicePortInput': 'defaultDevicePortChange',
            'change .defaultSerialPortSelect': 'defaultDeviceServerChange',
            'click .applyDeviceToWidgets': 'applyDeviceToWidgets',
            'mousedown .defaultDeviceSerialPortPicker': 'requestDefaultSerialPorts',
		},
		subViews: [],
		template: _.template(Template),
		className: 'toolBar',
        widgetsVisible: true,
		// Add Widgets panel display-label overrides, keyed by the real
		// internal widget type (see sortWidgetCategories()/render() below,
		// and Patcher.js's creation dispatch) - only the label shown in
		// the panel changes, nothing else reads this map.
		WIDGET_DISPLAY_NAMES: {
			// The widgets' own title bars say DCC Thrtl / DCC Func -
			// "DCC Throttle" doesn't fit beside the ×.
			'DCCThrottle': 'DCC Throttle',
			'DCCFunction': 'DCC Function',
		},

		initialize: function initialize() {
			window.app.vent.on('serialPortList', this.updateDefaultSerialPortOptions, this);
			// View > Show DCC Widgets in the app menu (electronApp.js).
			window.app.vent.on('ToolBar:showDCC', this.showDCCWidgets, this);
			// The banner (MonitorController.js) has its own Stop button -
			// stopping monitor mode from there needs to be reflected here
			// too, not just when THIS button is what triggered the stop.
			// window.app.monitoring.active is the single shared source of
			// truth both surfaces read from.
			window.app.vent.on('monitorStatus', this.indicateMonitorActive, this);
			window.app.vent.on('hardwareConnectionFailed', this.indicateHardwareConnectionFailed, this);
			window.app.vent.on('hardwareInUse', this.indicateHardwareInUse, this);
			window.app.vent.on('deviceStatusResult', this.onDeviceStatusResult, this);
			// Otherwise the status bar keeps showing whatever it last
			// polled (e.g. still "Controlled") for up to
			// DEVICE_STATUS_POLL_INTERVAL_MS after a push actually
			// changed the device's real state - true for both a real
			// push (Patcher.js's own auto-Monitor already re-polls once
			// IT fires, but that's ~2s later, not instant) and an erase
			// (which has no auto-Monitor step at all, so without this
			// the bar could go stale indefinitely until the next
			// scheduled tick).
			window.app.vent.on('pushPatchResult', function(result) {
				if(result.ok) { this.pollDeviceStatus(); }
			}, this);

			// Push/Pull/Monitor all wait on a device round-trip before
			// anything visible happens (Pull's "replace the canvas?"
			// dialog only appears once the patch has actually come
			// back) - with no feedback in between, a click looks like
			// it didn't register. The button itself shows a busy state
			// from the moment the request really goes out (keyed off
			// the Widget:* / Monitor:start events Patcher.js and
			// MonitorController.js fire, not the raw click, so a
			// cancelled confirm or a "no device set" alert never
			// leaves it stuck) until the matching result arrives.
			window.app.vent.on('Widget:pushPatchToDevice', function() {
				this.setButtonBusy(this.$('.pushPatchToDevice'), 'Pushing...');
			}, this);
			window.app.vent.on('pushPatchResult', function() {
				this.clearButtonBusy(this.$('.pushPatchToDevice'));
			}, this);
			window.app.vent.on('Widget:pullPatchFromDevice', function() {
				this.setButtonBusy(this.$('.pullPatchFromDevice'), 'Pulling...');
			}, this);
			window.app.vent.on('pullPatchResult', function() {
				this.clearButtonBusy(this.$('.pullPatchFromDevice'));
			}, this);
			// Cleared by indicateMonitorActive (every monitorStatus) or
			// a Monitor:stop while still connecting.
			window.app.vent.on('Monitor:start', function() {
				this.setButtonBusy(this.$('.monitorDevice'), 'Connecting...');
			}, this);
			window.app.vent.on('Monitor:stop', function() {
				this.clearButtonBusy(this.$('.monitorDevice'));
			}, this);
		},
		// Fallback so a result that never arrives (device dropped off
		// the network mid-request) can't leave a button stuck busy.
		BUTTON_BUSY_TIMEOUT_MS: 20000,
		setButtonBusy: function($button, busyLabel) {
			if(!$button.hasClass('busy')) {
				$button.data('idleLabel', $button.text());
			}
			$button.addClass('busy').text(busyLabel);
			clearTimeout($button.data('busyTimer'));
			$button.data('busyTimer', setTimeout(this.clearButtonBusy.bind(this, $button), this.BUTTON_BUSY_TIMEOUT_MS));
		},
		clearButtonBusy: function($button) {
			if(!$button.hasClass('busy')) { return; }
			clearTimeout($button.data('busyTimer'));
			$button.removeClass('busy').text($button.data('idleLabel'));
		},
		render: function() {
			this.el.innerHTML = this.template();

			// Serial-free build: drop "Serial" from the Settings-drawer
			// Device picker and hide its serial port dropdown. Use
			// window.app, not the `app` module param - ToolBar.js and
			// application.js are a circular dependency, so the param is
			// undefined during this first render.
			if (window.app.buildConfig && window.app.buildConfig.serial === false) {
				this.$('.defaultDeviceType option[value="ArduinoUno"]').remove();
				this.$('.defaultDeviceSerialPortPicker').hide();
			}

			var sortedWidgets = this.sortWidgetCategories();

			// A category opened near the bottom of the panel used to put
			// its widget buttons below the edge of the window, with
			// nothing to show they were there (the panel scrolls, but
			// only if you think to). Scroll the panel up just far enough
			// to bring the whole list into view - or, if the list is
			// taller than the panel, far enough to put the category's
			// own header at the top. Measured from the last button, not
			// the <ul>: its items are floated, so the list itself has no
			// height.
			function revealCategoryList($header, $list) {
				var $panel = $header.closest('.addWidgets'),
					$lastItem = $list.children().last();
				if($panel.length === 0 || $lastItem.length === 0) { return; }

				var panelRect = $panel[0].getBoundingClientRect(),
					hiddenBelow = $lastItem[0].getBoundingClientRect().bottom - panelRect.bottom,
					roomAbove = $header[0].getBoundingClientRect().top - panelRect.top;
				if(hiddenBelow <= 0) { return; }

				var scrollBy = Math.min(hiddenBelow + 8, roomAbove);
				if(scrollBy > 0) {
					$panel.stop(true).animate({scrollTop: $panel.scrollTop() + scrollBy}, 200);
				}
			}

			// Just above the categories (appended next), as the list's heading.
			this.$('.addWidgets').append('<a class="allWidgetsHelp" href="https://www.netlabtoolkit.org/documentation/widgets/" target="_blank">Help for all widgets</a>');

			for(var categoryName in sortedWidgets) {
				var categoryEl = document.createElement('div'),
					categoryUl = document.createElement('ul'),
                    categoryClasses = 'category cat' + categoryName.replace('/','-');

				$(categoryEl)
					.addClass(categoryClasses)
					.text(categoryName)
					.click(function categoryClick(e) {
						var $list = $(this).next('ul');
						$list.toggle();
						if($list.is(':visible')) {
							revealCategoryList($(this), $list);
						}
					})


					var categoryWidgets = sortedWidgets[categoryName];
					// Alphabetical by the label shown. GroveIn used to be
					// pinned to the end as experimental; it isn't now
					// (Phil, 2026-12-19).
					var names = this.WIDGET_DISPLAY_NAMES,
						label = function(w) { return (names[w] || w).toLowerCase(); };
					categoryWidgets.sort(function(a, b) {
						return label(a) < label(b) ? -1 : (label(a) > label(b) ? 1 : 0);
					});

					for(var j=0; j <= categoryWidgets.length-1; j++) {
						var widgetEl = document.createElement('li'),
							widgetName = categoryWidgets[j],
                            widgetClasses = 'addWidget widget' + categoryName.replace('/','-');

						$(widgetEl)
							.addClass(widgetClasses)
							.data('widgetType', widgetName)
							// Display label only - widgetName itself (used
							// for .data('widgetType', ...) above, and for
							// everything downstream: Patcher.js's creation
							// dispatch, saved-patch widgetType strings)
							// must stay
							// the real internal type, e.g. 'GroveIn',
							// so renaming what's shown here (its on-canvas
							// title is 'GroveIn') doesn't touch any of that.
							.text(this.WIDGET_DISPLAY_NAMES[widgetName] || widgetName)
							// What it's for, beside the panel (Tooltips.js) so
							// it doesn't cover the names below.
							.attr({title: Widgets[widgetName].prototype.description || null, 'data-tip-side': 'left'})
							.on('click', function(e) {
								e.preventDefault();
								e.stopPropagation();

								if(window.app.serverMode) {
									window.app.trigger('RestrictiveOverlay:showMessage', e);

									return false;
								}

								window.app.vent.trigger('ToolBar:addWidget', $(this).data('widgetType'));
							});

						$(categoryUl).append(widgetEl);

					}

					this.$('.addWidgets').append(categoryEl);
					$(categoryEl).after(categoryUl);

			}

			var fileInput = this.$('#patchFileUpload')[0];
			fileInput.addEventListener("change", this.loadPatch.bind(this) );

			this.initDefaultDeviceUI();
			this.startDeviceStatusPolling();

			// The DCC category stays hidden unless View > Show DCC
			// Widgets is ticked (window.ntkShowDCC, set by the app menu).
			this.showDCCWidgets(!!window.ntkShowDCC);
		},
		/**
		 * showDCCWidgets - show or hide the DCC category in the Add
		 * Widgets panel (View > Show DCC Widgets). Only the panel entry:
		 * DCC widgets already in a patch keep working.
		 *
		 * @param {boolean} show
		 */
		showDCCWidgets: function(show) {
			this.$('.addWidgets').toggleClass('hideDCC', !show);
		},
		/**
		 * initDefaultDeviceUI - reflect window.app.defaultDevice in the
		 * Settings drawer's Device controls, and kick off serial port
		 * detection if it defaults to Serial.
		 *
		 * @return {void}
		 */
		initDefaultDeviceUI: function() {
			var defaultDevice = window.app.defaultDevice;

			this.$('.defaultDeviceType').val(defaultDevice.deviceType);
			this.prefillDefaultNetworkAddress();
			this.$('.defaultDeviceAddress').val(defaultDevice.deviceType === 'network' ? defaultDevice.server : '');
			this.$('.defaultDevicePortInput').val(defaultDevice.port);
			this.updateDefaultDeviceVisibility();

			if(defaultDevice.deviceType === 'ArduinoUno') {
				this.requestDefaultSerialPorts();
			}
		},
		updateDefaultDeviceVisibility: function() {
			var isNetwork = window.app.defaultDevice.deviceType === 'network';

			this.$('.defaultDeviceIp, .defaultDevicePort, .defaultDeviceApply').toggle(isNetwork);
			this.$('.defaultDeviceSerialPortPicker').toggle(!isNetwork);
		},
		// 192.168.4.1 matches the CircuitPython Firmata firmware's SoftAP
		// mode fixed IP (see Patcher.js's getDefaultDeviceMapping) - shown
		// as an actual starting value here, not just a silent fallback,
		// whenever Network mode is picked with no real address entered yet
		// ("auto" is leftover from Serial mode, not a real IP).
		prefillDefaultNetworkAddress: function() {
			var defaultDevice = window.app.defaultDevice;

			if(defaultDevice.deviceType === 'network' && (!defaultDevice.server || defaultDevice.server === 'auto')) {
				defaultDevice.server = '192.168.4.1';
			}
		},
		defaultDeviceTypeChange: function() {
			window.app.defaultDevice.deviceType = this.$('.defaultDeviceType').val();
			this.prefillDefaultNetworkAddress();
			this.$('.defaultDeviceAddress').val(window.app.defaultDevice.deviceType === 'network' ? window.app.defaultDevice.server : '');
			this.updateDefaultDeviceVisibility();
			this.persistDefaultDevice();

			if(window.app.defaultDevice.deviceType === 'ArduinoUno') {
				this.requestDefaultSerialPorts();
			}
			this.pollDeviceStatus();
		},
		// Bound to both the ip text input (Network mode) and the serial port
		// select (Serial mode) - like a widget's own Device panel, both
		// write into the same underlying "server" field.
		// The Device group's Pinouts: a flyout of the board diagrams (the
		// same as Help > Board Pinouts) beside the button, on hover (Phil,
		// 2026-12-29). In <body>, since the toolbar's groups clip.
		showPinouts: function(e) {
			var self = this;
			var api = window.ntkElectron;
			if(!api || !api.pinoutList) { return; }
			clearTimeout(this.pinoutHideTimer);
			var r = e.currentTarget.getBoundingClientRect();
			var $fly = $('.ntkPinoutFlyout');
			if(!$fly.length) {
				$fly = $('<div class="ntkPinoutFlyout"></div>').appendTo('body');
				$fly.on('mouseenter', function() { clearTimeout(self.pinoutHideTimer); });
				$fly.on('mouseleave', function() { self.hidePinoutsSoon(); });
				$fly.on('click', '.ntkPinoutItem', function() {
					api.openPinout(parseInt($(this).attr('data-i'), 10));
					$fly.hide();
				});
			}
			$fly.css({ left: Math.round(r.right) + 'px', top: Math.round(r.top) + 'px' }).show();
			api.pinoutList().then(function(names) {
				$fly.html(names.length ? names.map(function(n, i) {
					return '<div class="ntkPinoutItem" data-i="' + i + '">' + $('<div>').text(n).html() + '</div>';
				}).join('') : '<div class="ntkPinoutNone">No pinouts found</div>');
			});
		},
		hidePinoutsSoon: function() {
			clearTimeout(this.pinoutHideTimer);
			this.pinoutHideTimer = setTimeout(function() { $('.ntkPinoutFlyout').hide(); }, 250);
		},
		defaultDeviceServerChange: function(e) {
			// Trimmed for the same reason as a widget's own server field
			// (see WidgetMulti.js's change:server listener).
			var server = $(e.currentTarget).val().trim();
			if($(e.currentTarget).is('input')) {
				$(e.currentTarget).val(server);
			}
			window.app.defaultDevice.server = server;
			this.persistDefaultDevice();
			this.pollDeviceStatus();
		},
		defaultDevicePortChange: function() {
			window.app.defaultDevice.port = parseInt(this.$('.defaultDevicePortInput').val(), 10) || 3030;
			this.persistDefaultDevice();
			this.pollDeviceStatus();
		},
		// Widgets that talk to a board over Firmata and take their ip/port
		// from the Device default when placed (see Patcher.js's
		// applyDefaultDeviceToModel). OSC/Cloud widgets also have a
		// server field, but it points somewhere else, so they're left out.
		BOARD_WIDGET_TYPES: ['AnalogIn', 'AnalogOut', 'DigitalIn', 'DigitalOut', 'Display', 'Encoder', 'GroveIn', 'NeoPixel', 'Servo'],
		/**
		 * applyDeviceToWidgets - set every Network board widget already on
		 * the canvas to the Device default's ip and port, for widgets
		 * placed before the right address was entered. Each widget turns
		 * itself off when its address changes (its own onModelChange), so
		 * the user switches them back on against the new board.
		 *
		 * @return {void}
		 */
		applyDeviceToWidgets: function() {
			var self = this,
				defaultDevice = window.app.defaultDevice,
				port = parseInt(defaultDevice.port, 10) || 3030,
				count = 0;

			if(defaultDevice.deviceType !== 'network' || !defaultDevice.server) { return; }

			window.app.Patcher.Controller.widgetModels.each(function(model) {
				if(self.BOARD_WIDGET_TYPES.indexOf(model.get('typeID')) === -1) { return; }
				if(model.get('deviceType') !== 'network') { return; }
				if(model.get('server') === defaultDevice.server && parseInt(model.get('port'), 10) === port) { return; }
				model.set({server: defaultDevice.server, port: port});
				count++;
			});

			var $button = this.$('.applyDeviceToWidgets');
			$button.text(count === 0 ? 'All widgets already use this ip' :
				(count === 1 ? '1 widget changed - switch it on' : count + ' widgets changed - switch them on'));
			clearTimeout(this.applyDeviceLabelTimer);
			this.applyDeviceLabelTimer = setTimeout(function() {
				$button.text('Set widgets to this ip');
			}, 3000);
		},
		/**
		 * persistDefaultDevice - save window.app.defaultDevice to
		 * localStorage so the last IP/port/type entered here is what
		 * shows up on the next launch (see application.js, which reads
		 * this same key at startup) instead of always resetting to the
		 * hardcoded fallback.
		 *
		 * @return {void}
		 */
		persistDefaultDevice: function() {
			try {
				localStorage.setItem('ntk.defaultDevice', JSON.stringify(window.app.defaultDevice));
			}
			catch(e) {
				// Not fatal - just means the default won't be remembered next launch.
			}
		},
		/**
		 * Device status polling (Settings drawer's default Network
		 * device only, see the design discussion this was built from -
		 * added 2026-09-30 after a real debugging session where a
		 * standalone patch was left loaded on a device with nothing in
		 * NTK able to tell before connecting for real). Only meaningful
		 * for the "idle" case: an existing real widget connection to
		 * this device already shows its own live state (data flowing,
		 * or the Monitor banner) with no polling needed - this exists
		 * purely to answer "what's happening on this device before I
		 * connect anything to it". See DeviceStatusCheck.js (server)
		 * for why 'controlled'/'monitored' can't be told apart here -
		 * both just look like "in-use" from a poll that can't get
		 * through.
		 */
		DEVICE_STATUS_POLL_INTERVAL_MS: 10000,
		startDeviceStatusPolling: function() {
			// Hardware-verified real bug 2026-09-30: render() can run
			// more than once for this view (Backbone/Marionette
			// re-renders), and this used to set a fresh setInterval
			// every time without ever clearing the previous one - each
			// extra render() left another 10s polling loop running
			// forever in the background, all independently offset from
			// each other. Symptom matched exactly: the status bar
			// updating at irregular sub-10s intervals instead of a
			// clean 10s cadence, from several overlapping polls
			// in flight at once. Clearing any existing timer first
			// guarantees exactly one recurring poll loop no matter how
			// many times this gets called.
			if(this._deviceStatusPollTimer) {
				window.clearInterval(this._deviceStatusPollTimer);
			}
			this.pollDeviceStatus();
			this._deviceStatusPollTimer = window.setInterval(
				this.pollDeviceStatus.bind(this),
				this.DEVICE_STATUS_POLL_INTERVAL_MS
			);
		},
		pollDeviceStatus: function() {
			var defaultDevice = window.app.defaultDevice;
			if(defaultDevice.deviceType !== 'network' || !defaultDevice.server || defaultDevice.server === 'auto') {
				this.renderDeviceStatus(null);
				this._lastSettledHostPort = null;
				return;
			}
			// Shown immediately, not left blank/hidden, only for the
			// FIRST check of a given host:port (or right after it
			// changes) - a real device check can take a few seconds
			// (DeviceStatusCheck.js's own up-to-8s timeout for .local
			// hostnames), and leaving the bar empty that whole time
			// reads as "broken" rather than "checking" (same principle
			// as this project's other state-visibility fixes - see
			// CLAUDE.md's widget design principles). Reported
			// 2026-10-01: showing this on EVERY recurring poll (every
			// ~10s, see startDeviceStatusPolling) made the bar flicker
			// to "Checking..." and back even when the status hadn't
			// changed at all - once a real result has settled for this
			// host:port, stay on it until the result itself changes (or
			// the host:port does) rather than re-flashing "pending" on
			// every single poll cycle. See onDeviceStatusResult() for
			// where _lastSettledHostPort gets set.
			var hostPort = defaultDevice.server + ':' + (defaultDevice.port || 3030);
			if(this._lastSettledHostPort !== hostPort) {
				this.renderDeviceStatus('pending');
			}
			window.app.vent.trigger('checkDeviceStatus', {
				host: defaultDevice.server,
				port: defaultDevice.port || 3030,
			});
		},
		onDeviceStatusResult: function(result) {
			var defaultDevice = window.app.defaultDevice;
			// A result for a host/port the user has since changed away
			// from (e.g. a slow .local lookup finally landing after the
			// IP field was edited) - stale, ignore it rather than show
			// misleading status for the wrong device.
			if(result.host !== defaultDevice.server || result.port !== (defaultDevice.port || 3030)) {
				return;
			}
			this._lastSettledHostPort = result.host + ':' + result.port;
			// null here means the probe itself failed/timed out (device
			// genuinely unreachable - powered off, wrong IP, etc.) -
			// distinct from pollDeviceStatus's own null (no network
			// device configured at all, nothing to check). Reported
			// 2026-09-30: with the device actually off, every poll cycle
			// showed "Checking..." then fell back to the SAME hidden
			// state this "not configured" case uses, flickering white/
			// nothing every ~10s as each timeout landed - not wrong,
			// but indistinguishable from "nothing to see here" and
			// needlessly noisy. Mapping to its own calm, persistent
			// state instead.
			this.renderDeviceStatus(result.status || 'unreachable');
		},
		// label/explanation per status - see nlMultiClientSync.js's
		// client:checkDeviceStatus for how 'controlled'/'monitored' are
		// determined (server-side, from connections it already made -
		// not something the device itself is asked). 'in-use' is the
		// fallback for a real connection this server didn't establish
		// itself watching for right now (should be rare in practice,
		// but the device probe can still land there if neither check
		// matched for some other reason).
		// Explanations must fit three lines of the 250px bar, which is a
		// fixed height (see .deviceStatusBar in toolBar.scss) - longer
		// text is cut off rather than growing the bar.
		DEVICE_STATUS_INFO: {
			'pending': {
				label: 'Checking...',
				explanation: '',
			},
			'standalone': {
				label: 'Standalone',
				explanation: 'Running a standalone patch, not connected to NTK. Push a blank patch to remove it.',
			},
			'waiting': {
				label: 'Waiting',
				explanation: 'Idle, no standalone patch loaded.',
			},
			'connecting': {
				label: 'Connecting...',
				explanation: 'A widget in this patch is connecting to this device.',
			},
			'controlled': {
				label: 'Controlled',
				explanation: 'A widget in this patch is connected and driving this device live.',
			},
			'monitored': {
				label: 'Monitored',
				explanation: 'Running a standalone patch, watched (not controlled) by NTK\'s Monitor mode.',
			},
			'in-use': {
				label: 'In use',
				explanation: 'In use by another user - NTK on another computer (or another program) is connected to this device.',
			},
			'unreachable': {
				// No explanation text - unlike the other states, this is
				// expected to show up routinely (authoring without
				// hardware connected is core to how NTK works, not an
				// edge case - see CLAUDE.md's widget design principles).
				// (The bar is a fixed height for every status now - see
				// .deviceStatusBar in toolBar.scss - so text length no
				// longer moves the panel below it.)
				label: 'Unreachable',
				explanation: '',
			},
		},
		renderDeviceStatus: function(status) {
			var $bar = this.$('.deviceStatusBar');
			var info = this.DEVICE_STATUS_INFO[status];

			$bar.toggleClass('hasStatus', !!info);
			_.each(_.keys(this.DEVICE_STATUS_INFO), function(key) {
				$bar.removeClass('status-' + key);
			});

			if(!info) {
				this.$('.deviceStatusValue').text('');
				this.$('.deviceStatusExplanation').text('');
				return;
			}

			$bar.addClass('status-' + status);
			this.$('.deviceStatusValue').text(info.label);
			this.$('.deviceStatusExplanation').text(info.explanation);
		},
		requestDefaultSerialPorts: function() {
			window.app.vent.trigger('listSerialPorts');
		},
		updateDefaultSerialPortOptions: function(ports) {
			var $select = this.$('.defaultSerialPortSelect'),
				currentValue = window.app.defaultDevice.server;

			$select.find('option.detectedPort').remove();

			_.each(ports, function(port) {
				var label = port.manufacturer ? port.path + ' (' + port.manufacturer + ')' : port.path;
				$select.append('<option class="detectedPort" value="' + port.path + '">' + label + '</option>');
			});

			$select.val(currentValue || 'auto');
		},
		/**
		 * Sort all widgets into a categories object
		 *
		 * @return {object}
		 */
		sortWidgetCategories: function sortCategories() {
			//var categories = {all: []};
            var categories = {};


			for(var widgetName in Widgets) {
				var widget = Widgets[widgetName].prototype;

				// Skip back-compat aliases (a map key that isn't the
				// widget's own typeID, e.g. 'PoseTrack' -> PoseRecog) so
				// the Add Widgets panel doesn't list the same widget twice.
				if(widget.typeID && widget.typeID !== widgetName) {
					continue;
				}

				if(widget.categories.length > 0) {
					var widgetCategories = widget.categories;
					for(var j=widgetCategories.length-1; j>=0; j--) {
						var category = widgetCategories[j].toUpperCase();

						if(categories[category] == undefined) {
							categories[category] = [];
						}

						categories[category].push(widgetName);
					}
				}

				//categories.all.push(widgetName);
			}

			return categories;
		},
		showUploadFileDialog: function(e) {
			if (window.app.monitoring && window.app.monitoring.active) {
				window.app.vent.trigger('Monitor:blockedEdit', e);
				return;
			}
			if(!window.app.serverMode) {
				this.$('#patchFileUpload').click();
			}
			else {
				window.app.trigger('RestrictiveOverlay:showMessage', e);
			}
		},
		loadPatch: function(e) {
			if(window.app.serverMode) {
				window.app.trigger('RestrictiveOverlay:showMessage', e);
				return false;
			}
			//var JSONString = prompt('Paste your JSON here');
			//window.app.vent.trigger('ToolBar:loadPatch', JSONString, true);
			
			var fileInput = document.getElementById('patchFileUpload');
			var file = fileInput.files.length > 0 ? fileInput.files[0] : null;
			var upload = function(blob, name) {
				var formData = new FormData();
				if(blob) { formData.append("patch", blob, name); }
				$.ajax({
					url: "/loadPatch",
					type: "POST",
					data: formData,
					processData: false,
					contentType: false,
					success: function (res) {
						console.log('patch uploaded');
					}
				});
			};

			// Code in an imported patch is paused (utils/PatchCode.js)
			// before the upload: the server saves an imported patch as it
			// opens it, so pausing it any later would leave the code
			// running at the next launch.
			if(file) {
				var reader = new FileReader();
				reader.onload = function() {
					var paused = PatchCode.pauseText(String(reader.result));
					upload(paused.count ? new Blob([paused.text], {type: 'application/json'}) : file, file.name);
				};
				reader.onerror = function() { upload(file, file.name); };
				reader.readAsText(file);
			}
			else {
				upload(null);
			}

			// Reset the form so you can re-upload the same file
			$('.inputForm').empty();
			$('.inputForm').append('<input type="file" name="images" id="patchFileUpload" style="display:none" />');
			var fileInput = this.$('#patchFileUpload')[0];
			fileInput.addEventListener("change", this.loadPatch.bind(this) );
		},
		savePatch: function() {
			window.app.vent.trigger('ToolBar:savePatch');
		},
		clearPatch: function(e) {
			// Blocked during Monitor, like Import: the canvas shows the
			// board's patch (Phil, 2026-12-29 - it used to stop Monitor
			// and clear).
			if (window.app.monitoring && window.app.monitoring.active) {
				window.app.vent.trigger('Monitor:blockedEdit', e);
				return;
			}
			if(!window.app.serverMode) {
				window.app.vent.trigger('ToolBar:clearPatch');
			}
			else {
				window.app.trigger('RestrictiveOverlay:showMessage', e);
			}
		},
		downloadPatch: function() {
			// Exporting a copy to a file should not have the side effect
			// of also silently overwriting the live server-side patch -
			// those are two different user intents (download a snapshot
			// vs. persist the current state as what reloads next launch).
			// This used to fire ToolBar:savePatch first "just in case" -
			// removed; exportPatch() already reads directly from the
			// live in-memory widget models, it was never depending on
			// the save having happened first.
			window.app.vent.trigger('ToolBar:exportPatch');
		},
		// Both ignore clicks while their own request is still out - see
		// setButtonBusy()'s comment in initialize().
		pushPatchToDevice: function() {
			if(this.$('.pushPatchToDevice').hasClass('busy')) { return; }
			window.app.vent.trigger('ToolBar:pushPatchToDevice');
		},
		pullPatchFromDevice: function() {
			if(this.$('.pullPatchFromDevice').hasClass('busy')) { return; }
			window.app.vent.trigger('ToolBar:pullPatchFromDevice');
		},
        hideWidgets: function() {
			this.widgetsVisible = !this.widgetsVisible;

			if (this.widgetsVisible) {
				//if(window.app.serverMode) {
					//window.app.trigger('RestrictiveOverlay:show');
				//}

				$( ".widgetAuthoring" ).show('fast');
				$( "#patcherRegion svg" ).show('fast');
				$( ".patchCableParent" ).show('fast');
			} else {
				//window.app.trigger('RestrictiveOverlay:hide');

				$( ".widgetAuthoring" ).hide('fast');
				$( "#patcherRegion svg" ).hide('fast');
				$( ".patchCableParent" ).hide('fast');
			}
        },
        fullScreen: function() {
            var el = document.getElementById("patcherRegion")
            if(el.requestFullscreen) {
                el.requestFullscreen();
            } else if(el.mozRequestFullScreen) {
                el.mozRequestFullScreen();
            } else if(el.webkitRequestFullscreen) {
                el.webkitRequestFullscreen();
            } else if(el.msRequestFullscreen) {
                el.msRequestFullscreen();
            }
        },
		/**
		 * Toggle control between the autonomous server and this web-based client
		 *
		 * @return {undefined}
		 */
		// v1: reuses the existing default-device address/port fields
		// (same ones the Device picker at the top of Add Widgets sets)
		// rather than a separate address entry just for this - see
		// MonitorController.js for the rest of the flow. Toggle, not a
		// separate Start/Stop pair, since only one monitor connection
		// can be active at a time anyway (all-or-nothing design).
		toggleMonitor: function() {
			if (window.app.monitoring && window.app.monitoring.active) {
				window.app.vent.trigger('Monitor:stop');
				// No local button update here - indicateMonitorActive
				// (below) is the single place that happens, driven by
				// the monitorStatus event MonitorController fires once
				// the stop has actually taken effect. Keeps this button
				// and the banner's own Stop button from ever disagreeing
				// about the current state, however monitoring was ended.
				return;
			}
			var defaultDevice = window.app.defaultDevice;
			if (!defaultDevice || defaultDevice.deviceType !== 'network' || !defaultDevice.server) {
				window.alert('Set the Device picker to a Network device (server address) first - Monitor watches that address.');
				return;
			}
			window.app.vent.trigger('Monitor:start', {host: defaultDevice.server, port: defaultDevice.port || 3030});
		},
		indicateMonitorActive: function indicateMonitorActive(status) {
			var $button = this.$('.monitorDevice');
			this.clearButtonBusy($button);
			// Follows whether NTK is IN Monitor mode, not whether the
			// monitor connection happens to be up - the two differ
			// whenever a connection fails or drops (the server keeps
			// retrying, see nlMultiClientSync.js's connectMonitor).
			// Keyed on status.connected, a failed connection flipped
			// this back to "Monitor" while everything else was still in
			// Monitor mode, so the button claimed the opposite of the
			// real state and clicking it did the opposite of its label.
			if (window.app.monitoring && window.app.monitoring.active) {
				$button.addClass('monitorActive').text('Stop Monitor');
			} else {
				$button.removeClass('monitorActive').text('Monitor');
			}
			// Otherwise the device status bar wouldn't reflect a
			// Monitor start/stop until the next scheduled poll (up to
			// DEVICE_STATUS_POLL_INTERVAL_MS later) - this is a state
			// change NTK itself just caused, no reason to wait to find
			// out about it the same slow way a background poll would.
			this.pollDeviceStatus();
		},
		// A Network device widget never managed to connect at all - see
		// NetworkModel.js's own comment for why this used to fail
		// completely silently (a bad/unset IP just retried forever with
		// zero indication anything was wrong - a real user got stuck on
		// this 2026-09-22, forgetting to set the IP at all). Reported
		// once per device (server-side throttle, see
		// nlMultiClientSync.js's bindModelToTransport), not on every
		// internal retry.
		indicateHardwareConnectionFailed: function indicateHardwareConnectionFailed(info) {
			// window.alert() is a blocking native dialog - calling it
			// synchronously from inside the socket.io event chain (this
			// handler runs directly off a server-pushed event) risks
			// stalling the renderer's event loop while another socket.io
			// message is still in flight. Deferring to a fresh tick keeps
			// the alert off that call stack as a defensive measure. NOTE
			// 2026-09-22: this was tried as a fix for a real "editing a
			// widget's IP address then reconnecting reverts to the old
			// value" bug, but deferring the alert did NOT resolve it -
			// that bug's real cause (found 2026-09-23: a global
			// parseInt() truncation bug in the rivets<->Backbone adapter,
			// app/scripts/main.js) was unrelated - see
			// ntk_hardware_ip_edit_revert_open_bug memory. Left in place
			// since it's still reasonable defensive practice on its own
			// merits, not because it's confirmed to fix anything.
			// A busy device (serving NTK on another computer) can also
			// just time out, when other connections are already queued
			// on it - see nlMultiClientSync.js's noteNoAnswer.
			var timedOut = /timed out|ETIMEDOUT/i.test(info.error || '');
			setTimeout(function() {
				window.alert(
					"NTK couldn't reach your device at " + info.host + ":" + info.port + ".\n\n" +
					"Double-check the IP address in the Device picker (Settings drawer, or a widget's own \"more\" panel) - " +
					"the device prints its current IP to its serial console (e.g. in Thonny) when it boots.\n\n" +
					(timedOut ? "If the address is right and the device is on, it may be in use by NTK on another computer - a device can only be connected to one NTK at a time.\n\n" : "") +
					"(" + info.error + ")"
				);
			}, 0);
		},
		// A device answers the connection but never talks back - a board
		// serves one client at a time, so NTK on another computer (or
		// another program) has it. Sent once per streak by the server
		// (nlMultiClientSync.js's connectionLost); the widgets keep
		// retrying meanwhile. Deferred for the same reason as above.
		indicateHardwareInUse: function indicateHardwareInUse(info) {
			setTimeout(function() {
				window.alert(
					"Your device at " + info.host + ":" + info.port + " isn't responding - it's probably in use by NTK on another computer, or another program.\n\n" +
					"A device can only be connected to one NTK at a time. Disconnect it there, and NTK will connect here automatically."
				);
			}, 0);
		},
		showOverview: function() {
			window.app.vent.trigger('Canvas:overview');
		},
		toggleStage: function() {
			window.app.vent.trigger('Canvas:toggleStage');
		},
		toggleZoom: function() {
			window.app.vent.trigger('Canvas:toggleZoom');
		},
		toggleAddWidgetsPanel: function toggleAddWidgets() {
			this.$('.menuBar, .addWidgets').toggleClass('open');
		},
		toggleSettingsPanel: function toggleAddWidgets() {
			this.$('.settings').toggleClass('open');
		},
	});

});
