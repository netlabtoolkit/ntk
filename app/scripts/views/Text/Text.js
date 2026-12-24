define([
	'backbone',
	'rivets',
	'views/item/WidgetMulti',
	'text!./template.js',
	'utils/miniMarkdown',
	'utils/PropertyInputs',
],
function(Backbone, rivets, WidgetView, Template, miniMarkdown, PropertyInputs){
    'use strict';

    // The two middle inputs are property inputs (plans/property-inputs.md,
    // 2026-12-12): each one's menu in the more panel says what it sets.
    // They start as x and y, the old X Position / Y Position inputs.
    var DARK = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : {matches: false};

    var PROPERTY_INPUTS = [
        {field: 'prop1', prop: 'textProperty1', shown: 'prop1Shown', label: 'prop1Label'},
        {field: 'prop2', prop: 'textProperty2', shown: 'prop2Shown', label: 'prop2Label'},
    ];
    // Which of Text's own fields each property sets.
    var FIELD_MAP = {
        x: 'left', y: 'top', opacity: 'opacity', fontSize: 'displayFontSize',
        color: 'displayFontColor', width: 'displayWidth', height: 'displayHeight',
    };

	return WidgetView.extend({
		typeID: 'Text',
        categories: ['media'],
        description: 'Show text on the canvas, typed in or from another widget.',
		className: 'text',
		template: _.template(Template),
		// trigger / next are header ports (plans/control-flow.md): trigger
		// rising past 512 sends the text and next pulses just after. With
		// "only send on trigger" ticked (onlyOnTrigger), that's the only
		// time it goes out - so a changing sensor in the value inlet
		// doesn't send a new prompt for every reading. Otherwise every
		// change goes straight out too.
		// A widget with header ports always gets these lists, even from a
		// patch saved before they changed (WidgetMulti's applyPortLayout).
		ins: [
			{title: 'trigger', to: 'inStart', header: true},
			{title: 'in', to: 'in'},
			{title: 'x', to: 'prop1'},
			{title: 'y', to: 'prop2'},
			{title: 'value', to: 'value'},
		],
		// The text (typed, or from the 'in' inlet) with the 'value' inlet
		// filled in (see fillValue) goes out the outlet, so a Text widget
		// can sit inline in a chain of text widgets - e.g. building an LLM
		// prompt around a sensor reading.
		outs: [
			{title: 'next', from: 'done', to: 'out2', header: true},
			{title: 'out', from: 'sent', to: 'out1'},
		],
		// A patch saved before the property inputs has its cables on the
		// old X / Y inputs' fields (PatchLoader moves them).
		renamedInlets: {left: 'prop1', top: 'prop2'},
		sources: [],
        widgetEvents: {
            // .detachedEl is re-parented out of this.$el in onRender, so
            // its mouseup is bound directly there, not delegated here.
            'change .displayWidth': 'updateDisplay',
            'change .displayHeight': 'updateDisplay',
            'change .displayFontFamily': 'updateDisplay',
            'change .displayFontSize': 'updateDisplay',
            'change .displayFontColor': 'updateDisplay',
            'change .displayFontItalic': 'updateDisplay',
            'change .displayFontBold': 'updateDisplay',
            'click .importText': 'importText',
            'click .exportText': 'exportText',
            'click .toggleDisplay': 'toggleDisplay',
            // rivets 0.6.10's value binder only publishes on 'change'
            // (blur), so without this the on-canvas box + outlet wouldn't
            // update until you clicked away. Debounced (see
            // commitTextInput below) rather than committed on every
            // keystroke, so a fast typist doesn't spam the outlet/wire
            // with a value for every character.
            'input .database': 'onTextInput',
            // The appended text (Append new text on), straight to the box.
            'input .appendedText': function(e) { this.model.set('displayText', e.currentTarget.value); },
		},

        // A saved trigger level above 512 mustn't count as a rise when
        // the patch loads.
        setFromModel: function(model) {
            this._lastTrigger = parseFloat(model && model.inStart) || 0;
            // Nor does a property input's saved last value get applied
            // again: the box may have been dragged since.
            PropertyInputs.remember(this, PROPERTY_INPUTS, model);
            return WidgetView.prototype.setFromModel.call(this, model);
        },

        pulseNext: function() {
            var self = this;
            clearTimeout(this._nextTimer);
            this.model.set('done', 1023);
            this._nextTimer = setTimeout(function() { self.model.set('done', 0); }, 200);
        },

        // The text with every {value} replaced by the 'value' inlet's
        // latest value, or - with no {value} in the text - the value added
        // at the end. A number is shown with at most 2 decimals. Nothing
        // is added until a value has arrived.
        fillValue: function(text, value) {
            text = String(text != null ? text : '');
            if(value === undefined || value === null || value === '') { return text; }
            var shown = value;
            if(typeof value === 'number' || (typeof value === 'string' && value.trim() !== '' && !isNaN(Number(value)))) {
                shown = String(Math.round(Number(value) * 100) / 100);
            }
            shown = String(shown);
            // {value}, (value), [value] - any case, spaces inside allowed.
            var placeholder = /\{\s*value\s*\}|\(\s*value\s*\)|\[\s*value\s*\]/gi;
            if(placeholder.test(text)) {
                return text.replace(placeholder, function() { return shown; });
            }
            return text ? text + ' ' + shown : shown;
        },

        onTextInput: function(e) {
            this.commitTextInput(e.currentTarget.value);
        },

		initialize: function(options) {
			WidgetView.prototype.initialize.call(this, options);

            var self = this;
            // Before the defaults below: setting them runs onModelChange.
            this.lastPropIns = {};
            this.lastFilled = undefined;
            this._lastTrigger = 0;
            // Settles ~400ms after the last keystroke before actually
            // updating the model - keeps a fast typist from pushing a new
            // value out the outlet (and over the wire to whatever's
            // downstream) on every single character.
            this.commitTextInput = _.debounce(function(value) {
                self.model.set('in', value);
            }, 400);

			this.model.set({
				title: 'Text',
				inStart: 0,
				done: 0,
				sent: '',
				onlyOnTrigger: false,

                activeControlParameter: 'left',
				controlParameters: [
					{
						name: 'X',
						parameter: 'left',
					},
					{
						name: 'Y',
						parameter: 'top',
					},
					{
						name: 'opacity',
						parameter: 'opacity',
					},
				],
				appendText: false,
                left: 250,
                top: 320,
				opacity: 100,
                // 225 rather than the old 260: a new Text widget's box is
                // placed beside the widget (Patcher.js's
                // DETACHED_DISPLAY_BESIDE) and has to end short of the next
                // grid column, where the following widget lands.
                displayWidth: 225,
                displayHeight: 110,
                displayFont: "Arial, Helvetica, sans-serif",
                displayFontSize: "18px",
                displayFontColor: "#000000",
                displayFontItalic: false,
                displayFontBold: false,
                displayClass: 'displaytext',
                displayClassLast: 'displaytext',
                renderMarkdown: true,
                displayVisible: true,
                // Minimized to just its drag bar by the triangle on it
                // (2026-12-03) - out of the way, still movable.
                displayCollapsed: false,
                in: "#### Sample Markdown Text\nLorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt.",
                value: '',
                prop1: '',
                prop2: '',
                textProperty1: 'x',
                textProperty2: 'y',


			});


            this.domReady = false;
            this.lastIn = -1;
            

		},

        onRenderText: function() {
			WidgetView.prototype.onRender.call(this);
            var self = this;
            if(!app.server) {
                var $box = this.$( '.detachedEl' );

                // The box is a passive display floating over the canvas.
                // Its body is pointer-events:none (never blocks a widget),
                // but its drag bar / resize handles must stay grabbable
                // even where it overlaps a widget - which means it can't
                // live inside the widget's own stacking context. Re-parent
                // it to the shared widget layer and float it above the
                // widgets (toolbar is z-index 100, so 30 is clear).
                //
                // The widget is rendered again whenever something is wired
                // into it (Patcher.js's mapToModel calls view.render()),
                // and each render builds a brand-new box from the
                // template. The previous one lives out in the shared layer,
                // not inside this.$el, so the re-render doesn't take it
                // with it - drop it here, or the two sit exactly on top of
                // each other (the old one still follows the model's saved
                // position via its original rivets bindings) and dragging
                // the box shows a second "old" copy left behind until the
                // mouse is released.
                //
                // Both now happen in WidgetMulti.moveBoxToStage (run by
                // the onRender call above): the box lives on the stage,
                // #patcherRegion > .stage (plans/canvas-zoom.md).
                if(this._onWheel) { document.removeEventListener('wheel', this._onWheel, { passive: false }); }
                this.$box = $box;
                // Concrete box size before jQuery UI initialises, so the
                // se handle has a real height to grow from (not "auto").
                $box.css({
                    position: 'fixed',
                    zIndex: 30,
                    width: (parseInt(this.model.get('displayWidth'), 10) || 260) + 'px',
                    height: (parseInt(this.model.get('displayHeight'), 10) || 110) + 'px',
                    overflow: 'hidden',  // inner .displayScroll scrolls, not the box
                });
                $box.draggable({ handle: '.detachedDrag', cancel: '.ui-resizable-handle, .displayCollapse, .displayClear' });
                $box.resizable({
                    handles: 'se, s, e',
                    minWidth: 80,
                    minHeight: 30,
                    stop: function(e, ui) {
                        self.model.set('displayWidth', Math.round(ui.size.width));
                        self.model.set('displayHeight', Math.round(ui.size.height));
                    },
                });
                // .detachedEl is no longer inside this.$el, so the
                // delegated 'mouseup .detachedEl' widgetEvent can't reach
                // it - bind the position save directly.
                $box.on('mouseup', function(e) { self.imgMoved(e); });
                // clear on the bar (Phil, 2026-12-17): empties the box -
                // most useful with Append new text on.
                $box.find('.displayClear').on('click', function(e) {
                    e.stopPropagation();
                    self.model.set('displayText', '');
                });
                $box.find('.displayCollapse').on('click', function(e) {
                    e.stopPropagation();
                    self.model.set('displayCollapsed', !self.model.get('displayCollapsed'));
                });

                // The default text color follows a switch between light
                // and dark Appearance (see applyFontStyles).
                if(!this._onScheme && DARK.addListener) {
                    this._onScheme = function() { self.applyFontStyles(); };
                    DARK.addListener(this._onScheme);
                }
                this.textDiv = $box.find('.displaytext');
                this.$scroll = $box.find('.displayScroll');
                this.domReady = true;
                this.updateDisplay();
                this.renderDisplay();
                this.updateStats();
                this.applyDisplayVisibility();

                // pointer-events:none also disables native wheel scrolling
                // on the box - re-add it manually: scroll .displayScroll
                // when the pointer is within its bounds, without ever
                // consuming a click.
                this._onWheel = function(e) {
                    var el = self.$scroll && self.$scroll.get(0);
                    if(!el || el.scrollHeight <= el.clientHeight) { return; }
                    var r = el.getBoundingClientRect();
                    if(e.clientX < r.left || e.clientX > r.right ||
                       e.clientY < r.top || e.clientY > r.bottom) { return; }
                    el.scrollTop += e.deltaY;
                    e.preventDefault();
                };
                document.addEventListener('wheel', this._onWheel, { passive: false });
            }
		},

        onRemove: function() {
            if(this._onWheel) { document.removeEventListener('wheel', this._onWheel, { passive: false }); }
            if(this._onScheme && DARK.removeListener) { DARK.removeListener(this._onScheme); }
            // The box lives outside this.$el now, so this.remove() won't
            // take it - clear it explicitly.
            if(this.$box) { this.$box.remove(); }
        },

        // Show/hide the on-canvas display box. displayVisible is saved
        // with the patch, so a Text widget used only as an inline
        // pass-through / prompt source can keep its box out of the way.
        toggleDisplay: function() {
            this.model.set('displayVisible', this.model.get('displayVisible') === false);
            this.applyDisplayVisibility();
        },

        applyDisplayVisibility: function() {
            if(app.server) { return; }
            var visible = this.model.get('displayVisible') !== false;
            if(this.$box) { this.$box.toggle(visible); }
            this.$('.toggleDisplay').text(visible ? 'Hide text display' : 'Show text display');
        },

        // A property input: a new value sets its property's field; a
        // changed menu, or the field moving (dragging the box), updates
        // what the body shows. The inlet's tooltip follows the menu.
        updatePropertyInputs: function(changed) {
            PropertyInputs.update(this, PROPERTY_INPUTS, FIELD_MAP, changed);
        },

        // The full render, then the property inputs' labels and tooltips.
        onRender: function() {
            this.onRenderText();
            this.updatePropertyInputs({});
            PropertyInputs.enableScrub(this, PROPERTY_INPUTS, FIELD_MAP);
        },

        onModelChange: function(model) {
            var changed = model.changedAttributes() || {};
            this.updatePropertyInputs(changed);
            // Runs on the server too - the outlet comes from 'filled'.
            // Only when it actually differs: a set() here re-runs this
            // handler with the same changedAttributes (see CLAUDE.md).
            if (changed.in !== undefined || changed.value !== undefined) {
                var filled = this.fillValue(this.model.get('in'), this.model.get('value'));
                if (filled !== this.lastFilled) {
                    this.lastFilled = filled;
                    this.model.set('filled', filled);
                }
            }
            // trigger rising past 512 sends the text and pulses next.
            // Compared with the last value handled (see CLAUDE.md).
            if (changed.inStart !== undefined) {
                var level = parseFloat(this.model.get('inStart')) || 0;
                var rose = this._lastTrigger < 512 && level >= 512;
                this._lastTrigger = level;
                if (rose) {
                    this.model.set('sent', this.model.get('filled'));
                    if (!app.server) { this.pulseNext(); }
                }
            }
            // Unless "only send on trigger" is ticked, the outlet follows
            // the text.
            if (!this.model.get('onlyOnTrigger') && this.model.get('sent') !== this.model.get('filled')) {
                this.model.set('sent', this.model.get('filled'));
            }
            if(!app.server) {
                if (changed.in !== undefined && changed.in != this.lastIn) {
                    if (this.model.get('appendText')) {
                        var before = this.model.get('displayText');
                        this.model.set('displayText', before ? before + " " + this.model.get('filled') : this.model.get('filled'));
                    } else {
                        this.model.set('displayText',this.model.get('filled'));
                    }
                } else if (changed.value !== undefined && !this.model.get('appendText')) {
                    // A new value shows straight away; in Append mode it's
                    // used the next time text arrives, so a sensor doesn't
                    // add a line for every reading.
                    this.model.set('displayText',this.model.get('filled'));
                }
                this.lastIn = changed.in;
                if (changed.displayClass !== undefined && this.domReady) {
                    var lastClass = this.model.get('displayClassLast');
                    var newClass = this.model.get('displayClass');
                    this.textDiv.removeClass(lastClass).addClass(newClass);
                    this.model.set('displayClassLast',newClass)
                }
                if ((changed.displayText !== undefined || changed.renderMarkdown !== undefined) && this.domReady) {
                    this.renderDisplay();
                }
                if (changed.displayText !== undefined && this.domReady) {
                    this.updateStats();
                }
                if (changed.displayVisible !== undefined && this.domReady) {
                    this.applyDisplayVisibility();
                }
                // updateDisplay/applyFontStyles are otherwise only wired to
                // the "more" panel inputs' own DOM 'change' events (see
                // widgetEvents above) - a model update that didn't come from
                // typing in that input (setFromModel on patch load, in
                // particular) never fires those, so the on-canvas box was
                // left showing stale size/font even though the model itself
                // held the right values. Root-caused 2026-09-30: setFromModel
                // runs AFTER this widget's initial render, so a loaded
                // patch's displayWidth/displayHeight never reached the box -
                // looked exactly like "the size doesn't save."
                if ((changed.displayWidth !== undefined || changed.displayHeight !== undefined ||
                     changed.displayFont !== undefined || changed.displayFontSize !== undefined ||
                     changed.displayFontColor !== undefined || changed.displayFontItalic !== undefined ||
                     changed.displayFontBold !== undefined || changed.displayCollapsed !== undefined) && this.domReady) {
                    this.updateDisplay();
                }
            }
        },

        // Word count, the 5 most frequent words (case-insensitive,
        // punctuation stripped, stop words and 1-2 letter words skipped
        // so the list is actually informative) and the 5 top keywords
        // (see topKeywords).
        updateStats: function() {
            if(app.server) { return; }
            var text = String(this.model.get('displayText') != null ? this.model.get('displayText') : '');
            var tokens = text.toLowerCase().replace(/[^a-z0-9'\s-]/g, ' ').split(/\s+/);
            var words = 0, counts = {};
            for(var i = 0; i < tokens.length; i++) {
                var w = tokens[i].replace(/^['-]+|['-]+$/g, '');
                if(!w) { continue; }
                words++;
                if(w.length < 3 || this.isStopWord(w)) { continue; }
                counts[w] = (counts[w] || 0) + 1;
            }
            var top = _.first(_.sortBy(_.keys(counts), function(k) { return -counts[k]; }), 5);
            var keywords = this.topKeywords(text, 5);
            this.$('.wordCount').text(words + (words === 1 ? ' word' : ' words'));
            this.$('.topWords').text(top.length
                ? 'top words: ' + _.map(top, function(k) { return k + ' (' + counts[k] + ')'; }).join(', ')
                : '');
            this.$('.topKeywords').text(keywords.length ? 'keywords: ' + keywords.join(', ') : '');
        },

        STOP_WORDS: ' the a an and or but if then else of to in on at by for with from as is are was were be been being am'
            + ' it its this that these those i me my you he him she we us they them his her our your their not no nor'
            + ' do does did done doing have has had having will would can could should shall may might must'
            + ' there here what which who whom whose when where why how so than too very just also only even still'
            + ' more most much many some any all each every both few other another such same own'
            + ' about into onto over under above below up down out off again once between through during before after'
            + ' against without within because while until since although though whether'
            + ' get gets got make makes made like now yes however therefore thus etc via per'
            + " it's that's there's i'm i've i'll you're they're we're don't doesn't didn't isn't aren't wasn't can't won't ",

        isStopWord: function(w) {
            return this.STOP_WORDS.indexOf(' ' + w + ' ') !== -1;
        },

        // The text's key phrases, worked out from the text alone (RAKE -
        // Rapid Automatic Keyword Extraction - no model, no word list
        // beyond the stop words). A keyword is a run of up to 3 words
        // with no stop word or punctuation inside it. Each word scores
        // by how much company it keeps: the lengths of the phrases it
        // appears in, over how often it appears - so a word that keeps
        // turning up inside longer phrases outranks one that only ever
        // stands alone. A phrase scores the sum of its words, times how
        // often the whole phrase occurs, which is what separates this
        // list from plain word frequency.
        topKeywords: function(text, max) {
            var self = this;
            // Markdown/URL noise would otherwise become "keywords".
            var cleaned = String(text || '').toLowerCase()
                .replace(/https?:\/\/\S+/g, ' . ')
                .replace(/[*_#>`~|]/g, ' ');
            var fragments = cleaned.split(/[^a-z0-9'\s-]+|\s-+\s|\n/);
            var phrases = [];
            var current = [];
            function flush() {
                if(current.length && current.length <= 3) { phrases.push(current); }
                current = [];
            }
            _.each(fragments, function(fragment) {
                _.each(fragment.split(/\s+/), function(raw) {
                    var w = raw.replace(/^['-]+|['-]+$/g, '');
                    if(!w) { return; }
                    if(w.length < 3 || self.isStopWord(w) || /^[0-9-]+$/.test(w)) { flush(); return; }
                    current.push(w);
                });
                flush();
            });

            var freq = {}, degree = {}, phraseCount = {}, firstSeen = {};
            _.each(phrases, function(words, index) {
                var key = words.join(' ');
                phraseCount[key] = (phraseCount[key] || 0) + 1;
                if(firstSeen[key] === undefined) { firstSeen[key] = index; }
                _.each(words, function(w) {
                    freq[w] = (freq[w] || 0) + 1;
                    degree[w] = (degree[w] || 0) + words.length;
                });
            });
            var scored = _.map(_.keys(phraseCount), function(key) {
                var score = 0;
                _.each(key.split(' '), function(w) { score += degree[w] / freq[w]; });
                return {phrase: key, score: score * phraseCount[key], first: firstSeen[key]};
            });
            // Best first; among equals, whichever the text reaches first.
            scored.sort(function(a, b) { return (b.score - a.score) || (a.first - b.first); });

            // Skip a phrase that only repeats part of one already picked
            // ("solar panels" after "rooftop solar panels").
            var picked = [];
            for(var i = 0; i < scored.length && picked.length < max; i++) {
                var candidate = ' ' + scored[i].phrase + ' ';
                var overlaps = _.some(picked, function(p) {
                    return (' ' + p + ' ').indexOf(candidate) !== -1 || candidate.indexOf(' ' + p + ' ') !== -1;
                });
                if(!overlaps) { picked.push(scored[i].phrase); }
            }
            return picked;
        },

        // Render displayText into the display box - as Markdown when the
        // "Render markdown" option is on, else as plain text. miniMarkdown
        // HTML-escapes its input, so no markup from an inlet / file / LLM
        // can execute.
        renderDisplay: function() {
            if(app.server || !this.textDiv) { return; }
            var text = String(this.model.get('displayText') != null ? this.model.get('displayText') : '');
            if (this.model.get('renderMarkdown')) {
                this.textDiv.html(miniMarkdown(text));
            } else {
                this.textDiv.text(text);
            }
            // The start of the text, shown on the bar when minimized.
            var plain = text.replace(/[#*_`>]/g, '').replace(/\s+/g, ' ').trim();
            if(this.$box) { this.$box.find('.collapsedLabel').text(plain.slice(0, 60)); }
            // And after the Text label in the body (Phil, 2026-12-17);
            // the CSS cuts it to the column with an ellipsis.
            this.$('.textSnippet').text(plain.slice(0, 40)).attr('title', plain.slice(0, 200));
            // Fresh child elements were just created - re-apply the font.
            this.applyFontStyles();
        },

        updateDisplay: function(e) {
            if(app.server || !this.$box) { return; }
            var collapsed = !!this.model.get('displayCollapsed');
            // Minimized: a short bar the triangle sits on; the text and
            // resize handles are hidden by the .collapsed CSS.
            this.$box.toggleClass('collapsed', collapsed);
            this.$box.find('.displayCollapse').html(collapsed ? '&#9656;' : '&#9662;');
            if(this.$box.resizable('instance')) { this.$box.resizable(collapsed ? 'disable' : 'enable'); }
            // jQuery UI shows its handles with an inline style, which the
            // CSS can't override - the s handle sat over the triangle.
            this.$box.find('.ui-resizable-handle').css('display', collapsed ? 'none' : '');
            this.$box.css( 'width', collapsed ? 150 : (parseInt(this.model.get('displayWidth'), 10) || 260) );
            this.$box.css( 'height', collapsed ? 20 : (parseInt(this.model.get('displayHeight'), 10) || 110) );
            this.applyFontStyles();
        },

        // Font family / size / weight / style / color for the display box.
        // Set on the .displaytext container AND pushed onto the
        // markdown-rendered children: the global `* { font-family }` rule
        // in global.scss (and the browser's own bold on <h1>-<h6>) beat
        // plain inheritance, so the children need it applied directly.
        // <code>/<pre> stay monospace; <strong>/<b>/<em>/<i> keep their
        // emphasis; headings keep their relative (em-based) size.
        applyFontStyles: function() {
            if(app.server || !this.textDiv) { return; }
            var m = this.model;
            var family = m.get('displayFont');
            var size = m.get('displayFontSize');
            var style = m.get('displayFontItalic') ? 'italic' : 'normal';
            var weight = m.get('displayFontBold') ? 'bold' : 'normal';
            var color = m.get('displayFontColor');
            // In dark mode the default black is left to the stylesheet's
            // light grey (darkMode.scss); any other color shows as chosen.
            var c = String(color || '').replace(/\s+/g, '').toLowerCase();
            if (DARK.matches && (c === '' || c === '#000000' || c === '#000' || c === 'black')) { color = ''; }

            this.textDiv.css({
                'font-family': family,
                'font-size': size,
                'font-style': style,
                'font-weight': weight,
                'color': color,
            });

            var kids = this.textDiv.find('*').not('code, pre, code *, pre *');
            kids.css({ 'font-family': family, 'color': color });
            kids.not('strong, b, h1, h2, h3, h4, h5, h6').css('font-weight', weight);
            kids.not('em, i').css('font-style', style);
        },
        
        imgMoved: function(e) {
            var $box = this.$box || this.$('.detachedEl');
            // The box is position:fixed, so use the raw css left/top (what
            // draggable actually set, and what the rv-positionx/y binders
            // write back). .offset() adds page scroll and would make the
            // box drift down on every move.
            var left = parseInt($box.css('left'), 10) || 0;
            var top = parseInt($box.css('top'), 10) || 0;
            // Never let it leave the viewport - keep a strip reachable.
            var maxLeft = (window.innerWidth || 1200) - 60;
            var maxTop = (window.innerHeight || 800) - 40;
            left = Math.max(0, Math.min(left, maxLeft));
            top = Math.max(0, Math.min(top, maxTop));
            $box.css({ left: left + 'px', top: top + 'px' });
            this.model.set('left', left);
            this.model.set('top', top);
        },

        importText: function() {
            if(app.server || !window.ntkElectron || !window.ntkElectron.readTextFile) { return; }
            var self = this;
            window.ntkElectron.readTextFile().then(function(res) {
                if(!res || res.error || res.text == null) {
                    if(res && res.error) { self.$('.fileStatus').text('import failed: ' + res.error); }
                    return;
                }
                self.model.set('in', res.text);
                self.model.set('displayText', res.text);
                self.$('.fileStatus').text('imported ' + res.name);
            });
        },

        exportText: function() {
            if(app.server || !window.ntkElectron || !window.ntkElectron.writeTextFile) { return; }
            var self = this;
            window.ntkElectron.writeTextFile({
                text: String(this.model.get('in') || ''),
                defaultName: 'text.md',
            }).then(function(res) {
                if(!res || res.canceled) { return; }
                if(res.error) { self.$('.fileStatus').text('export failed: ' + res.error); return; }
                self.$('.fileStatus').text('saved ' + (res.path ? res.path.split('/').pop() : ''));
            });
        },

	});
});


