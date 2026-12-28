define([
	'backbone',
    'rivets',
	'views/item/WidgetMulti',
	'text!./template.js',

	// If you would like signal processing classes and functions include them here
	'utils/SignalChainFunctions',
	'utils/SignalChainClasses',
	// and any other imported libraries you like should go here
],
function(Backbone, rivets, WidgetView, Template, SignalChainFunctions, SignalChainClasses){
    'use strict';

	// done stays at 1023 this long - long enough to see, like DigitalIn's.
	var DONE_MS = 200;

	return WidgetView.extend({
		// Define the inlets
		ins: [
			// A header port (Phil, 2026-12-24): rising past 512 presses
			// the button, falling below lets go - so a sensor or another
			// widget can work it, with on text, send off and next as for
			// a click.
			{title: 'trigger', to: 'trigger', header: true},
		],
		outs: [
			// title is decorative, from: <widget model field>, to: <widget model field being listened to>
			{title: 'out', from: 'in', to: 'out'},
			// A header port (plans/control-flow.md): pulses 1023 for
			// DONE_MS on each press, so a click starts a Scene, Sequence,
			// SpeechOut... with nothing but the screen - a start/done
			// chain can be tried with no hardware. out stays for the
			// level (high while held).
			{title: 'next', from: 'done', to: 'done', header: true, noChain: true},
		],
        // Any custom DOM events should go here (Backbone style)
        widgetEvents: {
			'mouseup .dragKnob': 'imgMoved',
            'change .buttonLabel': 'setStyle',
            'change .buttonFontSize': 'setStyle',
            'change .buttonWidth': 'setStyle',
            'change .buttonHeight': 'setStyle',
		},
		// typeID us the unique ID for this widget. It must be a unique name as these are global.
		typeID: 'Button',
		categories: ['UI'],
		description: 'A button on the screen, to try a patch without hardware or as part of a screen design.',
		className: 'button',
		template: _.template(Template),

		initialize: function(options) {
			// Call the superclass constructor
			WidgetView.prototype.initialize.call(this, options);

            // Call any custom DOM events here
            this.model.set({
                title: 'Button',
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
                left: 100,
                top: 200,
                opacity: 100,
                buttonLabel: "Button Label",
                buttonFontSize: "30px",
                buttonWidth: 200,
                buttonHeight: 200,
                done: 0,
                // Text sent in place of the on number while the button
                // is held (Phil, 2026-12-24); empty sends outputCeiling.
                onText: '',
                // Unchecked, letting go sends nothing: out keeps the on
                // value (Phil, 2026-12-24).
                sendOff: true,
                trigger: '-',
            });
            this.triggerHigh = false;
            this.doneTimer = null;
            
            this.stateHighlight = '#f8c885';
            
            //this.signalChainFunctions.push(SignalChainFunctions.scale);
            
            this.model.set('in', this.model.get('outputFloor'));

            // If you want to register your own signal processing function, push them to signalChainFunctions
			//this.signalChainFunctions.push(this.limitRange);

			// Likewise, if you need to register an instance-based processor
			//this.smoother = new SignalChainClasses.Smoother({tolerance: 50});
			//this.signalChainFunctions.push(this.smoother.getChainFunction());

			// If you would like to register any function to be called at frame rate (60fps)
			/*
			this.localTimeKeeperFunc = function(frameCount) {
				this.timeKeeper(frameCount);
			}.bind(this);

			window.app.timingController.registerFrameCallback(this.localTimeKeeperFunc, this);
            */
		},

        /**
         * Called when widget is rendered
		 * Most of your custom binding and functionality will happen here
         *
         * @return {void}
         */
        onRender: function() {
			// always call the superclass
            WidgetView.prototype.onRender.call(this);

            var self = this;

            
            if(!app.server) {
                this.$( ".theButton" ).button({
                  label: "Button"
                });
                self.$('.buttonOn').css('background-color','#fff');
                self.$('.buttonOff').css('background-color',self.stateHighlight);

                this.$( ".theButton" ).mousedown(function() { self.press(); });
                this.$( ".theButton" ).mouseup(function() { self.release(); });
                this.$( ".theButton" ).on('touchstart',function(e) {
                    // A touch is followed by a synthesized mousedown;
                    // without this, one tap would pulse done twice.
                    e.preventDefault();
                    self.press();
                });
                this.$( ".theButton" ).on('touchend touchcancel',function() { self.release(); });

                this.$( '.detachedEl' ).css( 'position', 'fixed' );
                this.$( '.detachedEl' ).draggable({ 
                    cursor: 'move',
                    handle: '.dragKnob',
                });
                this.$( '.dragKnob' ).css( 'cursor', 'move' );

                // Drag the corner to size the button (Phil, 2026-12-17):
                // the box resizes, the button follows (less the Drag
                // knob under it), and width / height in the more panel
                // take the new size.
                var $box = this.$('.detachedEl').first(),
                    knobH = function() { return $box.find('.dragKnob').outerHeight() || 0; };
                if($box.resizable('instance')) { $box.resizable('destroy'); }
                $box.resizable({
                    handles: 'se',
                    minWidth: 30,
                    minHeight: 20,
                    start: function() {
                        $box.css({width: $box.outerWidth(), height: $box.outerHeight()});
                    },
                    resize: function(e, ui) {
                        self.$('.theButton.ui-widget').css({width: ui.size.width, height: Math.max(10, ui.size.height - knobH())});
                    },
                    stop: function(e, ui) {
                        self.model.set({buttonWidth: Math.round(ui.size.width), buttonHeight: Math.round(Math.max(10, ui.size.height - knobH()))});
                        $box.css({width: '', height: ''});   // fit the button again
                        self.setStyle();
                    },
                });
                $box.children('.ui-resizable-handle').addClass('widgetAuthoring').attr('title', 'drag to size the button');

                this.setStyle();
            }
        },

        /**
         * onModelChange - the trigger inlet presses on its rise past 512
         * and lets go on its fall, edges only (a nested set repeats
         * changedAttributes, see CLAUDE.md).
         *
         * @param {Backbone.Model} model
         * @return {void}
         */
        onModelChange: function(model) {
            var changed = model.changedAttributes();
            if(!changed || changed.trigger === undefined) { return; }
            var value = parseFloat(model.get('trigger'));
            if(isNaN(value)) { return; }
            var high = value >= 512;
            if(high === this.triggerHigh) { return; }
            this.triggerHigh = high;
            if(high) { this.press(); } else { this.release(); }
        },

        /**
         * press - out goes to the on value and next pulses. With send off
         * unchecked out may still hold the same value from the last
         * press; it's cleared quietly first, so every press sends again.
         *
         * @return {void}
         */
        press: function() {
            var value = this.onValue();
            if(this.model.get('sendOff') === false && this.model.get('in') === value) {
                this.model.set({in: null, out: null}, {silent: true});
            }
            this.model.set('in', value);
            this.pulseDone();
            this.showState(true);
        },

        /**
         * release - out goes back to the off value, unless send off is
         * unchecked: then nothing is sent and the on box stays lit.
         *
         * @return {void}
         */
        release: function() {
            if(this.model.get('sendOff') === false) { return; }
            this.model.set('in', parseInt(this.model.get('outputFloor'),10));
            this.showState(false);
        },

        showState: function(on) {
            if(app.server) { return; }
            this.$('.buttonOn').css('background-color', on ? this.stateHighlight : '#fff');
            this.$('.buttonOff').css('background-color', on ? '#fff' : this.stateHighlight);
        },

        /**
         * onValue - what out sends while the button is held: the more
         * panel's on text if there is one, otherwise the on number.
         *
         * @return {number|string}
         */
        onValue: function() {
            var text = this.model.get('onText');
            if(typeof text === 'string' && text.trim() !== '') { return text; }
            return parseInt(this.model.get('outputCeiling'), 10);
        },

        /**
         * setFromModel - a patch saved mid-pulse stores done at 1023,
         * with no timer left to bring it back down, so done always loads
         * as 0.
         *
         * @param {object} model
         * @return {WidgetView} this view
         */
        setFromModel: function(model) {
            var result = WidgetView.prototype.setFromModel.call(this, model);
            this.model.set('done', 0);
            this.triggerHigh = parseFloat(this.model.get('trigger')) >= 512;
            return result;
        },

        /**
         * pulseDone - done goes to 1023 and back to 0 after DONE_MS.
         *
         * @return {void}
         */
        pulseDone: function() {
            var self = this;
            clearTimeout(this.doneTimer);
            this.model.set('done', 1023);
            this.doneTimer = setTimeout(function() { self.model.set('done', 0); }, DONE_MS);
        },

        onRemove: function() {
            clearTimeout(this.doneTimer);
        },

        imgMoved: function(e) {
            // position:fixed box - read raw css left/top (round-trips with
            // the rv-positionx/y binders); .offset() adds page scroll and
            // drifts the box on every move. Clamp so it stays reachable.
            var $box = this.$('.detachedEl');
            var left = parseInt($box.css('left'), 10) || 0;
            var top = parseInt($box.css('top'), 10) || 0;
            left = Math.max(0, Math.min(left, (window.innerWidth || 1200) - 60));
            top = Math.max(0, Math.min(top, (window.innerHeight || 800) - 40));
            $box.css({ left: left + 'px', top: top + 'px' });
            this.model.set('left', left);
            this.model.set('top', top);
        },
        
        setStyle: function(e) {
            if(!app.server) {
                var el = this.$(".theButton");
                el.button({
                    label: this.model.get('buttonLabel'),
                });
                this.$( ".theButton.ui-widget" ).css('width',this.model.get('buttonWidth'));
                this.$( ".theButton.ui-widget" ).css('height',this.model.get('buttonHeight'));

                el.css('font-size', this.model.get('buttonFontSize'));
            }
        },

	});
    

});
