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

    var DONE_MS = 200;
    var AGE_TICK_MS = 15000;   // how often "Old: 5 min" and "5 min ago" are brought up to date

    // 45 s, 12 min, 3 h, 2 days - how old the last reply is.
    function formatAge(ms) {
        var s = Math.max(0, Math.round(ms / 1000));
        if (s < 60) { return s + ' s'; }
        var m = Math.round(s / 60);
        if (m < 60) { return m + ' min'; }
        var h = Math.round(m / 60);
        if (h < 48) { return h + ' h'; }
        return Math.round(h / 24) + ' days';
    }

    var SENT_HOLD_MS = 3000;   // "Sent" stays up this long, then back to "Waiting"   // next: 1023 for a fifth of a second (docs/trigger-and-next.md)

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
            // Not drawn (the template draws only reply): it's how trigger
            // reaches watchData - the signal chain runs on each outlet's
            // value, and this one's comes from trigger.
            {title: 'out', from: 'trigger', to: 'out'},
            // Set by the widget itself, so kept out of the signal chain.
            {title: 'reply', from: 'reply', to: 'reply', noChain: true},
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
            this.settleTimer = null;
            this.lastSentUrl = null;   // the address last called, filled in
            this.armed = false;        // sending on change starts after the patch has loaded
            this.inFlight = false;
            this.sentTimer = null;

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
                // Send whenever an input changes, once the inputs have
                // been still for settleTime ms (a smart plug's on/off,
                // a light's level) - not only when trigger rises.
                sendOnChange: true,   // a patch saved before it existed loads with it off (setFromModel)
                settleTime: 300,
                urlTemplate: '',
                urlComputed: '',
                sendToCloud: false,
                displayText: 'Waiting',
                statusActive: false,   // Sending / Sent show in red
                // The address's reply (NTK app only): the whole text, or
                // one field of a JSON reply (replyField, e.g. was_on or
                // aenergy.total) - out the reply outlet.
                reply: '',
                replyText: '',
                replyField: '',
                // How old the reply outlet's value is (2026-12-31): when
                // it arrived (ms since 1970, saved with the patch), and
                // whether the last call failed to bring a new one
                // (Can't connect, an error, no such reply field) - then
                // the status says "Old: 2 h" instead of Waiting.
                replyAt: 0,
                replyStale: false,
                replyAgeText: '',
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
            this.model.set({widgetReady: true, done: 0, sending: false, statusActive: false, displayText: this.model.get('sendToCloud') ? 'Waiting' : 'Reconnect'});   // a patch saved mid-send
            clearInterval(this.ageTimer);
            this.ageTimer = setInterval(function() { self.updateAge(); }, AGE_TICK_MS);
            // A loaded patch's saved inputs arrive just after render
            // (PatchLoader's setFromModel): take them as already sent,
            // so opening a patch doesn't call the address.
            setTimeout(function() {
                self.computeUrl();
                self.lastSentUrl = self.model.get('urlComputed');
                self.armed = true;
                self.updateAge();   // a saved patch's reply may be days old
            }, 0);

        },


        // A patch saved before send on change existed keeps calling only
        // on trigger, as it did: an IFTTT text shouldn't start going out
        // at every change of a sensor.
        setFromModel: function(saved) {
            if (saved && saved.sendOnChange === undefined) {
                saved = _.extend({}, saved, {sendOnChange: false});
            }
            WidgetView.prototype.setFromModel.call(this, saved);
        },

		// Any custom function can be attached to the widget like this "limitServoRange" function
		// and can be accessed via this.limitServoRange();
        
        onModelChange: function(model) {
            //console.log("modelChange");
            if (this.model.get('widgetReady')) {
                // The status says Reconnect while the checkbox is off.
                if (model.changedAttributes().sendToCloud !== undefined) {
                    clearTimeout(this.sentTimer);
                    if (!this.inFlight) {
                        this.model.set({displayText: this.idleText(), statusActive: false});
                    }
                }
                if(model.changedAttributes().in1 !== undefined 
                   || model.changedAttributes().in2 !== undefined 
                   || model.changedAttributes().in3 !== undefined) {
                    this.computeUrl();
                    if (this.armed && this.model.get('sendOnChange')) {
                        this.scheduleChangeSend(this.settleMs());
                    }
                }
            }                            
        },

        // What the status says between calls: Reconnect with the box off;
        // "Old: 2 h" when the last call didn't bring a new value and there
        // is an older one on the reply outlet; otherwise Waiting.
        idleText: function() {
            if (!this.model.get('sendToCloud')) { return 'Reconnect'; }
            var at = parseFloat(this.model.get('replyAt')) || 0;
            if (this.model.get('replyStale') && at) { return 'Old: ' + formatAge(Date.now() - at); }
            return 'Waiting';
        },

        // Keeps "5 min ago" (more panel) and "Old: 5 min" (status) current.
        updateAge: function() {
            var at = parseFloat(this.model.get('replyAt')) || 0;
            this.model.set('replyAgeText', at ? formatAge(Date.now() - at) + ' ago' + (this.model.get('replyStale') ? ' (the last call brought nothing new)' : '') : '');
            var shown = String(this.model.get('displayText') || '');
            if (!this.inFlight && !this.model.get('statusActive') && (shown === 'Waiting' || shown.indexOf('Old: ') === 0)) {
                this.model.set('displayText', this.idleText());
            }
        },

        // The last call brought a new value out reply (fresh) or didn't.
        markReply: function(fresh) {
            if (fresh) { this.model.set({replyAt: Date.now(), replyStale: false}); }
            else { this.model.set('replyStale', true); }
            this.updateAge();
        },

        onRemove: function() {
            clearInterval(this.ageTimer);
            clearTimeout(this.sentTimer);
            clearTimeout(this.settleTimer);
        },

        settleMs: function() {
            var ms = parseInt(this.model.get('settleTime'), 10);
            return isNaN(ms) || ms < 0 ? 300 : ms;
        },

        // Send on change: wait until the inputs have been still for the
        // settle time, then call the address if it differs from the last
        // one called. Restarted by every change, so only the settled
        // values go out.
        scheduleChangeSend: function(ms) {
            var self = this;
            clearTimeout(this.settleTimer);
            this.settleTimer = setTimeout(function() {
                self.settleTimer = null;
                self.computeUrl();
                if (self.model.get('urlComputed') !== self.lastSentUrl) {
                    self.sendUrl(true);
                }
            }, ms);
        },
        
        watchData: function(input) {
            if(parseFloat(this.model.get('lastInput'),10) < parseFloat(this.model.get('threshold'),10) 
               && parseFloat(input,10) >= parseFloat(this.model.get('threshold'),10) ) {
                this.sendUrl();
            } else if(parseFloat(this.model.get('lastInput'),10) >= parseFloat(this.model.get('threshold'),10) 
               && parseFloat(input,10) < parseFloat(this.model.get('threshold'),10) ) {
                if (!this.model.get('statusActive') && !this.inFlight) { this.model.set('displayText', this.idleText()); }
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

        // Calls the address. In the NTK app NTK's main process makes the
        // call, so the reply can be read: {status, text}. In a browser
        // only a blind call is possible ('no-cors': a service that
        // answers without CORS headers would otherwise show "Can't
        // connect"), so status and text are null. Rejects only on a
        // real network failure (no internet, wrong address, timeout).
        callAddress: function(url) {
            if (window.ntkElectron && window.ntkElectron.webhookFetch) {
                return window.ntkElectron.webhookFetch(url).then(function(res) {
                    if (!res || res.error) { throw new Error(res ? res.error : 'no reply'); }
                    return {status: res.status, text: res.text};
                });
            }
            return fetch(url, { mode: 'no-cors', cache: 'no-store' }).then(function() {
                return {status: null, text: null};
            });
        },

        // The reply out the reply outlet: the whole text, or with
        // replyField set, that field of a JSON reply (a.b for a field
        // inside another). Numbers go out as numbers, true / false as
        // 1023 / 0, so they can drive other widgets.
        // The reply line always shows the whole reply, but the outlet
        // keeps its last value when the address answered with an error
        // (failed) or the reply has no such field: an empty value would
        // reach a Servo or IfThen as 0 (2026-12-31). Returns whether the
        // outlet got a new value.
        showReply: function(text, failed) {
            this.model.set('replyText', String(text));
            if (failed) { return false; }
            var value = String(text).trim();
            var field = String(this.model.get('replyField') || '').trim();
            if (field) {
                var data;
                try { data = JSON.parse(value); } catch(e) { data = undefined; }
                var parts = field.split('.');
                for (var i = 0; i < parts.length && data !== undefined && data !== null; i++) {
                    data = data[parts[i]];
                }
                if (data === undefined || data === null) { return false; }
                else if (data === true) { value = 1023; }
                else if (data === false) { value = 0; }
                else if (typeof data === 'object') { value = JSON.stringify(data); }
                else { value = data; }
            }
            this.model.set('reply', value);
            return true;
        },

        // onChange: called by send on change. Then a call that comes too
        // soon after the last one, or while one is going out, waits for
        // its turn instead of being dropped, so the last values always
        // arrive.
        sendUrl: function(onChange) {
            var timeDiff = Date.now() - parseFloat(this.model.get('lastSent'));
            var minPeriod = parseFloat(this.model.get('minPeriod')) || 0;
            if(!this.model.get('sendToCloud')) {
                clearTimeout(this.sentTimer);
                this.model.set({displayText: "Reconnect", statusActive: false});
                return;
            }
            if (this.model.get('urlTemplate').indexOf("http") != 0) {
                clearTimeout(this.sentTimer);
                this.model.set({displayText: "No URL", statusActive: false});
                return;
            }
        
            if(timeDiff < minPeriod) {
                if (onChange) { this.scheduleChangeSend(minPeriod - timeDiff); }
                return;
            }
            if (this.inFlight) {
                if (onChange) { this.scheduleChangeSend(100); }
                return;
            }
            
            var self = this;

            self.inFlight = true;
            clearTimeout(self.sentTimer);
            self.model.set({displayText: "Sending", statusActive: true});
            setTimeout(function () {
                // delay slightly to be sure to capture any changes to inputs 
                // that happened at the same time as the request to send
                self.model.set('lastSent',Date.now())
                self.computeUrl();
                var url = self.model.get('urlComputed');
                self.lastSentUrl = url;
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
                    self.callAddress(url)
                        .then(function(result) {
                            self.inFlight = false;
                            var failed = result.status >= 400;
                            var fieldMissing = false;
                            if (result.text !== null) {
                                var fresh = self.showReply(result.text, failed);
                                fieldMissing = !fresh && !failed;
                                self.markReply(fresh);
                            }
                            self.model.set({displayText: failed ? "Error " + result.status : (fieldMissing ? "No field" : "Sent"), sending: false});
                            clearTimeout(self.sentTimer);
                            self.sentTimer = setTimeout(function() {
                                if (!self.inFlight) { self.model.set({displayText: self.idleText(), statusActive: false}); }
                            }, SENT_HOLD_MS);
                            if (!failed) { self.pulseNext(); }
                            // inputs that changed while this one was going out
                            if (self.model.get('sendOnChange') && self.model.get('urlComputed') !== self.lastSentUrl) {
                                self.scheduleChangeSend(self.settleMs());
                            }
                        })
                        .catch(function( error ) {
                            self.inFlight = false;
                            console.log( "Connection to webhook failed: " + error );
                            // Stays ticked, and tries again at the next
                            // trigger or change: it used to untick, so a
                            // patch checking the weather every 15 minutes
                            // stopped for good after one WiFi drop
                            // (2026-12-31). The reply outlet keeps its
                            // last value.
                            self.markReply(false);
                            self.model.set({displayText: "Can't connect", sending: false, statusActive: false});
                            // Then how old the last reply is, until the next try.
                            clearTimeout(self.sentTimer);
                            self.sentTimer = setTimeout(function() {
                                if (!self.inFlight) { self.model.set({displayText: self.idleText(), statusActive: false}); }
                            }, SENT_HOLD_MS);
                        });
                } else {
                    self.inFlight = false;
                    self.model.set({displayText: "Waiting", statusActive: false});
                }
            }, 10);
        },
            
	});
});
