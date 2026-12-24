define([
	'backbone',
	'rivets',
	'views/item/WidgetMulti',
	'text!./template.js',

	'utils/SignalChainFunctions',
	'utils/SignalChainClasses',
	'utils/PropertyInputs',
],
function(Backbone, rivets, WidgetView, Template, SignalChainFunctions, SignalChainClasses, PropertyInputs){
	'use strict';

	// Preferred default when its voice is installed (System Settings ->
	// Accessibility -> Spoken Content -> System Voice -> Manage Voices).
	var PREFERRED_APPLE_VOICE = 'com.apple.voice.premium.en-US.Zoe';
	var QUALITY_ORDER = { premium: 0, enhanced: 1, 'default': 2 };
	var QUALITY_LABEL = { premium: 'Premium', enhanced: 'Enhanced', 'default': 'Default' };
	// How long done stays at 1023 - long enough to see, like Encoder's
	// step outlet.
	var DONE_MS = 200;

	// The three inputs under text are property inputs
	// (plans/property-inputs.md, 2026-12-12): each one's menu in the more
	// panel says what it sets - rate, pitch or volume. They take effect
	// on the next thing spoken (a voice can't change mid-sentence).
	var PROPERTY_INPUTS = [
		{field: 'prop1', prop: 'speechProperty1', shown: 'prop1Shown', label: 'prop1Label'},
		{field: 'prop2', prop: 'speechProperty2', shown: 'prop2Shown', label: 'prop2Label'},
		{field: 'prop3', prop: 'speechProperty3', shown: 'prop3Shown', label: 'prop3Label'},
	];
	var FIELD_MAP = {rate: 'rate', pitch: 'pitch', volume: 'volume'};

	return WidgetView.extend({
		// start / done are header ports (plans/control-flow.md): start
		// speaks when its value rises past the threshold (it was the
		// 'trigger' inlet, same field); done pulses 1023 for DONE_MS
		// when speaking ends, so a chain can go on to the next step.
		ins: [
			{title: 'trigger', to: 'in1', header: true},
			{title: 'text', to: 'in2'},
			{title: 'rate', to: 'prop1'},
			{title: 'pitch', to: 'prop2'},
			{title: 'volume', to: 'prop3'},
		],
		outs: [
			{title: 'next', from: 'done', to: 'out1', header: true},
		],

		widgetEvents: {
			'click .playButton': 'playButtonClick',
			'click .muteToggle': 'muteToggleClick',
			'change .voice': 'voiceChange',
		},
		sources: [],
		typeID: 'SpeechOut',
		className: 'speechout',
		categories: ['AI'],
		description: 'Say text out loud through the computer\'s speakers.',
		template: _.template(Template),

		initialize: function(options) {
			WidgetView.prototype.initialize.call(this, options);

			// Read by onModelChange, which the set below already fires.
			this.lastSpeaking = false;
			this.doneTimer = null;
			this.lastPropIns = {};

			this.model.set({
				title: 'SpeechOut',
				in1: 0,
				in2: 'Hello world, this is a test',
				voice: PREFERRED_APPLE_VOICE,
				rate: 0.5,
				pitch: 1,
				volume: 100,
				prop1: '',
				prop2: '',
				prop3: '',
				speechProperty1: 'rate',
				speechProperty2: 'pitch',
				speechProperty3: 'volume',
				engine: '',        // 'apple' | 'web'
				speaking: false,
				done: 0,
				lang: 'en-US',
				dialect: 'en-US',
				language: 6,
				threshold: 512,
				autoPlay: true,
				// Muted: shows the text but doesn't speak it, and still
				// pulses next so a chain carries on - for testing a patch
				// (e.g. with an LLM) without hearing every reply. Saved
				// with the patch (2026-12-03).
				muted: false,
				autoCancel: false,
				lastIn: -1,
				domReady: false,
			});
		},

		// A patch's saved last input values aren't applied again on load.
		setFromModel: function(model) {
			PropertyInputs.remember(this, PROPERTY_INPUTS, model);
			return WidgetView.prototype.setFromModel.call(this, model);
		},

		onRender: function() {
			WidgetView.prototype.onRender.call(this);
			PropertyInputs.update(this, PROPERTY_INPUTS, FIELD_MAP, {});
			if(app.server) { this.model.set('domReady', true); return; }
			PropertyInputs.enableScrub(this, PROPERTY_INPUTS, FIELD_MAP);

			var self = this;
			this.$('.playButton').css('cursor', 'pointer');
			this.voiceSelect = this.$('.voice').get(0);

			var ntkElectron = window.ntkElectron;
			if(ntkElectron && ntkElectron.ttsAvailable) {
				ntkElectron.ttsAvailable().then(function(ok) {
					if(ok) { self.setupAppleEngine(); }
					else { self.setupWebEngine(); }
				});
			} else {
				this.setupWebEngine();
			}

			this.model.set('domReady', true);
		},

		onRemove: function() {
			clearTimeout(this.doneTimer);
			if(this.unsubscribeTts) { this.unsubscribeTts(); }
			if(window.ntkElectron && window.ntkElectron.ttsQuit) {
				window.ntkElectron.ttsQuit(this.model.get('wid'));
			}
			if(this.engine === 'web' && window.speechSynthesis) { window.speechSynthesis.cancel(); }
		},

		// ---- Apple AVSpeechSynthesizer engine ----

		setupAppleEngine: function() {
			var self = this;
			this.engine = 'apple';
			this.model.set('engine', 'apple');

			this.unsubscribeTts = window.ntkElectron.onTtsResult(function(msg) {
				if(msg.wid !== self.model.get('wid')) { return; }
				if(msg.type === 'started') { self.model.set('speaking', true); }
				else if(msg.type === 'done') { self.model.set('speaking', false); }
				else if(msg.type === 'error') { self.model.set({speaking: false, statusText: msg.message || 'error'}); }
			});

			window.ntkElectron.ttsVoices().then(function(voices) {
				self.appleVoices = voices || [];
				self.populateAppleVoices();
			});
		},

		populateAppleVoices: function() {
			var select = this.voiceSelect;
			if(!select) { return; }
			select.innerHTML = '';

			var voices = (this.appleVoices || []).slice().sort(function(a, b) {
				var q = (QUALITY_ORDER[a.quality] || 9) - (QUALITY_ORDER[b.quality] || 9);
				if(q) { return q; }
				var ae = a.lang.indexOf('en') === 0, be = b.lang.indexOf('en') === 0;
				if(ae !== be) { return ae ? -1 : 1; }
				if(a.lang !== b.lang) { return a.lang < b.lang ? -1 : 1; }
				return a.name < b.name ? -1 : 1;
			});

			var groups = {}, order = [];
			voices.forEach(function(v) {
				if(!groups[v.quality]) { groups[v.quality] = document.createElement('optgroup'); groups[v.quality].label = QUALITY_LABEL[v.quality] || v.quality; order.push(v.quality); }
				var opt = new Option(v.name + '  —  ' + v.lang, v.id);
				groups[v.quality].appendChild(opt);
			});
			['premium', 'enhanced', 'default'].forEach(function(q) { if(groups[q]) { select.appendChild(groups[q]); } });
			order.forEach(function(q) { if(['premium','enhanced','default'].indexOf(q) === -1 && groups[q]) { select.appendChild(groups[q]); } });

			// Pick a default the widget's saved value, else the preferred
			// voice, else best available.
			var want = this.model.get('voice');
			var ids = voices.map(function(v) { return v.id; });
			var pick = ids.indexOf(want) !== -1 ? want
				: ids.indexOf(PREFERRED_APPLE_VOICE) !== -1 ? PREFERRED_APPLE_VOICE
				: (voices[0] && voices[0].id) || '';
			select.value = pick;
			this.model.set('voice', pick);

			if(!voices.some(function(v) { return v.quality === 'premium' || v.quality === 'enhanced'; })) {
				this.model.set('statusText', 'Tip: download Premium voices in System Settings');
			}
		},

		// ---- browser speechSynthesis engine (Windows/Linux fallback) ----

		setupWebEngine: function() {
			var self = this;
			this.engine = 'web';
			this.model.set('engine', 'web');

			if(!('speechSynthesis' in window)) {
				this.model.set('statusText', 'no speech synthesis available');
				return;
			}
			this.msg = new SpeechSynthesisUtterance();
			this.msg.volume = 1;
			this.msg.lang = 'en-US';
			this.msg.onstart = function() { self.model.set('speaking', true); };
			this.msg.onend = function() { self.model.set('speaking', false); };
			this.msg.onerror = function() { self.model.set('speaking', false); };

			this.webVoiceLangs = {};
			this.loadWebVoices();
			window.speechSynthesis.onvoiceschanged = function() { self.loadWebVoices(); };
		},

		loadWebVoices: function() {
			var self = this, select = this.voiceSelect;
			if(!select) { return; }
			var voices = window.speechSynthesis.getVoices();
			if(!voices.length) { return; }
			select.innerHTML = '';
			voices.forEach(function(v) {
				self.webVoiceLangs[v.name] = v.lang;
				select.appendChild(new Option(v.name + '  —  ' + v.lang, v.name));
			});
			// Web mode: model.voice may hold an Apple id from a Mac-made
			// patch - fall back to Samantha / first voice.
			var names = voices.map(function(v) { return v.name; });
			var want = this.model.get('voice');
			var pick = names.indexOf(want) !== -1 ? want
				: names.indexOf('Samantha') !== -1 ? 'Samantha'
				: names[0];
			select.value = pick;
			this.model.set('voice', pick);
		},

		// ---- speak / stop (engine-agnostic entry points) ----

		speak: function() {
			if(app.server) { return; }
			var text = String(this.model.get('in2') || '');
			if(!text.trim()) { return; }
			if(this.model.get('muted') === true) { this.pulseDone(); return; }

			if(this.engine === 'apple') {
				window.ntkElectron.ttsSpeak(this.model.get('wid'), {
					text: text,
					voice: this.model.get('voice'),
					rate: this.rateValue(),
					pitch: this.pitchValue(),
					volume: this.volumeValue(),
				});
				this.model.set('speaking', true);
			} else if(this.engine === 'web' && this.msg) {
				window.speechSynthesis.cancel();
				this.msg.text = text;
				this.msg.rate = Math.max(0.1, this.rateValue() * 2); // web rate 0.1..10, ~1 = normal
				this.msg.pitch = this.pitchValue();   // web pitch 0..2, 1 = normal
				this.msg.volume = this.volumeValue();
				var voices = window.speechSynthesis.getVoices();
				var v = voices.filter(function(x) { return x.name === this.model.get('voice'); }.bind(this))[0];
				if(v) { this.msg.voice = v; this.msg.lang = v.lang; }
				window.speechSynthesis.speak(this.msg);
			}
		},

		// 0-1, 0.5 natural. A rate of 0 is the slowest, not "unset".
		rateValue: function() {
			var r = parseFloat(this.model.get('rate'));
			return isNaN(r) ? 0.5 : Math.max(0, Math.min(1, r));
		},

		// 0.5-2, 1 normal.
		pitchValue: function() {
			var p = parseFloat(this.model.get('pitch'));
			return isNaN(p) ? 1 : Math.max(0.5, Math.min(2, p));
		},

		// 0-1, from the model's 0-100.
		volumeValue: function() {
			var v = parseFloat(this.model.get('volume'));
			return isNaN(v) ? 1 : Math.max(0, Math.min(100, v)) / 100;
		},

		stop: function() {
			if(this.engine === 'apple') {
				if(window.ntkElectron) { window.ntkElectron.ttsStop(this.model.get('wid')); }
			} else if(window.speechSynthesis) {
				window.speechSynthesis.cancel();
			}
			this.model.set('speaking', false);
		},

		// ---- UI + inlets ----

		muteToggleClick: function() {
			var muted = this.model.get('muted') !== true;
			this.model.set('muted', muted);
			if(muted && this.model.get('speaking')) { this.stop(); }
		},

		playButtonClick: function() {
			if(this.model.get('speaking')) { this.stop(); }
			else { this.speak(); }
		},

		voiceChange: function() {
			this.model.set('voice', this.$('.voice').val());
		},

		/**
		 * startWired - something is wired into the start port.
		 *
		 * @return {boolean}
		 */
		startWired: function() {
			return _.some(this.sources, function(source) { return source.map && source.map.destinationField === 'in1'; });
		},

		/**
		 * pulseDone - done goes to 1023 and back to 0 after DONE_MS. A
		 * second end inside that time restarts the pulse.
		 *
		 * @return {void}
		 */
		pulseDone: function() {
			var self = this;
			clearTimeout(this.doneTimer);
			this.model.set('done', 1023);
			this.doneTimer = setTimeout(function() { self.model.set('done', 0); }, DONE_MS);
		},

		onModelChange: function(model) {
			if(this.lastPropIns) { PropertyInputs.update(this, PROPERTY_INPUTS, FIELD_MAP, model.changedAttributes() || {}); }
			if(app.server || !this.model.get('domReady')) { return; }
			var changed = model.changedAttributes();
			if(!changed) { return; }

			// Speaking ended - finished, stopped, or failed - so pulse
			// done. Compared with the last state handled, not just
			// "speaking is listed as changed": Backbone fires this again
			// with the same changes after a nested set (CLAUDE.md).
			var speaking = !!this.model.get('speaking');
			if(speaking !== this.lastSpeaking) {
				var ended = this.lastSpeaking && !speaking;
				this.lastSpeaking = speaking;
				if(ended) { this.pulseDone(); }
			}

			if(changed.in1 !== undefined) {
				var input = parseFloat(this.model.get('in1')),
					threshold = parseFloat(this.model.get('threshold')),
					lastIn = parseFloat(this.model.get('lastIn'));
				if(lastIn < threshold && input >= threshold) {
					this.speak();
				} else if(lastIn >= threshold && input < threshold) {
					if(this.model.get('autoCancel')) { this.stop(); }
				}
				this.model.set('lastIn', input);
			}
			// speak() sets 'speaking' from inside this handler, and Backbone
			// then fires 'change' a second time with in2 still listed as
			// changed - so compare against the text last handled, or every
			// new text is spoken twice.
			// Autoplay only while nothing is wired to start: wired, start
			// says when to speak. Otherwise SpeechIn's text -> text plus
			// its done -> start spoke every phrase twice - once for the
			// new text, again for done a moment later (2026-11-05).
			var text = this.model.get('in2');
			if(changed.in2 !== undefined && text !== this.lastText) {
				this.lastText = text;
				if(this.model.get('autoPlay') && !this.startWired()) { this.speak(); }
			}
		},

	});
});
