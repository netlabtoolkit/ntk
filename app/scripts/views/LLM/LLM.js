define([
	'backbone',
	'rivets',
	'views/item/WidgetMulti',
	'text!./template.js',

	'utils/SignalChainFunctions',
	'utils/SignalChainClasses',
],
function(Backbone, rivets, WidgetView, Template, SignalChainFunctions, SignalChainClasses){
	'use strict';

	// Base instruction per mode. The rest of the system prompt is built
	// from the structured "personality" fields (see assembleSystem).
	// How long after a patch loads an empty prompt from a cable is taken
	// as the cable connecting rather than a real change (see
	// setFromModel). Long enough for every cable to connect.
	var RESTORE_GUARD_MS = 2000;

	var MODE_PREAMBLE = {
		answer: 'Answer the following prompt.',
		rewrite: 'Rewrite the following text as a new version. Output only the rewritten text.',
		summarize: 'Summarize the following text. Output only the summary.',
		argue: 'Argue against the following text, making the strongest case for the opposing view. Output only the argument.',
	};

	// Trait categories (2026-12-01, for the "Things That Care" workshop):
	// each trait slot has a category dropdown that limits its term
	// dropdown to that category. Terms may appear in several categories.
	// A patch saves only the term; its category is found again on load.
	var TRAIT_CATEGORIES = [
		['Care', ['gentle', 'compassionate', 'patient', 'reassuring', 'encouraging', 'warm', 'kind', 'attentive', 'nurturing', 'caretaker']],
		['Community', ['civic-minded', 'communitarian', 'neighborly', 'public-spirited', 'organizer', 'connector', 'unifier', 'fair-minded', 'respectful', 'inclusive', 'welcoming', 'diplomatic']],
		['Environment', ['environmentalist', 'steward', 'caretaker', 'protective', 'concerned', 'observant', 'hopeful', 'patient', 'urgent', 'honest']],
		['Mood', ['cheerful', 'grumpy', 'shy', 'nervous', 'bored', 'enthusiastic', 'calm', 'angry', 'playful']],
		['Character', ['curious', 'wise', 'childlike', 'mischievous', 'mysterious', 'deadpan', 'confident', 'unsure', 'tentative']],
		['Voice', ['humor', 'sarcasm', 'playfulness', 'poetic', 'eloquence', 'metaphorical', 'conversational', 'conciseness', 'verbosity']],
		['Thinking', ['scientific', 'speculation', 'creativity', 'originality', 'clarity', 'accuracy', 'fair-minded', 'confident', 'unsure']],
		['Business', ['professionalism', 'business', 'persuasive', 'sales', 'organizer', 'clarity', 'conciseness', 'confident']],
		['Politics', ['political', 'liberal', 'centrist', 'conservative', 'civic-minded', 'persuasive']],
	];
	var DEFAULT_TRAIT_CATEGORIES = ['Care', 'Community', 'Mood', 'Voice'];
	function traitCategoryTerms(name) {
		var c = _.find(TRAIT_CATEGORIES, function(c) { return c[0] === name; });
		return c ? c[1] : [];
	}
	function categoryOfTrait(term) {
		var c = _.find(TRAIT_CATEGORIES, function(c) { return c[1].indexOf(term) !== -1; });
		return c ? c[0] : null;
	}

	// Personality-trait options for each of the 4 trait dropdowns.
	// 'none' = skip, 'other' = use the adjacent free-text field.
	var TRAITS = ['none', 'humor', 'sarcasm', 'professionalism', 'scientific',
		'speculation', 'metaphorical', 'creativity', 'business', 'conversational',
		'clarity', 'accuracy', 'conciseness', 'verbosity', 'originality',
		'playfulness', 'eloquence', 'political', 'angry', 'kind', 'liberal',
		'centrist', 'conservative', 'persuasive', 'sales', 'confident', 'unsure',
		'tentative'];

	// Single-choice dropdowns (format, audience). '' = no clause,
	// 'other' = the adjacent free-text field. Values are phrased to drop
	// straight into the system-prompt clause.
	var CHOICES = {
		// "The purpose of the text is ___." ('' = omit the clause entirely.)
		format: [
			['', '(none)'],
			// Community and care purposes first (2026-12-02, "Things That Care").
			['a spoken reply, short and with no lists or markdown, as it will be read aloud', 'a spoken reply'],
			['a check-in', 'a check-in'],
			['a thank-you note', 'a thank-you note'],
			['a welcome or invitation', 'a welcome or invitation'],
			['a calm warning', 'a calm warning'],
			['an announcement', 'an announcement'],
			['a status update', 'a status update'],
			['a report', 'a report'],
			['a summary of what people said', 'a summary of what people said'],
			['a proposal', 'a proposal'],
			['an executive summary', 'an executive summary'],
			['a case study', 'a case study'],
			['a memoir', 'a memoir'],
			['an essay', 'an essay'],
			['an email', 'an email'],
			['a presentation', 'a presentation'],
			['a social media post', 'a social media post'],
			['a bulleted list', 'a bulleted list'],
			['other', 'other…'],
		],
		// "Write for this audience: ___." ('' = omit the clause entirely.)
		audience: [
			['', '(none)'],
			['the community', 'the community'],
			['a neighbor', 'a neighbor'],
			['a committee', 'a committee'],
			['a newcomer', 'a newcomer'],
			['a visitor', 'a visitor'],
			['an elder', 'an elder'],
			['a child', 'a child'],
			['a volunteer', 'a volunteer'],
			['someone who speaks another language', 'someone who speaks another language'],
			['an executive', 'an executive'],
			['an engineer', 'an engineer'],
			['a scientist', 'a scientist'],
			['a general reader', 'a general reader'],
			['a friend', 'a friend'],
			['other', 'other…'],
		],
	};

	// Shown before the model list has been fetched, or if the fetch fails.
	var FALLBACK_MODELS = {
		anthropic: ['claude-sonnet-5', 'claude-opus-5', 'claude-haiku-4-5', 'claude-fable-5-1'],
		// GreenPT's own two models (language, reasoning) - shown until the
		// live list arrives, which needs a key (see docs.greenpt.ai/models).
		greenpt: ['green-l', 'green-r'],
		ollama: [],
	};
	var DEFAULT_MODEL = {
		anthropic: 'claude-sonnet-5',
		greenpt: 'green-l',
		ollama: '',
	};
	var DEFAULT_BASE_URL = {
		anthropic: '',
		greenpt: '',
		ollama: 'http://localhost:11434',
	};
	// Which model field remembers the last one picked for each provider,
	// so switching provider and back restores your choice instead of
	// resetting to DEFAULT_MODEL every time (see onProviderChange).
	var LAST_MODEL_FIELD = {
		anthropic: 'lastAnthropicModel',
		greenpt: 'lastGreenptModel',
		ollama: 'lastOllamaModel',
	};
	// Mirrored into localStorage (not just this widget's own model) so a
	// brand-new LLM widget picks up the last model used by ANY LLM widget
	// in this app - the widget's own model is thrown away with it when
	// deleted, but localStorage survives that.
	var LAST_MODEL_STORAGE_KEY = {
		anthropic: 'ntk.llm.lastModel.anthropic',
		greenpt: 'ntk.llm.lastModel.greenpt',
		ollama: 'ntk.llm.lastModel.ollama',
	};
	function writeStoredLastModel(provider, value) {
		try {
			if(LAST_MODEL_STORAGE_KEY[provider]) { localStorage.setItem(LAST_MODEL_STORAGE_KEY[provider], value); }
		} catch(e) { /* non-fatal - localStorage can throw in some contexts */ }
	}
	// Anthropic model IDs are reliably "claude-...", so a remembered value
	// that doesn't look like one is a real red flag, not just an unusual
	// pick - specifically, this catches an Ollama model name that got
	// written into Anthropic's remembered slot (a real bug: an in-flight
	// Ollama fetchModels() response resolving after switching providers
	// used to clobber whichever provider's list/remembered-model was
	// current at the time - see the requestedProvider guard in
	// fetchModels). Ollama has no equivalent fixed naming convention to
	// check, so anything is accepted there.
	function isPlausibleModelID(provider, id) {
		if(!id) { return false; }
		if(provider === 'anthropic') { return (/^claude-/).test(id); }
		// Ollama has no fixed naming convention of its own to check
		// positively, but "claude-..." specifically is never a real
		// Ollama model - reject an Anthropic ID leaking into this slot
		// (the same corruption as the anthropic case above, just in the
		// other direction).
		if(provider === 'ollama') { return !(/^claude-/).test(id); }
		// GreenPT serves a mix of its own and other open-weight models
		// (green-l, gemma4, gpt-oss-120b, ...) - no convention to check
		// positively, but it never serves a Claude model.
		if(provider === 'greenpt') { return !(/^claude-/).test(id); }
		return true;
	}
	function readStoredLastModel(provider) {
		var raw;
		try {
			raw = (LAST_MODEL_STORAGE_KEY[provider] && localStorage.getItem(LAST_MODEL_STORAGE_KEY[provider])) || '';
		} catch(e) {
			return ''; // localStorage can throw (private-mode browsers, etc.) - just skip remembering
		}
		if(raw && !isPlausibleModelID(provider, raw)) {
			writeStoredLastModel(provider, ''); // corrupted - clear rather than keep reapplying it
			return '';
		}
		return raw;
	}

	// done stays at 1023 this long - long enough to see, like SpeechOut's.
	var DONE_MS = 200;

	return WidgetView.extend({
		// start / done are header ports (plans/control-flow.md): start
		// sends the current prompt when its value rises past the
		// threshold, like the send button; done pulses when a reply
		// arrives, just after the text outlet changes. With start wired,
		// auto-send is skipped - start says when to send.
		ins: [
			{title: 'trigger', to: 'inStart', header: true},
			{title: 'prompt', to: 'in'},
		],
		outs: [
			{title: 'next', from: 'done', to: 'out2', header: true},
			{title: 'text', from: 'output', to: 'out1'},
		],

		widgetEvents: {
			'click .sendButton': 'onSendButton',
			'change .providerSelect': 'onProviderChange',
			'change .modelSelect': 'onModelSelectChange',
			'click .setupKey': 'openKeysFile',
			'change .traitSelect': 'traitSelectChange',
			'change .traitCategory': 'traitCategoryChange',
			'change .choiceSelect': 'choiceSelectChange',
			'input .tempSlider': 'onTempSlider',
			'change .tempSlider': 'onTempSlider',
			'click .randomPersonality': 'randomPersonality',
			'click .resetPersonality': 'resetPersonality',
			'click .moreDisclosureToggle': 'toggleDisclosure',
			'click .attachDocument': 'attachDocument',
			'click .removeDocument': 'removeDocument',
			'click .showDocumentInFolder': 'showDocumentInFolder',
			// rivets 0.6.10's value binder only publishes on 'change'
			// (blur) - clicking Send right after typing (without clicking
			// away first) read a stale/empty widget:in, so the first click
			// silently failed "no prompt" and only the second (after the
			// textarea had since blurred) worked. Push every keystroke
			// straight to the model instead, same fix as Text.js.
			'input .database': 'onLiveTextInput',
		},
		sources: [],
		typeID: 'LLM',
		className: 'llm',
		categories: ['AI'],
		description: 'Ask an AI language model, and use its answer in your patch.',
		template: _.template(Template),

		initialize: function(options) {
			WidgetView.prototype.initialize.call(this, options);

			// Instance state referenced by onModelChange must exist before
			// the model.set() below (it fires 'change' synchronously).
			this._sendTimer = null;
			this._sendQueued = false;
			this._sentPrompt = null;
			this._callID = null;
			this._restoring = false;
			this._warmTimer = null;
			this._warmedKey = '';
			this._warmEnabled = false;
			this._elapsedTimer = null;
			this._lastStart = 0;
			this._doneTimer = null;
			// The document source last acted on (see onModelChange): a
			// nested set re-fires 'change' with documentSource still listed
			// as changed, and acting on it again cleared and refilled the
			// typed document forever - an LLM saved with typed text and
			// its document panel open froze NTK on load (2026-12-10).
			this._handledDocumentSource = undefined;
			this.modelList = FALLBACK_MODELS.ollama.slice();

			// Whatever model was last picked for Ollama, in ANY LLM widget
			// (see LAST_MODEL_STORAGE_KEY) - a brand-new widget starts with
			// your last pick instead of always resetting to DEFAULT_MODEL.
			var initialOllamaModel = readStoredLastModel('ollama');

			this.model.set({
				title: 'LLM',
				in: '',            // the prompt (inlet or the text box)
				output: '',        // the outlet - last response, kept
				preview: '',       // truncated last response for the body

				mode: 'answer',
				// Default to local Ollama: no API key needed, so a new
				// widget works out of the box. Switch to Anthropic in the
				// "more" panel once a key is set up.
				provider: 'ollama',
				model: initialOllamaModel || DEFAULT_MODEL.ollama,
				baseURL: DEFAULT_BASE_URL.ollama,

				temperature: 0.7,  // 0 = deterministic; max is provider-dependent (see updateTempRange)
				length: 100,       // words (% of the original for rewrite); '' -> no length clause

				// 4 trait dropdowns + a free-text field each (used when
				// the dropdown is set to 'other').
				trait1: 'none', trait1Custom: '', trait1Category: DEFAULT_TRAIT_CATEGORIES[0],
				trait2: 'none', trait2Custom: '', trait2Category: DEFAULT_TRAIT_CATEGORIES[1],
				trait3: 'none', trait3Custom: '', trait3Category: DEFAULT_TRAIT_CATEGORIES[2],
				trait4: 'none', trait4Custom: '', trait4Category: DEFAULT_TRAIT_CATEGORIES[3],

				format: '',        // one of CHOICES.format, or 'other'
				formatCustom: '',
				audience: '',      // one of CHOICES.audience, or 'other'
				audienceCustom: '',
				markdown: true,    // ask for the response formatted as Markdown
				systemAppend: '',
				maxTokens: 1024,
				// Let a thinking model (gemma4, qwen3, deepseek-r1) reason
				// before it answers. Off: in tests it added 6-47 s per reply
				// without better short answers (2026-11-24). Ollama only.
				think: false,
				// Add "— model, time" after each reply, on the outlet too.
				// Off: the tag reached Text/SpeechOut/IfThen wired to the
				// outlet (Phil, 2026-11-28).
				tagReply: false,
				// Adds the whole prompt that was sent (system + user) after
				// the reply, with word counts - for seeing what the
				// settings actually tell the model (2026-12-03).
				showPrompt: false,

				assembledSystem: '',
				// On by default so a wired source (e.g. SpeechIn) sends as
				// soon as its text arrives, without hunting for the checkbox.
				autoSend: true,
				// Last model picked for each provider - see LAST_MODEL_FIELD.
				// Seeded from localStorage (readStoredLastModel) so this
				// widget starts already knowing what a DIFFERENT, possibly
				// now-deleted LLM widget last used.
				lastOllamaModel: initialOllamaModel,
				lastAnthropicModel: readStoredLastModel('anthropic'),
				lastGreenptModel: readStoredLastModel('greenpt'),
				// Longer than Text's fixed 400ms settle - a wired source like
				// SpeechIn can pause briefly between words while still
				// dictating, and firing an API call mid-utterance is more
				// costly to get wrong than a Text widget's local-only outlet.
				autoSendDelay: 2000,

				// Attached document (PDF/txt/md) - see plans/llm-widget.md's
				// "Document attach" section. Extracted once at attach time
				// (attachDocument()); documentText is the plain text that
				// actually rides in the assembled system prompt, not a file
				// path - the widget survives the source file moving.
				// documentPath is kept only for the "Show in Finder" button -
				// nothing else in the widget depends on the source file
				// still being there.
				// documentSource: 'file' (browse) or 'typed' (documentTyped
				// becomes the document) - 2026-12-02.
				documentSource: 'file',
				documentTyped: '',
				documentIsTyped: false,
				documentName: '',
				documentPath: '',
				documentText: '',
				documentWordCount: 0,
				documentTruncated: false,
				documentError: '',
				// Independent toggles, not a single mode - both can be on at
				// once (e.g. a persona that answers only from its own source
				// document, in that document's own voice).
				documentMatchStyle: false,
				documentGrounded: false,

				inStart: 0,        // the start port
				threshold: 512,    // start sends when it rises past this
				done: 0,           // the done port - 1023 for DONE_MS when a reply arrives

				status: 'idle',    // idle | loading (warming a local model) | calling | stopped | error
				calling: false,
				statusText: '',
				// How long the last send took, from the request going out
				// to the response (or error) coming back - counts up
				// while the call is in flight, then holds the final time
				// until the next send. Display string, see formatElapsed.
				elapsed: '',
				keyText: '',
				// Separate from statusText/llmError (body, genuine errors) -
				// this is an informational note, shown in "more" right below
				// provider/model where the choice that caused it lives.
				tempNote: '',

				// Document attachment, traits/purpose/audience, and the max-
				// tokens/base-URL/raw-prompt group each live behind a
				// disclosure, all closed by default - the widget was
				// getting overwhelming with all of "more" visible at once.
				documentOpen: false,
				personalityOpen: false,
				advancedOpen: false,
			});

			this.model.set('assembledSystem', this.assembleSystem());
		},

		onRender: function() {
			WidgetView.prototype.onRender.call(this);
			if(app.server) { return; }

			var self = this;
			this.$('.sendButton').css('cursor', 'pointer');
			this.modelSelectEl = this.$('.modelSelect').get(0);

			if(!window.ntkElectron || !window.ntkElectron.llmComplete) {
				this.setStatus('error', 'Needs the desktop app');
				return;
			}

			this.resetModelList();
			this.populateModelSelect();
			this.populateTraitSelects();
			this.populateChoiceSelect('format');
			this.populateChoiceSelect('audience');
			this.updateTempRange();
			this.refreshKeyStatus();
			this.fetchModels();
		},

		onRemove: function() {
			clearTimeout(this._doneTimer);
			if(this._sendTimer) { clearTimeout(this._sendTimer); }
			if(this._warmTimer) { clearTimeout(this._warmTimer); }
			this.stopElapsed();
		},

		// ---- warm-up ----
		// Have a local (Ollama) model loaded into memory before the first
		// prompt arrives, so that prompt doesn't also wait out the model
		// load. Runs whenever the provider, model or base URL changes -
		// but not for a widget that has only just been placed: dropping
		// one on the canvas shouldn't start loading a model nobody has
		// chosen or used yet. enableWarm() switches it on once the widget
		// is clearly in use (it came in with a patch, a provider/model
		// was picked, or a prompt was sent). Debounced, because those
		// settle over several changes in a row (a loaded patch's saved
		// values, then the live model list) and each different model
		// warmed is a whole model loaded for nothing.
		enableWarm: function() {
			this._warmEnabled = true;
			this.scheduleWarm();
		},

		scheduleWarm: function() {
			if(!this._warmEnabled) { return; }
			if(app.server || !window.ntkElectron || !window.ntkElectron.llmWarm) { return; }
			var self = this;
			if(this._warmTimer) { clearTimeout(this._warmTimer); }
			this._warmTimer = setTimeout(function() { self._warmTimer = null; self.warmModel(); }, 1500);
		},

		warmModel: function() {
			var provider = this.model.get('provider');
			var model = String(this.model.get('model') || '').trim();
			if(provider !== 'ollama' || !model) {
				// Nothing to load - and don't leave a 'loading' that came
				// in with a saved patch sitting there.
				if(this.model.get('status') === 'loading') { this.setStatus('idle', ''); }
				return;
			}
			var baseURL = this.model.get('baseURL') || undefined;
			var key = provider + '|' + model + '|' + (baseURL || '');
			if(key === this._warmedKey) { return; }
			this._warmedKey = key;

			// 'loading' only ever replaces 'idle' (or 'stopped'), and only 'loading' is
			// put back to 'idle' afterwards - a send (or its error) that
			// happens meanwhile owns the status line, and Ollama simply
			// queues that request behind the load.
			var self = this;
			var status = this.model.get('status');
			if(status === 'idle' || status === 'stopped') { this.setStatus('loading', ''); }
			window.ntkElectron.llmWarm({provider: provider, model: model, baseURL: baseURL}).then(function(res) {
				// Failed (Ollama not running, model not pulled) - say
				// nothing here, send() reports it properly; just allow a
				// retry the next time something changes.
				if((!res || res.error) && self._warmedKey === key) { self._warmedKey = ''; }
				if(self.model.get('status') === 'loading') { self.setStatus('idle', ''); }
			});
		},

		// Loading a saved patch (and the save round-trip, which reloads
		// it) applies the stored attributes via the base setFromModel.
		// The trait / purpose / audience dropdowns and the temp slider are
		// populated by JS, not rivets, so they don't pick up the restored
		// values on their own - re-sync them here.
		setFromModel: function(model) {
			// The saved prompt arriving here is not a new prompt - without
			// this, opening a patch (or reloading the window) re-asked
			// whatever question was saved in it (see onModelChange).
			this._restoring = true;
			try {
				WidgetView.prototype.setFromModel.call(this, model);
			} finally {
				this._restoring = false;
			}
			// The cables are connected after this, and each one sends its
			// source's current value - an empty one from a SpeechIn that
			// hasn't heard anything yet. That wiped the saved prompt while
			// the saved reply stayed (Phil, 2026-11-30). Keep the restored
			// prompt against an empty value arriving just after the load;
			// see onModelChange.
			this._restoredPrompt = String(this.model.get('in') || '');
			this._restoredAt = Date.now();
			// initialize()'s own defaults count as a prompt change too
			// (unset -> ''), which leaves an auto-send timer running from
			// the moment the widget is created. Harmless for a widget just
			// placed (it fires on an empty prompt), but here it would fire
			// on the prompt restored above.
			if(this._sendTimer) { clearTimeout(this._sendTimer); this._sendTimer = null; }
			// Status and timer are saved with the patch like everything
			// else, but they describe a call that isn't running any more:
			// a patch saved (or a window reloaded) mid-call came back
			// stuck on 'calling' with send() queueing forever, and the
			// last send's time sat next to the warm-up's 'loading' as if
			// that were a send.
			var status = this.model.get('status');
			if(status === 'calling' || status === 'loading' || status === 'stopped') { this.setStatus('idle', ''); }
			this.setElapsed('');
			if(!app.server) {
				this.syncPersonalityUI();
				this.populateModelSelect();
				this.refreshKeyStatus();
				this.enableWarm();
			}
			return this;
		},

		// ---- temperature slider ----
		// Anthropic caps temperature at 1.0 (and current-gen models reject
		// it entirely - the proxy strips it and the widget notes that);
		// Ollama / OpenAI-style go to 2.0.
		updateTempRange: function() {
			var slider = this.$('.tempSlider').get(0);
			if(!slider) { return; }
			var max = this.model.get('provider') === 'anthropic' ? 1 : 2;
			slider.max = max;
			var t = parseFloat(this.model.get('temperature'));
			if(isNaN(t)) { t = 0.7; }
			if(t > max) { t = max; this.model.set('temperature', t); }
			slider.value = t;
		},

		onTempSlider: function(e) {
			this.model.set('temperature', parseFloat(e.currentTarget.value));
		},

		// ---- structured system-prompt assembly ----

		lengthClause: function(mode, n) {
			if(!n || isNaN(n)) { return ''; }
			if(mode === 'rewrite') {
				return 'Make the result about ' + n + '% the length of the original.';
			}
			return 'Keep the response to about ' + n + ' words.';
		},

		effectiveTraits: function() {
			var m = this.model, out = [];
			for(var i = 1; i <= 4; i++) {
				var v = m.get('trait' + i);
				if(v === 'other') { v = String(m.get('trait' + i + 'Custom') || '').trim(); }
				if(v && v !== 'none' && out.indexOf(v) === -1) { out.push(v); }
			}
			return out;
		},

		effectiveChoice: function(field) {
			var v = this.model.get(field);
			if(v === 'other') { return String(this.model.get(field + 'Custom') || '').trim(); }
			return v || '';
		},

		assembleSystem: function() {
			var m = this.model;
			var mode = m.get('mode') || 'answer';
			var traits = this.effectiveTraits();
			var format = this.effectiveChoice('format');
			var audience = this.effectiveChoice('audience');
			var docText = m.get('documentText');
			// Summarize normally means "summarize the following text" (the
			// `user` message). With a document attached, the document is
			// the far richer thing to summarize - point the preamble at it
			// instead, while still letting a typed prompt add guidance
			// (e.g. "focus on the numbers") rather than being a second,
			// competing thing to summarize.
			var modePreamble = MODE_PREAMBLE[mode] || MODE_PREAMBLE.answer;
			if(mode === 'summarize' && docText) {
				modePreamble = 'Summarize the reference document above. If the message below adds '
					+ 'any guidance (e.g. what to focus on), follow that too. Output only the summary.';
			}
			var parts = [
				// Reference material first, instructions last, right before
				// the user's own question in the `user` message - long
				// context early, instructions close to the query, per
				// Anthropic's own long-context prompting guidance.
				docText && ('--- REFERENCE DOCUMENT (' + (m.get('documentName') || 'attached') + ') ---\n'
					+ docText + '\n--- END REFERENCE DOCUMENT ---'),
				modePreamble,
				// Two independent document-use clauses - only meaningful with
				// a document attached, toggled separately (voice/personality
				// merged into one - style vs. content-grounding is the axis
				// that actually matters, not prose-mechanics vs. character).
				docText && m.get('documentMatchStyle')
					&& 'Write in the same voice, tone, and personality as the reference document above - its prose style, attitude, and point of view.',
				docText && m.get('documentGrounded')
					&& "Answer using only the information in the reference document above. If the answer isn't there, say the document doesn't cover it rather than guessing or using outside knowledge.",
				traits.length && ('Write with these qualities and roles: ' + traits.join(', ') + '.'),
				format && ('The purpose of the text is ' + format + '.'),
				audience && ('Write for this audience: ' + audience + '.'),
				this.lengthClause(mode, parseInt(m.get('length'), 10)),
				m.get('markdown') && 'Format the response using Markdown. Output only the Markdown, with no surrounding code fence.',
				m.get('systemAppend'),
			];
			return _.filter(parts, function(p) { return !!p; }).join('\n');
		},

		// ---- model / provider / key UI ----

		onProviderChange: function() {
			var provider = this.$('.providerSelect').val();
			var remembered = this.model.get(LAST_MODEL_FIELD[provider]);
			if(remembered && !isPlausibleModelID(provider, remembered)) {
				// Corrupted (see isPlausibleModelID) - clear it on both the
				// model and localStorage rather than keep reapplying it.
				remembered = '';
				this.model.set(LAST_MODEL_FIELD[provider], '');
				writeStoredLastModel(provider, '');
			}
			this.model.set({
				provider: provider,
				// Restore whatever model you last picked for this provider,
				// rather than always resetting to DEFAULT_MODEL.
				model: remembered || DEFAULT_MODEL[provider] || '',
				baseURL: DEFAULT_BASE_URL[provider] || '',
			});
			this.resetModelList();
			this.populateModelSelect();
			this.updateTempRange();
			this.refreshKeyStatus();
			this.fetchModels();
			this.enableWarm();
		},

		// Seed the model dropdown with the current provider's built-in
		// list. fetchModels() replaces it with the live list once that
		// call returns; until then this keeps the dropdown from showing a
		// stale other-provider list (e.g. Anthropic models under Ollama
		// right after a patch load).
		resetModelList: function() {
			this.modelList = (FALLBACK_MODELS[this.model.get('provider')] || []).slice();
		},

		fetchModels: function() {
			if(app.server || !window.ntkElectron || !window.ntkElectron.llmModels) { return; }
			var self = this;
			// Snapshot which provider this request is FOR - switching
			// provider again before this resolves must not let a stale
			// response overwrite the list for whatever provider is
			// showing now (this was a real bug: an in-flight Ollama
			// fetch resolving after switching to Anthropic replaced
			// Anthropic's model list with Ollama's model names).
			var requestedProvider = this.model.get('provider');
			window.ntkElectron.llmModels({
				provider: requestedProvider,
				baseURL: this.model.get('baseURL') || undefined,
			}).then(function(res) {
				if(self.model.get('provider') !== requestedProvider) { return; }
				if(res && res.models && res.models.length) {
					self.modelList = res.models;
					// The provider's own list is the authority on what it
					// can run - see populateModelSelect.
					self.populateModelSelect(true);
				}
			});
		},

		// `fromProvider` is true when this.modelList has just come back
		// from the provider itself (fetchModels), false/absent when it is
		// only the built-in fallback list.
		populateModelSelect: function(fromProvider) {
			var select = this.modelSelectEl;
			if(!select) { return; }
			var provider = this.model.get('provider');
			var current = this.model.get('model');
			var list = this.modelList.slice();
			// Ollama's list is whatever you've pulled, in no particular
			// order - alphabetize it. Anthropic's FALLBACK_MODELS order is
			// a deliberate preference ordering (current flagship first),
			// left as-is.
			if(provider === 'ollama') { list.sort(); }
			// Against the built-in fallback list, a model that isn't in it
			// stays selectable - the fallback is only a guess, and the
			// model may well be real (a saved patch's, or one typed in).
			// Against the provider's own list it does not: a model the
			// provider doesn't have can't be run, and keeping it left the
			// PREVIOUS provider's model sitting at the top of the dropdown
			// after switching (e.g. an Ollama model under GreenPT). The
			// selection then falls to this provider's default if it is
			// listed, else the first model.
			if(current && list.indexOf(current) === -1) {
				if(fromProvider) {
					current = list.indexOf(DEFAULT_MODEL[provider]) !== -1 ? DEFAULT_MODEL[provider] : list[0];
				} else {
					list.unshift(current);
				}
			}

			select.innerHTML = '';
			list.forEach(function(id) { select.appendChild(new Option(id, id)); });
			if(list.length) {
				select.value = list.indexOf(current) !== -1 ? current : list[0];
				this.model.set('model', select.value);
				this.rememberModel(provider, select.value);
			}
		},

		onModelSelectChange: function() {
			var value = this.$('.modelSelect').val();
			this.model.set('model', value);
			this.rememberModel(this.model.get('provider'), value);
			this.enableWarm();
		},

		// Records the picked model both on this widget's own model (so
		// switching provider and back within THIS widget restores it) and
		// in localStorage (so a different, possibly brand-new LLM widget
		// also starts from it - the whole reason this isn't just a model
		// field, which gets thrown away with the widget on delete).
		rememberModel: function(provider, value) {
			if(!LAST_MODEL_FIELD[provider]) { return; }
			// Defense in depth alongside the fetchModels requestedProvider
			// guard above - never let an implausible value (e.g. an Ollama
			// model name) get written into another provider's slot.
			if(!isPlausibleModelID(provider, value)) { return; }
			this.model.set(LAST_MODEL_FIELD[provider], value);
			writeStoredLastModel(provider, value);
		},

		// ---- personality trait dropdowns ----

		populateTraitSelects: function() {
			var self = this;
			this.$('.traitSelect').each(function() {
				var slot = $(this).data('slot');
				var current = self.model.get('trait' + slot) || 'none';
				var category = self.model.get('trait' + slot + 'Category') || DEFAULT_TRAIT_CATEGORIES[slot - 1];
				var terms = traitCategoryTerms(category);
				// A term from a saved patch shows its own category.
				if(current !== 'none' && current !== 'other' && terms.indexOf(current) === -1) {
					var found = categoryOfTrait(current);
					if(found) { category = found; terms = traitCategoryTerms(found); }
				}
				if(self.model.get('trait' + slot + 'Category') !== category) {
					self.model.set('trait' + slot + 'Category', category, {silent: true});
				}
				var cat = self.$('.traitCategory[data-slot="' + slot + '"]').get(0);
				if(cat) {
					cat.innerHTML = '';
					TRAIT_CATEGORIES.forEach(function(c) { cat.appendChild(new Option(c[0], c[0])); });
					cat.value = category;
				}
				this.innerHTML = '';
				this.appendChild(new Option('(none)', 'none'));
				terms.forEach(function(t) { this.appendChild(new Option(t, t)); }, this);
				// A term no category has any more (an old patch) still shows.
				if(current !== 'none' && current !== 'other' && terms.indexOf(current) === -1) {
					this.appendChild(new Option(current, current));
				}
				this.appendChild(new Option('other…', 'other'));
				this.value = current;
			});
			this.updateTraitCustomVisibility();
		},

		traitCategoryChange: function(e) {
			var slot = $(e.currentTarget).data('slot');
			var category = $(e.currentTarget).val();
			var set = {};
			set['trait' + slot + 'Category'] = category;
			// A term not in the new category would be hidden but still in
			// the prompt, so the slot starts at (none).
			var current = this.model.get('trait' + slot);
			if(current !== 'other' && traitCategoryTerms(category).indexOf(current) === -1) {
				set['trait' + slot] = 'none';
			}
			this.model.set(set);
			this.populateTraitSelects();
		},

		updateTraitCustomVisibility: function() {
			var self = this;
			this.$('.traitCustom').each(function() {
				var slot = $(this).data('slot');
				$(this).toggle(self.model.get('trait' + slot) === 'other');
			});
		},

		traitSelectChange: function(e) {
			var slot = $(e.currentTarget).data('slot');
			this.model.set('trait' + slot, $(e.currentTarget).val());
			this.updateTraitCustomVisibility();
		},

		// ---- single-choice dropdowns (format, audience) ----

		populateChoiceSelect: function(field) {
			var select = this.$('.' + field + 'Select').get(0);
			if(!select || !CHOICES[field]) { return; }
			var current = this.model.get(field) || '';
			// Drop a value that isn't one of this list's options (e.g. left
			// over in a saved patch, or from an earlier build) so it can't
			// keep leaking into the assembled prompt while the dropdown
			// shows "(default)".
			var known = _.some(CHOICES[field], function(opt) { return opt[0] === current; });
			if(!known) { current = ''; this.model.set(field, ''); }
			select.innerHTML = '';
			CHOICES[field].forEach(function(opt) {
				select.appendChild(new Option(opt[1], opt[0]));
			});
			select.value = current;
			this.$('.' + field + 'Custom').toggle(current === 'other');
		},

		choiceSelectChange: function(e) {
			var field = $(e.currentTarget).data('field');
			var v = $(e.currentTarget).val();
			this.model.set(field, v);
			this.$('.' + field + 'Custom').toggle(v === 'other');
		},

		// ---- random / reset personality ----

		// Redraw the JS-populated selects and the plain-DOM slider after a
		// bulk model.set (rivets keeps mode/length/systemAppend in sync on
		// its own).
		syncPersonalityUI: function() {
			this.populateTraitSelects();
			this.populateChoiceSelect('format');
			this.populateChoiceSelect('audience');
			this.updateTempRange();
		},

		// Randomise only the traits and temperature - purpose and audience
		// are left alone (they're task-specific, not a "personality").
		randomPersonality: function() {
			// A random term from each slot's own category, so random stays
			// within the categories chosen (Care, Community... by default).
			var count = 2 + Math.floor(Math.random() * 3); // 2..4 traits
			var set = {}, used = [];
			for(var i = 1; i <= 4; i++) {
				var terms = _.difference(traitCategoryTerms(this.model.get('trait' + i + 'Category')), used);
				var pick = i <= count && terms.length ? terms[Math.floor(Math.random() * terms.length)] : 'none';
				if(pick !== 'none') { used.push(pick); }
				set['trait' + i] = pick;
				set['trait' + i + 'Custom'] = '';
			}
			var max = this.model.get('provider') === 'anthropic' ? 1 : 2;
			set.temperature = Math.round((0.2 + Math.random() * (max - 0.2)) * 10) / 10;
			this.model.set(set);
			this.syncPersonalityUI();
		},

		resetPersonality: function() {
			var set = {
				format: '', formatCustom: '',
				audience: '', audienceCustom: '',
				length: 100, temperature: 0.7, systemAppend: '',
			};
			for(var i = 1; i <= 4; i++) {
				set['trait' + i] = 'none';
				set['trait' + i + 'Custom'] = '';
				set['trait' + i + 'Category'] = DEFAULT_TRAIT_CATEGORIES[i - 1];
			}
			this.model.set(set);
			this.syncPersonalityUI();
		},

		// Shared by every "more"-panel disclosure header (personality,
		// advanced) - which boolean field it flips comes from the
		// clicked element's data-field, same idiom as onLiveTextInput.
		toggleDisclosure: function(e) {
			var field = e.currentTarget.dataset.field;
			if(field) { this.model.set(field, !this.model.get(field)); }
		},

		refreshKeyStatus: function() {
			if(app.server || !window.ntkElectron || !window.ntkElectron.llmKeyStatus) { return; }
			var self = this;
			window.ntkElectron.llmKeyStatus(this.model.get('provider')).then(function(s) {
				if(!s) { return; }
				if(self.model.get('provider') === 'ollama') {
					self.model.set('keyText', 'local — no key needed');
				} else if(s.hasKey) {
					self.model.set('keyText', 'key found (' + s.source + ')');
				} else {
					self.model.set('keyText', 'no key — click "set up key"');
				}
			});
		},

		openKeysFile: function() {
			if(window.ntkElectron && window.ntkElectron.llmOpenKeysFile) {
				window.ntkElectron.llmOpenKeysFile().then(this.refreshKeyStatus.bind(this));
			}
		},

		// ---- attached document (PDF / txt / md) ----

		attachDocument: function() {
			if(app.server || !window.ntkElectron || !window.ntkElectron.llmPickDocument) { return; }
			var self = this;
			window.ntkElectron.llmPickDocument().then(function(res) {
				if(!res) { return; } // dialog canceled
				if(res.error) {
					self.model.set({
						documentName: res.name || '',
						documentPath: '',
						documentText: '',
						documentWordCount: 0,
						documentTruncated: false,
						documentError: res.error,
					});
					return;
				}
				self.model.set({
					documentName: res.name,
					documentPath: res.path || '',
					documentText: res.text,
					documentWordCount: res.wordCount,
					documentTruncated: !!res.truncated,
					documentError: '',
				});
			});
		},

		showDocumentInFolder: function() {
			if(app.server || !window.ntkElectron || !window.ntkElectron.llmShowDocumentInFolder) { return; }
			var path = this.model.get('documentPath');
			if(!path) { return; }
			var self = this;
			window.ntkElectron.llmShowDocumentInFolder(path).then(function(res) {
				if(res && res.error) { self.model.set('documentError', res.error); }
			});
		},

		removeDocument: function() {
			this.model.set({
				documentName: '',
				documentPath: '',
				documentText: '',
				documentWordCount: 0,
				documentTruncated: false,
				documentError: '',
				documentMatchStyle: false,
				documentGrounded: false,
			});
		},

		applyTypedDocument: function() {
			var text = String(this.model.get('documentTyped') || '');
			var words = text.trim() ? text.trim().split(/\s+/).length : 0;
			this.model.set({documentText: text, documentName: words ? 'typed text' : '',
				documentWordCount: words, documentPath: '', documentTruncated: false});
		},

		onLiveTextInput: function(e) {
			var field = e.currentTarget.dataset.field;
			// Typing a prompt doesn't auto-send (it sent mid-sentence after
			// a 2 s pause, 2026-12-02): only prompts arriving on the inlet
			// do. A typed prompt goes with the send button.
			this._typing = true;
			if(field) { this.model.set(field, e.currentTarget.value); }
			this._typing = false;
		},

		// ---- send ----

		parsedTemp: function() {
			var t = parseFloat(this.model.get('temperature'));
			return isNaN(t) ? undefined : t;
		},

		// The send button is a stop button for as long as a call is in
		// flight (its label swaps in the template, off widget:calling).
		onSendButton: function(e) {
			if(this.model.get('status') === 'calling') { this.stop(); } else { this.send(e); }
		},

		// Abandon the call in flight. The widget is free again at once -
		// the reply, should it still arrive, is ignored (see the _callID
		// check in send) - and the request itself is aborted too, so a
		// local model stops generating instead of finishing unheard.
		stop: function() {
			if(this.model.get('status') !== 'calling') { return; }
			var callID = this._callID;
			this._callID = null;
			// Stop means stop: nothing queued or still settling goes out
			// in its place.
			this._sendQueued = false;
			if(this._sendTimer) { clearTimeout(this._sendTimer); this._sendTimer = null; }
			this.stopElapsed();
			this.setStatus('stopped', '');
			if(callID && window.ntkElectron && window.ntkElectron.llmCancel) {
				window.ntkElectron.llmCancel(callID);
			}
		},

		// `auto` is true only for the auto-send timer (see onModelChange);
		// a click on the send button passes its event object instead.
		send: function(auto) {
			if(app.server) { return; }
			if(this.model.get('status') === 'calling') {
				// A prompt that arrives mid-call (e.g. the next SpeechIn
				// utterance) used to be dropped silently - remember it and
				// send once the call in flight comes back. Only a prompt
				// that differs from the one in flight, though: queueing
				// the same one asked the question a second time the moment
				// the answer arrived (type a prompt, click send before the
				// auto-send settle runs out, and the settle timer then
				// fired mid-call).
				if(this.promptText() !== this._sentPrompt) { this._sendQueued = true; }
				return;
			}
			this._sendQueued = false;
			// This send covers whatever auto-send was still waiting to fire.
			if(this._sendTimer) { clearTimeout(this._sendTimer); this._sendTimer = null; }
			if(!window.ntkElectron || !window.ntkElectron.llmComplete) {
				this.setStatus('error', 'Needs the desktop app');
				return;
			}
			var user = this.promptText();
			if(!user) {
				// Summarizing an attached document needs no separate typed
				// prompt - the document itself is the thing to summarize
				// (see assembleSystem's mode-preamble override). Every
				// other mode still needs real text/a wired prompt.
				var docText = String(this.model.get('documentText') || '').trim();
				if(this.model.get('mode') === 'summarize' && docText) {
					user = 'Summarize the attached document.';
				} else {
					// An empty prompt is only an error when someone actually
					// asked to send it. Auto-send also fires when the prompt
					// is merely empty - a freshly placed widget (its prompt
					// going from unset to ''), or the text being cleared -
					// and "error: no prompt" there read as something broken.
					if(auto !== true) { this.setStatus('error', 'no prompt'); }
					return;
				}
			}
			var model = String(this.model.get('model') || '').trim();
			if(!model) { this.setStatus('error', 'pick a model'); return; }

			// Always send a freshly assembled prompt rather than trusting
			// the cached display copy.
			var system = this.assembleSystem();
			this.model.set('assembledSystem', system);

			var self = this;
			this._warmEnabled = true;
			this._sentPrompt = this.promptText();
			var callID = this._callID = this.cid + '-' + Date.now();
			this.setStatus('calling', '');
			this.model.set('tempNote', ''); // clear any stale note from a previous model/call
			this.startElapsed();
			window.ntkElectron.llmComplete({
				requestID: callID,
				provider: this.model.get('provider'),
				model: model,
				baseURL: this.model.get('baseURL') || undefined,
				system: system || undefined,
				user: user,
				temperature: this.parsedTemp(),
				maxTokens: parseInt(this.model.get('maxTokens'), 10) || 1024,
				// Ollama's think setting. llmProxy drops it for a model
				// that can't think, and gives thinking its own token
				// budget on top of max tokens.
				think: this.model.get('think') === true,
			}).then(function(res) {
				// Stopped (see stop) - this call no longer owns the widget,
				// and a later send may already be running.
				if(callID !== self._callID) { return; }
				self._callID = null;
				self.stopElapsed();
				if(!res || res.error) {
					self.setStatus('error', (res && res.error) || 'failed');
				} else {
					var text = res.text || '';
					// The model and how long it took, after the reply. Part
					// of the outlet's text, so it's a setting: a patch that
					// compares the reply to a word needs it off.
					if(self.model.get('tagReply') !== false && text) {
						text += '\n\n— ' + model + ', ' + self.formatElapsed(performance.now() - self._elapsedStart);
					}
					if(self.model.get('showPrompt') === true && text) {
						var words = function(s) { s = String(s || '').trim(); return s ? s.split(/\s+/).length : 0; };
						// A long document shows only its first 150 words here;
						// the whole of it was sent (and is in the counts).
						var shown = system || '(none)';
						var docFull = String(self.model.get('documentText') || '');
						var docWords = docFull.trim() ? docFull.trim().split(/\s+/) : [];
						if(docWords.length > 150 && shown.indexOf(docFull) !== -1) {
							var cut = docWords.slice(0, 150).join(' ')
								+ ' … [' + (docWords.length - 150) + ' more words of the document were sent, not shown here]';
							// A function, so a "$" in the document isn't read as a pattern.
							shown = shown.replace(docFull, function() { return cut; });
						}
						text += '\n\n--- prompt sent: user ' + words(user) + ' words, system ' + words(system) + ' words ---'
							+ '\n\nUSER:\n' + user
							+ '\n\nSYSTEM:\n' + shown;
					}
					self.model.set({
						output: text,
						preview: text.length > 140 ? text.slice(0, 140) + '…' : text,
						tempNote: res.tempDropped ? 'this model ignores temperature' : '',
					});
					self.setStatus('idle', '');
					// After the text, so whatever done starts sees it.
					self.pulseDone();
				}
				// The queued prompt may have been edited back to the one
				// just answered in the meantime - nothing new to send then.
				var resend = self._sendQueued && self.promptText() !== self._sentPrompt;
				self._sendQueued = false;
				if(resend) { self.send(true); }
			});
		},

		promptText: function() {
			return String(this.model.get('in') || '').trim();
		},

		/**
		 * startWired - something is wired into the start port.
		 *
		 * @return {boolean}
		 */
		startWired: function() {
			return _.some(this.sources, function(source) { return source.map && source.map.destinationField === 'inStart'; });
		},

		/**
		 * pulseDone - done goes to 1023 and back to 0 after DONE_MS.
		 *
		 * @return {void}
		 */
		pulseDone: function() {
			var self = this;
			clearTimeout(this._doneTimer);
			this.model.set('done', 1023);
			this._doneTimer = setTimeout(function() { self.model.set('done', 0); }, DONE_MS);
		},

		setStatus: function(status, text) {
			this.model.set({status: status, calling: status === 'calling', statusText: text || ''});
		},

		// ---- response timer ----
		// Times a send from the request going out to the response coming
		// back (an error counts too - how long a failure took is worth
		// seeing). The auto-send settle delay and time spent queued behind
		// another call are not included; a local model still loading is,
		// since the request waits on it.
		startElapsed: function() {
			var self = this;
			this.stopElapsed();
			this._elapsedStart = performance.now();
			this.setElapsed(this.formatElapsed(0));
			this._elapsedTimer = setInterval(function() { self.showElapsed(); }, 100);
		},

		// Stops the count and leaves the final time showing.
		stopElapsed: function() {
			if(!this._elapsedTimer) { return; }
			clearInterval(this._elapsedTimer);
			this._elapsedTimer = null;
			this.showElapsed();
		},

		showElapsed: function() {
			this.setElapsed(this.formatElapsed(performance.now() - this._elapsedStart));
		},

		// updateNoTrigger keeps the count local (see Patcher.js's
		// bindModelToServer) - otherwise every tick is a model update
		// sent to the server, ten a second for as long as a call runs.
		setElapsed: function(text) {
			this.model.set('elapsed', text, {updateNoTrigger: true});
		},

		formatElapsed: function(ms) {
			var tenths = Math.floor(ms / 100);
			if(tenths < 600) { return (tenths / 10).toFixed(1) + 's'; }
			var whole = Math.floor(ms / 1000);
			var sec = whole % 60;
			return Math.floor(whole / 60) + 'm ' + (sec < 10 ? '0' : '') + sec + 's';
		},

		// ---- model changes ----

		onModelChange: function(model) {
			if(app.server) { return; }
			var changed = model.changedAttributes();
			if(!changed) { return; }

			// Keep the assembled-prompt display in sync. Recompute on any
			// change except the widget's own bookkeeping fields (which
			// includes assembledSystem itself, to avoid a set loop).
			var onlyBookkeeping = _.every(_.keys(changed), function(k) {
				return k === 'assembledSystem' || k === 'output' || k === 'preview' ||
					k === 'status' || k === 'calling' || k === 'statusText' ||
					k === 'elapsed' || k === 'keyText' || k === 'model' || k === 'in' ||
					k === 'inStart' || k === 'done';
			});
			if(!onlyBookkeeping) {
				var sys = this.assembleSystem();
				if(sys !== this.model.get('assembledSystem')) {
					this.model.set('assembledSystem', sys);
				}
			}

			// A patch load sets `provider` via model.set (not the DOM
			// change event), so the provider-dependent controls have to be
			// re-synced here rather than only in onProviderChange.
			if(changed.provider !== undefined || changed.model !== undefined || changed.baseURL !== undefined) {
				this.scheduleWarm();
			}
			if(changed.provider !== undefined) {
				// The provider dropdown reaches the model through rivets
				// BEFORE onProviderChange runs, so at this point `model`
				// is still the previous provider's. Swap it for this
				// provider's remembered/default one first - otherwise
				// populateModelSelect below would not only list the old
				// model but record it as this provider's "last used" one.
				// A patch load sets provider and model together
				// (changed.model is defined then) and keeps its own model.
				if(changed.model === undefined) {
					var remembered = this.model.get(LAST_MODEL_FIELD[changed.provider]);
					if(remembered && !isPlausibleModelID(changed.provider, remembered)) { remembered = ''; }
					this.model.set('model', remembered || DEFAULT_MODEL[changed.provider] || '');
				}
				this.resetModelList();
				this.updateTempRange();
				this.populateModelSelect();
				this.refreshKeyStatus();
				this.fetchModels();
			}

			// start rising past the threshold sends, like the send button.
			// Compared with the last value handled, not just "listed as
			// changed": Backbone fires this again with the same changes
			// after a nested set (CLAUDE.md).
			if(changed.inStart !== undefined) {
				var start = parseFloat(this.model.get('inStart')) || 0,
					threshold = parseFloat(this.model.get('threshold'));
				if(isNaN(threshold)) { threshold = 512; }
				var rose = this._lastStart < threshold && start >= threshold;
				this._lastStart = start;
				if(rose && !this._restoring) { this.send(); }
			}

			// An empty prompt arriving by cable just after a patch loaded is
			// the cable connecting, not someone clearing the prompt: put
			// the saved one back, and don't auto-send it (see
			// setFromModel). Anything else that changes the prompt ends
			// this.
			// Also skipped: the saved prompt itself, which Backbone re-fires
			// as changed after that nested set (CLAUDE.md).
			if(changed.in !== undefined && this._restoredPrompt && !this._restoring) {
				var restored = this._restoredPrompt,
					prompt = String(this.model.get('in') || '');
				if(Date.now() - this._restoredAt < RESTORE_GUARD_MS && (prompt === '' || prompt === restored)) {
					if(prompt === '') {
						this._restoring = true;
						try { this.model.set('in', restored); } finally { this._restoring = false; }
					}
					return;
				}
				if(prompt !== restored) { this._restoredPrompt = ''; }
			}

			// A typed document: the text box is the document. Switching
			// source clears what was there, so a file and typed text never mix.
			if(changed.documentSource !== undefined && this.model.get('documentSource') !== this._handledDocumentSource) {
				this._handledDocumentSource = this.model.get('documentSource');
				var typedMode = this.model.get('documentSource') === 'typed';
				this.model.set({documentIsTyped: typedMode, documentName: '', documentPath: '', documentText: '',
					documentWordCount: 0, documentTruncated: false, documentError: ''});
				if(typedMode) { this.applyTypedDocument(); }
			}
			if(changed.documentTyped !== undefined && this.model.get('documentSource') === 'typed') {
				this.applyTypedDocument();
			}

			// Auto-send on a new prompt (debounced, on by default) - but
			// not while start is wired: start says when to send, and a
			// prompt and its done arriving together (SpeechIn's text and
			// done) would otherwise send twice.
			if(changed.in !== undefined && this.model.get('autoSend') && !this._restoring && !this._typing && !this.startWired()) {
				var self = this;
				var delay = parseInt(this.model.get('autoSendDelay'), 10);
				if(isNaN(delay) || delay < 0) { delay = 2000; }
				if(this._sendTimer) { clearTimeout(this._sendTimer); }
				this._sendTimer = setTimeout(function() { self.send(true); }, delay);
			}
		},

	});
});
