define([
	'backbone',
	'rivets',
	'views/item/WidgetMulti',
	'text!./template.js',
	'jqueryknob',
	'utils/MatchColor',
],
function(Backbone, rivets, WidgetView, Template, jqueryknob, MatchColor){
	'use strict';

	// Dynamic time warping distance between two numeric sequences, normalized
	// by path length so the threshold is roughly independent of template size.
	function dtwDistance(a, b) {
		var n = a.length,
			m = b.length,
			i, j;

		var dtw = [];
		for(i = 0; i <= n; i++) {
			dtw.push(new Array(m + 1).fill(Infinity));
		}
		dtw[0][0] = 0;

		for(i = 1; i <= n; i++) {
			for(j = 1; j <= m; j++) {
				var cost = Math.abs(a[i - 1] - b[j - 1]);
				dtw[i][j] = cost + Math.min(dtw[i - 1][j], dtw[i][j - 1], dtw[i - 1][j - 1]);
			}
		}

		return dtw[n][m] / (n + m);
	}

	function rangeOf(values) {
		return Math.max.apply(null, values) - Math.min.apply(null, values);
	}

	// Used both to reject a degenerate (near-flat) recorded template, and at
	// runtime to decide whether the signal is currently "moving" at all - see
	// frameTick's segment state machine.
	var MOVEMENT_RANGE = 40;
	// How many recent samples define "right now" for the moving/still check.
	var STILLNESS_WINDOW_SAMPLES = 4;

	/**
	 * trimStillness - strips leading/trailing "not moving yet"/"already
	 * stopped" samples from a just-recorded template, using the exact same
	 * windowed movement check (MOVEMENT_RANGE over STILLNESS_WINDOW_SAMPLES)
	 * frameTick's own live segment detector uses to decide when a gesture
	 * starts/stops. Without this, a recorded template kept whatever idle
	 * padding happened to fall between the Record/Stop clicks (recording
	 * has no movement/stillness gating at all - it captures every sample
	 * unconditionally), while a LIVE or played-back attempt is always
	 * auto-trimmed to just the moving core by that same detector - a real,
	 * structural asymmetry that permanently capped a template's own self-
	 * match well below 100% if its recording had any meaningful padding
	 * (found via live testing: a gesture with an unusually small movement
	 * range relative to its padding self-matched at only ~81%, and it
	 * didn't meaningfully improve by tuning stillnessMs, since that
	 * governs mid-gesture pause detection, not this). Called once, when a
	 * recording is committed - not a live/incremental operation.
	 *
	 * @param {Array} template raw recorded samples
	 * @return {Array} the same array with non-moving ends stripped
	 */
	function trimStillness(template) {
		if(template.length === 0) {
			return template;
		}

		var start = 0;
		while(start < template.length - 1) {
			var leadingWindow = template.slice(start, start + STILLNESS_WINDOW_SAMPLES);
			if(leadingWindow.length >= 2 && rangeOf(leadingWindow) >= MOVEMENT_RANGE) {
				break;
			}
			start++;
		}

		var end = template.length - 1;
		while(end > start) {
			var trailingWindow = template.slice(Math.max(end - STILLNESS_WINDOW_SAMPLES + 1, 0), end + 1);
			if(trailingWindow.length >= 2 && rangeOf(trailingWindow) >= MOVEMENT_RANGE) {
				break;
			}
			end--;
		}

		return template.slice(start, end + 1);
	}
	// Safety cap so a signal that never settles doesn't capture forever.
	var MAX_SEGMENT_SAMPLES = 400;
	// Up to 4 independently-recorded gestures, each with its own output -
	// like Splitter's 4 outs, but each slot fires on a different trained
	// gesture rather than a different input range.
	var SLOT_COUNT = 4;

	return WidgetView.extend({
		typeID: 'Gesture',
		categories: ['AI'],
		description: 'Teach a sensor to recognize movements: a wave, a tap, a lift.',
		className: 'gesture',
		template: _.template(Template),

		ins: [
			{title: 'in', to: 'in'},
		],
		outs: [
			{title: 'out1', from: 'out1', to: 'out1'},
			{title: 'out2', from: 'out2', to: 'out2'},
			{title: 'out3', from: 'out3', to: 'out3'},
			{title: 'out4', from: 'out4', to: 'out4'},
		],
		sources: [],

		initialize: function(options) {
			WidgetView.prototype.initialize.call(this, options);

			// Internal-only state, not saved with the patch. Indexed 0-3 for
			// slots 1-4. Must exist before the model.set(defaults) below: that
			// triggers 'change' synchronously (WidgetMulti's own initialize,
			// which just ran, already bound onModelChange), which reads these.
			this.lastSampleTime = 0;
			this.trueTimers = [undefined, undefined, undefined, undefined];
			this.falseTimers = [undefined, undefined, undefined, undefined];
			this.previousTemplates = [[], [], [], []];
			this.state = 'idle';
			this.recentSamples = [];
			this.activeSegment = [];
			this.stillSince = null;
			this.playTimer = undefined;
			this.slotPreviewEl = null;
			this.shownMatchSlot = 0;

			var defaults = {
				title: 'Gesture',
				in: 0,
				// Lets hardware be wired up and moved around while setting up a
				// patch without producing spurious matches/output - same idea as
				// AnalogIn's active checkbox.
				active: true,
				recording: false,
				// See togglePlay - scrubs the dial through the recorded
				// template's own values (unscaled, so the original range isn't
				// distorted) and genuinely drives 'in', exercising the real
				// matcher exactly as a live gesture would.
				playing: false,
				// Which slot (1-4) Record/Stop reads and writes, and which slot's
				// live distance/recognitionLevel is shown while tuning.
				recordSlot: 1,
				statusMessage: '',
				distance: 0,
				recognitionLevel: 0,
				// Mirrors templateLength<recordSlot> - rivets bindings are static
				// keypaths, so the "more" panel can't read a dynamically-named
				// field directly; this is kept in sync whenever recordSlot
				// changes or the selected slot is recorded into.
				selectedTemplateLength: 0,
				// Same static-keypath mirroring as selectedTemplateLength above,
				// for slotName<recordSlot> - lets the "more" panel show/edit a
				// name for whichever slot is selected. Ported from PoseRecog's
				// identical pattern.
				selectedSlotName: '',
				// Whichever slot most recently matched (see commitMatched) - the
				// name shown prominently in the main body while actually using a
				// trained widget, not just training it. Ported from PoseRecog.
				currentMatchName: '',
				capturing: false,
				threshold: 70,
				sampleIntervalMs: 50,
				// How long the signal must hold still (not just one sample) before
				// a gesture is considered finished. Too short and a longer gesture
				// with a brief pause/slowdown partway through gets cut off and
				// evaluated early, mid-motion.
				stillnessMs: 400,
				// Mirrors IfThen's waitTimeTrue/waitTimeFalse: how long a detected
				// match must be "pending" before the output actually switches to
				// ifMatch, and how long it then holds there before switching back.
				// Shared across slots (the timing behavior, not the template).
				waitTimeTrue: 0,
				waitTimeFalse: 1000,
				// "more" panel checkbox: each outlet sends its slot's NAME
				// (text) while that slot is matched, and '' while it isn't,
				// instead of the numeric match / no match values - for
				// wiring straight into text-consuming widgets (Text, LLM,
				// SpeechOut). Same option as PoseRecog's; see
				// slotOutputValue().
				outputName: false,
			};

			for(var i = 1; i <= SLOT_COUNT; i++) {
				// Each recorded example gesture - persisted with the patch (a
				// plain model attribute, so it round-trips through save/load like
				// any other field). Live input is captured as discrete segments
				// (movement start to movement stop, see frameTick) and each
				// completed segment is compared against every non-empty slot's
				// template via DTW exactly once; the best-scoring slot above
				// threshold fires its own output independently of the others.
				defaults['template' + i] = [];
				defaults['templateLength' + i] = 0;
				defaults['matched' + i] = false;
				defaults['ifState' + i] = 'falseOn';
				// Per-slot, not shared - each output can be mapped to its own
				// match/no-match value (e.g. different MIDI notes per gesture).
				defaults['ifMatch' + i] = 1023;
				defaults['ifNoMatch' + i] = 0;
				// Ported from PoseRecog: an optional label for what's trained
				// into this slot, shown in the "more" panel and in
				// currentMatchName once this slot matches.
				defaults['slotName' + i] = '';
				// This slot's current outlet dot color (a CSS color string,
				// computed by MatchColor.matchLevelToColor()) - updated once per
				// evaluated segment (see evaluateSegment) for EVERY non-empty
				// slot, not just whichever is selected for recording, so all 4
				// dots react to a single gesture attempt. Unlike PoseRecog's
				// continuous per-frame updates, Gesture only ever evaluates a
				// finished movement segment as one discrete event - there's no
				// meaningful "instantaneous" distance mid-segment or while idle,
				// so a dot holds its last color between evaluations rather than
				// animating continuously.
				defaults['dotColor' + i] = '#ccc';
				// The same raw 0-100 level dotColor<i> is computed from,
				// exposed numerically too - lets you see exactly how close
				// two slots are actually scoring against each other (e.g.
				// both crossing into "green" doesn't mean they're equally
				// close), not just the color band. Updated alongside
				// dotColor<i> in evaluateSegment.
				defaults['level' + i] = 0;
				// out<i> is set below, once ifNoMatch<i> itself is set.
			}

			this.model.set(defaults);

			for(var s = 1; s <= SLOT_COUNT; s++) {
				this.model.set('out' + s, this.model.get('ifNoMatch' + s));
			}

			this.localFrameTick = function() {
				this.frameTick();
			}.bind(this);

			window.app.timingController.registerFrameCallback(this.localFrameTick, this);
		},

		onRender: function() {
			// Must be registered before WidgetView.prototype.onRender below,
			// which is what actually performs rivets' bind pass over the
			// template - it resolves each rv-* attribute's binder function at
			// that point, so defining these afterward (as this used to) meant
			// they were never actually wired up: model changes updated the
			// number displays fine (plain rv-text), but rv-knob's routine was
			// never called, so externally-driven 'in' changes (e.g. playback)
			// never visually moved the dial.
			if(!app.server) {
				rivets.binders.knob = function(el, value) {
					// Text (a CloudIn/CloudOut message) leaves every dial alone: this
					// binder is one global that the last widget rendered redefines.
					if(typeof value === 'string' && value.trim() !== '' && isNaN(value)) { return; }
					el.value = value;
					$(el).val(parseInt(value, 10));
					$(el).trigger('change');
				};
			}
			// rv-style-* (defined in WidgetMulti.js) divides by 100 for CSS
			// properties like opacity - not what a width percentage needs.
			rivets.binders.widthpercent = function(el, value) {
				el.style.width = value + '%';
			};
			// Drives the .pending class (see the .gesture block in the shared
			// Widget.scss) so the blink while a match is waiting on
			// waitTimeTrue is pure CSS, no JS timer needed.
			rivets.formatters.pending = function(state) {
				return state === 'trueWaitStart';
			};
			// Sets a CSS custom property (not a direct background-color style)
			// because the visible dot is drawn on .slotIndicator's ::after
			// pseudo-element (see Widget.scss) - JS can't set an inline style
			// directly on a pseudo-element, but a custom property set on the
			// real element IS visible to its own ::after via CSS's
			// var(--matchColor, ...) fallback syntax. Ported from PoseRecog's
			// identical binder - redefining it here is harmless (rivets.binders
			// is one global registry) and necessary in case this widget renders
			// before PoseRecog ever does in a given session.
			rivets.binders.matchcolor = function(el, value) {
				el.style.setProperty('--matchColor', value || '#ccc');
			};

			WidgetView.prototype.onRender.call(this);

			if(!app.server) {
				this.slotPreviewEl = this.$('.slotPreview').get(0);

				// An in-widget dial to test/record with directly, without needing
				// a separate widget wired into the 'in' inlet - same setup as
				// AnalogOut/Knob's compact dial.
				this.$('.dial').knob({
					'fgColor': '#000000',
					'bgColor': '#ffffff',
					'inputColor': '#000000',
					'angleOffset': -125,
					'angleArc': 250,
					'width': 60,
					'height': 46,
					'font': "'Helvetica Neue', sans-serif",
					'displayInput': false,
					'min': 0,
					'max': 1023,
					'change': function(v) { this.model.set('in', parseInt(v, 10)); }.bind(this)
				});

				// Reflect whichever slot is already selected (e.g. restoring a
				// saved patch) rather than waiting for the user to first touch
				// the slot selector.
				this.onRecordSlotChange();
			}
		},

		onRemove: function() {
			window.app.timingController.removeFrameCallback(this.localFrameTick, this);
			for(var i = 0; i < SLOT_COUNT; i++) {
				clearTimeout(this.trueTimers[i]);
				clearTimeout(this.falseTimers[i]);
			}
			clearTimeout(this.playTimer);
		},

		/**
		 * slotDisplayName - the slot's name, falling back to "Slot N" if
		 * none has been typed in yet (see selectedSlotName/slotName<i>).
		 *
		 * @param {number} slot 1-4
		 * @return {string}
		 */
		slotDisplayName: function(slot) {
			return this.model.get('slotName' + slot) || ('Slot ' + slot);
		},

		/**
		 * slotOutputValue - what out<slot> should carry for a given
		 * matched state: the slot's name / '' when the "output slot name"
		 * checkbox is on, otherwise the configured match / no match
		 * numbers.
		 *
		 * @param {number} slot 1-4
		 * @param {boolean} isMatched
		 * @return {string|number}
		 */
		slotOutputValue: function(slot, isMatched) {
			if(this.model.get('outputName')) {
				return isMatched ? this.slotDisplayName(slot) : '';
			}
			return this.model.get((isMatched ? 'ifMatch' : 'ifNoMatch') + slot);
		},

		// ifMatch<slot>/ifNoMatch<slot> are otherwise only read at the moment
		// a match/no-match transition commits (see commitMatched) - editing
		// one in the "more" panel while a slot is just sitting in that same
		// state wouldn't touch out<slot> until the next actual transition,
		// which reads as "the field doesn't do anything". Push it through
		// immediately if the slot is currently sitting in the state that
		// field applies to.
		onModelChange: function(model) {
			var changed = model.changedAttributes();

			// Same "push it through now" treatment for the things the name
			// output depends on: the checkbox itself, and a slot being
			// renamed while it's matched.
			for(var i = 1; i <= SLOT_COUNT; i++) {
				// out<i> also still carries the no-match value while pending
				// ('trueWaitStart') - the true transition hasn't committed
				// yet, only 'trueOn' means out<i> is currently the match value.
				var isOn = this.model.get('ifState' + i) === 'trueOn';

				if(changed.outputName !== undefined || changed['slotName' + i] !== undefined ||
				   (changed['ifMatch' + i] !== undefined && isOn) ||
				   (changed['ifNoMatch' + i] !== undefined && !isOn)) {
					this.model.set('out' + i, this.slotOutputValue(i, isOn));
				}
			}

			// A loaded patch's saved slot and template reach the model only
			// after the widget has rendered (see CLAUDE.md) - redraw the
			// preview when they arrive, as PoseRecog does.
			var selectedSlot = parseInt(this.model.get('recordSlot'), 10);
			if(changed.recordSlot !== undefined || changed['template' + selectedSlot] !== undefined) {
				this.onRecordSlotChange();
			}
		},

		widgetEvents: {
			'click .recordIcon': 'toggleRecord',
			'click .playIcon': 'togglePlay',
			'change .recordSlot': 'onRecordSlotChange',
			'change .slotNameInput': 'onSlotNameInputChange',
		},

		// The slot whose preview is shown in the "more" panel: whichever
		// slot is currently recognized (see commitMatched), otherwise the
		// one selected in the slot dropdown.
		previewSlot: function() {
			return this.shownMatchSlot || parseInt(this.model.get('recordSlot'), 10);
		},

		onRecordSlotChange: function() {
			var slot = parseInt(this.model.get('recordSlot'), 10);
			this.model.set({
				selectedTemplateLength: this.model.get('templateLength' + slot),
				selectedSlotName: this.model.get('slotName' + slot),
			});
			this.drawSlotPreview();
		},

		// selectedSlotName is a plain mirror (see its comment in initialize())
		// - rivets' rv-value on the "more" panel's text input keeps it in sync
		// with what's typed, this writes that back to the actual per-slot
		// field it's mirroring. Ported from PoseRecog's identical pattern.
		onSlotNameInputChange: function() {
			var slot = parseInt(this.model.get('recordSlot'), 10);
			this.model.set('slotName' + slot, this.model.get('selectedSlotName'));
		},

		resetCapture: function() {
			this.state = 'idle';
			this.recentSamples = [];
			this.activeSegment = [];
			this.stillSince = null;
		},

		/**
		 * drawSlotPreview - draws a small line graph of the currently-
		 * selected slot's recorded template, so it's clear at a glance what
		 * shape/motion is actually trained into that slot without needing to
		 * play it back. Ported from PoseRecog's identical-purpose
		 * drawSlotPreview(), adapted for Gesture's data shape: a template
		 * here is a flat array of scalar samples over time (a 1D sequence),
		 * not a 2D landmark array, so the natural preview is a sparkline/
		 * line graph rather than a skeleton. Called whenever the selected
		 * slot changes or is (re-)recorded (see onRecordSlotChange).
		 *
		 * @return {void}
		 */
		drawSlotPreview: function() {
			if(!this.slotPreviewEl) {
				return;
			}

			var ctx = this.slotPreviewEl.getContext('2d');
			var w = this.slotPreviewEl.width, h = this.slotPreviewEl.height;
			ctx.clearRect(0, 0, w, h);

			var slot = this.previewSlot();
			var template = this.model.get('template' + slot);
			if(!template || template.length === 0) {
				return;
			}

			// The stored template's exact numeric range isn't fixed or known
			// in advance (it's whatever raw values were sampled), so fit it to
			// the canvas dynamically each time rather than assuming a range -
			// same reasoning as PoseRecog's drawSlotPreview.
			var minValue = Math.min.apply(null, template);
			var maxValue = Math.max.apply(null, template);
			var valueRange = (maxValue - minValue) || 1;
			var padding = 6;

			function toCanvas(index, value) {
				var x = padding + (index / ((template.length - 1) || 1)) * (w - padding * 2);
				// Flip Y - canvas coordinates grow downward, but a graph
				// reads naturally with higher values drawn higher up.
				var y = h - padding - ((value - minValue) / valueRange) * (h - padding * 2);
				return {x: x, y: y};
			}

			ctx.strokeStyle = '#4caf50';
			ctx.lineWidth = 1.5;
			ctx.beginPath();
			for(var i = 0; i < template.length; i++) {
				var p = toCanvas(i, template[i]);
				if(i === 0) {
					ctx.moveTo(p.x, p.y);
				}
				else {
					ctx.lineTo(p.x, p.y);
				}
			}
			ctx.stroke();
		},

		toggleRecord: function() {
			if(this.model.get('playing')) {
				return;
			}

			var slot = parseInt(this.model.get('recordSlot'), 10);
			var templateKey = 'template' + slot;
			var lengthKey = 'templateLength' + slot;

			if(this.model.get('recording')) {
				// Trimmed BEFORE the too-little-movement check below, so that
				// check reflects the actual moving core that will be compared
				// against going forward, not the raw capture inflated by
				// whatever idle padding happened to fall between the Record/
				// Stop clicks - see trimStillness's own comment for why this
				// symmetry with live capture matters.
				var template = trimStillness(this.model.get(templateKey));
				var range = template.length ? rangeOf(template) : 0;

				if(template.length < 3 || range < MOVEMENT_RANGE) {
					// Too little movement to be a usable template - restore
					// whatever gesture was previously trained in this slot (if
					// any) rather than leaving it empty, so a cancelled/failed
					// re-recording attempt can't destroy a working template.
					var restore = {recording: false, statusMessage: 'Too little movement - try again'};
					restore[templateKey] = this.previousTemplates[slot - 1];
					restore[lengthKey] = this.previousTemplates[slot - 1].length;
					this.model.set(restore);
				}
				else {
					var committed = {recording: false, statusMessage: ''};
					committed[templateKey] = template;
					committed[lengthKey] = template.length;
					this.model.set(committed);
					this.resetCapture();
				}

				// Refreshes selectedTemplateLength (whichever branch above ran)
				// and redraws the slot preview to match, same as PoseRecog's
				// stopRecording().
				this.onRecordSlotChange();
			}
			else {
				this.previousTemplates[slot - 1] = this.model.get(templateKey);
				var reset = {recording: true, statusMessage: '', selectedTemplateLength: 0};
				reset[templateKey] = [];
				reset[lengthKey] = 0;
				this.model.set(reset);
				this.resetCapture();
			}
		},

		// Steps the dial through the selected slot's recorded values at their
		// original recording pace, unscaled, so it doesn't distort the shape
		// the way mapping onto the knob's 0-1023 range would. Genuinely drives
		// 'in' - frameTick treats it exactly like a live gesture, so this also
		// exercises the real matcher without having to physically repeat the
		// motion. toggleRecord/togglePlay keep the two modes mutually exclusive.
		togglePlay: function() {
			if(this.model.get('recording') || this.model.get('playing')) {
				return;
			}

			var slot = parseInt(this.model.get('recordSlot'), 10);
			var template = this.model.get('template' + slot);
			if(template.length === 0) {
				return;
			}

			var self = this;
			var index = 0;
			var intervalMs = parseInt(this.model.get('sampleIntervalMs'), 10);

			this.model.set('playing', true);

			var step = function() {
				if(index >= template.length) {
					self.model.set('playing', false);
					return;
				}
				self.model.set('in', template[index]);
				index++;
				self.playTimer = setTimeout(step, intervalMs);
			};

			step();
		},

		// A detected match starts the true-side transition for that slot: if
		// waitTimeTrue is 0 the output switches immediately, otherwise it only
		// switches once the match has stayed "pending" for that long (mirrors
		// IfThen's waitTimeTrue). Either way, once true, a separate timer
		// (waitTimeFalse) switches it back - the "stays active for a while"
		// behavior. Each slot's timers are independent, so one slot holding
		// its output doesn't block another slot from firing.
		startTrueTransition: function(slot) {
			var self = this;
			var waitTimeTrue = parseInt(this.model.get('waitTimeTrue'), 10);

			clearTimeout(this.trueTimers[slot - 1]);

			if(waitTimeTrue === 0) {
				this.commitMatched(slot, true);
			}
			else {
				this.model.set('ifState' + slot, 'trueWaitStart');
				this.trueTimers[slot - 1] = setTimeout(function() {
					self.commitMatched(slot, true);
				}, waitTimeTrue);
			}
		},

		commitMatched: function(slot, isMatched) {
			var self = this;
			var outKey = 'out' + slot;

			var displayName = this.slotDisplayName(slot);

			if(isMatched) {
				var trueUpdate = {};
				trueUpdate['matched' + slot] = true;
				trueUpdate['ifState' + slot] = 'trueOn';
				trueUpdate[outKey] = this.slotOutputValue(slot, true);
				// Shown prominently in the main body (see template.js's
				// .currentMatch) - the most useful live readout once you're
				// actually using a trained widget, not just training it.
				// Always overwrites with whichever slot most recently matched;
				// see the else branch for why that's a reasonable
				// simplification even though two slots' matched states could
				// momentarily overlap (independent waitTimeFalse timers).
				trueUpdate.currentMatchName = displayName;
				this.model.set(trueUpdate);
				this.shownMatchSlot = slot;
				this.drawSlotPreview();

				clearTimeout(this.falseTimers[slot - 1]);
				var waitTimeFalse = parseInt(this.model.get('waitTimeFalse'), 10);
				this.falseTimers[slot - 1] = setTimeout(function() {
					self.commitMatched(slot, false);
				}, waitTimeFalse);
			}
			else {
				var falseUpdate = {};
				falseUpdate['matched' + slot] = false;
				falseUpdate['ifState' + slot] = 'falseOn';
				falseUpdate[outKey] = this.slotOutputValue(slot, false);
				// Only clear the displayed name if THIS slot was the one being
				// shown - otherwise this slot's own timeout expiring would wipe
				// a *different*, still-active slot's name out from under it.
				if(this.model.get('currentMatchName') === displayName) {
					falseUpdate.currentMatchName = '';
				}
				this.model.set(falseUpdate);
				if(this.shownMatchSlot === slot) {
					this.shownMatchSlot = 0;
					this.drawSlotPreview();
				}
			}
		},

		// Evaluated exactly once per completed segment (movement start to
		// movement stop), rather than continuously against a sliding window -
		// see the class comment above the state machine in frameTick. Compares
		// against every trained slot and lets only the best-scoring match above
		// threshold fire, so one physical gesture can't trigger two outputs at
		// once even if it's ambiguously close to more than one trained slot.
		evaluateSegment: function(segment) {
			if(segment.length < 3 || rangeOf(segment) < MOVEMENT_RANGE) {
				return;
			}

			var matchThreshold = parseFloat(this.model.get('threshold'));
			var selectedSlot = parseInt(this.model.get('recordSlot'), 10);
			var bestSlot = -1;
			var bestLevel = -1;
			// Batched into one model.set() below rather than per-slot calls,
			// same reasoning as PoseRecog's evaluateFrame(): every non-empty
			// slot's dotColor updates from this one evaluated segment (not
			// just the selected slot), so this would otherwise be up to 4
			// separate 'change' events per gesture attempt.
			var update = {};

			for(var slot = 1; slot <= SLOT_COUNT; slot++) {
				var template = this.model.get('template' + slot);
				if(template.length === 0) {
					continue;
				}

				var distance = dtwDistance(segment, template);
				// Normalized against the template's own range, not the match
				// threshold - so the percentage scale means the same thing (and
				// stays stable) regardless of where you set the threshold. 0%
				// at a full-range-of-error distance or further, 100% at zero.
				var templateScale = rangeOf(template);
				var level = Math.max(0, Math.min(100, 100 * (1 - distance / templateScale)));
				update['dotColor' + slot] = MatchColor.matchLevelToColor(level, matchThreshold);
				update['level' + slot] = level;

				if(slot === selectedSlot) {
					update.distance = distance;
					update.recognitionLevel = level;
				}

				if(level >= matchThreshold && level > bestLevel) {
					bestLevel = level;
					bestSlot = slot;
				}
			}

			this.model.set(update);

			if(bestSlot !== -1) {
				this.startTrueTransition(bestSlot);
			}
		},

		// Runs at frame rate but only actually samples every sampleIntervalMs -
		// gesture input (a knob/sensor being moved by hand) doesn't need 60Hz
		// resolution. While not explicitly recording a template, this tracks
		// whether the signal is currently moving or at rest; a full movement
		// -> rest cycle is treated as one discrete gesture attempt and handed
		// to evaluateSegment exactly once, rather than continuously comparing
		// a sliding window (which let a stale/misaligned window score a
		// coincidental partial match independent of the actual gesture).
		frameTick: function() {
			var now = Date.now();

			if(now - this.lastSampleTime < this.model.get('sampleIntervalMs')) {
				return;
			}
			this.lastSampleTime = now;

			// togglePlay drives 'in' itself - deliberately NOT skipped here, so
			// played-back values are captured/matched exactly like a live
			// gesture. Lets a user verify a recorded gesture actually matches
			// without re-performing it. togglePlay/toggleRecord already keep
			// playing and recording mutually exclusive.
			var value = parseFloat(this.model.get('in'));
			if(isNaN(value)) {
				return;
			}

			if(this.model.get('recording')) {
				var slot = parseInt(this.model.get('recordSlot'), 10);
				var templateKey = 'template' + slot;
				var lengthKey = 'templateLength' + slot;
				var template = this.model.get(templateKey).slice();
				template.push(value);
				var update = {selectedTemplateLength: template.length};
				update[templateKey] = template;
				update[lengthKey] = template.length;
				this.model.set(update);
				return;
			}

			// Explicit recording still works either way (the user asked for
			// it), but skip live capture/matching entirely while inactive -
			// lets hardware be connected and moved around without producing
			// spurious matches.
			if(!this.model.get('active')) {
				return;
			}

			var anyTemplate = false;
			for(var s = 1; s <= SLOT_COUNT; s++) {
				if(this.model.get('template' + s).length > 0) {
					anyTemplate = true;
					break;
				}
			}
			if(!anyTemplate) {
				return;
			}

			this.recentSamples.push(value);
			if(this.recentSamples.length > STILLNESS_WINDOW_SAMPLES) {
				this.recentSamples.shift();
			}
			var moving = this.recentSamples.length >= 2 && rangeOf(this.recentSamples) >= MOVEMENT_RANGE;

			if(this.state === 'idle') {
				if(moving) {
					this.state = 'capturing';
					this.activeSegment = this.recentSamples.slice();
					this.stillSince = null;
					this.model.set('capturing', true);
				}
			}
			else { // 'capturing'
				this.activeSegment.push(value);

				if(moving) {
					this.stillSince = null;
				}
				else {
					if(this.stillSince === null) {
						this.stillSince = now;
					}

					if(now - this.stillSince >= parseInt(this.model.get('stillnessMs'), 10)) {
						this.evaluateSegment(this.activeSegment);
						this.resetCapture();
						this.model.set('capturing', false);
					}
				}

				if(this.state === 'capturing' && this.activeSegment.length > MAX_SEGMENT_SAMPLES) {
					this.resetCapture();
					this.model.set('capturing', false);
				}
			}
		},

	});
});
