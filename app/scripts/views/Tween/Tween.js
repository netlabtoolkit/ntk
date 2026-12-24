define([
	'backbone',
    'rivets',
	'views/item/WidgetMulti',
	'text!./template.js',

	// If you would like signal processing classes and functions include them here
	'utils/SignalChainFunctions',
	'utils/SignalChainClasses',
	'utils/PropertyInputs',
    'velocity',
    'velocity-ui',
    'jquery',
],
function(Backbone, rivets, WidgetView, Template, SignalChainFunctions, SignalChainClasses, PropertyInputs, velocity, velocityUI, $){
    'use strict';

    // Neither the 'velocity' nor 'velocity-ui' AMD dependency reliably
    // resolves to the actual Velocity API object in this build (velocity-ui
    // in particular ignores its injected dependency and instead reads
    // global.Velocity itself - see velocity.ui.js). velocity.js does
    // reliably set `global.Velocity = Velocity` where `global` is the
    // jQuery object it was invoked with though, so $.Velocity is the one
    // reference that's actually there at module-load time.
    var Velocity = $.Velocity;

    // Velocity 1.2.3 ships bezier approximations of most Penner easings
    // (easeIn/OutQuad, Cubic, Quart, Quint, Sine, Expo, Circ) already, but
    // not Elastic/Back/Bounce - those overshoot/oscillate and can't be
    // approximated with a single cubic bezier, so port them directly from
    // https://github.com/pvanallen/VarSpeedPython/blob/master/varspeed/easing_functions.py
    // (adapted from https://github.com/semitable/easing-functions, in turn
    // from Robert Penner's original equations: https://robertpenner.com/easing/).
    // Guarded so re-requiring this module doesn't reassign every time.
    if(!Velocity.Easings.easeInElastic) {
        Velocity.Easings.easeInElastic = function(p) {
            return Math.sin(13 * Math.PI / 2 * p) * Math.pow(2, 10 * (p - 1));
        };
        Velocity.Easings.easeOutElastic = function(p) {
            return Math.sin(-13 * Math.PI / 2 * (p + 1)) * Math.pow(2, -10 * p) + 1;
        };
        Velocity.Easings.easeInOutElastic = function(p) {
            if(p < 0.5) {
                return 0.5 * Math.sin(13 * Math.PI / 2 * (2 * p)) * Math.pow(2, 10 * ((2 * p) - 1));
            }
            return 0.5 * (Math.sin(-13 * Math.PI / 2 * ((2 * p - 1) + 1)) * Math.pow(2, -10 * (2 * p - 1)) + 2);
        };

        Velocity.Easings.easeInBack = function(p) {
            return p * p * p - p * Math.sin(p * Math.PI);
        };
        Velocity.Easings.easeOutBack = function(p) {
            var q = 1 - p;
            return 1 - (q * q * q - q * Math.sin(q * Math.PI));
        };
        Velocity.Easings.easeInOutBack = function(p) {
            var q;
            if(p < 0.5) {
                q = 2 * p;
                return 0.5 * (q * q * q - q * Math.sin(q * Math.PI));
            }
            q = 1 - (2 * p - 1);
            return 0.5 * (1 - (q * q * q - q * Math.sin(q * Math.PI))) + 0.5;
        };

        Velocity.Easings.easeOutBounce = function(p) {
            if(p < 4 / 11) {
                return 121 * p * p / 16;
            }
            else if(p < 8 / 11) {
                return (363 / 40) * p * p - (99 / 10) * p + 17 / 5;
            }
            else if(p < 9 / 10) {
                return (4356 / 361) * p * p - (35442 / 1805) * p + 16061 / 1805;
            }
            return (54 / 5) * p * p - (513 / 25) * p + 268 / 25;
        };
        Velocity.Easings.easeInBounce = function(p) {
            return 1 - Velocity.Easings.easeOutBounce(1 - p);
        };
        Velocity.Easings.easeInOutBounce = function(p) {
            if(p < 0.5) {
                return 0.5 * Velocity.Easings.easeInBounce(p * 2);
            }
            return 0.5 * Velocity.Easings.easeOutBounce(p * 2 - 1) + 0.5;
        };
    }

    // Gamma isn't a single fixed curve - the exponent is user-tunable (the
    // 'gamma' field), so unlike the curves above it can't be registered
    // once with a hardcoded shape. See resolveEasing() below.
    function gammaEaseIn(p, gamma) {
        return Math.pow(p, gamma);
    }
    function gammaEaseOut(p, gamma) {
        return 1 - Math.pow(1 - p, gamma);
    }
    function gammaEaseInOut(p, gamma) {
        if(p < 0.5) {
            return 0.5 * Math.pow(2 * p, gamma);
        }
        return 0.5 * (2 - Math.pow(2 * (1 - p), gamma));
    }

    // next stays at 1023 this long - long enough to see, like Sequence's.
    var DONE_MS = 200;

    // time, start and end drag up or down (Shift: faster), as Pulse's
    // time does; a click still types (PropertyInputs.enableScrub).
    var SCRUB_INPUTS = [
        {field: 'duration', scrub: {scrubStep: 10, scrubMin: 0}},
        {field: 'start', scrub: {scrubStep: 4}},
        {field: 'end', scrub: {scrubStep: 4}},
    ];

	return WidgetView.extend({
		// Map inputs to model
		// trigger / next are header ports (docs/trigger-and-next.md).
		// trigger plays start -> end when it rises past the threshold and
		// keeps playing when it falls, so another widget's next pulse can
		// play it; 'in' still plays only while held. next pulses 1023 for
		// DONE_MS when a tween reaches its end value, whichever started
		// it - not on a cancel, the return move, or with loop on. The
		// trigger field is 'inTrigger' because 'start' is the start value.
		ins: [
			// title: decorative, to: <widget model field>
			{title: 'trigger', to: 'inTrigger', header: true},
			{title: 'in', to: 'in'},
            {title: 'Duration', to: 'duration'},
            {title: 'Start', to: 'start'},
            {title: 'End', to: 'end'},
		],
		outs: [
			// title: decorative, from: <widget model field>, to: <widget model field being listened to>
			{title: 'out1', from: 'output', to: 'out1'},
			{title: 'next', from: 'done', to: 'out2', header: true},
		],
		sources: [],
		typeID: 'Tween',
		className: 'tween',
        categories: ['animation'],
        description: 'Move smoothly from one value to another over a set time: fade an LED up, swing a servo over.',
		template: _.template(Template),

		initialize: function(options) {

			// Call the superclass constructor
			WidgetView.prototype.initialize.call(this, options);

			// Read by onModelChange, which the set below already fires.
			this.lastTrigger = 0;
			this.doneTimer = null;
			// The tween playing, if one is (startTween). Stepped by the
			// frame clock, reading time, start and end every frame, so
			// changing them takes effect at once - mid-tween too
			// (2026-12-17; on Velocity they were fixed when it started).
			this.tween = null;
			this.frameTick = function(frame, now) { this.stepTween(now); };

            // Call any custom DOM events here
            this.model.set({
                title: 'Tween',
                in: '--',
                inTrigger: 0,        // the trigger port
                done: 0,             // the next port - 1023 for DONE_MS when a tween reaches its end
				output: 0,
                duration: 2000,
                start: 0,
                end: 1023,
                returnToStart: true,
                loop: false,
                playSequence: false,
                threshold: 512,
                animationRunning: false,
                lastInput: -1,
                userSequence: "0,500,500\n500,100,1000\n100,1000,500\n1000,0,500",
                sequencePosition: 0,
                // Named 'tweenEasing', not 'easing' - the base WidgetConfig
                // model already defines a generic boolean 'easing' field
                // (AnalogIn/DigitalIn/Process's unrelated input-smoothing
                // toggle), which every widget inherits. Reusing that name
                // here meant a saved patch's stale `easing:false` silently
                // overwrote this default on load, and got passed straight
                // into Velocity's `easing` option, which crashes when it
                // tries to call `false` as a function.
                tweenEasing: 'easeInOutQuad',
                // Only used when 'tweenEasing' is one of the Gamma curves -
                // see resolveEasing(). 2.8 matches the default in the
                // reference varspeedpython implementation, chosen for LED
                // brightness perception.
                gamma: 2.8,

            });
            
            this.stateHighlight = '#f8c885';


		},
        /**
         * called when widget is rendered
         *
         * @return
         */
		onRender: function() {
			WidgetView.prototype.onRender.call(this);
            // A render (a cable connected) doesn't stop a tween playing.
            if (!this.tween) {
                this.model.set('animationRunning',false); // in case it was true from last invocation
                if (this.model.get('loop') && this.model.get('in') == '--') {
                    this.runAnimation();
                }
            }
            if (!this.scrubReady) {
                PropertyInputs.enableScrub(this, SCRUB_INPUTS, null);
                this.scrubReady = true;
            }
		},
        
        onRemove: function() {
            clearTimeout(this.doneTimer);
            this.stopTween();
        },

        setFromModel: function(model) {
            var result = WidgetView.prototype.setFromModel.call(this, model);
            this.model.set('done', 0);   // a patch saved mid-pulse
            return result;
        },

        onModelChange: function(model, options) {
            // trigger rising past the threshold plays start -> end from
            // the beginning. Compared with the last value handled, not
            // just "listed as changed": Backbone fires this again with
            // the same changes after a nested set (CLAUDE.md). Only a
            // value arriving through a cable counts (updateNoTrigger),
            // as in Sequence - not one a patch loads.
            if(model.changedAttributes().inTrigger !== undefined && options && options.updateNoTrigger) {
                var trig = parseFloat(this.model.get('inTrigger')) || 0;
                var trigThreshold = parseFloat(this.model.get('threshold'));
                if (isNaN(trigThreshold)) { trigThreshold = 512; }
                var rose = this.lastTrigger < trigThreshold && trig >= trigThreshold;
                this.lastTrigger = trig;
                if (rose) {
                    // Looping: a trigger stops it where it is, and the
                    // next one carries on from there, the same way
                    // (Phil, 2026-12-17). Otherwise it plays from the
                    // start.
                    var tw = this.tween;
                    if (this.model.get('loop') && tw && tw.mode === 'play') {
                        this.stopTween();
                        this.pausedLoop = {p: tw.p, back: tw.back};
                    }
                    else if (this.model.get('loop') && this.pausedLoop) {
                        var paused = this.pausedLoop;
                        this.pausedLoop = null;
                        this.stopTween();
                        this.startTween('play');
                        this.tween.p = paused.p;
                        this.tween.back = paused.back;
                    }
                    else {
                        this.stopTween();
                        this.runAnimation();
                    }
                }
            }
            if(model.changedAttributes().in !== undefined) {
                
                var input = parseFloat(this.model.get('in'));
                // An unwired in ('--') leaves NaN here; count it as low,
                // or the first rise after wiring is missed.
                var lastInput = parseFloat(this.model.get('lastInput'));
                if (isNaN(lastInput)) { lastInput = -1; }
                var threshold = parseFloat(this.model.get('threshold'));

                if (input >= threshold && lastInput < threshold) {
                    this.pausedLoop = null;
                    this.stopTween();
                    this.runAnimation();
                    
                } else if (input < threshold  && lastInput >= threshold) {
                    this.stopTween();
                    if (this.model.get('returnToStart')) {
                        this.returnAnimation();
                    }
                }
                this.model.set('lastInput',input);
            }
            if(model.changedAttributes().loop !== undefined) {
                this.pausedLoop = null;
                if (this.model.get('loop') && this.model.get('in') == '--') {
                    this.runAnimation();
                } else if (!this.model.get('loop')) {
                    this.stopTween();
                }
            }
        },
        
        
        // Gamma curves need a per-widget-tunable exponent, but Velocity's
        // named-easing registry (Velocity.Easings) is global/shared - so
        // instead of one fixed 'easeInGamma' function, register (once per
        // distinct gamma value actually used) a uniquely-named variant and
        // return that name, keeping widgets with different gamma values
        // from clobbering each other. Non-gamma easings pass through as-is.
        resolveEasing: function() {
            var easing = this.model.get('tweenEasing');

            // Velocity calls this value as a function - anything other than
            // a string (a missing/corrupt field, etc.) would throw deep
            // inside Velocity instead of failing here where it's obvious.
            if(typeof easing !== 'string' || (!Velocity.Easings[easing] && easing.indexOf('Gamma') === -1)) {
                easing = 'linear';
            }

            if(easing !== 'easeInGamma' && easing !== 'easeOutGamma' && easing !== 'easeInOutGamma') {
                return easing;
            }

            var gamma = parseFloat(this.model.get('gamma'));
            if(isNaN(gamma) || gamma <= 0) {
                gamma = 2.8;
            }

            var name = easing + '_' + String(gamma).replace(/[.-]/g, '_');
            if(!Velocity.Easings[name]) {
                var fn = easing === 'easeInGamma' ? gammaEaseIn : (easing === 'easeOutGamma' ? gammaEaseOut : gammaEaseInOut);
                Velocity.Easings[name] = function(p) { return fn(p, gamma); };
            }

            return name;
        },

        runAnimation: function() {
            if ((app.server && app.serverMode) || (!app.server && !app.serverMode)) {
                if (isNaN(parseFloat(this.model.get('duration')))) { this.model.set('duration', 2000); }
                if (isNaN(parseFloat(this.model.get('start')))) { this.model.set('start', 0); }
                if (isNaN(parseFloat(this.model.get('end')))) { this.model.set('end', 1023); }
                if (!this.model.get('animationRunning')) {
                    this.startTween('play');
                }
            }
        },

        /**
         * startTween - play start -> end ('play'), or from where the
         * output is back to start ('return'), stepped each frame.
         *
         * @param {string} mode 'play' or 'return'
         * @return {void}
         */
        startTween: function(mode) {
            this.tween = {
                mode: mode,
                p: 0,
                back: false,   // looping: on the way back, end to start
                last: null,
                from: mode === 'return' ? (parseFloat(this.model.get('output')) || 0) : null,
            };
            window.app.timingController.registerFrameCallback(this.frameTick, this);
            this.model.set('animationRunning', true);
        },

        stopTween: function() {
            this.tween = null;
            if (window.app.timingController) {
                window.app.timingController.removeFrameCallback(this.frameTick, this);
            }
            this.model.set('animationRunning', false);
        },

        /**
         * stepTween - one frame: progress moves on by the time since the
         * last frame over the duration as it is now, so a new time
         * speeds the tween up or slows it down from where it is, and a
         * new start or end moves where it's heading at once.
         *
         * @param {number} now - the frame's time, in ms
         * @return {void}
         */
        stepTween: function(now) {
            var tw = this.tween;
            if (!tw) { return; }
            if (tw.last === null) { tw.last = now; }
            var duration = parseFloat(this.model.get('duration'));
            if (isNaN(duration) || duration < 0) { duration = 0; }
            var start = parseFloat(this.model.get('start')), end = parseFloat(this.model.get('end'));
            if (isNaN(start)) { start = 0; }
            if (isNaN(end)) { end = 1023; }
            // Going back to start takes the share of the time that the
            // distance is of the whole move: from halfway, half the time
            // (Phil, 2026-12-18).
            if (tw.mode === 'return') {
                duration = end !== start ? duration * Math.min(1, Math.abs(tw.from - start) / Math.abs(end - start)) : 0;
            }
            tw.p = duration > 0 ? tw.p + (now - tw.last) / duration : 1;
            tw.last = now;
            var from = tw.mode === 'return' ? tw.from : start,
                to = tw.mode === 'return' ? start : end;
            if (tw.p >= 1) {
                // Loop goes back and forth - start to end, end to start -
                // as it did on Velocity, rather than jumping back.
                if (tw.mode === 'play' && this.model.get('loop')) {
                    tw.p = duration > 0 ? tw.p % 1 : 0;
                    tw.back = !tw.back;
                }
                else {
                    this.model.set('output', to);
                    this.stopTween();
                    // Reached end - with loop on this never runs.
                    if (tw.mode === 'play') { this.pulseDone(); }
                    return;
                }
            }
            if (tw.back) { var swap = from; from = to; to = swap; }
            var ease = Velocity.Easings[this.resolveEasing()];
            var k = typeof ease === 'function' ? ease(tw.p) : tw.p;
            this.model.set('output', from + (to - from) * k);
        },

        /**
         * pulseDone - next goes to 1023 and back to 0 after DONE_MS.
         *
         * @return {void}
         */
        pulseDone: function() {
            var self = this;
            clearTimeout(this.doneTimer);
            this.model.set('done', 1023);
            this.doneTimer = setTimeout(function() { self.model.set('done', 0); }, DONE_MS);
        },

        returnAnimation: function() {
            if ((app.server && app.serverMode) || (!app.server && !app.serverMode)) {
                this.startTween('return');
            }
        },
	});
});
