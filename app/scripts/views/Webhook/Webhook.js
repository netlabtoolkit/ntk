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

    var DONE_MS = 200;   // next: 1023 for a fifth of a second (docs/trigger-and-next.md)

	return WidgetView.extend({
        // trigger / next are header ports (docs/trigger-and-next.md).
        // Declared here, not in initialize's model.set: applyPortLayout
        // reads this.ins / this.outs to split off the body ports.
        // trigger keeps its field name, so a saved cable to the old body
        // trigger inlet lands on the header port.
        ins: [
            {title: 'trigger', to: 'trigger', header: true},
            {title: 'in1', to: 'in1'},
            {title: 'in2', to: 'in2'},
            {title: 'in3', to: 'in3'},
        ],
        outs: [
            {title: 'out', from: 'trigger', to: 'out'},
            {title: 'next', from: 'done', to: 'done', header: true, noChain: true},
        ],
        typeID: 'Webhook',
		categories: ['network'],
		description: 'Call a web address when a value gets high: send a text or email, or log a reading, through IFTTT or Zapier.',
		className: 'webhook',
		template: _.template(Template),
		sources: [],
        widgetEvents: {
			//'change .sendToCloud': 'sendToCloud',
		},

		initialize: function(options) {
			// Call the superclass constructor
			WidgetView.prototype.initialize.call(this, options);
            this.doneTimer = null;

            // Call any custom DOM events here
            this.model.set({
                title: 'Webhook',
                done: 0,
                sending: false,
                trigger: 0,
                in1: 0,
                in2: 0,
                in3: 0,
                minPeriod: 1000,
                urlTemplate: '',
                urlComputed: '',
                sendToCloud: false,
                displayText: 'Waiting',
                threshold: 512,
                lastInput: '',
                lastSent: 0,
                widgetReady: false,

            });

            // If you want to register your own signal processing function, push them to signalChainFunctions
			this.signalChainFunctions.push(this.watchData);

			// If you would like to register any function to be called at frame rate (60fps)
			//window.app.server && 
			//window.app.timingController.registerFrameCallback(this.timeKeeper, this);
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
            this.model.set({widgetReady: true, done: 0, sending: false});   // a patch saved mid-send

        },


		// Any custom function can be attached to the widget like this "limitServoRange" function
		// and can be accessed via this.limitServoRange();
        
        onModelChange: function(model) {
            //console.log("modelChange");
            if (this.model.get('widgetReady')) {
                if(model.changedAttributes().in1 !== undefined 
                   || model.changedAttributes().in2 !== undefined 
                   || model.changedAttributes().in3 !== undefined) {
                    this.computeUrl();
                }
            }                            
        },
        
        watchData: function(input) {
            if(parseFloat(this.model.get('lastInput'),10) < parseFloat(this.model.get('threshold'),10) 
               && parseFloat(input,10) >= parseFloat(this.model.get('threshold'),10) ) {
                this.sendUrl();
            } else if(parseFloat(this.model.get('lastInput'),10) >= parseFloat(this.model.get('threshold'),10) 
               && parseFloat(input,10) < parseFloat(this.model.get('threshold'),10) ) {
                this.model.set('displayText',"Waiting");
            }
            
            this.model.set('lastInput',input);
            return input;
        },
        
        computeUrl: function() {
            var url = this.model.get('urlTemplate');
            url = url.replace(/<1>/g, encodeURIComponent(this.model.get('in1')));
            url = url.replace(/<2>/g, encodeURIComponent(this.model.get('in2')));
            url = url.replace(/<3>/g, encodeURIComponent(this.model.get('in3')));
            
            this.model.set('urlComputed',url);
        },
        
        // next: one pulse once the webhook has gone out.
        pulseNext: function() {
            var self = this;
            clearTimeout(this.doneTimer);
            this.model.set('done', 1023);
            this.doneTimer = setTimeout(function() { self.model.set('done', 0); }, DONE_MS);
        },

        sendUrl: function() {
            var timeDiff = Date.now() - this.model.get('lastSent');
            if(!this.model.get('sendToCloud')) {
                this.model.set('displayText',"Reconnect");
                return;
            }
            if (this.model.get('urlTemplate').indexOf("http") != 0) {
                this.model.set('displayText',"No URL");
                return;
            }
        
            if(timeDiff < this.model.get('minPeriod')) {
                return;
            }
            
            var self = this;

            if (this.model.get('displayText') != 'Sending') {
                self.model.set('displayText',"Sending");
                setTimeout(function () {
                    // delay slightly to be sure to capture any changes to inputs 
                    // that happened at the same time as the request to send
                    self.model.set('lastSent',Date.now())
                    self.computeUrl();
                    var url = self.model.get('urlComputed');
                    if ((app.server && app.serverMode) || (!app.server && !app.serverMode)) { 
                        // only send if we're the server and in server mode, or the browser and in authoring mode
                        console.log('sending: ' + url);
                        self.model.set('sending', true);
                        // Fire-and-forget: 'no-cors' sends the request
                        // without needing the service to allow this page
                        // to read the reply. $.getJSON used to read it,
                        // so a webhook that worked but answered in plain
                        // text (IFTTT: "Congratulations! You've fired...")
                        // or without CORS headers showed "Can't connect"
                        // and switched the widget off. Only a real
                        // network failure (no internet, bad host name)
                        // rejects now.
                        fetch(url, { mode: 'no-cors', cache: 'no-store' })
                            .then(function() {
                                self.model.set({displayText: "Sent", sending: false});
                                self.pulseNext();
                            })
                            .catch(function( error ) {
                                console.log( "Connection to webhook failed: " + error );
                                self.model.set('sendToCloud',false);
                                self.model.set({displayText: "Can't connect", sending: false});
                            });
                    }
                }, 10);
            }
        },
            
	});
});
